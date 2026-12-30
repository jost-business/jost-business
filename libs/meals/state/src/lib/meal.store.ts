import { computed, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { catchError, exhaustMap, filter, groupBy, map, merge, mergeMap, type Observable, of, switchMap, takeUntil } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import {
  type EstimatorName,
  type FoodDto,
  MAX_ITEM_GRAMS,
  MAX_MEAL_ITEMS,
  type MealConfirm,
  type MealDto,
  type MealEstimateDto,
  sumNutrients,
  type SuggestedFoodDto,
} from '@jost/models';
import { ACCOUNT_EVENTS } from '@jost/shared';
import { apiErrorMessage, MealApi } from './meal-api';
import { mealPageEvents, mealsApiEvents, mealStreamEvents } from './meals-events';

/** One food on the plate as the user is editing it. */
export interface MealRow {
  /** Its own, for as long as the page is open: rows have no other identity. */
  key: number;
  /** Null until the user has chosen: nothing in the table clearly matches. */
  food: FoodDto | null;
  grams: number;
  alternatives: FoodDto[];
  /** The food is what the user chose for these words last time, not what they mean. */
  remembered: boolean;
  /** What the model had said, for a row that came from it. */
  suggestedName: string | null;
  suggestedGrams: number | null;
}

/** What one model had said, in numbers to compare with the plate. */
export interface EstimateSummary {
  estimator: EstimatorName;
  model: string;
  status: MealEstimateDto['status'];
  kcal: number | null;
  sugar: number | null;
  /** Foods the table had no clear match for: they are not in the sums. */
  unmatched: number;
  durationMs: number | null;
  costUsd: number | null;
}

interface MealState {
  /** The meal of the open page; null while it is closed. */
  id: string | null;
  loaded: MealDto | null;
  error: string | null;
  gone: boolean;
  rows: MealRow[];
  nextKey: number;
  weighed: boolean;
  /** The estimate the rows started from. */
  filledFrom: EstimatorName | null;
  /** The user changed something that is not saved. */
  edited: boolean;
  /** Confirming, deleting, repeating or asking again is on its way. */
  busy: boolean;
  changeError: string | null;
  /** Of the meal the rows came from: the API refuses to overwrite a newer one. */
  version: number;
  /** The meal just made by eating another again: its page says so. */
  copied: string | null;
  /** Something newer than `loaded` is known to be there and has not been read. */
  stale: boolean;
}

const CLOSED: MealState = {
  id: null,
  loaded: null,
  error: null,
  gone: false,
  rows: [],
  nextKey: 1,
  weighed: false,
  filledFrom: null,
  edited: false,
  busy: false,
  changeError: null,
  version: 0,
  copied: null,
  stale: false,
};

/** The grams a new row starts with, where nothing better is known. */
const NEW_ROW_GRAMS = 100;

/**
 * One meal on its page. The first estimate that is there fills the rows,
 * once; from then on they are the user's, and neither the slower model nor
 * another device changes them under their hands.
 */
export const MealStore = signalStore(
  { providedIn: 'root' },

  withState<MealState>(CLOSED),

  withComputed(({ id, loaded, rows, busy, copied }) => ({
    justCopied: computed(() => copied() !== null && copied() === id()),
    /** What the rows hold together, following every change. */
    totals: computed(() => sumNutrients(rows().flatMap(({ food, grams }) => (food ? [{ grams, values: food.values }] : [])))),
    foodCount: computed(() => rows().filter(({ food }) => food).length),
    /** Rows the user still has to choose a food for. */
    unmatchedCount: computed(() => rows().filter(({ food }) => !food).length),
    canConfirm: computed(() => !busy() && rows().length > 0 && rows().length <= MAX_MEAL_ITEMS && rows().every(({ food, grams }) => food && isWeight(grams))),
    estimates: computed<EstimateSummary[]>(() => (loaded()?.estimates ?? []).map(summary)),
  })),

  withReducer(
    on(mealPageEvents.opened, ({ payload: { id } }, { copied }) => ({ ...CLOSED, id, stale: true, copied: copied === id ? id : null })),
    on(mealPageEvents.closed, () => CLOSED),
    on(mealPageEvents.retried, () => ({ error: null })),

    on(mealsApiEvents.mealLoaded, ({ payload: { meal } }, state) => (meal.id === state.id ? shown(meal, state) : {})),
    on(mealsApiEvents.mealLoadFailed, ({ payload }) => ({ error: payload.message, gone: payload.gone })),

    on(mealPageEvents.gramsChanged, ({ payload: { key, grams } }, state) => changeRow(state, key, { grams })),
    on(mealPageEvents.foodChosen, ({ payload: { key, food } }, state) => {
      const row = state.rows.find(known => known.key === key);
      // The food it was stays within reach, first among the others
      const others = [...(row?.food ? [row.food] : []), ...(row?.alternatives ?? [])].filter(({ id }) => id !== food.id);
      return changeRow(state, key, { food, alternatives: others, remembered: false });
    }),
    on(mealPageEvents.foodAdded, ({ payload: { food } }, { rows, nextKey }) => ({
      rows: [...rows, { key: nextKey, food, grams: NEW_ROW_GRAMS, alternatives: [], remembered: false, suggestedName: null, suggestedGrams: null }],
      nextKey: nextKey + 1,
      edited: true,
    })),
    on(mealPageEvents.rowRemoved, ({ payload }, { rows }) => ({ rows: rows.filter(({ key }) => key !== payload.key), edited: true })),
    on(mealPageEvents.weighedChanged, ({ payload }) => ({ weighed: payload.weighed, edited: true })),

    on(mealPageEvents.confirmed, mealPageEvents.deleted, mealPageEvents.eatenAgain, mealPageEvents.estimatesRequested, () => ({
      busy: true,
      changeError: null,
    })),
    // An answer may come when the user is at another meal already: it must not touch that one
    on(mealsApiEvents.mealConfirmed, ({ payload: { meal } }, state) =>
      meal.id === state.id ? { busy: false, edited: false, ...shown(meal, { ...state, edited: false }) } : {},
    ),
    on(mealsApiEvents.mealDeleted, ({ payload }, { id }) => (payload.id === id ? { busy: false, edited: false } : {})),
    on(mealsApiEvents.mealCopied, ({ payload }, { id }) => (payload.from === id ? { busy: false, copied: payload.meal.id } : {})),
    on(mealsApiEvents.estimatesQueued, ({ payload: { meal } }, state) => (meal.id === state.id ? { busy: false, ...shown(meal, state) } : {})),
    on(mealsApiEvents.mealChangeFailed, ({ payload }, { id }) => (payload.id === id ? { busy: false, changeError: payload.message } : {})),
    on(mealStreamEvents.mealsChanged, () => ({ stale: true })),
  ),

  withEventHandlers((store, events = inject(Events), api = inject(MealApi), accountEvents = inject(ACCOUNT_EVENTS)) => ({
    load$: merge(
      events.on(mealPageEvents.opened, mealPageEvents.retried),
      // Not while a change is on its way: its answer is newer than what this would read
      events.on(mealStreamEvents.mealsChanged).pipe(filter(() => !store.busy())),
      // There is no such answer after all: read what was skipped or cancelled for it
      events.on(mealsApiEvents.mealChangeFailed).pipe(filter(({ payload }) => payload.id === store.id() && store.stale())),
    ).pipe(
      map(() => store.id()),
      filter(id => id !== null),
      switchMap(id =>
        api.meal(id).pipe(
          mapResponse({
            next: meal => mealsApiEvents.mealLoaded({ meal }),
            error: error => mealsApiEvents.mealLoadFailed({ message: apiErrorMessage(error), gone: isGone(error) }),
          }),
          takeUntil(events.on(mealPageEvents.closed, mealPageEvents.confirmed, mealPageEvents.deleted)),
        ),
      ),
    ),

    stream$: events.on(mealPageEvents.opened).pipe(
      // Once until the page closes: subscribing again would open the stream again
      exhaustMap(() =>
        accountEvents.pipe(
          filter(event => event === 'meals-changed' || event === 'reconnected'),
          map(() => mealStreamEvents.mealsChanged()),
          takeUntil(events.on(mealPageEvents.closed)),
        ),
      ),
    ),

    confirm$: events.on(mealPageEvents.confirmed).pipe(
      // Taken now: the user may be at the next meal when its turn comes
      map(() => ({ id: store.id() as string, meal: confirmation(store) })),
      oncePerMeal(({ id, meal }) =>
        api.confirm(id, meal).pipe(
          mapResponse({
            next: saved => mealsApiEvents.mealConfirmed({ meal: saved }),
            error: error => mealsApiEvents.mealChangeFailed({ id, message: apiErrorMessage(error) }),
          }),
        ),
      ),
    ),

    delete$: events.on(mealPageEvents.deleted).pipe(
      map(() => ({ id: store.id() as string, eatenOn: store.loaded()?.eatenOn ?? '' })),
      oncePerMeal(({ id, eatenOn }) => {
        const gone = mealsApiEvents.mealDeleted({ id, eatenOn });
        return api.delete(id).pipe(
          map(() => gone),
          // Deleted on another device already: what the user wanted
          catchError((error: unknown) => of(isGone(error) ? gone : mealsApiEvents.mealChangeFailed({ id, message: apiErrorMessage(error) }))),
        );
      }),
    ),

    copy$: events.on(mealPageEvents.eatenAgain).pipe(
      map(({ payload: { copyId, eatenAt, eatenOn } }) => ({ id: store.id() as string, copy: { id: copyId, eatenAt, eatenOn } })),
      oncePerMeal(({ id, copy }) =>
        api.eatAgain(id, copy).pipe(
          mapResponse({
            next: meal => mealsApiEvents.mealCopied({ from: id, meal }),
            error: error => mealsApiEvents.mealChangeFailed({ id, message: apiErrorMessage(error) }),
          }),
        ),
      ),
    ),

    again$: events.on(mealPageEvents.estimatesRequested).pipe(
      map(() => ({ id: store.id() as string })),
      oncePerMeal(({ id }) =>
        api.estimateAgain(id).pipe(
          mapResponse({
            next: meal => mealsApiEvents.estimatesQueued({ meal }),
            error: error => mealsApiEvents.mealChangeFailed({ id, message: apiErrorMessage(error) }),
          }),
        ),
      ),
    ),
  })),
);

/** A second tap changes nothing while the first is on its way, but another meal does not wait for it. */
function oncePerMeal<Change extends { id: string }, Outcome>(send: (change: Change) => Observable<Outcome>) {
  return (changes: Observable<Change>) =>
    changes.pipe(
      groupBy(({ id }) => id),
      mergeMap(ofOneMeal => ofOneMeal.pipe(exhaustMap(send))),
    );
}

const isGone = (error: unknown) => error instanceof HttpErrorResponse && error.status === 404;

/** What the API takes as a food's weight. */
export function isWeight(grams: number): boolean {
  return Number.isInteger(grams) && grams > 0 && grams <= MAX_ITEM_GRAMS;
}

function changeRow({ rows }: MealState, key: number, change: Partial<MealRow>): Partial<MealState> {
  return { rows: rows.map(row => (row.key === key ? { ...row, ...change } : row)), edited: true };
}

/** The open meal as the API just gave it. */
function shown(meal: MealDto, state: MealState): Partial<MealState> {
  return { loaded: meal, error: null, stale: false, ...(!state.loaded && { version: meal.version }), ...fill(meal, state) };
}

/** The rows for a meal just loaded, unless the user has changed them or an estimate has filled them already. */
function fill(meal: MealDto, state: MealState): Partial<MealState> {
  // "Weighed" ticked before an estimate is there does not keep it from filling the page
  if (state.edited && (state.rows.length > 0 || state.filledFrom || meal.status === 'confirmed')) return {};
  let rows: Omit<MealRow, 'key'>[];
  let filledFrom = state.filledFrom;
  if (meal.status === 'confirmed') {
    rows = meal.items.map(({ foodId, name, values, ...item }) => ({
      ...item,
      food: foodId === null ? null : { id: foodId, name, values },
      alternatives: [],
      remembered: false,
      suggestedName: item.suggestedName ?? (foodId === null ? name : null),
    }));
  } else {
    if (state.rows.length > 0) return {};
    const estimate = meal.estimates.find(({ status }) => status === 'done');
    if (!estimate) return {};
    filledFrom = estimate.estimator;
    rows = estimate.foods
      .map(suggested => ({ ...choose(suggested), grams: suggested.grams, suggestedName: suggested.name, suggestedGrams: suggested.grams }))
      // What has to be chosen first, then where a wrong weight costs most
      .sort((a, b) => weightOf(b) - weightOf(a));
  }
  return {
    rows: rows.map((row, index) => ({ ...row, key: state.nextKey + index })),
    nextKey: state.nextKey + rows.length,
    version: meal.version,
    weighed: state.edited ? state.weighed : meal.weighed,
    filledFrom,
  };
}

/**
 * What the user chose for these words last time takes the place of a clear
 * match. Where nothing is clear, such as "cheese", it only comes first among
 * the choices: it may well be another one today.
 */
function choose({ food, remembered, alternatives }: SuggestedFoodDto): Pick<MealRow, 'food' | 'alternatives' | 'remembered'> {
  if (!remembered) return { food, alternatives, remembered: false };
  const others = alternatives.filter(({ id }) => id !== remembered.id);
  return food
    ? { food: remembered, alternatives: [food, ...others], remembered: true }
    : { food: null, alternatives: [remembered, ...others], remembered: false };
}

const weightOf = ({ food, grams }: { food: FoodDto | null; grams: number }) => (food ? (food.values.kcal ?? 0) * grams : Infinity);

function confirmation(store: { [Part in 'rows' | 'weighed' | 'filledFrom' | 'version']: () => MealState[Part] }): MealConfirm {
  const filledFrom = store.filledFrom();
  return {
    version: store.version(),
    weighed: store.weighed(),
    ...(filledFrom && { filledFrom }),
    items: store
      .rows()
      .flatMap(({ food, grams, suggestedName, suggestedGrams }) =>
        food ? [{ foodId: food.id, grams, ...(suggestedName && { suggestedName }), ...(suggestedGrams && { suggestedGrams }) }] : [],
      ),
  };
}

function summary({ foods, ...estimate }: MealEstimateDto): EstimateSummary {
  const matched = foods.flatMap(({ food, grams }) => (food ? [{ grams, values: food.values }] : []));
  const { kcal, sugar } = sumNutrients(matched);
  return { ...estimate, kcal: kcal.amount, sugar: sugar.amount, unmatched: foods.length - matched.length };
}
