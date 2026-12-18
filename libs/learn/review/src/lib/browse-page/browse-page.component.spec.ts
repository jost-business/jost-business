import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import type { LearnCardDto, LearnLabelDto, SessionDto } from '@jost/models';
import { SWIPED_KEY } from '@jost/learn/state';
import { ADMIN_ACCESS, answerAccess } from '@jost/shared/testing';
import { BrowsePageComponent } from './browse-page.component';
import { answerLanguages, darijaOnly } from '@jost/learn/state/testing';

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

const at = (offset: number) => new Date(Date.now() + offset).toISOString();

function card(id: string, front: string, back: string): LearnCardDto {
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
    labelIds: [],
  };
}

const SHUKRAN = card('a', 'shukran', 'Thank you');
const BZAF = card('b', 'bzaf', 'A lot');
const LABELS: LearnLabelDto[] = [
  { id: 3, name: 'Food & drink', color: 'sand' },
  { id: 2, name: 'Shopping & souk', color: 'coral' },
];

describe('BrowsePageComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.removeItem(SWIPED_KEY);
    // No sound in tests
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.removeItem(SWIPED_KEY);
  });

  /** The page asks whether the account may capture (an admin may); open requests keep it from being stable. */
  async function answerSession(access: readonly string[] = ADMIN_ACCESS): Promise<void> {
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(LOGGED_IN);
    // The question is about the chosen language's set
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    await vi.waitFor(() => expect(answerAccess(http, access)).toBe(1));
  }

  async function open(cards: LearnCardDto[], url = '/', access: readonly string[] = ADMIN_ACCESS) {
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(BrowsePageComponent);
    await answerSession(access);
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    const request = http.expectOne(req => req.url === '/api/learn/sets/darija/browse');
    request.flush({ cards });
    await fixture.whenStable();
    return { fixture, request };
  }

  it('shows a card to guess first, then its answer, and goes on with the keys', async () => {
    await open([SHUKRAN, BZAF]);

    await expect.element(page.getByText('1 of 2')).toBeVisible();
    await expect.element(page.getByText('shukran')).toBeVisible();
    await expect.element(page.getByText('Thank you')).not.toBeInTheDocument();
    // Rating has its own page, reached from the menu only
    expect(page.getByRole('link').elements()).toHaveLength(0);

    await userEvent.keyboard('5');
    await expect.element(page.getByText('Thank you')).toBeVisible();
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(page.getByText('bzaf')).toBeVisible();
    await expect.element(page.getByText('A lot')).not.toBeInTheDocument();

    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(page.getByText('shukran')).toBeVisible();
    await expect.element(page.getByText('Thank you')).not.toBeInTheDocument();
  });

  it('makes the buttons the same width, before the answer and after it', async () => {
    const { fixture } = await open([SHUKRAN, BZAF]);
    const widths = () => [...fixture.nativeElement.querySelectorAll('.actions button')].map(button => Math.round(button.getBoundingClientRect().width));

    expect(widths()).toHaveLength(3);
    expect(new Set(widths()).size).toBe(1);

    await userEvent.click(page.getByRole('button', { name: 'Show answer' }));
    await fixture.whenStable();
    expect(widths()).toHaveLength(2);
    expect(new Set(widths()).size).toBe(1);
  });

  it('has no rating: nothing is sent', async () => {
    await open([SHUKRAN]);

    await userEvent.click(page.getByRole('button', { name: 'Show answer' }));

    await expect.element(page.getByRole('group', { name: 'How well did you know it?' })).not.toBeInTheDocument();
    http.expectNone(req => req.url.includes('/review'));
  });

  it('leaves Space on the label filter to open it', async () => {
    await open([SHUKRAN]);
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    const plays = play.mock.calls.length;

    page
      .getByText(/^Labels to browse:/)
      .element()
      .closest('summary')
      ?.focus();
    await userEvent.keyboard(' ');

    await expect.element(page.getByRole('group', { name: 'Labels to browse' })).toBeVisible();
    expect(play.mock.calls.length).toBe(plays);
  });

  it('plays the clip again with Space after the answer, staying on the card', async () => {
    await open([SHUKRAN, BZAF]);
    const play = vi.mocked(HTMLMediaElement.prototype.play);

    await userEvent.keyboard('5');
    await expect.element(page.getByText('Thank you')).toBeVisible();
    const before = play.mock.calls.length;
    await userEvent.keyboard(' ');

    expect(play.mock.calls.length).toBe(before + 1);
    await expect.element(page.getByText('1 of 2')).toBeVisible();
  });

  it('works with the buttons: Previous only once there is one', async () => {
    await open([SHUKRAN, BZAF]);
    await expect.element(page.getByRole('button', { name: 'Previous' })).toBeDisabled();

    await userEvent.click(page.getByRole('button', { name: 'Next' }));
    await expect.element(page.getByText('2 of 2')).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Previous' }));

    await expect.element(page.getByText('1 of 2')).toBeVisible();
  });

  it('moves on with a swipe to the left, back with one to the right, and not when scrolling', async () => {
    await open([SHUKRAN, BZAF]);
    const area = document.querySelector<HTMLElement>('.card-area .card');
    if (!area) throw new Error('No card');
    const swipe = (dx: number, dy = 0, pointerType = 'touch') => {
      area.dispatchEvent(new PointerEvent('pointerdown', { clientX: 200, clientY: 200, pointerType, isPrimary: true, bubbles: true }));
      area.dispatchEvent(new PointerEvent('pointerup', { clientX: 200 + dx, clientY: 200 + dy, pointerType, isPrimary: true, bubbles: true }));
    };

    swipe(-120);
    await expect.element(page.getByText('2 of 2')).toBeVisible();
    swipe(-80, 120);
    await expect.element(page.getByText('2 of 2')).toBeVisible();
    swipe(120);
    await expect.element(page.getByText('1 of 2')).toBeVisible();
    // Dragging with a mouse selects text
    swipe(-120, 0, 'mouse');
    await expect.element(page.getByText('1 of 2')).toBeVisible();
  });

  it('says the card can be swiped until the first swipe, not after a key', async () => {
    await open([SHUKRAN, BZAF, card('c', 'atay', 'Tea')]);
    const hint = page.getByText('Swipe the card to the left for the next one.');
    const swipeCard = document.querySelector<HTMLElement>('.card-area .card');
    if (!swipeCard) throw new Error('No card');

    await expect.element(hint).toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(page.getByText('2 of 3')).toBeVisible();
    await expect.element(hint).toBeInTheDocument();

    swipeCard.dispatchEvent(new PointerEvent('pointerdown', { clientX: 200, clientY: 200, pointerType: 'touch', isPrimary: true, bubbles: true }));
    swipeCard.dispatchEvent(new PointerEvent('pointerup', { clientX: 80, clientY: 200, pointerType: 'touch', isPrimary: true, bubbles: true }));

    await expect.element(page.getByText('3 of 3')).toBeVisible();
    await expect.element(hint).not.toBeInTheDocument();
  });

  it('fills the bar under the count as the cards go by', async () => {
    await open([SHUKRAN, BZAF, card('c', 'atay', 'Tea'), card('d', 'khobz', 'Bread')]);
    const filled = () => document.querySelector<HTMLElement>('.bar > span')?.style.width;

    await expect.element(page.getByText('1 of 4')).toBeVisible();
    expect(filled()).toBe('25%');
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(page.getByText('2 of 4')).toBeVisible();
    expect(filled()).toBe('50%');
  });

  it('ends after the last card and shuffles again on request', async () => {
    await open([SHUKRAN]);

    await userEvent.keyboard('{ArrowRight}');
    await expect.element(page.getByRole('heading', { name: 'You went through all 1 card' })).toHaveFocus();
    await userEvent.click(page.getByRole('button', { name: 'Shuffle and start again' }));
    http.expectOne('/api/learn/sets/darija/browse').flush({ cards: [BZAF, SHUKRAN] });

    await expect.element(page.getByText('bzaf')).toBeVisible();
    expect(document.activeElement?.classList.contains('card-area')).toBe(true);
  });

  it('goes back to the last card from the end, with the keyboard on it', async () => {
    await open([SHUKRAN]);
    await userEvent.keyboard('{ArrowRight}');

    await userEvent.click(page.getByRole('button', { name: 'Back to the last card' }));

    await expect.element(page.getByText('shukran')).toBeVisible();
    expect(document.activeElement?.classList.contains('card-area')).toBe(true);
  });

  it('browses the labels from the address, and filters there', async () => {
    const { request } = await open([SHUKRAN], '/?labels=3');
    expect(request.request.params.get('labels')).toBe('3');

    await userEvent.click(page.getByText(/^Labels to browse:/));
    await userEvent.click(page.getByRole('group', { name: 'Labels to browse' }).getByRole('button', { name: 'Shopping & souk' }));
    const filtered = http.expectOne(req => req.url === '/api/learn/sets/darija/browse');
    expect(filtered.request.params.get('labels')).toBe('2,3');
    filtered.flush({ cards: [] });

    await expect.element(page.getByRole('heading', { name: 'No cards to browse' })).toBeVisible();
    await expect.element(page.getByText('No cards have these labels yet.')).toBeVisible();
  });

  it('tells a learner there are no cards yet, without sending them to capture', async () => {
    await open([], '/', ['can_view set:darija']);

    await expect.element(page.getByRole('heading', { name: 'No cards to browse' })).toBeVisible();
    await expect.element(page.getByText('There are no cards for you to learn yet.')).toBeVisible();
    expect(page.getByRole('link', { name: 'Capture words' }).elements()).toHaveLength(0);
  });

  it('says what the empty page is for only once it knows who is there, so the text does not change', async () => {
    const fixture = TestBed.createComponent(BrowsePageComponent);
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(LOGGED_IN);
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/browse').flush({ cards: [] });

    await expect.element(page.getByRole('heading', { name: 'No cards to browse' })).toBeVisible();
    expect(page.getByText('There are no cards for you to learn yet.').elements()).toHaveLength(0);

    await vi.waitFor(() => expect(answerAccess(http, ADMIN_ACCESS)).toBe(1));
    await fixture.whenStable();
    await expect.element(page.getByRole('link', { name: 'Capture words' })).toBeVisible();
    expect(page.getByText('There are no cards for you to learn yet.').elements()).toHaveLength(0);
  });

  it('sends an editor without cards to capture', async () => {
    await open([]);

    await expect.element(page.getByRole('link', { name: 'Capture words' })).toBeVisible();
  });

  it('offers to try again when the cards could not be loaded', async () => {
    const fixture = TestBed.createComponent(BrowsePageComponent);
    await answerSession();
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/browse').flush({ message: 'Server down' }, { status: 502, statusText: 'Bad Gateway' });
    await fixture.whenStable();

    await expect.element(page.getByRole('alert')).toHaveTextContent('Server down');
    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    http.expectOne('/api/learn/sets/darija/browse').flush({ cards: [BZAF] });
    await expect.element(page.getByText('bzaf')).toBeVisible();
  });

  it('gives the keyboard to what shows after trying again, and leaves it on the filter later', async () => {
    const fixture = TestBed.createComponent(BrowsePageComponent);
    await answerSession();
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/browse').flush({ message: 'Server down' }, { status: 502, statusText: 'Bad Gateway' });
    await fixture.whenStable();

    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    http.expectOne('/api/learn/sets/darija/browse').flush({ cards: [] });
    await expect.element(page.getByRole('heading', { name: 'No cards to browse' })).toHaveFocus();

    await userEvent.click(page.getByText(/^Labels to browse:/));
    await userEvent.click(page.getByRole('button', { name: 'Food & drink' }));
    http.expectOne(req => req.url === '/api/learn/sets/darija/browse').flush({ cards: [SHUKRAN] });
    await expect.element(page.getByText('shukran')).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Food & drink' })).toHaveFocus();
  });
});
