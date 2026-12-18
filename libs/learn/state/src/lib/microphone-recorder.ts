import { merge, Observable, take, timer } from 'rxjs';
import { microphoneEvents } from './learn-events';

type MicrophoneEvent = ReturnType<(typeof microphoneEvents)[keyof typeof microphoneEvents]>;

/** A word takes seconds; the API takes a minute of recording and keeps at most 15 s of word. */
export const MAX_SPOKEN_MS = 60_000;

/** Opus in WebM where the browser can (Chrome, Firefox), else MP4 (Safari on iPhone); the server converts either. */
const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

/**
 * Records a word said into the microphone (ADR 0014), until `stop$` emits
 * or a minute is up. Emits started, then finished with the recording, or
 * failed. Unsubscribing ends the recording and throws it away. The browser
 * asks the user once whether the site may use the microphone, and only
 * over HTTPS (or on localhost).
 *
 * Echo cancellation and noise suppression stay on: they are made for a voice
 * in a room, which this is. The silence before and after the word is trimmed
 * by the server.
 */
export function recordMicrophone(stop$: Observable<unknown>, now: () => Date = () => new Date()): Observable<MicrophoneEvent> {
  return new Observable<MicrophoneEvent>(subscriber => {
    let stream: MediaStream | undefined;
    let recorder: MediaRecorder | undefined;
    let unsubscribed = false;
    const stopTracks = () => stream?.getTracks().forEach(track => track.stop());
    const fail = (message: string) => {
      stopTracks();
      subscriber.next(microphoneEvents.failed({ message }));
      subscriber.complete();
    };

    const record = (microphone: MediaStream) => {
      const mimeType = MIME_TYPES.find(type => MediaRecorder.isTypeSupported(type));
      const active = new MediaRecorder(microphone, mimeType ? { mimeType } : undefined);
      recorder = active;
      const chunks: Blob[] = [];
      active.ondataavailable = ({ data }) => {
        if (data.size > 0) chunks.push(data);
      };
      active.onstop = () => {
        stopTracks();
        const file = new Blob(chunks, { type: active.mimeType });
        if (file.size === 0) return fail('Nothing was recorded.');
        subscriber.next(microphoneEvents.finished({ file }));
        subscriber.complete();
      };
      // Another app took the microphone, or it was unplugged
      microphone.getAudioTracks()[0]?.addEventListener('ended', () => {
        if (active.state !== 'inactive') active.stop();
      });

      active.start();
      subscriber.next(microphoneEvents.started({ startedAt: now() }));
      subscriber.add(
        merge(stop$, timer(MAX_SPOKEN_MS))
          .pipe(take(1))
          .subscribe(() => {
            if (active.state !== 'inactive') active.stop();
          }),
      );
    };

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      fail('This browser cannot record with the microphone.');
      return;
    }

    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(
      microphone => {
        stream = microphone;
        if (unsubscribed) return stopTracks();
        try {
          record(microphone);
        } catch {
          fail('The microphone could not be recorded.');
        }
      },
      (error: unknown) => fail(microphoneMessage(error)),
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

function microphoneMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') return 'The microphone may not be used. Allow it for this site in the browser, then try again.';
  if (name === 'NotFoundError') return 'No microphone was found.';
  if (name === 'NotReadableError') return 'The microphone is busy in another app.';
  return 'The microphone could not be recorded.';
}

/** The file name the take is sent with: the server reads the container from the content, this only helps logs. */
export function takeFileName(file: Blob): string {
  return `word.${file.type.includes('mp4') ? 'm4a' : 'webm'}`;
}
