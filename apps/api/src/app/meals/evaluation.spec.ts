import { type MealEstimator, UnusableAnswerError } from './estimator';
import { evaluateMeal, type MealResult, type ReferenceMeal, summarise, toMarkdown } from './evaluation';
import { REFERENCE_MEALS } from './reference-meals';

const meal = (id: string, kcal: number, grams = 100): ReferenceMeal => ({ id, kcal, grams, photo: `https://example.com/${id}.png`, foods: '' });
const result = (model: string, mealId: string, kcal: number | null, more: Partial<MealResult> = {}): MealResult => ({
  model,
  answeredBy: model,
  mealId,
  said: kcal === null ? null : { kcal, grams: 100, foods: '' },
  unclear: 0,
  unknown: 0,
  durationMs: 1000,
  costUsd: null,
  ...more,
});

describe('evaluateMeal', () => {
  const RICE = 1;
  const COD = 2;
  const matcher = {
    match: (name: string) =>
      name === 'rice'
        ? { foodId: RICE, alternativeIds: [COD] }
        : name === 'fish'
          ? { foodId: null, alternativeIds: [COD] }
          : { foodId: null, alternativeIds: [] },
  };
  const kcalOf = new Map([
    [RICE, 120],
    [COD, 80],
  ]);
  const signal = new AbortController().signal;
  const estimator = (estimate: MealEstimator['estimate']): MealEstimator => ({ name: 'ollama', model: 'small', estimate });

  it('adds up the calories of the table, and counts what the app would have asked about', async () => {
    const foods = [
      { name: 'rice', grams: 200 },
      { name: 'fish', grams: 50 },
      { name: 'xyzzy', grams: 10 },
    ];
    const estimate = vi.fn(async () => ({ foods, model: 'stand-in', raw: '', costUsd: 0.01 }));
    const photo = Buffer.from('a photo');

    expect(await evaluateMeal(estimator(estimate), meal('a', 300), photo, matcher, kcalOf, signal)).toMatchObject({
      said: { kcal: 280, grams: 260, foods: 'rice 200 g, fish 50 g, xyzzy 10 g' },
      unclear: 2,
      unknown: 1,
      costUsd: 0.01,
      model: 'small',
      answeredBy: 'stand-in',
      durationMs: expect.any(Number),
    });
    // Nothing about the right answer may reach the model
    expect(estimate).toHaveBeenCalledExactlyOnceWith({ photo, hint: null, signal });
  });

  it('counts an unusable answer against the model, but not that nobody could be asked', async () => {
    const failing = estimator(async () => {
      throw new UnusableAnswerError('The answer is not JSON', 'rice', 0.02);
    });
    expect(await evaluateMeal(failing, meal('a', 300), Buffer.from(''), matcher, kcalOf, signal)).toMatchObject({
      said: null,
      error: 'The answer is not JSON',
      costUsd: 0.02,
    });
    await expect(evaluateMeal(failing, meal('a', 300), Buffer.from(''), matcher, kcalOf, AbortSignal.abort())).rejects.toThrow();
    const away = estimator(async () => {
      throw new Error('ECONNREFUSED');
    });
    await expect(evaluateMeal(away, meal('a', 300), Buffer.from(''), matcher, kcalOf, signal)).rejects.toThrow('ECONNREFUSED');
  });
});

describe('summarise', () => {
  it('compares the models by how far each meal is off, whichever way', () => {
    const meals = [meal('a', 100), meal('b', 400)];
    const [one, two] = summarise(meals, [
      result('one', 'a', 150, { durationMs: 90_000 }),
      result('one', 'b', 300, { unclear: 2, durationMs: 5000 }),
      result('two', 'a', 110),
      result('two', 'b', 300),
    ]);

    // 50 and 100 off: 75 on average, though they cancel out in part over all meals
    expect(one).toMatchObject({ answered: 2, asked: 2, medianMs: 90_000 });
    expect(one.accuracy).toMatchObject({ meals: 2, kcalOff: 75, kcalOffShare: 0.375, closest: 1, unclear: 2 });
    expect(one.accuracy?.kcalBias).toBeCloseTo(-0.1);
    // As close as the other on the second meal: that counts for both
    expect(two.accuracy).toMatchObject({ kcalOff: 55, closest: 2 });
  });

  it('does not reward a model for giving up on a hard meal', () => {
    const [brave, shy] = summarise(
      [meal('easy', 100), meal('hard', 1000)],
      [result('brave', 'easy', 100), result('brave', 'hard', 200, { unclear: 5 }), result('shy', 'easy', 120), result('shy', 'hard', null, { durationMs: 1 })],
    );

    expect(brave.accuracy).toMatchObject({ meals: 1, kcalOff: 0, unclear: 0 });
    expect(shy).toMatchObject({ answered: 1, asked: 2, medianMs: 1000, accuracy: { meals: 1, kcalOff: 20 } });
  });

  it('still measures the others when one model answered nothing', () => {
    const summaries = summarise([meal('a', 100)], [result('one', 'a', null), result('two', 'a', 100)]);
    expect(summaries[0]).toMatchObject({ answered: 0, accuracy: null, medianMs: null });
    expect(summaries[1].accuracy).toMatchObject({ meals: 1, kcalOff: 0, closest: 1 });
    expect(toMarkdown(summaries)).toContain('| Calories off per meal | – | 0 kcal, 0 % |');
  });

  it('writes a table with a column for each model', () => {
    const table = toMarkdown(summarise([meal('a', 100)], [result('one', 'a', 150, { costUsd: 0.007 }), result('two', 'a', 90)]));
    expect(table.split('\n').slice(0, 4)).toEqual([
      '|  | one | two |',
      '| --- | --- | --- |',
      '| Answered | 1 of 1 | 1 of 1 |',
      '| Calories off per meal | 50 kcal, 50 % | 10 kcal, 10 % |',
    ]);
    expect(table).toContain('| Calories of all meals | 50 % over | 10 % under |');
    expect(table).toContain('| Cost | $0.007 | – |');
  });
});

it('the reference meals are all different and have what a comparison needs', () => {
  expect(new Set(REFERENCE_MEALS.map(({ id }) => id)).size).toBe(20);
  for (const { photo, kcal, grams, foods } of REFERENCE_MEALS) {
    expect(photo).toMatch(/^https:\/\/.+\.png$/);
    expect(Math.min(kcal, grams, foods.length)).toBeGreaterThan(0);
  }
});
