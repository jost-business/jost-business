import { inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { catchError, concatMap, filter, map, merge, mergeMap, of, switchMap, takeUntil } from 'rxjs';
import { signalStore, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnWishCreate, LearnWishDto } from '@jost/models';
import { ACCOUNT_EVENTS, API_BASE_URL } from '@jost/shared';
import { apiErrorMessage } from './api-error';
import { accountStreamEvents, learnApiEvents, wishesPageEvents } from './learn-events';
import { forChosenLanguage, LanguageStore } from './language.store';

export type WishesStatus = 'idle' | 'loading' | 'ready' | 'failed';

interface WishesState {
  status: WishesStatus;
  /**
   * The chosen set's open wishes the account may see, oldest first: a
   * learner's own, all of them for its speakers and editors. None while the
   * account learns no set.
   */
  wishes: LearnWishDto[];
  error: string | null;

  /** A wish was sent and not answered yet. */
  wishing: boolean;
  wishError: string | null;
  /** Counts the wishes made on this page: the form starts empty again with each. */
  wishesMade: number;
  withdrawError: string | null;
}

/**
 * Word wishes (ADR 0014): a learner asks for words of the chosen set by
 * their English meaning, an editor writes them ahead. A speaker records them
 * on another page (RecordStore). The list follows what others do at once,
 * through the account's event stream. Events only (ADR 0006).
 */
export const WishesStore = signalStore(
  { providedIn: 'root' },

  withState<WishesState>({
    status: 'idle',
    wishes: [],
    error: null,
    wishing: false,
    wishError: null,
    wishesMade: 0,
    withdrawError: null,
  }),

  withReducer(
    on(wishesPageEvents.opened, () => ({ status: 'loading' as const, error: null, wishError: null, withdrawError: null })),
    on(wishesPageEvents.retried, () => ({ status: 'loading' as const, error: null })),
    on(wishesPageEvents.closed, () => ({ status: 'idle' as const })),
    // Another language: the open page shows its wishes; a closed one loads when it opens
    on(learnApiEvents.languageChanged, (_event, state) => (state.status === 'idle' ? {} : { status: 'loading' as const, error: null })),
    on(learnApiEvents.wishesLoaded, ({ payload }) => ({ status: 'ready' as const, wishes: payload.wishes })),
    on(learnApiEvents.wishesLoadFailed, ({ payload }) => ({ status: 'failed' as const, error: payload.message })),

    on(wishesPageEvents.wished, () => ({ wishing: true, wishError: null })),
    on(learnApiEvents.wishAdded, ({ payload }, state) => ({
      wishing: false,
      wishesMade: state.wishesMade + 1,
      // The stream's reload may have brought it already
      wishes: state.wishes.some(wish => wish.id === payload.id) ? state.wishes : [...state.wishes, payload],
    })),
    on(learnApiEvents.wishFailed, ({ payload }) => ({ wishing: false, wishError: payload.message })),

    on(wishesPageEvents.withdrawn, () => ({ withdrawError: null })),
    on(learnApiEvents.wishWithdrawn, ({ payload }, state) => ({ wishes: state.wishes.filter(wish => wish.id !== payload.id) })),
    on(learnApiEvents.wishWithdrawFailed, ({ payload }) => ({ withdrawError: payload.message })),
  ),

  withEventHandlers(
    (
      store,
      events = inject(Events),
      http = inject(HttpClient),
      apiBaseUrl = inject(API_BASE_URL),
      language = inject(LanguageStore),
      accountEvents = inject(ACCOUNT_EVENTS),
    ) => ({
      load$: merge(
        events.on(wishesPageEvents.opened, wishesPageEvents.retried),
        events.on(learnApiEvents.languageChanged).pipe(filter(() => store.status() === 'loading')),
        // Quietly, keeping the list shown until the new one is there
        events.on(accountStreamEvents.wishesChanged).pipe(filter(() => store.status() !== 'idle')),
      ).pipe(
        // The newest answer wins: a change while loading asks again
        switchMap(() =>
          forChosenLanguage(
            events,
            language,
            set => http.get<LearnWishDto[]>(`${apiBaseUrl}/learn/sets/${set}/wishes`),
            () => of<LearnWishDto[]>([]),
          ).pipe(
            mapResponse({
              next: wishes => learnApiEvents.wishesLoaded({ wishes }),
              error: error => learnApiEvents.wishesLoadFailed({ message: apiErrorMessage(error) }),
            }),
            takeUntil(events.on(wishesPageEvents.closed)),
          ),
        ),
      ),

      // Wishes made, withdrawn or recorded by others (and changed access) reach an open page at once
      stream$: events.on(wishesPageEvents.opened).pipe(
        switchMap(() =>
          accountEvents.pipe(
            map(() => accountStreamEvents.wishesChanged()),
            takeUntil(events.on(wishesPageEvents.closed)),
          ),
        ),
      ),

      // In the order they were made
      wish$: events.on(wishesPageEvents.wished).pipe(
        concatMap(({ payload }) => {
          const set = language.chosen();
          if (!set) return of(learnApiEvents.wishFailed({ message: 'Choose a language first' }));
          const { meaning, labelIds, front, usage, example } = payload;
          const body: LearnWishCreate = { meaning, labelIds, ...(front && { front }), ...(usage && { usage }), ...(example && { example }) };
          return http.post<LearnWishDto>(`${apiBaseUrl}/learn/sets/${set}/wishes`, body).pipe(
            mapResponse({
              next: wish => learnApiEvents.wishAdded(wish),
              error: error => learnApiEvents.wishFailed({ message: apiErrorMessage(error) }),
            }),
          );
        }),
      ),

      withdraw$: events.on(wishesPageEvents.withdrawn).pipe(
        mergeMap(({ payload }) =>
          http.delete(`${apiBaseUrl}/learn/wishes/${encodeURIComponent(payload.id)}`).pipe(
            map(() => learnApiEvents.wishWithdrawn({ id: payload.id })),
            // Gone already (a second tap, someone recorded it): what the user wanted
            catchError((error: unknown) =>
              of(
                error instanceof HttpErrorResponse && error.status === 404
                  ? learnApiEvents.wishWithdrawn({ id: payload.id })
                  : learnApiEvents.wishWithdrawFailed({ id: payload.id, message: apiErrorMessage(error) }),
              ),
            ),
          ),
        ),
      ),
    }),
  ),
);
