import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LearnCardDto, LearnQueueCardDto, LearnReviewQueueDto, LearnSourceDto } from '@jost/models';
import { createTestApp, makeRecording, multipart, type TestApp } from '../../test/test-app';

describe('learn routes', () => {
  let test: TestApp;
  let files: string;
  let recording: Buffer;

  beforeAll(async () => {
    test = await createTestApp();
    files = await mkdtemp(join(tmpdir(), 'learn-routes-'));
    recording = await readFile(await makeRecording(4, files));
  });

  afterAll(async () => {
    await test?.close();
    if (files) await rm(files, { recursive: true, force: true });
  });

  async function upload(
    cookie: string,
    fields: Record<string, string> = { title: 'Excuse me', reelUrl: 'https://www.instagram.com/reel/abc', creator: 'darija.daily' },
  ) {
    const body = multipart(fields, { name: 'reel.mp4', data: recording, type: 'video/mp4' });
    return test.app.inject({ method: 'POST', url: '/learn/sources', headers: { ...body.headers, cookie }, payload: body.payload });
  }

  async function createCard(cookie: string, sourceId: string, front = 'smahli', range = { startMs: 500, endMs: 1300 }) {
    const response = await test.app.inject({
      method: 'POST',
      url: '/learn/cards',
      headers: { cookie },
      payload: { sourceId, ...range, front, back: 'excuse me', usage: 'to get past someone' },
    });
    expect(response.statusCode).toBe(201);
    return response.json<LearnCardDto>();
  }

  it('needs a login for everything', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    for (const [method, url] of [
      ['GET', '/learn/sources'],
      ['POST', '/learn/sources'],
      ['PATCH', `/learn/sources/${id}`],
      ['DELETE', `/learn/sources/${id}`],
      ['GET', `/learn/sources/${id}/audio`],
      ['GET', '/learn/cards'],
      ['POST', '/learn/cards'],
      ['PATCH', `/learn/cards/${id}`],
      ['DELETE', `/learn/cards/${id}`],
      ['POST', `/learn/cards/${id}/review`],
      ['GET', '/learn/review-queue'],
      ['GET', '/learn/clips/x.m4a'],
    ] as const) {
      expect((await test.app.inject({ method, url })).statusCode, `${method} ${url}`).toBe(401);
    }
  });

  it('lets nobody but the owner change or delete a source or card', async () => {
    const owner = await test.login();
    const other = await test.login();
    const source = (await upload(owner.cookie)).json<LearnSourceDto>();
    const card = await createCard(owner.cookie, source.id);
    const as = (method: 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
      test.app.inject({ method, url, headers: { cookie: other.cookie }, payload });

    expect((await as('PATCH', `/learn/sources/${source.id}`, { title: 'Mine now' })).statusCode).toBe(404);
    expect((await as('DELETE', `/learn/sources/${source.id}`)).statusCode).toBe(404);
    expect((await as('PATCH', `/learn/cards/${card.id}`, { front: 'mine' })).statusCode).toBe(404);
    expect((await as('PATCH', `/learn/cards/${card.id}`, { startMs: 0, endMs: 1000 })).statusCode).toBe(404);
    expect((await as('DELETE', `/learn/cards/${card.id}`)).statusCode).toBe(404);
    expect((await as('POST', '/learn/cards', { sourceId: source.id, startMs: 0, endMs: 1000, front: 'a', back: 'b' })).statusCode).toBe(404);

    expect((await test.app.inject({ url: '/learn/sources', headers: { cookie: owner.cookie } })).json<LearnSourceDto[]>()).toEqual([
      { ...source, cardCount: 1 },
    ]);
    expect((await test.app.inject({ url: '/learn/cards', headers: { cookie: owner.cookie } })).json<LearnCardDto[]>()).toEqual([card]);
    expect((await test.app.inject({ url: '/learn/cards', headers: { cookie: other.cookie } })).json()).toEqual([]);
  });

  it('changes the title, link and creator of a source', async () => {
    const { cookie } = await test.login();
    const source = (await upload(cookie)).json<LearnSourceDto>();

    const response = await test.app.inject({
      method: 'PATCH',
      url: `/learn/sources/${source.id}`,
      headers: { cookie },
      payload: { title: '  Greetings  ', reelUrl: null, creator: '' },
    });

    expect(response.json<LearnSourceDto>()).toMatchObject({ title: 'Greetings', reelUrl: null, creator: null });
  });

  it('serves the source audio to its owner, with ranges', async () => {
    const { cookie } = await test.login();
    const source = (await upload(cookie)).json<LearnSourceDto>();

    const response = await test.app.inject({ url: `/learn/sources/${source.id}/audio`, headers: { cookie, range: 'bytes=0-9' } });

    expect(response.statusCode).toBe(206);
    expect(response.rawPayload).toHaveLength(10);
    expect(response.headers['cache-control']).toBe('private, max-age=31536000, immutable');
  });

  it('deletes the audio of a deleted source', async () => {
    const { cookie } = await test.login();
    const before = await readdir(join(test.learnDir, 'sources'));
    const source = (await upload(cookie)).json<LearnSourceDto>();
    expect(await readdir(join(test.learnDir, 'sources'))).toHaveLength(before.length + 1);

    await test.app.inject({ method: 'DELETE', url: `/learn/sources/${source.id}`, headers: { cookie } });

    expect(await readdir(join(test.learnDir, 'sources'))).toEqual(before);
  });

  it('turns down an upload over 100 MB and keeps nothing of it', async () => {
    const { cookie } = await test.login();
    const uploads = async () => (await readdir(tmpdir())).filter(name => name.startsWith('learn-upload-'));
    const before = await uploads();
    const body = multipart({ title: 'Huge' }, { name: 'huge.mp4', data: Buffer.alloc(100 * 1024 * 1024 + 1), type: 'video/mp4' });

    const response = await test.app.inject({ method: 'POST', url: '/learn/sources', headers: { ...body.headers, cookie }, payload: body.payload });

    expect(response.statusCode).toBe(413);
    expect(await uploads()).toEqual(before);
  });

  it('turns down a creator with control characters in an upload, like PATCH does', async () => {
    const { cookie } = await test.login();

    const response = await upload(cookie, { title: 'x', creator: 'a\u0085b' });

    expect(response.statusCode).toBe(400);
  });

  it('takes a long file name as a shortened title when none is sent', async () => {
    const { cookie } = await test.login();
    const body = multipart({}, { name: `${'a'.repeat(200)}.mp4`, data: recording, type: 'video/mp4' });

    const response = await test.app.inject({ method: 'POST', url: '/learn/sources', headers: { ...body.headers, cookie }, payload: body.payload });

    expect(response.statusCode).toBe(201);
    expect(response.json<LearnSourceDto>().title).toBe('a'.repeat(120));
  });

  it('does not let ffmpeg follow a playlist disguised as a video', async () => {
    const { cookie } = await test.login();
    const playlist = Buffer.from('#EXTM3U\n#EXTINF:1,\nfile:///etc/hostname\n');
    const body = multipart({ title: 'x' }, { name: 'reel.mp4', data: playlist, type: 'video/mp4' });

    const response = await test.app.inject({ method: 'POST', url: '/learn/sources', headers: { ...body.headers, cookie }, payload: body.payload });

    expect(response.statusCode).toBe(415);
  });

  it('turns an upload into a source with its link and creator', async () => {
    const { cookie } = await test.login();

    const response = await upload(cookie);

    expect(response.statusCode).toBe(201);
    expect(response.json<LearnSourceDto>()).toMatchObject({
      title: 'Excuse me',
      reelUrl: 'https://www.instagram.com/reel/abc',
      creator: 'darija.daily',
      cardCount: 0,
    });
    expect(response.json<LearnSourceDto>().durationMs).toBeGreaterThan(3900);
  });

  it('turns down a reel link that is not https', async () => {
    const { cookie } = await test.login();

    const response = await upload(cookie, { title: 'x', reelUrl: 'javascript:alert(1)' });

    expect(response.statusCode).toBe(400);
  });

  it('turns down an upload without audio', async () => {
    const { cookie } = await test.login();
    const body = multipart({ title: 'x' }, { name: 'notes.txt', data: Buffer.from('hello'), type: 'text/plain' });

    const response = await test.app.inject({ method: 'POST', url: '/learn/sources', headers: { ...body.headers, cookie }, payload: body.payload });

    expect(response.statusCode).toBe(415);
  });

  it('cuts a card from a source and serves its clip only to its owner, with ranges', async () => {
    const owner = await test.login();
    const other = await test.login();
    const source = (await upload(owner.cookie)).json<LearnSourceDto>();

    const card = await createCard(owner.cookie, source.id);

    expect(card).toMatchObject({ front: 'smahli', back: 'excuse me', status: 'new', reps: 0, sourceId: source.id });
    const clip = await test.app.inject({ url: `/learn/clips/${card.clip}`, headers: { cookie: owner.cookie, range: 'bytes=0-1' } });
    expect(clip.statusCode).toBe(206);
    expect(clip.headers['content-type']).toBe('audio/mp4');
    expect(clip.headers['cache-control']).toBe('private, max-age=31536000, immutable');

    expect((await test.app.inject({ url: `/learn/clips/${card.clip}`, headers: { cookie: other.cookie } })).statusCode).toBe(404);
    expect((await test.app.inject({ url: `/learn/sources/${source.id}/audio`, headers: { cookie: other.cookie } })).statusCode).toBe(404);
    expect((await test.app.inject({ url: '/learn/cards', headers: { cookie: other.cookie } })).json()).toEqual([]);
  });

  it('keeps clips between 0.2 and 15 seconds and inside the recording', async () => {
    const { cookie } = await test.login();
    const source = (await upload(cookie)).json<LearnSourceDto>();
    const post = (startMs: number, endMs: number) =>
      test.app.inject({ method: 'POST', url: '/learn/cards', headers: { cookie }, payload: { sourceId: source.id, startMs, endMs, front: 'a', back: 'b' } });

    expect((await post(0, 100)).statusCode).toBe(400);
    expect((await post(1000, 9000)).statusCode).toBe(400);
  });

  it('cuts a new clip under a new name when the range changes', async () => {
    const { cookie } = await test.login();
    const source = (await upload(cookie)).json<LearnSourceDto>();
    const card = await createCard(cookie, source.id);

    const response = await test.app.inject({
      method: 'PATCH',
      url: `/learn/cards/${card.id}`,
      headers: { cookie },
      payload: { startMs: 1000, endMs: 2000, back: 'Verzeihung' },
    });

    const changed = response.json<LearnCardDto>();
    expect(changed).toMatchObject({ startMs: 1000, endMs: 2000, back: 'Verzeihung' });
    expect(changed.clip).not.toBe(card.clip);
    expect((await test.app.inject({ url: `/learn/clips/${card.clip}`, headers: { cookie } })).statusCode).toBe(404);
    expect((await test.app.inject({ url: `/learn/clips/${changed.clip}`, headers: { cookie } })).statusCode).toBe(200);
  });

  it('keeps a card and its clip when its source is deleted', async () => {
    const { cookie } = await test.login();
    const source = (await upload(cookie)).json<LearnSourceDto>();
    const card = await createCard(cookie, source.id);

    expect((await test.app.inject({ method: 'DELETE', url: `/learn/sources/${source.id}`, headers: { cookie } })).statusCode).toBe(204);

    const [kept] = (await test.app.inject({ url: '/learn/cards', headers: { cookie } })).json<LearnCardDto[]>();
    expect(kept).toMatchObject({ id: card.id, sourceId: null });
    expect((await test.app.inject({ url: `/learn/clips/${card.clip}`, headers: { cookie } })).statusCode).toBe(200);
    const recut = await test.app.inject({ method: 'PATCH', url: `/learn/cards/${card.id}`, headers: { cookie }, payload: { startMs: 0, endMs: 1000 } });
    expect(recut.statusCode).toBe(409);
  });

  it('lets the sound of a done recording go, keeping it and its cards', async () => {
    const { cookie } = await test.login();
    const source = (await upload(cookie)).json<LearnSourceDto>();
    const card = await createCard(cookie, source.id);
    const before = await readdir(join(test.learnDir, 'sources'));
    expect(source.doneAt).toBeNull();

    const response = await test.app.inject({ method: 'POST', url: `/learn/sources/${source.id}/done`, headers: { cookie } });
    expect(response.statusCode).toBe(200);
    const done = response.json<LearnSourceDto>();
    expect(done).toMatchObject({ id: source.id, title: 'Excuse me', reelUrl: source.reelUrl, creator: 'darija.daily', cardCount: 1 });
    expect(Date.parse(done.doneAt ?? '')).toBeGreaterThan(Date.parse(source.createdAt) - 1000);
    expect(await readdir(join(test.learnDir, 'sources'))).toHaveLength(before.length - 1);

    // Done twice changes nothing
    const again = await test.app.inject({ method: 'POST', url: `/learn/sources/${source.id}/done`, headers: { cookie } });
    expect(again.json<LearnSourceDto>().doneAt).toBe(done.doneAt);

    // The card plays and its text can change; nothing more is cut
    expect((await test.app.inject({ url: `/learn/clips/${card.clip}`, headers: { cookie } })).statusCode).toBe(200);
    const text = await test.app.inject({ method: 'PATCH', url: `/learn/cards/${card.id}`, headers: { cookie }, payload: { back: 'sorry' } });
    expect(text.statusCode).toBe(200);
    const recut = await test.app.inject({ method: 'PATCH', url: `/learn/cards/${card.id}`, headers: { cookie }, payload: { startMs: 0, endMs: 1000 } });
    expect(recut.statusCode).toBe(409);
    const more = await test.app.inject({
      method: 'POST',
      url: '/learn/cards',
      headers: { cookie },
      payload: { sourceId: source.id, startMs: 1500, endMs: 2000, front: 'shukran', back: 'thanks' },
    });
    expect(more.statusCode).toBe(409);
    expect(more.json<{ message: string }>().message).toMatch(/done/);
    expect((await test.app.inject({ url: `/learn/sources/${source.id}/audio`, headers: { cookie } })).statusCode).toBe(410);

    // And a done recording can still be deleted
    expect((await test.app.inject({ method: 'DELETE', url: `/learn/sources/${source.id}`, headers: { cookie } })).statusCode).toBe(204);
  });

  it('either makes a card or says the recording is done, when both come at once', async () => {
    const { cookie } = await test.login();
    for (let round = 0; round < 5; round++) {
      const source = (await upload(cookie)).json<LearnSourceDto>();
      const [card, done] = await Promise.all([
        test.app.inject({
          method: 'POST',
          url: '/learn/cards',
          headers: { cookie },
          payload: { sourceId: source.id, startMs: 500, endMs: 1300, front: 'smahli', back: 'excuse me' },
        }),
        test.app.inject({ method: 'POST', url: `/learn/sources/${source.id}/done`, headers: { cookie } }),
      ]);
      expect(done.statusCode).toBe(200);
      expect([201, 409]).toContain(card.statusCode);
      if (card.statusCode === 201) {
        // Made before the sound went: it plays
        expect((await test.app.inject({ url: `/learn/clips/${card.json<LearnCardDto>().clip}`, headers: { cookie } })).statusCode).toBe(200);
      }
    }
  });

  it('lets nobody but the owner mark a recording done', async () => {
    const owner = await test.login();
    const other = await test.login();
    const source = (await upload(owner.cookie)).json<LearnSourceDto>();

    const response = await test.app.inject({ method: 'POST', url: `/learn/sources/${source.id}/done`, headers: { cookie: other.cookie } });
    expect(response.statusCode).toBe(404);
    expect((await test.app.inject({ url: `/learn/sources/${source.id}/audio`, headers: { cookie: owner.cookie } })).statusCode).toBe(200);
    expect((await test.app.inject({ method: 'POST', url: `/learn/sources/${source.id}/done` })).statusCode).toBe(401);
  });

  it('reviews a card: schedules it, logs the review, and takes it out of the queue', async () => {
    const { cookie } = await test.login();
    const source = (await upload(cookie)).json<LearnSourceDto>();
    const card = await createCard(cookie, source.id);

    const queue = (await test.app.inject({ url: '/learn/review-queue', headers: { cookie } })).json<LearnReviewQueueDto>();
    expect(queue.cards.map(c => c.id)).toEqual([card.id]);
    expect(new Date(queue.cards[0].nextDue.good).getTime()).toBeGreaterThan(Date.now());

    const response = await test.app.inject({ method: 'POST', url: `/learn/cards/${card.id}/review`, headers: { cookie }, payload: { rating: 3 } });

    expect(response.statusCode).toBe(200);
    const reviewed = response.json<LearnQueueCardDto>();
    expect(reviewed.reps).toBe(1);
    expect(new Date(reviewed.due).getTime()).toBeGreaterThan(Date.now() + 12 * 60 * 60 * 1000);
    const [log] = await test.app.sql`SELECT rating, was_new, state_before, state_after FROM learn_reviews WHERE card_id = ${card.id}`;
    expect(log).toMatchObject({ rating: 3, was_new: true, state_before: { reps: 0 }, state_after: { reps: 1 } });
    expect((await test.app.inject({ url: '/learn/review-queue', headers: { cookie } })).json<LearnReviewQueueDto>().cards).toEqual([]);
  });

  it('turns down ratings outside 1–4 and cards of other users', async () => {
    const owner = await test.login();
    const other = await test.login();
    const source = (await upload(owner.cookie)).json<LearnSourceDto>();
    const card = await createCard(owner.cookie, source.id);
    const rate = (cookie: string, rating: number) =>
      test.app.inject({ method: 'POST', url: `/learn/cards/${card.id}/review`, headers: { cookie }, payload: { rating } });

    expect((await rate(owner.cookie, 5)).statusCode).toBe(400);
    expect((await rate(other.cookie, 3)).statusCode).toBe(404);
  });

  it('brings at most 10 new cards a day, counting the ones already learned today', async () => {
    const { cookie } = await test.login();
    const source = (await upload(cookie)).json<LearnSourceDto>();
    const cards: LearnCardDto[] = [];
    for (let i = 0; i < 12; i++) cards.push(await createCard(cookie, source.id, `word ${i}`));

    const first = (await test.app.inject({ url: '/learn/review-queue', headers: { cookie } })).json<LearnReviewQueueDto>();
    expect(first.cards).toHaveLength(10);
    expect(first.newLeftToday).toBe(0);

    // Learn three today; they are not due again yet, and only seven new ones are left
    for (const card of first.cards.slice(0, 3)) {
      await test.app.inject({ method: 'POST', url: `/learn/cards/${card.id}/review`, headers: { cookie }, payload: { rating: 4 } });
    }
    const second = (await test.app.inject({ url: '/learn/review-queue', headers: { cookie } })).json<LearnReviewQueueDto>();
    expect(second.cards).toHaveLength(7);
    expect(second.cards.map(c => c.front)).toEqual(cards.slice(3, 10).map(c => c.front));
  });

  it('deletes a card with its clip', async () => {
    const { cookie } = await test.login();
    const source = (await upload(cookie)).json<LearnSourceDto>();
    const card = await createCard(cookie, source.id);

    expect((await test.app.inject({ method: 'DELETE', url: `/learn/cards/${card.id}`, headers: { cookie } })).statusCode).toBe(204);

    expect((await test.app.inject({ url: `/learn/clips/${card.clip}`, headers: { cookie } })).statusCode).toBe(404);
    expect((await test.app.inject({ url: '/learn/sources', headers: { cookie } })).json<LearnSourceDto[]>()[0].cardCount).toBe(0);
  });
});
