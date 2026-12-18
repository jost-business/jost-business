import { merge, Observable, take, timer } from 'rxjs';

/** What a recording does, before the caller names it with its own events. */
export type RecordingOutcome = { kind: 'started'; startedAt: Date } | { kind: 'finished'; file: Blob; startedAt: Date } | { kind: 'failed'; message: string };

/** Thrown by `audioOf` with a message for the user when a stream holds nothing to record. */
export class RecordingRefused extends Error {}

export interface RecordingOptions {
  /** Whether the browser has the API `open` needs; MediaRecorder is checked here. */
  supported: () => boolean;
  /** What to say when it has not. */
  unsupported: string;
  /** Asks the browser for the stream; every track of it is stopped at the end. */
  open: () => Promise<MediaStream>;
  /** The part of the stream to record. May throw RecordingRefused. Default: all of it. */
  audioOf?: (stream: MediaStream) => MediaStream;
  /** What to say when `open` is refused. */
  openFailed: (error: unknown) => string;
  /** What to say when the recorder cannot take the stream. */
  recordFailed: string;
  /** The recording stops by itself after this long. */
  maxMs: number;
  /** Hands over data this often, so a long recording is not one huge chunk at the end. */
  timeslice?: number;
}

/** Opus in WebM where the browser can (Chrome, Firefox), else MP4 (Safari on iPhone); the server converts either. */
const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

/**
 * Records sound with MediaRecorder until `stop$` emits, the source ends (the
 * user stops sharing, another app takes the microphone) or `maxMs` is up.
 * Emits started, then finished with the recording, or failed. Unsubscribing
 * ends the recording and throws it away, and the browser's recording
 * indicator goes off at once, also while it is still asking the user.
 *
 * The tab, the microphone for a recording and the microphone for one word
 * differ only in how they get the stream and what they say; the rest is
 * here once.
 */
export function recordAudio(options: RecordingOptions, stop$: Observable<unknown>, now: () => Date = () => new Date()): Observable<RecordingOutcome> {
  return new Observable<RecordingOutcome>(subscriber => {
    let stream: MediaStream | undefined;
    let recorder: MediaRecorder | undefined;
    let unsubscribed = false;
    const stopTracks = () => stream?.getTracks().forEach(track => track.stop());
    const fail = (message: string) => {
      stopTracks();
      subscriber.next({ kind: 'failed', message });
      subscriber.complete();
    };

    const record = (opened: MediaStream) => {
      const audio = options.audioOf ? options.audioOf(opened) : opened;
      const mimeType = MIME_TYPES.find(type => MediaRecorder.isTypeSupported(type));
      const active = new MediaRecorder(audio, mimeType ? { mimeType } : undefined);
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
        subscriber.next({ kind: 'finished', file, startedAt });
        subscriber.complete();
      };
      audio.getAudioTracks()[0]?.addEventListener('ended', () => {
        if (active.state !== 'inactive') active.stop();
      });

      active.start(options.timeslice);
      subscriber.next({ kind: 'started', startedAt });
      subscriber.add(
        merge(stop$, timer(options.maxMs))
          .pipe(take(1))
          .subscribe(() => {
            if (active.state !== 'inactive') active.stop();
          }),
      );
    };

    if (!options.supported() || typeof MediaRecorder === 'undefined') {
      fail(options.unsupported);
      return;
    }

    // Asked for by the user's click, so the browser shows its question or picker
    options.open().then(
      opened => {
        stream = opened;
        if (unsubscribed) return stopTracks();
        try {
          record(opened);
        } catch (error) {
          fail(error instanceof RecordingRefused ? error.message : options.recordFailed);
        }
      },
      (error: unknown) => fail(options.openFailed(error)),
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

/** Like voice-recording-2026-12-18-1750.webm: what the draft says it will upload, and the upload's file name. */
export function recordingFileName(prefix: string, startedAt: Date, file: Blob): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${startedAt.getFullYear()}-${pad(startedAt.getMonth() + 1)}-${pad(startedAt.getDate())}-${pad(startedAt.getHours())}${pad(startedAt.getMinutes())}`;
  return `${prefix}-${stamp}.${file.type.includes('mp4') ? 'm4a' : 'webm'}`;
}
