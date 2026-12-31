import { type MealEstimator, UnusableAnswerError } from './estimator';
import type { FoodMatcher } from './food-match';

/** A meal whose foods were weighed, so the right answer is known. */
export interface ReferenceMeal {
  id: string;
  photo: string;
  kcal: number;
  grams: number;
  /** What was on the plate, for reading along. */
  foods: string;
}

/** What one model made of one meal. */
export interface MealResult {
  model: string;
  /** Another one when a provider let one stand in. */
  answeredBy: string;
  mealId: string;
  /** Null when the model gave no usable answer. */
  said: { kcal: number; grams: number; foods: string } | null;
  /** Foods without a clear match: the app would ask, here the likeliest one is taken. */
  unclear: number;
  /** Foods the table has no calories for: they count as nothing, so the sum is too low. */
  unknown: number;
  durationMs: number;
  costUsd: number | null;
  error?: string;
}

/** The calories per 100 g of the table's foods. */
export type KcalOf = ReadonlyMap<number, number | null>;

/**
 * Asks a model about one meal, the way the app does, and adds up what it said.
 * Throws when nobody could be asked (the model's server is away): that says
 * nothing about the model, and the caller may try again.
 */
export async function evaluateMeal(
  estimator: MealEstimator,
  meal: ReferenceMeal,
  photo: Buffer,
  matcher: Pick<FoodMatcher, 'match'>,
  kcalOf: KcalOf,
  signal: AbortSignal,
): Promise<MealResult> {
  const started = performance.now();
  const result: MealResult = {
    model: estimator.model,
    answeredBy: estimator.model,
    mealId: meal.id,
    said: null,
    unclear: 0,
    unknown: 0,
    durationMs: 0,
    costUsd: null,
  };
  try {
    const { foods, costUsd, model } = await estimator.estimate({ photo, hint: null, signal });
    result.costUsd = costUsd;
    result.answeredBy = model;
    const said = { kcal: 0, grams: 0, foods: foods.map(({ name, grams }) => `${name} ${grams} g`).join(', ') };
    for (const { name, grams } of foods) {
      const { foodId, alternativeIds } = matcher.match(name);
      if (foodId === null) result.unclear++;
      const id = foodId ?? alternativeIds.at(0);
      const kcal = id === undefined ? null : (kcalOf.get(id) ?? null);
      if (kcal === null) result.unknown++;
      said.kcal += ((kcal ?? 0) * grams) / 100;
      said.grams += grams;
    }
    result.said = said;
  } catch (error) {
    const tooSlow = error instanceof Error && error.name === 'TimeoutError';
    if (signal.aborted || !(tooSlow || error instanceof UnusableAnswerError)) throw error;
    result.error = error.message;
    // Paid for all the same
    if (error instanceof UnusableAnswerError) result.costUsd = error.costUsd;
  }
  result.durationMs = Math.round(performance.now() - started);
  return result;
}

export interface ModelSummary {
  model: string;
  /** Meals it gave an answer for, of all it was asked about. */
  answered: number;
  asked: number;
  /** Over the meals every model answered (one without any answer does not count); null when there are none. */
  accuracy: {
    meals: number;
    /** How far the calories of a meal are off on average, whichever way. */
    kcalOff: number;
    kcalOffShare: number;
    /** All meals together: above 0 is too much. */
    kcalBias: number;
    gramsOffShare: number;
    /** Meals on which no other model was closer in calories. */
    closest: number;
    unclear: number;
    unknown: number;
  } | null;
  /** Half of the answers took longer. Not the average: the first one waits for the model to load. */
  medianMs: number | null;
  /** Null when it costs nothing or nobody knows. */
  costUsd: number | null;
}

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * The models side by side. Accuracy only over the meals all of them
 * answered: a model that gives up on the hard ones must not look better for it.
 */
export function summarise(meals: readonly ReferenceMeal[], results: readonly MealResult[]): ModelSummary[] {
  const byModel = Map.groupBy(results, ({ model }) => model);
  const answers = new Map([...byModel].map(([model, own]) => [model, new Map(own.flatMap(({ mealId, said }) => (said ? [[mealId, said] as const] : [])))]));
  const compared = [...answers].filter(([, own]) => own.size > 0);
  const shared = meals.filter(({ id }) => compared.length > 0 && compared.every(([, own]) => own.has(id)));
  const off = (model: string, meal: ReferenceMeal) => Math.abs((answers.get(model)?.get(meal.id)?.kcal ?? NaN) - meal.kcal);

  return [...byModel].map(([model, own]) => {
    const answered = own.filter(({ said }) => said !== null);
    const inShared = answered.filter(({ mealId }) => shared.some(({ id }) => id === mealId));
    const said = (answered.length > 0 ? shared : []).map(meal => ({ meal, answer: answers.get(model)?.get(meal.id) as NonNullable<MealResult['said']> }));
    const costs = own.flatMap(({ costUsd }) => costUsd ?? []);
    const total = said.reduce((sum, { meal }) => sum + meal.kcal, 0);
    return {
      model,
      answered: answered.length,
      asked: own.length,
      accuracy:
        said.length === 0
          ? null
          : {
              meals: shared.length,
              kcalOff: mean(shared.map(meal => off(model, meal))),
              kcalOffShare: mean(shared.map(meal => off(model, meal) / meal.kcal)),
              kcalBias: said.reduce((sum, { answer }) => sum + answer.kcal, 0) / total - 1,
              gramsOffShare: mean(said.map(({ meal, answer }) => Math.abs(answer.grams - meal.grams) / meal.grams)),
              closest: shared.filter(meal => compared.every(([other]) => off(model, meal) <= off(other, meal))).length,
              unclear: inShared.reduce((sum, { unclear }) => sum + unclear, 0),
              unknown: inShared.reduce((sum, { unknown }) => sum + unknown, 0),
            },
      medianMs: answered.map(({ durationMs }) => durationMs).sort((a, b) => a - b)[Math.floor(answered.length / 2)] ?? null,
      costUsd: costs.length > 0 ? costs.reduce((sum, cost) => sum + cost, 0) : null,
    };
  });
}

const percent = (share: number) => `${Math.round(share * 100)} %`;

/** The summaries as a Markdown table, ready for an ADR. */
export function toMarkdown(summaries: readonly ModelSummary[]): string {
  const row = (name: string, value: (summary: ModelSummary) => string) => `| ${[name, ...summaries.map(value)].join(' | ')} |`;
  const accuracy = (value: (found: NonNullable<ModelSummary['accuracy']>) => string) => (summary: ModelSummary) =>
    summary.accuracy ? value(summary.accuracy) : '–';
  return [
    row('', ({ model }) => model),
    `|${' --- |'.repeat(summaries.length + 1)}`,
    row('Answered', ({ answered, asked }) => `${answered} of ${asked}`),
    row(
      'Calories off per meal',
      accuracy(({ kcalOff, kcalOffShare }) => `${Math.round(kcalOff)} kcal, ${percent(kcalOffShare)}`),
    ),
    row(
      'Calories of all meals',
      accuracy(({ kcalBias }) => `${percent(Math.abs(kcalBias))} ${kcalBias < 0 ? 'under' : 'over'}`),
    ),
    row(
      'Weight off per meal',
      accuracy(({ gramsOffShare }) => percent(gramsOffShare)),
    ),
    row(
      'Closest in calories',
      accuracy(({ closest, meals }) => `${closest} of ${meals}`),
    ),
    row(
      'Foods the app would ask about',
      accuracy(({ unclear }) => String(unclear)),
    ),
    row(
      'Foods without calories',
      accuracy(({ unknown }) => String(unknown)),
    ),
    row('Time per photo (median)', ({ medianMs }) => (medianMs === null ? '–' : `${Math.round(medianMs / 1000)} s`)),
    row('Cost', ({ costUsd }) => (costUsd === null ? '–' : `$${costUsd.toFixed(3)}`)),
  ].join('\n');
}
