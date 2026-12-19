import { computed, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { concatMap, distinctUntilChanged, EMPTY, filter, map, merge, of, switchMap, takeUntil } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnPracticeDto, LearnQueueCardDto, LearnRating, LearnReviewQueueDto } from '@jost/models';
import { ACCOUNT_EVENTS, API_BASE_URL } from '@jost/shared';
import { apiErrorMessage } from './api-error';
import { accountStreamEvents, learnApiEvents, reviewPageEvents, reviewStoreEvents } from './learn-events';
import { withLabelFilter } from './label-filter';
import { forChosenLanguage, LanguageStore } from './language.store';
import { type LearnQueueCard, toQueueCard } from './learn-models';
import { playClip } from './play-clip';

/**
 * A card due again within this time after its review (a learning step after
 * "Again", or a new card) comes back at the end of the session instead of
 * waiting for the next one.
 */
export const SESSION_REPEAT_WITHIN = 20 * 60 * 1000;

export type ReviewStatus = 'idle' | 'loading' | 'ready' | 'failed';

/** review: the due and new cards, rated into the schedule; practice: a round that leaves the schedule alone (ADR 0009). */
export type ReviewMode = 'review' | 'practice';

type RatingCounts = Record<LearnRating, number>;

interface ReviewState {
  status: ReviewStatus;
  mode: ReviewMode;
  /** The session's cards; the first one is shown. */
  queue: LearnQueueCard[];
  /** The cards the current round was loaded with: a rating answered after another filter or round does not belong to it. */
  round: string[];
  /** Whether the answer of the first card is shown. */
  revealed: boolean;
  /** Cards whose rating is on its way to the API. */
  saving: string[];
  /** Ratings saved in this session, for the summary at the end. */
  ratings: RatingCounts;
  error: string | null;
}

const noRatings: RatingCounts = { 1: 0, 2: 0, 3: 0, 4: 0 };

/**
 * A learning session (ADR 0006): the review page dispatches what the user
 * does, the reducers change the session, the handlers talk to the API and
 * dispatch its answer. A rating takes the card off the queue at once; if
 * saving fails it comes back to the front. A practice round is rated in the
 * browser only: "Again" puts the card at the end, nothing is sent.
 */
export const ReviewStore = signalStore(
  { providedIn: 'root' },

  withState<ReviewState>({
    status: 'idle',
    mode: 'review',
    queue: [],
    round: [],
    revealed: false,
    saving: [],
    ratings: noRatings,
    error: null,
  }),

  withLabelFilter({ ...reviewPageEvents, unknownLabelsDropped: reviewStoreEvents.unknownLabelsDropped }),

  withComputed(({ status, queue, saving, ratings }) => ({
    current: computed<LearnQueueCard | undefined>(() => queue()[0]),
    isSaving: computed(() => saving().length > 0),
    /** Nothing left to review, and no rating can still bring a card back. */
    isDone: computed(() => status() === 'ready' && queue().length === 0 && saving().length === 0),
    reviewedCount: computed(() => Object.values(ratings()).reduce((sum, count) => sum + count, 0)),
  })),

  withReducer(
    on(reviewPageEvents.opened, () => ({ status: 'loading' as const, mode: 'review' as const, error: null })),
    on(reviewPageEvents.labelsFiltered, reviewStoreEvents.unknownLabelsDropped, () => ({ status: 'loading' as const, error: null })),
    on(reviewPageEvents.practiceStarted, () => ({ status: 'loading' as const, mode: 'practice' as const, error: null })),
    on(reviewPageEvents.practiceEnded, () => ({ status: 'loading' as const, mode: 'review' as const, error: null })),
    on(reviewPageEvents.retried, () => ({ status: 'loading' as const, error: null })),
    // Another language: the open page shows its cards (ADR 0013); a closed one loads when it opens
    on(learnApiEvents.languageChanged, (_event, state) => (state.status === 'idle' ? {} : { status: 'loading' as const, error: null })),
    on(reviewPageEvents.closed, () => ({ status: 'idle' as const })),
    // A card whose rating is still being saved may come with its old state;
    // its answer decides whether it belongs in the session
    on(learnApiEvents.queueLoaded, learnApiEvents.practiceLoaded, ({ payload }, state) => ({
      status: 'ready' as const,
      queue: payload.cards.filter(card => !state.saving.includes(card.id)),
      round: payload.cards.map(card => card.id),
      revealed: false,
      ratings: noRatings,
    })),
    on(learnApiEvents.queueLoadFailed, ({ payload }) => ({ status: 'failed' as const, error: payload.message })),
    // Refused, perhaps for want of Learn SRS (ADR 0017): granted now, the page tries again by itself
    on(accountStreamEvents.accessChanged, (_event, state) => (state.status === 'failed' ? { status: 'loading' as const, error: null } : {})),

    on(reviewPageEvents.answerShown, () => ({ revealed: true })),
    on(reviewPageEvents.cardRated, ({ payload }, state) => {
      const others = state.queue.filter(card => card.id !== payload.card.id);
      if (state.mode === 'practice') {
        return {
          // A copy, so the clip plays again when the same card comes up next
          queue: payload.rating === 1 ? [...others, { ...payload.card }] : others,
          ratings: { ...state.ratings, [payload.rating]: state.ratings[payload.rating] + 1 },
          revealed: false,
        };
      }
      return { queue: others, saving: [...state.saving, payload.card.id], revealed: false, error: null };
    }),
    on(learnApiEvents.cardRated, ({ payload }, state) => {
      const { card } = payload;
      // Both times come from the server, so the device's clock does not matter
      const comesBackSoon = card.lastReviewAt !== null && card.due.getTime() - card.lastReviewAt.getTime() < SESSION_REPEAT_WITHIN;
      const saving = withoutFirst(state.saving, card.id);
      // Rated before the filter changed: saved, but this round goes on without it
      if (!inRound(state, card.id)) return { saving };
      const others = state.queue.filter(queued => queued.id !== card.id);
      return {
        queue: comesBackSoon ? [...others, card] : others,
        saving,
        ratings: { ...state.ratings, [payload.rating]: state.ratings[payload.rating] + 1 },
      };
    }),
    on(learnApiEvents.ratingFailed, ({ payload }, state) => ({
      queue: inRound(state, payload.card.id) ? [payload.card, ...state.queue.filter(card => card.id !== payload.card.id)] : state.queue,
      saving: withoutFirst(state.saving, payload.card.id),
      revealed: false,
      error: payload.message,
    })),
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
      // Changed access reaches an open page: the route guard runs again, and
      // a queue refused before is asked for again (reducer above)
      stream$: events.on(reviewPageEvents.opened).pipe(
        switchMap(() =>
          accountEvents.pipe(
            filter(event => event === 'access-changed'),
            map(() => accountStreamEvents.accessChanged()),
            takeUntil(events.on(reviewPageEvents.closed)),
          ),
        ),
      ),
      // A newer request (another filter, a practice round) drops the older answer.
      // The reducers and the filter have already set mode and labels
      loadQueue$: merge(
        events.on(
          reviewPageEvents.opened,
          reviewPageEvents.labelsFiltered,
          reviewPageEvents.practiceStarted,
          reviewPageEvents.practiceEnded,
          reviewPageEvents.retried,
          reviewStoreEvents.unknownLabelsDropped,
        ),
        events.on(learnApiEvents.languageChanged, accountStreamEvents.accessChanged).pipe(filter(() => store.status() === 'loading')),
      ).pipe(
        switchMap(() => {
          const params = store.labelIds().length > 0 ? { labels: store.labelIds().join(',') } : undefined;
          const toCards = (dto: LearnReviewQueueDto | LearnPracticeDto) => dto.cards.map(card => toQueueCard(card, apiBaseUrl));
          const error = (error: unknown) => learnApiEvents.queueLoadFailed({ message: apiErrorMessage(error) });
          // Closed, the store is idle again and loads afresh when the page opens
          const untilClosed = takeUntil(events.on(reviewPageEvents.closed));
          const none = () => of({ cards: [] });
          return store.mode() === 'practice'
            ? forChosenLanguage(events, language, set => http.get<LearnPracticeDto>(`${apiBaseUrl}/learn/sets/${set}/practice`, { params }), none).pipe(
                mapResponse({ next: dto => learnApiEvents.practiceLoaded({ cards: toCards(dto) }), error }),
                untilClosed,
              )
            : forChosenLanguage(events, language, set => http.get<LearnReviewQueueDto>(`${apiBaseUrl}/learn/sets/${set}/review-queue`, { params }), none).pipe(
                mapResponse({ next: dto => learnApiEvents.queueLoaded({ cards: toCards(dto) }), error }),
                untilClosed,
              );
        }),
      ),
      // One clip at a time, and only while the page is open: the store lives
      // on, and a rating answered after leaving must not play on another page.
      // A card plays once when it comes up (reducers have run before handlers,
      // so current() is already the new card); the same card staying in front
      // does not play again by itself
      player$: events.on(reviewPageEvents.opened).pipe(
        switchMap(() =>
          merge(
            events.on(reviewPageEvents.clipPlayed).pipe(map(({ payload }) => payload.url)),
            events
              .on(learnApiEvents.queueLoaded, learnApiEvents.practiceLoaded, reviewPageEvents.cardRated, learnApiEvents.cardRated, learnApiEvents.ratingFailed)
              .pipe(
                filter(() => store.status() === 'ready'),
                map(() => store.current()),
                distinctUntilChanged(),
                map(card => card?.clipUrl ?? null),
              ),
          ).pipe(
            switchMap(url => (url ? playClip(url) : EMPTY)),
            takeUntil(events.on(reviewPageEvents.closed)),
          ),
        ),
      ),
      // One after the other, in the order rated: FSRS state depends on the previous review
      rate$: events.on(reviewPageEvents.cardRated).pipe(
        filter(() => store.mode() === 'review'),
        concatMap(({ payload }) =>
          http.post<LearnQueueCardDto>(`${apiBaseUrl}/learn/cards/${encodeURIComponent(payload.card.id)}/review`, { rating: payload.rating }).pipe(
            mapResponse({
              next: dto => learnApiEvents.cardRated({ card: toQueueCard(dto, apiBaseUrl), rating: payload.rating }),
              error: error => learnApiEvents.ratingFailed({ card: payload.card, rating: payload.rating, message: apiErrorMessage(error) }),
            }),
          ),
        ),
      ),
    }),
  ),
);

function inRound(state: ReviewState, id: string): boolean {
  return state.mode === 'review' && state.round.includes(id);
}

/** The list without the first occurrence of id: a card can be rated twice in a session. */
function withoutFirst(ids: string[], id: string): string[] {
  const index = ids.indexOf(id);
  return index === -1 ? ids : [...ids.slice(0, index), ...ids.slice(index + 1)];
}
