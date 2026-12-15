import { computed, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { distinctUntilChanged, EMPTY, filter, ignoreElements, map, merge, switchMap, takeUntil } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnBrowseDto } from '@jost/models';
import { API_BASE_URL } from '@jost/shared';
import { apiErrorMessage } from './api-error';
import { browsePageEvents, browseStoreEvents, learnApiEvents } from './learn-events';
import { LabelStore } from './label.store';
import { knownLabels, showLabelsInUrl } from './label-filter';
import { type LearnCard, toCard } from './learn-models';
import { playClip } from './play-clip';

export type BrowseStatus = 'idle' | 'loading' | 'ready' | 'failed';

interface BrowseState {
  status: BrowseStatus;
  /** Only cards of recordings with any of these labels; empty for all. */
  labelIds: number[];
  /** Every card of the labels, shuffled by the server. */
  cards: LearnCard[];
  /** The card shown; cards.length once all were seen. */
  index: number;
  /** Whether the answer of the card shown is shown: the user guesses first. */
  revealed: boolean;
  error: string | null;
}

/**
 * Going through the cards without rating them (ADR 0009): back and forth,
 * the answer after a guess, nothing sent and nothing scheduled. Events only
 * (ADR 0006), like the review session.
 */
export const BrowseStore = signalStore(
  { providedIn: 'root' },

  withState<BrowseState>({ status: 'idle', labelIds: [], cards: [], index: 0, revealed: false, error: null }),

  withComputed(({ status, cards, index }) => ({
    current: computed<LearnCard | undefined>(() => cards()[index()]),
    isFirst: computed(() => index() === 0),
    /** Every card was shown and the user moved past the last one. */
    isFinished: computed(() => status() === 'ready' && cards().length > 0 && index() >= cards().length),
  })),

  withReducer(
    on(browsePageEvents.opened, browsePageEvents.labelsFiltered, browseStoreEvents.unknownLabelsDropped, ({ payload }) => ({
      status: 'loading' as const,
      labelIds: payload.labelIds,
      error: null,
    })),
    on(browsePageEvents.reshuffled, browsePageEvents.retried, () => ({ status: 'loading' as const, error: null })),
    on(learnApiEvents.browseLoaded, ({ payload }) => ({ status: 'ready' as const, cards: payload.cards, index: 0, revealed: false })),
    on(learnApiEvents.browseLoadFailed, ({ payload }) => ({ status: 'failed' as const, error: payload.message })),

    on(browsePageEvents.answerShown, () => ({ revealed: true })),
    // A card met again is a new guess
    on(browsePageEvents.movedOn, (_event, state) => ({ index: Math.min(state.index + 1, state.cards.length), revealed: false })),
    on(browsePageEvents.wentBack, (_event, state) => ({ index: Math.max(state.index - 1, 0), revealed: false })),
  ),

  withEventHandlers(
    (store, events = inject(Events), http = inject(HttpClient), apiBaseUrl = inject(API_BASE_URL), router = inject(Router), labels = inject(LabelStore)) => ({
      // A newer filter or shuffle drops the older answer; the reducers have set the labels
      load$: events
        .on(
          browsePageEvents.opened,
          browsePageEvents.labelsFiltered,
          browsePageEvents.reshuffled,
          browsePageEvents.retried,
          browseStoreEvents.unknownLabelsDropped,
        )
        .pipe(
          switchMap(() =>
            http
              .get<LearnBrowseDto>(`${apiBaseUrl}/learn/browse`, { params: store.labelIds().length > 0 ? { labels: store.labelIds().join(',') } : undefined })
              .pipe(
                mapResponse({
                  next: dto => learnApiEvents.browseLoaded({ cards: dto.cards.map(card => toCard(card, apiBaseUrl)) }),
                  error: error => learnApiEvents.browseLoadFailed({ message: apiErrorMessage(error) }),
                }),
              ),
          ),
        ),
      labelsInUrl$: events.on(browsePageEvents.labelsFiltered, browseStoreEvents.unknownLabelsDropped).pipe(
        switchMap(({ payload }) => showLabelsInUrl(router, payload.labelIds)),
        ignoreElements(),
      ),
      // The filter shows only labels that exist, so it shows what is filtered
      unknownLabels$: events.on(browsePageEvents.opened).pipe(
        switchMap(() =>
          knownLabels(events, labels, store.labelIds).pipe(
            map(labelIds => browseStoreEvents.unknownLabelsDropped({ labelIds })),
            takeUntil(events.on(browsePageEvents.closed)),
          ),
        ),
      ),
      // One clip at a time while the page is open; each card plays when it
      // comes up (the reducers have already moved to it), again on request
      player$: events.on(browsePageEvents.opened).pipe(
        switchMap(() =>
          merge(
            events.on(browsePageEvents.clipPlayed).pipe(map(({ payload }) => payload.url)),
            events.on(learnApiEvents.browseLoaded, browsePageEvents.movedOn, browsePageEvents.wentBack).pipe(
              filter(() => store.status() === 'ready'),
              map(() => store.current()),
              distinctUntilChanged(),
              map(card => card?.clipUrl ?? null),
            ),
          ).pipe(
            switchMap(url => (url ? playClip(url) : EMPTY)),
            takeUntil(events.on(browsePageEvents.closed)),
          ),
        ),
      ),
    }),
  ),
);
