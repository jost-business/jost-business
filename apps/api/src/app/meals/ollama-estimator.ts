import { request as httpRequest } from 'node:http';
import { ANSWER_SCHEMA, type EstimateAnswer, type EstimateRequest, type MealEstimator, prompt, readAnswer, UnusableAnswerError } from './estimator';

/** One to four minutes are normal on our CPUs, depending on the model; after this it hangs. */
const TIMEOUT_MS = 15 * 60 * 1000;
/** An answer is a short list; more is not one. */
const MAX_ANSWER_BYTES = 1024 * 1024;

/** The local model (ADR 0021): Ollama in a container of its own, on the CPU. */
export class OllamaEstimator implements MealEstimator {
  readonly name = 'ollama';

  constructor(
    private readonly url: string,
    readonly model: string,
  ) {}

  async estimate({ photo, hint, signal }: EstimateRequest): Promise<EstimateAnswer> {
    const body = await postJson(
      new URL('/api/chat', this.url),
      {
        model: this.model,
        stream: false,
        // Newer models think first unless told not to: minutes on our CPUs, and it counts against num_predict
        think: false,
        format: ANSWER_SCHEMA,
        // The same photo gives the same answer; the limit ends an answer that repeats itself for ever
        options: { temperature: 0, num_predict: 1000 },
        messages: [{ role: 'user', content: prompt(hint), images: [photo.toString('base64')] }],
      },
      AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    );
    const raw = (body as { message?: { content?: unknown } } | null)?.message?.content;
    if (typeof raw !== 'string') throw new UnusableAnswerError('Ollama sent no message', JSON.stringify(body).slice(0, 2000));
    return { foods: readAnswer(raw), model: this.model, raw, costUsd: null };
  }
}

/**
 * node:http instead of fetch: Ollama sends nothing, not even headers, until
 * the answer is ready, and fetch gives up after five minutes without any.
 */
function postJson(url: URL, payload: unknown, signal: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, { method: 'POST', headers: { 'content-type': 'application/json' }, signal }, response => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_ANSWER_BYTES) response.destroy(new Error('Ollama sent too much'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (response.statusCode !== 200) {
          reject(new Error(`Ollama answered ${response.statusCode}: ${text.slice(0, 300)}`));
          return;
        }
        try {
          resolve(JSON.parse(text));
        } catch {
          reject(new UnusableAnswerError('Ollama sent no JSON', text.slice(0, 2000)));
        }
      });
    });
    request.on('error', reject);
    request.end(JSON.stringify(payload));
  });
}
