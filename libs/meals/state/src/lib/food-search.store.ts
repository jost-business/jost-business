import { inject } from '@angular/core';
import { map, switchMap, takeUntil, timer } from 'rxjs';
import { signalStore, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { FoodDto } from '@jost/models';
import { apiErrorMessage, MealApi } from './meal-api';
import { foodSearchEvents, mealsApiEvents } from './meals-events';

interface FoodSearchState {
  text: string;
  /** Null until there is an answer to what is typed. */
  foods: FoodDto[] | null;
  error: string | null;
}

/** Long enough to not ask for every letter, short enough to not be noticed. */
export const SEARCH_DELAY_MS = 200;

/** Finds foods of the table while the user types. */
export const FoodSearchStore = signalStore(
  { providedIn: 'root' },

  withState<FoodSearchState>({ text: '', foods: null, error: null }),

  withReducer(
    on(foodSearchEvents.opened, () => ({ text: '', foods: null, error: null })),
    // The old answers stay until the new ones are there, so the list does not flicker
    on(foodSearchEvents.typed, ({ payload }) => (payload.text.trim() ? { text: payload.text, error: null } : { text: payload.text, foods: null, error: null })),
    on(mealsApiEvents.foodsFound, ({ payload }) => ({ foods: payload.foods, error: null })),
    on(mealsApiEvents.foodSearchFailed, ({ payload }) => ({ foods: null, error: payload.message })),
  ),

  withEventHandlers((_store, events = inject(Events), api = inject(MealApi)) => ({
    search$: events.on(foodSearchEvents.typed).pipe(
      map(({ payload }) => payload.text.trim()),
      switchMap(text =>
        text
          ? // The next letter cancels the wait as well as a search under way
            timer(SEARCH_DELAY_MS).pipe(
              switchMap(() =>
                api.foods(text).pipe(
                  mapResponse({
                    next: foods => mealsApiEvents.foodsFound({ foods }),
                    error: error => mealsApiEvents.foodSearchFailed({ message: apiErrorMessage(error) }),
                  }),
                ),
              ),
              takeUntil(events.on(foodSearchEvents.opened)),
            )
          : [],
      ),
    ),
  })),
);
