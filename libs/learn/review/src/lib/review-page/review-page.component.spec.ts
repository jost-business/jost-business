import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import type { LearnCardDto, LearnQueueCardDto, LearnReviewQueueDto } from '@jost/models';
import { ReviewPageComponent } from './review-page.component';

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
    nextDue: { again: at(MINUTE), hard: at(6 * MINUTE), good: at(10 * MINUTE), easy: at(4 * DAY) },
    ...overrides,
  };
}

const SHUKRAN = queueCard('a', 'shukran', 'Thank you');
const BZAF = queueCard('b', 'bzaf', 'A lot');

describe('ReviewPageComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    // No sound in tests
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function open(queue: LearnReviewQueueDto) {
    const fixture = TestBed.createComponent(ReviewPageComponent);
    http.expectOne('/api/learn/review-queue').flush(queue);
    await fixture.whenStable();
    return fixture;
  }

  /** Answers the rating the page sent with the card as the server would return it. */
  function answerRating(id: string, rating: number, card: LearnQueueCardDto) {
    const request = http.expectOne(`/api/learn/cards/${id}/review`);
    expect(request.request.body).toEqual({ rating });
    request.flush({ ...card, due: at(4 * DAY), lastReviewAt: at(0), reps: 1, status: 'review' });
  }

  it('goes through the cards with the keyboard: 5 shows the answer, a digit rates it', async () => {
    await open({ cards: [SHUKRAN, BZAF], newLeftToday: 8 });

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
    await open({ cards: [SHUKRAN], newLeftToday: 9 });

    await userEvent.click(page.getByRole('button', { name: 'Show answer' }));
    // The button is gone: the keyboard moves on to the answer it revealed
    const answer = page.getByText('Thank you');
    await expect.element(answer).toBeVisible();
    expect(document.activeElement?.contains(answer.element())).toBe(true);
    await userEvent.click(page.getByRole('button', { name: /^Easy/ }));
    answerRating('a', 4, SHUKRAN);

    await expect.element(page.getByRole('heading', { name: 'Done for today' })).toHaveFocus();
    await expect.element(page.getByText('You reviewed 1 card: 0 Again, 0 Hard, 0 Good, 1 Easy.')).toBeVisible();
  });

  it('plays the clip again with Space, before and after the answer', async () => {
    await open({ cards: [SHUKRAN], newLeftToday: 9 });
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
    await open({ cards: [SHUKRAN], newLeftToday: 9 });
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    const plays = play.mock.calls.length;

    page.getByRole('button', { name: 'Show answer' }).element().focus();
    await userEvent.keyboard(' ');

    await expect.element(page.getByText('Thank you')).toBeVisible();
    expect(play.mock.calls.length).toBe(plays);
  });

  it('leaves Space to buttons elsewhere on the site, like the update notice', async () => {
    await open({ cards: [SHUKRAN], newLeftToday: 9 });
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
    await open({ cards: [SHUKRAN], newLeftToday: 9 });

    await userEvent.keyboard('3');

    http.expectNone('/api/learn/cards/a/review');
    await expect.element(page.getByRole('button', { name: 'Show answer' })).toBeVisible();
  });

  it('brings a card back and says so when its rating was not saved', async () => {
    await open({ cards: [SHUKRAN], newLeftToday: 9 });

    await userEvent.keyboard('5');
    await userEvent.keyboard('1');
    http.expectOne('/api/learn/cards/a/review').flush({ message: 'The database is away' }, { status: 503, statusText: 'Service Unavailable' });

    await expect.element(page.getByRole('alert')).toHaveTextContent('Your rating was not saved: The database is away');
    await expect.element(page.getByText('shukran')).toBeVisible();
  });

  it('says when there is nothing to review and where new cards come from', async () => {
    await open({ cards: [], newLeftToday: 10 });

    await expect.element(page.getByRole('heading', { name: 'Nothing to review' })).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Capture words' })).toHaveAttribute('href', '/capture');
  });

  it('offers to try again when the cards could not be loaded', async () => {
    const fixture = TestBed.createComponent(ReviewPageComponent);
    http.expectOne('/api/learn/review-queue').flush({ message: 'Server down' }, { status: 502, statusText: 'Bad Gateway' });
    await fixture.whenStable();

    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    http.expectOne('/api/learn/review-queue').flush({ cards: [BZAF], newLeftToday: 9 });

    await expect.element(page.getByText('bzaf')).toBeVisible();
  });

  it('plays the clip again with the play button', async () => {
    await open({ cards: [SHUKRAN], newLeftToday: 9 });
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    const before = play.mock.calls.length;

    await userEvent.click(page.getByRole('button', { name: 'Play' }));

    expect(play.mock.calls.length).toBe(before + 1);
  });
});
