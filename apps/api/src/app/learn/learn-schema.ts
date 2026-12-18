import { AUDIO_NAME_PATTERN, MAX_SOURCE_MS } from './audio';

// Response schemas let Fastify serialize faster and guarantee that only these
// fields leave the API, whatever the query selects.

export const uuidSchema = { type: 'string', format: 'uuid' } as const;
export const audioNameSchema = { type: 'string', pattern: AUDIO_NAME_PATTERN } as const;

// Printable text without line breaks; trimmed before it is saved
const line = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength, pattern: '^[^\\p{Cc}]*\\S[^\\p{Cc}]*$' }) as const;
// Free text that may span lines (usage notes, an example sentence)
const text = (maxLength: number) => ({ type: ['string', 'null'], maxLength, pattern: '^[^\\x00-\\x09\\x0b-\\x1f\\x7f]*$' }) as const;

export const sourceTitleSchema = line(120);
export const reelUrlSchema = { type: ['string', 'null'], maxLength: 500, pattern: '^https://[^\\s]+$' } as const;
export const creatorSchema = { type: ['string', 'null'], maxLength: 80, pattern: '^[^\\p{Cc}]*$' } as const;

export const frontSchema = line(200);
export const backSchema = line(200);
export const usageSchema = text(1000);
export const exampleSchema = text(1000);
export const msSchema = { type: 'integer', minimum: 0, maximum: MAX_SOURCE_MS } as const;

export const sourceSchema = {
  type: 'object',
  required: ['id', 'language', 'title', 'reelUrl', 'creator', 'durationMs', 'createdAt', 'doneAt', 'cardCount', 'labelIds'],
  properties: {
    id: { type: 'string' },
    language: { type: 'string' },
    title: { type: 'string' },
    reelUrl: { type: ['string', 'null'] },
    creator: { type: ['string', 'null'] },
    durationMs: { type: 'integer' },
    createdAt: { type: 'string', format: 'date-time' },
    doneAt: { type: ['string', 'null'], format: 'date-time' },
    cardCount: { type: 'integer' },
    labelIds: { type: 'array', items: { type: 'integer' } },
  },
} as const;

const cardProperties = {
  id: { type: 'string' },
  language: { type: 'string' },
  front: { type: 'string' },
  back: { type: 'string' },
  usage: { type: ['string', 'null'] },
  example: { type: ['string', 'null'] },
  sourceId: { type: ['string', 'null'] },
  startMs: { type: 'integer' },
  endMs: { type: 'integer' },
  clip: { type: 'string' },
  due: { type: 'string', format: 'date-time' },
  status: { type: 'string' },
  reps: { type: 'integer' },
  lapses: { type: 'integer' },
  lastReviewAt: { type: ['string', 'null'], format: 'date-time' },
  createdAt: { type: 'string', format: 'date-time' },
  labelIds: { type: 'array', items: { type: 'integer' } },
} as const;

export const cardSchema = {
  type: 'object',
  required: Object.keys(cardProperties),
  properties: cardProperties,
} as const;

const nextDueSchema = {
  type: 'object',
  required: ['again', 'hard', 'good', 'easy'],
  properties: {
    again: { type: 'string' },
    hard: { type: 'string' },
    good: { type: 'string' },
    easy: { type: 'string' },
  },
} as const;

export const queueCardSchema = {
  type: 'object',
  required: [...Object.keys(cardProperties), 'nextDue'],
  properties: { ...cardProperties, nextDue: nextDueSchema },
} as const;

/** GET /learn/review-queue and GET /learn/practice: cards to go through. */
export const cardRoundSchema = {
  type: 'object',
  required: ['cards'],
  properties: {
    cards: { type: 'array', items: queueCardSchema },
  },
} as const;

/** GET /learn/browse: cards to look at, no schedule needed. */
// Without the schedule: browsing needs none, and the serializer sends only
// what is listed here
const { id, language, front, back, usage, example, clip, labelIds } = cardProperties;
const browseCardProperties = { id, language, front, back, usage, example, clip, labelIds };

export const browseSchema = {
  type: 'object',
  required: ['cards'],
  properties: {
    cards: {
      type: 'array',
      items: { type: 'object', required: Object.keys(browseCardProperties), properties: browseCardProperties, additionalProperties: false },
    },
  },
} as const;

/** GET /learn/words: every card with where it comes from, to look through. */
export const wordsSchema = {
  type: 'object',
  required: ['words'],
  properties: {
    words: {
      type: 'array',
      items: {
        type: 'object',
        required: [...Object.keys(cardProperties), 'sourceTitle'],
        properties: {
          ...cardProperties,
          sourceTitle: { type: ['string', 'null'] },
        },
      },
    },
  },
} as const;

/**
 * The label colours, as libs/models has them (LEARN_LABEL_COLORS) and the
 * database checks them (010_learn_labels.sql). A copy: the API is not bundled
 * and cannot import values from the app's libraries.
 */
export const LABEL_COLORS = ['mint', 'coral', 'sand', 'sky', 'petrol', 'olive', 'rose', 'plum', 'slate', 'amber'] as const;

export const labelIdSchema = { type: 'integer', minimum: 1, maximum: 2_147_483_647 } as const;
/** A set of labels, each once. */
export const labelIdsSchema = { type: 'array', maxItems: 50, uniqueItems: true, items: labelIdSchema } as const;
export const labelNameSchema = line(40);
export const labelColorSchema = { type: 'string', enum: LABEL_COLORS } as const;

export const labelSchema = {
  type: 'object',
  required: ['id', 'name', 'color'],
  properties: {
    id: { type: 'integer' },
    name: { type: 'string' },
    color: { type: 'string' },
  },
} as const;

/** ?labels=1,2: cards with any of these labels. */
export const labelFilterQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: { labels: { type: 'string', maxLength: 200, pattern: '^[1-9][0-9]{0,9}(,[1-9][0-9]{0,9})*$' } },
} as const;

/** The label ids in ?labels=1,2, or null without the parameter. */
export function labelFilter(labels: string | undefined): number[] | null {
  return labels ? [...new Set(labels.split(',').map(Number))] : null;
}

export const LABEL_COLUMNS = 'id, name, color';

/** GET /learn/languages, PUT /learn/language/:language. */
export const languagesSchema = {
  type: 'object',
  required: ['chosen', 'languages', 'labelIds'],
  properties: {
    chosen: { type: ['string', 'null'] },
    languages: { type: 'array', items: { type: 'string' } },
    labelIds: { type: 'array', items: { type: 'integer' } },
  },
} as const;

/**
 * The columns of a LearnSourceDto, for SELECT and RETURNING on learn_sources (through sql.unsafe).
 * Its labels are those of its cards (ADR 0010): what the recording is about, to show and filter by.
 */
export const SOURCE_COLUMNS = `id, language, title, reel_url AS "reelUrl", creator, duration_ms AS "durationMs", created_at AS "createdAt", done_at AS "doneAt",
  (SELECT count(*)::int FROM learn_cards c WHERE c.source_id = learn_sources.id) AS "cardCount",
  ARRAY(SELECT DISTINCT cl.label_id FROM learn_card_labels cl JOIN learn_cards c ON c.id = cl.card_id
    WHERE c.source_id = learn_sources.id ORDER BY cl.label_id) AS "labelIds"`;

/**
 * The columns of a LearnCardDto, through sql.unsafe: the card as `c` and the
 * caller's progress on it as `p` (cardsWithProgress in the learn routes). A
 * card without progress is new to the caller and due since it was made.
 */
export const CARD_COLUMNS = `c.id, c.language, c.front, c.back, c.usage, c.example, c.source_id AS "sourceId", c.start_ms AS "startMs", c.end_ms AS "endMs",
  c.clip_file AS clip, coalesce(p.due, c.created_at) AS due, p.last_review_at AS "lastReviewAt", coalesce(p.reps, 0) AS reps,
  coalesce(p.lapses, 0) AS lapses, c.created_at AS "createdAt",
  (CASE coalesce(p.fsrs_state, 0) WHEN 0 THEN 'new' WHEN 1 THEN 'learning' WHEN 2 THEN 'review' ELSE 'relearning' END) AS status,
  ARRAY(SELECT cl.label_id FROM learn_card_labels cl WHERE cl.card_id = c.id ORDER BY cl.label_id) AS "labelIds"`;

/**
 * The rest of the caller's FSRS state next to CARD_COLUMNS (due, reps,
 * lapses and lastReviewAt are there already); all null for a new card.
 */
export const PROGRESS_COLUMNS = `p.stability, p.stability_fast AS "stabilityFast", p.difficulty, p.fsrs_state AS "fsrsState",
  p.schedule_status AS "scheduleStatus", p.scheduled_days AS "scheduledDays", p.learning_step AS "learningStep"`;

/** A word wish (ADR 0014): the English meaning, like a card's back. */
export const meaningSchema = backSchema;

export const wishSchema = {
  type: 'object',
  required: ['id', 'language', 'meaning', 'front', 'usage', 'example', 'labelIds', 'wishedBy', 'createdAt', 'canWithdraw'],
  properties: {
    id: { type: 'string' },
    language: { type: 'string' },
    meaning: { type: 'string' },
    front: { type: ['string', 'null'] },
    usage: { type: ['string', 'null'] },
    example: { type: ['string', 'null'] },
    labelIds: { type: 'array', items: { type: 'integer' } },
    wishedBy: { type: 'string' },
    createdAt: { type: 'string', format: 'date-time' },
    canWithdraw: { type: 'boolean' },
  },
} as const;

export const wishRecordedSchema = {
  type: 'object',
  required: ['cardId', 'front', 'back', 'durationMs'],
  properties: { cardId: { type: 'string' }, front: { type: 'string' }, back: { type: 'string' }, durationMs: { type: 'integer' } },
} as const;
