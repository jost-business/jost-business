import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import type { AdminAccountDto, LearnerProgressDto } from '@jost/models';
import { AccountsStore, messageOf } from './accounts.store';

const FATIMA: AdminAccountDto = {
  id: 'f1',
  email: 'fatima@example.com',
  name: 'Fatima',
  admin: false,
  sets: ['german'],
  srs: [],
  speaks: [],
  meals: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  lastLoginAt: null,
  disabledAt: null,
};

describe('AccountsStore', () => {
  let http: HttpTestingController;
  let store: InstanceType<typeof AccountsStore>;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(AccountsStore);
  });

  afterEach(() => http.verify());

  async function listed(accounts: AdminAccountDto[]): Promise<void> {
    TestBed.tick();
    http.expectOne('/api/admin/accounts').flush(accounts);
    await vi.waitFor(() => expect(store.accounts()).toEqual(accounts));
  }

  it('lists the accounts and puts a new one into the list', async () => {
    await listed([]);

    const created = firstValueFrom(
      store.create({ email: FATIMA.email, name: 'Fatima', password: 'Secret pass!', admin: false, sets: ['german'], srs: [], speaks: [], meals: false }),
    );
    const request = http.expectOne('/api/admin/accounts');
    expect(request.request.method).toBe('POST');
    request.flush(FATIMA);

    await expect(created).resolves.toEqual(FATIMA);
    expect(store.accounts()).toEqual([FATIMA]);
  });

  it('replaces an account with what the API stored', async () => {
    await listed([FATIMA]);

    const deactivated = { ...FATIMA, disabledAt: '2026-12-18T08:00:00.000Z' };
    const done = firstValueFrom(store.deactivate('f1'));
    http.expectOne({ method: 'POST', url: '/api/admin/accounts/f1/deactivate' }).flush(deactivated);
    await done;

    expect(store.accounts()).toEqual([deactivated]);
  });

  it('shows the progress of the account asked for, and not the one before while it loads', async () => {
    await listed([FATIMA]);
    const progress: LearnerProgressDto = { accountId: 'f1', lastLoginAt: null, sets: [] };

    store.showProgress('f1');
    TestBed.tick();
    http.expectOne('/api/admin/accounts/f1/progress').flush(progress);
    await vi.waitFor(() => expect(store.progress()).toEqual(progress));

    store.showProgress('f2');
    TestBed.tick();
    expect(store.progress()).toBeUndefined();
    http.expectOne('/api/admin/accounts/f2/progress').flush({ ...progress, accountId: 'f2' });
  });

  it("tells the API's message, or that the server could not be reached", () => {
    expect(messageOf(new HttpErrorResponse({ status: 409, error: { message: 'There is an account with this e-mail already' } }))).toBe(
      'There is an account with this e-mail already',
    );
    expect(messageOf(new HttpErrorResponse({ status: 0 }))).toContain('could not be reached');
    expect(messageOf(new Error('x'))).toBe('Something went wrong. Try again.');
  });

  it('loads the progress afresh when the same learner is shown again', async () => {
    await listed([FATIMA]);
    const progress: LearnerProgressDto = { accountId: 'f1', lastLoginAt: null, sets: [] };
    store.showProgress('f1');
    TestBed.tick();
    http.expectOne('/api/admin/accounts/f1/progress').flush(progress);
    await vi.waitFor(() => expect(store.progress()).toEqual(progress));

    store.showProgress('f1');
    TestBed.tick();
    http.expectOne('/api/admin/accounts/f1/progress').flush({ ...progress, lastLoginAt: '2026-12-18T08:00:00.000Z' });
    await vi.waitFor(() => expect(store.progress()?.lastLoginAt).toBe('2026-12-18T08:00:00.000Z'));
  });

  it('loads the list afresh each time it is shown, and an account on its own', async () => {
    await listed([]);
    store.showAccounts();
    TestBed.tick();
    http.expectOne('/api/admin/accounts').flush([FATIMA]);
    await vi.waitFor(() => expect(store.accounts()).toEqual([FATIMA]));

    store.showAccount('f1');
    TestBed.tick();
    http.expectOne('/api/admin/accounts/f1').flush(FATIMA);
    await vi.waitFor(() => expect(store.account()).toEqual(FATIMA));

    // A change shows on its page at once
    const renamed = firstValueFrom(store.change('f1', { name: 'Fatima Z.', admin: false, sets: ['german'], srs: [], speaks: [], meals: false }));
    http.expectOne({ method: 'PUT', url: '/api/admin/accounts/f1' }).flush({ ...FATIMA, name: 'Fatima Z.' });
    await renamed;
    expect(store.account()?.name).toBe('Fatima Z.');
  });
});
