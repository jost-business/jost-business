import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { MultipartFile } from '@fastify/multipart';
import type { TransactionSql } from 'postgres';
import type {
  LearnCardDto,
  LearnCardPatch,
  LearnLabelDto,
  LearnLanguage,
  LearnLanguagesDto,
  LearnLabelInput,
  LearnQueueCardDto,
  LearnReviewRequest,
  LearnSourceDto,
  LearnSourceCardLabelsRequest,
  LearnCardCreate,
} from '@jost/models';
import { LEARN_LANGUAGE_CODES } from '@jost/models';
import { AudioError, CLIPS_DIR, cutClip, deleteClipFile, deleteSourceFile, MAX_CLIP_MS, MIN_CLIP_MS, SOURCES_DIR, toSourceAudio } from '../learn/audio';
import { FSRS_COLUMNS, type FsrsState, newCardState, nextDue, review } from '../learn/fsrs';
import {
  audioNameSchema,
  backSchema,
  browseSchema,
  wordsSchema,
  CARD_COLUMNS,
  cardRoundSchema,
  cardSchema,
  exampleSchema,
  frontSchema,
  msSchema,
  LABEL_COLUMNS,
  PROGRESS_COLUMNS,
  labelColorSchema,
  labelFilter,
  labelFilterQuerySchema,
  labelIdSchema,
  labelIdsSchema,
  labelNameSchema,
  labelSchema,
  languagesSchema,
  queueCardSchema,
  SOURCE_COLUMNS,
  sourceSchema,
  usageSchema,
  uuidSchema,
} from '../learn/learn-schema';
import { authorize, authorizeOnSite } from '../plugins/authz';
import { emptyToNull, isUniqueViolation, labelsExist, NO_LABEL_MESSAGE, replaceCardLabels } from '../learn/cards';

/** A reel recording is a few MB; a 10 minute screen recording can be more. */
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
/** Cards in one practice round (ADR 0009); another round picks new ones at random. */
const PRACTICE_ROUND = 20;
/** Clips and sources never change under their name. Only the browser that fetched them may keep them. */
const AUDIO_CACHE = 'private, max-age=31536000, immutable';

/** A recording marked done has no sound left to cut from (ADR 0008). */
const DONE_MESSAGE = 'This recording is done: its sound was deleted, so nothing more can be cut from it';

const RECUT_MESSAGE = "The recording's sound is deleted, so the range of this card cannot change";

const idParams = { type: 'object', required: ['id'], properties: { id: uuidSchema } } as const;
/** A language set (ADR 0013), named in the path so the PEP decides on it. */
const setParams = { type: 'object', required: ['language'], properties: { language: { type: 'string', enum: LEARN_LANGUAGE_CODES } } } as const;
interface SetParams {
  language: LearnLanguage;
}
const labelIdParams = { type: 'object', required: ['id'], properties: { id: labelIdSchema } } as const;

const LABEL_EXISTS_MESSAGE = 'There is a label with this name already';
export const LAST_LANGUAGE_MESSAGE = 'Keep at least one language';

/**
 * The learning app (ADR 0002–0005): sources recorded from reels, cards cut
 * from them, and reviews scheduled with FSRS. Cards belong to a language set;
 * each account learns the sets it is a member of, with its own progress
 * (ADR 0013). Everything needs a login. Learning lists, capture and new
 * recordings name their set in the path (/learn/sets/:language/...), so the
 * PEP decides on that set and every tab gets the set it asks for; the
 * account's stored choice (users.learn_language) is only where the app starts.
 *
 * Each route declares the permission it needs (ADR 0012), checked onRequest,
 * before the body is read and validated: a caller without one gets 401, 403
 * or 404, not a schema error, and an upload is never streamed in for nothing.
 * Lists are authorized per card in SQL (pdp.filter), so a list shows only
 * cards the caller may see or learn, and a card of a set they are not in
 * answers 404, as if it did not exist.
 */
export default async function (fastify: FastifyInstance) {
  const { sql } = fastify;
  const sourceColumns = sql.unsafe(SOURCE_COLUMNS);
  const cardColumns = sql.unsafe(CARD_COLUMNS);
  const fsrsColumns = sql.unsafe(FSRS_COLUMNS);
  const progressColumns = sql.unsafe(PROGRESS_COLUMNS);
  const labelColumns = sql.unsafe(LABEL_COLUMNS);
  const userId = (request: FastifyRequest) => (request.user as NonNullable<FastifyRequest['user']>).id;
  const subject = (request: FastifyRequest) => ({ type: 'user' as const, id: userId(request) });
  /** Cards as `c` with the caller's progress as `p`, for CARD_COLUMNS. */
  const cardsWithProgress = (request: FastifyRequest) => sql`learn_cards c LEFT JOIN learn_progress p ON p.card_id = c.id AND p.user_id = ${userId(request)}`;
  /** The cards (as `c`) the caller may do this with. */
  const cardsAllowed = (request: FastifyRequest, action: 'can_view' | 'can_learn' | 'can_edit') =>
    fastify.pdp.filter(subject(request), action, 'card', sql`c.id`);

  /** The sets the caller may choose, in catalog order, as `l.code`. */
  const choosable = (request: FastifyRequest) => sql`
    unnest(${LEARN_LANGUAGE_CODES}::text[]) WITH ORDINALITY AS l(code, n)
    WHERE ${fastify.pdp.filter(subject(request), 'can_choose', 'set', sql`l.code`)}
  `;

  // The stored choice while the account may still choose it, else the first set it may
  async function startLanguage(request: FastifyRequest): Promise<LearnLanguage | undefined> {
    const [row] = await sql<{ code: LearnLanguage }[]>`
      SELECT l.code FROM ${choosable(request)}
      ORDER BY l.code IS NOT DISTINCT FROM (SELECT learn_language FROM users WHERE id = ${userId(request)}) DESC, l.n
      LIMIT 1
    `;
    return row?.code;
  }

  /** Cards (as `c`) of this set. */
  const inLanguage = (language: LearnLanguage) => sql`c.language = ${language}`;

  /** Where the app starts: the given language, else the stored one; with the labels its cards use. */
  async function languagesOf(request: FastifyRequest, chosen?: LearnLanguage): Promise<LearnLanguagesDto> {
    const language = chosen ?? (await startLanguage(request)) ?? null;
    const languages = await sql<{ code: LearnLanguage }[]>`SELECT l.code FROM ${choosable(request)} ORDER BY l.n`;
    const learns = await sql<{ code: LearnLanguage }[]>`
      SELECT m.language AS code FROM learn_set_members m WHERE m.user_id = ${userId(request)}
      ORDER BY array_position(${LEARN_LANGUAGE_CODES}::text[], m.language)
    `;
    const labels = await sql<{ id: number }[]>`
      SELECT DISTINCT cl.label_id AS id FROM learn_card_labels cl JOIN learn_cards c ON c.id = cl.card_id
      WHERE c.language = ${language} ORDER BY 1
    `;
    return { chosen: language, languages: languages.map(row => row.code), learns: learns.map(row => row.code), labelIds: labels.map(row => row.id) };
  }

  // Any account may ask, and gets only what it may see (pdp.filter)
  const loggedIn = authorizeOnSite('can_view');
  // The set in the path: its learners and editors see its lists (cards still
  // filtered per card), only its editors capture for it
  const viewSet = authorize('set', 'can_view', { param: 'language' });
  // Learn SRS: granted per learner and set (ADR 0017); a learner without it sees the set, so gets 403
  const learnSet = authorize('set', 'can_learn', { param: 'language' });
  const captureOnSet = authorize('set', 'can_capture', { param: 'language' });
  const editSource = authorize('source', 'can_edit', { param: 'id' });
  const editCard = authorize('card', 'can_edit', { param: 'id' });
  // Labels are shared by all sets
  const manageLabels = authorizeOnSite('can_manage_labels');

  /** One card as the caller sees it. */
  async function readCard(db: TransactionSql, request: FastifyRequest, id: string): Promise<LearnCardDto | undefined> {
    const [card] = await db<LearnCardDto[]>`SELECT ${cardColumns} FROM ${cardsWithProgress(request)} WHERE c.id = ${id}`;
    return card;
  }

  /**
   * Cuts a clip, or answers null when the source was marked done meanwhile
   * and its file is gone: the caller then says so instead of failing with 500.
   */
  async function cutWhileOpen(audioFile: string, sourceId: string, cardId: string, startMs: number, endMs: number): Promise<string | null> {
    try {
      return await cutClip(audioFile, cardId, startMs, endMs);
    } catch (error) {
      const [source] = await sql<{ done: boolean }[]>`SELECT done_at IS NOT NULL AS done FROM learn_sources WHERE id = ${sourceId}`;
      if (source?.done) return null;
      throw error;
    }
  }

  // ---- Sources -------------------------------------------------------------

  // multipart/form-data with the file alone: tab audio from the browser
  // (WebM), the microphone (WebM or MP4) or a screen recording (MP4). Text
  // fields an older app still sends along are ignored.
  fastify.post<{ Params: SetParams }>(
    '/learn/sets/:language/sources',
    {
      config: { authorize: captureOnSet },
      schema: { params: setParams, response: { 201: sourceSchema } },
    },
    async (request, reply) => {
      const file = await request.file({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 3, fieldSize: 1000 } });
      if (!file) return reply.badRequest('Send the recording as multipart/form-data');
      const converted = await convertUpload(file);
      if (converted === 'too-large') return reply.payloadTooLarge('Recordings can be at most 100 MB');
      if (converted instanceof AudioError) return reply.unsupportedMediaType(converted.message);

      try {
        const [source] = await sql<LearnSourceDto[]>`
          INSERT INTO learn_sources (id, language, audio_file, duration_ms)
          VALUES (${randomUUID()}, ${request.params.language}, ${converted.file}, ${converted.durationMs})
          RETURNING ${sourceColumns}
        `;
        return reply.code(201).send(source);
      } catch (error) {
        await deleteSourceFile(converted.file);
        throw error;
      }
    },
  );

  fastify.get<{ Params: SetParams }>(
    '/learn/sets/:language/sources',
    { config: { authorize: captureOnSet }, schema: { params: setParams, response: { 200: { type: 'array', items: sourceSchema } } } },
    async request => {
      return sql<LearnSourceDto[]>`
      SELECT ${sourceColumns} FROM learn_sources WHERE language = ${request.params.language} ORDER BY created_at DESC
    `;
    },
  );

  // Cards cut from the source keep their clips; only the source audio goes
  fastify.delete<{ Params: { id: string } }>(
    '/learn/sources/:id',
    { config: { authorize: editSource }, schema: { params: idParams } },
    async (request, reply) => {
      const [source] = await sql<{ audioFile: string | null }[]>`
        DELETE FROM learn_sources WHERE id = ${request.params.id}
        RETURNING audio_file AS "audioFile"
      `;
      if (!source) return reply.notFound('No such source');
      if (source.audioFile) await deleteSourceFile(source.audioFile).catch(error => request.log.warn({ err: error }, 'Source audio not deleted'));
      return reply.code(204).send();
    },
  );

  // Done with a recording (ADR 0008): its sound goes to save space, the rest
  // stays with its cards. Doing it twice changes nothing.
  fastify.post<{ Params: { id: string } }>(
    '/learn/sources/:id/done',
    { config: { authorize: editSource }, schema: { params: idParams, response: { 200: sourceSchema } } },
    async (request, reply) => {
      const [source] = await sql<(LearnSourceDto & { previousFile: string | null })[]>`
        UPDATE learn_sources SET audio_file = NULL, done_at = coalesce(done_at, now())
        FROM (SELECT audio_file AS previous_file FROM learn_sources WHERE id = ${request.params.id} FOR UPDATE) old
        WHERE id = ${request.params.id}
        RETURNING ${sourceColumns}, old.previous_file AS "previousFile"
      `;
      if (!source) return reply.notFound('No such source');
      const { previousFile, ...done } = source;
      // Saved as done first: a file left behind only takes space
      if (previousFile) await deleteSourceFile(previousFile).catch(error => request.log.warn({ err: error }, 'Source audio not deleted'));
      return done;
    },
  );

  fastify.get<{ Params: { id: string } }>(
    '/learn/sources/:id/audio',
    { config: { authorize: editSource }, schema: { params: idParams } },
    async (request, reply) => {
      const [source] = await sql<{ audioFile: string | null }[]>`
      SELECT audio_file AS "audioFile" FROM learn_sources WHERE id = ${request.params.id}
    `;
      if (!source) return reply.notFound('No such source');
      if (!source.audioFile) return reply.gone(DONE_MESSAGE);
      return sendAudio(reply, source.audioFile, SOURCES_DIR);
    },
  );

  // ---- Cards ---------------------------------------------------------------

  fastify.get<{ Params: SetParams }>(
    '/learn/sets/:language/cards',
    { config: { authorize: captureOnSet }, schema: { params: setParams, response: { 200: { type: 'array', items: cardSchema } } } },
    async request => {
      return sql<LearnCardDto[]>`
      SELECT ${cardColumns} FROM ${cardsWithProgress(request)} WHERE ${inLanguage(request.params.language)} ORDER BY c.created_at
    `;
    },
  );

  // Cut from a recording, into the recording's set: its editors may
  fastify.post<{ Params: { id: string }; Body: LearnCardCreate }>(
    '/learn/sources/:id/cards',
    {
      config: { authorize: editSource },
      schema: {
        params: idParams,
        body: {
          type: 'object',
          required: ['startMs', 'endMs', 'front', 'back'],
          additionalProperties: false,
          properties: {
            startMs: msSchema,
            endMs: msSchema,
            front: frontSchema,
            back: backSchema,
            usage: usageSchema,
            example: exampleSchema,
            labelIds: labelIdsSchema,
          },
        },
        response: { 201: cardSchema },
      },
    },
    async (request, reply) => {
      const { id: sourceId } = request.params;
      const { startMs, endMs } = request.body;
      const [source] = await sql<{ audioFile: string | null; durationMs: number; language: LearnLanguage }[]>`
        SELECT audio_file AS "audioFile", duration_ms AS "durationMs", language FROM learn_sources WHERE id = ${sourceId}
      `;
      if (!source) return reply.notFound('No such source');
      if (!source.audioFile) return reply.conflict(DONE_MESSAGE);
      const rangeError = checkRange(startMs, endMs, source.durationMs);
      if (rangeError) return reply.badRequest(rangeError);

      const id = randomUUID();
      const clip = await cutWhileOpen(source.audioFile, sourceId, id, startMs, endMs);
      if (!clip) return reply.conflict(DONE_MESSAGE);
      try {
        const card = await sql.begin(async tx => {
          // Locks the source: marking it done meanwhile waits for this card,
          // and one marked done while the clip was cut gets no new card
          const [open] = await tx<{ done: boolean }[]>`
            SELECT done_at IS NOT NULL AS done FROM learn_sources WHERE id = ${sourceId} FOR SHARE
          `;
          if (!open) return 'gone' as const;
          if (open.done) return 'done' as const;
          const labelIds = request.body.labelIds ?? [];
          if (!(await labelsExist(tx, labelIds))) return 'no-label' as const;
          await tx`
          INSERT INTO learn_cards ${tx({
            id,
            language: source.language,
            front: request.body.front.trim(),
            back: request.body.back.trim(),
            usage: emptyToNull(request.body.usage),
            example: emptyToNull(request.body.example),
            source_id: sourceId,
            start_ms: startMs,
            end_ms: endMs,
            clip_file: clip,
          })}
        `;
          await replaceCardLabels(tx, id, labelIds);
          // Read back with its labels
          return (await readCard(tx, request, id)) as LearnCardDto;
        });
        if (typeof card === 'string') {
          await deleteClipFile(clip);
          if (card === 'no-label') return reply.badRequest(NO_LABEL_MESSAGE);
          return card === 'done' ? reply.conflict(DONE_MESSAGE) : reply.notFound('No such source');
        }
        return reply.code(201).send(card);
      } catch (error) {
        // The source was deleted while the clip was being cut, or similar
        await deleteClipFile(clip);
        throw error;
      }
    },
  );

  // Text changes are saved as they are; a new range cuts a new clip from the
  // source (both ends must be sent) and the old clip is deleted afterwards
  fastify.patch<{ Params: { id: string }; Body: LearnCardPatch }>(
    '/learn/cards/:id',
    {
      config: { authorize: editCard },
      schema: {
        params: idParams,
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          dependencies: { startMs: ['endMs'], endMs: ['startMs'] },
          properties: {
            front: frontSchema,
            back: backSchema,
            usage: usageSchema,
            example: exampleSchema,
            startMs: msSchema,
            endMs: msSchema,
            labelIds: labelIdsSchema,
          },
        },
        response: { 200: cardSchema },
      },
    },
    async (request, reply) => {
      const { front, back, usage, example, startMs, endMs, labelIds } = request.body;
      const changes: Record<string, unknown> = {
        ...(front !== undefined && { front: front.trim() }),
        ...(back !== undefined && { back: back.trim() }),
        ...(usage !== undefined && { usage: emptyToNull(usage) }),
        ...(example !== undefined && { example: emptyToNull(example) }),
        updated_at: new Date(),
      };

      let newClip: string | undefined;
      if (startMs !== undefined && endMs !== undefined) {
        const [current] = await sql<{ audioFile: string | null; durationMs: number | null; sourceId: string | null; startMs: number; endMs: number }[]>`
          SELECT s.audio_file AS "audioFile", s.duration_ms AS "durationMs", c.source_id AS "sourceId", c.start_ms AS "startMs", c.end_ms AS "endMs"
          FROM learn_cards c LEFT JOIN learn_sources s ON s.id = c.source_id
          WHERE c.id = ${request.params.id}
        `;
        if (!current) return reply.notFound('No such card');
        if (current.startMs !== startMs || current.endMs !== endMs) {
          if (!current.audioFile || current.durationMs === null || !current.sourceId) return reply.conflict(RECUT_MESSAGE);
          const rangeError = checkRange(startMs, endMs, current.durationMs);
          if (rangeError) return reply.badRequest(rangeError);
          newClip = await cutWhileOpen(current.audioFile, current.sourceId, request.params.id, startMs, endMs);
          if (!newClip) return reply.conflict(RECUT_MESSAGE);
          Object.assign(changes, { start_ms: startMs, end_ms: endMs, clip_file: newClip });
        }
      }

      const card = await sql.begin(async tx => {
        if (newClip) {
          // A new range only while the source is open: see POST /learn/cards
          const [open] = await tx<{ done: boolean }[]>`
            SELECT s.done_at IS NOT NULL AS done FROM learn_cards c JOIN learn_sources s ON s.id = c.source_id
            WHERE c.id = ${request.params.id} FOR SHARE OF s
          `;
          if (open?.done) return 'done' as const;
        }
        if (labelIds && !(await labelsExist(tx, labelIds))) return 'no-label' as const;
        const [updated] = await tx<{ previousClip: string }[]>`
          UPDATE learn_cards SET ${tx(changes)}
          FROM (SELECT clip_file AS previous_clip FROM learn_cards WHERE id = ${request.params.id} FOR UPDATE) old
          WHERE id = ${request.params.id}
          RETURNING old.previous_clip AS "previousClip"
        `;
        if (!updated) return 'gone' as const;
        // Only once the card is known to be there
        if (labelIds) await replaceCardLabels(tx, request.params.id, labelIds);
        return { ...((await readCard(tx, request, request.params.id)) as LearnCardDto), previousClip: updated.previousClip };
      });
      if (typeof card === 'string') {
        if (newClip) await deleteClipFile(newClip);
        if (card === 'no-label') return reply.badRequest(NO_LABEL_MESSAGE);
        return card === 'done' ? reply.conflict(RECUT_MESSAGE) : reply.notFound('No such card');
      }
      const { previousClip, ...saved } = card;
      // The new state is saved; a file left behind only takes space
      if (newClip && previousClip !== newClip) {
        await deleteClipFile(previousClip).catch(error => request.log.warn({ err: error }, 'Old clip not deleted'));
      }
      return saved;
    },
  );

  fastify.delete<{ Params: { id: string } }>('/learn/cards/:id', { config: { authorize: editCard }, schema: { params: idParams } }, async (request, reply) => {
    const [card] = await sql<{ clip: string }[]>`
      DELETE FROM learn_cards WHERE id = ${request.params.id} RETURNING clip_file AS clip
    `;
    if (!card) return reply.notFound('No such card');
    await deleteClipFile(card.clip).catch(error => request.log.warn({ err: error }, 'Clip not deleted'));
    return reply.code(204).send();
  });

  // By file name rather than card id: the name changes with every re-cut, so
  // the URL does too, and browsers may keep a clip for good. The URL names no
  // card for the PEP to ask about, so the card's can_view is checked here.
  fastify.get<{ Params: { name: string } }>(
    '/learn/clips/:name',
    {
      config: { authorize: loggedIn },
      schema: { params: { type: 'object', required: ['name'], properties: { name: audioNameSchema } } },
    },
    async (request, reply) => {
      const [card] = await sql`SELECT 1 FROM learn_cards c WHERE c.clip_file = ${request.params.name} AND ${cardsAllowed(request, 'can_view')}`;
      if (!card) return reply.notFound('No such clip');
      return sendAudio(reply, request.params.name, CLIPS_DIR);
    },
  );

  // ---- Reviews -------------------------------------------------------------

  /** Cards (as `c`) with any of the labels; every card without a filter. */
  const withLabels = (labels: number[] | null) =>
    labels ? sql`c.id IN (SELECT card_id FROM learn_card_labels WHERE label_id = ANY(${sql.array(labels)}::int[]))` : sql`TRUE`;

  // Due cards first (longest overdue first), then all new cards: no daily
  // limit, the user learns as much as they like (ADR 0009). Only cards of
  // the caller's sets, with the caller's own progress (ADR 0013).
  fastify.get<{ Params: SetParams; Querystring: { labels?: string } }>(
    '/learn/sets/:language/review-queue',
    { config: { authorize: learnSet }, schema: { params: setParams, querystring: labelFilterQuerySchema, response: { 200: cardRoundSchema } } },
    async request => {
      const labels = labelFilter(request.query.labels);
      const learnable = sql`${cardsAllowed(request, 'can_learn')} AND ${inLanguage(request.params.language)} AND ${withLabels(labels)}`;
      const rows = await sql<QueueRow[]>`
        (SELECT ${cardColumns}, ${progressColumns} FROM ${cardsWithProgress(request)}
          WHERE p.fsrs_state <> 0 AND p.due <= now() AND ${learnable} ORDER BY p.due)
        UNION ALL
        (SELECT ${cardColumns}, ${progressColumns} FROM ${cardsWithProgress(request)}
          WHERE coalesce(p.fsrs_state, 0) = 0 AND ${learnable} ORDER BY c.created_at)
      `;
      const now = new Date();
      return { cards: await Promise.all(rows.map(row => toQueueCard(row, now))) };
    },
  );

  // Practice whether due or not; the app does not send these ratings (ADR 0009)
  fastify.get<{ Params: SetParams; Querystring: { labels?: string } }>(
    '/learn/sets/:language/practice',
    { config: { authorize: learnSet }, schema: { params: setParams, querystring: labelFilterQuerySchema, response: { 200: cardRoundSchema } } },
    async request => {
      const labels = labelFilter(request.query.labels);
      const rows = await sql<QueueRow[]>`
        SELECT ${cardColumns}, ${progressColumns} FROM ${cardsWithProgress(request)}
        WHERE ${cardsAllowed(request, 'can_learn')} AND ${inLanguage(request.params.language)} AND ${withLabels(labels)}
        ORDER BY random() LIMIT ${PRACTICE_ROUND}
      `;
      const now = new Date();
      return { cards: await Promise.all(rows.map(row => toQueueCard(row, now))) };
    },
  );

  // Every card of the labels to go through without rating: nothing changes,
  // like a practice round (ADR 0009), and no round limit
  fastify.get<{ Params: SetParams; Querystring: { labels?: string } }>(
    '/learn/sets/:language/browse',
    { config: { authorize: viewSet }, schema: { params: setParams, querystring: labelFilterQuerySchema, response: { 200: browseSchema } } },
    async request => {
      const labels = labelFilter(request.query.labels);
      const cards = await sql<LearnCardDto[]>`
        SELECT ${cardColumns} FROM ${cardsWithProgress(request)}
        WHERE ${cardsAllowed(request, 'can_view')} AND ${inLanguage(request.params.language)} AND ${withLabels(labels)}
        ORDER BY random()
      `;
      return { cards };
    },
  );

  // Every card in the order of its word, to look through what is there already
  fastify.get<{ Params: SetParams }>(
    '/learn/sets/:language/words',
    { config: { authorize: viewSet }, schema: { params: setParams, response: { 200: wordsSchema } } },
    async request => {
      const words = await sql<LearnCardDto[]>`
      SELECT ${cardColumns} FROM ${cardsWithProgress(request)}
      WHERE ${cardsAllowed(request, 'can_view')} AND ${inLanguage(request.params.language)}
      ORDER BY lower(c.front), c.front, c.created_at
    `;
      return { words };
    },
  );

  // The rater's new state and the review log are written together or not at
  // all. Progress is the rater's own: another learner of the card keeps theirs.
  fastify.post<{ Params: { id: string }; Body: LearnReviewRequest }>(
    '/learn/cards/:id/review',
    {
      config: { authorize: authorize('card', 'can_learn', { param: 'id' }) },
      schema: {
        params: idParams,
        body: {
          type: 'object',
          required: ['rating'],
          additionalProperties: false,
          properties: { rating: { type: 'integer', enum: [1, 2, 3, 4] } },
        },
        response: { 200: queueCardSchema },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const { rating } = request.body;
      const user = userId(request);
      const now = new Date();
      const saved = await sql.begin(async tx => {
        // Deleted since the PEP asked: nothing to rate
        const [card] = await tx`SELECT 1 FROM learn_cards WHERE id = ${id} FOR SHARE`;
        if (!card) return undefined;
        // A first rating starts from a new card's state. Inserted before it is
        // locked, so two first ratings at once take turns instead of both
        // starting from new.
        await tx`
          INSERT INTO learn_progress ${tx({ user_id: user, card_id: id, ...stateColumns(await newCardState(id, now)) })}
          ON CONFLICT (user_id, card_id) DO NOTHING
        `;
        const [before] = await tx<FsrsState[]>`
          SELECT ${fsrsColumns} FROM learn_progress WHERE user_id = ${user} AND card_id = ${id} FOR UPDATE
        `;
        const after = await review(id, before, rating, now);
        await tx`
          UPDATE learn_progress SET ${tx({ ...stateColumns(after), updated_at: now })}
          WHERE user_id = ${user} AND card_id = ${id}
        `;
        await tx`
          INSERT INTO learn_reviews (card_id, user_id, rating, reviewed_at, was_new, state_before, state_after)
          VALUES (${id}, ${user}, ${rating}, ${now}, ${before.fsrsState === 0}, ${tx.json(toJson(before))}, ${tx.json(toJson(after))})
        `;
        const [rated] = await tx<QueueRow[]>`SELECT ${cardColumns}, ${progressColumns} FROM ${cardsWithProgress(request)} WHERE c.id = ${id}`;
        return rated;
      });
      if (!saved) return reply.notFound('No such card');
      return toQueueCard(saved, now);
    },
  );

  // ---- Languages (ADR 0013) ----------------------------------------------

  fastify.get('/learn/languages', { config: { authorize: loggedIn }, schema: { response: { 200: languagesSchema } } }, async request => languagesOf(request));

  // The switch: the language is in the URL, so the PEP decides can_choose on it
  fastify.put<{ Params: { language: LearnLanguage } }>(
    '/learn/language/:language',
    {
      config: { authorize: authorize('set', 'can_choose', { param: 'language' }) },
      schema: {
        params: setParams,
        response: { 200: languagesSchema },
      },
    },
    async request => {
      await sql`UPDATE users SET learn_language = ${request.params.language} WHERE id = ${userId(request)}`;
      return languagesOf(request, request.params.language);
    },
  );

  // Each account picks the languages it learns (ADR 0019), as a learner; the
  // admin may still assign them on the admin page. The language stays chosen
  // while the account may choose it, else the first it may (startLanguage).
  // Its open tabs hear of it, as after a change by the admin.
  const joinSet = authorize('set', 'can_join', { param: 'language' });

  fastify.put<{ Params: { language: LearnLanguage } }>(
    '/learn/sets/:language/membership',
    { config: { authorize: joinSet }, schema: { params: setParams, response: { 200: languagesSchema } } },
    async request => {
      await sql`
        INSERT INTO learn_set_members (user_id, language, assigned_by) VALUES (${userId(request)}, ${request.params.language}, ${userId(request)})
        ON CONFLICT DO NOTHING
      `;
      fastify.accessEvents.notify([userId(request)]);
      return languagesOf(request);
    },
  );

  // Progress in the set stays, for when the account learns it again (as in ADR 0017)
  fastify.delete<{ Params: { language: LearnLanguage } }>(
    '/learn/sets/:language/membership',
    { config: { authorize: joinSet }, schema: { params: setParams, response: { 200: languagesSchema } } },
    async (request, reply) => {
      const left = await sql.begin(async tx => {
        // Two tabs leaving the last two languages at once take turns, so one keeps a language
        const sets = await tx<{ language: string }[]>`SELECT language FROM learn_set_members WHERE user_id = ${userId(request)} FOR UPDATE`;
        if (!sets.some(set => set.language === request.params.language)) return true;
        if (sets.length <= 1) return false;
        await tx`DELETE FROM learn_set_members WHERE user_id = ${userId(request)} AND language = ${request.params.language}`;
        return true;
      });
      if (!left) return reply.conflict(LAST_LANGUAGE_MESSAGE);
      fastify.accessEvents.notify([userId(request)]);
      return languagesOf(request);
    },
  );

  // Labels (ADR 0009) are shared by all sets: every account sees them to
  // filter its cards, only admins change them
  fastify.get('/learn/labels', { config: { authorize: loggedIn }, schema: { response: { 200: { type: 'array', items: labelSchema } } } }, async () => {
    return sql<LearnLabelDto[]>`SELECT ${labelColumns} FROM learn_labels ORDER BY lower(name)`;
  });

  fastify.post<{ Body: LearnLabelInput }>(
    '/learn/labels',
    {
      config: { authorize: manageLabels },
      schema: {
        body: {
          type: 'object',
          required: ['name', 'color'],
          additionalProperties: false,
          properties: { name: labelNameSchema, color: labelColorSchema },
        },
        response: { 201: labelSchema },
      },
    },
    async (request, reply) => {
      try {
        const [label] = await sql<LearnLabelDto[]>`
          INSERT INTO learn_labels (name, color) VALUES (${request.body.name.trim()}, ${request.body.color})
          RETURNING ${labelColumns}
        `;
        return reply.code(201).send(label);
      } catch (error) {
        if (isUniqueViolation(error)) return reply.conflict(LABEL_EXISTS_MESSAGE);
        throw error;
      }
    },
  );

  fastify.patch<{ Params: { id: number }; Body: Partial<LearnLabelInput> }>(
    '/learn/labels/:id',
    {
      config: { authorize: manageLabels },
      schema: {
        params: labelIdParams,
        body: {
          type: 'object',
          minProperties: 1,
          additionalProperties: false,
          properties: { name: labelNameSchema, color: labelColorSchema },
        },
        response: { 200: labelSchema },
      },
    },
    async (request, reply) => {
      const { name, color } = request.body;
      const changes = { ...(name === undefined ? {} : { name: name.trim() }), ...(color === undefined ? {} : { color }) };
      try {
        const [label] = await sql<LearnLabelDto[]>`
          UPDATE learn_labels SET ${sql(changes)} WHERE id = ${request.params.id} RETURNING ${labelColumns}
        `;
        return label ?? reply.notFound('No such label');
      } catch (error) {
        if (isUniqueViolation(error)) return reply.conflict(LABEL_EXISTS_MESSAGE);
        throw error;
      }
    },
  );

  // The cards lose the label; they stay
  fastify.delete<{ Params: { id: number } }>(
    '/learn/labels/:id',
    { config: { authorize: manageLabels }, schema: { params: labelIdParams } },
    async (request, reply) => {
      const deleted = await sql`DELETE FROM learn_labels WHERE id = ${request.params.id}`;
      return deleted.count === 0 ? reply.notFound('No such label') : reply.code(204).send();
    },
  );

  // Labels for every card of a recording at once (ADR 0010): what is added
  // goes on each card, what is removed comes off each; other labels stay, so
  // cards labelled one by one keep what sets them apart. Sending it twice
  // changes nothing more.
  fastify.patch<{ Params: { id: string }; Body: LearnSourceCardLabelsRequest }>(
    '/learn/sources/:id/card-labels',
    {
      config: { authorize: editSource },
      schema: {
        params: idParams,
        body: {
          type: 'object',
          required: ['add', 'remove'],
          additionalProperties: false,
          properties: { add: labelIdsSchema, remove: labelIdsSchema },
        },
        response: { 200: sourceSchema },
      },
    },
    async (request, reply) => {
      const { add, remove } = request.body;
      if (add.some(id => remove.includes(id))) return reply.badRequest('A label cannot be added and removed at once');
      const result = await sql.begin(async tx => {
        // FOR UPDATE: a card cut meanwhile waits, and then gets nothing from this
        const [source] = await tx`SELECT id FROM learn_sources WHERE id = ${request.params.id} FOR UPDATE`;
        if (!source) return 'no-source' as const;
        if (!(await labelsExist(tx, add))) return 'no-label' as const;
        if (add.length > 0) {
          await tx`
            INSERT INTO learn_card_labels (card_id, label_id)
            SELECT card.id, label_id FROM learn_cards AS card, unnest(${tx.array(add)}::int[]) AS label_id
            WHERE card.source_id = ${request.params.id}
            ON CONFLICT DO NOTHING
          `;
        }
        if (remove.length > 0) {
          await tx`
            DELETE FROM learn_card_labels
            WHERE label_id = ANY(${tx.array(remove)}::int[])
              AND card_id IN (SELECT id FROM learn_cards WHERE source_id = ${request.params.id})
          `;
        }
        const [updated] = await tx<LearnSourceDto[]>`SELECT ${sourceColumns} FROM learn_sources WHERE id = ${request.params.id}`;
        return updated;
      });
      if (result === 'no-source') return reply.notFound('No such recording');
      if (result === 'no-label') return reply.badRequest(NO_LABEL_MESSAGE);
      return result;
    },
  );
}

/**
 * Stores the upload in a temporary file and converts it into a source. The
 * temporary file is gone before this returns, so before the route answers.
 */
async function convertUpload(file: MultipartFile): Promise<{ file: string; durationMs: number } | 'too-large' | AudioError> {
  const upload = join(tmpdir(), `learn-upload-${randomUUID()}`);
  try {
    await pipeline(file.file, createWriteStream(upload));
    // Past the limit the stream just ends early, without an error
    if (file.file.truncated) return 'too-large';
    return await toSourceAudio(upload);
  } catch (error) {
    if (error instanceof AudioError) return error;
    throw error;
  } finally {
    await rm(upload, { force: true });
  }
}

function checkRange(startMs: number, endMs: number, durationMs: number): string | undefined {
  const length = endMs - startMs;
  if (length < MIN_CLIP_MS || length > MAX_CLIP_MS) return `A clip must be between ${MIN_CLIP_MS / 1000} and ${MAX_CLIP_MS / 1000} seconds long`;
  if (endMs > durationMs) return 'The range ends after the recording';
  return undefined;
}

function sendAudio(reply: FastifyReply, file: string, dir: string) {
  reply.header('Cache-Control', AUDIO_CACHE);
  return reply.type('audio/mp4').sendFile(file, dir, { cacheControl: false });
}

/** FsrsState as learn_progress columns, for INSERT and UPDATE. */
function stateColumns(state: FsrsState) {
  return {
    due: state.due,
    stability: state.stability,
    stability_fast: state.stabilityFast,
    difficulty: state.difficulty,
    fsrs_state: state.fsrsState,
    schedule_status: state.scheduleStatus,
    scheduled_days: state.scheduledDays,
    learning_step: state.learningStep,
    reps: state.reps,
    lapses: state.lapses,
    last_review_at: state.lastReviewAt,
  };
}

function toJson(state: FsrsState) {
  return { ...state, due: state.due.toISOString(), lastReviewAt: state.lastReviewAt?.toISOString() ?? null };
}

/**
 * A card with the caller's progress columns (CARD_COLUMNS and PROGRESS_COLUMNS):
 * the FSRS fields are null while the card is new to the caller.
 */
type QueueRow = LearnCardDto & { [K in Exclude<keyof FsrsState, 'reps' | 'lapses'>]: FsrsState[K] | null } & Pick<FsrsState, 'reps' | 'lapses'>;

async function toQueueCard(row: QueueRow, now: Date): Promise<LearnQueueCardDto> {
  const { stability, stabilityFast, difficulty, fsrsState, scheduleStatus, scheduledDays, learningStep, ...card } = row;
  const state: FsrsState =
    fsrsState === null
      ? await newCardState(card.id, now)
      : {
          due: new Date(card.due),
          stability: stability as number,
          stabilityFast: stabilityFast as number,
          difficulty: difficulty as number,
          fsrsState,
          scheduleStatus: scheduleStatus as FsrsState['scheduleStatus'],
          scheduledDays: scheduledDays as number,
          learningStep: learningStep as number,
          reps: card.reps,
          lapses: card.lapses,
          lastReviewAt: card.lastReviewAt === null ? null : new Date(card.lastReviewAt),
        };
  return { ...card, nextDue: await nextDue(card.id, state, now) };
}
