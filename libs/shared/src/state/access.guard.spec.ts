import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { APP_BASE_HREF } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, type Routes } from '@angular/router';
import type { SessionDto } from '@jost/models';
import { accessGuard } from './access.guard';
import { answerAccess } from '../testing/access';
import { LEAVE_APP } from './login-page';

@Component({ template: '<h1>Playground</h1>' })
class PlaygroundPage {}

const ROUTES: Routes = [{ path: 'dashboard', canMatch: [accessGuard('can_view', { type: 'app', id: 'playground' })], component: PlaygroundPage }];

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

describe('accessGuard', () => {
  let leaveApp: ReturnType<typeof vi.fn<(href: string) => void>>;
  let http: HttpTestingController;

  beforeEach(() => {
    leaveApp = vi.fn<(href: string) => void>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(ROUTES),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_BASE_HREF, useValue: '/playground/' },
        { provide: LEAVE_APP, useValue: leaveApp },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  async function navigate(session: SessionDto): Promise<{ done: Promise<boolean> }> {
    const navigation = TestBed.inject(Router).navigateByUrl('/dashboard');
    const request = await vi.waitFor(() => {
      const [found] = http.match('/api/auth/session');
      if (!found) throw new Error('no session request yet');
      return found;
    });
    request.flush(session);
    return { done: navigation };
  }

  it('lets an account in that may open the page', async () => {
    const { done } = await navigate(LOGGED_IN);
    await vi.waitFor(() => expect(answerAccess(http, ['can_view app:playground'])).toBe(1));

    await expect(done).resolves.toBe(true);
    expect(leaveApp).not.toHaveBeenCalled();
  });

  it('sends an account that may not to the start page of the site', async () => {
    await navigate(LOGGED_IN);
    await vi.waitFor(() => expect(answerAccess(http, [])).toBe(1));

    await vi.waitFor(() => expect(leaveApp).toHaveBeenCalledWith('/'));
  });

  it('sends visitors to the login page first, without asking', async () => {
    await navigate({ user: null });

    await vi.waitFor(() => expect(leaveApp).toHaveBeenCalledWith('/login?returnUrl=%2Fplayground%2Fdashboard'));
    expect(http.match('/api/access/v1/evaluations')).toHaveLength(0);
  });
});
