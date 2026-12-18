import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import type { SessionDto } from '@jost/models';
import { ACCESS_EVENTS, LEAVE_APP } from '@jost/shared';
import { ADMIN_ACCESS, answerAccess } from '@jost/shared/testing';
import { NEVER } from 'rxjs';
import { page } from 'vitest/browser';
import { App } from './app';
import { APP_ROUTES } from './app.routes';

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

describe('admin app', () => {
  let http: HttpTestingController;
  let leaveApp: ReturnType<typeof vi.fn<(href: string) => void>>;

  beforeEach(() => {
    leaveApp = vi.fn<(href: string) => void>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(APP_ROUTES, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LEAVE_APP, useValue: leaveApp },
        { provide: ACCESS_EVENTS, useValue: () => NEVER },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(App);
    document.body.appendChild(fixture.nativeElement);
  });

  async function start(session: SessionDto, access: readonly string[] = ADMIN_ACCESS): Promise<void> {
    void TestBed.inject(Router).navigateByUrl('/');
    await vi.waitFor(() => http.expectOne('/api/auth/session').flush(session));
    if (session.user) await vi.waitFor(() => expect(answerAccess(http, access)).toBeGreaterThan(0));
  }

  it('shows an admin the accounts', async () => {
    await start(LOGGED_IN);

    await vi.waitFor(() => http.expectOne('/api/admin/accounts').flush([]));
    await expect.element(page.getByRole('heading', { level: 1, name: 'Accounts' })).toBeVisible();
  });

  it('sends an account that is no admin to the start page of the site', async () => {
    await start(LOGGED_IN, ['can_view set:german']);

    await vi.waitFor(() => expect(leaveApp).toHaveBeenCalledWith('/'));
    expect(http.match('/api/admin/accounts')).toHaveLength(0);
  });

  it('sends visitors to the login page', async () => {
    await start({ user: null });

    await vi.waitFor(() => expect(leaveApp).toHaveBeenCalledWith('/login?returnUrl=%2F'));
  });
});
