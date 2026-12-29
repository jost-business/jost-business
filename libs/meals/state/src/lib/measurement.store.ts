import { computed, inject } from '@angular/core';
import { switchMap } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { MeasuredMealDto } from '@jost/models';
import { compareModels } from './compare-models';
import { apiErrorMessage, MealApi } from './meal-api';
import { mealsApiEvents, modelsPageEvents } from './meals-events';

interface MeasurementState {
  /** Null until they are loaded. */
  meals: MeasuredMealDto[] | null;
  error: string | null;
}

/** The weighed meals, and what they say about the models. */
export const MeasurementStore = signalStore(
  { providedIn: 'root' },

  withState<MeasurementState>({ meals: null, error: null }),

  withComputed(({ meals }) => ({ results: computed(() => compareModels(meals() ?? [])) })),

  withReducer(
    on(modelsPageEvents.opened, () => ({ meals: null, error: null })),
    on(mealsApiEvents.measurementsLoaded, ({ payload }) => ({ meals: payload.meals })),
    on(mealsApiEvents.measurementsLoadFailed, ({ payload }) => ({ error: payload.message })),
  ),

  withEventHandlers((_store, events = inject(Events), api = inject(MealApi)) => ({
    load$: events.on(modelsPageEvents.opened).pipe(
      switchMap(() =>
        api.measurements().pipe(
          mapResponse({
            next: meals => mealsApiEvents.measurementsLoaded({ meals }),
            error: error => mealsApiEvents.measurementsLoadFailed({ message: apiErrorMessage(error) }),
          }),
        ),
      ),
    ),
  })),
);
