import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { page, userEvent } from 'vitest/browser';
import type { LearnCardDto, LearnLabelDto, SessionDto } from '@jost/models';
import { answerLanguages, darijaOnly } from '@jost/learn/state/testing';
import { ADMIN_ACCESS, answerAccess } from '@jost/shared/testing';
import { CardsPageComponent } from './cards-page.component';

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };
const LABELS: LearnLabelDto[] = [{ id: 3, name: 'Food & drink', color: 'sand' }];
const CARD: LearnCardDto = {
  id: 'c0',
  language: 'darija',
  front: 'kelma',
  back: 'word',
  usage: null,
  example: null,
  sourceId: 's1',
  startMs: 0,
  endMs: 900,
  clip: 'c0-1.m4a',
  due: '2026-12-19T10:00:00.000Z',
  status: 'review',
  reps: 1,
  lapses: 0,
  lastReviewAt: '2026-12-18T10:00:00.000Z',
  createdAt: '2026-12-18T10:00:00.000Z',
  labelIds: [],
};

describe('CardsPageComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: '', component: CardsPageComponent }], withComponentInputBinding()), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The cards each way loads: every one of the language for listening, those of the labels for flipping. */
  function cardsAsked() {
    const request = http.expectOne(req => req.url === '/api/learn/sets/darija/browse');
    request.flush({ cards: [] });
    return request;
  }

  it('flips by default and switches to listening and back, keeping the labels', async () => {
    const harness = await RouterTestingHarness.create('/?labels=3');
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(LOGGED_IN);
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly([3]));
    await vi.waitFor(() => expect(answerAccess(http, ADMIN_ACCESS)).toBe(1));
    expect(cardsAsked().request.params.get('labels')).toBe('3');
    await harness.fixture.whenStable();

    const ways = page.getByRole('navigation', { name: 'Ways through the cards' });
    await expect.element(ways.getByRole('link', { name: 'Flip' })).toHaveAttribute('aria-current', 'page');
    await expect.element(page.getByRole('heading', { name: 'No cards to browse' })).toBeVisible();

    await userEvent.click(ways.getByRole('link', { name: 'Listen' }));
    expect(cardsAsked().request.params.has('labels')).toBe(false);
    await expect.element(page.getByRole('heading', { name: 'No cards to listen to' })).toBeVisible();
    await expect.element(ways.getByRole('link', { name: 'Listen' })).toHaveAttribute('aria-current', 'page');
    expect(TestBed.inject(Router).url).toBe('/?labels=3&mode=listen');

    await userEvent.click(ways.getByRole('link', { name: 'Flip' }));
    cardsAsked();
    await expect.element(page.getByRole('heading', { name: 'No cards to browse' })).toBeVisible();
    expect(TestBed.inject(Router).url).toBe('/?labels=3');
  });

  it('takes the keys after a way is picked with the keyboard', async () => {
    const harness = await RouterTestingHarness.create('/');
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(LOGGED_IN);
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly([3]));
    await vi.waitFor(() => expect(answerAccess(http, ADMIN_ACCESS)).toBe(1));
    cardsAsked();
    await harness.fixture.whenStable();

    const listen = page.getByRole('navigation', { name: 'Ways through the cards' }).getByRole('link', { name: 'Listen' });
    (listen.element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    const cards = ['Thank you', 'A lot', 'Bread', 'Hello'].map((back, index) => ({ ...CARD, id: `c${index}`, clip: `c${index}-1.m4a`, back }));
    http.expectOne(req => req.url === '/api/learn/sets/darija/browse').flush({ cards });
    await expect.element(page.getByRole('heading', { name: 'What does it mean?' })).toBeVisible();
    await expect.element(listen).toHaveFocus();

    await userEvent.keyboard('1');

    await expect.element(page.getByRole('button', { name: 'Next' })).toBeVisible();
  });

  it('opens listening from the address', async () => {
    await RouterTestingHarness.create('/?mode=listen');
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(LOGGED_IN);
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly([3]));
    await vi.waitFor(() => expect(answerAccess(http, ADMIN_ACCESS)).toBe(1));
    cardsAsked();

    await expect.element(page.getByRole('heading', { name: 'No cards to listen to' })).toBeVisible();
  });
});
