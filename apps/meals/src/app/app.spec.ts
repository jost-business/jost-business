import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { NEVER } from 'rxjs';
import { page } from 'vitest/browser';
import type { SessionDto } from '@jost/models';
import { ACCOUNT_EVENTS, LEAVE_APP } from '@jost/shared';
import { answerAccess } from '@jost/shared/testing';
import { App } from './app';
import { APP_ROUTES } from './app.routes';

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

describe('meals app', () => {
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
        { provide: ACCOUNT_EVENTS, useValue: NEVER },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  async function start(url: string, session: SessionDto, access: string[]): Promise<void> {
    // Not awaited: a guard that sends someone away keeps the navigation open
    document.body.appendChild(TestBed.createComponent(App).nativeElement);
    void TestBed.inject(Router).navigateByUrl(url);
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(session);
    if (session.user) await vi.waitFor(() => expect(answerAccess(http, access)).toBeGreaterThan(0));
  }

  it('opens on the day in the address for an account that has the app', async () => {
    await start('/?date=2026-12-24', LOGGED_IN, ['can_view app:meals']);

    (await vi.waitFor(() => http.expectOne('/api/meals?date=2026-12-24'))).flush({ date: '2026-12-24', goalKcal: 1900, meals: [] });
    await expect.element(page.getByRole('heading', { name: 'Thursday, 24 December' })).toBeVisible();
    await expect.element(page.getByText(/1.900 kcal left/)).toBeVisible();
    expect(leaveApp).not.toHaveBeenCalled();
  });

  it('sends visitors and accounts without it away, loading nothing', async () => {
    await start('/', LOGGED_IN, []);

    await vi.waitFor(() => expect(leaveApp).toHaveBeenCalledWith('/'));
    http.expectNone(request => request.url === '/api/meals');
  });
});
