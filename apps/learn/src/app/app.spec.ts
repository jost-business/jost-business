import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import type { LearnReviewQueueDto, SessionDto } from '@jost/models';
import { LOGIN_PAGE } from '@jost/shared';
import { page } from 'vitest/browser';
import { App } from './app';
import { LEARN_ROUTES } from './app.routes';

@Component({ template: '<h1>Log in</h1>' })
class FakeLoginPage {}

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };
const EMPTY_QUEUE: LearnReviewQueueDto = { cards: [], newLeftToday: 7 };

describe('learn app', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        // The real login page belongs to another app; a stand-in route shows the redirect
        provideRouter([{ path: 'login', component: FakeLoginPage }, ...LEARN_ROUTES]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOGIN_PAGE, useValue: { route: '/login' } },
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
    await expect.element(page.getByRole('status')).toHaveTextContent('0 recordings, 0 cards.');
  });

  // Leaving for the travel app's login page, as in production, is tested with the guard in @jost/shared
  it('lets only logged-in users in, and remembers the page they wanted', async () => {
    await start('/capture', { user: null });

    await expect.element(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
    expect(TestBed.inject(Router).url).toBe('/login?returnUrl=%2Fcapture');
  });

  it('sends unknown paths to the start page', async () => {
    await start('/nothing-here', LOGGED_IN);
    await answer('/api/learn/review-queue', EMPTY_QUEUE);

    expect(TestBed.inject(Router).url).toBe('/');
  });
});
