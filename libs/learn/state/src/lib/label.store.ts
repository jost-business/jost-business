import { inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { concatMap, filter, map, merge, type Observable, switchMap } from 'rxjs';
import { signalStore, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnLabelDto } from '@jost/models';
import { API_BASE_URL } from '@jost/shared';
import { apiErrorMessage } from './api-error';
import {
  browsePageEvents,
  capturePageEvents,
  learnApiEvents,
  listenPageEvents,
  markingPageEvents,
  recordPageEvents,
  reviewPageEvents,
  wordsPageEvents,
  wishesPageEvents,
} from './learn-events';

export type LabelsStatus = 'idle' | 'loading' | 'ready' | 'failed';

interface LabelState {
  status: LabelsStatus;
  /** In alphabetical order, as the API sends them. */
  labels: LearnLabelDto[];
  /** Changes sent and not answered yet. */
  pending: number;
  error: string | null;
}

type LabelChange = ReturnType<typeof capturePageEvents.labelCreated | typeof capturePageEvents.labelEdited | typeof capturePageEvents.labelDeleted>;

/**
 * The labels recordings are grouped by (ADR 0009), for the capture and the
 * review page. Loaded once; changes show once the API has saved them.
 */
export const LabelStore = signalStore(
  { providedIn: 'root' },

  withState<LabelState>({ status: 'idle', labels: [], pending: 0, error: null }),

  withReducer(
    // Loaded once; a page opened again finds them there
    on(
      capturePageEvents.opened,
      markingPageEvents.opened,
      reviewPageEvents.opened,
      browsePageEvents.opened,
      listenPageEvents.opened,
      wordsPageEvents.opened,
      wishesPageEvents.opened,
      recordPageEvents.opened,
      (_event, state) => (state.status === 'ready' || state.status === 'loading' ? {} : { status: 'loading' as const, error: null }),
    ),
    on(learnApiEvents.labelsLoaded, ({ payload }) => ({ status: 'ready' as const, labels: payload.labels })),
    on(learnApiEvents.labelsLoadFailed, ({ payload }) => ({ status: 'failed' as const, error: payload.message })),

    on(capturePageEvents.labelCreated, capturePageEvents.labelEdited, capturePageEvents.labelDeleted, (_event, state) => ({
      pending: state.pending + 1,
      error: null,
    })),
    on(learnApiEvents.labelCreated, learnApiEvents.labelUpdated, learnApiEvents.labelRemoved, learnApiEvents.labelChangeFailed, (_event, state) => ({
      pending: state.pending - 1,
    })),
    on(learnApiEvents.labelCreated, learnApiEvents.labelUpdated, ({ payload }, state) => ({
      labels: sortByName([...state.labels.filter(label => label.id !== payload.id), payload]),
    })),
    on(learnApiEvents.labelRemoved, ({ payload }, state) => ({ labels: state.labels.filter(label => label.id !== payload.id) })),
    on(learnApiEvents.labelChangeFailed, ({ payload }) => ({ error: payload.message })),
  ),

  withEventHandlers((store, events = inject(Events), http = inject(HttpClient), apiBaseUrl = inject(API_BASE_URL)) => {
    const api = `${apiBaseUrl}/learn/labels`;

    const save = (change: LabelChange): Observable<ReturnType<(typeof learnApiEvents)[keyof typeof learnApiEvents]>> => {
      switch (change.type) {
        case capturePageEvents.labelCreated.type:
          return http.post<LearnLabelDto>(api, change.payload).pipe(map(label => learnApiEvents.labelCreated(label)));
        case capturePageEvents.labelEdited.type: {
          const { id, changes } = change.payload;
          return http.patch<LearnLabelDto>(`${api}/${id}`, changes).pipe(map(label => learnApiEvents.labelUpdated(label)));
        }
        case capturePageEvents.labelDeleted.type: {
          const { id } = change.payload;
          return http.delete(`${api}/${id}`).pipe(map(() => learnApiEvents.labelRemoved({ id })));
        }
      }
    };

    return {
      // The reducer moved to 'loading' only when the labels were not there yet
      load$: events
        .on(
          capturePageEvents.opened,
          markingPageEvents.opened,
          reviewPageEvents.opened,
          browsePageEvents.opened,
          listenPageEvents.opened,
          wordsPageEvents.opened,
          wishesPageEvents.opened,
          recordPageEvents.opened,
        )
        .pipe(
          filter(() => store.status() === 'loading'),
          switchMap(() =>
            http.get<LearnLabelDto[]>(api).pipe(
              mapResponse({
                next: labels => learnApiEvents.labelsLoaded({ labels }),
                error: error => learnApiEvents.labelsLoadFailed({ message: apiErrorMessage(error) }),
              }),
            ),
          ),
        ),

      // In the order the user made them, like the library's changes
      changes$: merge(events.on(capturePageEvents.labelCreated), events.on(capturePageEvents.labelEdited), events.on(capturePageEvents.labelDeleted)).pipe(
        concatMap(change =>
          save(change).pipe(
            mapResponse({
              next: answer => answer,
              error: error => learnApiEvents.labelChangeFailed({ message: apiErrorMessage(error) }),
            }),
          ),
        ),
      ),
    };
  }),
);

function sortByName(labels: LearnLabelDto[]): LearnLabelDto[] {
  return [...labels].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}
