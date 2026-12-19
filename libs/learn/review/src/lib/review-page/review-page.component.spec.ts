import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import type { LearnCardDto, LearnLabelDto, LearnQueueCardDto, LearnReviewQueueDto } from '@jost/models';
import { ReviewPageComponent } from './review-page.component';
import { answerLanguages, darijaOnly } from '@jost/learn/state/testing';
import { ADMIN_ACCESS, answerAccess } from '@jost/shared/testing';
import { ACCOUNT_EVENTS } from '@jost/shared';
import { NEVER } from 'rxjs';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const at = (offset: number) => new Date(Date.now() + offset).toISOString();

function queueCard(id: string, front: string, back: string, overrides: Partial<LearnCardDto> = {}): LearnQueueCardDto {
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
    status: 'new',
    reps: 0,
    lapses: 0,
    lastReviewAt: null,
    createdAt: at(-DAY),
    labelIds: [],
    nextDue: { again: at(MINUTE), hard: at(6 * MINUTE), good: at(10 * MINUTE), easy: at(4 * DAY) },
    ...overrides,
  };
}

const SHUKRAN = queueCard('a', 'shukran', 'Thank you');
const BZAF = queueCard('b', 'bzaf', 'A lot');
const LABELS: LearnLabelDto[] = [
  { id: 3, name: 'Food & drink', color: 'sand' },
  { id: 2, name: 'Shopping & souk', color: 'coral' },
];

/** The admin, with Learn SRS turned on for Darija (ADR 0017). */
const SRS_ADMIN = [...ADMIN_ACCESS, 'can_learn set:darija'];

describe('ReviewPageComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    // No sound in tests
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      // The account's event stream (ADR 0012): quiet here
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: ACCOUNT_EVENTS, useValue: NEVER }],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // Tests that do not look at Capture leave its access question open
    http.match('/api/auth/session');
    http.match('/api/access/v1/evaluations');
    http.verify();
  });

  /**
   * Answers the session and whether the account may capture (an admin may, a
   * learner of the set may not), as far as the page asked: open requests
   * keep it from being stable.
   */
  async function stable(fixture: { whenStable(): Promise<unknown> }, access: readonly string[] = SRS_ADMIN): Promise<void> {
    for (let round = 0; round < 5; round++) {
      TestBed.tick();
      for (const request of http.match('/api/auth/session')) request.flush({ user: { id: 'u1', email: 'me@example.com', name: 'Me' } });
      answerAccess(http, access);
      await new Promise(resolve => setTimeout(resolve));
    }
    await fixture.whenStable();
  }

  async function open(queue: LearnReviewQueueDto, access: readonly string[] = SRS_ADMIN) {
    const fixture = TestBed.createComponent(ReviewPageComponent);
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/review-queue').flush(queue);
    await stable(fixture, access);
    return fixture;
  }

  /** Answers the rating the page sent with the card as the server would return it. */
  function answerRating(id: string, rating: number, card: LearnQueueCardDto) {
    const request = http.expectOne(`/api/learn/cards/${id}/review`);
    expect(request.request.body).toEqual({ rating });
    request.flush({ ...card, due: at(4 * DAY), lastReviewAt: at(0), reps: 1, status: 'review' });
  }

  it('fills the bar under the count as the cards of the round are rated', async () => {
    await open({ cards: [SHUKRAN, BZAF] });
    const filled = () => document.querySelector<HTMLElement>('.bar > span')?.style.width;

    await expect.element(page.getByText('2 to go')).toBeVisible();
    expect(filled()).toBe('0%');
    await userEvent.keyboard('5');
    await userEvent.keyboard('3');
    answerRating('a', 3, SHUKRAN);
    await expect.element(page.getByText('1 to go')).toBeVisible();
    expect(filled()).toBe('50%');
  });

  it('goes through the cards with the keyboard: 5 shows the answer, a digit rates it', async () => {
    await open({ cards: [SHUKRAN, BZAF] });

    await expect.element(page.getByText('shukran')).toBeVisible();
    await expect.element(page.getByText('2 to go')).toBeVisible();
    // Opening the page leaves the focus where it was; the keys work anyway
    await expect.element(page.getByRole('button', { name: 'Show answer' })).not.toHaveFocus();

    await userEvent.keyboard('5');
    await expect.element(page.getByText('Thank you')).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Good 10 min' })).toBeVisible();

    await userEvent.keyboard('3');
    answerRating('a', 3, SHUKRAN);

    await expect.element(page.getByText('bzaf')).toBeVisible();
    await expect.element(page.getByText('1 to go')).toBeVisible();
    // The keyboard is on the new card, not on "Show answer": Space plays it again
    expect(document.activeElement?.contains(page.getByText('bzaf').element())).toBe(true);
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    const plays = play.mock.calls.length;
    await userEvent.keyboard(' ');
    expect(play.mock.calls.length).toBe(plays + 1);
    await expect.element(page.getByRole('button', { name: 'Show answer' })).toBeVisible();
  });

  it('works by tapping too, and sums up the session at the end', async () => {
    await open({ cards: [SHUKRAN] });

    await userEvent.click(page.getByRole('button', { name: 'Show answer' }));
    // The button is gone: the keyboard moves on to the answer it revealed
    const answer = page.getByText('Thank you');
    await expect.element(answer).toBeVisible();
    expect(document.activeElement?.contains(answer.element())).toBe(true);
    await userEvent.click(page.getByRole('button', { name: /^Easy/ }));
    answerRating('a', 4, SHUKRAN);

    await expect.element(page.getByRole('heading', { name: 'All caught up' })).toHaveFocus();
    await expect.element(page.getByText('You reviewed 1 card: 0 Again, 0 Hard, 0 Good, 1 Easy.')).toBeVisible();
  });

  it('plays the clip again with Space, before and after the answer', async () => {
    await open({ cards: [SHUKRAN] });
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    const plays = play.mock.calls.length;

    await userEvent.keyboard(' ');
    expect(play.mock.calls.length).toBe(plays + 1);
    await expect.element(page.getByRole('button', { name: 'Show answer' })).toBeVisible();

    await userEvent.keyboard('5');
    await expect.element(page.getByText('Thank you')).toBeVisible();
    // The answer has the focus now, not a button
    await userEvent.keyboard(' ');
    expect(play.mock.calls.length).toBe(plays + 2);
  });

  it('leaves Space on a focused button to that button', async () => {
    await open({ cards: [SHUKRAN] });
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    const plays = play.mock.calls.length;

    page.getByRole('button', { name: 'Show answer' }).element().focus();
    await userEvent.keyboard(' ');

    await expect.element(page.getByText('Thank you')).toBeVisible();
    expect(play.mock.calls.length).toBe(plays);
  });

  it('leaves Space on the label filter to open it', async () => {
    await open({ cards: [SHUKRAN] });
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    const plays = play.mock.calls.length;

    page
      .getByText(/^Labels to learn:/)
      .element()
      .closest('summary')
      ?.focus();
    await userEvent.keyboard(' ');

    await expect.element(page.getByRole('group', { name: 'Labels to learn' })).toBeVisible();
    expect(play.mock.calls.length).toBe(plays);
  });

  it('leaves Space to buttons elsewhere on the site, like the update notice', async () => {
    await open({ cards: [SHUKRAN] });
    const elsewhere = document.createElement('button');
    elsewhere.textContent = 'Reload';
    document.body.append(elsewhere);
    elsewhere.focus();

    const play = vi.mocked(HTMLMediaElement.prototype.play);
    const plays = play.mock.calls.length;
    await userEvent.keyboard(' ');

    expect(play.mock.calls.length).toBe(plays);
    elsewhere.remove();
  });

  it('ignores rating keys before the answer is shown', async () => {
    await open({ cards: [SHUKRAN] });

    await userEvent.keyboard('3');

    http.expectNone('/api/learn/cards/a/review');
    await expect.element(page.getByRole('button', { name: 'Show answer' })).toBeVisible();
  });

  it('brings a card back and says so when its rating was not saved', async () => {
    await open({ cards: [SHUKRAN] });

    await userEvent.keyboard('5');
    await userEvent.keyboard('1');
    http.expectOne('/api/learn/cards/a/review').flush({ message: 'The database is away' }, { status: 503, statusText: 'Service Unavailable' });

    await expect.element(page.getByRole('alert')).toHaveTextContent('Your rating was not saved: The database is away');
    await expect.element(page.getByText('shukran')).toBeVisible();
  });

  it('says when there is nothing to review and where new cards come from', async () => {
    await open({ cards: [] });

    await expect.element(page.getByRole('heading', { name: 'Nothing to review' })).toBeVisible();
    await expect.element(page.getByText('Practise anyway, or mark new words in a recording.', { exact: false })).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Capture words' })).toHaveAttribute('href', '/capture');
  });

  it('does not send a learner to capture, which only editors may do', async () => {
    await open({ cards: [] }, ['can_view set:darija', 'can_learn set:darija']);

    await expect.element(page.getByText('No cards are due. Practise anyway.')).toBeVisible();
    expect(page.getByRole('link', { name: 'Capture words' }).elements()).toHaveLength(0);
    await expect.element(page.getByRole('button', { name: 'Practice more' })).toBeVisible();
  });

  it('says when the admin has not turned Learn SRS on for the language chosen, and leads to the cards', async () => {
    const fixture = TestBed.createComponent(ReviewPageComponent);
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    // The API refuses the queue as well
    http.expectOne('/api/learn/sets/darija/review-queue').flush({ message: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });
    await stable(fixture, ['can_view set:darija', 'can_learn set:german']);

    await expect.element(page.getByRole('heading', { name: 'Learn SRS is not on for Darija' })).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Go through the cards' })).toHaveAttribute('href', '/');
    expect(page.getByRole('alert').elements()).toHaveLength(0);
  });

  it('offers to try again when the cards could not be loaded', async () => {
    const fixture = TestBed.createComponent(ReviewPageComponent);
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/review-queue').flush({ message: 'Server down' }, { status: 502, statusText: 'Bad Gateway' });
    await stable(fixture);

    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    http.expectOne('/api/learn/sets/darija/review-queue').flush({ cards: [BZAF] });

    await expect.element(page.getByText('bzaf')).toBeVisible();
  });

  it('plays the clip again with the play button', async () => {
    await open({ cards: [SHUKRAN] });
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    const before = play.mock.calls.length;

    await userEvent.click(page.getByRole('button', { name: 'Play' }));

    expect(play.mock.calls.length).toBe(before + 1);
  });

  describe('labels', () => {
    it('learns the labels from the address', async () => {
      await TestBed.inject(Router).navigateByUrl('/?labels=3');
      const fixture = TestBed.createComponent(ReviewPageComponent);
      http.expectOne('/api/learn/labels').flush(LABELS);
      answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
      const request = http.expectOne(req => req.url === '/api/learn/sets/darija/review-queue');
      expect(request.request.params.get('labels')).toBe('3');
      request.flush({ cards: [SHUKRAN] });
      await stable(fixture);

      await expect.element(page.getByText(/^Labels to learn:\s*Food & drink$/)).toBeVisible();
      await userEvent.click(page.getByText(/^Labels to learn:/));
      const filter = page.getByRole('group', { name: 'Labels to learn' });
      await expect.element(filter.getByRole('button', { name: 'Food & drink' })).toHaveAttribute('aria-pressed', 'true');
      await expect.element(filter.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');
    });

    it('drops a label from the address that does not exist any more', async () => {
      await TestBed.inject(Router).navigateByUrl('/?labels=3,99');
      const fixture = TestBed.createComponent(ReviewPageComponent);
      http.expectOne('/api/learn/labels').flush(LABELS);
      answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
      const [first, second] = http.match(req => req.url === '/api/learn/sets/darija/review-queue');
      expect(first.cancelled).toBe(true);
      expect(second.request.params.get('labels')).toBe('3');
      second.flush({ cards: [] });
      await stable(fixture);

      await expect.element(page.getByRole('heading', { name: 'Done with these labels' })).not.toBeInTheDocument();
      await expect.element(page.getByText('No cards are due with these labels.', { exact: false })).toBeVisible();
      await expect.element(page.getByText(/^Labels to learn:\s*Food & drink$/)).toBeVisible();
      await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/?labels=3'));
    });

    it('says when the labels could not be loaded, and still shows the cards', async () => {
      const fixture = TestBed.createComponent(ReviewPageComponent);
      http.expectOne('/api/learn/labels').flush({ message: 'Database down' }, { status: 500, statusText: 'Server Error' });
      answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
      http.expectOne('/api/learn/sets/darija/review-queue').flush({ cards: [SHUKRAN] });
      await stable(fixture);

      await expect.element(page.getByText('The labels could not be loaded: Database down')).toBeVisible();
      await expect.element(page.getByText('shukran')).toBeVisible();
    });

    it('ends a filtered session with what it was about', async () => {
      await TestBed.inject(Router).navigateByUrl('/?labels=3');
      const fixture = TestBed.createComponent(ReviewPageComponent);
      http.expectOne('/api/learn/labels').flush(LABELS);
      answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
      http.expectOne(req => req.url === '/api/learn/sets/darija/review-queue').flush({ cards: [SHUKRAN] });
      await stable(fixture);
      await userEvent.keyboard('5');
      await userEvent.keyboard('4');
      answerRating('a', 4, SHUKRAN);

      await expect.element(page.getByRole('heading', { name: 'Done with these labels' })).toHaveFocus();
    });

    it('loads the cards of the labels chosen, the keyboard staying on the filter', async () => {
      await open({ cards: [SHUKRAN] });

      await userEvent.click(page.getByText(/^Labels to learn:/));
      await userEvent.click(page.getByRole('button', { name: 'Shopping & souk' }));
      const request = http.expectOne(req => req.url === '/api/learn/sets/darija/review-queue');
      expect(request.request.params.get('labels')).toBe('2');
      request.flush({ cards: [BZAF] });

      await expect.element(page.getByText('bzaf')).toBeVisible();
      await expect.element(page.getByRole('button', { name: 'Shopping & souk' })).toHaveFocus();
      await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/?labels=2'));
    });
  });

  describe('practice', () => {
    it('practises when nothing is due: no dates, nothing saved, Again comes back', async () => {
      await open({ cards: [] });
      await expect.element(page.getByText('No cards are due. Practise anyway, or mark new words in a recording.')).toBeVisible();

      await userEvent.click(page.getByRole('button', { name: 'Practice more' }));
      http.expectOne('/api/learn/sets/darija/practice').flush({ cards: [SHUKRAN] });

      await expect.element(page.getByText('Practice round: your schedule stays as it is.')).toBeVisible();
      await userEvent.keyboard('5');
      await expect.element(page.getByRole('button', { name: 'Again', exact: true })).toBeVisible();
      await userEvent.keyboard('1');
      await expect.element(page.getByText('shukran')).toBeVisible();
      await userEvent.keyboard('5');
      await userEvent.keyboard('3');

      await expect.element(page.getByRole('heading', { name: 'Practice round done' })).toHaveFocus();
      await expect.element(page.getByText('You practised 2 cards: 1 Again, 0 Hard, 1 Good, 0 Easy.')).toBeVisible();
    });

    it('offers another round, and the way back to the due cards', async () => {
      await open({ cards: [] });
      await userEvent.click(page.getByRole('button', { name: 'Practice more' }));
      http.expectOne('/api/learn/sets/darija/practice').flush({ cards: [SHUKRAN] });
      await userEvent.keyboard('5');
      await userEvent.keyboard('4');

      await userEvent.click(page.getByRole('button', { name: 'Another round' }));
      http.expectOne('/api/learn/sets/darija/practice').flush({ cards: [] });
      await expect.element(page.getByRole('heading', { name: 'No cards to practise' })).toBeVisible();

      await userEvent.click(page.getByRole('button', { name: 'Back to due cards' }));
      http.expectOne('/api/learn/sets/darija/review-queue').flush({ cards: [BZAF] });
      await expect.element(page.getByText('bzaf')).toBeVisible();
      await expect.element(page.getByText('Practice round: your schedule stays as it is.')).not.toBeInTheDocument();
    });

    it('offers practice after a review too', async () => {
      await open({ cards: [SHUKRAN] });
      await userEvent.keyboard('5');
      await userEvent.keyboard('3');
      answerRating('a', 3, SHUKRAN);

      await expect.element(page.getByRole('heading', { name: 'All caught up' })).toBeVisible();
      await expect.element(page.getByRole('button', { name: 'Practice more' })).toBeVisible();
    });
  });
});
