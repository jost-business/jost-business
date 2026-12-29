import { mkdir } from 'node:fs/promises';
import fp from 'fastify-plugin';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { ESTIMATOR_NAMES, type EstimatorName } from '@jost/models';
import { ClaudeEstimator } from '../meals/claude-estimator';
import { EstimateWorker, recoverEstimates } from '../meals/estimate-worker';
import type { MealEstimator } from '../meals/estimator';
import { mealsDir } from '../meals/meal-photos';
import { OllamaEstimator } from '../meals/ollama-estimator';

export interface MealEstimates {
  /** The models that look at a new photo, the one that fills the check page first. */
  readonly estimators: readonly Pick<MealEstimator, 'name' | 'model'>[];
  /** New photos are waiting (after they are committed). */
  wake(): void;
}

declare module 'fastify' {
  interface FastifyInstance {
    mealEstimates: MealEstimates;
  }
}

export interface MealsOptions {
  /** Tests bring their own; the site reads its settings. */
  estimators?: readonly MealEstimator[];
}

/**
 * The background work of the Meals app (ADR 0021): one worker per model that
 * is turned on. The settings: MEAL_ESTIMATORS ("hosted,ollama"),
 * ANTHROPIC_API_KEY, OLLAMA_URL and OLLAMA_MODEL.
 */
export default fp(
  async function (fastify: FastifyInstance, options: MealsOptions) {
    await mkdir(mealsDir(), { recursive: true });
    const estimators = options.estimators ?? estimatorsFrom(process.env, fastify.log);
    await recoverEstimates(fastify.sql, estimators);

    const workers = estimators.map(
      estimator =>
        new EstimateWorker({
          sql: fastify.sql,
          estimator,
          log: fastify.log,
          changed: ownerId => fastify.accessEvents.notify([ownerId], 'meals-changed'),
        }),
    );
    const wake = () => workers.forEach(worker => worker.wake());
    fastify.decorate('mealEstimates', { estimators, wake });
    fastify.addHook('onReady', async () => wake());
    // Registered after the database, so closed before it: the workers can still put their photos back
    fastify.addHook('onClose', async () => {
      await Promise.all(workers.map(worker => worker.stop()));
    });
  },
  // migrations: the leftovers are looked up at once; learn: brings reply.sendFile
  { name: 'meals', dependencies: ['db', 'migrations', 'access-events', 'learn'] },
);

/**
 * The models the settings turn on, in their order. One that cannot work is
 * left out with a warning rather than keeping the whole site from starting.
 */
export function estimatorsFrom(env: Record<string, string | undefined>, log: Pick<FastifyBaseLogger, 'warn'>): MealEstimator[] {
  const names = (env['MEAL_ESTIMATORS'] ?? '')
    .split(',')
    .map(name => name.trim())
    .filter(Boolean);
  const make: Record<EstimatorName, () => MealEstimator | undefined> = {
    hosted: () => {
      const key = env['ANTHROPIC_API_KEY'];
      return key ? ClaudeEstimator.withKey(key) : undefined;
    },
    ollama: () => {
      const url = env['OLLAMA_URL'];
      return url ? new OllamaEstimator(url, env['OLLAMA_MODEL'] ?? 'qwen3-vl:4b-instruct') : undefined;
    },
  };
  return [...new Set(names)].flatMap(name => {
    if (!(ESTIMATOR_NAMES as readonly string[]).includes(name)) {
      log.warn(`MEAL_ESTIMATORS names "${name}", which does not exist (${ESTIMATOR_NAMES.join(', ')})`);
      return [];
    }
    const estimator = make[name as EstimatorName]();
    if (!estimator) log.warn(`Meals are not estimated by "${name}": ${name === 'hosted' ? 'ANTHROPIC_API_KEY' : 'OLLAMA_URL'} is not set`);
    return estimator ?? [];
  });
}
