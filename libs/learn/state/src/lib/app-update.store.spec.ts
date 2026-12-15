import { TestBed } from '@angular/core/testing';
import { SwUpdate, type UnrecoverableStateEvent, type VersionEvent } from '@angular/service-worker';
import { Dispatcher } from '@ngrx/signals/events';
import { Subject } from 'rxjs';
import { AppUpdateStore, RELOAD_APP } from './app-update.store';
import { updateNoticeEvents } from './learn-events';

/** The parts of the service worker's API the store uses. */
function fakeServiceWorker() {
  return {
    isEnabled: true,
    versionUpdates: new Subject<VersionEvent>(),
    unrecoverable: new Subject<UnrecoverableStateEvent>(),
    checkForUpdate: vi.fn<() => Promise<boolean>>().mockResolvedValue(false),
  };
}

const READY: VersionEvent = {
  type: 'VERSION_READY',
  currentVersion: { hash: 'old' },
  latestVersion: { hash: 'new' },
};

describe('AppUpdateStore', () => {
  let worker: ReturnType<typeof fakeServiceWorker>;
  let reload: ReturnType<typeof vi.fn<() => void>>;
  let store: InstanceType<typeof AppUpdateStore>;
  let dispatcher: Dispatcher;

  beforeEach(() => {
    worker = fakeServiceWorker();
    reload = vi.fn<() => void>();
    TestBed.configureTestingModule({
      providers: [
        { provide: SwUpdate, useValue: worker },
        { provide: RELOAD_APP, useValue: reload },
      ],
    });
    store = TestBed.inject(AppUpdateStore);
    dispatcher = TestBed.inject(Dispatcher);
  });

  it('tells when a new version is ready, not while it is only found', () => {
    worker.versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'new' } });
    expect(store.status()).toBe('current');

    worker.versionUpdates.next(READY);
    expect(store.status()).toBe('ready');
  });

  it('reloads only when the user chooses to', () => {
    worker.versionUpdates.next(READY);
    expect(reload).not.toHaveBeenCalled();

    dispatcher.dispatch(updateNoticeEvents.reloadChosen());

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('can be put off until the next version', () => {
    worker.versionUpdates.next(READY);
    dispatcher.dispatch(updateNoticeEvents.dismissed());
    expect(store.dismissed()).toBe(true);

    worker.versionUpdates.next({ ...READY, latestVersion: { hash: 'newer' } });
    expect(store.dismissed()).toBe(false);
  });

  it('says when this version stopped working, and a ready one does not hide that', () => {
    worker.unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'files gone' });
    worker.versionUpdates.next(READY);

    expect(store.status()).toBe('broken');
  });

  it('looks for a new version when the app comes back into view', async () => {
    document.dispatchEvent(new Event('visibilitychange'));

    await vi.waitFor(() => expect(worker.checkForUpdate).toHaveBeenCalledTimes(1));
  });

  it('keeps working when the check fails', async () => {
    worker.checkForUpdate.mockRejectedValueOnce(new Error('offline'));
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));

    await vi.waitFor(() => expect(worker.checkForUpdate).toHaveBeenCalledTimes(2));
  });
});
