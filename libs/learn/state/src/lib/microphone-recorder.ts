import { map, Observable } from 'rxjs';
import { recordAudio, type RecordingOptions } from './audio-recorder';
import { microphoneEvents } from './learn-events';
import { asSourceRecorderEvent, MAX_RECORDING_MS, type SourceRecorderEvent } from './source-recorder';

type MicrophoneEvent = ReturnType<(typeof microphoneEvents)[keyof typeof microphoneEvents]>;

/** A word takes seconds; the API takes a minute of recording and keeps at most 15 s of word. */
export const MAX_SPOKEN_MS = 60_000;

/**
 * The microphone, asked for once per site by the browser, and only over
 * HTTPS (or on localhost). Echo cancellation and noise suppression stay on:
 * they are made for a voice in a room, which this is.
 */
function microphone(maxMs: number, timeslice?: number): RecordingOptions {
  return {
    supported: () => !!navigator.mediaDevices?.getUserMedia,
    unsupported: 'This browser cannot record with the microphone.',
    open: () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }),
    openFailed: microphoneMessage,
    recordFailed: 'The microphone could not be recorded.',
    maxMs,
    timeslice,
  };
}

/**
 * Records a word said into the microphone for a wish (ADR 0014), until
 * `stop$` emits or a minute is up. The silence before and after the word
 * is trimmed by the server.
 */
export function recordMicrophone(stop$: Observable<unknown>, now: () => Date = () => new Date()): Observable<MicrophoneEvent> {
  return recordAudio(microphone(MAX_SPOKEN_MS), stop$, now).pipe(
    map(outcome => {
      switch (outcome.kind) {
        case 'started':
          return microphoneEvents.started({ startedAt: outcome.startedAt });
        case 'finished':
          return microphoneEvents.finished({ file: outcome.file });
        case 'failed':
          return microphoneEvents.failed({ message: outcome.message });
      }
    }),
  );
}

/**
 * Records a new source with the microphone, like a tab: words said one after
 * another, marked afterwards like those of a reel. Up to 10 minutes.
 */
export function recordVoice(stop$: Observable<unknown>, now: () => Date = () => new Date()): Observable<SourceRecorderEvent> {
  return recordAudio(microphone(MAX_RECORDING_MS, 1000), stop$, now).pipe(map(asSourceRecorderEvent('voice-recording')));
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
