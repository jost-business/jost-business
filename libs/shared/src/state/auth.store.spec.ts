import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { SessionDto } from '@jost/models';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from './auth.store';
import { deviceMemory, LEARN_CLIP_CACHE } from './device-memory';

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

describe('AuthStore', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    await firstValueFrom(deviceMemory.forget());
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function answerSession(session: SessionDto): Promise<void> {
    const request = await vi.waitFor(() => {
      const [found] = http.match('/api/auth/session');
      if (!found) throw new Error('no session request yet');
      return found;
    });
    request.flush(session);
    await vi.waitFor(() => expect(TestBed.inject(AuthStore).isResolved()).toBe(true));
  }

  it('notices a login in another tab when this one comes back into view', async () => {
    const auth = TestBed.inject(AuthStore);
    await answerSession({ user: null });
    expect(auth.isLoggedIn()).toBe(false);

    // The login page is plain HTML: nothing tells this tab, until it is looked at again
    document.dispatchEvent(new Event('visibilitychange'));
    await answerSession(LOGGED_IN);

    expect(auth.user()).toEqual(LOGGED_IN.user);
  });

  it('stays logged in when a recheck fails, as offline or while the API restarts', async () => {
    const auth = TestBed.inject(AuthStore);
    await answerSession(LOGGED_IN);
    // Read, as the header and the guards do
    expect(auth.isLoggedIn()).toBe(true);

    document.dispatchEvent(new Event('visibilitychange'));
    const recheck = await vi.waitFor(() => {
      const [found] = http.match('/api/auth/session');
      if (!found) throw new Error('no recheck yet');
      return found;
    });
    recheck.flush('Bad Gateway', { status: 502, statusText: 'Bad Gateway' });
    await vi.waitFor(() => expect(TestBed.inject(AuthStore).isResolved()).toBe(true));

    expect(auth.user()).toEqual(LOGGED_IN.user);
    expect(auth.isLoggedIn()).toBe(true);
  });

  async function failSession(status: number): Promise<void> {
    const request = await vi.waitFor(() => {
      const [found] = http.match('/api/auth/session');
      if (!found) throw new Error('no session request yet');
      return found;
    });
    if (status === 0) request.error(new ProgressEvent('error'));
    else request.flush('Bad Gateway', { status, statusText: 'Bad Gateway' });
    await vi.waitFor(() => expect(TestBed.inject(AuthStore).isResolved()).toBe(true));
  }

  it('starts with the account the API last confirmed when a page loads without a connection', async () => {
    deviceMemory.rememberSession(LOGGED_IN.user);
    const auth = TestBed.inject(AuthStore);

    await failSession(0);

    expect(auth.user()).toEqual({ id: 'u1', name: 'Me', email: '' });
  });

  it('knows no one when the API fails with an answer, whatever the device remembers', async () => {
    deviceMemory.rememberSession(LOGGED_IN.user);
    const auth = TestBed.inject(AuthStore);

    await failSession(502);

    expect(auth.isLoggedIn()).toBe(false);
  });

  it('remembers each answer of the API, and forgets the account when it has no session', async () => {
    const auth = TestBed.inject(AuthStore);
    await answerSession(LOGGED_IN);
    TestBed.tick();
    expect(deviceMemory.recallSession()?.id).toBe('u1');

    document.dispatchEvent(new Event('visibilitychange'));
    await answerSession({ user: null });
    TestBed.tick();

    expect(auth.isLoggedIn()).toBe(false);
    expect(deviceMemory.recallSession()).toBeNull();
  });

  it('forgets what the device keeps for the account on logout', async () => {
    const auth = TestBed.inject(AuthStore);
    await answerSession(LOGGED_IN);
    TestBed.tick();
    await (await caches.open(LEARN_CLIP_CACHE)).put('/api/learn/clips/a.m4a', new Response('sound'));

    const done = firstValueFrom(auth.logout(), { defaultValue: undefined });
    http.expectOne('/api/auth/logout').flush(null);
    await done;

    expect(auth.isLoggedIn()).toBe(false);
    expect(deviceMemory.recallSession()).toBeNull();
    expect(await caches.has(LEARN_CLIP_CACHE)).toBe(false);
  });

  it('asks past the service worker, whose own 504 would hide that there is no connection', async () => {
    TestBed.inject(AuthStore).user();
    const request = await vi.waitFor(() => {
      const [found] = http.match('/api/auth/session');
      if (!found) throw new Error('no session request yet');
      return found;
    });

    expect(request.request.headers.get('ngsw-bypass')).toBe('true');
    request.flush(LOGGED_IN);
  });

  it('forgets what the device keeps when logging out without a connection, and stays logged in until the server ends the session', async () => {
    const auth = TestBed.inject(AuthStore);
    await answerSession(LOGGED_IN);
    TestBed.tick();
    await (await caches.open(LEARN_CLIP_CACHE)).put('/api/learn/clips/a.m4a', new Response('sound'));

    const done = firstValueFrom(auth.logout(), { defaultValue: undefined });
    http.expectOne('/api/auth/logout').error(new ProgressEvent('error'));

    await expect(done).rejects.toMatchObject({ status: 0 });
    expect(deviceMemory.recallSession()).toBeNull();
    expect(await caches.has(LEARN_CLIP_CACHE)).toBe(false);
    expect(auth.isLoggedIn()).toBe(true);
    // The header says so
    expect(auth.loggedOutOffline()).toBe(true);
  });

  it('stays with the remembered account while it looks again without a connection, and after', async () => {
    deviceMemory.rememberSession(LOGGED_IN.user);
    const auth = TestBed.inject(AuthStore);
    await failSession(0);
    expect(auth.user()?.id).toBe('u1');

    // Back into view: the session is asked again
    document.dispatchEvent(new Event('visibilitychange'));
    const recheck = await vi.waitFor(() => {
      const [found] = http.match('/api/auth/session');
      if (!found) throw new Error('no recheck yet');
      return found;
    });
    expect(auth.user()?.id).toBe('u1');
    recheck.error(new ProgressEvent('error'));
    await vi.waitFor(() => expect(auth.isResolved()).toBe(true));

    expect(auth.user()?.id).toBe('u1');
    expect(deviceMemory.recallSession()?.id).toBe('u1');
  });
});
