import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { signalStoreFeature, withState } from '@ngrx/signals';
import { type EventCreator, Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { filter, from, ignoreElements, map, merge, type Observable, of, switchMap, take, takeUntil } from 'rxjs';
import { learnApiEvents } from './learn-events';
import { LabelStore } from './label.store';
import { LanguageStore } from './language.store';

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
 * address so a reload or a bookmark keeps it, and cleaned of labels it does
 * not offer: those that do not exist, and those no card of the chosen
 * language has (ADR 0013). The store reacts to the same events to load what
 * the labels select; its reducers run before its handlers, so labelIds() is
 * already new.
 */
export function withLabelFilter(page: LabelFilterEvents) {
  return signalStoreFeature(
    withState<{ /** Only what has any of these labels; empty for all. */ labelIds: number[] }>({ labelIds: [] }),

    withReducer(
      on(page.opened, page.labelsFiltered, page.unknownLabelsDropped, ({ payload }) => ({ labelIds: payload.labelIds })),
      // Before the store loads the cards of the new language with them
      on(learnApiEvents.languageChanged, ({ payload }, state) => ({ labelIds: state.labelIds.filter(id => payload.labelIds.includes(id)) })),
    ),

    withEventHandlers((store, events = inject(Events), router = inject(Router), labels = inject(LabelStore), language = inject(LanguageStore)) => ({
      labelsInUrl$: events.on(page.labelsFiltered, page.unknownLabelsDropped).pipe(
        switchMap(({ payload }) => showLabelsInUrl(router, payload.labelIds)),
        ignoreElements(),
      ),
      // The filter shows only the labels it offers, so it shows what is filtered
      unknownLabels$: events.on(page.opened).pipe(
        switchMap(() =>
          knownLabels(events, labels, language, store.labelIds).pipe(
            map(labelIds => page.unknownLabelsDropped({ labelIds })),
            takeUntil(events.on(page.closed)),
          ),
        ),
      ),
      // The reducer has dropped what the new language does not offer
      languageInUrl$: events.on(page.opened).pipe(
        switchMap(() =>
          events.on(learnApiEvents.languageChanged).pipe(
            switchMap(() => showLabelsInUrl(router, store.labelIds())),
            takeUntil(events.on(page.closed)),
          ),
        ),
        ignoreElements(),
      ),
    })),
  );
}

function showLabelsInUrl(router: Router, labelIds: number[]): Observable<boolean> {
  return from(router.navigate([], { queryParams: { labels: labelIds.join(',') || null }, queryParamsHandling: 'merge', replaceUrl: true }));
}

/**
 * Once the labels and the chosen language are known: the filter without the
 * ids the filter does not offer (an old bookmark, a label deleted since, one
 * only cards of another language have). Emits only when that leaves
 * something out. When either cannot be loaded, the filter cannot be shown or
 * taken away, so it goes: everything shows.
 */
function knownLabels(
  events: Events,
  labels: InstanceType<typeof LabelStore>,
  language: InstanceType<typeof LanguageStore>,
  labelIds: () => number[],
): Observable<number[]> {
  const settled = (status: string) => status === 'ready' || status === 'failed';
  return merge(
    of(null),
    events.on(learnApiEvents.labelsLoaded, learnApiEvents.labelsLoadFailed, learnApiEvents.languagesLoaded, learnApiEvents.languagesLoadFailed),
  ).pipe(
    filter(() => settled(labels.status()) && settled(language.status())),
    take(1),
    map(() =>
      labels.status() === 'failed' || language.status() === 'failed' ? [] : labelIds().filter(id => language.filterLabels().some(label => label.id === id)),
    ),
    filter(known => known.length < labelIds().length),
  );
}
