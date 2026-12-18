import { computed, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse, httpResource } from '@angular/common/http';
import { patchState, signalStore, withComputed, withMethods, withProps, withState } from '@ngrx/signals';
import { map, type Observable, tap } from 'rxjs';
import type { AdminAccountChanges, AdminAccountCreate, AdminAccountDto, LearnerProgressDto } from '@jost/models';
import { API_BASE_URL } from '@jost/shared';

/**
 * The accounts of the site for the admin app (ADR 0013): the list, changes
 * to one, and a learner's progress. Reads are httpResources; every change is
 * a cold Observable the page subscribes to, and its answer replaces the
 * account in the list, so the list shows what the API stored.
 */
export const AccountsStore = signalStore(
  { providedIn: 'root' },

  withState({
    /** The account whose progress is shown; null while none is. */
    progressOf: null as string | null,
    /** The account whose page is open; null while none is. */
    accountOf: null as string | null,
  }),

  withProps(store => {
    const apiBaseUrl = inject(API_BASE_URL);
    const accountsUrl = `${apiBaseUrl}/admin/accounts`;
    return {
      _http: inject(HttpClient),
      _accountsUrl: accountsUrl,
      _accounts: httpResource<AdminAccountDto[]>(() => accountsUrl, { defaultValue: [] }),
      // Read on its own: an account another admin made since the list loaded is not in it
      _account: httpResource<AdminAccountDto>(() => {
        const id = store.accountOf();
        return id ? `${accountsUrl}/${encodeURIComponent(id)}` : undefined;
      }),
      _progress: httpResource<LearnerProgressDto>(() => {
        const id = store.progressOf();
        return id ? `${accountsUrl}/${encodeURIComponent(id)}/progress` : undefined;
      }),
    };
  }),

  withComputed(({ _accounts, _account, _progress, progressOf, accountOf }) => ({
    /** The account whose page is open, as last stored; never another's while it loads. */
    account: computed(() => {
      const shown = _account.hasValue() ? _account.value() : undefined;
      return shown?.id === accountOf() ? shown : undefined;
    }),
    accountLoading: _account.isLoading,
    accountError: computed(() => (_account.error() ? messageOf(_account.error()) : null)),
    accounts: _accounts.value,
    accountsLoading: _accounts.isLoading,
    accountsError: computed(() => (_accounts.error() ? messageOf(_accounts.error()) : null)),
    /** The progress of the account asked for, never another's while it loads. */
    progress: computed(() => {
      const shown = _progress.hasValue() ? _progress.value() : undefined;
      return shown?.accountId === progressOf() ? shown : undefined;
    }),
    progressLoading: _progress.isLoading,
    progressError: computed(() => (_progress.error() ? messageOf(_progress.error()) : null)),
  })),

  withMethods(store => {
    const url = (id: string) => `${store._accountsUrl}/${encodeURIComponent(id)}`;
    /** Puts the account as the API answered it into the list, and on its page. */
    const keep = (account: AdminAccountDto) => {
      store._accounts.update(accounts =>
        accounts.some(known => known.id === account.id) ? accounts.map(known => (known.id === account.id ? account : known)) : [...accounts, account],
      );
      if (store.accountOf() === account.id) store._account.set(account);
    };

    return {
      /** Loads the account's progress, afresh each time it is shown. */
      showProgress(id: string): void {
        if (store.progressOf() === id) store._progress.reload();
        else patchState(store, { progressOf: id });
      },

      /** Loads the account for its page, afresh each time it opens. */
      showAccount(id: string): void {
        if (store.accountOf() === id) store._account.reload();
        else patchState(store, { accountOf: id });
      },

      /** Loads the list again when it is shown: another admin may have changed it. */
      showAccounts(): void {
        if (store._accounts.hasValue()) store._accounts.reload();
      },

      create(account: AdminAccountCreate): Observable<AdminAccountDto> {
        return store._http.post<AdminAccountDto>(store._accountsUrl, account).pipe(tap(keep));
      },

      change(id: string, changes: AdminAccountChanges): Observable<AdminAccountDto> {
        return store._http.put<AdminAccountDto>(url(id), changes).pipe(tap(keep));
      },

      /** Sets a new password; the account's sessions end. */
      setPassword(id: string, password: string): Observable<void> {
        return store._http.put(`${url(id)}/password`, { password }).pipe(map(() => undefined));
      },

      deactivate(id: string): Observable<AdminAccountDto> {
        return store._http.post<AdminAccountDto>(`${url(id)}/deactivate`, null).pipe(tap(keep));
      },

      reactivate(id: string): Observable<AdminAccountDto> {
        return store._http.post<AdminAccountDto>(`${url(id)}/reactivate`, null).pipe(tap(keep));
      },
    };
  }),
);

/** What to tell the admin about a failed request: the API's message when it sent one. */
export function messageOf(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const message = (error.error as { message?: unknown } | null)?.message;
    if (typeof message === 'string' && error.status > 0) return message;
    if (error.status === 0) return 'The server could not be reached. Check the connection and try again.';
  }
  return 'Something went wrong. Try again.';
}
