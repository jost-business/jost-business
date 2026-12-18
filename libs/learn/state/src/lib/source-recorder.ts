import { recordingFileName, type RecordingOutcome } from './audio-recorder';
import { sourceRecorderEvents } from './learn-events';

/** A new source for the capture page, recorded from a tab or the microphone. */
export type SourceRecorderEvent = ReturnType<(typeof sourceRecorderEvents)[keyof typeof sourceRecorderEvents]>;

/** The API takes recordings up to 10 minutes; longer ones stop here, not after the upload. */
export const MAX_RECORDING_MS = 10 * 60_000;

/** A recording for the capture page, named after the way it was made. */
export function asSourceRecorderEvent(prefix: string): (outcome: RecordingOutcome) => SourceRecorderEvent {
  return outcome => {
    switch (outcome.kind) {
      case 'started':
        return sourceRecorderEvents.started({ startedAt: outcome.startedAt });
      case 'finished':
        return sourceRecorderEvents.finished({ file: outcome.file, fileName: recordingFileName(prefix, outcome.startedAt, outcome.file) });
      case 'failed':
        return sourceRecorderEvents.failed({ message: outcome.message });
    }
  };
}
