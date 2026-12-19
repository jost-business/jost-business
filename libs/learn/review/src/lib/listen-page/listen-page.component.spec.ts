import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import type { LearnCardDto, LearnLabelDto, SessionDto } from '@jost/models';
import { LISTEN_RANDOM } from '@jost/learn/state';
import { answerLanguages, darijaOnly } from '@jost/learn/state/testing';
import { ADMIN_ACCESS, answerAccess } from '@jost/shared/testing';
import { ListenPageComponent } from './listen-page.component';

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

function card(id: string, front: string, back: string, labelIds: number[] = []): LearnCardDto {
  const now = new Date().toISOString();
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
    due: now,
    status: 'review',
    reps: 3,
    lapses: 0,
    lastReviewAt: now,
    createdAt: now,
    labelIds,
  };
}

// Nothing moves (see LISTEN_RANDOM below): asked in this order, the right meaning first
const CARDS = [card('a', 'shukran', 'Thank you'), card('b', 'bzaf', 'A lot'), card('c', 'khobz', 'Bread', [3]), card('d', 'salam', 'Hello')];
const LABELS: LearnLabelDto[] = [
  { id: 3, name: 'Food & drink', color: 'sand' },
  { id: 2, name: 'Shopping & souk', color: 'coral' },
];

describe('ListenPageComponent', () => {
  let http: HttpTestingController;
  let played: string[];

  beforeEach(() => {
    played = [];
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push(new URL(this.src).pathname);
      return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: LISTEN_RANDOM, useValue: () => 0.999 }],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function open(cards: LearnCardDto[], url = '/?mode=listen', access: readonly string[] = ADMIN_ACCESS) {
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(ListenPageComponent);
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(LOGGED_IN);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    await vi.waitFor(() => expect(answerAccess(http, access)).toBe(1));
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    const request = http.expectOne(req => req.url === '/api/learn/sets/darija/browse');
    request.flush({ cards });
    await fixture.whenStable();
    return { fixture, request };
  }

  const choice = (meaning: string) => page.getByRole('list', { name: 'What does it mean?' }).getByRole('button', { name: meaning, exact: true });

  it('plays a card, hides its word, and shows it with "Right" once the meaning is picked', async () => {
    const { request } = await open(CARDS);

    expect(request.request.params.has('labels')).toBe(false);
    await expect.element(page.getByText('1 of 4')).toBeVisible();
    await expect.element(page.getByRole('heading', { name: 'What does it mean?' })).toBeVisible();
    await expect.element(page.getByText('shukran')).not.toBeInTheDocument();
    expect(played).toEqual(['/api/learn/clips/a-1.m4a']);

    await userEvent.click(choice('Thank you'));

    await expect.element(page.getByText('shukran', { exact: true })).toBeVisible();
    await expect.element(page.getByRole('status')).toHaveTextContent('Right.');
    await expect.element(page.getByRole('button', { name: 'Next' })).toHaveFocus();
    // Nothing is sent: the schedule stays as it is
    http.expectNone(req => !req.url.endsWith('/browse'));
  });

  it('moves on with a swipe to the left, and skips a question not answered', async () => {
    await open(CARDS);
    const card = document.querySelector<HTMLElement>('jost-swipe-card .card');
    if (!card) throw new Error('No card');
    const swipe = (dx: number) => {
      card.dispatchEvent(new PointerEvent('pointerdown', { clientX: 200, clientY: 200, pointerType: 'touch', isPrimary: true, bubbles: true }));
      card.dispatchEvent(new PointerEvent('pointerup', { clientX: 200 + dx, clientY: 200, pointerType: 'touch', isPrimary: true, bubbles: true }));
    };

    // There is no question before: a swipe to the right goes nowhere
    swipe(120);
    await expect.element(page.getByText('1 of 4')).toBeVisible();
    swipe(-120);
    await expect.element(page.getByText('2 of 4')).toBeVisible();
    await expect.element(page.getByRole('region', { name: '2 of 4 What does it mean?' })).toHaveFocus();

    await userEvent.click(choice('A lot'));
    swipe(-120);
    await expect.element(page.getByText('3 of 4')).toBeVisible();
    // Skipped, and not counted
    await userEvent.click(page.getByRole('button', { name: 'Skip' }));
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(page.getByRole('heading', { name: '1 of 1 right the first time' })).toBeVisible();
  });

  it('goes back to look at a question as it was answered, with ← or a swipe to the right, and on again', async () => {
    await open(CARDS);
    const card = document.querySelector<HTMLElement>('jost-swipe-card .card');
    if (!card) throw new Error('No card');

    await userEvent.keyboard('2');
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(page.getByText('3 of 5')).toBeVisible();

    card.dispatchEvent(new PointerEvent('pointerdown', { clientX: 200, clientY: 200, pointerType: 'touch', isPrimary: true, bubbles: true }));
    card.dispatchEvent(new PointerEvent('pointerup', { clientX: 320, clientY: 200, pointerType: 'touch', isPrimary: true, bubbles: true }));
    await expect.element(page.getByText('2 of 5')).toBeVisible();
    await expect.element(page.getByText('bzaf', { exact: true })).toBeVisible();
    await expect.element(page.getByRole('status')).toHaveTextContent('Skipped: it means “A lot”.');
    await expect.element(page.getByRole('region', { name: '2 of 5 What does it mean?' })).toHaveFocus();

    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(page.getByText('1 of 5')).toBeVisible();
    await expect.element(page.getByRole('status')).toHaveTextContent('Not this one: it means “Thank you”.');
    await expect.element(page.getByRole('button', { name: 'A lot, your answer' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Previous' })).toBeDisabled();
    // Only to look: a key picks nothing, not even for the question being asked (khobz stays unanswered below)
    await userEvent.keyboard('1');
    await expect.element(page.getByRole('button', { name: 'Thank you, the right meaning' })).toBeVisible();

    await userEvent.click(page.getByRole('button', { name: 'Next' }));
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(page.getByText('3 of 5')).toBeVisible();
    await expect.element(page.getByText('khobz', { exact: true })).not.toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: 'Skip' })).toBeVisible();

    // Back at an answered question, the keyboard lands on it, not on Next
    await userEvent.keyboard('1');
    await expect.element(page.getByRole('button', { name: 'Next' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(page.getByRole('region', { name: '3 of 5 What does it mean?' })).toHaveFocus();
  });

  it('says so when every question was skipped', async () => {
    await open(CARDS);

    for (let i = 0; i < CARDS.length; i++) await userEvent.keyboard('{ArrowRight}');

    await expect.element(page.getByRole('heading', { name: 'You skipped every question' })).toHaveFocus();
  });

  it('shows the right meaning after a wrong one, plays the card again and asks it at the end', async () => {
    await open(CARDS);

    await userEvent.click(choice('A lot'));

    await expect.element(page.getByRole('status')).toHaveTextContent('Not this one: it means “Thank you”. It comes again at the end.');
    await expect.element(page.getByRole('button', { name: 'Thank you, the right meaning' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'A lot, your answer' })).toBeVisible();
    expect(played).toEqual(['/api/learn/clips/a-1.m4a', '/api/learn/clips/a-1.m4a']);
    await expect.element(page.getByText('1 of 5')).toBeVisible();
  });

  it('goes through a round with the keys and counts the right first answers', async () => {
    await open(CARDS);

    // Each card's own meaning is the first choice; the first card is answered wrongly once
    await userEvent.keyboard('2');
    await expect.element(page.getByRole('button', { name: 'Next' })).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    for (const word of ['bzaf', 'khobz', 'salam']) {
      await expect.element(page.getByRole('heading', { name: 'What does it mean?' })).toBeVisible();
      await userEvent.keyboard('1');
      // Pressed again, a key changes nothing: one answer per question
      await userEvent.keyboard('2');
      await expect.element(page.getByText(word, { exact: true })).toBeVisible();
      await expect.element(page.getByRole('status')).toHaveTextContent('Right.');
      await userEvent.keyboard('{ArrowRight}');
    }
    // Asked again, its meanings one place on: the right one is last now
    await expect.element(page.getByText('5 of 5')).toBeVisible();
    await userEvent.keyboard('4');
    await expect.element(page.getByText('shukran', { exact: true })).toBeVisible();
    await expect.element(page.getByRole('status')).toHaveTextContent('Right.');
    await userEvent.keyboard('{ArrowRight}');

    await expect.element(page.getByRole('heading', { name: '3 of 4 right the first time' })).toHaveFocus();
    await userEvent.click(page.getByRole('button', { name: 'Shuffle and start again' }));
    await expect.element(page.getByText('1 of 4')).toBeVisible();
  });

  it('plays the clip again with Space, leaving the keyboard where it is', async () => {
    await open(CARDS);

    await userEvent.keyboard(' ');
    await userEvent.click(page.getByRole('button', { name: 'Play again' }));

    expect(played).toEqual(Array(3).fill('/api/learn/clips/a-1.m4a'));
  });

  it('asks the cards of the labels from the address, the other meanings from all cards', async () => {
    await open(CARDS, '/?mode=listen&labels=3');

    await expect.element(page.getByText('1 of 1')).toBeVisible();
    await userEvent.click(choice('Bread'));
    await expect.element(page.getByText('khobz', { exact: true })).toBeVisible();
    for (const meaning of ['Thank you', 'A lot', 'Hello']) await expect.element(choice(meaning)).toBeDisabled();
  });

  it('explains why it cannot ask with fewer than four meanings, and offers flipping instead', async () => {
    await open(CARDS.slice(0, 3));

    await expect.element(page.getByRole('heading', { name: 'Not enough cards to listen to' })).toBeVisible();
    await expect.element(page.getByText('at least 4 different meanings', { exact: false })).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Flip the cards instead' })).toHaveAttribute('href', '/');
  });

  it('tells a learner there are no cards yet', async () => {
    await open([], '/?mode=listen', ['can_view set:darija']);

    await expect.element(page.getByRole('heading', { name: 'No cards to listen to' })).toBeVisible();
    await expect.element(page.getByText('There are no cards for you to learn yet.')).toBeVisible();
  });

  it('offers to try again when the cards could not be loaded', async () => {
    const fixture = TestBed.createComponent(ListenPageComponent);
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(LOGGED_IN);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    await vi.waitFor(() => expect(answerAccess(http, ADMIN_ACCESS)).toBe(1));
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/browse').flush({ message: 'Server down' }, { status: 502, statusText: 'Bad Gateway' });
    await fixture.whenStable();

    await expect.element(page.getByRole('alert')).toHaveTextContent('Server down');
    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    http.expectOne('/api/learn/sets/darija/browse').flush({ cards: CARDS });
    await expect.element(page.getByRole('heading', { name: 'What does it mean?' })).toBeVisible();
  });
});
