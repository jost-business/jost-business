import { computed, inject, InjectionToken } from '@angular/core';
import { Location } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { distinctUntilChanged, EMPTY, filter, ignoreElements, map, merge, of, switchMap, takeUntil, tap } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnBrowseDto } from '@jost/models';
import { API_BASE_URL, LEAVE_APP, loginHref } from '@jost/shared';
import { apiErrorMessage } from './api-error';
import { learnApiEvents, listenPageEvents, listenStoreEvents } from './learn-events';
import { withLabelFilter } from './label-filter';
import { forChosenLanguage, LanguageStore } from './language.store';
import { type LearnBrowseCard, toBrowseCard } from './learn-models';
import { dealRound, hasEnoughMeanings, type ListenQuestion, type Random } from './listen-round';
import { playClip } from './play-clip';

/** Where a round's order and its wrong meanings come from; tests give their own to know them. */
export const LISTEN_RANDOM = new InjectionToken<Random>('LISTEN_RANDOM', { factory: () => Math.random });

export type ListenStatus = 'idle' | 'loading' | 'ready' | 'failed';

interface ListenState {
  status: ListenStatus;
  /** Every card of the chosen language: the questions are those of the labels, the wrong meanings come from all. */
  cards: LearnBrowseCard[];
  /** The round; a question answered wrongly is asked again at its end. */
  questions: ListenQuestion[];
  /** The question shown; questions.length once all were answered. */
  index: number;
  /** The meaning picked for the question shown; null until then. */
  chosen: string | null;
  /** Questions answered right the first time they were asked. */
  rightFirstTime: number;
  /** Questions moved past unanswered the first time they were asked: they are not counted. */
  skipped: number;
  error: string | null;
}

/**
 * Listening to a card and picking its meaning among four (ADR 0016): outside
 * the FSRS schedule, nothing sent and nothing kept. Events only (ADR 0006),
 * like going through the cards.
 */
export const ListenStore = signalStore(
  { providedIn: 'root' },

  withState<ListenState>({ status: 'idle', cards: [], questions: [], index: 0, chosen: null, rightFirstTime: 0, skipped: 0, error: null }),

  withLabelFilter({ ...listenPageEvents, unknownLabelsDropped: listenStoreEvents.unknownLabelsDropped }),

  withComputed(({ status, cards, questions, index, chosen, skipped }) => {
    const current = computed<ListenQuestion | undefined>(() => questions()[index()]);
    return {
      current,
      answered: computed(() => chosen() !== null),
      isRight: computed(() => chosen() !== null && chosen() === current()?.card.back),
      /** Every question was answered or skipped, those asked again too. */
      isFinished: computed(() => status() === 'ready' && questions().length > 0 && index() >= questions().length),
      /** The cards of the round that were answered, each counted once. */
      asked: computed(() => questions().filter(question => !question.again).length - skipped()),
      /** There are cards, but fewer than four different meanings: no question can be asked. */
      tooFewMeanings: computed(() => status() === 'ready' && cards().length > 0 && !hasEnoughMeanings(cards())),
    };
  }),

  withReducer(
    on(listenPageEvents.opened, listenPageEvents.retried, () => ({ status: 'loading' as const, error: null })),
    // Another language: the open page asks about its cards (ADR 0013); a closed one loads when it opens
    on(learnApiEvents.languageChanged, (_event, state) => (state.status === 'idle' ? {} : { status: 'loading' as const, error: null })),
    on(listenPageEvents.closed, () => ({ status: 'idle' as const })),
    // Still loading: the round is dealt from them next
    on(learnApiEvents.listenCardsLoaded, ({ payload }) => ({ cards: payload.cards })),
    on(learnApiEvents.listenLoadFailed, ({ payload }) => ({ status: 'failed' as const, error: payload.message })),
    on(listenStoreEvents.roundDealt, ({ payload }) => ({
      status: 'ready' as const,
      questions: payload.questions,
      index: 0,
      chosen: null,
      rightFirstTime: 0,
      skipped: 0,
    })),

    // The first answer counts; a wrong one brings the card back at the end
    // of the round. Its meanings come again in another order (each one place
    // on), so the place is not what is remembered
    on(listenPageEvents.answerChosen, ({ payload }, state) => {
      const question = state.questions[state.index];
      if (!question || state.chosen !== null) return {};
      const right = payload.meaning === question.card.back;
      return {
        chosen: payload.meaning,
        rightFirstTime: state.rightFirstTime + (right && !question.again ? 1 : 0),
        questions: right ? state.questions : [...state.questions, { ...question, choices: [...question.choices.slice(1), question.choices[0]], again: true }],
      };
    }),
    // Unanswered, the question is skipped: it does not come again and does not count
    on(listenPageEvents.movedOn, (_event, state) => {
      const question = state.questions[state.index];
      if (!question) return {};
      const skipped = state.chosen === null && !question.again;
      return { index: state.index + 1, chosen: null, skipped: state.skipped + (skipped ? 1 : 0) };
    }),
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
      random = inject(LISTEN_RANDOM),
    ) => ({
      // Every card of the language, whatever the filter: the wrong meanings come from all of them
      load$: merge(
        events.on(listenPageEvents.opened, listenPageEvents.retried),
        events.on(learnApiEvents.languageChanged).pipe(filter(() => store.status() === 'loading')),
      ).pipe(
        switchMap(() =>
          forChosenLanguage(
            events,
            language,
            set => http.get<LearnBrowseDto>(`${apiBaseUrl}/learn/sets/${set}/browse`),
            () => of<LearnBrowseDto>({ cards: [] }),
          ).pipe(
            mapResponse({
              next: dto => learnApiEvents.listenCardsLoaded({ cards: dto.cards.map(card => toBrowseCard(card, apiBaseUrl)) }),
              error: error =>
                error instanceof HttpErrorResponse && error.status === HttpStatusCode.Unauthorized
                  ? learnApiEvents.listenLoginRequired()
                  : learnApiEvents.listenLoadFailed({ message: apiErrorMessage(error) }),
            }),
            takeUntil(events.on(listenPageEvents.closed)),
          ),
        ),
      ),
      // The cards are there already: another filter or a new round needs no
      // request. While they load, the filter's labels are used once they come
      deal$: merge(
        events.on(learnApiEvents.listenCardsLoaded),
        events
          .on(listenPageEvents.labelsFiltered, listenPageEvents.reshuffled, listenStoreEvents.unknownLabelsDropped)
          .pipe(filter(() => store.status() === 'ready')),
      ).pipe(map(() => listenStoreEvents.roundDealt({ questions: dealRound(store.cards(), store.labelIds(), random) }))),
      // The route needs a login (ADR 0013); a session that ended while the
      // page was open logs in again and comes back here, way and labels kept
      loginRequired$: events.on(learnApiEvents.listenLoginRequired).pipe(
        tap(() => leaveApp(loginHref(location.prepareExternalUrl(location.path() || '/')))),
        ignoreElements(),
      ),
      // One clip at a time while the page is open: each question plays when
      // it comes up, again on request, and once more after a wrong answer,
      // now that the word is shown
      player$: events.on(listenPageEvents.opened).pipe(
        switchMap(() =>
          merge(
            events.on(listenPageEvents.clipPlayed).pipe(map(({ payload }) => payload.url)),
            events.on(listenPageEvents.answerChosen).pipe(
              filter(() => store.answered() && !store.isRight()),
              map(() => store.current()?.card.clipUrl ?? null),
            ),
            events.on(listenStoreEvents.roundDealt, listenPageEvents.movedOn).pipe(
              filter(() => store.status() === 'ready'),
              map(() => store.current()),
              distinctUntilChanged(),
              map(question => question?.card.clipUrl ?? null),
            ),
          ).pipe(
            switchMap(url => (url ? playClip(url) : EMPTY)),
            takeUntil(events.on(listenPageEvents.closed)),
          ),
        ),
      ),
    }),
  ),
);
