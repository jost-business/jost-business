import { computed, inject, InjectionToken } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { distinctUntilChanged, EMPTY, Observable, retry, share, switchMap, timer } from 'rxjs';
import { API_BASE_URL } from '../services/api';
import { AuthStore } from './auth.store';

/**
 * What the API tells an account's open tabs:
 * - `access-changed`: its roles, sets or login changed (ADR 0012);
 * - `wishes-changed`: a word wish of a set it learns or speaks was made,
 *   withdrawn or recorded (ADR 0014);
 * - `meals-changed`: one of its meals was added, estimated, confirmed or
 *   deleted (ADR 0021);
 * - `reconnected`: the stream was away and is back. Whatever happened
 *   meanwhile was never sent, so anything may have changed.
 */
export type AccountEvent = 'access-changed' | 'wishes-changed' | 'meals-changed' | 'reconnected';

const NAMED_EVENTS = ['access-changed', 'wishes-changed', 'meals-changed'] as const satisfies AccountEvent[];

/**
 * Opens the logged-in account's event stream (Server-Sent Events) when
 * subscribed to and closes it on unsubscribe. A token, so tests send their
 * own events instead of opening a stream.
 *
 * Each call gives a new Observable. Subscribing to the same one again (a
 * retry) is `reconnected` once connected.
 */
export const ACCESS_EVENTS = new InjectionToken<() => Observable<AccountEvent>>('ACCESS_EVENTS', {
  providedIn: 'root',
  factory: () => {
    const apiBaseUrl = inject(API_BASE_URL);
    return () => {
      let connectedBefore = false;
      return new Observable<AccountEvent>(subscriber => {
        // Same origin: the session cookie goes along without withCredentials
        // Past the service worker (no headers here): without a connection
        // its own 504 closes the stream, where the browser would reconnect by itself
        const source = new EventSource(`${apiBaseUrl}/access/v1/events?ngsw-bypass=true`);
        for (const name of NAMED_EVENTS) source.addEventListener(name, () => subscriber.next(name));
        source.addEventListener('open', () => {
          if (connectedBefore) subscriber.next('reconnected');
          connectedBefore = true;
        });
        // The browser reconnects by itself only after a dropped connection.
        // An answer other than 200 (nginx's 502 while the API restarts, a
        // 401 once the session ended) closes it for good: say so, the
        // subscriber decides whether to try again
        source.addEventListener('error', () => {
          if (source.readyState === EventSource.CLOSED) subscriber.error(new Error('The access event stream was closed'));
        });
        return () => source.close();
      });
    };
  },
});

/**
 * The events of whoever is logged in, through one stream per tab shared by
 * every store that listens; logging out or in closes it. A stream the
 * server refused (the API restarting) is opened again, waiting longer each
 * time up to a minute; once connected again it is `reconnected`.
 */
export const ACCOUNT_EVENTS = new InjectionToken<Observable<AccountEvent>>('ACCOUNT_EVENTS', {
  providedIn: 'root',
  factory: () => {
    const auth = inject(AuthStore);
    const open = inject(ACCESS_EVENTS);
    return toObservable(computed(() => auth.user()?.id)).pipe(
      distinctUntilChanged(),
      switchMap(account =>
        account ? open().pipe(retry({ delay: (_, attempt) => timer(Math.min(60_000, 1000 * 2 ** attempt)), resetOnSuccess: true })) : EMPTY,
      ),
      share(),
    );
  },
});

/**
 * What a tab does after its access changed, once the session was checked
 * and the decisions dropped. Apps that route provide `provideAccessRecheck()`
 * (access.guard.ts), so their route guards decide again; the header element
 * has no routes, and does not load the router for nothing.
 */
export const AFTER_ACCESS_CHANGED = new InjectionToken<() => void>('AFTER_ACCESS_CHANGED', {
  providedIn: 'root',
  factory: () => () => undefined,
});
