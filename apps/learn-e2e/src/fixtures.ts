import { test as base, type Page, type Route } from '@playwright/test';
import type {
  EvaluationsRequest,
  EvaluationsResponse,
  LearnCardDto,
  LearnCardPatch,
  LearnLabelDto,
  LearnLabelInput,
  LearnLanguage,
  LearnQueueCardDto,
  LearnSourceCardLabelsRequest,
  LearnSourceDto,
  LearnCardCreate,
  LearnWishCreate,
  LearnWishDto,
  NewLearnCard,
  SessionDto,
} from '@jost/models';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const at = (offset: number) => new Date(Date.now() + offset).toISOString();

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

/** A mono 16-bit WAV: silence with a tone in the middle, so the waveform has something to show. */
export function wav(seconds: number, sampleRate = 8000): Buffer {
  const samples = Math.round(seconds * sampleRate);
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index++) {
    const loud = index > samples / 3 && index < (2 * samples) / 3;
    buffer.writeInt16LE(loud ? Math.round(Math.sin(index / 4) * 12_000) : 0, 44 + index * 2);
  }
  return buffer;
}

/** Its card count and labels come from its cards, as in the API (ADR 0010). */
/** A recording, named on the page by when it was made: by default 12 Dec 2026, 10:00 in local time. */
export function source(id: string, createdAt = new Date(2026, 11, 12, 10, 0)): LearnSourceDto {
  return { id, language: 'darija', durationMs: 3000, createdAt: createdAt.toISOString(), doneAt: null, cardCount: 0, labelIds: [] };
}

export function queueCard(id: string, front: string, back: string, sourceId = 's0', labelIds: number[] = []): LearnQueueCardDto {
  return {
    ...card(id, { sourceId, startMs: 0, endMs: 900, front, back, labelIds }),
    nextDue: { again: at(MINUTE), hard: at(6 * MINUTE), good: at(10 * MINUTE), easy: at(4 * DAY) },
  };
}

function card(id: string, input: NewLearnCard): LearnCardDto {
  return {
    id,
    language: 'darija',
    front: input.front,
    back: input.back,
    usage: input.usage ?? null,
    example: input.example ?? null,
    sourceId: input.sourceId,
    startMs: input.startMs,
    endMs: input.endMs,
    clip: `${id}-1.m4a`,
    due: at(0),
    status: 'new',
    reps: 0,
    lapses: 0,
    lastReviewAt: null,
    createdAt: at(0),
    labelIds: input.labelIds ?? [],
  };
}

/**
 * The learn API, kept in memory for one test: what the app saves, it reads
 * back. Tests set the queue and look at what was sent.
 */
export class FakeLearnApi {
  sources: LearnSourceDto[] = [];
  cards: LearnCardDto[] = [];
  /** The cards due now. */
  queue: LearnQueueCardDto[] = [];
  /** Cards not due; a practice round takes them too. */
  notDue: LearnQueueCardDto[] = [];
  labels: LearnLabelDto[] = [
    { id: 3, name: 'Food & drink', color: 'sand' },
    { id: 2, name: 'Shopping & souk', color: 'coral' },
  ];
  /** The sets the account may choose, and the one it chose. */
  languages: LearnLanguage[] = ['darija'];
  chosen: LearnLanguage = 'darija';
  /** The sets the account learns, chosen on the settings page (ADR 0019). */
  learns: LearnLanguage[] = ['darija'];
  /** The sets the app asked for lists of, in order (/learn/sets/:language/...). */
  readonly askedSets: string[] = [];
  readonly ratings: { id: string; rating: number }[] = [];
  readonly newCards: NewLearnCard[] = [];
  /** Open word wishes of the chosen set (ADR 0014), and those the account may record in any set. */
  wishes: LearnWishDto[] = [];
  toRecord: LearnWishDto[] = [];
  /** Takes saved as cards: the word as written and how many bytes the recording had. */
  readonly recordings: { wishId: string; front: string; bytes: number }[] = [];

  /** Every card wherever the test put it. */
  allCards(): LearnCardDto[] {
    return [...this.cards, ...this.queue, ...this.notDue];
  }

  /** Every card in the order of its word, like GET /words. */
  private words() {
    return [...this.allCards()].sort((a, b) => a.front.toLowerCase().localeCompare(b.front.toLowerCase()));
  }

  /** A recording as the API sends it: counting its cards and with the labels any of them has. */
  private sourceDto(known: LearnSourceDto): LearnSourceDto {
    const cards = this.allCards().filter(card => card.sourceId === known.id);
    return { ...known, cardCount: cards.length, labelIds: [...new Set(cards.flatMap(card => card.labelIds))].sort((a, b) => a - b) };
  }

  /** Changes a card wherever it is kept. */
  private changeCard(id: string, change: (card: LearnCardDto) => LearnCardDto): void {
    this.cards = this.cards.map(known => (known.id === id ? change(known) : known));
    this.queue = this.queue.map(known => (known.id === id ? { ...known, ...change(known) } : known));
    this.notDue = this.notDue.map(known => (known.id === id ? { ...known, ...change(known) } : known));
  }

  async attach(page: Page): Promise<void> {
    await page.route('**/api/learn/**', route => this.answer(route));
  }

  private async answer(route: Route): Promise<void> {
    const request = route.request();
    const method = request.method();
    // One set of cards for all languages; the set asked for is noted
    const set = /^\/api\/learn\/sets\/([a-z]+)\//.exec(new URL(request.url()).pathname);
    if (set) this.askedSets.push(set[1]);
    const path = new URL(request.url()).pathname.replace(/^\/api\/learn/, '').replace(/^\/sets\/[a-z]+/, '');

    // Like the API: the cards with any of the labels
    const labels = new URL(request.url()).searchParams.get('labels')?.split(',').map(Number);
    const labelled = (cards: LearnQueueCardDto[]) => (labels ? cards.filter(card => card.labelIds.some(id => labels.includes(id))) : cards);

    if (method === 'GET' && path === '/wishes') return route.fulfill({ json: this.wishes });
    if (method === 'GET' && path === '/wishes/to-record') return route.fulfill({ json: this.toRecord });
    if (method === 'POST' && path === '/wishes') {
      const input = request.postDataJSON() as LearnWishCreate;
      const wish: LearnWishDto = {
        id: `w${this.wishes.length + 1}`,
        language: this.chosen,
        meaning: input.meaning,
        front: input.front ?? null,
        usage: input.usage ?? null,
        example: input.example ?? null,
        labelIds: input.labelIds ?? [],
        wishedBy: 'Me',
        createdAt: at(0),
        canWithdraw: true,
      };
      this.wishes.push(wish);
      return route.fulfill({ status: 201, json: wish });
    }
    const wishCard = /^\/wishes\/([^/]+)\/card$/.exec(path);
    if (method === 'POST' && wishCard) {
      const body = request.postDataBuffer() ?? Buffer.alloc(0);
      // The text fields come first in the multipart body
      const front = /name="front"\r\n\r\n([^\r]*)\r\n/.exec(body.toString('latin1'))?.[1] ?? '';
      const wish = this.toRecord.find(known => known.id === wishCard[1]);
      if (!wish) return route.fulfill({ status: 404, json: { message: 'No such wish' } });
      this.recordings.push({ wishId: wish.id, front, bytes: body.length });
      this.toRecord = this.toRecord.filter(known => known.id !== wish.id);
      return route.fulfill({ status: 201, json: { cardId: `c-${wish.id}`, front, back: wish.meaning, durationMs: 800 } });
    }

    if (method === 'GET' && path === '/review-queue') return route.fulfill({ json: { cards: labelled(this.queue) } });
    if (method === 'GET' && path === '/practice') return route.fulfill({ json: { cards: labelled([...this.queue, ...this.notDue]).slice(0, 20) } });
    // Shuffled by the API; here in a fixed order, so the tests know what comes
    if (method === 'GET' && path === '/browse') return route.fulfill({ json: { cards: labelled([...this.queue, ...this.notDue]) } });
    if (method === 'GET' && path === '/words') return route.fulfill({ json: { words: this.words() } });
    if (method === 'GET' && path === '/labels') return route.fulfill({ json: this.labels });
    // Every label counts as used in every language here
    const languages = () => ({ chosen: this.chosen, languages: this.languages, learns: this.learns, labelIds: this.labels.map(label => label.id) });
    if (method === 'GET' && path === '/languages') return route.fulfill({ json: languages() });
    const chosen = /^\/language\/([a-z]+)$/.exec(path);
    if (method === 'PUT' && chosen) {
      if (!this.languages.includes(chosen[1] as LearnLanguage)) return route.fulfill({ status: 404, json: { message: 'Not found' } });
      this.chosen = chosen[1] as LearnLanguage;
      return route.fulfill({ json: languages() });
    }
    // Joining or leaving a set (ADR 0019); the set is in `set`, the path is what is left
    if (set && path === '/membership' && (method === 'PUT' || method === 'DELETE')) {
      const language = set[1] as LearnLanguage;
      if (method === 'PUT') {
        if (!this.learns.includes(language)) this.learns = [...this.learns, language];
        if (!this.languages.includes(language)) this.languages = [...this.languages, language];
      } else if (this.learns.includes(language)) {
        if (this.learns.length === 1) return route.fulfill({ status: 409, json: { message: 'Keep at least one language' } });
        this.learns = this.learns.filter(known => known !== language);
        this.languages = this.languages.filter(known => known !== language);
        if (this.chosen === language) this.chosen = this.learns[0];
      }
      return route.fulfill({ json: languages() });
    }
    if (method === 'POST' && path === '/labels') {
      const input = request.postDataJSON() as LearnLabelInput;
      if (this.labels.some(label => label.name.toLowerCase() === input.name.toLowerCase())) {
        return route.fulfill({ status: 409, json: { message: 'There is a label with this name already' } });
      }
      const label = { id: Math.max(0, ...this.labels.map(known => known.id)) + 1, ...input };
      this.labels = [...this.labels, label].sort((a, b) => a.name.localeCompare(b.name));
      return route.fulfill({ status: 201, json: label });
    }
    const cardLabels = /^\/sources\/([^/]+)\/card-labels$/.exec(path);
    const labelledSource = cardLabels && this.sources.find(known => known.id === cardLabels[1]);
    if (method === 'PATCH' && labelledSource) {
      const { add, remove } = request.postDataJSON() as LearnSourceCardLabelsRequest;
      for (const known of this.allCards().filter(card => card.sourceId === labelledSource.id)) {
        this.changeCard(known.id, card => ({
          ...card,
          labelIds: [...new Set([...card.labelIds, ...add])].filter(id => !remove.includes(id)).sort((a, b) => a - b),
        }));
      }
      return route.fulfill({ json: this.sourceDto(labelledSource) });
    }
    const cardPath = /^\/cards\/([^/]+)$/.exec(path);
    const changed = cardPath && this.allCards().find(known => known.id === cardPath[1]);
    if (method === 'PATCH' && changed) {
      const patch = request.postDataJSON() as LearnCardPatch;
      this.changeCard(changed.id, card => ({ ...card, ...patch }));
      return route.fulfill({ json: this.allCards().find(known => known.id === changed.id) });
    }
    if (method === 'GET' && path === '/sources') return route.fulfill({ json: this.sources.map(known => this.sourceDto(known)) });
    if (method === 'GET' && path === '/cards') return route.fulfill({ json: this.cards });
    if (method === 'GET' && (/^\/sources\/[^/]+\/audio$/.test(path) || path.startsWith('/clips/'))) {
      return route.fulfill({ contentType: 'audio/wav', body: wav(3) });
    }
    if (method === 'POST' && path === '/sources') {
      const created = source('s1', new Date(2026, 11, 18, 9, 15));
      this.sources = [created, ...this.sources];
      return route.fulfill({ status: 201, json: created });
    }
    const cutFrom = /^\/sources\/([^/]+)\/cards$/.exec(path);
    if (method === 'POST' && cutFrom) {
      const input: NewLearnCard = { sourceId: cutFrom[1], ...(request.postDataJSON() as LearnCardCreate) };
      this.newCards.push(input);
      const created = card(`c${this.newCards.length}`, input);
      this.cards = [...this.cards, created];
      return route.fulfill({ status: 201, json: created });
    }
    const review = /^\/cards\/([^/]+)\/review$/.exec(path);
    if (method === 'POST' && review) {
      const { rating } = request.postDataJSON() as { rating: number };
      this.ratings.push({ id: review[1], rating });
      const rated = this.queue.find(queued => queued.id === review[1]);
      if (!rated) return route.fulfill({ status: 404, json: { message: 'No such card' } });
      // Every rating here puts the card days ahead, so it leaves the queue
      this.queue = this.queue.filter(queued => queued !== rated);
      return route.fulfill({ json: { ...rated, due: at(4 * DAY), lastReviewAt: at(0), reps: 1, status: 'review' } });
    }
    return route.fulfill({ status: 404, json: { message: `Not in the fake API: ${method} ${path}` } });
  }
}

type Fixtures = {
  learnApi: FakeLearnApi;
  /**
   * What the PDP of the API answers the account, per question
   * (`action type:id`). An editor's, yes to everything, unless a test says
   * otherwise with test.use(). An object: Playwright would take a function
   * for the fixture itself.
   */
  access: { allows(question: string): boolean };
};

/** A learner of Darija: sees and learns its cards, captures and edits nothing (ADR 0013). */
export const LEARNER = { allows: (question: string) => ['can_view set:darija', 'can_choose set:darija', 'can_wish set:darija'].includes(question) };

/**
 * The app runs on the real dev server, logged in; the API is answered here,
 * so the tests need no database, no ffmpeg and no login.
 */
export const test = base.extend<Fixtures>({
  // Playwright reads the first parameter to see which fixtures this one needs: none
  // eslint-disable-next-line no-empty-pattern
  learnApi: async ({}, use) => {
    await use(new FakeLearnApi());
  },
  access: [{ allows: () => true }, { option: true }],
  page: async ({ page, learnApi, access }, use) => {
    await page.route('**/api/auth/session', route => route.fulfill({ json: LOGGED_IN }));
    // The PDP (ADR 0012)
    await page.route('**/api/access/v1/evaluations', route => {
      const { evaluations } = route.request().postDataJSON() as EvaluationsRequest;
      const answer: EvaluationsResponse = {
        evaluations: evaluations.map(({ action, resource }) => ({ decision: access.allows(`${action?.name} ${resource?.type}:${resource?.id}`) })),
      };
      return route.fulfill({ json: answer });
    });
    // The site header is its own app, served by nginx in production
    await page.route('**/components/header/**', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
    await learnApi.attach(page);
    await use(page);
  },
});

export { expect } from '@playwright/test';
