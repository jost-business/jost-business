import { merge, Observable, take, timer } from 'rxjs';
import { tabRecorderEvents } from './learn-events';

type TabRecorderEvent = ReturnType<(typeof tabRecorderEvents)[keyof typeof tabRecorderEvents]>;

/** The API takes recordings up to 10 minutes; longer ones stop here, not after the upload. */
export const MAX_RECORDING_MS = 10 * 60_000;

/** Opus in WebM where the browser can, else what it chooses; the server converts either. */
const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

/**
 * Records the sound of a browser tab the user picks, until `stop$` emits,
 * the user ends the sharing in the browser's own bar, or 10 minutes are up.
 * Emits started, then finished with the recording, or failed. Unsubscribing
 * ends the recording and throws it away.
 *
 * getDisplayMedia shares sound only together with a picture, so a video
 * track is asked for and stopped at once: only the sound is recorded.
 * Chrome and Edge share a tab's sound; Firefox and Safari share none.
 */
export function recordTab(stop$: Observable<unknown>, now: () => Date = () => new Date()): Observable<TabRecorderEvent> {
  return new Observable<TabRecorderEvent>(subscriber => {
    let stream: MediaStream | undefined;
    let recorder: MediaRecorder | undefined;
    let unsubscribed = false;
    const stopTracks = () => stream?.getTracks().forEach(track => track.stop());
    const fail = (message: string) => {
      stopTracks();
      subscriber.next(tabRecorderEvents.failed({ message }));
      subscriber.complete();
    };

    const record = (shared: MediaStream) => {
      shared.getVideoTracks().forEach(track => track.stop());
      const audio = shared.getAudioTracks();
      if (audio.length === 0) return fail('No sound was shared. Choose a tab and turn on "Share tab audio".');
      if (audio[0].readyState === 'ended') return fail('The sharing ended before the recording started.');

      const mimeType = MIME_TYPES.find(type => MediaRecorder.isTypeSupported(type));
      const active = new MediaRecorder(new MediaStream(audio), mimeType ? { mimeType } : undefined);
      recorder = active;
      const chunks: Blob[] = [];
      const startedAt = now();
      active.ondataavailable = ({ data }) => {
        if (data.size > 0) chunks.push(data);
      };
      active.onstop = () => {
        stopTracks();
        const file = new Blob(chunks, { type: active.mimeType });
        if (file.size === 0) return fail('Nothing was recorded.');
        subscriber.next(tabRecorderEvents.finished({ file, fileName: fileName(startedAt, active.mimeType) }));
        subscriber.complete();
      };
      // The user ended the sharing in the browser's bar
      audio[0].addEventListener('ended', () => {
        if (active.state !== 'inactive') active.stop();
      });

      // Data every second, so a long recording is not one huge chunk at the end
      active.start(1000);
      subscriber.next(tabRecorderEvents.started({ startedAt }));
      subscriber.add(
        merge(stop$, timer(MAX_RECORDING_MS))
          .pipe(take(1))
          .subscribe(() => {
            if (active.state !== 'inactive') active.stop();
          }),
      );
    };

    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') {
      fail('This browser cannot record a tab. Use Chrome or Edge on a computer, or choose a file.');
      return;
    }

    // Asked for by the user's click, so the browser shows its picker, with tabs first
    navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: true }).then(
      shared => {
        stream = shared;
        if (unsubscribed) return stopTracks();
        try {
          record(shared);
        } catch {
          // The recorder refused the stream, or could not start
          fail('The tab could not be recorded.');
        }
      },
      (error: unknown) => fail(error instanceof DOMException && error.name === 'NotAllowedError' ? 'No tab was shared.' : 'The tab could not be recorded.'),
    );

    return () => {
      unsubscribed = true;
      if (recorder && recorder.state !== 'inactive') {
        recorder.onstop = null;
        recorder.stop();
      }
      stopTracks();
    };
  });
}

/** Like tab-recording-2026-12-13-1750.webm; the server takes it as the title if none is given. */
function fileName(startedAt: Date, mimeType: string): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${startedAt.getFullYear()}-${pad(startedAt.getMonth() + 1)}-${pad(startedAt.getDate())}-${pad(startedAt.getHours())}${pad(startedAt.getMinutes())}`;
  return `tab-recording-${stamp}.${mimeType.includes('mp4') ? 'm4a' : 'webm'}`;
}
