import { computed, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { concatMap, distinctUntilChanged, EMPTY, filter, from, ignoreElements, map, merge, of, switchMap, take, takeUntil } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnPracticeDto, LearnQueueCardDto, LearnRating, LearnReviewQueueDto } from '@jost/models';
import { API_BASE_URL } from '@jost/shared';
import { apiErrorMessage } from './api-error';
import { learnApiEvents, reviewPageEvents, reviewStoreEvents } from './learn-events';
import { LabelStore } from './label.store';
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
  /** Only cards of recordings with any of these labels; empty for all. */
  labelIds: number[];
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
    labelIds: [],
    queue: [],
    round: [],
    revealed: false,
    saving: [],
    ratings: noRatings,
    error: null,
  }),

  withComputed(({ status, queue, saving, ratings }) => ({
    current: computed<LearnQueueCard | undefined>(() => queue()[0]),
    isSaving: computed(() => saving().length > 0),
    /** Nothing left to review, and no rating can still bring a card back. */
    isDone: computed(() => status() === 'ready' && queue().length === 0 && saving().length === 0),
    reviewedCount: computed(() => Object.values(ratings()).reduce((sum, count) => sum + count, 0)),
  })),

  withReducer(
    on(reviewPageEvents.opened, ({ payload }) => ({ status: 'loading' as const, mode: 'review' as const, labelIds: payload.labelIds, error: null })),
    on(reviewPageEvents.labelsFiltered, reviewStoreEvents.unknownLabelsDropped, ({ payload }) => ({
      status: 'loading' as const,
      labelIds: payload.labelIds,
      error: null,
    })),
    on(reviewPageEvents.practiceStarted, () => ({ status: 'loading' as const, mode: 'practice' as const, error: null })),
    on(reviewPageEvents.practiceEnded, () => ({ status: 'loading' as const, mode: 'review' as const, error: null })),
    on(reviewPageEvents.retried, () => ({ status: 'loading' as const, error: null })),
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
    (store, events = inject(Events), http = inject(HttpClient), apiBaseUrl = inject(API_BASE_URL), router = inject(Router), labels = inject(LabelStore)) => ({
      // A newer request (another filter, a practice round) drops the older answer.
      // The reducers have already set mode and labels
      loadQueue$: events
        .on(
          reviewPageEvents.opened,
          reviewPageEvents.labelsFiltered,
          reviewPageEvents.practiceStarted,
          reviewPageEvents.practiceEnded,
          reviewPageEvents.retried,
          reviewStoreEvents.unknownLabelsDropped,
        )
        .pipe(
          switchMap(() => {
            const params = store.labelIds().length > 0 ? { labels: store.labelIds().join(',') } : undefined;
            const toCards = (dto: LearnReviewQueueDto | LearnPracticeDto) => dto.cards.map(card => toQueueCard(card, apiBaseUrl));
            const error = (error: unknown) => learnApiEvents.queueLoadFailed({ message: apiErrorMessage(error) });
            return store.mode() === 'practice'
              ? http
                  .get<LearnPracticeDto>(`${apiBaseUrl}/learn/practice`, { params })
                  .pipe(mapResponse({ next: dto => learnApiEvents.practiceLoaded({ cards: toCards(dto) }), error }))
              : http
                  .get<LearnReviewQueueDto>(`${apiBaseUrl}/learn/review-queue`, { params })
                  .pipe(mapResponse({ next: dto => learnApiEvents.queueLoaded({ cards: toCards(dto) }), error }));
          }),
        ),
      // The filter lives in the address, so a reload or a bookmark keeps it
      labelsInUrl$: events.on(reviewPageEvents.labelsFiltered, reviewStoreEvents.unknownLabelsDropped).pipe(
        switchMap(({ payload }) =>
          from(router.navigate([], { queryParams: { labels: payload.labelIds.join(',') || null }, queryParamsHandling: 'merge', replaceUrl: true })),
        ),
        ignoreElements(),
      ),
      // An old bookmark or a label deleted since: its id goes from the filter
      // once the labels are known, so the filter shows what is filtered
      unknownLabels$: events.on(reviewPageEvents.opened).pipe(
        switchMap(() =>
          merge(of(null), events.on(learnApiEvents.labelsLoaded)).pipe(
            filter(() => labels.status() === 'ready'),
            take(1),
            map(() => store.labelIds().filter(id => labels.labels().some(label => label.id === id))),
            filter(known => known.length < store.labelIds().length),
            map(labelIds => reviewStoreEvents.unknownLabelsDropped({ labelIds })),
            takeUntil(events.on(reviewPageEvents.closed)),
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
