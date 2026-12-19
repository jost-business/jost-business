import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { LearnWishDto, LearnWishRecordedDto, LearnWordsDto } from '@jost/models';
import { createTestApp, multipart, type TestApp } from '../../test/test-app';
import type { AccessEvent } from '../plugins/access-events';

const run = promisify(execFile);

/** What a phone sends: a second of quiet, the word (a 0.6 s tone), 1.5 s of quiet; WebM/Opus like Chrome records. */
async function spokenWord(dir: string, toneSeconds = 0.6, quietBefore = 1): Promise<Buffer> {
  const file = join(dir, `word-${toneSeconds}-${quietBefore}.webm`);
  const quiet = (seconds: number) => ['-f', 'lavfi', '-i', `anullsrc=r=48000:cl=mono:d=${seconds}`];
  await run('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    ...quiet(quietBefore),
    '-f',
    'lavfi',
    '-i',
    `sine=f=440:d=${toneSeconds}:r=48000`,
    ...quiet(1.5),
    '-filter_complex',
    '[0][1][2]concat=n=3:v=0:a=1',
    '-c:a',
    'libopus',
    file,
  ]);
  return readFile(file);
}

describe('word wishes (ADR 0014)', () => {
  let test: TestApp;
  let files: string;
  let word: Buffer;
  let learner: { userId: string; cookie: string };
  let otherLearner: { userId: string; cookie: string };
  let speaker: { userId: string; cookie: string };
  let germanSpeaker: { userId: string; cookie: string };
  let admin: { userId: string; cookie: string };

  beforeAll(async () => {
    test = await createTestApp();
    files = await mkdtemp(join(tmpdir(), 'learn-wishes-'));
    word = await spokenWord(files);
    learner = await test.login({ sets: ['darija'] });
    otherLearner = await test.login({ sets: ['darija'] });
    speaker = await test.login({ sets: ['german'], speaks: ['darija'] });
    germanSpeaker = await test.login({ speaks: ['german'] });
    admin = await test.login({ admin: true });
  });

  beforeEach(async () => {
    await test.app.sql`DELETE FROM learn_word_wishes`;
    await test.app.sql`DELETE FROM learn_cards`;
  });

  afterAll(async () => {
    await test?.close();
    if (files) await rm(files, { recursive: true, force: true });
  });

  function wish(cookie: string, meaning: string, labelIds?: number[], language = 'darija') {
    return test.app.inject({ method: 'POST', url: `/learn/sets/${language}/wishes`, headers: { cookie }, payload: { meaning, ...(labelIds && { labelIds }) } });
  }

  async function wished(cookie: string, meaning: string, labelIds?: number[]): Promise<LearnWishDto> {
    const response = await wish(cookie, meaning, labelIds);
    expect(response.statusCode).toBe(201);
    return response.json<LearnWishDto>();
  }

  function record(cookie: string, wishId: string, fields: Record<string, string> = { front: '3afak' }, data = word) {
    const body = multipart(fields, { name: 'word.webm', data, type: 'audio/webm' });
    return test.app.inject({ method: 'POST', url: `/learn/wishes/${wishId}/card`, headers: { ...body.headers, cookie }, payload: body.payload });
  }

  const list = async (cookie: string, url = '/learn/sets/darija/wishes') => (await test.app.inject({ url, headers: { cookie } })).json<LearnWishDto[]>();

  /** The events each account's open streams got. */
  function listen(...accounts: { userId: string }[]): Map<string, AccessEvent[]> {
    const got = new Map<string, AccessEvent[]>();
    for (const { userId } of accounts) {
      const events: AccessEvent[] = [];
      got.set(userId, events);
      const stop = test.app.accessEvents.subscribe(userId, event => events.push(event));
      onTestFinished(stop);
    }
    return got;
  }

  it('a learner wishes for a word; its speakers and the admins see it, other learners do not', async () => {
    const [label] = await test.app.sql<{ id: number }[]>`INSERT INTO learn_labels (name, color) VALUES ('Food', 'mint') RETURNING id`;
    const made = await wished(learner.cookie, '  please ', [label.id]);
    expect(made).toMatchObject({ language: 'darija', meaning: 'please', labelIds: [label.id], wishedBy: 'Test', canWithdraw: true });

    expect((await list(learner.cookie)).map(w => w.meaning)).toEqual(['please']);
    // Another learner of the set waits only for their own words
    expect(await list(otherLearner.cookie)).toEqual([]);
    expect((await list(admin.cookie)).map(w => [w.meaning, w.canWithdraw])).toEqual([['please', true]]);
    expect((await list(speaker.cookie, '/learn/wishes/to-record')).map(w => w.meaning)).toEqual(['please']);
    // Speaking German gives nothing to record in Darija
    expect(await list(germanSpeaker.cookie, '/learn/wishes/to-record')).toEqual([]);
    expect(await list(learner.cookie, '/learn/wishes/to-record')).toEqual([]);
  });

  it('refuses a meaning the set has a card or a wish for, naming it', async () => {
    await wished(learner.cookie, 'thank you');
    const again = await wish(otherLearner.cookie, 'Thank You');
    expect(again.statusCode).toBe(409);
    expect(again.json().message).toBe('Someone asked for this word already: it becomes a card once a speaker records it');

    await test.app.sql`
      INSERT INTO learn_cards (id, language, front, back, start_ms, end_ms, clip_file)
      VALUES (gen_random_uuid(), 'darija', 'bslama', 'goodbye', 0, 1000, 'x.m4a')
    `;
    const known = await wish(learner.cookie, 'Goodbye');
    expect(known.statusCode).toBe(409);
    expect(known.json().message).toBe('Darija has this word already: bslama (goodbye)');
    // Another set may have the same meaning
    expect((await wish(speaker.cookie, 'goodbye', undefined, 'german')).statusCode).toBe(201);
  });

  it('takes the word written ahead with its notes, and shows it to the speaker', async () => {
    const send = (payload: Record<string, unknown>) =>
      test.app.inject({ method: 'POST', url: '/learn/sets/darija/wishes', headers: { cookie: admin.cookie }, payload });
    const made = await send({ meaning: 'please', front: ' 3afak ', usage: '  ', example: ' 3afak, gul liya… ' });
    expect(made.statusCode).toBe(201);
    expect(made.json()).toMatchObject({ meaning: 'please', front: '3afak', usage: null, example: '3afak, gul liya…' });
    expect((await list(speaker.cookie, '/learn/wishes/to-record')).map(w => [w.front, w.usage, w.example])).toEqual([['3afak', null, '3afak, gul liya…']]);
    // Without the word, the wish is as before
    expect((await wished(learner.cookie, 'water')).front).toBeNull();
    // The word written ahead is the learner's card to come: they see only their own wish
    expect((await list(learner.cookie)).map(w => w.meaning)).toEqual(['water']);
    // Like a card's front: one line, not blank
    expect((await send({ meaning: 'bread', front: '   ' })).statusCode).toBe(400);
    expect((await send({ meaning: 'bread', front: 'khobz\nzwin' })).statusCode).toBe(400);
  });

  it('refuses a label that does not exist', async () => {
    expect((await wish(learner.cookie, 'water', [999_999])).statusCode).toBe(400);
  });

  it('a speaker records a wish: the silence is trimmed and it becomes a card with its labels', async () => {
    const [label] = await test.app.sql<{ id: number }[]>`INSERT INTO learn_labels (name, color) VALUES ('Polite', 'sky') RETURNING id`;
    const made = await wished(learner.cookie, 'please', [label.id]);
    const events = listen(learner, otherLearner, speaker, admin, germanSpeaker);

    const response = await record(speaker.cookie, made.id, { front: ' 3afak ', usage: 'asking for something', example: '' });
    expect(response.statusCode).toBe(201);
    const recorded = response.json<LearnWishRecordedDto>();
    expect(recorded).toMatchObject({ front: '3afak', back: 'please' });
    // 0.6 s of tone, up to 50 ms of quiet each side, of 3.1 s recorded
    expect(recorded.durationMs).toBeGreaterThan(550);
    expect(recorded.durationMs).toBeLessThan(780);

    const cards = await test.app.inject({ url: '/learn/sets/darija/words', headers: { cookie: learner.cookie } });
    const [card] = cards.json<LearnWordsDto>().words;
    expect(card).toMatchObject({ id: recorded.cardId, front: '3afak', back: 'please', usage: 'asking for something', example: null, sourceId: null });
    expect(card.labelIds).toEqual([label.id]);
    expect(card.endMs - card.startMs).toBe(recorded.durationMs);
    const clip = await test.app.inject({ url: `/learn/clips/${card.clip}`, headers: { cookie: learner.cookie } });
    expect(clip.statusCode).toBe(200);

    expect(await list(learner.cookie)).toEqual([]);
    expect(Object.fromEntries(events)).toEqual({
      [learner.userId]: ['wishes-changed'],
      // Another learner of the set never saw the wish
      [otherLearner.userId]: [],
      [speaker.userId]: ['wishes-changed'],
      [admin.userId]: ['wishes-changed'],
      [germanSpeaker.userId]: [],
    });
  });

  it('a wish recorded or withdrawn meanwhile cannot be recorded again, and leaves no clip behind', async () => {
    const made = await wished(learner.cookie, 'water');
    const clips = async () => readdir(join(test.learnDir, 'clips'));
    const before = await clips();
    const [first, second] = await Promise.all([record(speaker.cookie, made.id), record(admin.cookie, made.id)]);
    const [won, lost] = [first, second].sort((a, b) => a.statusCode - b.statusCode);
    expect(won.statusCode).toBe(201);
    // 409 after waiting for the lock; 404 if the wish was gone before it was even asked about
    expect([404, 409]).toContain(lost.statusCode);
    expect((await clips()).length).toBe(before.length + 1);
  });

  it('turns down a recording with nothing to hear, or a word too long for a card', async () => {
    const made = await wished(learner.cookie, 'bread');
    const silence = join(files, 'silence.webm');
    await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=2', '-c:a', 'libopus', silence]);
    const quiet = await record(speaker.cookie, made.id, { front: 'khobz' }, await readFile(silence));
    expect(quiet.statusCode).toBe(422);
    expect(quiet.json().message).toBe('Nothing was heard in the recording: record the word again');

    const long = await record(speaker.cookie, made.id, { front: 'khobz' }, await spokenWord(files, 16));
    expect(long.statusCode).toBe(422);
    expect(long.json().message).toBe('A word can be at most 15 seconds long');

    const noWord = await record(speaker.cookie, made.id, { front: '  ' });
    expect(noWord.statusCode).toBe(400);
    expect((await list(learner.cookie)).map(w => w.meaning)).toEqual(['bread']);
  });

  it('reads only the first minute of a recording', async () => {
    const made = await wished(learner.cookie, 'late');
    // The word comes after 70 s of quiet: never decoded
    const late = await record(speaker.cookie, made.id, { front: 'm3ettel' }, await spokenWord(files, 0.6, 70));
    expect(late.statusCode).toBe(422);
    expect(late.json().message).toBe('Nothing was heard in the recording: record the word again');
  });

  it('refuses to record a wish whose word was captured meanwhile, and keeps no clip', async () => {
    const made = await wished(learner.cookie, 'salt');
    await test.app.sql`
      INSERT INTO learn_cards (id, language, front, back, start_ms, end_ms, clip_file)
      VALUES (gen_random_uuid(), 'darija', 'mel7a', 'Salt', 0, 1000, 'x.m4a')
    `;
    const before = await readdir(join(test.learnDir, 'clips'));
    const response = await record(speaker.cookie, made.id, { front: 'mel7' });
    expect(response.statusCode).toBe(409);
    expect(response.json().message).toBe('Darija has this word already: mel7a (Salt)');
    expect(await readdir(join(test.learnDir, 'clips'))).toEqual(before);
  });

  it('keeps the card and its clip when telling the open tabs fails afterwards', async () => {
    const made = await wished(learner.cookie, 'olive');
    vi.spyOn(test.app.accessEvents, 'notify').mockImplementationOnce(() => {
      throw new Error('stream gone');
    });
    const response = await record(speaker.cookie, made.id, { front: 'zitouna' });
    expect(response.statusCode).toBe(201);
    const [card] = await test.app.sql<{ clip_file: string }[]>`SELECT clip_file FROM learn_cards WHERE id = ${response.json<LearnWishRecordedDto>().cardId}`;
    expect(await readdir(join(test.learnDir, 'clips'))).toContain(card.clip_file);
  });

  it('the one who wished, and admins, withdraw a wish; others may not', async () => {
    const mine = await wished(learner.cookie, 'milk');
    const events = listen(learner, speaker);
    const remove = (cookie: string, id: string) => test.app.inject({ method: 'DELETE', url: `/learn/wishes/${id}`, headers: { cookie } });

    // Another learner may not even see it
    expect((await remove(otherLearner.cookie, mine.id)).statusCode).toBe(404);
    expect((await remove(speaker.cookie, mine.id)).statusCode).toBe(403);
    expect((await remove(germanSpeaker.cookie, mine.id)).statusCode).toBe(404);
    expect((await remove(learner.cookie, mine.id)).statusCode).toBe(204);
    expect(events.get(speaker.userId)).toEqual(['wishes-changed']);

    const other = await wished(otherLearner.cookie, 'tea');
    expect((await remove(admin.cookie, other.id)).statusCode).toBe(204);
    expect(await list(learner.cookie)).toEqual([]);
  });

  it('a speaker who does not learn the set cannot wish in it or see its cards', async () => {
    expect((await wish(speaker.cookie, 'sun')).statusCode).toBe(404);
    expect((await test.app.inject({ url: '/learn/sets/darija/words', headers: { cookie: speaker.cookie } })).statusCode).toBe(404);
  });
});
