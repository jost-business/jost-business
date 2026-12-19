import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import type { LearnBrowseDto, LearnReviewQueueDto, SessionDto } from '@jost/models';
import { LEAVE_APP } from '@jost/shared';
import { ADMIN_ACCESS, answerAccess } from '@jost/shared/testing';
import { RELOAD_APP } from '@jost/learn/state';
import { SwUpdate, type VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { page, userEvent } from 'vitest/browser';
import { App } from './app';
import { LEARN_ROUTES } from './app.routes';
import { answerLanguages, darijaOnly } from '@jost/learn/state/testing';

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };
const EMPTY_QUEUE: LearnReviewQueueDto = { cards: [] };
const NO_CARDS: LearnBrowseDto = { cards: [] };

describe('learn app', () => {
  let http: HttpTestingController;
  let leaveApp: ReturnType<typeof vi.fn<(href: string) => void>>;
  let reload: ReturnType<typeof vi.fn<() => void>>;
  let versions: Subject<VersionEvent>;

  beforeEach(() => {
    leaveApp = vi.fn<(href: string) => void>();
    reload = vi.fn<() => void>();
    versions = new Subject<VersionEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(LEARN_ROUTES, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LEAVE_APP, useValue: leaveApp },
        { provide: RELOAD_APP, useValue: reload },
        {
          provide: SwUpdate,
          useValue: { isEnabled: true, versionUpdates: versions, unrecoverable: new Subject(), checkForUpdate: () => Promise.resolve(false) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    delete document.body.dataset['language'];
    // The start page asks whether the account may capture
    answerAccess(http, ADMIN_ACCESS);
    answerLanguages(http);
    http.verify();
  });

  /** Answers a request once the app has made it. */
  async function answer(url: string, body: object): Promise<void> {
    const request = await vi.waitFor(() => {
      // The newest: a store that asked again dropped the older one
      const found = http
        .match(url)
        .filter(request => !request.cancelled)
        .at(-1);
      if (!found) throw new Error(`no request to ${url} yet`);
      return found;
    });
    request.flush(body);
  }

  async function start(url: string, session: SessionDto): Promise<void> {
    const fixture = TestBed.createComponent(App);
    // The guard waits for the session, so answer it while the navigation is underway
    const navigation = TestBed.inject(Router).navigateByUrl(url);
    await answer('/api/auth/session', session);
    await navigation;
    await fixture.whenStable();
  }

  it('opens on the cards, without rating', async () => {
    await start('/', LOGGED_IN);
    await answer('/api/learn/labels', []);
    answerLanguages(http);
    await answer('/api/learn/sets/darija/browse', NO_CARDS);

    await expect.element(page.getByRole('heading', { name: 'Cards' })).toBeVisible();
    await expect.element(page.getByRole('heading', { name: 'No cards to browse' })).toBeVisible();
  });

  it('switches the language for an account with two sets, and shows its scene', async () => {
    await start('/', LOGGED_IN);
    await answer('/api/learn/labels', []);
    await answer('/api/learn/languages', { chosen: 'darija', languages: ['darija', 'german'], learns: ['darija', 'german'], labelIds: [] });
    await answer('/api/learn/sets/darija/browse', NO_CARDS);
    await vi.waitFor(() => expect(document.body.dataset['language']).toBe('darija'));

    await userEvent.click(page.getByRole('button', { name: 'German' }));
    await answer('/api/learn/language/german', { chosen: 'german', languages: ['darija', 'german'], learns: ['darija', 'german'], labelIds: [] });

    await expect.element(page.getByRole('button', { name: 'German' })).toHaveAttribute('aria-pressed', 'true');
    await vi.waitFor(() => expect(document.body.dataset['language']).toBe('german'));
    // The page shows the cards of the new language
    await answer('/api/learn/sets/german/browse', NO_CARDS);
  });

  it('shows no switch above the settings, where the languages are chosen', async () => {
    await start('/settings', LOGGED_IN);
    await answer('/api/learn/languages', { chosen: 'darija', languages: ['darija', 'german'], learns: ['darija', 'german'], labelIds: [] });

    await expect.element(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    await expect.element(page.getByRole('checkbox', { name: 'German' })).toBeChecked();
    expect(page.getByRole('group', { name: 'Language', exact: true }).elements()).toHaveLength(0);
  });

  it('shows no switch to an account with one set', async () => {
    await start('/', LOGGED_IN);
    await answer('/api/learn/labels', []);
    await answer('/api/learn/languages', { chosen: 'german', languages: ['german'], learns: ['german'], labelIds: [] });
    await answer('/api/learn/sets/german/browse', NO_CARDS);

    await expect.element(page.getByRole('heading', { name: 'No cards to browse' })).toBeVisible();
    expect(page.getByRole('group', { name: 'Language' }).elements()).toHaveLength(0);
  });

  it('rates what is due today on its own page', async () => {
    const fixture = TestBed.createComponent(App);
    const navigation = TestBed.inject(Router).navigateByUrl('/srs');
    await answer('/api/auth/session', LOGGED_IN);
    await vi.waitFor(() => expect(answerAccess(http, ['can_view set:darija', 'can_learn set:darija'])).toBe(1));
    await navigation;
    await fixture.whenStable();
    await answer('/api/learn/labels', []);
    answerLanguages(http);
    await answer('/api/learn/sets/darija/review-queue', EMPTY_QUEUE);

    await expect.element(page.getByRole('heading', { name: 'Learn SRS' })).toBeVisible();
    await expect.element(page.getByRole('heading', { name: 'Nothing to review' })).toBeVisible();
  });

  it('sends a learner without Learn SRS to the cards instead', async () => {
    const fixture = TestBed.createComponent(App);
    const navigation = TestBed.inject(Router).navigateByUrl('/srs');
    await answer('/api/auth/session', LOGGED_IN);
    await vi.waitFor(() => expect(answerAccess(http, ['can_view set:darija'])).toBe(1));
    await navigation;
    await fixture.whenStable();
    await answer('/api/learn/labels', []);
    answerLanguages(http);
    await answer('/api/learn/sets/darija/browse', NO_CARDS);

    expect(TestBed.inject(Router).url).toBe('/');
    expect(http.match('/api/learn/sets/darija/review-queue')).toEqual([]);
  });

  it('sends an account that only speaks a set from Wishes to Record', async () => {
    const fixture = TestBed.createComponent(App);
    const navigation = TestBed.inject(Router).navigateByUrl('/wishes');
    await answer('/api/auth/session', LOGGED_IN);
    // Asked for Wishes, then for Record and the menu
    await vi.waitFor(() => expect(answerAccess(http, ['can_record set:darija'])).toBe(1));
    await vi.waitFor(() => expect(answerAccess(http, ['can_record set:darija'])).toBeGreaterThan(0));
    await navigation;
    await fixture.whenStable();
    await answer('/api/learn/labels', []);
    answerLanguages(http, { chosen: null, languages: [], learns: [], labelIds: [] });
    await answer('/api/learn/wishes/to-record', []);

    expect(TestBed.inject(Router).url).toBe('/record');
    await expect.element(page.getByRole('heading', { name: 'Record', level: 1 })).toBeVisible();
    expect(http.match(req => req.url.includes('/wishes') && !req.url.endsWith('/to-record'))).toEqual([]);
  });

  it('sends an account that speaks no set from Record to the cards', async () => {
    const fixture = TestBed.createComponent(App);
    const navigation = TestBed.inject(Router).navigateByUrl('/record');
    await answer('/api/auth/session', LOGGED_IN);
    await vi.waitFor(() => expect(answerAccess(http, ['can_view set:darija', 'can_wish set:darija'])).toBe(1));
    await navigation;
    await fixture.whenStable();
    await answer('/api/learn/labels', []);
    answerLanguages(http);
    await answer('/api/learn/sets/darija/browse', NO_CARDS);

    expect(TestBed.inject(Router).url).toBe('/');
    expect(http.match('/api/learn/wishes/to-record')).toEqual([]);
  });

  it('sends the old browsing address to the start page, with its labels', async () => {
    await start('/browse?labels=3', LOGGED_IN);
    await answer('/api/learn/labels', [{ id: 3, name: 'Food', color: 'mint' }]);
    answerLanguages(http, darijaOnly([3]));
    await answer('/api/learn/sets/darija/browse?labels=3', NO_CARDS);

    expect(TestBed.inject(Router).url).toBe('/?labels=3');
  });

  it('loads the recordings on the capture page', async () => {
    const fixture = TestBed.createComponent(App);
    const navigation = TestBed.inject(Router).navigateByUrl('/capture');
    await answer('/api/auth/session', LOGGED_IN);
    await vi.waitFor(() => expect(answerAccess(http, ADMIN_ACCESS)).toBe(1));
    await navigation;
    await fixture.whenStable();
    await answer('/api/learn/labels', []);
    answerLanguages(http);
    await answer('/api/learn/sets/darija/sources', []);
    await answer('/api/learn/sets/darija/cards', []);

    await expect.element(page.getByRole('heading', { name: 'Capture' })).toBeVisible();
    await expect.element(page.getByText('No recordings yet. Record or choose a file above.')).toBeVisible();
  });

  it("sends visitors to the site's login page, with the way back, from every page", async () => {
    TestBed.createComponent(App);
    // The navigation stays open while the page is left, so it is not awaited
    void TestBed.inject(Router).navigateByUrl('/');
    await answer('/api/auth/session', { user: null });

    await vi.waitFor(() => expect(leaveApp).toHaveBeenCalledWith('/login?returnUrl=%2F'));
  });

  it('keeps a learner who may not capture out of the capture page', async () => {
    TestBed.createComponent(App);
    void TestBed.inject(Router).navigateByUrl('/capture');
    await answer('/api/auth/session', LOGGED_IN);
    await vi.waitFor(() => expect(answerAccess(http, ['can_view set:darija'])).toBe(1));

    await vi.waitFor(() => expect(leaveApp).toHaveBeenCalledWith('/'));
    expect(http.match('/api/learn/sets/darija/sources')).toEqual([]);
  });

  it('sends unknown paths to the start page', async () => {
    await start('/nothing-here', LOGGED_IN);
    await answer('/api/learn/labels', []);
    answerLanguages(http);
    await answer('/api/learn/sets/darija/browse', NO_CARDS);

    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('offers a new version when the service worker has it ready, and reloads on request', async () => {
    await start('/', LOGGED_IN);
    await answer('/api/learn/labels', []);
    answerLanguages(http);
    await answer('/api/learn/sets/darija/browse', NO_CARDS);

    versions.next({ type: 'VERSION_READY', currentVersion: { hash: 'old' }, latestVersion: { hash: 'new' } });

    await expect.element(page.getByRole('status').filter({ hasText: 'A new version is ready.' })).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
