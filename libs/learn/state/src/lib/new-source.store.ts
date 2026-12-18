import { inject } from '@angular/core';
import { exhaustMap, map, merge } from 'rxjs';
import { signalStore, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { capturePageEvents, learnApiEvents, sourceRecorderEvents } from './learn-events';
import { recordVoice } from './microphone-recorder';
import { recordTab } from './tab-recorder';

export type RecorderStatus = 'idle' | 'asking' | 'recording';

/** Where the sound of a recording comes from. */
export type RecordingWay = 'tab' | 'microphone';

/** A recording or file the user has, not uploaded yet. */
export interface SourceDraft {
  file: Blob;
  fileName: string;
}

interface NewSourceState {
  /** 'asking' while the browser's picker or question is open. */
  recorder: RecorderStatus;
  /** The way of the recording that is asked for or running, or that was refused last. */
  way: RecordingWay | null;
  startedAt: Date | null;
  draft: SourceDraft | null;
  error: string | null;
}

/**
 * The way to a new source (ADR 0006): recording a tab, recording the
 * microphone or choosing a file gives a draft; the user names it and submits
 * it, which the library store uploads. The draft stays until the upload
 * succeeded, so a failed one can be sent again.
 */
export const NewSourceStore = signalStore(
  { providedIn: 'root' },

  withState<NewSourceState>({ recorder: 'idle', way: null, startedAt: null, draft: null, error: null }),

  withReducer(
    on(capturePageEvents.tabRecordingStarted, (_event, state) =>
      state.recorder === 'idle' ? { recorder: 'asking' as const, way: 'tab' as const, error: null } : {},
    ),
    on(capturePageEvents.microphoneRecordingStarted, (_event, state) =>
      state.recorder === 'idle' ? { recorder: 'asking' as const, way: 'microphone' as const, error: null } : {},
    ),
    on(sourceRecorderEvents.started, ({ payload }) => ({ recorder: 'recording' as const, startedAt: payload.startedAt })),
    on(sourceRecorderEvents.finished, ({ payload }) => ({ recorder: 'idle' as const, way: null, startedAt: null, draft: payload })),
    // The way stays, so the page can return to the button that was refused
    on(sourceRecorderEvents.failed, ({ payload }) => ({ recorder: 'idle' as const, startedAt: null, error: payload.message })),
    on(capturePageEvents.fileChosen, ({ payload }) => ({ draft: { file: payload.file, fileName: payload.file.name }, error: null })),
    on(capturePageEvents.draftDiscarded, learnApiEvents.sourceCreated, () => ({ draft: null })),
  ),

  withEventHandlers((_store, events = inject(Events)) => ({
    // One recording at a time, whichever way: a second start while one runs is
    // ignored. Leaving the page stops it like Stop does and keeps the draft:
    // the microphone has no bar of the browser's to end it, as a shared tab has
    record$: merge(
      events.on(capturePageEvents.tabRecordingStarted).pipe(map(() => recordTab)),
      events.on(capturePageEvents.microphoneRecordingStarted).pipe(map(() => recordVoice)),
    ).pipe(exhaustMap(record => record(events.on(capturePageEvents.recordingStopped, capturePageEvents.closed)))),
  })),
);
