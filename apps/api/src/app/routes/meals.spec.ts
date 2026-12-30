import { randomUUID } from 'node:crypto';
import { access, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { DaySummaryDto, EstimatorName, FoodDto, MealDayDto, MealDto, MeasuredMealDto } from '@jost/models';
import { createTestApp, multipart, type TestApp } from '../../test/test-app';
import { deleteAccount } from '../accounts/accounts';
import { EstimateWorker, recoverEstimates } from '../meals/estimate-worker';
import { type EstimateAnswer, type EstimateRequest, type MealEstimator, UnusableAnswerError } from '../meals/estimator';
import { type FoodRow, storeFoods } from '../meals/food-table';
import { deleteMealPhoto, modelPhotoEdge } from '../meals/meal-photos';

/** Longer than Vitest's one second: the other test files keep the machine busy. */
const WAIT = { timeout: 10_000 };

/** A model that answers when the test says so. */
class FakeEstimator implements MealEstimator {
  readonly model: string;
  /** Every photo it was ever shown, to end what a test left open. */
  readonly open: ((error: Error) => void)[] = [];
  readonly asked: { request: EstimateRequest; answer(foods: EstimateAnswer['foods']): void; fail(error: Error): void }[] = [];

  /** Between two tests: whatever is still asked fails at once. */
  closed = false;

  constructor(readonly name: EstimatorName) {
    this.model = `fake-${name}`;
  }

  estimate(request: EstimateRequest): Promise<EstimateAnswer> {
    if (this.closed) return Promise.reject(new Error('the test is over'));
    return new Promise((resolve, reject) => {
      request.signal.addEventListener('abort', () => reject(request.signal.reason));
      this.open.push(reject);
      this.asked.push({
        request,
        answer: foods => resolve({ foods, model: this.model, raw: JSON.stringify({ foods }), costUsd: 0.02 }),
        fail: reject,
      });
    });
  }

  /** The photo it is looking at now, once it is. */
  async next() {
    return vi.waitFor(() => {
      const asked = this.asked.shift();
      if (!asked) throw new Error(`${this.name} was not asked`);
      return asked;
    }, WAIT);
  }
}

const food = (id: number, name: string, kcal: number, more: FoodRow['nutrients'] = {}): FoodRow => ({
  id,
  name,
  synonyms: '',
  category: '',
  nutrients: { kcal, ...more },
});
const RICE = 'Cereal products, pulses and potatoes/Rice';
const FOODS = [
  { ...food(1, 'Rice polished, cooked', 117, { sugar: 0.1 }), category: RICE },
  { ...food(2, 'Rice polished, raw', 350), category: RICE },
  food(3, 'Broccoli, steamed', 30, { sugar: 1.5 }),
  food(4, 'Olive oil', 900, { sugar: 0 }),
  food(5, 'Blue cheese', 350),
  food(6, 'Cottage cheese', 100),
];
const DAY = '2026-12-30';

describe('meals', () => {
  const hosted = new FakeEstimator('hosted');
  const local = new FakeEstimator('ollama');
  let test: TestApp;
  let me: { userId: string; cookie: string };
  let photo: Buffer;

  beforeAll(async () => {
    test = await createTestApp(undefined, [hosted, local]);
    await storeFoods(test.app.sql, 'Test table 1', FOODS);
    photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: 'green' } })
      .jpeg()
      .toBuffer();
  });
  afterAll(() => test?.close());
  beforeEach(async () => {
    me = await test.login({ meals: true });
  });
  afterEach(async () => {
    // Nothing a test left unanswered may reach the next one: let the workers empty their queues first
    for (const estimator of [hosted, local]) {
      estimator.closed = true;
      for (const fail of estimator.open.splice(0)) fail(new Error('the test is over'));
    }
    test.app.mealEstimates.wake();
    await vi.waitFor(async () => {
      expect(await test.app.sql`SELECT 1 FROM meal_estimates WHERE status IN ('queued', 'running')`).toHaveLength(0);
    }, WAIT);
    await test.app.sql`DELETE FROM meals`;
    for (const estimator of [hosted, local]) {
      estimator.asked.length = 0;
      estimator.closed = false;
    }
  });

  const call = (method: 'GET' | 'PUT' | 'POST' | 'DELETE', url: string, payload?: object, cookie = me.cookie) =>
    test.app.inject({ method, url, headers: { cookie }, ...(payload && { payload }) });

  async function upload(fields: Record<string, string> = {}, data = photo) {
    const body = multipart({ id: randomUUID(), eatenAt: `${DAY}T11:30:00.000Z`, eatenOn: DAY, ...fields }, { name: 'lunch.jpg', data, type: 'image/jpeg' });
    return test.app.inject({ method: 'POST', url: '/meals', payload: body.payload, headers: { ...body.headers, cookie: me.cookie } });
  }
  async function add(fields?: Record<string, string>): Promise<MealDto> {
    const response = await upload(fields);
    expect(response.statusCode).toBe(201);
    return response.json<MealDto>();
  }
  const read = async (id: string) => (await call('GET', `/meals/${id}`)).json<MealDto>();
  const whenStatus = (id: string, estimates: string[]) =>
    vi.waitFor(async () => {
      const meal = await read(id);
      expect(meal.estimates.map(({ status }) => status)).toEqual(estimates);
      return meal;
    }, WAIT);

  it('saves a photo at once, asks both models with the same small photo and hint, and tells the tabs', async () => {
    const told: string[] = [];
    const stop = test.app.accessEvents.subscribe(me.userId, event => told.push(event));
    const meal = await add({ hint: '  with oil ' });
    expect(meal).toMatchObject({ eatenOn: DAY, eatenAt: `${DAY}T11:30:00.000Z`, hint: 'with oil', status: 'estimating', items: [], canEdit: true });
    expect(told).toContain('meals-changed');

    const [first, second] = await Promise.all([hosted.next(), local.next()]);
    expect(first.request.hint).toBe('with oil');
    expect(second.request.photo.equals(first.request.photo)).toBe(true);
    expect(await sharp(first.request.photo).metadata()).toMatchObject({ format: 'jpeg', width: 640, height: 427 });

    told.length = 0;
    first.answer([
      { name: 'rice, cooked', grams: 180 },
      { name: 'cheese', grams: 30 },
    ]);
    const suggested = await whenStatus(meal.id, ['done', 'running']);
    stop();
    expect(told).toEqual(['meals-changed']);
    expect(suggested.status).toBe('suggested');
    const [estimate] = suggested.estimates;
    expect(estimate).toMatchObject({ estimator: 'hosted', model: 'fake-hosted', costUsd: 0.02, durationMs: expect.any(Number) });
    expect(estimate.foods[0]).toMatchObject({ name: 'rice, cooked', grams: 180, food: { id: 1, values: { kcal: 117, sugar: 0.1 } } });
    // Two cheeses that differ a lot: the user has to choose
    expect(estimate.foods[1].food).toBeNull();
    expect(estimate.foods[1].alternatives.map(({ id }) => id).sort()).toEqual([5, 6]);
  });

  it('counts what the user confirmed, with the values of that moment', async () => {
    const meal = await add();
    (await hosted.next()).answer([{ name: 'rice, cooked', grams: 180 }]);
    await whenStatus(meal.id, ['done', 'running']);

    const response = await call('PUT', `/meals/${meal.id}`, {
      items: [
        { foodId: 1, grams: 150, suggestedName: 'rice, cooked', suggestedGrams: 180 },
        { foodId: 4, grams: 10 },
      ],
      weighed: true,
      version: 0,
      filledFrom: 'hosted',
    });
    expect(response.json()).toMatchObject({
      status: 'confirmed',
      weighed: true,
      items: [
        { foodId: 1, name: 'Rice polished, cooked', grams: 150, values: { kcal: 117, sugar: 0.1 }, suggestedName: 'rice, cooked', suggestedGrams: 180 },
        { foodId: 4, name: 'Olive oil', grams: 10, suggestedName: null, suggestedGrams: null },
      ],
    });

    // The slower model still answers and changes nothing the user entered
    (await local.next()).answer([{ name: 'broccoli, steamed', grams: 90 }]);
    expect(await whenStatus(meal.id, ['done', 'done'])).toMatchObject({ status: 'confirmed', items: [{ foodId: 1 }, { foodId: 4 }] });

    // A new version of the table: old meals keep their values, a food gone from it is not offered
    await storeFoods(test.app.sql, 'Test table 2', [food(1, 'Rice polished, cooked', 999)]);
    try {
      const again = await call('PUT', `/meals/${meal.id}`, { items: [{ foodId: 1, grams: 200 }], weighed: false, version: 1, filledFrom: 'ollama' });
      expect(again.json()).toMatchObject({ weighed: false, items: [{ grams: 200, values: { kcal: 117 } }] });
      expect((await call('GET', '/meals/foods?q=olive%20oil')).json()).toEqual([]);
      const [{ filled_from: filledFrom }] = await test.app.sql`SELECT filled_from FROM meals WHERE id = ${meal.id}`;
      expect(filledFrom).toBe('hosted');
    } finally {
      await storeFoods(test.app.sql, 'Test table 1', FOODS);
    }
  });

  it('refuses to confirm nothing, a food that does not exist, or a weight that cannot be', async () => {
    const { id } = await add();
    const confirm = async (items: object[]) => (await call('PUT', `/meals/${id}`, { items, weighed: false, version: 0 })).statusCode;
    expect(await confirm([])).toBe(400);
    expect(await confirm([{ foodId: 12345, grams: 10 }])).toBe(400);
    expect(await confirm([{ foodId: 1, grams: 0 }])).toBe(400);
    expect((await read(id)).status).toBe('estimating');
  });

  it('keeps the meal when every model fails, and asks them again', async () => {
    const { id } = await add();
    (await hosted.next()).fail(new UnusableAnswerError('No food was found in the photo', '{"foods":[]}', 0.01));
    (await local.next()).fail(new Error('out of memory'));
    expect(await whenStatus(id, ['failed', 'failed'])).toMatchObject({ status: 'failed' });
    expect(await test.app.sql`SELECT error, raw_answer, cost_usd::float8 AS cost FROM meal_estimates WHERE meal_id = ${id} ORDER BY position`).toEqual([
      { error: 'No food was found in the photo', raw_answer: '{"foods":[]}', cost: 0.01 },
      { error: 'out of memory', raw_answer: null, cost: null },
    ]);

    expect((await call('POST', `/meals/${id}/estimates`)).json()).toMatchObject({ status: 'estimating' });
    (await hosted.next()).answer([{ name: 'broccoli, steamed', grams: 90 }]);
    expect(await whenStatus(id, ['done', 'running'])).toMatchObject({ status: 'suggested' });
    // One that is done or at it is not asked again
    expect((await call('POST', `/meals/${id}/estimates`)).json().estimates).toMatchObject([{ status: 'done' }, { status: 'running' }]);
  });

  it('shows a day with its goal: own meals only, in the order they were eaten', async () => {
    const dinner = await add({ eatenAt: `${DAY}T18:00:00.000Z` });
    const lunch = await add();
    await add({ eatenOn: '2026-12-31' });
    const other = await test.login({ admin: true });

    expect((await call('GET', `/meals?date=${DAY}`)).json<MealDayDto>()).toMatchObject({
      date: DAY,
      goalKcal: null,
      meals: [{ id: lunch.id }, { id: dinner.id }],
    });
    expect((await call('GET', `/meals?date=${DAY}`, undefined, other.cookie)).json<MealDayDto>().meals).toEqual([]);

    await call('PUT', '/meals/goal', { kcal: 1800, from: DAY });
    await call('PUT', '/meals/goal', { kcal: 1700, from: '2026-12-31' });
    const goal = async (date: string) => (await call('GET', `/meals/goal?date=${date}`)).json().kcal;
    expect(await Promise.all(['2026-12-29', DAY, '2026-12-31', '2027-01-05'].map(goal))).toEqual([null, 1800, 1700, 1700]);
    expect((await call('GET', `/meals?date=${DAY}`)).json()).toMatchObject({ goalKcal: 1800 });
    await call('PUT', '/meals/goal', { kcal: null, from: '2027-01-01' });
    expect(await goal('2027-01-05')).toBeNull();
    expect((await call('PUT', '/meals/goal', { kcal: 5, from: DAY })).statusCode).toBe(400);
  });

  it('shows a meal and its photo to its owner and an admin, and hides it from other accounts', async () => {
    const { id } = await add();
    const admin = await test.login({ admin: true });
    const stranger = await test.login({ meals: true });

    const own = await call('GET', `/meals/${id}/photo`);
    expect(own.statusCode).toBe(200);
    expect(own.headers).toMatchObject({ 'content-type': 'image/webp', 'cache-control': 'private, max-age=31536000, immutable' });
    expect((await sharp(own.rawPayload).metadata()).width).toBe(900);

    expect((await call('GET', `/meals/${id}/photo`, undefined, admin.cookie)).statusCode).toBe(200);
    expect((await call('GET', `/meals/${id}`, undefined, admin.cookie)).json()).toMatchObject({ id, canEdit: false });
    expect((await call('DELETE', `/meals/${id}`, undefined, admin.cookie)).statusCode).toBe(403);
    for (const url of [`/meals/${id}`, `/meals/${id}/photo`]) {
      expect((await call('GET', url, undefined, stranger.cookie)).statusCode).toBe(404);
      expect((await test.app.inject({ url })).statusCode).toBe(401);
    }
  });

  it('measures the models on weighed meals only, on complete sums only', async () => {
    const weighed = await add();
    (await hosted.next()).answer([{ name: 'rice, cooked', grams: 200 }]);
    // A cheese it cannot tell: the sum would be too low, not the model wrong
    (await local.next()).answer([
      { name: 'rice, cooked', grams: 100 },
      { name: 'cheese', grams: 30 },
    ]);
    await whenStatus(weighed.id, ['done', 'done']);
    const confirm = (id: string, isWeighed: boolean) => call('PUT', `/meals/${id}`, { items: [{ foodId: 1, grams: 100 }], weighed: isWeighed, version: 0 });
    expect((await confirm(weighed.id, true)).statusCode).toBe(200);
    // Not weighed, or its note told the models the weight
    for (const [hint, isWeighed] of [
      ['', false],
      ['rice 180g', true],
      ['0.2 KG rice, no oil', true],
    ] as const) {
      const { id } = await add(hint ? { hint } : {});
      expect((await confirm(id, isWeighed)).statusCode).toBe(200);
    }

    const measured = [
      {
        id: weighed.id,
        eatenOn: DAY,
        kcal: 117,
        sugar: 0.1,
        estimates: [
          { estimator: 'hosted', model: 'fake-hosted', promptVersion: '1', photoEdge: 640, status: 'done', kcal: 234, sugar: 0.2, costUsd: 0.02 },
          { estimator: 'ollama', status: 'done', kcal: null, sugar: null },
        ],
      },
    ];
    const read = async (cookie: string) => (await call('GET', '/meals/measurements', undefined, cookie)).json<MeasuredMealDto[]>();
    expect(await read(me.cookie)).toMatchObject(measured);
    expect(await read((await test.login({ admin: true })).cookie)).toMatchObject(measured);
    expect(await read((await test.login({ meals: true })).cookie)).toEqual([]);
    expect((await call('GET', '/meals/measurements', undefined, (await test.login()).cookie)).statusCode).toBe(404);
  });

  it('does not hold a photo against a model that was turned off before it got it', async () => {
    const { sql } = test.app;
    const { id } = await add({ hint: '2 glasses of milk' });
    (await hosted.next()).answer([{ name: 'rice, cooked', grams: 200 }]);
    (await local.next()).answer([{ name: 'rice, cooked', grams: 200 }]);
    await whenStatus(id, ['done', 'done']);
    await call('PUT', `/meals/${id}`, { items: [{ foodId: 1, grams: 100 }], weighed: true, version: 0 });
    await sql`DELETE FROM meal_estimates WHERE meal_id = ${id} AND estimator = 'ollama'`;
    await sql`INSERT INTO meal_estimates (meal_id, estimator, position, model) VALUES (${id}, 'ollama', 1, 'fake-ollama')`;
    await recoverEstimates(sql, [hosted]);
    expect((await read(id)).estimates[1].status).toBe('failed');

    const [measured] = (await call('GET', '/meals/measurements')).json<MeasuredMealDto[]>();
    expect(measured.estimates.map(({ estimator }) => estimator)).toEqual(['hosted']);
  });

  it('sends the models the photo in the size of the setting, and stores the size', async () => {
    vi.stubEnv('MEAL_PHOTO_EDGE', '320');
    try {
      const { id } = await add();
      const asked = await hosted.next();
      expect(await sharp(asked.request.photo).metadata()).toMatchObject({ width: 320 });
      asked.answer([{ name: 'rice, cooked', grams: 200 }]);
      await whenStatus(id, ['done', 'running']);
      expect(await test.app.sql`SELECT photo_edge FROM meal_estimates WHERE meal_id = ${id} AND estimator = 'hosted'`).toMatchObject([{ photo_edge: 320 }]);
    } finally {
      vi.unstubAllEnvs();
    }
    // Not a size: better the tested one than no estimates
    expect(['', 'large', '20', '9000', '512'].map(setting => modelPhotoEdge(setting))).toEqual([640, 640, 640, 640, 512]);
  });

  it("remembers what the user chose for a model's words, beside what the model said", async () => {
    const suggest = async (name: string) => {
      const { id } = await add();
      (await hosted.next()).answer([{ name, grams: 100 }]);
      const { estimates } = await whenStatus(id, ['done', 'running']);
      (await local.next()).fail(new Error('not in this test'));
      const [{ food, remembered }] = estimates[0].foods;
      return { id, food: food?.id, remembered: remembered?.id };
    };
    const confirm = (id: string, foodId: number, version = 0, weighed = false) =>
      call('PUT', `/meals/${id}`, { items: [{ foodId, grams: 100, suggestedName: 'Rice, cooked', suggestedGrams: 100 }], weighed, version });

    const first = await suggest('Rice, cooked');
    expect(first).toMatchObject({ food: 1, remembered: undefined });
    await confirm(first.id, 3);

    const second = await suggest('rice, cooked');
    expect(second).toMatchObject({ food: 1, remembered: 3 });
    await confirm(second.id, 3, 0, true);
    const [measured] = (await call('GET', '/meals/measurements')).json<MeasuredMealDto[]>();
    expect(measured).toMatchObject({ kcal: 30, estimates: [{ estimator: 'hosted', kcal: 117 }, { status: 'failed' }] });

    // The newest choice counts, also one made in an old meal
    const third = await suggest('rice, cooked');
    await confirm(third.id, 1);
    expect(await suggest('rice, cooked')).toMatchObject({ food: 1, remembered: undefined });
    await confirm(first.id, 4, 1);
    expect(await suggest('rice, cooked')).toMatchObject({ food: 1, remembered: 4 });
    // Only the user's own
    me = await test.login({ meals: true });
    expect(await suggest('rice, cooked')).toMatchObject({ food: 1, remembered: undefined });
  });

  it('adds a meal eaten again with its own photo and the values it had, without asking a model', async () => {
    const first = await add({ hint: 'half of it' });
    const again = (id: string, from = first.id, cookie = me.cookie) =>
      call('POST', `/meals/${from}/copies`, { id, eatenAt: '2026-12-31T18:00:00.000Z', eatenOn: '2026-12-31' }, cookie);
    const id = randomUUID();
    expect((await again(id)).statusCode).toBe(409);

    await call('PUT', `/meals/${first.id}`, { items: [{ foodId: 1, grams: 150, suggestedName: 'rice' }], weighed: true, version: 0 });
    const copy = await again(id);
    expect(copy.statusCode).toBe(201);
    expect(copy.json()).toMatchObject({
      id,
      eatenOn: '2026-12-31',
      hint: 'half of it',
      status: 'confirmed',
      weighed: false,
      estimates: [],
      items: [{ foodId: 1, grams: 150, values: { kcal: 117 }, suggestedName: null }],
    });
    // Sent again after a lost answer
    expect((await again(id)).json()).toMatchObject({ id });
    expect(await readdir(join(process.env['MEALS_DIR'] as string, me.userId))).toHaveLength(2);

    // Weighed or not, it says nothing about the models
    await call('PUT', `/meals/${id}`, { items: [{ foodId: 1, grams: 150 }], weighed: true, version: 0 });
    expect((await call('GET', '/meals/measurements')).json<MeasuredMealDto[]>().map(meal => meal.id)).not.toContain(id);

    await call('DELETE', `/meals/${first.id}`);
    expect((await call('GET', `/meals/${id}/photo`)).statusCode).toBe(200);

    expect((await again(randomUUID(), id, (await test.login({ admin: true })).cookie)).statusCode).toBe(403);
    expect((await again(randomUUID(), id, (await test.login({ meals: true })).cookie)).statusCode).toBe(404);
    await test.app.sql`DELETE FROM meal_users WHERE user_id = ${me.userId}`;
    expect((await again(randomUUID(), id)).statusCode).toBe(403);
  });

  it('adds nothing when the meal to repeat is deleted meanwhile, its photo is gone or the id is taken', async () => {
    const { sql } = test.app;
    const photos = (userId: string) => readdir(join(process.env['MEALS_DIR'] as string, userId));
    const confirmed = async () => {
      const { id } = await add();
      await call('PUT', `/meals/${id}`, { items: [{ foodId: 1, grams: 150 }], weighed: false, version: 0 });
      return id;
    };
    const again = (from: string, id: string = randomUUID()) =>
      call('POST', `/meals/${from}/copies`, { id, eatenAt: '2026-12-31T18:00:00.000Z', eatenOn: '2026-12-31' });

    // Another device is deleting it: the copy has to wait for the outcome
    const source = await confirmed();
    let copying: ReturnType<typeof again> | undefined;
    await sql.begin(async tx => {
      await tx`DELETE FROM meals WHERE id = ${source}`;
      copying = again(source);
      copying.catch(() => undefined);
      await vi.waitFor(async () => {
        expect(await sql`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`).toHaveLength(1);
      }, WAIT);
    });
    expect((await copying)?.statusCode).toBe(404);
    expect(await sql`SELECT 1 FROM meals WHERE owner_id = ${me.userId}`).toHaveLength(0);
    // Only the source's own, which this test left behind
    expect(await photos(me.userId)).toHaveLength(1);

    const taken = await confirmed();
    me = await test.login({ meals: true });
    const mine = await confirmed();
    expect((await again(mine, taken)).statusCode).toBe(409);
    expect(await photos(me.userId)).toHaveLength(1);

    await deleteMealPhoto(me.userId, (await photos(me.userId))[0]);
    expect((await again(mine)).statusCode).toBe(404);
    expect(await sql`SELECT 1 FROM meals WHERE owner_id = ${me.userId}`).toHaveLength(1);
  });

  it('sums up every day of a week, with the goal it had', async () => {
    const eat = async (eatenOn: string, grams: number) => {
      const { id } = await add({ eatenOn });
      await call('PUT', `/meals/${id}`, { items: [{ foodId: 1, grams }], weighed: false, version: 0 });
    };
    await eat('2026-12-28', 100);
    await eat('2026-12-28', 200);
    await eat('2026-12-30', 100);
    await add({ eatenOn: '2026-12-30' });
    await call('PUT', '/meals/goal', { kcal: 1800, from: '2026-12-29' });

    const days = (await call('GET', '/meals/days?from=2026-12-27&to=2026-12-30')).json<DaySummaryDto[]>();
    expect(days.map(({ date, goalKcal, checked, open }) => [date, goalKcal, checked, open])).toEqual([
      ['2026-12-27', null, 0, 0],
      ['2026-12-28', null, 2, 0],
      ['2026-12-29', 1800, 0, 0],
      ['2026-12-30', 1800, 1, 1],
    ]);
    expect(days.map(({ totals }) => totals.kcal.amount)).toEqual([null, 351, null, 117]);
    expect(days[1].totals.zinc).toEqual({ amount: null, missing: 2 });

    const other = await test.login({ admin: true });
    expect((await call('GET', '/meals/days?from=2026-12-28&to=2026-12-28', undefined, other.cookie)).json()).toMatchObject([{ checked: 0, open: 0 }]);
    for (const range of ['from=2026-12-30&to=2026-12-29', 'from=2026-01-01&to=2026-12-31', 'from=2026-12-30']) {
      expect((await call('GET', `/meals/days?${range}`)).statusCode).toBe(400);
    }
  });

  it('is closed to an account without Meals', async () => {
    const without = await test.login();
    expect((await call('GET', `/meals?date=${DAY}`, undefined, without.cookie)).statusCode).toBe(404);
    expect((await call('GET', '/meals/foods?q=rice', undefined, without.cookie)).statusCode).toBe(404);
  });

  it('deletes the photo with its meal, and all photos with the account', async () => {
    const folder = join(test.learnDir, 'meals', me.userId);
    const { id } = await add();
    await add();
    expect(await readdir(folder)).toHaveLength(2);
    expect((await call('DELETE', `/meals/${id}`)).statusCode).toBe(204);
    expect(await readdir(folder)).toHaveLength(1);
    expect((await call('GET', `/meals/${id}`)).statusCode).toBe(404);

    // The accounts rule wants an admin to remain
    await test.login({ admin: true });
    expect(await deleteAccount(test.app.sql, `${me.userId}@test`)).toBe(true);
    await expect(access(folder)).rejects.toThrow();
  });

  it('refuses what is no photo, and fields that are wrong, and keeps neither', async () => {
    expect((await upload({}, Buffer.from('hello'))).statusCode).toBe(415);
    expect((await upload({ eatenOn: 'today' })).statusCode).toBe(400);
    expect((await upload({ hint: 'x'.repeat(301) })).statusCode).toBe(400);
    expect((await call('GET', `/meals?date=${DAY}`)).json<MealDayDto>().meals).toEqual([]);
  });

  it('searches the food table', async () => {
    const found = (await call('GET', '/meals/foods?q=rice')).json<FoodDto[]>();
    expect(found.map(({ id }) => id)).toEqual([1, 2]);
    expect(found[0]).toEqual({ id: 1, name: 'Rice polished, cooked', values: { kcal: 117, sugar: 0.1 } });
  });

  it('saves a photo sent twice once, and not under an id of someone else', async () => {
    const id = randomUUID();
    const folder = join(process.env['MEALS_DIR'] as string, me.userId);
    expect((await add({ id })).id).toBe(id);
    // The note was added before trying again
    expect((await add({ id, hint: 'again' })).hint).toBe('again');

    expect((await call('GET', `/meals?date=${DAY}`)).json<MealDayDto>().meals).toHaveLength(1);
    expect(await readdir(folder)).toHaveLength(1);
    expect(await test.app.sql`SELECT 1 FROM meal_estimates WHERE meal_id = ${id}`).toHaveLength(2);

    me = await test.login({ meals: true });
    expect((await upload({ id, hint: 'mine' })).statusCode).toBe(409);
    expect(await test.app.sql`SELECT hint FROM meals WHERE id = ${id}`).toMatchObject([{ hint: 'again' }]);
  });

  it('refuses to overwrite what another device saved meanwhile', async () => {
    const { id, version } = await add();
    const save = async (grams: number, from: number) =>
      (await call('PUT', `/meals/${id}`, { items: [{ foodId: 1, grams }], weighed: false, version: from })).statusCode;

    expect(await save(100, version)).toBe(200);
    expect(await save(300, version)).toBe(409);
    expect(await read(id)).toMatchObject({ version: version + 1, items: [{ grams: 100 }] });
    expect(await save(300, version + 1)).toBe(200);
  });

  it('asks no model again for an account that lost the app', async () => {
    const { id } = await add();
    await test.app.sql`DELETE FROM meal_users WHERE user_id = ${me.userId}`;

    expect((await call('POST', `/meals/${id}/estimates`)).statusCode).toBe(403);
  });

  it('keeps an answer the database could not take, and writes it later', async () => {
    const { sql, log } = test.app;
    const meal = await add();
    await sql`UPDATE meal_estimates SET status = 'failed' WHERE meal_id = ${meal.id}`;
    const estimator = new FakeEstimator('hosted');
    let away = false;
    const sometimes = new Proxy(sql, {
      apply: (target, self, args) => (away ? Promise.reject(new Error('the database is away')) : Reflect.apply(target, self, args)),
    });
    const changed = vi.fn();
    const worker = new EstimateWorker({ sql: sometimes, estimator, log, changed });
    await sql`UPDATE meal_estimates SET status = 'queued', attempts = 0 WHERE meal_id = ${meal.id} AND estimator = 'hosted'`;
    worker.wake();
    const asked = await estimator.next();
    const errors = vi.spyOn(log, 'error');
    away = true;
    asked.answer([{ name: 'broccoli, steamed', grams: 90 }]);
    await vi.waitFor(() => expect(errors).toHaveBeenCalled(), WAIT);
    expect((await read(meal.id)).estimates[0]).toMatchObject({ status: 'running' });

    away = false;
    changed.mockClear();
    await vi.waitFor(async () => {
      worker.wake();
      expect((await read(meal.id)).estimates[0]).toMatchObject({ status: 'done', foods: [{ grams: 90 }] });
    }, WAIT);
    expect(changed).toHaveBeenCalledWith(me.userId);
    expect(estimator.asked).toHaveLength(0);
    errors.mockRestore();
    await worker.stop();
  });

  it('fails an answer the database refuses, asks no second time and goes on', async () => {
    const { sql, log } = test.app;
    const [first, second] = [await add(), await add()];
    await sql`UPDATE meal_estimates SET status = 'failed'`;
    const estimator = new FakeEstimator('hosted');
    const worker = new EstimateWorker({ sql, estimator, log, changed: () => undefined });
    await sql`UPDATE meal_estimates SET status = 'queued', attempts = 0, queued_at = now() - interval '1 minute' WHERE meal_id = ${first.id} AND estimator = 'hosted'`;
    await sql`UPDATE meal_estimates SET status = 'queued', attempts = 0 WHERE meal_id = ${second.id} AND estimator = 'hosted'`;
    worker.wake();
    // A zero character is what Postgres stores nowhere
    (await estimator.next()).answer([{ name: 'rice\u0000', grams: 90 }]);
    (await estimator.next()).answer([{ name: 'rice, cooked', grams: 80 }]);

    await vi.waitFor(async () => expect((await read(second.id)).estimates[0]).toMatchObject({ status: 'done' }), WAIT);
    expect((await read(first.id)).estimates[0]).toMatchObject({ status: 'failed' });
    expect(await sql`SELECT attempts, error FROM meal_estimates WHERE meal_id = ${first.id} AND estimator = 'hosted'`).toMatchObject([
      { attempts: 1, error: 'The answer could not be stored' },
    ]);
    await worker.stop();
  });

  it('puts a photo back when the API stops, and picks up leftovers when it starts', async () => {
    const { sql } = test.app;
    const estimator = new FakeEstimator('hosted');
    const mealId = await leftover('queued', 0);
    const worker = new EstimateWorker({ sql, estimator, log: test.app.log, changed: () => undefined });
    worker.wake();
    await estimator.next();
    await worker.stop();
    expect(await statusOf(mealId)).toEqual({ status: 'queued', attempts: 0, error: null });

    // As after a crash: nobody put these back
    const crashed = await leftover('running', 1);
    const crashing = await leftover('running', 3);
    await recoverEstimates(sql, [estimator]);
    expect(await statusOf(crashed)).toMatchObject({ status: 'queued' });
    expect(await statusOf(crashing)).toMatchObject({ status: 'failed', error: expect.stringContaining('stopped each time') });

    // The model was turned off meanwhile
    await recoverEstimates(sql, []);
    expect(await statusOf(crashed)).toMatchObject({ status: 'failed', error: 'This model is turned off' });

    async function leftover(status: string, attempts: number): Promise<string> {
      const id = randomUUID();
      const meal = await add();
      // Taken from the app's own workers, which leave alone what is no longer queued
      const { photo_file: file } = (await sql`SELECT photo_file FROM meals WHERE id = ${meal.id}`)[0];
      await sql`INSERT INTO meals (id, owner_id, eaten_at, eaten_on, photo_file) VALUES (${id}, ${me.userId}, now(), ${DAY}, ${file as string})`;
      await sql`INSERT INTO meal_estimates (meal_id, estimator, position, model, status, attempts) VALUES (${id}, 'hosted', 0, 'x', ${status}, ${attempts})`;
      return id;
    }
    async function statusOf(id: string) {
      return (await sql`SELECT status, attempts, error FROM meal_estimates WHERE meal_id = ${id}`)[0];
    }
  });
});
