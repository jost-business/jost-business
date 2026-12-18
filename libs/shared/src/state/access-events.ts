import { inject, InjectionToken } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../services/api';

/**
 * The logged-in account's access events (ADR 0012): emits whenever its
 * roles, sets or login may have changed. Opens a Server-Sent Events stream
 * when subscribed to and closes it on unsubscribe. A token, so tests send
 * their own events instead of opening a stream.
 *
 * Each call gives a new Observable. Subscribing to the same one again (a
 * retry) counts as a change once connected: whatever changed while it was
 * away was never sent.
 */
export const ACCESS_EVENTS = new InjectionToken<() => Observable<void>>('ACCESS_EVENTS', {
  providedIn: 'root',
  factory: () => {
    const apiBaseUrl = inject(API_BASE_URL);
    return () => {
      let connectedBefore = false;
      return new Observable<void>(subscriber => {
        // Same origin: the session cookie goes along without withCredentials
        const source = new EventSource(`${apiBaseUrl}/access/v1/events`);
        source.addEventListener('access-changed', () => subscriber.next());
        source.addEventListener('open', () => {
          if (connectedBefore) subscriber.next();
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
 * What a tab does after its access changed, once the session was checked
 * and the decisions dropped. Apps that route provide `provideAccessRecheck()`
 * (access.guard.ts), so their route guards decide again; the header element
 * has no routes, and does not load the router for nothing.
 */
export const AFTER_ACCESS_CHANGED = new InjectionToken<() => void>('AFTER_ACCESS_CHANGED', {
  providedIn: 'root',
  factory: () => () => undefined,
});
