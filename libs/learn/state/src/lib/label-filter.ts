import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { signalStoreFeature, withState } from '@ngrx/signals';
import { type EventCreator, Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { filter, from, ignoreElements, map, merge, type Observable, of, switchMap, take, takeUntil } from 'rxjs';
import { learnApiEvents } from './learn-events';
import { LabelStore } from './label.store';

/** "2,5" from the address; anything else there means no filter. */
export function labelIdsFrom(param: string | null): number[] {
  if (!param || !/^[1-9]\d{0,9}(,[1-9]\d{0,9})*$/.test(param)) return [];
  return [...new Set(param.split(',').map(Number))];
}

type LabelIdsEvent = EventCreator<string, { labelIds: number[] }>;

/**
 * The events of one page and its store that the filter follows. Each store
 * brings its own: a shared "unknown labels dropped" would reach every store
 * with a filter, and change the filters of pages that are not open.
 */
export interface LabelFilterEvents {
  /** With the labels from the page's address. */
  opened: LabelIdsEvent;
  labelsFiltered: LabelIdsEvent;
  /** The store's own: labels from the address that do not exist were taken out. */
  unknownLabelsDropped: LabelIdsEvent;
  closed: EventCreator<string, void>;
}

/**
 * A page's label filter (ADR 0009): which labels it shows, kept in the
 * address so a reload or a bookmark keeps it, and cleaned of labels that do
 * not exist. The store reacts to the same events to load what the labels
 * select; its reducers run before its handlers, so labelIds() is already new.
 */
export function withLabelFilter(page: LabelFilterEvents) {
  return signalStoreFeature(
    withState<{ /** Only what has any of these labels; empty for all. */ labelIds: number[] }>({ labelIds: [] }),

    withReducer(on(page.opened, page.labelsFiltered, page.unknownLabelsDropped, ({ payload }) => ({ labelIds: payload.labelIds }))),

    withEventHandlers((store, events = inject(Events), router = inject(Router), labels = inject(LabelStore)) => ({
      labelsInUrl$: events.on(page.labelsFiltered, page.unknownLabelsDropped).pipe(
        switchMap(({ payload }) => showLabelsInUrl(router, payload.labelIds)),
        ignoreElements(),
      ),
      // The filter shows only labels that exist, so it shows what is filtered
      unknownLabels$: events.on(page.opened).pipe(
        switchMap(() =>
          knownLabels(events, labels, store.labelIds).pipe(
            map(labelIds => page.unknownLabelsDropped({ labelIds })),
            takeUntil(events.on(page.closed)),
          ),
        ),
      ),
    })),
  );
}

function showLabelsInUrl(router: Router, labelIds: number[]): Observable<boolean> {
  return from(router.navigate([], { queryParams: { labels: labelIds.join(',') || null }, queryParamsHandling: 'merge', replaceUrl: true }));
}

/**
 * Once the labels are known: the filter without the ids of labels that do
 * not exist (an old bookmark, a label deleted since). Emits only when that
 * leaves something out. When the labels cannot be loaded, the filter cannot
 * be shown or taken away, so it goes: everything shows.
 */
function knownLabels(events: Events, labels: InstanceType<typeof LabelStore>, labelIds: () => number[]): Observable<number[]> {
  return merge(of(null), events.on(learnApiEvents.labelsLoaded, learnApiEvents.labelsLoadFailed)).pipe(
    filter(() => labels.status() === 'ready' || labels.status() === 'failed'),
    take(1),
    map(() => (labels.status() === 'failed' ? [] : labelIds().filter(id => labels.labels().some(label => label.id === id)))),
    filter(known => known.length < labelIds().length),
  );
}
