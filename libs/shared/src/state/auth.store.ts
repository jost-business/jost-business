import { computed, DOCUMENT, inject, linkedSignal } from '@angular/core';
import { HttpClient, httpResource } from '@angular/common/http';
import { catchError, map, type Observable, of, tap } from 'rxjs';
import { signalStore, withComputed, withHooks, withMethods, withProps } from '@ngrx/signals';
import type { SessionDto, UserDto } from '@jost/models';
import { API_BASE_URL } from '../services/api';

/**
 * Who is logged in. The session itself lives in an httpOnly cookie that this
 * code never sees; the store only asks the API whose session it is.
 *
 * Several Angular apps can share a page (the header is its own app) and the
 * site can be open in several tabs. Each has its own store, so every change
 * of the session is announced on a BroadcastChannel and the others follow.
 */
export const AuthStore = signalStore(
  { providedIn: 'root' },

  withProps(() => {
    const apiBaseUrl = inject(API_BASE_URL);
    return {
      _apiBaseUrl: apiBaseUrl,
      _http: inject(HttpClient),
      _session: httpResource<SessionDto>(() => `${apiBaseUrl}/auth/session`),
      _channel: new BroadcastChannel('jost-session'),
    };
  }),

  withComputed(({ _session }) => ({
    /**
     * The user from the last answer of the API. A recheck that fails (offline,
     * the API restarting) keeps the user last read: only the API saying so
     * ends a session here. linkedSignal computes when read, so "last" is what
     * its readers (header, guards) last saw.
     */
    user: linkedSignal<{ failed: boolean; user: UserDto | null }, UserDto | null>({
      source: () => ({ failed: _session.status() === 'error', user: _session.hasValue() ? _session.value().user : null }),
      computation: (current, previous) => (current.failed && previous ? previous.value : current.user),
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
      /** Logs out once subscribed to. */
      logout(): Observable<void> {
        return store._http.post(`${store._apiBaseUrl}/auth/logout`, null).pipe(map(() => changeSession({ user: null })));
      },

      /**
       * Asks the API again whose session this is, once subscribed to, and
       * tells the other apps and tabs. Answers the user, or null when the
       * session has ended. If the API cannot be asked, keeps what it knew.
       */
      recheck(): Observable<UserDto | null> {
        return store._http.get<SessionDto>(`${store._apiBaseUrl}/auth/session`).pipe(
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
