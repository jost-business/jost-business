/** Languages cards can be in. Darija is written in Arabizi (ADR 0005). */
export type LearnLanguage = 'darija';

/**
 * How long a card's clip may be. The API checks the same limits
 * (apps/api/src/app/learn/audio.ts), which it cannot import: it is not bundled.
 */
export const LEARN_CLIP_MIN_MS = 200;
export const LEARN_CLIP_MAX_MS = 15_000;

/** How well the user knew a card: 1 Again, 2 Hard, 3 Good, 4 Easy. */
export type LearnRating = 1 | 2 | 3 | 4;

/** Where a card is in FSRS scheduling. */
export type LearnCardStatus = 'new' | 'learning' | 'review' | 'relearning';

/** A recording of one reel. Its audio is at /learn/sources/<id>/audio. */
export interface LearnSourceDto {
  id: string;
  title: string;
  reelUrl: string | null;
  creator: string | null;
  durationMs: number;
  createdAt: string;
  /** When it was marked done and its sound deleted (ADR 0008); null while words can be marked. */
  doneAt: string | null;
  /** Cards cut from this source. */
  cardCount: number;
}

/** PATCH /learn/sources/:id. Also the text fields sent along with an upload. */
export interface LearnSourceInput {
  title?: string;
  reelUrl?: string | null;
  creator?: string | null;
}

/** A card. Its clip is at /learn/clips/<clip>; the name changes with every re-cut. */
export interface LearnCardDto {
  id: string;
  language: LearnLanguage;
  /** Darija in Arabizi. */
  front: string;
  /** English meaning. */
  back: string;
  usage: string | null;
  example: string | null;
  /** Null once the source is deleted; the clip stays. */
  sourceId: string | null;
  startMs: number;
  endMs: number;
  clip: string;
  due: string;
  status: LearnCardStatus;
  reps: number;
  lapses: number;
  lastReviewAt: string | null;
  createdAt: string;
}

/** POST /learn/cards: a range of a source and what the card says. */
export interface NewLearnCard {
  sourceId: string;
  startMs: number;
  endMs: number;
  front: string;
  back: string;
  usage?: string | null;
  example?: string | null;
}

/** PATCH /learn/cards/:id. A new range (both ends) cuts the clip again. */
export interface LearnCardPatch {
  front?: string;
  back?: string;
  usage?: string | null;
  example?: string | null;
  startMs?: number;
  endMs?: number;
}

/** When a card would be due next for each rating, as ISO dates. */
export interface LearnNextDue {
  again: string;
  hard: string;
  good: string;
  easy: string;
}

/** A card to review now, with what each rating would do. */
export interface LearnQueueCardDto extends LearnCardDto {
  nextDue: LearnNextDue;
}

/** GET /learn/review-queue: due cards first, then today's new ones. */
export interface LearnReviewQueueDto {
  cards: LearnQueueCardDto[];
  /** New cards still allowed today after the ones in this queue. */
  newLeftToday: number;
}

/** POST /learn/cards/:id/review. */
export interface LearnReviewRequest {
  rating: LearnRating;
}
