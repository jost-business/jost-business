import type postgres from 'postgres';
import type { Fragment } from 'postgres';
import { type MeasuredEstimateDto, type MeasuredMealDto, type NutrientKey, type NutrientValues, sumNutrients } from '@jost/models';
import type { StoredEstimatedFood } from './estimate-worker';
import { loadFoods } from './meals';

/** Far more than anyone weighs; the newest say most about the models as they are now. */
const MAX_MEALS = 500;
/** A weight in the user's note, such as "rice 180 g" (a Postgres pattern). */
const NOTED_WEIGHT = String.raw`\d\s*(g|gr|grams?|kg|ml|cl|dl|l|oz|lbs?)\M`;

interface Portion {
  grams: number;
  values: NutrientValues;
}

type EstimateRow = Omit<MeasuredEstimateDto, 'kcal' | 'sugar'> & { mealId: string; foods: StoredEstimatedFood[] };

/**
 * The weighed meals (as `m`) with what each model had said. Only weighed
 * ones: whoever corrects a suggestion without scales stays close to it, so
 * those meals would favour the model that filled the page. And none whose
 * note gives a weight away: the prompt says to trust it, so they would show
 * how well a model reads.
 */
export async function loadMeasurements(sql: postgres.Sql, visible: Fragment): Promise<MeasuredMealDto[]> {
  const meals = await sql<{ id: string; eatenOn: string }[]>`
    SELECT m.id, to_char(m.eaten_on, 'YYYY-MM-DD') AS "eatenOn" FROM meals m
    WHERE m.weighed AND m.confirmed_at IS NOT NULL AND coalesce(m.hint, '') !~* ${NOTED_WEIGHT} AND ${visible}
      -- One eaten again was never shown to a model
      AND EXISTS (SELECT 1 FROM meal_estimates e WHERE e.meal_id = m.id)
    ORDER BY m.eaten_at DESC LIMIT ${MAX_MEALS}
  `;
  if (meals.length === 0) return [];
  const ids = meals.map(({ id }) => id);
  const [estimates, items] = await Promise.all([
    sql<EstimateRow[]>`
      SELECT meal_id AS "mealId", estimator, model, prompt_version AS "promptVersion", photo_edge AS "photoEdge", status, foods,
        duration_ms AS "durationMs", cost_usd::float8 AS "costUsd"
      FROM meal_estimates WHERE meal_id = ANY(${ids}::uuid[]) AND status IN ('done', 'failed') AND prompt_version IS NOT NULL ORDER BY position
    `,
    sql<(Portion & { mealId: string })[]>`SELECT meal_id AS "mealId", grams, nutrients AS values FROM meal_items WHERE meal_id = ANY(${ids}::uuid[])`,
  ]);
  const foods = await loadFoods(
    sql,
    estimates.flatMap(estimate => estimate.foods.flatMap(({ foodId }) => foodId ?? [])),
  );
  const itemsOf = Map.groupBy(items, ({ mealId }) => mealId);
  const estimatesOf = Map.groupBy(estimates, ({ mealId }) => mealId);

  return meals.map(meal => ({
    ...meal,
    ...known(itemsOf.get(meal.id) ?? []),
    estimates: (estimatesOf.get(meal.id) ?? []).map(({ mealId, foods: said, ...estimate }) => ({
      ...estimate,
      // A food without a match has no values, so nothing is known about the sum
      ...known(said.map(({ foodId, grams }) => ({ grams, values: (foodId !== null && foods.get(foodId)?.values) || {} }))),
    })),
  }));
}

/** The sums that are complete. */
function known(portions: readonly Portion[]): Record<'kcal' | 'sugar', number | null> {
  const totals = sumNutrients(portions);
  const complete = (key: NutrientKey) => (totals[key].missing > 0 ? null : totals[key].amount);
  return { kcal: complete('kcal'), sugar: complete('sugar') };
}
