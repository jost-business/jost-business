import { inject } from '@angular/core';
import { concatMap, switchMap } from 'rxjs';
import { signalStore, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import { dayOf } from './day';
import { apiErrorMessage, MealApi } from './meal-api';
import { mealsApiEvents, settingsPageEvents } from './meals-events';

interface GoalState {
  status: 'loading' | 'ready' | 'failed';
  /** Calories a day not to go over; null for no goal. */
  kcal: number | null;
  saving: boolean;
  /** The goal shown was just saved. */
  saved: boolean;
  error: string | null;
}

/** The daily goal. A new one counts from today; the days before keep theirs. */
export const GoalStore = signalStore(
  { providedIn: 'root' },

  withState<GoalState>({ status: 'loading', kcal: null, saving: false, saved: false, error: null }),

  withReducer(
    on(settingsPageEvents.opened, () => ({ status: 'loading' as const, saved: false, error: null })),
    on(mealsApiEvents.goalLoaded, ({ payload }) => ({ status: 'ready' as const, kcal: payload.kcal })),
    on(mealsApiEvents.goalLoadFailed, ({ payload }) => ({ status: 'failed' as const, error: payload.message })),
    on(settingsPageEvents.goalSubmitted, () => ({ saving: true, saved: false, error: null })),
    on(mealsApiEvents.goalSaved, ({ payload }) => ({ saving: false, saved: true, kcal: payload.kcal })),
    on(mealsApiEvents.goalSaveFailed, ({ payload }) => ({ saving: false, error: payload.message })),
  ),

  withEventHandlers((_store, events = inject(Events), api = inject(MealApi)) => ({
    load$: events.on(settingsPageEvents.opened).pipe(
      switchMap(() =>
        api.goal(dayOf(new Date())).pipe(
          mapResponse({
            next: ({ kcal }) => mealsApiEvents.goalLoaded({ kcal }),
            error: error => mealsApiEvents.goalLoadFailed({ message: apiErrorMessage(error) }),
          }),
        ),
      ),
    ),
    save$: events.on(settingsPageEvents.goalSubmitted).pipe(
      concatMap(({ payload }) =>
        api.setGoal({ kcal: payload.kcal, from: dayOf(new Date()) }).pipe(
          mapResponse({
            next: ({ kcal }) => mealsApiEvents.goalSaved({ kcal }),
            error: error => mealsApiEvents.goalSaveFailed({ message: apiErrorMessage(error) }),
          }),
        ),
      ),
    ),
  })),
);
