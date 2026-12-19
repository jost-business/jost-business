import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { MultipartFile } from '@fastify/multipart';
import type { Fragment, Sql, TransactionSql } from 'postgres';
import type { LearnLanguage, LearnWishCreate, LearnWishDto, LearnWishRecordedDto, LearnWishRecording } from '@jost/models';
import { LEARN_LANGUAGE_CODES, LEARN_LANGUAGES } from '@jost/models';
import { AudioError, deleteClipFile, toSpokenClip } from '../learn/audio';
import { emptyToNull, isUniqueViolation, labelsExist, NO_LABEL_MESSAGE, replaceCardLabels } from '../learn/cards';
import { exampleSchema, frontSchema, labelIdsSchema, meaningSchema, usageSchema, uuidSchema, wishRecordedSchema, wishSchema } from '../learn/learn-schema';
import { authorize, authorizeOnSite } from '../plugins/authz';

/** A word said into a phone is a few hundred KB; a minute of it at most a few MB. */
const MAX_RECORDING_BYTES = 10 * 1024 * 1024;

// A learner sees only their own wishes, so it says what becomes of the other one
const WISHED_ALREADY_MESSAGE = 'Someone asked for this word already: it becomes a card once a speaker records it';
const GONE_MESSAGE = 'This wish was recorded or withdrawn meanwhile';

const idParams = { type: 'object', required: ['id'], properties: { id: uuidSchema } } as const;
const setParams = { type: 'object', required: ['language'], properties: { language: { type: 'string', enum: LEARN_LANGUAGE_CODES } } } as const;

/** The text fields sent before the recording; multipart skips the body schema, so the route checks them with this. */
const recordingFieldsSchema = {
  type: 'object',
  required: ['front'],
  additionalProperties: false,
  properties: { front: frontSchema, usage: usageSchema, example: exampleSchema },
} as const;

/**
 * Word wishes (ADR 0014): a learner of a set asks for a word by its English
 * meaning, a speaker of the set says it into the phone, and the wish becomes
 * a card with that clip. Every change is told to the set's learners,
 * speakers and admins over the event stream, so their lists follow at once.
 */
export default async function (fastify: FastifyInstance) {
  const { sql, pdp, accessEvents } = fastify;
  const subject = (request: FastifyRequest) => ({ type: 'user' as const, id: (request.user as NonNullable<FastifyRequest['user']>).id });

  /** Wishes (as `w`) as the caller sees them. */
  const wishes = (request: FastifyRequest, where: Fragment) => sql<LearnWishDto[]>`
    SELECT w.id, w.language, w.meaning, w.front, w.usage, w.example, u.name AS "wishedBy", w.created_at AS "createdAt",
      ARRAY(SELECT wl.label_id FROM learn_wish_labels wl WHERE wl.wish_id = w.id ORDER BY wl.label_id) AS "labelIds",
      ${pdp.filter(subject(request), 'can_withdraw', 'wish', sql`w.id`)} AS "canWithdraw"
    FROM learn_word_wishes w JOIN users u ON u.id = w.wished_by
    WHERE ${where}
    ORDER BY w.language, w.created_at, w.id
  `;

  /**
   * Whom a change of a wish concerns: the one who wished it, the set's
   * speakers and the admins, as the model's wish#can_view says. The PDP
   * answers about one subject at a time; listing the subjects would be
   * AuthZEN's subject search, which it does not offer yet, so this query
   * mirrors the model.
   */
  async function tell(language: LearnLanguage, wisher: string): Promise<void> {
    // After the change is committed: telling the tabs failing must not undo or fail it
    try {
      const rows = await sql<{ id: string }[]>`
        SELECT ${wisher}::uuid AS id
        UNION SELECT user_id FROM learn_set_speakers WHERE language = ${language}
        UNION SELECT r.user_id FROM user_roles r JOIN users u ON u.id = r.user_id WHERE r.role = 'admin' AND u.disabled_at IS NULL
      `;
      accessEvents.notify(
        rows.map(row => row.id),
        'wishes-changed',
      );
    } catch (error) {
      fastify.log.error({ err: error, language }, 'The open tabs were not told about changed wishes');
    }
  }

  /** The set's card with this English meaning, if it has one: a wish for it is refused, naming it. */
  async function cardWithMeaning(db: Sql | TransactionSql, language: LearnLanguage, meaning: string): Promise<string | undefined> {
    const [card] = await db<{ front: string; back: string }[]>`
      SELECT front, back FROM learn_cards WHERE language = ${language} AND lower(btrim(back)) = lower(btrim(${meaning})) ORDER BY created_at LIMIT 1
    `;
    return card && `${LEARN_LANGUAGES[language].name} has this word already: ${card.front} (${card.back})`;
  }

  fastify.get<{ Params: { language: LearnLanguage } }>(
    '/learn/sets/:language/wishes',
    {
      config: { authorize: authorize('set', 'can_wish', { param: 'language' }) },
      schema: { params: setParams, response: { 200: { type: 'array', items: wishSchema } } },
    },
    async request => wishes(request, sql`w.language = ${request.params.language} AND ${pdp.filter(subject(request), 'can_view', 'wish', sql`w.id`)}`),
  );

  // A meaning the set has a card or an open wish for already is refused,
  // naming what is there, so nobody records a word twice. The word itself may
  // come along, written ahead at a computer; it needs no permission of its
  // own, as the speaker reads it and may correct it before it becomes a card.
  fastify.post<{ Params: { language: LearnLanguage }; Body: LearnWishCreate }>(
    '/learn/sets/:language/wishes',
    {
      config: { authorize: authorize('set', 'can_wish', { param: 'language' }) },
      schema: {
        params: setParams,
        body: {
          type: 'object',
          required: ['meaning'],
          additionalProperties: false,
          properties: { meaning: meaningSchema, labelIds: labelIdsSchema, front: frontSchema, usage: usageSchema, example: exampleSchema },
        },
        response: { 201: wishSchema },
      },
    },
    async (request, reply) => {
      const { language } = request.params;
      const meaning = request.body.meaning.trim();
      const known = await cardWithMeaning(sql, language, meaning);
      if (known) return reply.conflict(known);

      const id = randomUUID();
      const labelIds = request.body.labelIds ?? [];
      try {
        const made = await sql.begin(async tx => {
          if (!(await labelsExist(tx, labelIds))) return false;
          await tx`
            INSERT INTO learn_word_wishes ${tx({
              id,
              language,
              meaning,
              front: request.body.front?.trim() ?? null,
              usage: emptyToNull(request.body.usage),
              example: emptyToNull(request.body.example),
              wished_by: subject(request).id,
            })}
          `;
          if (labelIds.length > 0) await tx`INSERT INTO learn_wish_labels ${tx(labelIds.map(labelId => ({ wish_id: id, label_id: labelId })))}`;
          return true;
        });
        if (!made) return reply.badRequest(NO_LABEL_MESSAGE);
      } catch (error) {
        if (isUniqueViolation(error)) return reply.conflict(WISHED_ALREADY_MESSAGE);
        throw error;
      }
      await tell(language, subject(request).id);
      const [wish] = await wishes(request, sql`w.id = ${id}`);
      return reply.code(201).send(wish);
    },
  );

  // The wishes of every set the caller speaks (or edits), whatever language the app shows
  fastify.get(
    '/learn/wishes/to-record',
    { config: { authorize: authorizeOnSite('can_view') }, schema: { response: { 200: { type: 'array', items: wishSchema } } } },
    async request => wishes(request, pdp.filter(subject(request), 'can_record', 'wish', sql`w.id`)),
  );

  fastify.delete<{ Params: { id: string } }>(
    '/learn/wishes/:id',
    { config: { authorize: authorize('wish', 'can_withdraw', { param: 'id' }) }, schema: { params: idParams } },
    async (request, reply) => {
      const [gone] = await sql<{ language: LearnLanguage; wishedBy: string }[]>`
        DELETE FROM learn_word_wishes WHERE id = ${request.params.id} RETURNING language, wished_by AS "wishedBy"
      `;
      if (!gone) return reply.notFound(GONE_MESSAGE);
      await tell(gone.language, gone.wishedBy);
      return reply.code(204).send();
    },
  );

  // multipart/form-data: front, usage, example, then the recording. The
  // silence around the word is trimmed and only the clip is kept (ADR 0014).
  fastify.post<{ Params: { id: string } }>(
    '/learn/wishes/:id/card',
    {
      config: { authorize: authorize('wish', 'can_record', { param: 'id' }) },
      schema: { params: idParams, response: { 201: wishRecordedSchema } },
    },
    async (request, reply) => {
      const file = await request.file({ limits: { fileSize: MAX_RECORDING_BYTES, files: 1, fields: 3, fieldSize: 2000 } });
      if (!file) return reply.badRequest('Send the recording as multipart/form-data');
      const fields = recordingFields(file);
      const valid = request.compileValidationSchema(recordingFieldsSchema);
      if (!valid(fields)) {
        file.file.resume();
        return reply.badRequest(`Invalid field ${valid.errors?.[0]?.instancePath ?? ''}: ${valid.errors?.[0]?.message ?? 'not allowed'}`);
      }
      const input = fields as LearnWishRecording;

      const cardId = randomUUID();
      const clip = await convertRecording(file, cardId);
      if (clip === 'too-large') return reply.payloadTooLarge('A recording can be at most 10 MB');
      if (clip instanceof AudioError) return reply.unprocessableEntity(clip.message);

      const made = await sql
        .begin(async tx => {
          // Locked: a second speaker saving the same wish waits, then finds it gone
          const [wish] = await tx<{ language: LearnLanguage; meaning: string; wishedBy: string }[]>`
            SELECT language, meaning, wished_by AS "wishedBy" FROM learn_word_wishes WHERE id = ${request.params.id} FOR UPDATE
          `;
          if (!wish) return { gone: GONE_MESSAGE } as const;
          // Made meanwhile, captured from a reel: the word is there already
          const known = await cardWithMeaning(tx, wish.language, wish.meaning);
          if (known) return { gone: known } as const;
          // Labels deleted meanwhile are left out; the rest cannot go until the card has them
          const wished = await tx<{ id: number }[]>`
            SELECT l.id FROM learn_labels l JOIN learn_wish_labels wl ON wl.label_id = l.id
            WHERE wl.wish_id = ${request.params.id} ORDER BY l.id FOR SHARE OF l
          `;
          const front = input.front.trim();
          await tx`
            INSERT INTO learn_cards ${tx({
              id: cardId,
              language: wish.language,
              front,
              back: wish.meaning,
              usage: emptyToNull(input.usage),
              example: emptyToNull(input.example),
              source_id: null,
              start_ms: 0,
              end_ms: clip.durationMs,
              clip_file: clip.file,
            })}
          `;
          await replaceCardLabels(
            tx,
            cardId,
            wished.map(label => label.id),
          );
          await tx`DELETE FROM learn_word_wishes WHERE id = ${request.params.id}`;
          return {
            language: wish.language,
            wishedBy: wish.wishedBy,
            recorded: { cardId, front, back: wish.meaning, durationMs: clip.durationMs } satisfies LearnWishRecordedDto,
          };
        })
        // Nothing points to the clip of a card that was not saved
        .catch(async (error: unknown) => {
          await deleteClipFile(clip.file);
          throw error;
        });
      if ('gone' in made) {
        await deleteClipFile(clip.file);
        return reply.conflict(made.gone);
      }
      // Committed: the clip belongs to the card from here on
      await tell(made.language, made.wishedBy);
      return reply.code(201).send(made.recorded);
    },
  );
}

function recordingFields(file: MultipartFile): Partial<LearnWishRecording> {
  const fields: Partial<LearnWishRecording> = {};
  for (const name of ['front', 'usage', 'example'] as const) {
    const value = file.fields[name];
    if (value && !Array.isArray(value) && value.type === 'field') fields[name] = String(value.value);
  }
  return fields;
}

/** Stores the recording in a temporary file, gone again before this returns, and makes the clip from it. */
async function convertRecording(file: MultipartFile, cardId: string): Promise<{ file: string; durationMs: number } | 'too-large' | AudioError> {
  const upload = join(tmpdir(), `learn-spoken-${randomUUID()}`);
  try {
    await pipeline(file.file, createWriteStream(upload));
    if (file.file.truncated) return 'too-large';
    return await toSpokenClip(upload, cardId);
  } catch (error) {
    if (error instanceof AudioError) return error;
    throw error;
  } finally {
    await rm(upload, { force: true });
  }
}
