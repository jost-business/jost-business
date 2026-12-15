import { computed, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { concatMap, distinctUntilChanged, EMPTY, filter, map, merge, switchMap, takeUntil } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnQueueCardDto, LearnRating, LearnReviewQueueDto } from '@jost/models';
import { API_BASE_URL } from '@jost/shared';
import { apiErrorMessage } from './api-error';
import { learnApiEvents, reviewPageEvents } from './learn-events';
import { type LearnQueueCard, toQueueCard } from './learn-models';
import { playClip } from './play-clip';

/**
 * A card due again within this time after its review (a learning step after
 * "Again", or a new card) comes back at the end of the session instead of
 * waiting for the next one.
 */
export const SESSION_REPEAT_WITHIN = 20 * 60 * 1000;

export type ReviewStatus = 'idle' | 'loading' | 'ready' | 'failed';

type RatingCounts = Record<LearnRating, number>;

interface ReviewState {
  status: ReviewStatus;
  /** The session's cards; the first one is shown. */
  queue: LearnQueueCard[];
  /** Whether the answer of the first card is shown. */
  revealed: boolean;
  newLeftToday: number;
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
 * saving fails it comes back to the front.
 */
export const ReviewStore = signalStore(
  { providedIn: 'root' },

  withState<ReviewState>({ status: 'idle', queue: [], revealed: false, newLeftToday: 0, saving: [], ratings: noRatings, error: null }),

  withComputed(({ status, queue, saving, ratings }) => ({
    current: computed<LearnQueueCard | undefined>(() => queue()[0]),
    isSaving: computed(() => saving().length > 0),
    /** Nothing left to review, and no rating can still bring a card back. */
    isDone: computed(() => status() === 'ready' && queue().length === 0 && saving().length === 0),
    reviewedCount: computed(() => Object.values(ratings()).reduce((sum, count) => sum + count, 0)),
  })),

  withReducer(
    on(reviewPageEvents.opened, reviewPageEvents.retried, () => ({ status: 'loading' as const, error: null })),
    // A card whose rating is still being saved may come with its old state;
    // its answer decides whether it belongs in the session
    on(learnApiEvents.queueLoaded, ({ payload }, state) => ({
      status: 'ready' as const,
      queue: payload.cards.filter(card => !state.saving.includes(card.id)),
      newLeftToday: payload.newLeftToday,
      revealed: false,
      ratings: noRatings,
    })),
    on(learnApiEvents.queueLoadFailed, ({ payload }) => ({ status: 'failed' as const, error: payload.message })),

    on(reviewPageEvents.answerShown, () => ({ revealed: true })),
    on(reviewPageEvents.cardRated, ({ payload }, state) => ({
      queue: state.queue.filter(card => card.id !== payload.card.id),
      saving: [...state.saving, payload.card.id],
      revealed: false,
      error: null,
    })),
    on(learnApiEvents.cardRated, ({ payload }, state) => {
      const { card } = payload;
      // Both times come from the server, so the device's clock does not matter
      const comesBackSoon = card.lastReviewAt !== null && card.due.getTime() - card.lastReviewAt.getTime() < SESSION_REPEAT_WITHIN;
      const others = state.queue.filter(queued => queued.id !== card.id);
      return {
        queue: comesBackSoon ? [...others, card] : others,
        saving: withoutFirst(state.saving, card.id),
        ratings: { ...state.ratings, [payload.rating]: state.ratings[payload.rating] + 1 },
      };
    }),
    on(learnApiEvents.ratingFailed, ({ payload }, state) => ({
      queue: [payload.card, ...state.queue.filter(card => card.id !== payload.card.id)],
      saving: withoutFirst(state.saving, payload.card.id),
      revealed: false,
      error: payload.message,
    })),
  ),

  withEventHandlers((store, events = inject(Events), http = inject(HttpClient), apiBaseUrl = inject(API_BASE_URL)) => ({
    // Opening the page again while loading drops the older answer
    loadQueue$: events.on(reviewPageEvents.opened, reviewPageEvents.retried).pipe(
      switchMap(() =>
        http.get<LearnReviewQueueDto>(`${apiBaseUrl}/learn/review-queue`).pipe(
          mapResponse({
            next: dto => learnApiEvents.queueLoaded({ cards: dto.cards.map(card => toQueueCard(card, apiBaseUrl)), newLeftToday: dto.newLeftToday }),
            error: error => learnApiEvents.queueLoadFailed({ message: apiErrorMessage(error) }),
          }),
        ),
      ),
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
          events.on(learnApiEvents.queueLoaded, reviewPageEvents.cardRated, learnApiEvents.cardRated, learnApiEvents.ratingFailed).pipe(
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
      concatMap(({ payload }) =>
        http.post<LearnQueueCardDto>(`${apiBaseUrl}/learn/cards/${encodeURIComponent(payload.card.id)}/review`, { rating: payload.rating }).pipe(
          mapResponse({
            next: dto => learnApiEvents.cardRated({ card: toQueueCard(dto, apiBaseUrl), rating: payload.rating }),
            error: error => learnApiEvents.ratingFailed({ card: payload.card, rating: payload.rating, message: apiErrorMessage(error) }),
          }),
        ),
      ),
    ),
  })),
);

/** The list without the first occurrence of id: a card can be rated twice in a session. */
function withoutFirst(ids: string[], id: string): string[] {
  const index = ids.indexOf(id);
  return index === -1 ? ids : [...ids.slice(0, index), ...ids.slice(index + 1)];
}
