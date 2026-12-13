import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, type Routes } from '@angular/router';
import type { SessionDto } from '@jost/models';
import { authGuard } from './auth.guard';
import { LEAVE_APP, LOGIN_PAGE, type LoginPage } from './login-page';

@Component({ template: '<h1>Private</h1>' })
class PrivatePage {}

@Component({ template: '<h1>Log in</h1>' })
class LoginPageStub {}

// Like the learn app: everything needs a login, unknown paths go to the start
const ROUTES: Routes = [
  { path: 'login', component: LoginPageStub },
  { path: '', pathMatch: 'full', canMatch: [authGuard], component: PrivatePage },
  { path: 'cards', canMatch: [authGuard], component: PrivatePage },
  { path: '**', redirectTo: '' },
];

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

describe('authGuard', () => {
  let leaveApp: ReturnType<typeof vi.fn<(href: string) => void>>;

  function setUp(loginPage: LoginPage): void {
    leaveApp = vi.fn<(href: string) => void>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(ROUTES),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LOGIN_PAGE, useValue: loginPage },
        { provide: LEAVE_APP, useValue: leaveApp },
      ],
    });
  }

  /**
   * Starts a navigation and answers the session question it waits for. The
   * navigation comes back wrapped: it may never end, and awaiting a returned
   * Promise directly would wait for it.
   */
  async function navigate(url: string, session: SessionDto): Promise<{ done: Promise<boolean> }> {
    const navigation = TestBed.inject(Router).navigateByUrl(url);
    const http = TestBed.inject(HttpTestingController);
    const request = await vi.waitFor(() => {
      const [found] = http.match('/api/auth/session');
      if (!found) throw new Error('no session request yet');
      return found;
    });
    request.flush(session);
    return { done: navigation };
  }

  it('lets a logged-in user in', async () => {
    setUp({ href: '/travel/login' });

    const { done } = await navigate('/cards', LOGGED_IN);

    await expect(done).resolves.toBe(true);
    expect(TestBed.inject(Router).url).toBe('/cards');
  });

  it('sends a visitor to a login route of this app, with the page to come back to', async () => {
    setUp({ route: '/login' });

    await (
      await navigate('/cards', { user: null })
    ).done;

    expect(TestBed.inject(Router).url).toBe('/login?returnUrl=%2Fcards');
  });

  it('leaves for the login page of another app once, keeping the page to come back to', async () => {
    setUp({ href: '/travel/login' });

    await navigate('/cards', { user: null });
    await vi.waitFor(() => expect(leaveApp).toHaveBeenCalled());
    // A catch-all route must not run the guard again for another page
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(leaveApp.mock.calls).toEqual([['/travel/login?returnUrl=%2Fcards']]);
  });
});
