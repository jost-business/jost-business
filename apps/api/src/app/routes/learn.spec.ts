import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  LearnBrowseDto,
  LearnCardDto,
  LearnLabelDto,
  LearnPracticeDto,
  LearnQueueCardDto,
  LearnReviewQueueDto,
  LearnSourceDto,
  LearnWordsDto,
} from '@jost/models';
import { createTestApp, makeRecording, multipart, type TestApp } from '../../test/test-app';

/** An admin who also learns Darija: edits every set and learns this one. */
const EDITOR = { admin: true, sets: ['darija'] } as const;
const LEARNER = { sets: ['darija'] } as const;

describe('learn routes', () => {
  let test: TestApp;
  let files: string;
  let recording: Buffer;

  beforeAll(async () => {
    test = await createTestApp();
    files = await mkdtemp(join(tmpdir(), 'learn-routes-'));
    recording = await readFile(await makeRecording(4, files));
  });

  // The cards of a set are everyone's in it: each test starts with none
  beforeEach(async () => {
    await test.app.sql`DELETE FROM learn_cards`;
    await test.app.sql`DELETE FROM learn_sources`;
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

  async function createCard(cookie: string, sourceId: string, front = 'smahli', range = { startMs: 500, endMs: 1300 }, labelIds?: number[]) {
    const response = await test.app.inject({
      method: 'POST',
      url: '/learn/cards',
      headers: { cookie },
      payload: { sourceId, ...range, front, back: 'excuse me', usage: 'to get past someone', ...(labelIds && { labelIds }) },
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
      ['GET', '/learn/practice'],
      ['GET', '/learn/browse'],
      ['GET', '/learn/words'],
      ['GET', '/learn/clips/x.m4a'],
      ['GET', '/learn/labels'],
      ['POST', '/learn/labels'],
      ['PATCH', '/learn/labels/1'],
      ['DELETE', '/learn/labels/1'],
      ['PATCH', `/learn/sources/${id}/card-labels`],
    ] as const) {
      expect((await test.app.inject({ method, url })).statusCode, `${method} ${url}`).toBe(401);
    }
  });

  describe('sets and progress (ADR 0013)', () => {
    const get = (cookie: string, url: string) => test.app.inject({ url, headers: { cookie } });
    const rate = (cookie: string, cardId: string, rating = 3) =>
      test.app.inject({ method: 'POST', url: `/learn/cards/${cardId}/review`, headers: { cookie }, payload: { rating } });

    it('lets a learner go through, hear and learn the cards of their set, and change nothing', async () => {
      const editor = await test.login(EDITOR);
      const learner = await test.login(LEARNER);
      const source = (await upload(editor.cookie)).json<LearnSourceDto>();
      const card = await createCard(editor.cookie, source.id);

      expect((await get(learner.cookie, '/learn/browse')).json<LearnBrowseDto>().cards.map(known => known.id)).toEqual([card.id]);
      expect((await get(learner.cookie, '/learn/words')).json<LearnWordsDto>().words.map(word => word.id)).toEqual([card.id]);
      expect((await get(learner.cookie, '/learn/review-queue')).json<LearnReviewQueueDto>().cards.map(known => known.id)).toEqual([card.id]);
      expect((await get(learner.cookie, `/learn/clips/${card.clip}`)).statusCode).toBe(200);
      expect((await get(learner.cookie, '/learn/labels')).statusCode).toBe(200);
      expect((await rate(learner.cookie, card.id)).statusCode).toBe(200);

      // They see the card, so changing it is forbidden (403); recordings they do not see at all (404)
      const as = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
        test.app.inject({ method, url, headers: { cookie: learner.cookie }, payload });
      expect((await as('PATCH', `/learn/cards/${card.id}`, { front: 'mine' })).statusCode).toBe(403);
      expect((await as('DELETE', `/learn/cards/${card.id}`)).statusCode).toBe(403);
      expect((await as('GET', '/learn/cards')).statusCode).toBe(403);
      expect((await as('GET', '/learn/sources')).statusCode).toBe(403);
      expect((await as('POST', '/learn/cards', { sourceId: source.id, startMs: 0, endMs: 1000, front: 'a', back: 'b' })).statusCode).toBe(403);
      expect((await as('PATCH', `/learn/sources/${source.id}`, { title: 'Mine now' })).statusCode).toBe(404);
      expect((await as('GET', `/learn/sources/${source.id}/audio`)).statusCode).toBe(404);
      expect((await as('POST', '/learn/labels', { name: 'Mine', color: 'coral' })).statusCode).toBe(403);
      expect(await test.app.sql`SELECT front FROM learn_cards WHERE id = ${card.id}`).toEqual([{ front: 'smahli' }]);
    });

    it('shows an account outside the set nothing of it, as if it were not there', async () => {
      const editor = await test.login(EDITOR);
      const outsider = await test.login();
      const card = await createCard(editor.cookie, (await upload(editor.cookie)).json<LearnSourceDto>().id);

      expect((await get(outsider.cookie, '/learn/browse')).json<LearnBrowseDto>().cards).toEqual([]);
      expect((await get(outsider.cookie, '/learn/words')).json<LearnWordsDto>().words).toEqual([]);
      expect((await get(outsider.cookie, '/learn/review-queue')).json<LearnReviewQueueDto>().cards).toEqual([]);
      expect((await get(outsider.cookie, '/learn/practice')).json<LearnPracticeDto>().cards).toEqual([]);
      expect((await get(outsider.cookie, `/learn/clips/${card.clip}`)).statusCode).toBe(404);
      expect((await rate(outsider.cookie, card.id)).statusCode).toBe(404);
      expect(
        (await test.app.inject({ method: 'PATCH', url: `/learn/cards/${card.id}`, headers: { cookie: outsider.cookie }, payload: { front: 'x' } })).statusCode,
      ).toBe(404);
      expect((await get(outsider.cookie, '/learn/cards')).statusCode).toBe(404);
    });

    it('keeps each learner’s progress on a card their own', async () => {
      const editor = await test.login(EDITOR);
      const first = await test.login(LEARNER);
      const second = await test.login(LEARNER);
      const card = await createCard(editor.cookie, (await upload(editor.cookie)).json<LearnSourceDto>().id);

      const rated = (await rate(first.cookie, card.id, 4)).json<LearnQueueCardDto>();

      expect(rated).toMatchObject({ id: card.id, reps: 1, status: 'review' });
      expect((await get(first.cookie, '/learn/review-queue')).json<LearnReviewQueueDto>().cards).toEqual([]);
      // The other learner still has it new
      const [theirs] = (await get(second.cookie, '/learn/review-queue')).json<LearnReviewQueueDto>().cards;
      expect(theirs).toMatchObject({ id: card.id, reps: 0, status: 'new' });
      expect(await test.app.sql`SELECT user_id, reps FROM learn_progress WHERE card_id = ${card.id}`).toEqual([{ user_id: first.userId, reps: 1 }]);
      expect(await test.app.sql`SELECT user_id, was_new FROM learn_reviews WHERE card_id = ${card.id}`).toEqual([{ user_id: first.userId, was_new: true }]);
    });

    it('starts from new only once when a first rating comes twice at once', async () => {
      const editor = await test.login(EDITOR);
      const card = await createCard(editor.cookie, (await upload(editor.cookie)).json<LearnSourceDto>().id);

      const answers = await Promise.all([rate(editor.cookie, card.id), rate(editor.cookie, card.id)]);

      expect(answers.map(answer => answer.statusCode)).toEqual([200, 200]);
      expect(await test.app.sql`SELECT was_new FROM learn_reviews WHERE card_id = ${card.id} ORDER BY id`).toEqual([{ was_new: true }, { was_new: false }]);
      expect(await test.app.sql`SELECT reps FROM learn_progress WHERE card_id = ${card.id}`).toEqual([{ reps: 2 }]);
    });

    it('lets an admin edit a set they do not learn, but not learn it', async () => {
      const editor = await test.login(EDITOR);
      const admin = await test.login({ admin: true });
      const card = await createCard(editor.cookie, (await upload(editor.cookie)).json<LearnSourceDto>().id);

      expect((await get(admin.cookie, '/learn/words')).json<LearnWordsDto>().words.map(word => word.id)).toEqual([card.id]);
      expect((await get(admin.cookie, '/learn/review-queue')).json<LearnReviewQueueDto>().cards).toEqual([]);
      expect((await rate(admin.cookie, card.id)).statusCode).toBe(403);
      const edited = await test.app.inject({ method: 'PATCH', url: `/learn/cards/${card.id}`, headers: { cookie: admin.cookie }, payload: { back: 'sorry' } });
      expect(edited.statusCode).toBe(200);
    });
  });

  it('changes the title, link and creator of a source', async () => {
    const { cookie } = await test.login(EDITOR);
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
    const { cookie } = await test.login(EDITOR);
    const source = (await upload(cookie)).json<LearnSourceDto>();

    const response = await test.app.inject({ url: `/learn/sources/${source.id}/audio`, headers: { cookie, range: 'bytes=0-9' } });

    expect(response.statusCode).toBe(206);
    expect(response.rawPayload).toHaveLength(10);
    expect(response.headers['cache-control']).toBe('private, max-age=31536000, immutable');
  });

  it('deletes the audio of a deleted source', async () => {
    const { cookie } = await test.login(EDITOR);
    const before = await readdir(join(test.learnDir, 'sources'));
    const source = (await upload(cookie)).json<LearnSourceDto>();
    expect(await readdir(join(test.learnDir, 'sources'))).toHaveLength(before.length + 1);

    await test.app.inject({ method: 'DELETE', url: `/learn/sources/${source.id}`, headers: { cookie } });

    expect(await readdir(join(test.learnDir, 'sources'))).toEqual(before);
  });

  it('turns down an upload over 100 MB and keeps nothing of it', async () => {
    const { cookie } = await test.login(EDITOR);
    const uploads = async () => (await readdir(tmpdir())).filter(name => name.startsWith('learn-upload-'));
    const before = await uploads();
    const body = multipart({ title: 'Huge' }, { name: 'huge.mp4', data: Buffer.alloc(100 * 1024 * 1024 + 1), type: 'video/mp4' });

    const response = await test.app.inject({ method: 'POST', url: '/learn/sources', headers: { ...body.headers, cookie }, payload: body.payload });

    expect(response.statusCode).toBe(413);
    expect(await uploads()).toEqual(before);
  });

  it('turns down a creator with control characters in an upload, like PATCH does', async () => {
    const { cookie } = await test.login(EDITOR);

    const response = await upload(cookie, { title: 'x', creator: 'a\u0085b' });

    expect(response.statusCode).toBe(400);
  });

  it('takes a long file name as a shortened title when none is sent', async () => {
    const { cookie } = await test.login(EDITOR);
    const body = multipart({}, { name: `${'a'.repeat(200)}.mp4`, data: recording, type: 'video/mp4' });

    const response = await test.app.inject({ method: 'POST', url: '/learn/sources', headers: { ...body.headers, cookie }, payload: body.payload });

    expect(response.statusCode).toBe(201);
    expect(response.json<LearnSourceDto>().title).toBe('a'.repeat(120));
  });

  it('does not let ffmpeg follow a playlist disguised as a video', async () => {
    const { cookie } = await test.login(EDITOR);
    const playlist = Buffer.from('#EXTM3U\n#EXTINF:1,\nfile:///etc/hostname\n');
    const body = multipart({ title: 'x' }, { name: 'reel.mp4', data: playlist, type: 'video/mp4' });

    const response = await test.app.inject({ method: 'POST', url: '/learn/sources', headers: { ...body.headers, cookie }, payload: body.payload });

    expect(response.statusCode).toBe(415);
  });

  it('turns an upload into a source with its link and creator', async () => {
    const { cookie } = await test.login(EDITOR);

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
    const { cookie } = await test.login(EDITOR);

    const response = await upload(cookie, { title: 'x', reelUrl: 'javascript:alert(1)' });

    expect(response.statusCode).toBe(400);
  });

  it('turns down an upload without audio', async () => {
    const { cookie } = await test.login(EDITOR);
    const body = multipart({ title: 'x' }, { name: 'notes.txt', data: Buffer.from('hello'), type: 'text/plain' });

    const response = await test.app.inject({ method: 'POST', url: '/learn/sources', headers: { ...body.headers, cookie }, payload: body.payload });

    expect(response.statusCode).toBe(415);
  });

  it('cuts a card from a source and serves its clip only to the set, with ranges', async () => {
    const owner = await test.login(EDITOR);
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
    expect((await test.app.inject({ url: '/learn/cards', headers: { cookie: other.cookie } })).statusCode).toBe(404);
  });

  it('keeps clips between 0.2 and 15 seconds and inside the recording', async () => {
    const { cookie } = await test.login(EDITOR);
    const source = (await upload(cookie)).json<LearnSourceDto>();
    const post = (startMs: number, endMs: number) =>
      test.app.inject({ method: 'POST', url: '/learn/cards', headers: { cookie }, payload: { sourceId: source.id, startMs, endMs, front: 'a', back: 'b' } });

    expect((await post(0, 100)).statusCode).toBe(400);
    expect((await post(1000, 9000)).statusCode).toBe(400);
  });

  it('cuts a new clip under a new name when the range changes', async () => {
    const { cookie } = await test.login(EDITOR);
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
    const { cookie } = await test.login(EDITOR);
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
    const { cookie } = await test.login(EDITOR);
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
    const { cookie } = await test.login(EDITOR);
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

  it('lets nobody but an editor mark a recording done', async () => {
    const owner = await test.login(EDITOR);
    const other = await test.login(LEARNER);
    const source = (await upload(owner.cookie)).json<LearnSourceDto>();

    const response = await test.app.inject({ method: 'POST', url: `/learn/sources/${source.id}/done`, headers: { cookie: other.cookie } });
    expect(response.statusCode).toBe(404);
    expect((await test.app.inject({ url: `/learn/sources/${source.id}/audio`, headers: { cookie: owner.cookie } })).statusCode).toBe(200);
    expect((await test.app.inject({ method: 'POST', url: `/learn/sources/${source.id}/done` })).statusCode).toBe(401);
  });

  it('reviews a card: schedules it, logs the review, and takes it out of the queue', async () => {
    const { cookie } = await test.login(EDITOR);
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

  it('turns down ratings outside 1–4 and cards of other sets', async () => {
    const owner = await test.login(EDITOR);
    const other = await test.login();
    const source = (await upload(owner.cookie)).json<LearnSourceDto>();
    const card = await createCard(owner.cookie, source.id);
    const rate = (cookie: string, rating: number) =>
      test.app.inject({ method: 'POST', url: `/learn/cards/${card.id}/review`, headers: { cookie }, payload: { rating } });

    expect((await rate(owner.cookie, 5)).statusCode).toBe(400);
    expect((await rate(other.cookie, 3)).statusCode).toBe(404);
  });

  it('brings all new cards, with no daily limit', async () => {
    const { cookie } = await test.login(EDITOR);
    const source = (await upload(cookie)).json<LearnSourceDto>();
    const cards: LearnCardDto[] = [];
    for (let i = 0; i < 12; i++) cards.push(await createCard(cookie, source.id, `word ${i}`));

    const queue = (await test.app.inject({ url: '/learn/review-queue', headers: { cookie } })).json<LearnReviewQueueDto>();

    expect(queue.cards.map(c => c.front)).toEqual(cards.map(c => c.front));
  });

  describe('labels', () => {
    async function createLabel(cookie: string, name: string, color = 'coral') {
      const response = await test.app.inject({ method: 'POST', url: '/learn/labels', headers: { cookie }, payload: { name, color } });
      expect(response.statusCode).toBe(201);
      return response.json<LearnLabelDto>();
    }

    const range = { startMs: 500, endMs: 1300 };

    function labelAllCards(cookie: string, sourceId: string, change: { add?: number[]; remove?: number[] }) {
      return test.app.inject({
        method: 'PATCH',
        url: `/learn/sources/${sourceId}/card-labels`,
        headers: { cookie },
        payload: { add: change.add ?? [], remove: change.remove ?? [] },
      });
    }

    function patchCard(cookie: string, cardId: string, payload: object) {
      return test.app.inject({ method: 'PATCH', url: `/learn/cards/${cardId}`, headers: { cookie }, payload });
    }

    const queue = async (cookie: string, query = '') =>
      (await test.app.inject({ url: `/learn/review-queue${query}`, headers: { cookie } })).json<LearnReviewQueueDto>().cards.map(c => c.front);

    it('starts with the agreed topics, in alphabetical order', async () => {
      const { cookie } = await test.login(EDITOR);

      const labels = (await test.app.inject({ url: '/learn/labels', headers: { cookie } })).json<LearnLabelDto[]>();

      expect(labels).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Shopping & souk', color: 'coral' })]));
      const names = labels.map(label => label.name);
      expect(names).toEqual([...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
    });

    it('creates, renames, recolours and deletes a label, one name only once', async () => {
      const { cookie } = await test.login(EDITOR);
      const label = await createLabel(cookie, '  Weather  ', 'sky');
      expect(label).toMatchObject({ name: 'Weather', color: 'sky' });

      const same = await test.app.inject({ method: 'POST', url: '/learn/labels', headers: { cookie }, payload: { name: 'weather', color: 'mint' } });
      expect(same.statusCode).toBe(409);

      const patch = (payload: object) => test.app.inject({ method: 'PATCH', url: `/learn/labels/${label.id}`, headers: { cookie }, payload });
      expect((await patch({ name: 'Weather & seasons', color: 'amber' })).json<LearnLabelDto>()).toEqual({
        id: label.id,
        name: 'Weather & seasons',
        color: 'amber',
      });
      expect((await patch({ color: 'pink' })).statusCode).toBe(400);
      expect((await patch({ name: 'Questions' })).statusCode).toBe(409);

      const remove = () => test.app.inject({ method: 'DELETE', url: `/learn/labels/${label.id}`, headers: { cookie } });
      expect((await remove()).statusCode).toBe(204);
      expect((await remove()).statusCode).toBe(404);
    });

    it('gives a card its labels when it is cut, and changes them on their own', async () => {
      const { cookie } = await test.login(EDITOR);
      const source = (await upload(cookie)).json<LearnSourceDto>();
      const [a, b] = [await createLabel(cookie, `A ${source.id.slice(0, 8)}`), await createLabel(cookie, `B ${source.id.slice(0, 8)}`)];

      const card = await createCard(cookie, source.id, 'smahli', range, [b.id, a.id]);
      expect(card.labelIds).toEqual([a.id, b.id]);
      expect((await createCard(cookie, source.id, 'safi')).labelIds).toEqual([]);

      expect((await patchCard(cookie, card.id, { labelIds: [b.id] })).json<LearnCardDto>().labelIds).toEqual([b.id]);
      // Text alone leaves the labels as they are
      const renamed = (await patchCard(cookie, card.id, { front: 'smehli' })).json<LearnCardDto>();
      expect(renamed).toMatchObject({ front: 'smehli', labelIds: [b.id] });

      // A label that does not exist changes nothing, and cuts no card
      expect((await patchCard(cookie, card.id, { labelIds: [a.id, 2_000_000_000] })).statusCode).toBe(400);
      const cards = (await test.app.inject({ url: '/learn/cards', headers: { cookie } })).json<LearnCardDto[]>();
      expect(cards.find(c => c.id === card.id)?.labelIds).toEqual([b.id]);
      const unknown = await test.app.inject({
        method: 'POST',
        url: '/learn/cards',
        headers: { cookie },
        payload: { sourceId: source.id, ...range, front: 'la', back: 'no', labelIds: [2_000_000_000] },
      });
      expect(unknown.statusCode).toBe(400);
      expect(await test.app.sql`SELECT 1 FROM learn_cards WHERE source_id = ${source.id} AND front = 'la'`).toHaveLength(0);
    });

    it('shows on a recording the labels of its cards, each once', async () => {
      const { cookie } = await test.login(EDITOR);
      const source = (await upload(cookie)).json<LearnSourceDto>();
      expect(source.labelIds).toEqual([]);
      const [a, b] = [await createLabel(cookie, `A ${source.id.slice(0, 8)}`), await createLabel(cookie, `B ${source.id.slice(0, 8)}`)];
      await createCard(cookie, source.id, 'smahli', range, [b.id]);
      await createCard(cookie, source.id, 'safi', range, [a.id, b.id]);

      const listed = (await test.app.inject({ url: '/learn/sources', headers: { cookie } })).json<LearnSourceDto[]>();
      expect(listed.find(s => s.id === source.id)?.labelIds).toEqual([a.id, b.id]);
    });

    it('labels every card of a recording at once, keeping what sets single cards apart', async () => {
      const { cookie } = await test.login(EDITOR);
      const source = (await upload(cookie)).json<LearnSourceDto>();
      const [a, b, c] = [
        await createLabel(cookie, `A ${source.id.slice(0, 8)}`),
        await createLabel(cookie, `B ${source.id.slice(0, 8)}`),
        await createLabel(cookie, `C ${source.id.slice(0, 8)}`),
      ];
      const single = await createCard(cookie, source.id, 'smahli', range, [c.id]);
      const plain = await createCard(cookie, source.id, 'safi');
      const other = await createCard(cookie, (await upload(cookie)).json<LearnSourceDto>().id, 'daba');
      const labelsOf = async () =>
        Object.fromEntries((await test.app.inject({ url: '/learn/cards', headers: { cookie } })).json<LearnCardDto[]>().map(card => [card.id, card.labelIds]));

      const added = await labelAllCards(cookie, source.id, { add: [a.id, b.id] });
      expect(added.json<LearnSourceDto>().labelIds).toEqual([a.id, b.id, c.id]);
      expect(await labelsOf()).toMatchObject({ [single.id]: [a.id, b.id, c.id], [plain.id]: [a.id, b.id], [other.id]: [] });

      // Twice changes nothing more; removing takes only that label
      await labelAllCards(cookie, source.id, { add: [a.id, b.id] });
      await labelAllCards(cookie, source.id, { remove: [b.id] });
      expect(await labelsOf()).toMatchObject({ [single.id]: [a.id, c.id], [plain.id]: [a.id] });

      expect((await labelAllCards(cookie, source.id, { add: [a.id], remove: [a.id] })).statusCode).toBe(400);
      expect((await labelAllCards(cookie, source.id, { add: [b.id, 2_000_000_000] })).statusCode).toBe(400);
      expect(await labelsOf()).toMatchObject({ [single.id]: [a.id, c.id], [plain.id]: [a.id] });
    });

    it('lets only editors label a recording or card', async () => {
      const owner = await test.login(EDITOR);
      const other = await test.login(LEARNER);
      const source = (await upload(owner.cookie)).json<LearnSourceDto>();
      const label = await createLabel(owner.cookie, `Mine ${source.id.slice(0, 8)}`);
      const card = await createCard(owner.cookie, source.id);

      expect((await labelAllCards(other.cookie, source.id, { add: [label.id] })).statusCode).toBe(404);
      expect((await patchCard(other.cookie, card.id, { labelIds: [label.id] })).statusCode).toBe(403);
      expect(await test.app.sql`SELECT 1 FROM learn_card_labels WHERE card_id = ${card.id}`).toHaveLength(0);
    });

    it('brings the cards with any of the chosen labels, also from one recording', async () => {
      const { cookie } = await test.login(EDITOR);
      // One reel with words of different topics (ADR 0010)
      const reel = (await upload(cookie, { title: 'Mixed reel' })).json<LearnSourceDto>();
      const shopping = await createLabel(cookie, `Shopping ${reel.id.slice(0, 8)}`);
      const home = await createLabel(cookie, `Home ${reel.id.slice(0, 8)}`);
      await createCard(cookie, reel.id, 'bshhal', range, [shopping.id]);
      await createCard(cookie, reel.id, 'kuzina', range, [home.id]);
      await createCard(cookie, reel.id, 'taxi');

      expect(await queue(cookie, `?labels=${shopping.id}`)).toEqual(['bshhal']);
      expect(await queue(cookie, `?labels=${shopping.id},${home.id}`)).toEqual(['bshhal', 'kuzina']);
      expect(await queue(cookie)).toEqual(['bshhal', 'kuzina', 'taxi']);
      expect((await test.app.inject({ url: '/learn/review-queue?labels=one', headers: { cookie } })).statusCode).toBe(400);
    });

    it('keeps a card when its label is deleted', async () => {
      const { cookie } = await test.login(EDITOR);
      const source = (await upload(cookie)).json<LearnSourceDto>();
      const label = await createLabel(cookie, `Gone ${source.id.slice(0, 8)}`);
      await createCard(cookie, source.id, 'safi', range, [label.id]);

      await test.app.inject({ method: 'DELETE', url: `/learn/labels/${label.id}`, headers: { cookie } });

      const listed = (await test.app.inject({ url: '/learn/sources', headers: { cookie } })).json<LearnSourceDto[]>();
      expect(listed.find(s => s.id === source.id)?.labelIds).toEqual([]);
      expect(await queue(cookie)).toEqual(['safi']);
    });

    it('picks a practice round of the chosen labels, due or not, without changing anything', async () => {
      const { cookie } = await test.login(EDITOR);
      const source = (await upload(cookie)).json<LearnSourceDto>();
      const label = await createLabel(cookie, `Practice ${source.id.slice(0, 8)}`);
      const learned = await createCard(cookie, source.id, 'wakha', range, [label.id]);
      await createCard(cookie, source.id, 'mzyan', range, [label.id]);
      await createCard(cookie, source.id, 'daba');
      // Not due for days
      await test.app.inject({ method: 'POST', url: `/learn/cards/${learned.id}/review`, headers: { cookie }, payload: { rating: 4 } });
      const progress = () => test.app.sql`SELECT card_id, due, reps FROM learn_progress ORDER BY card_id`;
      const before = await progress();

      const round = (await test.app.inject({ url: `/learn/practice?labels=${label.id}`, headers: { cookie } })).json<LearnPracticeDto>();

      expect(round.cards.map(c => c.front).sort()).toEqual(['mzyan', 'wakha']);
      expect(await progress()).toEqual(before);
    });

    it('brings every card of the chosen labels to browse, more than a practice round', async () => {
      const { cookie } = await test.login(EDITOR);
      const source = (await upload(cookie)).json<LearnSourceDto>();
      const label = await createLabel(cookie, `Browse ${source.id.slice(0, 8)}`);
      for (let i = 0; i < 21; i++) await createCard(cookie, source.id, `word ${i}`, range, [label.id]);
      await createCard(cookie, source.id, 'daba');

      const response = await test.app.inject({ url: `/learn/browse?labels=${label.id}`, headers: { cookie } });

      expect(response.statusCode).toBe(200);
      const cards = response.json<LearnBrowseDto>().cards;
      expect(cards).toHaveLength(21);
      expect(cards.every(card => card.labelIds.includes(label.id))).toBe(true);
      expect((await test.app.inject({ url: '/learn/browse?labels=abc', headers: { cookie } })).statusCode).toBe(400);
    });

    it('lists every word in order, with its recording and its own labels', async () => {
      const { cookie } = await test.login(EDITOR);
      const labelled = (await upload(cookie)).json<LearnSourceDto>();
      const gone = (await upload(cookie)).json<LearnSourceDto>();
      const label = await createLabel(cookie, `Words ${labelled.id.slice(0, 8)}`);
      await createCard(cookie, labelled.id, 'Smahli', range, [label.id]);
      await createCard(cookie, labelled.id, '3afak');
      await createCard(cookie, gone.id, 'bzaf', range, [label.id]);
      await test.app.inject({ method: 'DELETE', url: `/learn/sources/${gone.id}`, headers: { cookie } });

      const response = await test.app.inject({ url: '/learn/words', headers: { cookie } });

      expect(response.statusCode).toBe(200);
      const words = response.json<LearnWordsDto>().words;
      expect(words.map(word => [word.front, word.sourceTitle, word.labelIds])).toEqual([
        ['3afak', labelled.title, []],
        ['bzaf', null, [label.id]],
        ['Smahli', labelled.title, [label.id]],
      ]);
    });

    it('practises at most 20 cards a round', async () => {
      const { cookie } = await test.login(EDITOR);
      const source = (await upload(cookie)).json<LearnSourceDto>();
      for (let i = 0; i < 21; i++) await createCard(cookie, source.id, `word ${i}`);

      const round = (await test.app.inject({ url: '/learn/practice', headers: { cookie } })).json<LearnPracticeDto>();

      expect(round.cards).toHaveLength(20);
    });
  });

  it('deletes a card with its clip', async () => {
    const { cookie } = await test.login(EDITOR);
    const source = (await upload(cookie)).json<LearnSourceDto>();
    const card = await createCard(cookie, source.id);

    expect((await test.app.inject({ method: 'DELETE', url: `/learn/cards/${card.id}`, headers: { cookie } })).statusCode).toBe(204);

    expect((await test.app.inject({ url: `/learn/clips/${card.clip}`, headers: { cookie } })).statusCode).toBe(404);
    expect((await test.app.inject({ url: '/learn/sources', headers: { cookie } })).json<LearnSourceDto[]>()[0].cardCount).toBe(0);
  });
});
