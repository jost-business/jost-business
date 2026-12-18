import { computed, inject } from '@angular/core';
import { Location } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { distinctUntilChanged, EMPTY, filter, ignoreElements, map, merge, of, switchMap, takeUntil, tap } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnBrowseDto } from '@jost/models';
import { API_BASE_URL, LEAVE_APP, loginHref } from '@jost/shared';
import { apiErrorMessage } from './api-error';
import { browsePageEvents, browseStoreEvents, learnApiEvents } from './learn-events';
import { withLabelFilter } from './label-filter';
import { forChosenLanguage, LanguageStore } from './language.store';
import { type LearnBrowseCard, toBrowseCard } from './learn-models';
import { playClip } from './play-clip';

export type BrowseStatus = 'idle' | 'loading' | 'ready' | 'failed';

interface BrowseState {
  status: BrowseStatus;
  /** Every card of the labels, shuffled by the server. */
  cards: LearnBrowseCard[];
  /** The card shown; cards.length once all were seen. */
  index: number;
  /** Whether the answer of the card shown is shown: the user guesses first. */
  revealed: boolean;
  error: string | null;
  /** Whether the page shows that the card can be swiped: until the user has swiped once, on this device. */
  swipeHint: boolean;
}

/** Where the device remembers that its user knows how to swipe. */
export const SWIPED_KEY = 'learn.swiped';

// Storage may be turned off (private modes, strict settings): then the hint
// shows each visit, which is all that is lost
function hasSwiped(): boolean {
  try {
    return localStorage.getItem(SWIPED_KEY) === 'yes';
  } catch {
    return false;
  }
}

function rememberSwiped(): void {
  try {
    localStorage.setItem(SWIPED_KEY, 'yes');
  } catch {
    // See hasSwiped
  }
}

/**
 * Going through the cards without rating them (ADR 0009): back and forth,
 * the answer after a guess, nothing sent and nothing scheduled. Events only
 * (ADR 0006), like the review session.
 */
export const BrowseStore = signalStore(
  { providedIn: 'root' },

  // A factory, so the device's memory is read when the store is made, not when the file loads
  withState<BrowseState>(() => ({ status: 'idle', cards: [], index: 0, revealed: false, error: null, swipeHint: !hasSwiped() })),

  withLabelFilter({ ...browsePageEvents, unknownLabelsDropped: browseStoreEvents.unknownLabelsDropped }),

  withComputed(({ status, cards, index }) => ({
    current: computed<LearnBrowseCard | undefined>(() => cards()[index()]),
    isFirst: computed(() => index() === 0),
    /** Every card was shown and the user moved past the last one. */
    isFinished: computed(() => status() === 'ready' && cards().length > 0 && index() >= cards().length),
  })),

  withReducer(
    on(browsePageEvents.opened, browsePageEvents.labelsFiltered, browseStoreEvents.unknownLabelsDropped, () => ({ status: 'loading' as const, error: null })),
    on(browsePageEvents.reshuffled, browsePageEvents.retried, () => ({ status: 'loading' as const, error: null })),
    // Another language: the open page shows its cards (ADR 0013); a closed one loads when it opens
    on(learnApiEvents.languageChanged, (_event, state) => (state.status === 'idle' ? {} : { status: 'loading' as const, error: null })),
    on(browsePageEvents.closed, () => ({ status: 'idle' as const })),
    on(learnApiEvents.browseLoaded, ({ payload }) => ({ status: 'ready' as const, cards: payload.cards, index: 0, revealed: false })),
    on(learnApiEvents.browseLoadFailed, ({ payload }) => ({ status: 'failed' as const, error: payload.message })),

    on(browsePageEvents.answerShown, () => ({ revealed: true })),
    // A card met again is a new guess
    on(browsePageEvents.movedOn, ({ payload }, state) => ({
      index: Math.min(state.index + 1, state.cards.length),
      revealed: false,
      swipeHint: state.swipeHint && !payload.swiped,
    })),
    on(browsePageEvents.wentBack, ({ payload }, state) => ({
      index: Math.max(state.index - 1, 0),
      revealed: false,
      swipeHint: state.swipeHint && !payload.swiped,
    })),
  ),

  withEventHandlers(
    (
      store,
      events = inject(Events),
      http = inject(HttpClient),
      apiBaseUrl = inject(API_BASE_URL),
      leaveApp = inject(LEAVE_APP),
      location = inject(Location),
      language = inject(LanguageStore),
    ) => ({
      // A newer filter or shuffle drops the older answer; the filter has the new labels already
      load$: merge(
        events.on(
          browsePageEvents.opened,
          browsePageEvents.labelsFiltered,
          browsePageEvents.reshuffled,
          browsePageEvents.retried,
          browseStoreEvents.unknownLabelsDropped,
        ),
        events.on(learnApiEvents.languageChanged).pipe(filter(() => store.status() === 'loading')),
      ).pipe(
        switchMap(() =>
          forChosenLanguage(
            events,
            language,
            set =>
              http.get<LearnBrowseDto>(`${apiBaseUrl}/learn/sets/${set}/browse`, {
                params: store.labelIds().length > 0 ? { labels: store.labelIds().join(',') } : undefined,
              }),
            () => of<LearnBrowseDto>({ cards: [] }),
          ).pipe(
            mapResponse({
              next: dto => learnApiEvents.browseLoaded({ cards: dto.cards.map(card => toBrowseCard(card, apiBaseUrl)) }),
              error: error =>
                error instanceof HttpErrorResponse && error.status === HttpStatusCode.Unauthorized
                  ? learnApiEvents.browseLoginRequired()
                  : learnApiEvents.browseLoadFailed({ message: apiErrorMessage(error) }),
            }),
            // Closed, the store is idle again and loads afresh when the page opens
            takeUntil(events.on(browsePageEvents.closed)),
          ),
        ),
      ),
      // The route needs a login (ADR 0013); a session that ended while the
      // page was open logs in again and comes back here
      loginRequired$: events.on(learnApiEvents.browseLoginRequired).pipe(
        tap(() => leaveApp(loginHref(location.prepareExternalUrl('/')))),
        ignoreElements(),
      ),
      // The device keeps it, so the hint does not come back on the next visit
      swipeRemembered$: events.on(browsePageEvents.movedOn, browsePageEvents.wentBack).pipe(
        filter(({ payload }) => payload.swiped),
        tap(rememberSwiped),
        ignoreElements(),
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
