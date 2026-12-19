import { catchError, EMPTY, from, Observable, switchMap } from 'rxjs';
import { LEARN_CLIP_CACHE } from '@jost/shared';

/**
 * Plays a card's clip to its end; unsubscribing stops it. Completes at once
 * when the browser refuses (no sound allowed before the first tap) or the
 * clip cannot be had: there is nothing to stop then.
 *
 * Clips saved for offline use (ADR 0018) play from a blob URL: Safari asks
 * for audio in byte ranges, which a cached response does not answer. Online
 * the clip plays from its URL right away, so the tap that asked for it still
 * counts for Safari's rule on sound; only when that fails (Wi-Fi without
 * internet, a captive portal) does the saved one play. Offline the saved one
 * plays first.
 */
export function playClip(url: string): Observable<never> {
  if (typeof caches === 'undefined') return play(url).pipe(catchError(() => EMPTY));
  if (!navigator.onLine) return fromDevice(url, () => play(url).pipe(catchError(() => EMPTY)));
  return play(url).pipe(catchError(() => fromDevice(url, () => EMPTY)));
}

/** The saved clip, or what `missing` gives when there is none. */
function fromDevice(url: string, missing: () => Observable<never>): Observable<never> {
  return from(caches.match(url, { cacheName: LEARN_CLIP_CACHE }).then(hit => hit?.blob())).pipe(
    switchMap(blob => {
      if (!blob) return missing();
      return new Observable<never>(subscriber => {
        const local = URL.createObjectURL(blob);
        const subscription = play(local)
          .pipe(catchError(() => EMPTY))
          .subscribe(subscriber);
        return () => {
          subscription.unsubscribe();
          URL.revokeObjectURL(local);
        };
      });
    }),
    catchError(() => missing()),
  );
}

/** Errors when the clip cannot be loaded; a refusal to play sound completes. */
function play(url: string): Observable<never> {
  return new Observable<never>(subscriber => {
    const clip = new Audio(url);
    clip.onended = () => subscriber.complete();
    clip.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'NotAllowedError') subscriber.complete();
      else subscriber.error(error);
    });
    return () => {
      clip.onended = null;
      clip.pause();
    };
  });
}
