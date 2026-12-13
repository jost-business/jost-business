import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import type { LearnReviewQueueDto, SessionDto } from '@jost/models';
import { LEAVE_APP } from '@jost/shared';
import { page } from 'vitest/browser';
import { App } from './app';
import { LEARN_ROUTES } from './app.routes';

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };
const EMPTY_QUEUE: LearnReviewQueueDto = { cards: [], newLeftToday: 7 };

describe('learn app', () => {
  let http: HttpTestingController;
  let leaveApp: ReturnType<typeof vi.fn<(href: string) => void>>;

  beforeEach(() => {
    leaveApp = vi.fn<(href: string) => void>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(LEARN_ROUTES, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LEAVE_APP, useValue: leaveApp },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Answers a request once the app has made it. */
  async function answer(url: string, body: object): Promise<void> {
    const request = await vi.waitFor(() => {
      const [found] = http.match(url);
      if (!found) throw new Error(`no request to ${url} yet`);
      return found;
    });
    request.flush(body);
  }

  async function start(url: string, session: SessionDto): Promise<void> {
    const fixture = TestBed.createComponent(App);
    // The guard waits for the session, so answer it while the navigation is underway
    const navigation = TestBed.inject(Router).navigateByUrl(url);
    await answer('/api/auth/session', session);
    await navigation;
    await fixture.whenStable();
  }

  it('opens on what is due today and marks the page in the navigation', async () => {
    await start('/', LOGGED_IN);
    await answer('/api/learn/review-queue', EMPTY_QUEUE);

    await expect.element(page.getByRole('heading', { name: 'Learn' })).toBeVisible();
    await expect.element(page.getByRole('status')).toHaveTextContent('0 cards due, 7 new ones left today.');
    await expect.element(page.getByRole('link', { name: 'Learn' })).toHaveAttribute('aria-current', 'page');
    await expect.element(page.getByRole('link', { name: 'Capture' })).not.toHaveAttribute('aria-current');
  });

  it('loads the recordings on the capture page', async () => {
    await start('/capture', LOGGED_IN);
    await answer('/api/learn/sources', []);
    await answer('/api/learn/cards', []);

    await expect.element(page.getByRole('heading', { name: 'Capture' })).toBeVisible();
    await expect.element(page.getByText('No recordings yet. Record a tab or choose a file above.')).toBeVisible();
  });

  it("sends visitors to the site's login page, with the way back", async () => {
    TestBed.createComponent(App);
    // The navigation stays open while the page is left, so it is not awaited
    void TestBed.inject(Router).navigateByUrl('/capture');
    await answer('/api/auth/session', { user: null });

    await vi.waitFor(() => expect(leaveApp).toHaveBeenCalledWith('/login?returnUrl=%2Fcapture'));
  });

  it('sends unknown paths to the start page', async () => {
    await start('/nothing-here', LOGGED_IN);
    await answer('/api/learn/review-queue', EMPTY_QUEUE);

    expect(TestBed.inject(Router).url).toBe('/');
  });
});
