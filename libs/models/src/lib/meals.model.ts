/**
 * Every value the food table has, in the order the app shows them: energy
 * first, then sugar (docs/meals/spec.md). The keys are what the database and
 * the API use; `group` is where the app lists a value.
 */
export const NUTRIENTS = [
  { key: 'kcal', name: 'Calories', unit: 'kcal', group: 'main' },
  { key: 'sugar', name: 'Sugar', unit: 'g', group: 'main' },
  { key: 'carbs', name: 'Carbohydrates', unit: 'g', group: 'main' },
  { key: 'protein', name: 'Protein', unit: 'g', group: 'main' },
  { key: 'fat', name: 'Fat', unit: 'g', group: 'main' },
  { key: 'fibre', name: 'Fibre', unit: 'g', group: 'main' },
  { key: 'starch', name: 'Starch', unit: 'g', group: 'more' },
  { key: 'saturatedFat', name: 'Saturated fat', unit: 'g', group: 'more' },
  { key: 'monounsaturatedFat', name: 'Monounsaturated fat', unit: 'g', group: 'more' },
  { key: 'polyunsaturatedFat', name: 'Polyunsaturated fat', unit: 'g', group: 'more' },
  { key: 'linoleicAcid', name: 'Linoleic acid', unit: 'g', group: 'more' },
  { key: 'alphaLinolenicAcid', name: 'Alpha-linolenic acid', unit: 'g', group: 'more' },
  { key: 'epa', name: 'EPA', unit: 'g', group: 'more' },
  { key: 'dha', name: 'DHA', unit: 'g', group: 'more' },
  { key: 'cholesterol', name: 'Cholesterol', unit: 'mg', group: 'more' },
  { key: 'salt', name: 'Salt', unit: 'g', group: 'more' },
  { key: 'alcohol', name: 'Alcohol', unit: 'g', group: 'more' },
  { key: 'water', name: 'Water', unit: 'g', group: 'more' },
  { key: 'vitaminA', name: 'Vitamin A (RE)', unit: 'µg', group: 'vitamins' },
  { key: 'vitaminARae', name: 'Vitamin A (RAE)', unit: 'µg', group: 'vitamins' },
  { key: 'retinol', name: 'Retinol', unit: 'µg', group: 'vitamins' },
  { key: 'betaCaroteneActivity', name: 'Beta-carotene activity', unit: 'µg', group: 'vitamins' },
  { key: 'betaCarotene', name: 'Beta-carotene', unit: 'µg', group: 'vitamins' },
  { key: 'vitaminB1', name: 'Vitamin B1', unit: 'mg', group: 'vitamins' },
  { key: 'vitaminB2', name: 'Vitamin B2', unit: 'mg', group: 'vitamins' },
  { key: 'vitaminB6', name: 'Vitamin B6', unit: 'mg', group: 'vitamins' },
  { key: 'vitaminB12', name: 'Vitamin B12', unit: 'µg', group: 'vitamins' },
  { key: 'niacinEquivalent', name: 'Niacin equivalent', unit: 'mg', group: 'vitamins' },
  { key: 'niacin', name: 'Niacin', unit: 'mg', group: 'vitamins' },
  { key: 'folate', name: 'Folate', unit: 'µg', group: 'vitamins' },
  { key: 'pantothenicAcid', name: 'Pantothenic acid', unit: 'mg', group: 'vitamins' },
  { key: 'vitaminC', name: 'Vitamin C', unit: 'mg', group: 'vitamins' },
  { key: 'vitaminD', name: 'Vitamin D', unit: 'µg', group: 'vitamins' },
  { key: 'vitaminE', name: 'Vitamin E', unit: 'mg', group: 'vitamins' },
  { key: 'potassium', name: 'Potassium', unit: 'mg', group: 'minerals' },
  { key: 'sodium', name: 'Sodium', unit: 'mg', group: 'minerals' },
  { key: 'chloride', name: 'Chloride', unit: 'mg', group: 'minerals' },
  { key: 'calcium', name: 'Calcium', unit: 'mg', group: 'minerals' },
  { key: 'magnesium', name: 'Magnesium', unit: 'mg', group: 'minerals' },
  { key: 'phosphorus', name: 'Phosphorus', unit: 'mg', group: 'minerals' },
  { key: 'iron', name: 'Iron', unit: 'mg', group: 'minerals' },
  { key: 'iodide', name: 'Iodide', unit: 'µg', group: 'minerals' },
  { key: 'zinc', name: 'Zinc', unit: 'mg', group: 'minerals' },
  { key: 'selenium', name: 'Selenium', unit: 'µg', group: 'minerals' },
] as const;

export type Nutrient = (typeof NUTRIENTS)[number];
export type NutrientKey = Nutrient['key'];

/** Values per 100 g. A value the food table does not have is missing here, never 0. */
export type NutrientValues = Partial<Record<NutrientKey, number>>;

export interface NutrientTotal {
  /** The sum over the foods that have a value; null when none has. */
  amount: number | null;
  /** How many foods have no value: the sum is then too low. */
  missing: number;
}

export type NutrientTotals = Record<NutrientKey, NutrientTotal>;

/**
 * What these foods hold together. The one place it is calculated: the check
 * page while typing, the day, and the API's estimates all use it, so they
 * cannot disagree.
 */
export function sumNutrients(portions: readonly { grams: number; values: NutrientValues }[]): NutrientTotals {
  const totals = {} as NutrientTotals;
  for (const { key } of NUTRIENTS) {
    let amount: number | null = null;
    let missing = 0;
    for (const { grams, values } of portions) {
      const per100g = values[key];
      if (per100g === undefined) missing++;
      else amount = (amount ?? 0) + (per100g * grams) / 100;
    }
    totals[key] = { amount, missing };
  }
  return totals;
}

/** A food of the table (GET /meals/foods). */
export interface FoodDto {
  id: number;
  name: string;
  values: NutrientValues;
}

/**
 * The model behind an estimate (ADR 0021): the hosted one or the local one.
 * The setting MEAL_ESTIMATORS lists which run, the first fills the check page.
 */
export const ESTIMATOR_NAMES = ['hosted', 'ollama'] as const;
export type EstimatorName = (typeof ESTIMATOR_NAMES)[number];

export type EstimateStatus = 'queued' | 'running' | 'done' | 'failed';

/** A food as a model saw it, with what the food table has for it. */
export interface SuggestedFoodDto {
  /** In the model's words. */
  name: string;
  grams: number;
  /** Null when no food of the table clearly matches: the user has to choose. */
  food: FoodDto | null;
  /** What the user chose for these words last time, when it is another food. Not the model's doing, so not in its sums. */
  remembered?: FoodDto;
  /** Other foods it may be, the likeliest first. */
  alternatives: FoodDto[];
}

export interface MealEstimateDto {
  estimator: EstimatorName;
  /** The model as its provider names it. */
  model: string;
  status: EstimateStatus;
  foods: SuggestedFoodDto[];
  /** How long the model took. */
  durationMs: number | null;
  costUsd: number | null;
}

/** A confirmed food with the values it had at that moment. */
export interface MealItemDto {
  /** Null when the food has left the table since. */
  foodId: number | null;
  name: string;
  grams: number;
  values: NutrientValues;
  /** What the model had said, for one that came from a suggestion. */
  suggestedName: string | null;
  suggestedGrams: number | null;
}

/**
 * - `estimating`: no estimate yet, at least one is on its way
 * - `suggested`: an estimate is there, waiting to be checked
 * - `failed`: every estimate failed (or none was asked for)
 * - `confirmed`: the user checked it; only now it counts
 */
export type MealStatus = 'estimating' | 'suggested' | 'failed' | 'confirmed';

export interface MealDto {
  id: string;
  eatenAt: string;
  /** The day it counts for (YYYY-MM-DD), where it was eaten. */
  eatenOn: string;
  hint: string | null;
  status: MealStatus;
  /** Its foods were weighed: only such meals decide between the models. */
  weighed: boolean;
  items: MealItemDto[];
  /** In the order of the setting; the first one done is the suggestion. */
  estimates: MealEstimateDto[];
  /** Goes up with every confirmation, so one device cannot overwrite another unnoticed. */
  version: number;
  /** Whether the caller may change it: its owner may, an admin only sees it. */
  canEdit: boolean;
}

/** What one model said about a weighed meal, and how it was asked. */
export interface MeasuredEstimateDto {
  estimator: EstimatorName;
  model: string;
  /** Another prompt or photo size is another measurement, also with the same model. */
  promptVersion: string | null;
  /** The longer edge of the photo it got, in pixels. */
  photoEdge: number | null;
  status: 'done' | 'failed';
  /** Null when a food has no clear match or no value: a sum without it would compare something else. */
  kcal: number | null;
  sugar: number | null;
  durationMs: number | null;
  costUsd: number | null;
}

/** GET /meals/measurements: the weighed meals the caller may see, the newest first. */
export interface MeasuredMealDto {
  id: string;
  eatenOn: string;
  /** What was on the scales. */
  kcal: number | null;
  sugar: number | null;
  estimates: MeasuredEstimateDto[];
}

/** GET /meals?date=YYYY-MM-DD: one day of the caller. */
export interface MealDayDto {
  date: string;
  /** Calories not to go over; null while none is set. */
  goalKcal: number | null;
  meals: MealDto[];
}

/** GET /meals/days?from=&to=: every day from the first to the last, also those without a meal. */
export interface DaySummaryDto {
  date: string;
  /** The goal of that day; null for none. */
  goalKcal: number | null;
  /** Confirmed meals: the totals are theirs. */
  checked: number;
  /** Meals not confirmed yet: with any, the totals are too low. */
  open: number;
  totals: NutrientTotals;
}

/** The longest stretch GET /meals/days answers. */
export const MAX_DAYS = 31;

/** The fields sent before the photo (POST /meals, multipart). */
export interface MealCreate {
  /** Made by the app once per photo: sent again after a lost answer, it is still one meal. */
  id: string;
  eatenAt: string;
  eatenOn: string;
  hint?: string;
}

/** POST /meals/:id/copies: the same meal eaten again. */
export interface MealCopy {
  /** Made by the app: sent again after a lost answer, it is still one meal. */
  id: string;
  eatenAt: string;
  eatenOn: string;
}

export interface MealItemInput {
  foodId: number;
  grams: number;
  suggestedName?: string;
  suggestedGrams?: number;
}

/** PUT /meals/:id: what was on the plate. Confirms the meal. */
export interface MealConfirm {
  /** Of the meal the user started from. */
  version: number;
  items: MealItemInput[];
  weighed: boolean;
  /** The estimate the check page was filled from, for comparing the models. */
  filledFrom?: EstimatorName;
}

/** GET and PUT /meals/goal. */
export interface MealGoalDto {
  kcal: number | null;
}

export interface MealGoalChange {
  kcal: number | null;
  /** The day it starts: earlier days keep the goal they had. */
  from: string;
}

/** Limits both the app and the API check. */
export const MAX_MEAL_ITEMS = 40;
export const MAX_ITEM_GRAMS = 5000;
export const MAX_HINT_LENGTH = 300;
export const MIN_GOAL_KCAL = 500;
export const MAX_GOAL_KCAL = 10_000;
