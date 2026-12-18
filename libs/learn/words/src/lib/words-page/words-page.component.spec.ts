import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import type { LearnLabelDto, LearnWordDto, SessionDto } from '@jost/models';
import { ADMIN_ACCESS, answerAccess } from '@jost/shared/testing';
import { WordsPageComponent } from './words-page.component';
import { answerLanguages, darijaOnly } from '@jost/learn/state/testing';

const at = (offset: number) => new Date(Date.now() + offset).toISOString();

function word(id: string, front: string, back: string, labelIds: number[] = []): LearnWordDto {
  return {
    id,
    language: 'darija',
    front,
    back,
    usage: null,
    example: null,
    sourceId: 's1',
    startMs: 0,
    endMs: 900,
    clip: `${id}-1.m4a`,
    due: at(0),
    status: 'review',
    reps: 3,
    lapses: 0,
    lastReviewAt: at(-1000),
    createdAt: at(-1000),
    sourceTitle: 'At the café',
    labelIds,
  };
}

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };
const LEARNER_ACCESS = ['can_view set:darija'];

const WORDS = [word('a', '3afak', 'please'), word('b', 'bshhal', 'how much', [2]), word('c', 'shukran', 'thank you', [3])];
const LABELS: LearnLabelDto[] = [
  { id: 3, name: 'Food & drink', color: 'sand' },
  { id: 2, name: 'Shopping & souk', color: 'coral' },
];

describe('WordsPageComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    // No sound in tests
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The page asks whether the account may label words (an admin may). */
  async function answerSession(access: readonly string[]): Promise<void> {
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(LOGGED_IN);
    // The question is about the chosen language's set
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    await vi.waitFor(() => expect(answerAccess(http, access)).toBe(1));
  }

  async function open(words: LearnWordDto[], url = '/', access: readonly string[] = ADMIN_ACCESS) {
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(WordsPageComponent);
    await answerSession(access);
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/words').flush({ words });
    await fixture.whenStable();
    return fixture;
  }

  const fronts = () =>
    page
      .getByRole('listitem')
      .elements()
      .map(item => item.querySelector('.front')?.textContent);

  it('lists every word and plays one', async () => {
    await open(WORDS);

    await expect.element(page.getByRole('heading', { name: 'Words' })).toBeVisible();
    await expect.element(page.getByRole('status')).toHaveTextContent('3 words');
    expect(fronts()).toEqual(['3afak', 'bshhal', 'shukran']);

    await userEvent.click(page.getByRole('button', { name: 'Play bshhal' }));
    expect(vi.mocked(HTMLMediaElement.prototype.play)).toHaveBeenCalledTimes(1);
  });

  it('narrows the list as the user types, and says how many are left', async () => {
    await open(WORDS);

    await userEvent.type(page.getByRole('searchbox', { name: 'Search words' }), 'thank');

    await expect.element(page.getByRole('status')).toHaveTextContent('1 of 3 words');
    expect(fronts()).toEqual(['shukran']);

    await userEvent.clear(page.getByRole('searchbox', { name: 'Search words' }));
    await userEvent.type(page.getByRole('searchbox', { name: 'Search words' }), 'xyz');
    await expect.element(page.getByText('No words match.', { exact: false })).toBeVisible();
  });

  it('shows the words of the labels from the address, and filters there', async () => {
    await open(WORDS, '/?labels=2');
    await expect.element(page.getByRole('status')).toHaveTextContent('1 of 3 words');
    expect(fronts()).toEqual(['bshhal']);

    await userEvent.click(page.getByText(/^Labels to show:/));
    await userEvent.click(page.getByRole('button', { name: 'Food & drink' }));

    await expect.element(page.getByRole('status')).toHaveTextContent('2 of 3 words');
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/?labels=2,3'));
  });

  it('labels one word, which then shows under its label', async () => {
    await open(WORDS, '/?labels=3');
    expect(fronts()).toEqual(['shukran']);

    await userEvent.click(page.getByText(/^Labels to show:/));
    await userEvent.click(page.getByRole('button', { name: 'Food & drink' }));
    await userEvent.click(page.getByRole('button', { name: 'Labels of 3afak' }));
    await userEvent.click(page.getByRole('checkbox', { name: 'Food & drink' }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));
    const request = http.expectOne('/api/learn/cards/a');
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ labelIds: [3] });
    const { sourceTitle, ...card } = word('a', '3afak', 'please', [3]);
    request.flush(card);

    await userEvent.click(page.getByRole('button', { name: 'Food & drink' }));
    await expect.element(page.getByRole('status')).toHaveTextContent('2 of 3 words');
    expect(fronts()).toEqual(['3afak', 'shukran']);
    await expect.element(page.getByRole('link', { name: 'At the café' }).first()).toBeVisible();
  });

  it('says when the labels of a word were not saved', async () => {
    await open(WORDS);

    await userEvent.click(page.getByRole('button', { name: 'Labels of 3afak' }));
    await userEvent.click(page.getByRole('checkbox', { name: 'Food & drink' }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));
    http.expectOne('/api/learn/cards/a').flush({ message: 'Label not found' }, { status: 400, statusText: 'Bad Request' });

    await expect.element(page.getByRole('alert')).toHaveTextContent('The labels were not saved: Label not found');
  });

  it('points to capturing when there are no words yet', async () => {
    await open([]);

    await expect.element(page.getByText('No words yet.', { exact: false })).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Capture words' })).toHaveAttribute('href', '/capture');
  });

  it('lets a learner look through the words, without labelling or capturing', async () => {
    await open(WORDS, '/', LEARNER_ACCESS);

    expect(fronts()).toEqual(['3afak', 'bshhal', 'shukran']);
    expect(page.getByRole('button', { name: /^Labels of/ }).elements()).toHaveLength(0);
  });

  it('tells a learner without words that there are none, without pointing to capturing', async () => {
    await open([], '/', LEARNER_ACCESS);

    await expect.element(page.getByText('No words for you to learn yet.')).toBeVisible();
    expect(page.getByRole('link', { name: 'Capture words' }).elements()).toHaveLength(0);
  });

  it('offers to try again when the words could not be loaded', async () => {
    const fixture = TestBed.createComponent(WordsPageComponent);
    await answerSession(ADMIN_ACCESS);
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/words').flush({ message: 'Database down' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    await expect.element(page.getByRole('alert')).toHaveTextContent('The words could not be loaded: Database down');

    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    http.expectOne('/api/learn/sets/darija/words').flush({ words: WORDS });

    await expect.element(page.getByRole('status')).toHaveTextContent('3 words');
  });
});
