import Anthropic from '@anthropic-ai/sdk';
import { ANSWER_SCHEMA, type EstimateAnswer, type EstimateRequest, type MealEstimator, prompt, readAnswer, UnusableAnswerError } from './estimator';

const MODEL = 'claude-opus-5-6';
/** US dollars per million tokens (December 2026). A model not listed has an unknown cost, not a wrong one. */
const PRICES: Record<string, { input: number; output: number }> = { [MODEL]: { input: 4, output: 20 } };

/** The hosted model (ADR 0021): Claude, through the official SDK. Sends the photo and the hint, nothing about the user. */
export class ClaudeEstimator implements MealEstimator {
  readonly name = 'hosted';
  readonly model = MODEL;
  readonly #client: Pick<Anthropic, 'beta'>;

  constructor(client: Pick<Anthropic, 'beta'>) {
    this.#client = client;
  }

  /** With the key the API was started with. The SDK itself tries again twice when Claude is busy or away. */
  static withKey(apiKey: string): ClaudeEstimator {
    return new ClaudeEstimator(new Anthropic({ apiKey, timeout: 2 * 60 * 1000 }));
  }

  async estimate({ photo, hint, signal }: EstimateRequest): Promise<EstimateAnswer> {
    const message = await this.#client.beta.messages.create(
      {
        model: MODEL,
        // Its thinking counts too; the answer itself is a few hundred tokens
        max_tokens: 16_000,
        // Should Claude's safety check refuse a photo by mistake, the provider asks another of its models
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: ANSWER_SCHEMA } },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: photo.toString('base64') } },
              { type: 'text', text: prompt(hint) },
            ],
          },
        ],
      },
      { signal },
    );
    const raw = message.content.map(block => (block.type === 'text' ? block.text : '')).join('');
    const price = PRICES[message.model];
    const costUsd = price ? (message.usage.input_tokens * price.input + message.usage.output_tokens * price.output) / 1_000_000 : null;
    // A refusal or a cut-off answer comes as a success too
    if (message.stop_reason !== 'end_turn') throw new UnusableAnswerError(`Claude stopped with ${message.stop_reason}`, raw, costUsd);
    try {
      return { foods: readAnswer(raw), model: message.model, raw, costUsd };
    } catch (error) {
      // Paid for all the same
      if (error instanceof UnusableAnswerError) throw new UnusableAnswerError(error.message, raw, costUsd);
      throw error;
    }
  }
}
