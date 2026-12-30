import { type } from '@ngrx/signals';
import { eventGroup } from '@ngrx/signals/events';
import type { DaySummaryDto, FoodDto, MealDayDto, MealDto, MeasuredMealDto } from '@jost/models';

// Everything that happens in the Meals app, as in Learn (ADR 0006): pages
// say what the user did, the API group what came of it. Nothing else
// changes a store.

/** The day: its meals and what they hold together. */
export const dayPageEvents = eventGroup({
  source: 'Day Page',
  events: {
    /** Opened, or moved to another day (YYYY-MM-DD). */
    opened: type<{ date: string }>(),
    retried: type<void>(),
    closed: type<void>(),
  },
});

/** A new meal: a photo, a note, when it was eaten. */
export const addPageEvents = eventGroup({
  source: 'Add Page',
  events: {
    opened: type<void>(),
    /** `id`: of the meal it becomes, so sending it twice makes one meal. */
    photoChosen: type<{ photo: File; id: string }>(),
    submitted: type<{ eatenAt: string; eatenOn: string; hint: string }>(),
  },
});

/** One meal: what the model suggests, corrected and confirmed by the user. */
export const mealPageEvents = eventGroup({
  source: 'Meal Page',
  events: {
    opened: type<{ id: string }>(),
    retried: type<void>(),
    closed: type<void>(),
    gramsChanged: type<{ key: number; grams: number }>(),
    /** Another food for a row, or the first one for a row without a clear match. */
    foodChosen: type<{ key: number; food: FoodDto }>(),
    foodAdded: type<{ food: FoodDto }>(),
    rowRemoved: type<{ key: number }>(),
    weighedChanged: type<{ weighed: boolean }>(),
    confirmed: type<void>(),
    deleted: type<void>(),
    /** The same meal again; `copyId`: of the new one, so sending it twice makes one meal. */
    eatenAgain: type<{ copyId: string; eatenAt: string; eatenOn: string }>(),
    /** Ask the models that failed once more. */
    estimatesRequested: type<void>(),
  },
});

/** The search of the food table, in the dialog that picks a food. */
export const foodSearchEvents = eventGroup({
  source: 'Food Search',
  events: {
    opened: type<void>(),
    typed: type<{ text: string }>(),
  },
});

export const settingsPageEvents = eventGroup({
  source: 'Settings Page',
  events: {
    opened: type<void>(),
    goalSubmitted: type<{ kcal: number | null }>(),
  },
});

/** A week or a month at a glance. */
export const historyPageEvents = eventGroup({
  source: 'History Page',
  events: {
    /** Opened, or moved to other days (YYYY-MM-DD, the last one included). */
    opened: type<{ from: string; to: string }>(),
    retried: type<void>(),
  },
});

/** How far each model was off, over the weighed meals. */
export const modelsPageEvents = eventGroup({
  source: 'Models Page',
  events: {
    /** Also to try again. */
    opened: type<void>(),
  },
});

/** What the API answered. */
export const mealsApiEvents = eventGroup({
  source: 'Meals API',
  events: {
    dayLoaded: type<{ day: MealDayDto }>(),
    dayLoadFailed: type<{ message: string }>(),
    mealAdded: type<{ meal: MealDto }>(),
    mealAddFailed: type<{ message: string }>(),
    mealLoaded: type<{ meal: MealDto }>(),
    /** `gone`: the meal is not there (any more), so trying again is no use. */
    mealLoadFailed: type<{ message: string; gone: boolean }>(),
    mealConfirmed: type<{ meal: MealDto }>(),
    mealDeleted: type<{ id: string; eatenOn: string }>(),
    /** `from`: the meal that was eaten again. */
    mealCopied: type<{ from: string; meal: MealDto }>(),
    /** The failed models are asked once more. */
    estimatesQueued: type<{ meal: MealDto }>(),
    /** Confirming, deleting, repeating or asking the models again failed. `id`: the user may be at another meal by now. */
    mealChangeFailed: type<{ id: string; message: string }>(),
    foodsFound: type<{ foods: FoodDto[] }>(),
    foodSearchFailed: type<{ message: string }>(),
    goalLoaded: type<{ kcal: number | null }>(),
    goalLoadFailed: type<{ message: string }>(),
    goalSaved: type<{ kcal: number | null }>(),
    goalSaveFailed: type<{ message: string }>(),
    daysLoaded: type<{ days: DaySummaryDto[] }>(),
    daysLoadFailed: type<{ message: string }>(),
    measurementsLoaded: type<{ meals: MeasuredMealDto[] }>(),
    measurementsLoadFailed: type<{ message: string }>(),
  },
});

/** What the API tells the open tabs by itself, over the account's event stream. */
export const mealStreamEvents = eventGroup({
  source: 'Meal Stream',
  events: {
    /** A meal of the account changed, here or on another device, or an estimate is there. */
    mealsChanged: type<void>(),
  },
});
