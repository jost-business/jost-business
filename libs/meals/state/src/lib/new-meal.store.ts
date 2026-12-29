import { computed, inject } from '@angular/core';
import { exhaustMap, filter } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import { apiErrorMessage, MealApi } from './meal-api';
import { addPageEvents, mealsApiEvents } from './meals-events';

interface NewMealState {
  photo: File | null;
  id: string;
  sending: boolean;
  error: string | null;
}

/**
 * A meal being added. The photo is kept until the API has it: without a
 * connection the user tries again with the same one, also after having
 * looked at another page meanwhile.
 */
export const NewMealStore = signalStore(
  { providedIn: 'root' },

  withState<NewMealState>({ photo: null, id: '', sending: false, error: null }),

  withComputed(({ photo }) => ({ hasUnsentPhoto: computed(() => photo() !== null) })),

  withReducer(
    on(addPageEvents.opened, () => ({ error: null })),
    on(addPageEvents.photoChosen, ({ payload }) => ({ photo: payload.photo, id: payload.id, error: null })),
    on(addPageEvents.submitted, (_event, { photo }) => (photo ? { sending: true, error: null } : { error: 'Take or choose a photo first' })),
    on(mealsApiEvents.mealAdded, () => ({ photo: null, sending: false })),
    on(mealsApiEvents.mealAddFailed, ({ payload }) => ({ sending: false, error: payload.message })),
  ),

  withEventHandlers((store, events = inject(Events), api = inject(MealApi)) => ({
    add$: events.on(addPageEvents.submitted).pipe(
      filter(() => store.photo() !== null),
      // A second tap while sending would save the meal twice
      exhaustMap(({ payload: { eatenAt, eatenOn, hint } }) =>
        api.add({ id: store.id(), eatenAt, eatenOn, ...(hint.trim() && { hint: hint.trim() }) }, store.photo() as File).pipe(
          mapResponse({
            next: meal => mealsApiEvents.mealAdded({ meal }),
            error: error => mealsApiEvents.mealAddFailed({ message: apiErrorMessage(error) }),
          }),
        ),
      ),
    ),
  })),
);
