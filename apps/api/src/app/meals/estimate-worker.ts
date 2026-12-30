import type { FastifyBaseLogger } from 'fastify';
import type postgres from 'postgres';
import { type EstimatedFood, type MealEstimator, PROMPT_VERSION, UnusableAnswerError } from './estimator';
import { FoodMatcher, type MatchableFood } from './food-match';
import { modelPhotoEdge, toModelPhoto } from './meal-photos';

/** A photo that takes the API down with it must not do so for ever. */
const MAX_ATTEMPTS = 3;
/** Before trying again when the database could not be reached. */
const RETRY_MS = 30_000;

/** How an estimate's foods are stored: the table's foods by id, so names and values are never copied. */
export interface StoredEstimatedFood extends EstimatedFood {
  foodId: number | null;
  alternativeIds: number[];
  /**
   * What the user chose for this name before, when it is another food. Beside
   * `foodId`, not in its place: comparing the models must not credit them with it.
   */
  rememberedId?: number;
}

interface Job {
  id: string;
  mealId: string;
  ownerId: string;
  photo: string;
  hint: string | null;
  photoEdge: number;
}

export interface WorkerOptions {
  sql: postgres.Sql;
  estimator: MealEstimator;
  log: FastifyBaseLogger;
  /** Called after an estimate of one of this account's meals changed. */
  changed(ownerId: string): void;
}

/**
 * Works through the photos waiting for one model, one after the other. Each
 * model has a worker of its own, so the quick one never waits for the slow
 * one. The queue is the meal_estimates table: a restart loses nothing.
 *
 * It sleeps until woken by a new photo; nothing asks the database "anything
 * new?" every few seconds.
 */
export class EstimateWorker {
  readonly #options: WorkerOptions;
  readonly #stop = new AbortController();
  #woken = false;
  #running: Promise<void> | undefined;
  #retry: NodeJS.Timeout | undefined;
  /** Writes the last answer. Kept until it is written: it took minutes or cost money. */
  #unsaved: (() => Promise<void>) | undefined;
  /** The database failed in the middle of something. */
  #interrupted = false;

  constructor(options: WorkerOptions) {
    this.#options = options;
  }

  /** There may be something to do. Safe to call at any time. */
  wake(): void {
    this.#woken = true;
    if (this.#running || this.#stop.signal.aborted) return;
    clearTimeout(this.#retry);
    this.#running = this.#work().finally(() => {
      this.#running = undefined;
    });
  }

  /** Stops the model; its photo goes back into the queue. */
  async stop(): Promise<void> {
    this.#stop.abort();
    clearTimeout(this.#retry);
    await this.#running;
  }

  async #work(): Promise<void> {
    try {
      if (this.#interrupted) await this.#pickUp();
      // Woken again while the last photo was being looked for: look once more
      while (this.#woken && !this.#stop.signal.aborted) {
        this.#woken = false;
        for (let job = await this.#claim(); job; job = this.#stop.signal.aborted ? undefined : await this.#claim()) await this.#estimate(job);
      }
    } catch (error) {
      if (this.#stop.signal.aborted) return;
      this.#interrupted = true;
      this.#options.log.error({ err: error, estimator: this.#options.estimator.name }, 'The meal estimates stopped, trying again soon');
      this.#retry = setTimeout(() => this.wake(), RETRY_MS);
      // Nobody waits for it when the process ends
      this.#retry.unref();
    }
  }

  /** After the database was away: writes the answer it missed, and queues what it left as running. */
  async #pickUp(): Promise<void> {
    if (this.#unsaved) await this.#save(this.#unsaved);
    const { sql, estimator, changed } = this.#options;
    // This worker is the only one of its model and is working on nothing now
    const left = await sql<{ ownerId: string }[]>`
      UPDATE meal_estimates e SET status = CASE WHEN attempts < ${MAX_ATTEMPTS} THEN 'queued' ELSE 'failed' END,
        error = CASE WHEN attempts >= ${MAX_ATTEMPTS} THEN 'The database was away each time' END
      FROM meals m
      WHERE m.id = e.meal_id AND e.estimator = ${estimator.name} AND e.status = 'running'
      RETURNING m.owner_id AS "ownerId"
    `;
    for (const { ownerId } of left) changed(ownerId);
    this.#interrupted = false;
    this.#woken = true;
  }

  async #save(write: () => Promise<void>): Promise<void> {
    this.#unsaved = write;
    await write();
    this.#unsaved = undefined;
  }

  /**
   * Takes the oldest waiting photo and notes how the model is asked: an
   * estimate without that note never got to a model. SKIP LOCKED: a second API
   * process would take the next one, not the same.
   */
  async #claim(): Promise<Job | undefined> {
    const { sql, estimator, changed } = this.#options;
    const [job] = await sql<Job[]>`
      UPDATE meal_estimates e SET status = 'running', attempts = attempts + 1, prompt_version = ${PROMPT_VERSION}, photo_edge = ${modelPhotoEdge()}
      FROM meals m
      WHERE m.id = e.meal_id AND e.id = (
        SELECT id FROM meal_estimates WHERE estimator = ${estimator.name} AND status = 'queued'
        ORDER BY queued_at LIMIT 1 FOR UPDATE SKIP LOCKED
      )
      RETURNING e.id, m.id AS "mealId", m.owner_id AS "ownerId", m.photo_file AS photo, m.hint, e.photo_edge AS "photoEdge"
    `;
    if (job) changed(job.ownerId);
    return job;
  }

  async #estimate(job: Job): Promise<void> {
    const { sql, estimator, log, changed } = this.#options;
    const started = performance.now();
    const took = () => Math.round(performance.now() - started);
    let write: () => Promise<void>;
    try {
      const photo = await toModelPhoto(job.ownerId, job.photo, job.photoEdge);
      const answer = await estimator.estimate({ photo, hint: job.hint, signal: this.#stop.signal });
      const durationMs = took();
      write = async () => {
        try {
          const foods = await matchFoods(sql, job.ownerId, answer.foods);
          await sql`
            UPDATE meal_estimates SET status = 'done', model = ${answer.model}, duration_ms = ${durationMs},
              cost_usd = ${answer.costUsd}, raw_answer = ${answer.raw}, foods = ${sql.json(foods as never)}, error = NULL
            WHERE id = ${job.id}
          `;
        } catch (error) {
          if (!isRefused(error)) throw error;
          log.warn({ err: error, estimator: estimator.name, mealId: job.mealId }, 'An answer could not be stored');
          await this.#fail(job, durationMs, new UnusableAnswerError('The answer could not be stored', null, answer.costUsd));
        }
      };
    } catch (error) {
      if (this.#stop.signal.aborted) {
        // Not the photo's fault: it does not count as an attempt
        await sql`UPDATE meal_estimates SET status = 'queued', attempts = attempts - 1 WHERE id = ${job.id}`;
        return;
      }
      log.warn({ err: error, estimator: estimator.name, mealId: job.mealId }, 'A meal could not be estimated');
      const durationMs = took();
      write = () => this.#fail(job, durationMs, error);
    }
    await this.#save(async () => {
      await write();
      changed(job.ownerId);
    });
  }

  async #fail(job: Job, durationMs: number, error: unknown): Promise<void> {
    const unusable = error instanceof UnusableAnswerError ? error : null;
    await this.#options.sql`
      UPDATE meal_estimates SET status = 'failed', duration_ms = ${durationMs},
        cost_usd = ${unusable?.costUsd ?? null}, raw_answer = ${unusable?.raw ?? null}, foods = '[]',
        error = ${(error instanceof Error ? error.message : String(error)).slice(0, 500)}
      WHERE id = ${job.id}
    `;
  }
}

/** Postgres is there and does not take the values (class 22, such as a zero character): trying again changes nothing. */
function isRefused(error: unknown): boolean {
  return String((error as { code?: unknown } | null)?.code).startsWith('22');
}

/**
 * At start: photos this process was working on when it ended wait again, and
 * those of a model that is turned off fail, or they would be "Estimating" for
 * ever. Right for the one API process this site runs; with several, one
 * would have to know which of the others are alive.
 */
export async function recoverEstimates(sql: postgres.Sql, estimators: readonly MealEstimator[]): Promise<void> {
  const names = estimators.map(({ name }) => name as string);
  await sql`
    UPDATE meal_estimates SET
      status = CASE WHEN attempts < ${MAX_ATTEMPTS} AND estimator = ANY(${names}::text[]) THEN 'queued' ELSE 'failed' END,
      error = CASE
        WHEN NOT estimator = ANY(${names}::text[]) THEN 'This model is turned off'
        WHEN attempts >= ${MAX_ATTEMPTS} THEN 'The API stopped each time while working on it'
      END
    WHERE status = 'running' OR (status = 'queued' AND NOT estimator = ANY(${names}::text[]))
  `;
}

/** Read afresh for each use: 1,200 short rows, and an import then works without a restart. */
export async function foodMatcher(sql: postgres.Sql): Promise<FoodMatcher> {
  return new FoodMatcher(
    await sql<MatchableFood[]>`SELECT id, name, synonyms, category, (nutrients->>'kcal')::float8 AS kcal FROM foods WHERE current ORDER BY id`,
  );
}

async function matchFoods(sql: postgres.Sql, ownerId: string, foods: readonly EstimatedFood[]): Promise<StoredEstimatedFood[]> {
  const [matcher, chosen] = await Promise.all([foodMatcher(sql), chosenBefore(sql, ownerId, foods)]);
  return foods.map(food => {
    const match = matcher.match(food.name);
    const rememberedId = chosen.get(food.name.toLowerCase());
    return { ...food, ...match, ...(rememberedId !== undefined && rememberedId !== match.foodId && { rememberedId }) };
  });
}

/** What this user last had on the plate when a model used these words. Their own meals only: others eat other things. */
async function chosenBefore(sql: postgres.Sql, ownerId: string, foods: readonly EstimatedFood[]): Promise<Map<string, number>> {
  const names = foods.map(({ name }) => name.toLowerCase());
  const rows = await sql<{ name: string; foodId: number }[]>`
    SELECT DISTINCT ON (lower(i.suggested_name)) lower(i.suggested_name) AS name, i.food_id AS "foodId"
    FROM meal_items i JOIN meals m ON m.id = i.meal_id JOIN foods f ON f.id = i.food_id AND f.current
    WHERE m.owner_id = ${ownerId} AND lower(i.suggested_name) = ANY(${names}::text[])
    ORDER BY lower(i.suggested_name), m.saved_at DESC, m.id, i.position
  `;
  return new Map(rows.map(({ name, foodId }) => [name, foodId]));
}
