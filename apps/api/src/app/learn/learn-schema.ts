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
  required: ['id', 'title', 'reelUrl', 'creator', 'durationMs', 'createdAt', 'doneAt', 'cardCount'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    reelUrl: { type: ['string', 'null'] },
    creator: { type: ['string', 'null'] },
    durationMs: { type: 'integer' },
    createdAt: { type: 'string', format: 'date-time' },
    doneAt: { type: ['string', 'null'], format: 'date-time' },
    cardCount: { type: 'integer' },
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

export const reviewQueueSchema = {
  type: 'object',
  required: ['cards', 'newLeftToday'],
  properties: {
    cards: { type: 'array', items: queueCardSchema },
    newLeftToday: { type: 'integer' },
  },
} as const;

/** The columns of a LearnSourceDto, for SELECT and RETURNING on learn_sources (through sql.unsafe). */
export const SOURCE_COLUMNS = `id, title, reel_url AS "reelUrl", creator, duration_ms AS "durationMs", created_at AS "createdAt", done_at AS "doneAt",
  (SELECT count(*)::int FROM learn_cards c WHERE c.source_id = learn_sources.id) AS "cardCount"`;

/** The columns of a LearnCardDto, for SELECT and RETURNING on learn_cards (through sql.unsafe). */
export const CARD_COLUMNS = `id, language, front, back, usage, example, source_id AS "sourceId", start_ms AS "startMs", end_ms AS "endMs",
  clip_file AS clip, due, last_review_at AS "lastReviewAt", reps, lapses, created_at AS "createdAt",
  (CASE fsrs_state WHEN 0 THEN 'new' WHEN 1 THEN 'learning' WHEN 2 THEN 'review' ELSE 'relearning' END) AS status`;
