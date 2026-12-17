import { DefaultScheduler, type DefaultSchedulerCard, type Grade } from 'ts-fsrs';
import type { LearnNextDue, LearnRating } from '@jost/models';

/**
 * Review scheduling with FSRS (ADR 0003), through ts-fsrs 6 and its default
 * model FSRS-7. The scheduler is pure computation; the routes load and save
 * the state below. Fuzz spreads cards learned together over neighbouring
 * days, so they do not all come back on the same day.
 */
const scheduler = DefaultScheduler({ enableFuzz: true });

/** The FSRS columns of learn_progress, as postgres.js reads them. */
export interface FsrsState {
  due: Date;
  stability: number;
  stabilityFast: number;
  difficulty: number;
  /** 0 New, 1 Learning, 2 Review, 3 Relearning. */
  fsrsState: DefaultSchedulerCard['state'];
  scheduleStatus: DefaultSchedulerCard['scheduleStatus'];
  scheduledDays: number;
  learningStep: number;
  reps: number;
  lapses: number;
  lastReviewAt: Date | null;
}

/** SQL for the FSRS columns of learn_progress, named like FsrsState (through sql.unsafe). */
export const FSRS_COLUMNS = `due, stability, stability_fast AS "stabilityFast", difficulty, fsrs_state AS "fsrsState",
  schedule_status AS "scheduleStatus", scheduled_days AS "scheduledDays", learning_step AS "learningStep",
  reps, lapses, last_review_at AS "lastReviewAt"`;

/** A card never reviewed, due now. */
export async function newCardState(cardId: string, now: Date): Promise<FsrsState> {
  const s = await scheduler;
  return fromCard(s.newCard({ now, cardId }));
}

/** The state after a rating. */
export async function review(cardId: string, state: FsrsState, rating: LearnRating, now: Date): Promise<FsrsState> {
  const s = await scheduler;
  const { card } = s.review({ card: toCard(cardId, state), now: notBeforeLastReview(state, now), grade: rating as Grade });
  return fromCard(card);
}

/** When the card would be due for each rating, for the labels of the rating buttons. */
export async function nextDue(cardId: string, state: FsrsState, now: Date): Promise<LearnNextDue> {
  const s = await scheduler;
  const due = new Map<number, string>();
  for (const item of s.preview({ card: toCard(cardId, state), now: notBeforeLastReview(state, now) })) {
    due.set(item.grade, item.card.dueAt.toISOString());
  }
  return { again: due.get(1) ?? '', hard: due.get(2) ?? '', good: due.get(3) ?? '', easy: due.get(4) ?? '' };
}

// ts-fsrs refuses a review before the last one (negative elapsed days); a
// clock that went back a little must not make a card impossible to rate
function notBeforeLastReview(state: FsrsState, now: Date): Date {
  return state.lastReviewAt && state.lastReviewAt > now ? state.lastReviewAt : now;
}

function toCard(cardId: string, state: FsrsState): DefaultSchedulerCard {
  return {
    cardId,
    dueAt: state.due,
    stability: state.stability,
    stabilityFast: state.stabilityFast,
    difficulty: state.difficulty,
    state: state.fsrsState,
    scheduleStatus: state.scheduleStatus,
    scheduledDays: state.scheduledDays,
    learningStep: state.learningStep,
    reps: state.reps,
    lapses: state.lapses,
    lastReviewAt: state.lastReviewAt,
  };
}

function fromCard(card: DefaultSchedulerCard): FsrsState {
  return {
    due: card.dueAt,
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    fsrsState: card.state,
    scheduleStatus: card.scheduleStatus,
    scheduledDays: card.scheduledDays,
    learningStep: card.learningStep,
    reps: card.reps,
    lapses: card.lapses,
    lastReviewAt: card.lastReviewAt ?? null,
  };
}
