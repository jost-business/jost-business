import { TestBed } from '@angular/core/testing';
import { SwUpdate, type UnrecoverableStateEvent, type VersionEvent } from '@angular/service-worker';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Dispatcher } from '@ngrx/signals/events';
import { Subject } from 'rxjs';
import { RELOAD_APP, updateNoticeEvents } from '@jost/shared';
import { AppUpdateStore } from './app-update.store';
import { capturePageEvents, sourceRecorderEvents } from './learn-events';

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
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: SwUpdate, useValue: worker }, { provide: RELOAD_APP, useValue: reload }],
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

  it('keeps working when a check fails', async () => {
    worker.checkForUpdate.mockRejectedValueOnce(new Error('offline'));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(worker.checkForUpdate).toHaveBeenCalledTimes(1));
    // Let the refusal arrive before looking again
    await new Promise(resolve => setTimeout(resolve));

    document.dispatchEvent(new Event('visibilitychange'));

    await vi.waitFor(() => expect(worker.checkForUpdate).toHaveBeenCalledTimes(2));
  });

  it('does not look while the app is out of view', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise(resolve => setTimeout(resolve));

    expect(worker.checkForUpdate).not.toHaveBeenCalled();
  });

  describe('the notice', () => {
    it('shows a ready version until it is put off', () => {
      expect(store.notice()).toBeNull();

      worker.versionUpdates.next(READY);
      expect(store.notice()).toBe('ready');

      dispatcher.dispatch(updateNoticeEvents.dismissed());
      expect(store.notice()).toBeNull();
    });

    it('cannot put off a broken version', () => {
      worker.unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'files gone' });

      dispatcher.dispatch(updateNoticeEvents.dismissed());

      expect(store.notice()).toBe('broken');
    });

    it('waits while a recording is made and until it is uploaded or thrown away', () => {
      worker.versionUpdates.next(READY);

      dispatcher.dispatch(sourceRecorderEvents.started({ startedAt: new Date() }));
      expect(store.notice()).toBeNull();

      // Recorded, not uploaded yet: a reload would lose it
      dispatcher.dispatch(sourceRecorderEvents.finished({ file: new Blob(['x']), fileName: 'tab.webm' }));
      expect(store.notice()).toBeNull();

      dispatcher.dispatch(capturePageEvents.draftDiscarded());
      expect(store.notice()).toBe('ready');
    });
  });
});

describe('AppUpdateStore without a service worker, as while developing', () => {
  it('neither looks for versions nor tells of any', async () => {
    const worker = { ...fakeServiceWorker(), isEnabled: false };
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), { provide: SwUpdate, useValue: worker }] });
    const store = TestBed.inject(AppUpdateStore);

    document.dispatchEvent(new Event('visibilitychange'));
    worker.versionUpdates.next(READY);
    await new Promise(resolve => setTimeout(resolve));

    expect(worker.checkForUpdate).not.toHaveBeenCalled();
    expect(store.status()).toBe('current');
  });
});
