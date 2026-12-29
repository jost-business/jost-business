import { randomUUID } from 'node:crypto';
import { type AdminAccountDto, type LearnerProgressDto, PASSWORD_RULE } from '@jost/models';
import { createTestApp, type TestApp } from '../../test/test-app';
import { streak } from '../accounts/progress';

const PASSWORD = 'Correct horse battery!';

describe('admin routes (ADR 0013)', () => {
  let test: TestApp;
  let admin: { userId: string; cookie: string };
  let user: { userId: string; cookie: string };
  let ip = 0;

  beforeAll(async () => {
    test = await createTestApp();
    admin = await test.login({ admin: true });
    user = await test.login({ sets: ['darija'] });
  });

  afterAll(() => test?.close());

  const call = (cookie: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    test.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });

  function logIn(email: string, password = PASSWORD) {
    return test.app.inject({
      method: 'POST',
      url: '/login',
      remoteAddress: `10.2.0.${++ip}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded', host: 'jost.business', 'sec-fetch-site': 'same-origin' },
      payload: new URLSearchParams({ email, password }).toString(),
    });
  }

  const newAccount = (overrides: object = {}) => ({
    email: `${randomUUID()}@test`,
    name: 'Fatima',
    password: PASSWORD,
    admin: false,
    sets: ['german'],
    srs: [],
    speaks: [],
    meals: false,
    ...overrides,
  });

  async function create(overrides: object = {}): Promise<AdminAccountDto> {
    const response = await call(admin.cookie, 'POST', '/admin/accounts', newAccount(overrides));
    expect(response.statusCode).toBe(201);
    return response.json<AdminAccountDto>();
  }

  it('creates an account with its sets, which then logs in and learns them', async () => {
    const email = `${randomUUID()}@Test`;
    const created = await create({ email, sets: ['german', 'darija'], srs: ['german'], speaks: ['darija'], meals: false });
    expect(created).toMatchObject({
      email: email.toLowerCase(),
      name: 'Fatima',
      admin: false,
      sets: ['darija', 'german'],
      srs: ['german'],
      speaks: ['darija'],
      meals: false,
      lastLoginAt: null,
      disabledAt: null,
    });
    expect(await test.app.sql`SELECT assigned_by FROM learn_set_members WHERE user_id = ${created.id}`).toEqual([
      { assigned_by: admin.userId },
      { assigned_by: admin.userId },
    ]);
    expect((await logIn(email)).statusCode).toBe(303);
  });

  it('refuses a password that breaks the rule, with the rule as the message', async () => {
    for (const password of ['Short!1A', 'no uppercase here!', 'NoSpecialChar1']) {
      const response = await call(admin.cookie, 'POST', '/admin/accounts', newAccount({ password }));
      expect({ password, status: response.statusCode, message: response.json().message }).toEqual({ password, status: 400, message: PASSWORD_RULE });
    }
  });

  it('refuses a second account with the same e-mail', async () => {
    const { email } = await create();
    const response = await call(admin.cookie, 'POST', '/admin/accounts', newAccount({ email: email.toUpperCase() }));
    expect(response.statusCode).toBe(409);
  });

  it('lists every account to an admin and hides the list and each account from a user', async () => {
    const listed = (await call(admin.cookie, 'GET', '/admin/accounts')).json<AdminAccountDto[]>();
    expect(listed.map(account => account.id)).toEqual(expect.arrayContaining([admin.userId, user.userId]));
    expect(listed.find(account => account.id === admin.userId)).toMatchObject({ admin: true });

    expect((await call(user.cookie, 'GET', '/admin/accounts')).statusCode).toBe(404);
    expect((await call(user.cookie, 'GET', `/admin/accounts/${admin.userId}`)).statusCode).toBe(404);
    expect((await call(user.cookie, 'GET', `/admin/accounts/${user.userId}/progress`)).statusCode).toBe(404);
  });

  it('changes name, role and sets, keeps when a kept set was assigned, and tells only that account', async () => {
    const account = await create({ sets: ['darija'] });
    const [before] = await test.app.sql`SELECT assigned_at FROM learn_set_members WHERE user_id = ${account.id}`;
    const told: string[] = [];
    const stopThem = test.app.accessEvents.subscribe(account.id, event => told.push(`them:${event}`));
    const stopOthers = test.app.accessEvents.subscribe(user.userId, event => told.push(`other:${event}`));

    const response = await call(admin.cookie, 'PUT', `/admin/accounts/${account.id}`, {
      name: ' Fatima Z. ',
      admin: true,
      sets: ['darija', 'german'],
      srs: ['darija'],
      speaks: ['german'],
      meals: false,
    });
    stopThem();
    stopOthers();

    expect(response.json()).toMatchObject({ name: 'Fatima Z.', admin: true, sets: ['darija', 'german'], srs: ['darija'], speaks: ['german'], meals: false });
    expect(await test.app.sql`SELECT assigned_at FROM learn_set_members WHERE user_id = ${account.id} AND language = 'darija'`).toEqual([before]);
    expect(told).toEqual(['them:access-changed']);

    const back = await call(admin.cookie, 'PUT', `/admin/accounts/${account.id}`, {
      name: 'Fatima',
      admin: false,
      sets: [],
      srs: [],
      speaks: [],
      meals: false,
    });
    expect(back.json()).toMatchObject({ admin: false, sets: [], srs: [], speaks: [], meals: false });
  });

  it('turns Learn SRS on and off per set, only for a set the account learns, which then rates or not', async () => {
    const email = `${randomUUID()}@test`;
    const account = await create({ email, sets: ['darija'] });
    expect(account.srs).toEqual([]);
    const session = (await logIn(email)).cookies.find(c => c.name === '__Host-session');
    const headers = { cookie: `${session?.name}=${session?.value}` };
    const queue = () => test.app.inject({ url: '/learn/sets/darija/review-queue', headers });
    const practice = () => test.app.inject({ url: '/learn/sets/darija/practice', headers });
    // A learner without it still sees the set, so is refused, not told it is not there
    expect((await queue()).statusCode).toBe(403);
    expect((await practice()).statusCode).toBe(403);

    const change = (body: object) =>
      call(admin.cookie, 'PUT', `/admin/accounts/${account.id}`, { name: 'Fatima', admin: false, speaks: [], meals: false, ...body });
    expect((await change({ sets: ['darija'], srs: ['darija'] })).json()).toMatchObject({ sets: ['darija'], srs: ['darija'] });
    expect((await queue()).statusCode).toBe(200);
    expect((await practice()).statusCode).toBe(200);

    const outside = await change({ sets: ['darija'], srs: ['german'] });
    expect({ status: outside.statusCode, message: outside.json().message }).toEqual({
      status: 400,
      message: 'Learn SRS can only be turned on for a set the account learns',
    });
    expect((await call(admin.cookie, 'POST', '/admin/accounts', newAccount({ sets: [], srs: ['german'] }))).statusCode).toBe(400);

    expect((await change({ sets: ['darija'], srs: [] })).json()).toMatchObject({ srs: [] });
    expect((await queue()).statusCode).toBe(403);
    expect((await practice()).statusCode).toBe(403);
  });

  it('answers 404 for an account that does not exist, even to an admin', async () => {
    const missing = randomUUID();
    expect(
      (await call(admin.cookie, 'PUT', `/admin/accounts/${missing}`, { name: 'X', admin: false, sets: [], srs: [], speaks: [], meals: false })).statusCode,
    ).toBe(404);
    expect((await call(admin.cookie, 'GET', `/admin/accounts/${missing}/progress`)).statusCode).toBe(404);
  });

  it('sets a new password: the old one and every session end, the new one logs in', async () => {
    const { email, id } = await create();
    const session = (await logIn(email)).cookies.find(c => c.name === '__Host-session');
    const cookie = `${session?.name}=${session?.value}`;

    expect((await call(admin.cookie, 'PUT', `/admin/accounts/${id}/password`, { password: 'short' })).json().message).toBe(PASSWORD_RULE);
    const told: string[] = [];
    const stop = test.app.accessEvents.subscribe(id, event => told.push(event));
    const changed = await call(admin.cookie, 'PUT', `/admin/accounts/${id}/password`, { password: 'Another one, longer!' });
    stop();
    expect(changed.statusCode).toBe(204);
    // Its open tabs go to the login page
    expect(told).toEqual(['access-changed']);

    expect((await test.app.inject({ url: '/auth/session', headers: { cookie } })).json().user).toBeNull();
    expect((await logIn(email)).statusCode).toBe(401);
    expect((await logIn(email, 'Another one, longer!')).statusCode).toBe(303);
  });

  it('deactivates and reactivates an account', async () => {
    const { id } = await create();
    const told: string[] = [];
    const stop = test.app.accessEvents.subscribe(id, event => told.push(event));
    const deactivated = await call(admin.cookie, 'POST', `/admin/accounts/${id}/deactivate`);
    stop();
    expect(deactivated.json<AdminAccountDto>().disabledAt).not.toBeNull();
    expect(told).toEqual(['access-changed']);
    const reactivated = await call(admin.cookie, 'POST', `/admin/accounts/${id}/reactivate`);
    expect(reactivated.json<AdminAccountDto>().disabledAt).toBeNull();
  });

  it("shows a learner's progress per set, from their own ratings only", async () => {
    const learner = await create({ sets: ['darija', 'german'] });
    const someoneElse = await create({ sets: ['darija'] });
    const source = randomUUID();
    await test.app.sql`INSERT INTO learn_sources (id, language, audio_file, duration_ms) VALUES (${source}, 'darija', 'p.m4a', 4000)`;
    const card = async (front: string) => {
      const id = randomUUID();
      await test.app.sql`
        INSERT INTO learn_cards (id, language, front, back, source_id, start_ms, end_ms, clip_file)
        VALUES (${id}, 'darija', ${front}, ${`${front} (en)`}, ${source}, 0, 1000, ${`${id}.m4a`})
      `;
      return id;
    };
    const progress = (userId: string, cardId: string, state: number, due: string, lapses: number) => test.app.sql`
      INSERT INTO learn_progress (user_id, card_id, due, stability, stability_fast, difficulty, fsrs_state, schedule_status,
        scheduled_days, learning_step, reps, lapses, last_review_at)
      VALUES (${userId}, ${cardId}, ${due}::timestamptz, 1, 1, 5, ${state}, 'x', 1, 0, 1, ${lapses}, now())
    `;
    const review = (userId: string, cardId: string, at: string) => test.app.sql`
      INSERT INTO learn_reviews (card_id, user_id, rating, reviewed_at, was_new, state_before, state_after)
      VALUES (${cardId}, ${userId}, 3, ${at}::timestamptz, false, '{}', '{}')
    `;
    const [learned, learning, hard, fresh] = [await card('wakha'), await card('bzaf'), await card('daba'), await card('shukran')];
    await progress(learner.id, learned, 2, '2099-01-01', 0);
    await progress(learner.id, learning, 1, '2000-01-01', 1);
    await progress(learner.id, hard, 3, '2000-01-01', 4);
    await progress(someoneElse.id, fresh, 2, '2000-01-01', 9);
    // One session of 3 minutes, a lone rating, then another of 1 minute: 4 minutes in all
    const now = Date.now();
    const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
    for (const minutesAgo of [60, 58, 57, 30, 10, 9]) await review(learner.id, learned, at(minutesAgo));
    await review(someoneElse.id, fresh, at(5));

    const response = await call(admin.cookie, 'GET', `/admin/accounts/${learner.id}/progress`);
    expect(response.statusCode).toBe(200);
    const { sets } = response.json<LearnerProgressDto>();
    const darija = sets.find(set => set.language === 'darija');
    const cards = (await test.app.sql<{ count: number }[]>`SELECT count(*)::int AS count FROM learn_cards WHERE language = 'darija'`)[0].count;
    expect(sets.map(set => set.language)).toEqual(['darija', 'german']);
    expect(darija).toMatchObject({
      cards,
      new: cards - 3,
      learning: 2,
      learned: 1,
      dueToday: 2,
      reviewsLast7Days: 6,
      timeSpentMs: 4 * 60_000,
      hardWords: [
        { cardId: hard, front: 'daba', back: 'daba (en)', lapses: 4 },
        { cardId: learning, front: 'bzaf', back: 'bzaf (en)', lapses: 1 },
      ],
      lastReviewAt: at(9),
    });
    expect(darija?.streakDays).toBeGreaterThanOrEqual(1);
    expect(sets.find(set => set.language === 'german')).toMatchObject({
      reviewsLast7Days: 0,
      timeSpentMs: 0,
      streakDays: 0,
      hardWords: [],
      lastReviewAt: null,
    });
  });
});

describe('the last active admin', () => {
  let test: TestApp;

  beforeAll(async () => {
    test = await createTestApp();
  });

  afterAll(() => test?.close());

  it('cannot be deactivated or lose the role, until there is another', async () => {
    const only = await test.login({ admin: true });
    const call = (method: 'POST' | 'PUT', url: string, payload?: object) =>
      test.app.inject({ method, url, headers: { cookie: only.cookie }, ...(payload ? { payload } : {}) });

    const demoted = await call('PUT', `/admin/accounts/${only.userId}`, { name: 'Me', admin: false, sets: [], srs: [], speaks: [], meals: false });
    expect(demoted.statusCode).toBe(409);
    expect((await call('POST', `/admin/accounts/${only.userId}/deactivate`)).statusCode).toBe(409);
    expect(await test.app.sql`SELECT 1 FROM user_roles WHERE user_id = ${only.userId}`).toHaveLength(1);

    const other = await test.login({ admin: true });
    expect((await call('PUT', `/admin/accounts/${only.userId}`, { name: 'Me', admin: false, sets: [], srs: [], speaks: [], meals: false })).statusCode).toBe(
      200,
    );
    expect((await call('PUT', `/admin/accounts/${other.userId}`, { name: 'Other', admin: false, sets: [] })).statusCode).toBe(404);
  });
});

describe('streak', () => {
  it('counts days in a row up to today, or up to yesterday while today may still come', () => {
    expect(streak([], '2026-12-18')).toBe(0);
    expect(streak(['2026-12-18', '2026-12-17', '2026-12-15'], '2026-12-18')).toBe(2);
    expect(streak(['2026-12-17', '2026-12-16'], '2026-12-18')).toBe(2);
    expect(streak(['2026-12-16'], '2026-12-18')).toBe(0);
    // Across a month and a year
    expect(streak(['2027-01-01', '2026-12-31', '2026-12-30'], '2027-01-01')).toBe(3);
  });
});
