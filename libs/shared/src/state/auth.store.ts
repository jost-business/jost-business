import { computed, DOCUMENT, effect, inject, linkedSignal } from '@angular/core';
import { HttpClient, httpResource } from '@angular/common/http';
import { catchError, map, type Observable, of, switchMap, tap, throwError } from 'rxjs';
import { patchState, signalStore, withComputed, withHooks, withMethods, withProps, withState } from '@ngrx/signals';
import type { SessionDto, UserDto } from '@jost/models';
import { API_BASE_URL } from '../services/api';
import { BYPASS_SERVICE_WORKER, deviceMemory, isOffline } from './device-memory';

/**
 * Who is logged in. The session itself lives in an httpOnly cookie that this
 * code never sees; the store only asks the API whose session it is.
 *
 * Several Angular apps can share a page (the header is its own app) and the
 * site can be open in several tabs. Each has its own store, so every change
 * of the session is announced on a BroadcastChannel and the others follow.
 *
 * The device remembers the account the API last confirmed (device-memory.ts),
 * so a page loaded without a connection still knows who uses it (ADR 0018).
 */
export const AuthStore = signalStore(
  { providedIn: 'root' },

  withProps(() => {
    const apiBaseUrl = inject(API_BASE_URL);
    return {
      _apiBaseUrl: apiBaseUrl,
      _http: inject(HttpClient),
      _session: httpResource<SessionDto>(() => ({ url: `${apiBaseUrl}/auth/session`, headers: BYPASS_SERVICE_WORKER })),
      _channel: new BroadcastChannel('jost-session'),
    };
  }),

  withState({
    /** A logout without a connection cleared the device, but the session on the server goes on: the header says so. */
    loggedOutOffline: false,
  }),

  withComputed(({ _session }) => ({
    /**
     * The user from the last answer of the API. A recheck that fails (offline,
     * the API restarting) keeps the user last read: only the API saying so
     * ends a session here. linkedSignal computes when read, so "last" is what
     * its readers (header, guards) last saw. A page loaded without a
     * connection starts with the account the device remembers (ADR 0018).
     * While a recheck after a failure is on its way there is no value
     * either: the user stays as it was then too.
     */
    user: linkedSignal<{ failed: boolean; pending: boolean; offline: boolean; user: UserDto | null }, UserDto | null>({
      source: () => ({
        failed: _session.status() === 'error',
        pending: _session.status() === 'reloading' && !_session.hasValue(),
        offline: isOffline(_session.error()),
        user: _session.hasValue() ? _session.value().user : null,
      }),
      computation: (current, previous) => {
        if (current.pending && previous) return previous.value;
        if (!current.failed) return current.user;
        return previous?.value ?? (current.offline ? deviceMemory.recallSession() : null);
      },
    }),
    /** False until the API has answered whether there is a session. */
    isResolved: computed(() => _session.status() !== 'loading' && _session.status() !== 'idle'),
  })),

  withComputed(({ user }) => ({
    isLoggedIn: computed(() => user() !== null),
  })),

  withMethods(store => {
    /** Sets the session here and tells the other apps and tabs. */
    const changeSession = (session: SessionDto): void => {
      store._session.set(session);
      store._channel.postMessage(session);
    };

    return {
      /**
       * Logs out once subscribed to, and forgets what the device keeps for
       * the account (ADR 0018) before the session ends here. When the API
       * cannot be reached the device forgets all the same, so nothing stays
       * on a device someone leaves; the session on the server stays until it
       * is ended there, so this one errors and stays logged in.
       */
      logout(): Observable<void> {
        patchState(store, { loggedOutOffline: false });
        return store._http.post(`${store._apiBaseUrl}/auth/logout`, null, { headers: BYPASS_SERVICE_WORKER }).pipe(
          catchError((error: unknown) => {
            if (!isOffline(error)) return throwError(() => error);
            return deviceMemory.forget().pipe(
              tap(() => patchState(store, { loggedOutOffline: true })),
              switchMap(() => throwError(() => error)),
            );
          }),
          switchMap(() => deviceMemory.forget()),
          map(() => changeSession({ user: null })),
        );
      },

      /**
       * Asks the API again whose session this is, once subscribed to, and
       * tells the other apps and tabs. Answers the user, or null when the
       * session has ended. If the API cannot be asked, keeps what it knew.
       */
      recheck(): Observable<UserDto | null> {
        return store._http.get<SessionDto>(`${store._apiBaseUrl}/auth/session`, { headers: BYPASS_SERVICE_WORKER }).pipe(
          tap(session => changeSession(session)),
          map(session => session.user),
          catchError(() => of(store.user())),
        );
      },

      /**
       * Forgets the user, for example when the API answered 401 because the
       * session expired.
       */
      sessionEnded(): void {
        changeSession({ user: null });
      },
    };
  }),

  withHooks(store => {
    const document = inject(DOCUMENT);
    // The login page is plain HTML and cannot use the channel, and a session
    // can end on the server: ask again whenever the tab comes back into view
    const recheck = () => {
      if (document.visibilityState === 'visible') store._session.reload();
    };
    return {
      onInit() {
        // Every answer of the API, here or from another tab; a failed one keeps what was there
        effect(() => {
          if (store._session.hasValue()) deviceMemory.rememberSession(store._session.value().user);
        });
        // Another app or tab logged in or out
        store._channel.onmessage = ({ data }: MessageEvent<SessionDto>) => store._session.set(data);
        document.addEventListener('visibilitychange', recheck);
      },
      onDestroy() {
        store._channel.close();
        document.removeEventListener('visibilitychange', recheck);
      },
    };
  }),
);
