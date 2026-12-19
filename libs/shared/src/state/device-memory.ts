import { HttpErrorResponse } from '@angular/common/http';
import { from, Observable } from 'rxjs';
import type { UserDto } from '@jost/models';

/**
 * How long the device trusts what the API last said about the account, when
 * the API cannot be asked: as long as a session lasts on the server.
 */
export const OFFLINE_DAYS = 30;

/** Where the learn app keeps the cards and clips saved for offline use (ADR 0018). */
export const LEARN_OFFLINE_DATABASE = 'jost-learn';
export const LEARN_CLIP_CACHE = 'learn-clips';

/**
 * Sent with every request to the API whose failure must show as one. The
 * Angular service worker answers a request it cannot fetch with its own
 * 504, which looks like an answer of the API (nginx sends 504 too when the
 * API is slow); past the worker, a request without a connection fails with
 * status 0, which isOffline() tells apart. The API is never cached by the
 * worker anyway.
 */
export const BYPASS_SERVICE_WORKER = { 'ngsw-bypass': 'true' } as const;

/** A request that got no answer at all: no connection, not an answer of the API (401, 429, 502). */
export function isOffline(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 0;
}

const SESSION_KEY = 'jost.offline.session';
const FORGOTTEN_CHANNEL = 'jost-device';
const ANSWERS_KEY = 'jost.offline.answers';
const DAY = 24 * 60 * 60 * 1000;

interface Remembered<T> {
  /** When the API last confirmed it, in milliseconds since the epoch. */
  savedAt: number;
  value: T;
}

/** Only what the header shows: the e-mail address stays off the device. */
type RememberedUser = Pick<UserDto, 'id' | 'name'>;

interface RememberedAnswers {
  account: string;
  decisions: Record<string, boolean>;
}

// Storage may be turned off (private modes, strict settings): then nothing
// is remembered, and without the API the app knows no one, as before
function write<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), value } satisfies Remembered<T>));
  } catch {
    // See above
  }
}

function read<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return undefined;
    const remembered = JSON.parse(raw) as Remembered<T>;
    return Date.now() - remembered.savedAt <= OFFLINE_DAYS * DAY ? remembered.value : undefined;
  } catch {
    return undefined;
  }
}

function remove(...keys: string[]): void {
  try {
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    // See write()
  }
}

/**
 * Keeps what the API last said about the logged-in account (who it is, what
 * it may do), so the apps still know it when the API cannot be asked: on a
 * plane, with cards saved for offline use (ADR 0018). Only for what a page
 * shows; the API decides on every request whatever the device remembers.
 */
export const deviceMemory = {
  /** The API's answer to whose session this is; no session forgets the account. */
  rememberSession(user: UserDto | null): void {
    if (user) write<RememberedUser>(SESSION_KEY, { id: user.id, name: user.name });
    else remove(SESSION_KEY, ANSWERS_KEY);
  },

  /** The account the API last confirmed, unless that was more than OFFLINE_DAYS ago. */
  recallSession(): UserDto | null {
    const user = read<RememberedUser>(SESSION_KEY);
    return user ? { ...user, email: '' } : null;
  },

  /** Answers of the PDP, added to those kept for the same account. */
  rememberAnswers(account: string, decisions: Record<string, boolean>): void {
    const kept = read<RememberedAnswers>(ANSWERS_KEY);
    const before = kept?.account === account ? kept.decisions : {};
    write<RememberedAnswers>(ANSWERS_KEY, { account, decisions: { ...before, ...decisions } });
  },

  /** The answers kept for the account; none for another one. */
  recallAnswers(account: string): Record<string, boolean> {
    const kept = read<RememberedAnswers>(ANSWERS_KEY);
    return kept?.account === account ? kept.decisions : {};
  },

  /**
   * Forgets everything the device keeps for the account, on logout: the
   * remembered answers, and the cards and clips saved for offline use, so the
   * next person on the device finds none of it. Completes once done; what
   * cannot be removed (storage turned off) is left as it is.
   *
   * Tells the other apps of the page (the header is its own app) and the
   * other tabs, so they stop saving and show nothing saved (forgotten()).
   * `announce: false` only clears, for those that react to it.
   */
  forget({ announce = true }: { announce?: boolean } = {}): Observable<void> {
    remove(SESSION_KEY, ANSWERS_KEY);
    const cleared =
      typeof indexedDB === 'undefined' || typeof caches === 'undefined'
        ? Promise.resolve()
        : Promise.allSettled([
            new Promise<void>(resolve => {
              const request = indexedDB.deleteDatabase(LEARN_OFFLINE_DATABASE);
              // Blocked: an open tab still holds it; it is deleted once that closes
              request.onsuccess = request.onerror = request.onblocked = () => resolve();
            }),
            caches.delete(LEARN_CLIP_CACHE),
          ]).then(() => undefined);
    return from(
      cleared.then(() => {
        if (!announce || typeof BroadcastChannel === 'undefined') return;
        const channel = new BroadcastChannel(FORGOTTEN_CHANNEL);
        channel.postMessage('forgotten');
        channel.close();
      }),
    );
  },

  /** Emits whenever another app of the page or another tab made the device forget. */
  forgotten(): Observable<void> {
    return new Observable<void>(subscriber => {
      if (typeof BroadcastChannel === 'undefined') return undefined;
      const channel = new BroadcastChannel(FORGOTTEN_CHANNEL);
      channel.onmessage = () => subscriber.next();
      return () => channel.close();
    });
  },
};
