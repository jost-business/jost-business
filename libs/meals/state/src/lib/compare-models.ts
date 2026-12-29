import type { EstimatorName, MeasuredEstimateDto, MeasuredMealDto } from '@jost/models';

/** With fewer meals, a few odd ones decide (docs/meals/spec.md). */
const ENOUGH_MEALS = 30;

/** How one model did over the weighed meals, asked in one way (prompt, photo size). */
export interface ModelResult {
  key: string;
  estimator: EstimatorName;
  model: string;
  promptVersion: string | null;
  photoEdge: number | null;
  /** Weighed meals it was asked about. */
  meals: number;
  /** Those with a sum to compare; the numbers below are about these. */
  compared: number;
  /** Too few for more than a first impression. */
  early: boolean;
  /** It gave no usable answer. */
  failed: number;
  /** It answered with a food the table has no clear match or value for. */
  unclear: number;
  /** The plate itself has a food without a value, so there is nothing to compare with. */
  incomplete: number;
  /** How far it was off per meal on average, whichever way. */
  kcalOff: number | null;
  /** The same with the direction: above 0 it says too much. Near 0 the days come out right even if the meals do not. */
  kcalBias: number | null;
  sugarOff: number | null;
  /** The middle one: a single slow answer does not count. */
  durationMs: number | null;
  /** Per meal on average, also for answers of no use: they were paid for. Asking again replaces the first try, its cost too. */
  costUsd: number | null;
  /** Meals that another model could be compared on too, and in how many of them this one was the closest. */
  shared: number;
  closest: number;
}

type Sums = Pick<MeasuredEstimateDto, 'kcal' | 'sugar'>;

/** The models over all weighed meals, the most accurate first; those with too few meals to tell come after, the most meals first. */
export function compareModels(meals: readonly MeasuredMealDto[]): ModelResult[] {
  const said = meals.flatMap(meal => {
    const errors = meal.estimates.map(estimate => off(estimate, meal, 'kcal')).filter(error => error !== null);
    const best = errors.length > 1 ? Math.min(...errors.map(Math.abs)) : null;
    return meal.estimates.map(estimate => ({ estimate, kcal: off(estimate, meal, 'kcal'), sugar: off(estimate, meal, 'sugar'), best }));
  });
  const groups = Map.groupBy(said, ({ estimate: { estimator, model, promptVersion, photoEdge } }) => [estimator, model, promptVersion, photoEdge].join('|'));

  return [...groups]
    .map(([key, group]): ModelResult => {
      const { estimator, model, promptVersion, photoEdge } = group[0].estimate;
      const kcal = numbers(group.map(one => one.kcal));
      const sugar = numbers(group.map(one => one.sugar));
      const shared = group.filter(one => one.best !== null && one.kcal !== null);
      const failed = group.filter(({ estimate }) => estimate.status === 'failed').length;
      return {
        key,
        estimator,
        model,
        promptVersion,
        photoEdge,
        meals: group.length,
        compared: kcal.length,
        early: kcal.length < ENOUGH_MEALS,
        failed,
        unclear: group.filter(({ estimate }) => estimate.status === 'done' && estimate.kcal === null).length,
        incomplete: group.filter(one => one.estimate.kcal !== null && one.kcal === null).length,
        kcalOff: mean(kcal.map(Math.abs)),
        kcalBias: mean(kcal),
        sugarOff: mean(sugar.map(Math.abs)),
        durationMs: median(numbers(group.map(({ estimate }) => (estimate.status === 'done' ? estimate.durationMs : null)))),
        costUsd: mean(numbers(group.map(({ estimate }) => estimate.costUsd))),
        shared: shared.length,
        closest: shared.filter(one => Math.abs(one.kcal as number) === one.best).length,
      };
    })
    .sort((a, b) => Number(a.early) - Number(b.early) || (a.early ? b.compared - a.compared : 0) || (a.kcalOff ?? 0) - (b.kcalOff ?? 0));
}

/** How much more than the scales a model said; null when one of the two is not known. */
export function off(estimate: Sums, scales: Sums, key: keyof Sums): number | null {
  const [said, weighed] = [estimate[key], scales[key]];
  return said === null || weighed === null ? null : said - weighed;
}

const numbers = (values: readonly (number | null)[]) => values.filter(value => value !== null);

function mean(values: readonly number[]): number | null {
  return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
