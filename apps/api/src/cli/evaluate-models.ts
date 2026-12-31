/**
 * Measures models for the Meals app on meals whose foods were weighed
 * (ADR 0021), so a new model or prompt is judged by numbers. Photo, prompt
 * and food table are those of the app.
 *
 *   docker compose exec api node apps/api/src/cli/evaluate-models.js qwen3-vl:4b-instruct qwen3.5:4b
 *
 * The local models must be in Ollama's volume (DEPLOYMENT.md, "Meals").
 * `hosted` as a name asks Claude too, which costs about a cent a photo.
 * Nothing is stored: progress goes to stderr, the result to stdout. Stopped
 * early, it still sums up what it has.
 */
import './workspace-libs';
import { setTimeout as wait } from 'node:timers/promises';
import postgres from 'postgres';
import { ClaudeEstimator } from '../app/meals/claude-estimator';
import { foodMatcher } from '../app/meals/estimate-worker';
import type { MealEstimator } from '../app/meals/estimator';
import { evaluateMeal, type MealResult, summarise, toMarkdown } from '../app/meals/evaluation';
import { asModelPhoto, modelPhotoEdge } from '../app/meals/meal-photos';
import { OllamaEstimator } from '../app/meals/ollama-estimator';
import { REFERENCE_MEALS } from '../app/meals/reference-meals';

const OLLAMA_URL = process.env['OLLAMA_URL'] ?? 'http://localhost:11434';
/** Before asking again when the model's server is away: Ollama restarts within seconds. */
const RETRY_MS = 30_000;
const MAX_TRIES = 4;

function estimatorFor(name: string): MealEstimator {
  if (name !== 'hosted') return new OllamaEstimator(OLLAMA_URL, name);
  const key = process.env['ANTHROPIC_API_KEY'];
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  return ClaudeEstimator.withKey(key);
}

/** A model that is missing shows now, not after an hour with the first one. */
async function checkIsThere(name: string): Promise<void> {
  if (name === 'hosted') return;
  const response = await fetch(new URL('/api/show', OLLAMA_URL), { method: 'POST', body: JSON.stringify({ model: name }) });
  if (!response.ok) throw new Error(`Ollama does not have ${name} (${response.status})`);
}

async function main(): Promise<void> {
  const names = [...new Set(process.argv.slice(2))];
  if (names.length === 0 || names.some(name => name.startsWith('-'))) {
    console.error('Usage: evaluate-models <model> [<model> ...]   (a model in Ollama, or "hosted")');
    process.exit(1);
  }
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL is not set');
  const estimators = names.map(estimatorFor);
  await Promise.all(names.map(checkIsThere));

  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());
  process.once('SIGTERM', () => stop.abort());

  const sql = postgres(url);
  try {
    const matcher = await foodMatcher(sql);
    const foods = await sql<{ id: number; kcal: number | null }[]>`SELECT id, (nutrients->>'kcal')::float8 AS kcal FROM foods WHERE current`;
    if (foods.length === 0) throw new Error('The food table is empty: run import-foods first');
    const kcalOf = new Map(foods.map(({ id, kcal }) => [id, kcal]));

    // All photos first: a missing one shows now and not after an hour
    const edge = modelPhotoEdge();
    const photos = await Promise.all(
      REFERENCE_MEALS.map(async ({ photo }) => {
        const response = await fetch(photo, { signal: stop.signal });
        if (!response.ok) throw new Error(`${photo} answered ${response.status}`);
        return asModelPhoto(Buffer.from(await response.arrayBuffer()), edge);
      }),
    );

    const results: MealResult[] = [];
    const ask = async (estimator: MealEstimator, index: number): Promise<MealResult> => {
      for (let tries = 1; ; tries++) {
        try {
          return await evaluateMeal(estimator, REFERENCE_MEALS[index], photos[index], matcher, kcalOf, stop.signal);
        } catch (error) {
          if (stop.signal.aborted || tries === MAX_TRIES) throw error;
          console.error(`${estimator.model} could not be asked, trying again: ${error instanceof Error ? error.message : error}`);
          await wait(RETRY_MS, undefined, { signal: stop.signal });
        }
      }
    };
    try {
      // One model after the other: Ollama keeps only one in memory, and loading takes long
      for (const estimator of estimators) {
        for (const [index, meal] of REFERENCE_MEALS.entries()) {
          const result = await ask(estimator, index);
          results.push(result);
          const said = result.said ? `${Math.round(result.said.kcal)} kcal (${result.said.foods})` : `no answer: ${result.error}`;
          console.error(
            `${estimator.model}${result.answeredBy === estimator.model ? '' : ` (answered by ${result.answeredBy})`} ${index + 1}/${REFERENCE_MEALS.length}, ${Math.round(result.durationMs / 1000)} s, ${meal.id}: ${said}; weighed ${meal.kcal} kcal (${meal.foods})`,
          );
        }
      }
    } finally {
      const missing = REFERENCE_MEALS.length * estimators.length - results.length;
      console.log(
        `${missing > 0 ? `INCOMPLETE, ${missing} photos were not asked about. ` : ''}${REFERENCE_MEALS.length} meals, photos of ${edge} px\n\n${toMarkdown(summarise(REFERENCE_MEALS, results))}`,
      );
    }
  } finally {
    await sql.end();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
