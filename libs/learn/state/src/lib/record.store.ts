import { computed, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { EMPTY, exhaustMap, filter, map, merge, switchMap, takeUntil } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnWishDto, LearnWishRecordedDto } from '@jost/models';
import { ACCOUNT_EVENTS, API_BASE_URL } from '@jost/shared';
import { apiErrorMessage } from './api-error';
import { accountStreamEvents, learnApiEvents, microphoneEvents, recordPageEvents } from './learn-events';
import { recordMicrophone, takeFileName } from './microphone-recorder';

export type RecordStatus = 'idle' | 'loading' | 'ready' | 'failed';
/** 'asking' while the browser asks whether the microphone may be used. */
export type MicrophoneStatus = 'idle' | 'asking' | 'recording';

interface RecordState {
  status: RecordStatus;
  /** The open wishes of every set the account speaks (or edits), oldest first, whatever set is chosen. */
  toRecord: LearnWishDto[];
  error: string | null;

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

/**
 * Recording word wishes (ADR 0014): a speaker says the wished words of the
 * sets they speak into the microphone, and each becomes a card. The list
 * follows what others do at once, through the account's event stream.
 * Events only (ADR 0006).
 */
export const RecordStore = signalStore(
  { providedIn: 'root' },

  withState<RecordState>({
    status: 'idle',
    toRecord: [],
    error: null,
    ...noTake,
    recordError: null,
    recorded: null,
  }),

  withComputed(({ toRecord, recordingFor }) => ({
    /** The wish whose take is being recorded or kept. */
    recordingWish: computed(() => toRecord().find(wish => wish.id === recordingFor()) ?? null),
  })),

  withReducer(
    on(recordPageEvents.opened, () => ({ status: 'loading' as const, error: null, recordError: null, recorded: null })),
    on(recordPageEvents.retried, () => ({ status: 'loading' as const, error: null })),
    on(recordPageEvents.closed, () => ({ status: 'idle' as const, ...noTake })),
    on(learnApiEvents.toRecordLoaded, ({ payload }, state) => ({
      status: 'ready' as const,
      toRecord: payload.toRecord,
      // Someone else recorded or withdrew the wish meanwhile: its take has nothing left to become
      ...(state.recordingFor && !state.saving && !payload.toRecord.some(wish => wish.id === state.recordingFor) ? noTake : {}),
    })),
    on(learnApiEvents.toRecordLoadFailed, ({ payload }) => ({ status: 'failed' as const, error: payload.message })),
    // The page shows the wishes of the language chosen: a take for another one may have nowhere to show
    on(learnApiEvents.languageChanged, ({ payload }, state) =>
      state.saving || state.toRecord.find(wish => wish.id === state.recordingFor)?.language === payload.chosen ? {} : noTake,
    ),

    // A new take replaces the last one; none starts while one is recorded or saved
    on(recordPageEvents.recordingStarted, ({ payload }, state) =>
      state.microphone !== 'idle' || state.saving
        ? {}
        : { recordingFor: payload.wishId, microphone: 'asking' as const, take: null, recordError: null, recorded: null },
    ),
    // Only for a take whose wish is still there (record$ ends the recording otherwise)
    on(microphoneEvents.started, (_event, state) => (state.recordingFor ? { microphone: 'recording' as const } : {})),
    on(microphoneEvents.finished, ({ payload }, state) => (state.recordingFor ? { microphone: 'idle' as const, take: payload.file } : {})),
    on(microphoneEvents.failed, ({ payload }, state) => (state.recordingFor ? { microphone: 'idle' as const, take: null, recordError: payload.message } : {})),
    on(recordPageEvents.takeDiscarded, (_event, state) => (state.saving ? {} : noTake)),
    on(recordPageEvents.takeSaved, () => ({ saving: true, recordError: null })),
    on(learnApiEvents.wishRecorded, ({ payload }, state) => ({
      ...noTake,
      recorded: payload.card,
      toRecord: state.toRecord.filter(wish => wish.id !== payload.wishId),
    })),
    on(learnApiEvents.wishRecordFailed, ({ payload }) => ({ saving: false, recordError: payload.message })),
  ),

  withEventHandlers((store, events = inject(Events), http = inject(HttpClient), apiBaseUrl = inject(API_BASE_URL), accountEvents = inject(ACCOUNT_EVENTS)) => ({
    load$: merge(
      events.on(recordPageEvents.opened, recordPageEvents.retried),
      // Quietly, keeping the list shown until the new one is there
      events.on(accountStreamEvents.wishesChanged).pipe(filter(() => store.status() !== 'idle')),
    ).pipe(
      // The newest answer wins: a change while loading asks again
      switchMap(() =>
        http.get<LearnWishDto[]>(`${apiBaseUrl}/learn/wishes/to-record`).pipe(
          mapResponse({
            next: toRecord => learnApiEvents.toRecordLoaded({ toRecord }),
            error: error => learnApiEvents.toRecordLoadFailed({ message: apiErrorMessage(error) }),
          }),
          takeUntil(events.on(recordPageEvents.closed)),
        ),
      ),
    ),

    // Wishes made, withdrawn or recorded by others (and changed access) reach an open page at once
    stream$: events.on(recordPageEvents.opened).pipe(
      switchMap(() =>
        accountEvents.pipe(
          map(() => accountStreamEvents.wishesChanged()),
          takeUntil(events.on(recordPageEvents.closed)),
        ),
      ),
    ),

    // One take at a time. Leaving the page, throwing the take away, choosing
    // another language, or its wish going (recorded by someone else,
    // withdrawn) ends it and lets go of the microphone; a new start then
    // records the new wish only
    record$: events.on(recordPageEvents.recordingStarted).pipe(
      filter(() => store.microphone() === 'asking'),
      exhaustMap(() =>
        recordMicrophone(events.on(recordPageEvents.recordingStopped)).pipe(
          takeUntil(
            merge(
              events.on(recordPageEvents.closed, recordPageEvents.takeDiscarded),
              events.on(learnApiEvents.toRecordLoaded, learnApiEvents.languageChanged).pipe(filter(() => store.recordingFor() === null)),
            ),
          ),
        ),
      ),
    ),

    save$: events.on(recordPageEvents.takeSaved).pipe(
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
  })),
);
