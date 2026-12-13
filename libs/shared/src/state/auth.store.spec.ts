import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { SessionDto } from '@jost/models';
import { AuthStore } from './auth.store';

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

describe('AuthStore', () => {
  let http: HttpTestingController;

  beforeEach(() => {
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
});
