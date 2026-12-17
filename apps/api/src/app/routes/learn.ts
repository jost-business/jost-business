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
  LearnLabelInput,
  LearnQueueCardDto,
  LearnReviewRequest,
  LearnSourceDto,
  LearnSourceCardLabelsRequest,
  LearnSourceInput,
  LearnWordDto,
  NewLearnCard,
} from '@jost/models';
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
  creatorSchema,
  exampleSchema,
  frontSchema,
  msSchema,
  LABEL_COLUMNS,
  labelColorSchema,
  labelFilter,
  labelFilterQuerySchema,
  labelIdSchema,
  labelIdsSchema,
  labelNameSchema,
  labelSchema,
  queueCardSchema,
  reelUrlSchema,
  SOURCE_COLUMNS,
  sourceSchema,
  sourceTitleSchema,
  usageSchema,
  uuidSchema,
} from '../learn/learn-schema';
import { authorize, authorizeOnSite } from '../plugins/authz';

/** A reel recording is a few MB; a 10 minute screen recording can be more. */
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
/** Cards in one practice round (ADR 0009); another round picks new ones at random. */
const PRACTICE_ROUND = 20;
/** Clips and sources never change under their name. Only the owner may keep them. */
const AUDIO_CACHE = 'private, max-age=31536000, immutable';

/** The text fields of an upload, checked like PATCH /learn/sources checks them. */
const uploadFieldsSchema = {
  type: 'object',
  required: ['title'],
  additionalProperties: false,
  properties: { title: sourceTitleSchema, reelUrl: reelUrlSchema, creator: creatorSchema },
} as const;

/** A recording marked done has no sound left to cut from (ADR 0008). */
const DONE_MESSAGE = 'This recording is done: its sound was deleted, so nothing more can be cut from it';

const RECUT_MESSAGE = "The recording's sound is deleted, so the range of this card cannot change";

const idParams = { type: 'object', required: ['id'], properties: { id: uuidSchema } } as const;
const labelIdParams = { type: 'object', required: ['id'], properties: { id: labelIdSchema } } as const;

const LABEL_EXISTS_MESSAGE = 'There is a label with this name already';

const NO_LABEL_MESSAGE = 'No such label';

/**
 * Whether every label exists. FOR SHARE: none of them can be deleted until
 * the transaction ends, so links written in it point at labels that are there.
 */
async function labelsExist(tx: TransactionSql, labelIds: number[]): Promise<boolean> {
  if (labelIds.length === 0) return true;
  const found = await tx`SELECT id FROM learn_labels WHERE id = ANY(${tx.array(labelIds)}::int[]) FOR SHARE`;
  return found.length === labelIds.length;
}

/** Gives a card exactly these labels (ADR 0010). */
async function replaceCardLabels(tx: TransactionSql, cardId: string, labelIds: number[]): Promise<void> {
  await tx`DELETE FROM learn_card_labels WHERE card_id = ${cardId}`;
  if (labelIds.length > 0) {
    // A recording's labels may land on the card meanwhile (card-labels runs in its own transaction)
    await tx`INSERT INTO learn_card_labels ${tx(labelIds.map(labelId => ({ card_id: cardId, label_id: labelId })))} ON CONFLICT DO NOTHING`;
  }
}

/** Postgres refused a row because a unique index has its key already. */
function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Whose cards a reading route shows: set by requireReader. */
    learnReaderId: string | null;
  }
}

/**
 * The learning app (ADR 0002–0005): sources recorded from reels, cards cut
 * from them, and reviews scheduled with FSRS. Everything needs a login and
 * belongs to one user: rows of other users answer 404, as if they did not
 * exist.
 *
 * Each route declares the permission it needs (ADR 0012). The login is
 * checked onRequest, before the body is read and validated: a caller without
 * one gets 401, not a schema error, and an upload without one is never
 * streamed in.
 *
 * Going through cards without rating needs no login (ADR 0011): browse,
 * labels and clips answer visitors with the cards of the shared account.
 */
export default async function (fastify: FastifyInstance) {
  const { sql } = fastify;
  const sourceColumns = sql.unsafe(SOURCE_COLUMNS);
  const cardColumns = sql.unsafe(CARD_COLUMNS);
  const fsrsColumns = sql.unsafe(FSRS_COLUMNS);
  const labelColumns = sql.unsafe(LABEL_COLUMNS);
  const userId = (request: FastifyRequest) => (request.user as NonNullable<FastifyRequest['user']>).id;
  // Until the cards move into language sets, there is one set (ADR 0012)
  const learnOnSet = authorize('set', 'can_view', 'darija');
  const captureOnSet = authorize('set', 'can_capture', 'darija');
  // Labels are shared by all sets
  const manageLabels = authorizeOnSite('can_manage_labels');

  fastify.decorateRequest('learnReaderId', null);

  /**
   * onRequest for the reading routes: a logged-in user reads their own
   * cards, a visitor those of the account shared with share-learn, and
   * without one gets 401 like everywhere else here.
   */
  async function requireReader(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    await fastify.requireSameOrigin(request, reply);
    if (reply.sent) return;
    if (request.user) {
      request.learnReaderId = request.user.id;
      return;
    }
    const [shared] = await sql<{ id: string }[]>`SELECT id FROM users WHERE learn_public`;
    if (!shared) return reply.unauthorized('Login required');
    request.learnReaderId = shared.id;
  }
  const readerId = (request: FastifyRequest) => request.learnReaderId as string;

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

  // multipart/form-data: the text fields (title, reelUrl, creator) first, then
  // the file. Tab audio from the browser (WebM) or a screen recording (MP4).
  fastify.post(
    '/learn/sources',
    {
      config: { authorize: captureOnSet },
      schema: { response: { 201: sourceSchema } },
    },
    async (request, reply) => {
      const file = await request.file({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 3, fieldSize: 1000 } });
      if (!file) return reply.badRequest('Send the recording as multipart/form-data');
      const input = sourceFields(file);
      const valid = request.compileValidationSchema(uploadFieldsSchema);
      if (!valid(input)) {
        file.file.resume();
        return reply.badRequest(`Invalid field ${valid.errors?.[0]?.instancePath ?? ''}: ${valid.errors?.[0]?.message ?? 'not allowed'}`);
      }

      const converted = await convertUpload(file);
      if (converted === 'too-large') return reply.payloadTooLarge('Recordings can be at most 100 MB');
      if (converted instanceof AudioError) return reply.unsupportedMediaType(converted.message);

      try {
        const [source] = await sql<LearnSourceDto[]>`
          INSERT INTO learn_sources (id, user_id, title, reel_url, creator, audio_file, duration_ms)
          VALUES (${randomUUID()}, ${userId(request)}, ${input.title}, ${input.reelUrl}, ${input.creator}, ${converted.file}, ${converted.durationMs})
          RETURNING ${sourceColumns}
        `;
        return reply.code(201).send(source);
      } catch (error) {
        await deleteSourceFile(converted.file);
        throw error;
      }
    },
  );

  fastify.get(
    '/learn/sources',
    { config: { authorize: captureOnSet }, schema: { response: { 200: { type: 'array', items: sourceSchema } } } },
    async request => {
      return sql<LearnSourceDto[]>`SELECT ${sourceColumns} FROM learn_sources WHERE user_id = ${userId(request)} ORDER BY created_at DESC`;
    },
  );

  fastify.patch<{ Params: { id: string }; Body: LearnSourceInput }>(
    '/learn/sources/:id',
    {
      config: { authorize: captureOnSet },
      schema: {
        params: idParams,
        body: {
          type: 'object',
          additionalProperties: false,
          minProperties: 1,
          properties: { title: sourceTitleSchema, reelUrl: reelUrlSchema, creator: creatorSchema },
        },
        response: { 200: sourceSchema },
      },
    },
    async (request, reply) => {
      const { title, reelUrl, creator } = request.body;
      const changes = {
        ...(title !== undefined && { title: title.trim() }),
        ...(reelUrl !== undefined && { reel_url: reelUrl }),
        ...(creator !== undefined && { creator: emptyToNull(creator) }),
      };
      const [source] = await sql<LearnSourceDto[]>`
        UPDATE learn_sources SET ${sql(changes)}
        WHERE id = ${request.params.id} AND user_id = ${userId(request)}
        RETURNING ${sourceColumns}
      `;
      return source ?? reply.notFound('No such source');
    },
  );

  // Cards cut from the source keep their clips; only the source audio goes
  fastify.delete<{ Params: { id: string } }>(
    '/learn/sources/:id',
    { config: { authorize: captureOnSet }, schema: { params: idParams } },
    async (request, reply) => {
      const [source] = await sql<{ audioFile: string | null }[]>`
        DELETE FROM learn_sources WHERE id = ${request.params.id} AND user_id = ${userId(request)}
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
    { config: { authorize: captureOnSet }, schema: { params: idParams, response: { 200: sourceSchema } } },
    async (request, reply) => {
      const [source] = await sql<(LearnSourceDto & { previousFile: string | null })[]>`
        UPDATE learn_sources SET audio_file = NULL, done_at = coalesce(done_at, now())
        FROM (SELECT audio_file AS previous_file FROM learn_sources WHERE id = ${request.params.id} AND user_id = ${userId(request)} FOR UPDATE) old
        WHERE id = ${request.params.id} AND user_id = ${userId(request)}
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
    { config: { authorize: captureOnSet }, schema: { params: idParams } },
    async (request, reply) => {
      const [source] = await sql<{ audioFile: string | null }[]>`
      SELECT audio_file AS "audioFile" FROM learn_sources WHERE id = ${request.params.id} AND user_id = ${userId(request)}
    `;
      if (!source) return reply.notFound('No such source');
      if (!source.audioFile) return reply.gone(DONE_MESSAGE);
      return sendAudio(reply, source.audioFile, SOURCES_DIR);
    },
  );

  // ---- Cards ---------------------------------------------------------------

  fastify.get('/learn/cards', { config: { authorize: captureOnSet }, schema: { response: { 200: { type: 'array', items: cardSchema } } } }, async request => {
    return sql<LearnCardDto[]>`SELECT ${cardColumns} FROM learn_cards WHERE user_id = ${userId(request)} ORDER BY created_at`;
  });

  fastify.post<{ Body: NewLearnCard }>(
    '/learn/cards',
    {
      config: { authorize: captureOnSet },
      schema: {
        body: {
          type: 'object',
          required: ['sourceId', 'startMs', 'endMs', 'front', 'back'],
          additionalProperties: false,
          properties: {
            sourceId: uuidSchema,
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
      const { sourceId, startMs, endMs } = request.body;
      const [source] = await sql<{ audioFile: string | null; durationMs: number }[]>`
        SELECT audio_file AS "audioFile", duration_ms AS "durationMs" FROM learn_sources WHERE id = ${sourceId} AND user_id = ${userId(request)}
      `;
      if (!source) return reply.notFound('No such source');
      if (!source.audioFile) return reply.conflict(DONE_MESSAGE);
      const rangeError = checkRange(startMs, endMs, source.durationMs);
      if (rangeError) return reply.badRequest(rangeError);

      const id = randomUUID();
      const clip = await cutWhileOpen(source.audioFile, sourceId, id, startMs, endMs);
      if (!clip) return reply.conflict(DONE_MESSAGE);
      const state = await newCardState(id, new Date());
      try {
        const card = await sql.begin(async tx => {
          // Locks the source: marking it done meanwhile waits for this card,
          // and one marked done while the clip was cut gets no new card
          const [open] = await tx<{ done: boolean }[]>`
            SELECT done_at IS NOT NULL AS done FROM learn_sources WHERE id = ${sourceId} AND user_id = ${userId(request)} FOR SHARE
          `;
          if (!open) return 'gone' as const;
          if (open.done) return 'done' as const;
          const labelIds = request.body.labelIds ?? [];
          if (!(await labelsExist(tx, labelIds))) return 'no-label' as const;
          await tx`
          INSERT INTO learn_cards ${tx({
            id,
            user_id: userId(request),
            front: request.body.front.trim(),
            back: request.body.back.trim(),
            usage: emptyToNull(request.body.usage),
            example: emptyToNull(request.body.example),
            source_id: sourceId,
            start_ms: startMs,
            end_ms: endMs,
            clip_file: clip,
            ...stateColumns(state),
          })}
        `;
          await replaceCardLabels(tx, id, labelIds);
          // Read back with its labels
          const [inserted] = await tx<LearnCardDto[]>`SELECT ${cardColumns} FROM learn_cards WHERE id = ${id}`;
          return inserted;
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
      config: { authorize: captureOnSet },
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
          WHERE c.id = ${request.params.id} AND c.user_id = ${userId(request)}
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
            WHERE c.id = ${request.params.id} AND c.user_id = ${userId(request)} FOR SHARE OF s
          `;
          if (open?.done) return 'done' as const;
        }
        if (labelIds && !(await labelsExist(tx, labelIds))) return 'no-label' as const;
        const [updated] = await tx<(LearnCardDto & { previousClip: string })[]>`
          UPDATE learn_cards SET ${tx(changes)}
          FROM (SELECT clip_file AS previous_clip FROM learn_cards WHERE id = ${request.params.id} AND user_id = ${userId(request)} FOR UPDATE) old
          WHERE id = ${request.params.id} AND user_id = ${userId(request)}
          RETURNING ${cardColumns}, old.previous_clip AS "previousClip"
        `;
        if (!updated) return 'gone' as const;
        if (!labelIds) return updated;
        // Only once the card is known to be the user's
        await replaceCardLabels(tx, request.params.id, labelIds);
        const [labelled] = await tx<LearnCardDto[]>`SELECT ${cardColumns} FROM learn_cards WHERE id = ${request.params.id}`;
        return { ...labelled, previousClip: updated.previousClip };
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

  fastify.delete<{ Params: { id: string } }>(
    '/learn/cards/:id',
    { config: { authorize: captureOnSet }, schema: { params: idParams } },
    async (request, reply) => {
      const [card] = await sql<{ clip: string }[]>`
      DELETE FROM learn_cards WHERE id = ${request.params.id} AND user_id = ${userId(request)} RETURNING clip_file AS clip
    `;
      if (!card) return reply.notFound('No such card');
      await deleteClipFile(card.clip).catch(error => request.log.warn({ err: error }, 'Clip not deleted'));
      return reply.code(204).send();
    },
  );

  // By file name rather than card id: the name changes with every re-cut, so
  // the URL does too, and browsers may keep a clip for good
  fastify.get<{ Params: { name: string } }>(
    '/learn/clips/:name',
    {
      config: { public: true },
      onRequest: requireReader,
      schema: { params: { type: 'object', required: ['name'], properties: { name: audioNameSchema } } },
    },
    async (request, reply) => {
      const [card] = await sql`SELECT 1 FROM learn_cards WHERE clip_file = ${request.params.name} AND user_id = ${readerId(request)}`;
      if (!card) return reply.notFound('No such clip');
      return sendAudio(reply, request.params.name, CLIPS_DIR);
    },
  );

  // ---- Reviews -------------------------------------------------------------

  /** Cards with any of the labels; every card without a filter. */
  const withLabels = (labels: number[] | null) =>
    labels ? sql`id IN (SELECT card_id FROM learn_card_labels WHERE label_id = ANY(${sql.array(labels)}::int[]))` : sql`TRUE`;

  // Due cards first (longest overdue first), then all new cards: no daily
  // limit, the user learns as much as they like (ADR 0009)
  fastify.get<{ Querystring: { labels?: string } }>(
    '/learn/review-queue',
    { config: { authorize: learnOnSet }, schema: { querystring: labelFilterQuerySchema, response: { 200: cardRoundSchema } } },
    async request => {
      const user = userId(request);
      const labels = labelFilter(request.query.labels);
      const rows = await sql<(LearnCardDto & FsrsState)[]>`
        (SELECT ${cardColumns}, ${fsrsColumns} FROM learn_cards
          WHERE user_id = ${user} AND fsrs_state <> 0 AND due <= now() AND ${withLabels(labels)} ORDER BY due)
        UNION ALL
        (SELECT ${cardColumns}, ${fsrsColumns} FROM learn_cards
          WHERE user_id = ${user} AND fsrs_state = 0 AND ${withLabels(labels)} ORDER BY created_at)
      `;
      const now = new Date();
      return { cards: await Promise.all(rows.map(row => toQueueCard(row, now))) };
    },
  );

  // Practice whether due or not; the app does not send these ratings (ADR 0009)
  fastify.get<{ Querystring: { labels?: string } }>(
    '/learn/practice',
    { config: { authorize: learnOnSet }, schema: { querystring: labelFilterQuerySchema, response: { 200: cardRoundSchema } } },
    async request => {
      const labels = labelFilter(request.query.labels);
      const rows = await sql<(LearnCardDto & FsrsState)[]>`
        SELECT ${cardColumns}, ${fsrsColumns} FROM learn_cards
        WHERE user_id = ${userId(request)} AND ${withLabels(labels)}
        ORDER BY random() LIMIT ${PRACTICE_ROUND}
      `;
      const now = new Date();
      return { cards: await Promise.all(rows.map(row => toQueueCard(row, now))) };
    },
  );

  // Every card of the labels to go through without rating: nothing changes,
  // like a practice round (ADR 0009), and no round limit
  fastify.get<{ Querystring: { labels?: string } }>(
    '/learn/browse',
    { config: { public: true }, onRequest: requireReader, schema: { querystring: labelFilterQuerySchema, response: { 200: browseSchema } } },
    async request => {
      const labels = labelFilter(request.query.labels);
      const cards = await sql<LearnCardDto[]>`
        SELECT ${cardColumns} FROM learn_cards
        WHERE user_id = ${readerId(request)} AND ${withLabels(labels)}
        ORDER BY random()
      `;
      return { cards };
    },
  );

  // Every card in the order of its word, to look through what is there
  // already; the recording's title comes along so the list can show and
  // search it without loading the recordings too
  fastify.get('/learn/words', { config: { authorize: learnOnSet }, schema: { response: { 200: wordsSchema } } }, async request => {
    const words = await sql<LearnWordDto[]>`
      SELECT card.*, source.title AS "sourceTitle"
      FROM (SELECT ${cardColumns} FROM learn_cards WHERE user_id = ${userId(request)}) AS card
      LEFT JOIN learn_sources AS source ON source.id = card."sourceId"
      ORDER BY lower(card.front), card.front, card."createdAt"
    `;
    return { words };
  });

  // The new state and the review log are written together or not at all
  fastify.post<{ Params: { id: string }; Body: LearnReviewRequest }>(
    '/learn/cards/:id/review',
    {
      config: { authorize: learnOnSet },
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
      const now = new Date();
      const saved = await sql.begin(async tx => {
        const [before] = await tx<FsrsState[]>`
          SELECT ${fsrsColumns} FROM learn_cards WHERE id = ${id} AND user_id = ${userId(request)} FOR UPDATE
        `;
        if (!before) return undefined;
        const after = await review(id, before, rating, now);
        const [card] = await tx<(LearnCardDto & FsrsState)[]>`
          UPDATE learn_cards SET ${tx({ ...stateColumns(after), updated_at: now })}
          WHERE id = ${id}
          RETURNING ${cardColumns}, ${fsrsColumns}
        `;
        await tx`
          INSERT INTO learn_reviews (card_id, rating, reviewed_at, was_new, state_before, state_after)
          VALUES (${id}, ${rating}, ${now}, ${before.fsrsState === 0}, ${tx.json(toJson(before))}, ${tx.json(toJson(after))})
        `;
        return card;
      });
      if (!saved) return reply.notFound('No such card');
      return toQueueCard(saved, now);
    },
  );

  // Labels (ADR 0009). The app has one user: labels are everyone's who may log
  // in, and visitors see them to filter the shared cards
  fastify.get(
    '/learn/labels',
    { config: { public: true }, onRequest: requireReader, schema: { response: { 200: { type: 'array', items: labelSchema } } } },
    async () => {
      return sql<LearnLabelDto[]>`SELECT ${labelColumns} FROM learn_labels ORDER BY lower(name)`;
    },
  );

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
      config: { authorize: captureOnSet },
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
        const [source] = await tx`SELECT id FROM learn_sources WHERE id = ${request.params.id} AND user_id = ${userId(request)} FOR UPDATE`;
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

/**
 * The text fields sent before the file. Multipart bodies skip the JSON
 * schemas, so the route checks the result against uploadFieldsSchema.
 */
function sourceFields(file: MultipartFile): { title: string; reelUrl: string | null; creator: string | null } {
  const field = (name: string) => {
    const value = file.fields[name];
    return value && !Array.isArray(value) && value.type === 'field' ? String(value.value).trim() : '';
  };
  // The file name of an upload is a fine title until the user gives a better
  // one; it is the user's own text only when sent, so only that is checked strictly
  const fromFileName = file.filename
    .replace(/\.[^.]*$/, '')
    .replace(/\p{Cc}+/gu, ' ')
    .trim()
    .slice(0, 120)
    .trim();
  return { title: field('title') || fromFileName || 'Recording', reelUrl: field('reelUrl') || null, creator: field('creator') || null };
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

function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** FsrsState as learn_cards columns, for INSERT and UPDATE. */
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

async function toQueueCard(row: LearnCardDto & FsrsState, now: Date): Promise<LearnQueueCardDto> {
  return { ...row, nextDue: await nextDue(row.id, row, now) };
}
