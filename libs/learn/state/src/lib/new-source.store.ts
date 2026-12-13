import { inject } from '@angular/core';
import { exhaustMap } from 'rxjs';
import { signalStore, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { capturePageEvents, learnApiEvents, tabRecorderEvents } from './learn-events';
import { recordTab } from './tab-recorder';

export type RecorderStatus = 'idle' | 'asking' | 'recording';

/** A recording or file the user has, not uploaded yet. */
export interface SourceDraft {
  file: Blob;
  fileName: string;
}

interface NewSourceState {
  /** 'asking' while the browser's picker is open. */
  recorder: RecorderStatus;
  startedAt: Date | null;
  draft: SourceDraft | null;
  error: string | null;
}

/**
 * The way to a new source (ADR 0006): recording a tab or choosing a file
 * gives a draft; the user names it and submits it, which the library store
 * uploads. The draft stays until the upload succeeded, so a failed one can
 * be sent again.
 */
export const NewSourceStore = signalStore(
  { providedIn: 'root' },

  withState<NewSourceState>({ recorder: 'idle', startedAt: null, draft: null, error: null }),

  withReducer(
    on(capturePageEvents.tabRecordingStarted, (_event, state) => (state.recorder === 'idle' ? { recorder: 'asking' as const, error: null } : {})),
    on(tabRecorderEvents.started, ({ payload }) => ({ recorder: 'recording' as const, startedAt: payload.startedAt })),
    on(tabRecorderEvents.finished, ({ payload }) => ({ recorder: 'idle' as const, startedAt: null, draft: payload })),
    on(tabRecorderEvents.failed, ({ payload }) => ({ recorder: 'idle' as const, startedAt: null, error: payload.message })),
    on(capturePageEvents.fileChosen, ({ payload }) => ({ draft: { file: payload.file, fileName: payload.file.name }, error: null })),
    on(capturePageEvents.draftDiscarded, learnApiEvents.sourceCreated, () => ({ draft: null })),
  ),

  withEventHandlers((_store, events = inject(Events)) => ({
    // One recording at a time; a second start while one runs is ignored
    record$: events.on(capturePageEvents.tabRecordingStarted).pipe(exhaustMap(() => recordTab(events.on(capturePageEvents.tabRecordingStopped)))),
  })),
);
