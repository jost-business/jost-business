import { computed, DOCUMENT, inject, InjectionToken } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { catchError, EMPTY, filter, from, fromEvent, ignoreElements, map, switchMap, tap } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { documentEvents, serviceWorkerEvents, updateNoticeEvents } from './learn-events';
import { LearnLibraryStore } from './library.store';
import { NewSourceStore } from './new-source.store';

/** Loads the page again; a token, so tests can see it happen without leaving. */
export const RELOAD_APP = new InjectionToken<() => void>('RELOAD_APP', {
  providedIn: 'root',
  factory: () => {
    const document = inject(DOCUMENT);
    return () => document.location.reload();
  },
});

/**
 * 'ready': a new version waits for a reload. 'broken': this tab's version
 * lost its files on the server and must be reloaded.
 */
export type AppUpdateStatus = 'current' | 'ready' | 'broken';

interface AppUpdateState {
  status: AppUpdateStatus;
  /** "Later" was chosen for the version that is ready. */
  dismissed: boolean;
}

/**
 * The service worker serves the app from its cache and fetches a new version
 * in the background (ADR 0002); the open tab keeps its version until it is
 * reloaded, so old and new files never mix. This store tells the user when a
 * new version is ready, and reloads only when they choose to. While a
 * recording is made, waits to be uploaded or uploads, it says nothing: a
 * reload then would lose the recording.
 */
export const AppUpdateStore = signalStore(
  { providedIn: 'root' },

  withState<AppUpdateState>({ status: 'current', dismissed: false }),

  withComputed(({ status, dismissed }, newSource = inject(NewSourceStore), library = inject(LearnLibraryStore)) => {
    const keepsRecording = computed(() => newSource.recorder() !== 'idle' || newSource.draft() !== null || library.isUploading());
    return {
      /** What the notice says, if anything. A broken version cannot be put off, but waits for a recording too. */
      notice: computed<'ready' | 'broken' | null>(() => {
        if (keepsRecording()) return null;
        if (status() === 'broken') return 'broken';
        return status() === 'ready' && !dismissed() ? 'ready' : null;
      }),
    };
  }),

  withReducer(
    on(serviceWorkerEvents.versionReady, (_event, state) => ({ status: state.status === 'broken' ? state.status : ('ready' as const), dismissed: false })),
    on(serviceWorkerEvents.versionBroken, () => ({ status: 'broken' as const, dismissed: false })),
    on(updateNoticeEvents.dismissed, () => ({ dismissed: true })),
  ),

  withEventHandlers((_store, events = inject(Events), document = inject(DOCUMENT), reload = inject(RELOAD_APP)) => {
    // Missing where no service worker runs: while developing, and in tests that do not provide one
    const worker = inject(SwUpdate, { optional: true });
    const updates = worker?.isEnabled ? worker : null;

    return {
      versionReady$: (updates?.versionUpdates ?? EMPTY).pipe(
        filter(event => event.type === 'VERSION_READY'),
        map(() => serviceWorkerEvents.versionReady()),
      ),
      versionBroken$: (updates?.unrecoverable ?? EMPTY).pipe(map(event => serviceWorkerEvents.versionBroken({ reason: event.reason }))),
      visible$: fromEvent(document, 'visibilitychange').pipe(
        filter(() => document.visibilityState === 'visible'),
        map(() => documentEvents.becameVisible()),
      ),
      // The worker looks for a new version when the app starts; an installed
      // app can stay open for days, so look again whenever it comes back into view.
      // What a handler emits is dispatched: this one and reload$ only act
      checkOnReturn$: events.on(documentEvents.becameVisible).pipe(
        switchMap(() => (updates ? from(updates.checkForUpdate()).pipe(catchError(() => EMPTY)) : EMPTY)),
        ignoreElements(),
      ),
      reload$: events.on(updateNoticeEvents.reloadChosen).pipe(
        tap(() => reload()),
        ignoreElements(),
      ),
    };
  }),
);
