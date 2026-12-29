import { computed, inject } from '@angular/core';
import { exhaustMap, filter, map, merge, switchMap, takeUntil } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import { type MealDayDto, sumNutrients } from '@jost/models';
import { ACCOUNT_EVENTS } from '@jost/shared';
import { apiErrorMessage, MealApi } from './meal-api';
import { dayPageEvents, mealPageEvents, mealsApiEvents, mealStreamEvents } from './meals-events';

interface DayState {
  /** The day shown (YYYY-MM-DD); null while the page is closed. */
  date: string | null;
  /** The day as last loaded: may still be the one before while the next loads. */
  loaded: MealDayDto | null;
  error: string | null;
  /** A change of a meal failed after its page was left. Kept until a day has shown it. */
  changeError: string | null;
  /** The meal whose page is open: it shows its own failures. */
  openMeal: string | null;
}

/** One day: its meals, and what the confirmed ones hold together. */
export const DayStore = signalStore(
  { providedIn: 'root' },

  withState<DayState>({ date: null, loaded: null, error: null, changeError: null, openMeal: null }),

  withComputed(({ date, loaded }) => {
    /** Never another day's meals under this day's date. */
    const day = computed(() => (loaded()?.date === date() ? loaded() : null));
    const confirmed = computed(() => (day()?.meals ?? []).filter(meal => meal.status === 'confirmed'));
    const totals = computed(() => sumNutrients(confirmed().flatMap(meal => meal.items)));
    return {
      day,
      totals,
      foodCount: computed(() => confirmed().reduce((count, meal) => count + meal.items.length, 0)),
      eatenKcal: computed(() => totals().kcal.amount ?? 0),
      /** Meals that do not count yet: the day's sum is too low until they are checked. */
      openCount: computed(() => (day()?.meals.length ?? 0) - confirmed().length),
    };
  }),

  withReducer(
    on(dayPageEvents.opened, ({ payload }) => ({ date: payload.date, error: null })),
    on(dayPageEvents.retried, () => ({ error: null })),
    on(dayPageEvents.closed, () => ({ date: null, changeError: null })),
    on(mealPageEvents.opened, ({ payload }) => ({ openMeal: payload.id })),
    on(mealPageEvents.closed, () => ({ openMeal: null })),
    on(mealsApiEvents.dayLoaded, ({ payload }) => ({ loaded: payload.day, error: null })),
    on(mealsApiEvents.mealChangeFailed, ({ payload }, { openMeal }) => (payload.id === openMeal ? {} : { changeError: payload.message })),
    on(mealsApiEvents.dayLoadFailed, ({ payload }) => ({ error: payload.message })),
  ),

  withEventHandlers((store, events = inject(Events), api = inject(MealApi), accountEvents = inject(ACCOUNT_EVENTS)) => ({
    load$: merge(events.on(dayPageEvents.opened, dayPageEvents.retried), events.on(mealStreamEvents.mealsChanged)).pipe(
      map(() => store.date()),
      filter(date => date !== null),
      // The newest question wins: another day, or a change while loading
      switchMap(date =>
        api.day(date).pipe(
          mapResponse({
            next: day => mealsApiEvents.dayLoaded({ day }),
            error: error => mealsApiEvents.dayLoadFailed({ message: apiErrorMessage(error) }),
          }),
          takeUntil(events.on(dayPageEvents.closed)),
        ),
      ),
    ),

    // While a page is open; `reconnected` too, since anything may have happened meanwhile
    stream$: events.on(dayPageEvents.opened).pipe(
      // Once until the page closes: moving through the days must not open the stream again
      exhaustMap(() =>
        accountEvents.pipe(
          filter(event => event === 'meals-changed' || event === 'reconnected'),
          map(() => mealStreamEvents.mealsChanged()),
          takeUntil(events.on(dayPageEvents.closed)),
        ),
      ),
    ),
  })),
);
