import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { MultipartFile } from '@fastify/multipart';
import type { Fragment } from 'postgres';
import {
  MAX_DAYS,
  MAX_HINT_LENGTH,
  type MealConfirm,
  type MealCopy,
  type MealCreate,
  type MealDayDto,
  type MealDto,
  type MealGoalChange,
  type MealGoalDto,
} from '@jost/models';
import { loadDaySummaries } from '../meals/day-summaries';
import { foodMatcher } from '../meals/estimate-worker';
import { copyMealPhoto, deleteMealPhoto, mealPhotoFile, mealsDir, saveMealPhoto } from '../meals/meal-photos';
import {
  daySchema,
  daySummarySchema,
  foodSchema,
  goalChangeSchema,
  goalSchema,
  mealConfirmSchema,
  mealCopySchema,
  mealDaySchema,
  mealFieldsSchema,
  mealIdParams,
  mealSchema,
  measuredMealSchema,
} from '../meals/meal-schema';
import { loadMeasurements } from '../meals/measurements';
import { loadFoods, loadMeals } from '../meals/meals';
import { newPhotoName, toGalleryPhoto } from '../photos/photos';
import { authorize } from '../plugins/authz';

interface IdParams {
  id: string;
}

const MAX_FOODS_FOUND = 20;
/** Every photo costs money at the hosted model: far more than anyone eats, far less than a loop would send. */
const PHOTO_LIMIT = { max: 60, timeWindow: '1 hour' };
const ASK_AGAIN_LIMIT = { max: 30, timeWindow: '1 hour' };
const GONE_MESSAGE = 'This meal was deleted meanwhile';
const OFF_MESSAGE = 'Meals is turned off for this account';

/**
 * The Meals app (docs/meals/spec.md, ADR 0021). A meal starts with a photo
 * and is saved at once; the models look at it in the background and the
 * owner's tabs hear about it over the event stream. It counts once its owner
 * has confirmed foods and grams; their values come from the food table.
 */
export default async function (fastify: FastifyInstance) {
  const { sql, pdp, accessEvents, mealEstimates } = fastify;
  const subject = (request: FastifyRequest) => ({ type: 'user' as const, id: (request.user as NonNullable<FastifyRequest['user']>).id });
  const useMeals = authorize('app', 'can_view', 'meals');
  const viewMeal = authorize('meal', 'can_view', { param: 'id' });
  const editMeal = authorize('meal', 'can_edit', { param: 'id' });

  const meals = (request: FastifyRequest, where: Fragment) => loadMeals(sql, where, pdp.filter(subject(request), 'can_edit', 'meal', sql`m.id`));

  async function hasMeals(request: FastifyRequest): Promise<boolean> {
    const [app] = await pdp.evaluations([{ subject: subject(request), action: { name: 'can_view' }, resource: { type: 'app', id: 'meals' } }]);
    return app?.decision ?? false;
  }

  /** Answers the meal as it is now, after telling the owner's tabs. */
  async function changed(request: FastifyRequest<{ Params: IdParams }>, reply: FastifyReply): Promise<MealDto> {
    accessEvents.notify([subject(request).id], 'meals-changed');
    const [meal] = await meals(request, sql`m.id = ${request.params.id}`);
    return meal ?? reply.notFound(GONE_MESSAGE);
  }

  // The caller's own meals of a day. An admin may open every meal, but another's do not mix into this list
  fastify.get<{ Querystring: { date: string } }>(
    '/meals',
    {
      config: { authorize: useMeals },
      schema: {
        querystring: { type: 'object', required: ['date'], properties: { date: daySchema } },
        response: { 200: mealDaySchema },
      },
    },
    async (request): Promise<MealDayDto> => {
      const { date } = request.query;
      const { id } = subject(request);
      const [goalKcal, ofDay] = await Promise.all([goalOn(id, date), meals(request, sql`m.owner_id = ${id} AND m.eaten_on = ${date}::date`)]);
      return { date, goalKcal, meals: ofDay };
    },
  );

  // A week or a month at a glance
  fastify.get<{ Querystring: { from: string; to: string } }>(
    '/meals/days',
    {
      config: { authorize: useMeals },
      schema: {
        querystring: { type: 'object', required: ['from', 'to'], properties: { from: daySchema, to: daySchema } },
        response: { 200: { type: 'array', items: daySummarySchema } },
      },
    },
    async (request, reply) => {
      const { from, to } = request.query;
      const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
      if (days < 1 || days > MAX_DAYS) return reply.badRequest(`Ask for 1 to ${MAX_DAYS} days`);
      return loadDaySummaries(sql, subject(request).id, from, to);
    },
  );

  // How far each model was off. An admin's list has everybody's weighed meals: the more there are, the more it says
  fastify.get(
    '/meals/measurements',
    { config: { authorize: useMeals }, schema: { response: { 200: { type: 'array', items: measuredMealSchema } } } },
    async request => loadMeasurements(sql, pdp.filter(subject(request), 'can_view', 'meal', sql`m.id`)),
  );

  // multipart/form-data: id, eatenAt, eatenOn, hint, then the photo
  fastify.post('/meals', { config: { authorize: useMeals, rateLimit: PHOTO_LIMIT }, schema: { response: { 201: mealSchema } } }, async (request, reply) => {
    const file = await request.file({ limits: { files: 1, fields: 4, fieldSize: MAX_HINT_LENGTH * 4 } });
    if (!file) return reply.badRequest('Send the photo as multipart/form-data');
    const fields = mealFields(file);
    const valid = request.compileValidationSchema(mealFieldsSchema);
    if (!valid(fields)) {
      file.file.resume();
      return reply.badRequest(`Invalid field ${valid.errors?.[0]?.instancePath ?? ''}: ${valid.errors?.[0]?.message ?? 'not allowed'}`);
    }
    const { id, eatenAt, eatenOn, hint } = fields as MealCreate;

    // Throws a 413 once the upload passes the size limit
    const upload = await file.toBuffer();
    let photo: Buffer;
    try {
      photo = await toGalleryPhoto(upload);
    } catch {
      return reply.unsupportedMediaType('This is not a photo the server can read');
    }

    const ownerId = subject(request).id;
    const name = newPhotoName();
    await saveMealPhoto(ownerId, name, photo);
    let isNew: boolean;
    try {
      isNew = await sql.begin(async tx => {
        const [added] = await tx`
          INSERT INTO meals (id, owner_id, eaten_at, eaten_on, hint, photo_file)
          VALUES (${id}, ${ownerId}, ${eatenAt}, ${eatenOn}, ${hint?.trim() || null}, ${name})
          ON CONFLICT (id) DO NOTHING RETURNING id
        `;
        if (!added) {
          // Sent again because the answer got lost on the way; the user may have corrected these meanwhile
          await tx`
            UPDATE meals SET eaten_at = ${eatenAt}, eaten_on = ${eatenOn}, hint = ${hint?.trim() || null}
            WHERE id = ${id} AND owner_id = ${ownerId} AND confirmed_at IS NULL
          `;
          return false;
        }
        const estimates = mealEstimates.estimators.map(({ name: estimator, model }, position) => ({ meal_id: id, estimator, position, model }));
        if (estimates.length > 0) await tx`INSERT INTO meal_estimates ${tx(estimates)}`;
        return true;
      });
    } catch (error) {
      // Nothing points to the photo of a meal that was not saved
      await deleteMealPhoto(ownerId, name);
      throw error;
    }
    if (isNew) mealEstimates.wake();
    // The meal has its photo already
    else await deleteMealPhoto(ownerId, name);
    accessEvents.notify([ownerId], 'meals-changed');
    const [meal] = await meals(request, sql`m.id = ${id} AND m.owner_id = ${ownerId}`);
    return meal ? reply.code(201).send(meal) : reply.conflict('This id belongs to another meal');
  });

  fastify.get<{ Params: IdParams }>(
    '/meals/:id',
    { config: { authorize: viewMeal }, schema: { params: mealIdParams, response: { 200: mealSchema } } },
    async (request, reply) => {
      const [meal] = await meals(request, sql`m.id = ${request.params.id}`);
      return meal ?? reply.notFound(GONE_MESSAGE);
    },
  );

  // Confirms the meal, or changes a confirmed one. The values are copied from
  // the food table here; the browser only says which food and how much
  fastify.put<{ Params: IdParams; Body: MealConfirm }>(
    '/meals/:id',
    { config: { authorize: editMeal }, schema: { params: mealIdParams, body: mealConfirmSchema, response: { 200: mealSchema } } },
    async (request, reply) => {
      const { id } = request.params;
      const { items, weighed, version, filledFrom } = request.body;
      const outcome = await sql.begin(async tx => {
        const [found] = await tx<{ version: number }[]>`SELECT version FROM meals WHERE id = ${id} FOR UPDATE`;
        if (!found) return 'gone';
        if (found.version !== version) return 'changed';
        // An item whose food left the table keeps the values it had
        const before = new Map(
          (await tx<{ food_id: number; name: string; nutrients: unknown }[]>`SELECT food_id, name, nutrients FROM meal_items WHERE meal_id = ${id}`).map(
            item => [item.food_id, item],
          ),
        );
        const ids = items.map(({ foodId }) => foodId);
        const foods = new Map(
          (await tx<{ id: number; name: string; nutrients: unknown }[]>`SELECT id, name, nutrients FROM foods WHERE id = ANY(${ids}::int[])`).map(food => [
            food.id,
            food,
          ]),
        );
        const rows = items.map((item, position) => {
          const food = before.get(item.foodId) ?? foods.get(item.foodId);
          return (
            food && {
              meal_id: id,
              position,
              food_id: item.foodId,
              name: food.name,
              grams: item.grams,
              nutrients: tx.json(food.nutrients as never),
              suggested_name: item.suggestedName ?? null,
              suggested_grams: item.suggestedGrams ?? null,
            }
          );
        });
        if (rows.some(row => !row)) return 'no-food';
        await tx`DELETE FROM meal_items WHERE meal_id = ${id}`;
        await tx`INSERT INTO meal_items ${tx(rows as NonNullable<(typeof rows)[number]>[])}`;
        // Changing it later says nothing new about which model it was started from
        await tx`
          UPDATE meals SET weighed = ${weighed}, version = version + 1, filled_from = CASE WHEN confirmed_at IS NULL THEN ${filledFrom ?? null} ELSE filled_from END,
            confirmed_at = coalesce(confirmed_at, now()), saved_at = now()
          WHERE id = ${id}
        `;
        return 'confirmed';
      });
      if (outcome === 'gone') return reply.notFound(GONE_MESSAGE);
      if (outcome === 'changed') return reply.conflict('This meal was changed on another device: go back and open it again');
      if (outcome === 'no-food') return reply.badRequest('A food of this meal is not in the food table');
      return changed(request, reply);
    },
  );

  // The same meal again, confirmed at once with the foods, weights and values it had. No model is asked
  fastify.post<{ Params: IdParams; Body: MealCopy }>(
    '/meals/:id/copies',
    { config: { authorize: editMeal }, schema: { params: mealIdParams, body: mealCopySchema, response: { 201: mealSchema } } },
    async (request, reply) => {
      const { id, eatenAt, eatenOn } = request.body;
      const ownerId = subject(request).id;
      // It adds a meal, so it needs the app itself, not only a meal from when the account still had it
      if (!(await hasMeals(request))) return reply.forbidden(OFF_MESSAGE);
      const [source] = await sql<{ photo: string; confirmed: boolean }[]>`
        SELECT photo_file AS photo, confirmed_at IS NOT NULL AS confirmed FROM meals WHERE id = ${request.params.id}
      `;
      if (!source) return reply.notFound(GONE_MESSAGE);
      if (!source.confirmed) return reply.conflict('Confirm this meal first');

      const photo = newPhotoName();
      let isNew = false;
      try {
        await copyMealPhoto(ownerId, source.photo, photo);
        isNew = await sql.begin(async tx => {
          // Held until the end: deleted halfway through, it would leave a copy without foods that counts as 0 kcal
          const [there] = await tx`SELECT 1 FROM meals WHERE id = ${request.params.id} FOR SHARE`;
          if (!there) return false;
          const [added] = await tx`
            INSERT INTO meals (id, owner_id, eaten_at, eaten_on, hint, photo_file, confirmed_at, saved_at)
            SELECT ${id}, owner_id, ${eatenAt}, ${eatenOn}, hint, ${photo}, now(), now() FROM meals WHERE id = ${request.params.id}
            ON CONFLICT (id) DO NOTHING RETURNING id
          `;
          if (!added) return false;
          // Without what a model had said: these foods are the user's choice, not a suggestion
          await tx`
            INSERT INTO meal_items (meal_id, position, food_id, name, grams, nutrients)
            SELECT ${id}, position, food_id, name, grams, nutrients FROM meal_items WHERE meal_id = ${request.params.id}
          `;
          return true;
        });
      } catch (error) {
        // Deleted on another device meanwhile, with its photo
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return reply.notFound(GONE_MESSAGE);
        throw error;
      } finally {
        // Nothing points to the copy when the meal was not saved, or was there already
        if (!isNew) await deleteMealPhoto(ownerId, photo);
      }
      if (isNew) accessEvents.notify([ownerId], 'meals-changed');
      const [meal] = await meals(request, sql`m.id = ${id} AND m.owner_id = ${ownerId}`);
      if (meal) return reply.code(201).send(meal);
      const [taken] = await sql`SELECT 1 FROM meals WHERE id = ${id}`;
      return taken ? reply.conflict('This id belongs to another meal') : reply.notFound(GONE_MESSAGE);
    },
  );

  fastify.delete<{ Params: IdParams }>('/meals/:id', { config: { authorize: editMeal }, schema: { params: mealIdParams } }, async (request, reply) => {
    const [gone] = await sql<{ ownerId: string; photo: string }[]>`
        DELETE FROM meals WHERE id = ${request.params.id} RETURNING owner_id AS "ownerId", photo_file AS photo
      `;
    if (!gone) return reply.notFound(GONE_MESSAGE);
    await deleteMealPhoto(gone.ownerId, gone.photo);
    accessEvents.notify([gone.ownerId], 'meals-changed');
    return reply.code(204).send();
  });

  // Asks the models that failed once more, and those turned on since
  fastify.post<{ Params: IdParams }>(
    '/meals/:id/estimates',
    { config: { authorize: editMeal, rateLimit: ASK_AGAIN_LIMIT }, schema: { params: mealIdParams, response: { 200: mealSchema } } },
    async (request, reply) => {
      const { id } = request.params;
      // It costs money, so it needs the app itself, not only a meal from when the account still had it
      if (!(await hasMeals(request))) return reply.forbidden(OFF_MESSAGE);
      const estimates = mealEstimates.estimators.map(({ name: estimator, model }, position) => ({ meal_id: id, estimator, position, model }));
      if (estimates.length === 0) return reply.conflict('No model is turned on: add the foods yourself');
      await sql.begin(async tx => {
        const [found] = await tx`SELECT 1 FROM meals WHERE id = ${id} FOR UPDATE`;
        if (!found) return;
        await tx`
          INSERT INTO meal_estimates ${tx(estimates)}
          ON CONFLICT (meal_id, estimator) DO UPDATE SET status = 'queued', attempts = 0, queued_at = now(), error = NULL, model = excluded.model
          WHERE meal_estimates.status = 'failed'
        `;
      });
      mealEstimates.wake();
      return changed(request, reply);
    },
  );

  fastify.get<{ Params: IdParams }>('/meals/:id/photo', { config: { authorize: viewMeal }, schema: { params: mealIdParams } }, async (request, reply) => {
    const [meal] = await sql<{ ownerId: string; photo: string }[]>`
      SELECT owner_id AS "ownerId", photo_file AS photo FROM meals WHERE id = ${request.params.id}
    `;
    if (!meal) return reply.notFound(GONE_MESSAGE);
    // A meal's photo never changes. private: no shared cache on the way may keep it
    return reply
      .header('cache-control', 'private, max-age=31536000, immutable')
      .sendFile(mealPhotoFile(meal.ownerId, meal.photo), mealsDir(), { cacheControl: false });
  });

  fastify.get<{ Querystring: { q: string } }>(
    '/meals/foods',
    {
      config: { authorize: useMeals },
      schema: {
        querystring: { type: 'object', required: ['q'], properties: { q: { type: 'string', minLength: 1, maxLength: 100 } } },
        response: { 200: { type: 'array', items: foodSchema } },
      },
    },
    async request => {
      const ids = (await foodMatcher(sql)).search(request.query.q, MAX_FOODS_FOUND);
      const foods = await loadFoods(sql, ids);
      return ids.map(id => foods.get(id)).filter(food => food !== undefined);
    },
  );

  /** The goal set last on or before this day. */
  async function goalOn(userId: string, day: string): Promise<number | null> {
    const [goal] = await sql<MealGoalDto[]>`
      SELECT kcal FROM meal_goals WHERE user_id = ${userId} AND starts_on <= ${day}::date ORDER BY starts_on DESC LIMIT 1
    `;
    return goal?.kcal ?? null;
  }

  fastify.get<{ Querystring: { date: string } }>(
    '/meals/goal',
    {
      config: { authorize: useMeals },
      schema: { querystring: { type: 'object', required: ['date'], properties: { date: daySchema } }, response: { 200: goalSchema } },
    },
    async (request): Promise<MealGoalDto> => ({ kcal: await goalOn(subject(request).id, request.query.date) }),
  );

  // From this day on; the days before keep the goal they had
  fastify.put<{ Body: MealGoalChange }>(
    '/meals/goal',
    { config: { authorize: useMeals }, schema: { body: goalChangeSchema, response: { 200: goalSchema } } },
    async (request): Promise<MealGoalDto> => {
      const { kcal, from } = request.body;
      const { id } = subject(request);
      await sql`
        INSERT INTO meal_goals (user_id, starts_on, kcal) VALUES (${id}, ${from}, ${kcal})
        ON CONFLICT (user_id, starts_on) DO UPDATE SET kcal = excluded.kcal
      `;
      accessEvents.notify([id], 'meals-changed');
      return { kcal };
    },
  );
}

function mealFields(file: MultipartFile): Partial<MealCreate> {
  const fields: Partial<MealCreate> = {};
  for (const name of ['id', 'eatenAt', 'eatenOn', 'hint'] as const) {
    const value = file.fields[name];
    if (value && !Array.isArray(value) && value.type === 'field') fields[name] = String(value.value);
  }
  return fields;
}
