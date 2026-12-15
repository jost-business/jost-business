import { Observable } from 'rxjs';

/**
 * Plays a card's clip to its end; unsubscribing stops it. Completes at once
 * when the browser refuses (no sound allowed before the first tap, file
 * gone): there is nothing to stop then.
 */
export function playClip(url: string): Observable<never> {
  return new Observable<never>(subscriber => {
    const clip = new Audio(url);
    clip.onended = () => subscriber.complete();
    clip.play().catch(() => subscriber.complete());
    return () => {
      clip.onended = null;
      clip.pause();
    };
  });
}
