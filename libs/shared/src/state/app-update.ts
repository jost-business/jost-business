import { computed, DOCUMENT, inject, InjectionToken, type Signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { catchError, EMPTY, filter, from, fromEvent, ignoreElements, map, switchMap, tap } from 'rxjs';
import { signalStoreFeature, type, withComputed, withState } from '@ngrx/signals';
import { eventGroup, Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';

/** What the service worker tells the app about its versions. */
export const serviceWorkerEvents = eventGroup({
  source: 'Service Worker',
  events: {
    /** A new version is downloaded; a reload starts it. */
    versionReady: type<void>(),
    /** The version this tab runs cannot load its files anymore; only a reload helps. */
    versionBroken: type<{ reason: string }>(),
  },
});

/** What the browser tells about the page. */
export const documentEvents = eventGroup({
  source: 'Document',
  events: {
    becameVisible: type<void>(),
  },
});

/** What the user does with the notice about a new version. */
export const updateNoticeEvents = eventGroup({
  source: 'Update Notice',
  events: {
    reloadChosen: type<void>(),
    dismissed: type<void>(),
  },
});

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
 * For the update store of an installable app. The service worker serves the
 * app from its cache and fetches a new version in the background (ADR 0002);
 * the open tab keeps its version until it is reloaded, so old and new files
 * never mix. The store tells the user when a new version is ready, and
 * reloads only when they choose to.
 *
 * `busy` is called once, where inject() works, and gives whether a reload
 * would lose something now: the notice waits until it does not.
 */
export function withAppUpdate(busy: () => Signal<boolean>) {
  return signalStoreFeature(
    withState<AppUpdateState>({ status: 'current', dismissed: false }),

    withComputed(({ status, dismissed }) => {
      const isBusy = busy();
      return {
        /** What the notice says, if anything. A broken version cannot be put off, but waits too while the app is busy. */
        notice: computed<'ready' | 'broken' | null>(() => {
          if (isBusy()) return null;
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
}
