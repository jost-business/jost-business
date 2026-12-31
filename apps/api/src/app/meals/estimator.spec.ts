import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ClaudeEstimator } from './claude-estimator';
import { ANSWER_SCHEMA, prompt, readAnswer, UnusableAnswerError } from './estimator';
import { OllamaEstimator } from './ollama-estimator';
import { estimatorsFrom } from '../plugins/meals';

const RICE = '{"foods":[{"name":"rice, cooked","grams":180}]}';
const request = (hint: string | null = null) => ({ photo: Buffer.from('a photo'), hint, signal: new AbortController().signal });

describe('readAnswer', () => {
  it('adds up the same food, rounds, and leaves out what weighs nothing', () => {
    const raw = JSON.stringify({
      foods: [
        { name: ' Rice,\ncooked ', grams: 100.4 },
        { name: 'rice, cooked', grams: 50 },
        { name: 'salt', grams: 0 },
        { name: 'soup', grams: 99_999 },
      ],
    });
    expect(readAnswer(raw)).toEqual([
      { name: 'Rice, cooked', grams: 150 },
      { name: 'soup', grams: 5000 },
    ]);
  });

  it.each(['I see rice', '{}', 'null', '{"foods":[{"name":"rice"}]}', '{"foods":[null]}', '{"foods":[]}'])('refuses %s and keeps it', raw => {
    expect(() => readAnswer(raw)).toThrow(UnusableAnswerError);
    try {
      readAnswer(raw);
    } catch (error) {
      expect((error as UnusableAnswerError).raw).toBe(raw);
    }
  });
});

it('the prompt holds the note only when there is one', () => {
  expect(prompt(null)).not.toContain('<note>');
  expect(prompt('400 g cauliflower')).toContain('<note>400 g cauliflower</note>');
});

describe('ClaudeEstimator', () => {
  const answering = (message: object) => {
    const create = vi.fn().mockResolvedValue({
      model: 'claude-opus-5-6',
      stop_reason: 'end_turn',
      content: [
        { type: 'thinking', thinking: '' },
        { type: 'text', text: RICE },
      ],
      usage: { input_tokens: 1000, output_tokens: 500 },
      ...message,
    });
    return { create, estimator: new ClaudeEstimator({ beta: { messages: { create } } } as never) };
  };

  it('sends the photo and the note and nothing else, and counts the cost', async () => {
    const { create, estimator } = answering({});
    const answer = await estimator.estimate(request('with oil'));

    expect(answer).toEqual({ foods: [{ name: 'rice, cooked', grams: 180 }], model: 'claude-opus-5-6', raw: RICE, costUsd: 0.014 });
    expect(create.mock.calls[0][0]).toMatchObject({
      model: 'claude-opus-5-6',
      output_config: { format: { type: 'json_schema', schema: ANSWER_SCHEMA } },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: Buffer.from('a photo').toString('base64') } },
            { type: 'text', text: prompt('with oil') },
          ],
        },
      ],
    });
  });

  it('does not use an answer Claude did not finish, though it cost something', async () => {
    const { estimator } = answering({ stop_reason: 'refusal', content: [] });
    await expect(estimator.estimate(request())).rejects.toMatchObject({ message: 'Claude stopped with refusal', costUsd: 0.014 });
  });

  it('names the model that stood in, whose price it does not know', async () => {
    const { estimator } = answering({ model: 'claude-other' });
    expect(await estimator.estimate(request())).toMatchObject({ model: 'claude-other', costUsd: null });
  });
});

describe('OllamaEstimator', () => {
  let server: Server;
  let url: string;
  let answer: { status: number; body: string };
  let received: { path?: string; body?: Record<string, unknown> };

  beforeAll(async () => {
    server = createServer((incoming, outgoing) => {
      const chunks: Buffer[] = [];
      incoming.on('data', chunk => chunks.push(chunk));
      incoming.on('end', () => {
        received = { path: incoming.url, body: JSON.parse(Buffer.concat(chunks).toString()) };
        if (answer.status === 0) return; // never answers
        outgoing.writeHead(answer.status, { 'content-type': 'application/json' }).end(answer.body);
      });
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it('asks the local model with the same prompt and an answer format', async () => {
    answer = { status: 200, body: JSON.stringify({ message: { content: RICE } }) };
    expect(await new OllamaEstimator(url, 'small-model').estimate(request('with oil'))).toEqual({
      foods: [{ name: 'rice, cooked', grams: 180 }],
      model: 'small-model',
      raw: RICE,
      costUsd: null,
    });
    expect(received.path).toBe('/api/chat');
    expect(received.body).toMatchObject({
      model: 'small-model',
      stream: false,
      think: false,
      format: ANSWER_SCHEMA,
      messages: [{ role: 'user', content: prompt('with oil'), images: [Buffer.from('a photo').toString('base64')] }],
    });
  });

  it('says what went wrong', async () => {
    answer = { status: 404, body: '{"error":"model not found"}' };
    await expect(new OllamaEstimator(url, 'x').estimate(request())).rejects.toThrow('Ollama answered 404: {"error":"model not found"}');
    answer = { status: 200, body: '{}' };
    await expect(new OllamaEstimator(url, 'x').estimate(request())).rejects.toThrow('Ollama sent no message');
    await expect(new OllamaEstimator('http://127.0.0.1:1', 'x').estimate(request())).rejects.toThrow('ECONNREFUSED');
  });

  it('gives up at once when the API stops', async () => {
    answer = { status: 0, body: '' };
    const stop = new AbortController();
    const estimate = new OllamaEstimator(url, 'x').estimate({ ...request(), signal: stop.signal });
    setTimeout(() => stop.abort(), 50);
    await expect(estimate).rejects.toThrow();
  });
});

describe('MEAL_ESTIMATORS', () => {
  const all = { ANTHROPIC_API_KEY: 'not-a-key', OLLAMA_URL: 'http://ollama:11434' };
  const names = (env: Record<string, string>, warn = vi.fn()) => estimatorsFrom(env, { warn }).map(({ name }) => name);

  it('turns models on in its order, none without it', () => {
    expect(names({ ...all, MEAL_ESTIMATORS: 'hosted, ollama' })).toEqual(['hosted', 'ollama']);
    expect(names({ ...all, MEAL_ESTIMATORS: 'ollama,hosted,ollama' })).toEqual(['ollama', 'hosted']);
    expect(names({ ...all, MEAL_ESTIMATORS: 'hosted' })).toEqual(['hosted']);
    expect(names(all)).toEqual([]);
  });

  it('leaves out one that cannot work or does not exist, and says so', () => {
    const warn = vi.fn();
    expect(names({ MEAL_ESTIMATORS: 'hosted,ollama,toString', OLLAMA_URL: all.OLLAMA_URL }, warn)).toEqual(['ollama']);
    expect(warn.mock.calls.flat()).toEqual([
      expect.stringContaining('ANTHROPIC_API_KEY is not set'),
      expect.stringContaining('"toString", which does not exist'),
    ]);
  });
});
