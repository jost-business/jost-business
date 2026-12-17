/**
 * The languages with a card set (ADR 0013). A set is a language: adding one
 * is a code change here plus a migration widening the CHECKs on
 * learn_cards, learn_sources and learn_set_members.
 * Darija is written in Arabizi (ADR 0005).
 */
export const LEARN_LANGUAGES = {
  darija: { name: 'Darija' },
} as const satisfies Record<string, { name: string }>;

export type LearnLanguage = keyof typeof LEARN_LANGUAGES;

export const LEARN_LANGUAGE_CODES = Object.keys(LEARN_LANGUAGES) as LearnLanguage[];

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
  /** The labels its cards have, each once (ADR 0010); set on the cards, not here. */
  labelIds: number[];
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
  /** Its labels' ids, ascending (ADR 0010). */
  labelIds: number[];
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
  /** Its labels; none without. */
  labelIds?: number[];
}

/** PATCH /learn/cards/:id. A new range (both ends) cuts the clip again. */
export interface LearnCardPatch {
  front?: string;
  back?: string;
  usage?: string | null;
  example?: string | null;
  startMs?: number;
  endMs?: number;
  /** All the labels it has from now on. */
  labelIds?: number[];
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

/**
 * GET /learn/review-queue?labels=1,2: the due cards first, then all new
 * ones, with any of the labels (all cards without the filter).
 */
export interface LearnReviewQueueDto {
  cards: LearnQueueCardDto[];
}

/** GET /learn/browse: every card of the chosen labels, shuffled, to go through without rating. */
/**
 * A card to go through without rating: what it says and its clip, without
 * its schedule, which browsing does not need.
 */
export type LearnBrowseCardDto = Pick<LearnCardDto, 'id' | 'language' | 'front' | 'back' | 'usage' | 'example' | 'clip' | 'labelIds'>;

export interface LearnBrowseDto {
  cards: LearnBrowseCardDto[];
}

/** A card with the title of the recording it comes from. */
export interface LearnWordDto extends LearnCardDto {
  /** Null once the recording is deleted. */
  sourceTitle: string | null;
}

/** GET /learn/words: every card, in the order of its word. */
export interface LearnWordsDto {
  words: LearnWordDto[];
}

/**
 * GET /learn/practice?labels=1,2: a round of cards to practise whether due or
 * not, picked at random. Rating them changes nothing on the server (ADR 0009).
 */
export interface LearnPracticeDto {
  cards: LearnQueueCardDto[];
}

/** POST /learn/cards/:id/review. */
export interface LearnReviewRequest {
  rating: LearnRating;
}

/** The colours a label can have, by name; the app decides how each looks. */
export const LEARN_LABEL_COLORS = ['mint', 'coral', 'sand', 'sky', 'petrol', 'olive', 'rose', 'plum', 'slate', 'amber'] as const;
export type LearnLabelColor = (typeof LEARN_LABEL_COLORS)[number];

/** A topic recordings are grouped by, like a label in Gmail (ADR 0009). */
export interface LearnLabelDto {
  id: number;
  name: string;
  color: LearnLabelColor;
}

/** POST /learn/labels, and PATCH with any of the fields. */
export interface LearnLabelInput {
  name: string;
  color: LearnLabelColor;
}

/**
 * PATCH /learn/sources/:id/card-labels: labels to give to every card of the
 * recording and labels to take from each; other labels stay as they are.
 */
export interface LearnSourceCardLabelsRequest {
  add: number[];
  remove: number[];
}
