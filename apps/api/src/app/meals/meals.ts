import type postgres from 'postgres';
import type { Fragment } from 'postgres';
import type { FoodDto, MealDto, MealEstimateDto, MealItemDto, MealStatus, NutrientValues } from '@jost/models';
import type { StoredEstimatedFood } from './estimate-worker';

interface MealRow {
  id: string;
  eatenAt: Date;
  eatenOn: string;
  hint: string | null;
  weighed: boolean;
  version: number;
  confirmed: boolean;
  canEdit: boolean;
}

type EstimateRow = Omit<MealEstimateDto, 'foods'> & { mealId: string; foods: StoredEstimatedFood[] };

/** Meals (as `m`) as the app shows them, in the order they were eaten; `canEdit` is the PDP's decision as SQL. */
export async function loadMeals(sql: postgres.Sql, where: Fragment, canEdit: Fragment): Promise<MealDto[]> {
  const meals = await sql<MealRow[]>`
    SELECT m.id, m.eaten_at AS "eatenAt", to_char(m.eaten_on, 'YYYY-MM-DD') AS "eatenOn", m.hint, m.weighed, m.version,
      m.confirmed_at IS NOT NULL AS confirmed, ${canEdit} AS "canEdit"
    FROM meals m WHERE ${where} ORDER BY m.eaten_at, m.created_at
  `;
  if (meals.length === 0) return [];
  const ids = meals.map(({ id }) => id);

  const [estimates, items] = await Promise.all([
    sql<EstimateRow[]>`
      SELECT meal_id AS "mealId", estimator, model, status, foods, duration_ms AS "durationMs", cost_usd::float8 AS "costUsd"
      FROM meal_estimates WHERE meal_id = ANY(${ids}::uuid[]) ORDER BY position
    `,
    sql<(MealItemDto & { mealId: string })[]>`
      SELECT meal_id AS "mealId", food_id AS "foodId", name, grams, nutrients AS values, suggested_name AS "suggestedName", suggested_grams AS "suggestedGrams"
      FROM meal_items WHERE meal_id = ANY(${ids}::uuid[]) ORDER BY position
    `,
  ]);
  const foods = await loadFoods(
    sql,
    estimates.flatMap(estimate => estimate.foods.flatMap(food => [food.foodId ?? [], food.rememberedId ?? [], food.alternativeIds].flat())),
  );

  return meals.map(({ confirmed, eatenAt, ...meal }) => {
    const own = estimates
      .filter(({ mealId }) => mealId === meal.id)
      .map(({ mealId, foods: suggested, ...estimate }) => ({
        ...estimate,
        foods: suggested.map(({ foodId, rememberedId, alternativeIds, ...food }) => ({
          ...food,
          food: (foodId !== null && foods.get(foodId)) || null,
          remembered: (rememberedId !== undefined && foods.get(rememberedId)) || undefined,
          alternatives: alternativeIds.map(id => foods.get(id)).filter(food => food !== undefined),
        })),
      }));
    return {
      ...meal,
      eatenAt: eatenAt.toISOString(),
      status: confirmed ? 'confirmed' : statusOf(own),
      items: items.filter(({ mealId }) => mealId === meal.id).map(({ mealId, ...item }) => item),
      estimates: own,
    };
  });
}

function statusOf(estimates: readonly MealEstimateDto[]): MealStatus {
  if (estimates.some(({ status }) => status === 'done')) return 'suggested';
  return estimates.some(({ status }) => status === 'queued' || status === 'running') ? 'estimating' : 'failed';
}

/** Foods by id. Also those a later version of the table dropped: an old estimate still shows them. */
export async function loadFoods(sql: postgres.Sql, ids: readonly number[]): Promise<Map<number, FoodDto>> {
  if (ids.length === 0) return new Map();
  const rows = await sql<{ id: number; name: string; values: NutrientValues }[]>`
    SELECT id, name, nutrients AS values FROM foods WHERE id = ANY(${[...new Set(ids)]}::int[])
  `;
  return new Map(rows.map(food => [food.id, food]));
}
