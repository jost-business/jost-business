import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { page, userEvent } from 'vitest/browser';
import type { AdminAccountDto, LearnerProgressDto } from '@jost/models';
import { ADMIN_ROUTES } from './admin.routes';

const FATIMA: AdminAccountDto = {
  id: 'f1',
  email: 'fatima@example.com',
  name: 'Fatima',
  admin: false,
  sets: [],
  srs: [],
  speaks: [],
  meals: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  lastLoginAt: null,
  disabledAt: null,
};

describe('admin pages', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter(ADMIN_ROUTES, withComponentInputBinding())],
    });
    http = TestBed.inject(HttpTestingController);
  });

  /** Opens a page and answers what it loads: the list, and the account its page shows. */
  async function open(url: string, accounts: AdminAccountDto[] = [FATIMA]) {
    const harness = await RouterTestingHarness.create();
    const shown = harness.navigateByUrl(url);
    const accountId = /^\/accounts\/([^/]+)$/.exec(url)?.[1];
    if (accountId && accountId !== 'new') {
      await vi.waitFor(() => http.expectOne(`/api/admin/accounts/${accountId}`).flush(accounts.find(account => account.id === accountId) ?? null));
    } else {
      await vi.waitFor(() => http.expectOne('/api/admin/accounts').flush(accounts));
    }
    await shown;
    for (const session of http.match('/api/auth/session')) session.flush({ user: { id: 'me', email: 'me@example.com', name: 'Me' } });
    harness.detectChanges();
    return harness;
  }

  it('creates an account, assigns German and opens it', async () => {
    await open('/accounts/new');

    await userEvent.fill(page.getByRole('textbox', { name: 'E-mail' }), 'fatima@example.com');
    await userEvent.fill(page.getByRole('textbox', { name: 'Name' }), 'Fatima');
    await userEvent.fill(page.getByLabelText('Password'), 'Long enough!');
    await userEvent.click(page.getByRole('group', { name: 'Learns' }).getByRole('checkbox', { name: 'German' }));
    await userEvent.click(page.getByRole('button', { name: 'Create account' }));

    const request = await vi.waitFor(() => http.expectOne({ method: 'POST', url: '/api/admin/accounts' }));
    expect(request.request.body).toEqual({
      email: 'fatima@example.com',
      name: 'Fatima',
      password: 'Long enough!',
      admin: false,
      sets: ['german'],
      srs: [],
      speaks: [],
      meals: false,
    });
    request.flush({ ...FATIMA, sets: ['german'] });

    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/accounts/f1'));
    await vi.waitFor(() => http.expectOne('/api/admin/accounts/f1').flush({ ...FATIMA, sets: ['german'] }));
    await expect.element(page.getByRole('heading', { level: 1, name: 'Fatima' })).toBeVisible();
    await expect.element(page.getByRole('group', { name: 'Learns' }).getByRole('checkbox', { name: 'German' })).toBeChecked();
  });

  it("shows the API's refusal on the form", async () => {
    await open('/accounts/new');

    await userEvent.fill(page.getByRole('textbox', { name: 'E-mail' }), 'fatima@example.com');
    await userEvent.fill(page.getByRole('textbox', { name: 'Name' }), 'Fatima');
    await userEvent.fill(page.getByLabelText('Password'), 'Long enough!');
    await userEvent.click(page.getByRole('button', { name: 'Create account' }));
    http.expectOne('/api/admin/accounts').flush({ message: 'There is an account with this e-mail already' }, { status: 409, statusText: 'Conflict' });

    await expect.element(page.getByRole('alert')).toHaveTextContent('There is an account with this e-mail already');
  });

  it('deactivates an account from the list and tells when the API refuses', async () => {
    await open('/');

    await userEvent.click(page.getByRole('button', { name: 'Deactivate Fatima' }));
    await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }));
    http
      .expectOne({ method: 'POST', url: '/api/admin/accounts/f1/deactivate' })
      .flush({ message: 'The site needs at least one active admin: make someone else an admin first' }, { status: 409, statusText: 'Conflict' });

    await expect.element(page.getByRole('alert')).toHaveTextContent('The site needs at least one active admin: make someone else an admin first');
    await userEvent.click(page.getByRole('button', { name: 'Deactivate Fatima' }));
    await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }));
    http.expectOne('/api/admin/accounts/f1/deactivate').flush({ ...FATIMA, disabledAt: '2026-12-18T08:00:00.000Z' });

    await expect.element(page.getByRole('button', { name: 'Reactivate Fatima' })).toBeVisible();
  });

  it('sets a new password and says so', async () => {
    await open('/accounts/f1');

    await userEvent.fill(page.getByLabelText('New password'), 'Another one!');
    await userEvent.fill(page.getByLabelText('Repeat the new password'), 'Another one!');
    await userEvent.click(page.getByRole('button', { name: 'Set password' }));
    const request = http.expectOne({ method: 'PUT', url: '/api/admin/accounts/f1/password' });
    expect(request.request.body).toEqual({ password: 'Another one!' });
    request.flush(null, { status: 204, statusText: 'No Content' });

    await expect.element(page.getByText('The new password is set. Tell it to Fatima.')).toBeVisible();
    await expect.element(page.getByLabelText('New password')).toHaveValue('');
  });

  it("shows a learner's progress", async () => {
    await open('/accounts/f1/progress', [{ ...FATIMA, sets: ['german'] }]);
    const progress: LearnerProgressDto = { accountId: 'f1', lastLoginAt: null, sets: [] };
    await vi.waitFor(() => http.expectOne('/api/admin/accounts/f1/progress').flush(progress));

    await expect.element(page.getByRole('heading', { level: 1, name: 'Progress of Fatima' })).toBeVisible();
    await expect.element(page.getByText('This account learns no set.')).toBeVisible();
  });

  it('shows why an account could not be loaded', async () => {
    const harness = await RouterTestingHarness.create();
    const shown = harness.navigateByUrl('/accounts/f9');
    await vi.waitFor(() => http.expectOne('/api/admin/accounts/f9').flush({ message: 'No such account' }, { status: 404, statusText: 'Not Found' }));
    await shown;
    harness.detectChanges();

    await expect.element(page.getByRole('alert')).toHaveTextContent('The account could not be loaded: No such account');
  });
});
