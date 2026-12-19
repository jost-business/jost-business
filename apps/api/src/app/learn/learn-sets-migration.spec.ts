import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { LearnReviewQueueDto, LearnSourceDto, LearnWordsDto } from '@jost/models';
import { createTestApp, type TestApp } from '../../test/test-app';

/** Migration 014 (ADR 0013): cards move into the Darija set, what their owner learned stays theirs. */
describe('migration 014: learn sets with per-user progress', () => {
  let test: TestApp;
  const owner = randomUUID();
  const bystander = randomUUID();
  // A second account with cards of its own, and one with only a recording
  const second = randomUUID();
  const recorder = randomUUID();
  const source = randomUUID();
  const secondCard = randomUUID();
  const learned = randomUUID();
  const fresh = randomUUID();
  const token = randomBytes(32).toString('base64url');
  const cookie = `__Host-session=${token}`;

  beforeAll(async () => {
    test = await createTestApp({
      upTo: '013_user_roles.sql',
      run: async sql => {
        await sql`INSERT INTO users (id, email, name, password_hash, learn_public) VALUES
          (${owner}, 'owner@test', 'Owner', 'x', true), (${bystander}, 'bystander@test', 'Bystander', 'x', false),
          (${second}, 'second@test', 'Second', 'x', false), (${recorder}, 'recorder@test', 'Recorder', 'x', false)`;
        await sql`INSERT INTO user_roles (user_id, role) VALUES (${owner}, 'admin')`;
        await sql`INSERT INTO sessions (id, user_id, expires_at)
          VALUES (${createHash('sha256').update(token).digest('hex')}, ${owner}, now() + interval '1 day')`;
        await sql`INSERT INTO learn_sources (id, user_id, title, audio_file, duration_ms) VALUES (${source}, ${owner}, 'Old reel', 'old.m4a', 4000)`;
        const card = { user_id: owner, source_id: source, start_ms: 0, end_ms: 1000, back: 'meaning', stability: 0, stability_fast: 0, difficulty: 0 };
        await sql`INSERT INTO learn_cards ${sql([
          {
            ...card,
            id: learned,
            front: 'wakha',
            clip_file: 'learned.m4a',
            due: new Date('2030-05-01T08:00:00Z'),
            stability: 40.5,
            stability_fast: 3.25,
            difficulty: 5.5,
            fsrs_state: 2,
            schedule_status: 'review',
            scheduled_days: 40,
            learning_step: 0,
            reps: 3,
            lapses: 1,
            last_review_at: new Date('2030-03-22T08:00:00Z'),
          },
          {
            ...card,
            id: fresh,
            front: 'daba',
            clip_file: 'fresh.m4a',
            due: new Date('2020-01-01T00:00:00Z'),
            fsrs_state: 0,
            schedule_status: 'new',
            scheduled_days: 0,
            learning_step: 0,
            reps: 0,
            lapses: 0,
            last_review_at: null,
          },
        ])}`;
        await sql`INSERT INTO learn_sources (id, user_id, title, audio_file, duration_ms) VALUES (${randomUUID()}, ${recorder}, 'Only a reel', 'reel.m4a', 4000)`;
        await sql`INSERT INTO learn_cards ${sql({
          ...card,
          user_id: second,
          source_id: null,
          id: secondCard,
          front: 'bzaf',
          clip_file: 'second.m4a',
          due: new Date('2031-01-01T00:00:00Z'),
          fsrs_state: 2,
          schedule_status: 'review',
          scheduled_days: 10,
          learning_step: 0,
          reps: 1,
          lapses: 0,
          last_review_at: new Date('2030-12-22T00:00:00Z'),
        })}`;
        await sql`INSERT INTO learn_reviews (card_id, rating, was_new, state_before, state_after)
          VALUES (${learned}, 3, false, ${sql.json({})}, ${sql.json({})}), (${secondCard}, 4, true, ${sql.json({})}, ${sql.json({})})`;
      },
    });
  });

  afterAll(() => test?.close());

  it('keeps what the owner learned, due dates unchanged, and makes them a learner of Darija', async () => {
    const words = (await test.app.inject({ url: '/learn/sets/darija/words', headers: { cookie } })).json<LearnWordsDto>().words;

    expect(
      words
        .filter(word => word.id !== secondCard)
        .map(({ id, language, status, due, reps, lapses, lastReviewAt }) => ({ id, language, status, due, reps, lapses, lastReviewAt })),
    ).toEqual([
      { id: fresh, language: 'darija', status: 'new', due: expect.any(String), reps: 0, lapses: 0, lastReviewAt: null },
      {
        id: learned,
        language: 'darija',
        status: 'review',
        due: '2030-05-01T08:00:00.000Z',
        reps: 3,
        lapses: 1,
        lastReviewAt: '2030-03-22T08:00:00.000Z',
      },
    ]);
    // Migration 020 turns Learn SRS off for every member (ADR 0017): the progress waits for it
    const review = () => test.app.inject({ url: '/learn/sets/darija/review-queue', headers: { cookie } });
    expect((await review()).statusCode).toBe(403);
    await test.app.sql`UPDATE learn_set_members SET srs = true WHERE user_id = ${owner}`;
    // Not due until 2030: only the new card is in the queue
    const queue = (await review()).json<LearnReviewQueueDto>();
    expect(queue.cards.map(card => card.id).sort()).toEqual([fresh, secondCard].sort());
    expect(await test.app.sql`SELECT user_id FROM learn_set_members WHERE language = 'darija' ORDER BY user_id`).toEqual(
      [owner, second, recorder].sort().map(user_id => ({ user_id })),
    );
  });

  it("shows each owner the other's cards as new, their own as learned", async () => {
    const progress = await test.app.sql`SELECT user_id, card_id, due FROM learn_progress ORDER BY due`;
    expect(progress).toEqual([
      { user_id: owner, card_id: learned, due: new Date('2030-05-01T08:00:00Z') },
      { user_id: second, card_id: secondCard, due: new Date('2031-01-01T00:00:00Z') },
    ]);
    // The owner has not learned the second account's card: it is new and in their queue
    const words = (await test.app.inject({ url: '/learn/sets/darija/words', headers: { cookie } })).json<LearnWordsDto>().words;
    expect(words.find(word => word.id === secondCard)).toMatchObject({ status: 'new', reps: 0 });
  });

  it('names the owner as the rater of the old reviews', async () => {
    expect(await test.app.sql`SELECT card_id, user_id FROM learn_reviews ORDER BY id`).toEqual([
      { card_id: learned, user_id: owner },
      { card_id: secondCard, user_id: second },
    ]);
  });

  it('moves the recording into Darija and keeps it editable', async () => {
    const sources = (await test.app.inject({ url: '/learn/sets/darija/sources', headers: { cookie } })).json<LearnSourceDto[]>();
    expect(sources.find(known => known.id === source)?.cardCount).toBe(2);
    expect(sources).toHaveLength(2);
  });

  it('drops the shared account of ADR 0011', async () => {
    const columns = await test.app.sql`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE (table_name = 'users' AND column_name = 'learn_public') OR (table_name IN ('learn_cards', 'learn_sources') AND column_name = 'user_id')
    `;
    expect(columns).toEqual([]);
  });
});
