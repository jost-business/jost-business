import { computed, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { catchError, concatMap, EMPTY, exhaustMap, filter, forkJoin, map, merge, mergeMap, of, switchMap, takeUntil } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnWishCreate, LearnWishDto, LearnWishRecordedDto } from '@jost/models';
import { ACCOUNT_EVENTS, API_BASE_URL } from '@jost/shared';
import { apiErrorMessage } from './api-error';
import { accountStreamEvents, learnApiEvents, microphoneEvents, wishesPageEvents } from './learn-events';
import { forChosenLanguage, LanguageStore } from './language.store';
import { recordMicrophone, takeFileName } from './microphone-recorder';

export type WishesStatus = 'idle' | 'loading' | 'ready' | 'failed';
/** 'asking' while the browser asks whether the microphone may be used. */
export type MicrophoneStatus = 'idle' | 'asking' | 'recording';

interface WishesState {
  status: WishesStatus;
  /** The chosen set's open wishes, oldest first; none while the account learns no set. */
  wishes: LearnWishDto[];
  /** The open wishes of every set the account speaks (or edits), whatever set is chosen. */
  toRecord: LearnWishDto[];
  error: string | null;

  /** A wish was sent and not answered yet. */
  wishing: boolean;
  wishError: string | null;
  /** Counts the wishes made on this page: the form starts empty again with each. */
  wishesMade: number;
  withdrawError: string | null;

  /** The wish a take is being recorded or kept for: one at a time. */
  recordingFor: string | null;
  microphone: MicrophoneStatus;
  /** The last take, to listen to and save, or to record again. */
  take: Blob | null;
  saving: boolean;
  recordError: string | null;
  /** The card the last saved take became, to say so. */
  recorded: LearnWishRecordedDto | null;
}

const noTake = { recordingFor: null, microphone: 'idle' as const, take: null, saving: false };

const without = (wishes: LearnWishDto[], id: string) => wishes.filter(wish => wish.id !== id);

/**
 * Word wishes (ADR 0014): a learner asks for words of the chosen set by
 * their English meaning; a speaker records the wishes of the sets they speak
 * with the microphone, and each becomes a card. The lists follow what others
 * do at once, through the account's event stream. Events only (ADR 0006).
 */
export const WishesStore = signalStore(
  { providedIn: 'root' },

  withState<WishesState>({
    status: 'idle',
    wishes: [],
    toRecord: [],
    error: null,
    wishing: false,
    wishError: null,
    wishesMade: 0,
    withdrawError: null,
    ...noTake,
    recordError: null,
    recorded: null,
  }),

  withComputed(({ toRecord, recordingFor }) => ({
    /** The wish whose take is being recorded or kept. */
    recordingWish: computed(() => toRecord().find(wish => wish.id === recordingFor()) ?? null),
  })),

  withReducer(
    on(wishesPageEvents.opened, () => ({ status: 'loading' as const, error: null, wishError: null, withdrawError: null, recordError: null, recorded: null })),
    on(wishesPageEvents.retried, () => ({ status: 'loading' as const, error: null })),
    on(wishesPageEvents.closed, () => ({ status: 'idle' as const, ...noTake })),
    // Another language: the open page shows its wishes; a closed one loads when it opens
    on(learnApiEvents.languageChanged, (_event, state) => (state.status === 'idle' ? {} : { status: 'loading' as const, error: null })),
    on(learnApiEvents.wishesLoaded, ({ payload }, state) => ({
      status: 'ready' as const,
      wishes: payload.wishes,
      toRecord: payload.toRecord,
      // Someone else recorded or withdrew the wish meanwhile: its take has nothing left to become
      ...(state.recordingFor && !state.saving && !payload.toRecord.some(wish => wish.id === state.recordingFor) ? noTake : {}),
    })),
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
    on(learnApiEvents.wishWithdrawn, ({ payload }, state) => ({
      wishes: without(state.wishes, payload.id),
      toRecord: without(state.toRecord, payload.id),
      ...(state.recordingFor === payload.id ? noTake : {}),
    })),
    on(learnApiEvents.wishWithdrawFailed, ({ payload }) => ({ withdrawError: payload.message })),

    // A new take replaces the last one; none starts while one is recorded or saved
    on(wishesPageEvents.recordingStarted, ({ payload }, state) =>
      state.microphone !== 'idle' || state.saving
        ? {}
        : { recordingFor: payload.wishId, microphone: 'asking' as const, take: null, recordError: null, recorded: null },
    ),
    // Only for a take whose wish is still there (record$ ends the recording otherwise)
    on(microphoneEvents.started, (_event, state) => (state.recordingFor ? { microphone: 'recording' as const } : {})),
    on(microphoneEvents.finished, ({ payload }, state) => (state.recordingFor ? { microphone: 'idle' as const, take: payload.file } : {})),
    on(microphoneEvents.failed, ({ payload }, state) => (state.recordingFor ? { microphone: 'idle' as const, take: null, recordError: payload.message } : {})),
    on(wishesPageEvents.takeDiscarded, (_event, state) => (state.saving ? {} : noTake)),
    on(wishesPageEvents.takeSaved, () => ({ saving: true, recordError: null })),
    on(learnApiEvents.wishRecorded, ({ payload }, state) => ({
      ...noTake,
      recorded: payload.card,
      wishes: without(state.wishes, payload.wishId),
      toRecord: without(state.toRecord, payload.wishId),
    })),
    on(learnApiEvents.wishRecordFailed, ({ payload }) => ({ saving: false, recordError: payload.message })),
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
        // Quietly, keeping the lists shown until the new ones are there
        events.on(accountStreamEvents.wishesChanged).pipe(filter(() => store.status() !== 'idle')),
      ).pipe(
        // The newest answer wins: a change while loading asks again
        switchMap(() =>
          forkJoin({
            wishes: forChosenLanguage(
              events,
              language,
              set => http.get<LearnWishDto[]>(`${apiBaseUrl}/learn/sets/${set}/wishes`),
              () => of<LearnWishDto[]>([]),
            ),
            toRecord: http.get<LearnWishDto[]>(`${apiBaseUrl}/learn/wishes/to-record`),
          }).pipe(
            mapResponse({
              next: loaded => learnApiEvents.wishesLoaded(loaded),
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

      // One take at a time. Leaving the page, throwing the take away, or its
      // wish going (recorded by someone else, withdrawn) ends it and lets go
      // of the microphone; a new start then records the new wish only
      record$: events.on(wishesPageEvents.recordingStarted).pipe(
        filter(() => store.microphone() === 'asking'),
        exhaustMap(() =>
          recordMicrophone(events.on(wishesPageEvents.recordingStopped)).pipe(
            takeUntil(
              merge(
                events.on(wishesPageEvents.closed, wishesPageEvents.takeDiscarded),
                events.on(learnApiEvents.wishesLoaded, learnApiEvents.wishWithdrawn).pipe(filter(() => store.recordingFor() === null)),
              ),
            ),
          ),
        ),
      ),

      save$: events.on(wishesPageEvents.takeSaved).pipe(
        exhaustMap(({ payload }) => {
          const take = store.take();
          if (!take) return EMPTY;
          // The text fields before the file, as the API reads them
          const body = new FormData();
          body.append('front', payload.front);
          if (payload.usage) body.append('usage', payload.usage);
          if (payload.example) body.append('example', payload.example);
          body.append('file', take, takeFileName(take));
          return http.post<LearnWishRecordedDto>(`${apiBaseUrl}/learn/wishes/${encodeURIComponent(payload.wishId)}/card`, body).pipe(
            mapResponse({
              next: card => learnApiEvents.wishRecorded({ wishId: payload.wishId, card }),
              error: error => learnApiEvents.wishRecordFailed({ wishId: payload.wishId, message: apiErrorMessage(error) }),
            }),
          );
        }),
      ),
    }),
  ),
);
