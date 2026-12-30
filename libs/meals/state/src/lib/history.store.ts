import { computed, inject } from '@angular/core';
import { map, switchMap } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import { type DaySummaryDto, NUTRIENTS, type NutrientTotals } from '@jost/models';
import { dayOf } from './day';
import { apiErrorMessage, MealApi } from './meal-api';
import { historyPageEvents, mealsApiEvents } from './meals-events';

interface HistoryState {
  from: string;
  to: string;
  /** Null until they are loaded. */
  days: DaySummaryDto[] | null;
  error: string | null;
}

/** The days of a week or a month, and an average one. */
export const HistoryStore = signalStore(
  { providedIn: 'root' },

  withState<HistoryState>({ from: '', to: '', days: null, error: null }),

  withComputed(({ days }) => ({ average: computed(() => averageDay(days() ?? [], dayOf(new Date()))) })),

  withReducer(
    on(historyPageEvents.opened, ({ payload }) => ({ ...payload, days: null, error: null })),
    on(historyPageEvents.retried, () => ({ error: null })),
    on(mealsApiEvents.daysLoaded, ({ payload }) => ({ days: payload.days })),
    on(mealsApiEvents.daysLoadFailed, ({ payload }) => ({ error: payload.message })),
  ),

  withEventHandlers((store, events = inject(Events), api = inject(MealApi)) => ({
    load$: events.on(historyPageEvents.opened, historyPageEvents.retried).pipe(
      map(() => ({ from: store.from(), to: store.to() })),
      switchMap(({ from, to }) =>
        api.days(from, to).pipe(
          mapResponse({
            next: days => mealsApiEvents.daysLoaded({ days }),
            error: error => mealsApiEvents.daysLoadFailed({ message: apiErrorMessage(error) }),
          }),
        ),
      ),
    ),
  })),
);

/**
 * What a day held on average. Only days that are over and whose meals are
 * all checked: any other would make the average too low.
 */
export function averageDay(days: readonly DaySummaryDto[], today: string): { days: number; totals: NutrientTotals } | null {
  const whole = days.filter(({ date, checked, open }) => date < today && checked > 0 && open === 0);
  if (whole.length === 0) return null;
  const totals = {} as NutrientTotals;
  for (const { key } of NUTRIENTS) {
    const values = whole.map(day => day.totals[key]);
    const known = values.flatMap(({ amount }) => amount ?? []);
    totals[key] = {
      amount: known.length > 0 ? known.reduce((sum, amount) => sum + amount, 0) / whole.length : null,
      missing: values.reduce((sum, { missing }) => sum + missing, 0),
    };
  }
  return { days: whole.length, totals };
}
