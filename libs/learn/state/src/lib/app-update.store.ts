import { computed, inject } from '@angular/core';
import { signalStore } from '@ngrx/signals';
import { withAppUpdate } from '@jost/shared';
import { LearnLibraryStore } from './library.store';
import { NewSourceStore } from './new-source.store';

/**
 * Tells when a new version of the app is ready. While a recording is made,
 * waits to be uploaded or uploads, it says nothing: a reload then would lose
 * the recording.
 */
export const AppUpdateStore = signalStore(
  { providedIn: 'root' },

  withAppUpdate(() => {
    const newSource = inject(NewSourceStore);
    const library = inject(LearnLibraryStore);
    return computed(() => newSource.recorder() !== 'idle' || newSource.draft() !== null || library.isUploading());
  }),
);
