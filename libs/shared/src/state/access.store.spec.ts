import { Component, inject, Injector, runInInjectionContext, signal } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom, map, Observable, Subject } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { EvaluationsRequest, Resource, SessionDto } from '@jost/models';
import { ACCESS_EVENTS, type AccountEvent } from './access-events';
import { provideAccessRecheck } from './access.guard';
import { AccessStore } from './access.store';
import { answerAccess } from '../testing/access';
import { AuthStore } from './auth.store';
import { deviceMemory } from './device-memory';

const ME: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };
const SOMEONE_ELSE: SessionDto = { user: { id: 'u2', email: 'other@example.com', name: 'Other' } };

describe('AccessStore', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    deviceMemory.rememberSession(null);
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function session(answer: SessionDto): Promise<void> {
    const request = await vi.waitFor(() => {
      const [found] = http.match('/api/auth/session');
      if (!found) throw new Error('no session request yet');
      return found;
    });
    request.flush(answer);
    await vi.waitFor(() => expect(TestBed.inject(AuthStore).isResolved()).toBe(true));
  }

  /** can() as a component field would call it. */
  function can(...args: Parameters<InstanceType<typeof AccessStore>['can']>) {
    return runInInjectionContext(TestBed.inject(Injector), () => TestBed.inject(AccessStore).can(...args));
  }

  const settle = () => TestBed.tick();

  it('asks nothing for visitors and says no', async () => {
    const playground = can('can_view', { type: 'app', id: 'playground' });
    await session({ user: null });
    settle();

    expect(playground()).toBe(false);
    expect(http.match('/api/access/v1/evaluations')).toHaveLength(0);
  });

  it('asks all questions of a page in one batch and answers from it', async () => {
    const playground = can('can_view', { type: 'app', id: 'playground' });
    const capture = can('can_capture', { type: 'set', id: 'darija' });
    await session(ME);
    settle();

    const [batch] = http.match('/api/access/v1/evaluations');
    expect((batch.request.body as EvaluationsRequest).evaluations).toEqual([
      { action: { name: 'can_view' }, resource: { type: 'app', id: 'playground' } },
      { action: { name: 'can_capture' }, resource: { type: 'set', id: 'darija' } },
    ]);
    // No until the answer is there
    expect(playground()).toBe(false);
    batch.flush({ evaluations: [{ decision: true }, { decision: false }] });

    expect(playground()).toBe(true);
    expect(capture()).toBe(false);
  });

  it('asks again when the resource changes, keeping the answers it has meanwhile', async () => {
    const trip = signal<Resource<'trip'> | undefined>({ type: 'trip', id: 'a' });
    const playground = can('can_view', { type: 'app', id: 'playground' });
    const edit = can('can_edit', () => trip());
    await session(ME);
    settle();
    answerAccess(http, ['can_view app:playground', 'can_edit trip:a']);
    expect(edit()).toBe(true);

    trip.set({ type: 'trip', id: 'b' });
    settle();
    expect(edit()).toBe(false);
    expect(playground()).toBe(true);
    answerAccess(http, ['can_view app:playground', 'can_edit trip:b']);

    expect(edit()).toBe(true);
  });

  it('does not count the answers of one account for the next', async () => {
    const playground = can('can_view', { type: 'app', id: 'playground' });
    await session(ME);
    settle();
    answerAccess(http, ['can_view app:playground']);
    expect(playground()).toBe(true);

    // Another account logs in, in another tab
    document.dispatchEvent(new Event('visibilitychange'));
    await session(SOMEONE_ELSE);
    settle();

    expect(playground()).toBe(false);
    expect(answerAccess(http, [])).toBe(1);
    expect(playground()).toBe(false);
  });

  it('asks each question once, and only what has no answer yet', async () => {
    can('can_view', { type: 'app', id: 'playground' });
    await session(ME);
    settle();
    answerAccess(http, ['can_view app:playground']);

    can('can_capture', { type: 'set', id: 'darija' });
    settle();

    const [batch] = http.match('/api/access/v1/evaluations');
    expect((batch.request.body as EvaluationsRequest).evaluations).toEqual([{ action: { name: 'can_capture' }, resource: { type: 'set', id: 'darija' } }]);
    batch.flush({ evaluations: [{ decision: false }] });
  });

  it('asks at most 50 questions at once, and the rest after', async () => {
    const edits = Array.from({ length: 51 }, (_, index) => can('can_edit', { type: 'trip', id: `t${index}` }));
    await session(ME);
    settle();

    const [first] = http.match('/api/access/v1/evaluations');
    expect((first.request.body as EvaluationsRequest).evaluations).toHaveLength(50);
    first.flush({ evaluations: Array.from({ length: 50 }, () => ({ decision: true })) });
    settle();
    const [second] = http.match('/api/access/v1/evaluations');
    expect((second.request.body as EvaluationsRequest).evaluations).toEqual([{ action: { name: 'can_edit' }, resource: { type: 'trip', id: 't50' } }]);
    second.flush({ evaluations: [{ decision: true }] });

    expect(edits.every(edit => edit())).toBe(true);
  });

  it('takes an answer that does not come as no, so a guard waiting for it goes on', async () => {
    const access = TestBed.inject(AccessStore);
    const answer = firstValueFrom(access.decided('can_view', { type: 'app', id: 'playground' }));
    await session(ME);
    settle();

    const [batch] = http.match('/api/access/v1/evaluations');
    batch.flush('Too many requests', { status: 429, statusText: 'Too Many Requests' });

    await expect(answer).resolves.toBe(false);
  });

  it('answers what the API answered this account before when there is no connection', async () => {
    deviceMemory.rememberAnswers('u1', { 'can_view set:darija': true, 'can_capture set:darija': false });
    const access = TestBed.inject(AccessStore);
    const view = firstValueFrom(access.decided('can_view', { type: 'set', id: 'darija' }));
    const capture = firstValueFrom(access.decided('can_capture', { type: 'set', id: 'darija' }));
    const admin = firstValueFrom(access.decided('can_view', { type: 'app', id: 'admin' }));
    await session(ME);
    settle();

    const [batch] = http.match('/api/access/v1/evaluations');
    // Past the service worker, which would answer with a 504 of its own
    expect(batch.request.headers.get('ngsw-bypass')).toBe('true');
    batch.error(new ProgressEvent('error'));

    await expect(view).resolves.toBe(true);
    await expect(capture).resolves.toBe(false);
    await expect(admin).resolves.toBe(false);
  });

  it('remembers the answers for the account, and counts none of them when the API refuses', async () => {
    deviceMemory.rememberAnswers('u2', { 'can_view app:playground': true });
    const access = TestBed.inject(AccessStore);
    const answer = firstValueFrom(access.decided('can_view', { type: 'app', id: 'playground' }));
    await session(ME);
    settle();
    answerAccess(http, ['can_view app:playground']);
    await expect(answer).resolves.toBe(true);
    expect(deviceMemory.recallAnswers('u1')).toEqual({ 'can_view app:playground': true });

    // The answers of another account never count
    expect(deviceMemory.recallAnswers('u2')).toEqual({});
  });

  it('asks nothing for a guard until it subscribes', async () => {
    const access = TestBed.inject(AccessStore);
    const later = access.decided('can_view', { type: 'app', id: 'admin' });
    await session(ME);
    settle();
    expect(http.match('/api/access/v1/evaluations')).toHaveLength(0);

    const answer = firstValueFrom(later);
    settle();
    answerAccess(http, ['can_view app:admin']);
    await expect(answer).resolves.toBe(true);
  });
});

describe('AccessStore and access events', () => {
  let http: HttpTestingController;
  const events = new Subject<AccountEvent>();
  let open = 0;
  /** The next subscriptions fail at once, as a stream the server refused. */
  let refusals = 0;

  @Component({ template: '' })
  class Page {}

  beforeEach(() => {
    open = 0;
    refusals = 0;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          {
            path: 'admin',
            // Like accessGuard, without leaving the test page
            canMatch: [
              () => {
                const router = inject(Router);
                return inject(AccessStore)
                  .decided('can_view', { type: 'app', id: 'admin' })
                  .pipe(map(allowed => allowed || router.parseUrl('/')));
              },
            ],
            component: Page,
          },
          { path: '**', component: Page },
        ]),
        provideAccessRecheck(),
        {
          provide: ACCESS_EVENTS,
          useValue: () =>
            new Observable<AccountEvent>(subscriber => {
              if (refusals > 0) {
                refusals--;
                subscriber.error(new Error('closed'));
                return;
              }
              open++;
              const subscription = events.subscribe(subscriber);
              return () => {
                open--;
                subscription.unsubscribe();
              };
            }),
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function session(answer: SessionDto): Promise<void> {
    const request = await vi.waitFor(() => {
      const [found] = http.match('/api/auth/session');
      if (!found) throw new Error('no session request yet');
      return found;
    });
    request.flush(answer);
    TestBed.tick();
  }

  /** Waits until this many streams are open. */
  const listening = (streams: number) =>
    vi.waitFor(() => {
      TestBed.tick();
      expect(open).toBe(streams);
    });

  it('listens while an account is logged in, and asks everything again when its access changed', async () => {
    const store = TestBed.inject(AccessStore);
    const router = TestBed.inject(Router);
    const admin = runInInjectionContext(TestBed.inject(Injector), () => store.can('can_view', { type: 'app', id: 'admin' }));
    await session(ME);
    const navigated = router.navigateByUrl('/admin');
    await vi.waitFor(() => expect(answerAccess(http, ['can_view app:admin'])).toBe(1));
    await navigated;
    expect(router.url).toBe('/admin');
    expect(admin()).toBe(true);
    await listening(1);

    // A wish changed: nothing to do with access
    events.next('wishes-changed');
    TestBed.tick();
    expect(http.match('/api/auth/session')).toEqual([]);

    // The admin took the role away
    events.next('access-changed');
    await session(ME);
    await vi.waitFor(() => expect(answerAccess(http, [])).toBe(1));

    expect(admin()).toBe(false);
    // The guard decided again and the page was left
    await vi.waitFor(() => expect(router.url).toBe('/'));
    await listening(1);
  });

  it('stops listening when the session has ended', async () => {
    TestBed.inject(AccessStore);
    await session(ME);
    await listening(1);

    // Deactivated: the check finds no session any more
    events.next('access-changed');
    await session({ user: null });

    expect(TestBed.inject(AuthStore).user()).toBeNull();
    await listening(0);
  });

  it('opens the stream again when the server refused it', async () => {
    refusals = 1;
    TestBed.inject(AccessStore);
    await session(ME);
    expect(open).toBe(0);

    // After a second
    await vi.waitFor(() => listening(1), { timeout: 3000 });
  });
});

describe('AccessStore in an app without routes (the header element)', () => {
  it('drops its answers after a change and navigates nowhere', async () => {
    const events = new Subject<AccountEvent>();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ACCESS_EVENTS, useValue: () => events }],
    });
    const http = TestBed.inject(HttpTestingController);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const admin = runInInjectionContext(TestBed.inject(Injector), () => TestBed.inject(AccessStore).can('can_view', { type: 'app', id: 'admin' }));
    const flushSession = async () => {
      const request = await vi.waitFor(() => {
        const [found] = http.match('/api/auth/session');
        if (!found) throw new Error('no session request yet');
        return found;
      });
      request.flush(ME);
      TestBed.tick();
    };
    await flushSession();
    await vi.waitFor(() => expect(answerAccess(http, ['can_view app:admin'])).toBe(1));
    expect(admin()).toBe(true);

    await vi.waitFor(() => {
      TestBed.tick();
      expect(events.observed).toBe(true);
    });
    events.next('access-changed');
    await flushSession();
    await vi.waitFor(() => expect(answerAccess(http, [])).toBe(1));

    expect(admin()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    http.verify();
  });
});
