import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { Dispatcher } from '@ngrx/signals/events';
import { firstValueFrom } from 'rxjs';
import { deviceMemory } from '@jost/shared';
import { learnApiEvents, networkEvents, offlinePanelEvents } from '../learn-events';
import { languagesKnown } from '../test-data';
import { OfflineStore } from './offline.store';
import { OfflineStorage } from './offline-storage';
import { BROWSE, clipCached, LABELS, LANGUAGES, noConnection as failed, offlineTestBed, savedSet, WORDS } from './offline-testing';

describe('OfflineStore', () => {
  let http: HttpTestingController;
  let dispatcher: Dispatcher;
  let storage: OfflineStorage;
  let store: InstanceType<typeof OfflineStore>;

  beforeEach(async () => {
    http = await offlineTestBed();
    dispatcher = TestBed.inject(Dispatcher);
    storage = TestBed.inject(OfflineStorage);
    store = TestBed.inject(OfflineStore);
    languagesKnown(dispatcher);
    // The sets are read once the languages are there
    await new Promise(resolve => setTimeout(resolve, 50));
  });

  afterEach(() => http.verify());

  /** Waits for the requests to the URL and answers each; fails if none comes. */
  async function answer(url: string, body: Blob | object): Promise<void> {
    const requests = await vi.waitFor(() => {
      const found = http.match(url);
      if (found.length === 0) throw new Error(`no request to ${url} yet`);
      return found;
    });
    for (const request of requests) request.flush(body);
  }

  const noConnection = (url: string) => failed(http, url);
  const savedSets = () => firstValueFrom(storage.sets());

  function answerLists(): void {
    http.expectOne('/api/learn/languages').flush(LANGUAGES);
    http.expectOne('/api/learn/labels').flush(LABELS);
    http.expectOne('/api/learn/sets/darija/browse').flush(BROWSE);
    http.expectOne('/api/learn/sets/darija/words').flush(WORDS);
  }

  async function saveChosen(): Promise<void> {
    dispatcher.dispatch(offlinePanelEvents.saveChosen({ language: 'darija' }));
    answerLists();
    for (const id of ['a', 'b', 'c']) await answer(`/api/learn/clips/${id}-abcd1234.m4a`, new Blob(['sound'], { type: 'audio/mp4' }));
    await vi.waitFor(() => expect(store.saving()).toBeNull());
  }

  it('saves every card and clip of the chosen language, telling how far it is', async () => {
    dispatcher.dispatch(offlinePanelEvents.saveChosen({ language: 'darija' }));
    expect(store.saving()).toEqual({ language: 'darija', done: 0, total: 0 });

    answerLists();
    await vi.waitFor(() => expect(store.saving()).toEqual({ language: 'darija', done: 0, total: 3 }));
    await answer('/api/learn/clips/a-abcd1234.m4a', new Blob(['a'], { type: 'audio/mp4' }));
    await vi.waitFor(() => expect(store.saving()?.done).toBe(1));
    await answer('/api/learn/clips/b-abcd1234.m4a', new Blob(['b'], { type: 'audio/mp4' }));
    await answer('/api/learn/clips/c-abcd1234.m4a', new Blob(['c'], { type: 'audio/mp4' }));

    await vi.waitFor(() => expect(store.savedChosen()).toEqual({ language: 'darija', savedAt: expect.any(Date), cards: 3 }));
    expect(store.saving()).toBeNull();
    expect(await clipCached('b-abcd1234.m4a')).toBe(true);
    const [set] = await savedSets();
    expect(set).toEqual(expect.objectContaining({ language: 'darija', account: 'u1', browse: BROWSE, words: WORDS, labels: LABELS, languages: LANGUAGES }));
  });

  it('saves a language other than the one chosen, with the labels its own cards have', async () => {
    const german = { cards: [{ ...BROWSE.cards[0], id: 'g', language: 'german' as const, clip: 'g-abcd1234.m4a', labelIds: [7, 5] }] };
    dispatcher.dispatch(offlinePanelEvents.saveChosen({ language: 'german' }));
    http.expectOne('/api/learn/languages').flush({ ...LANGUAGES, learns: ['darija', 'german'], languages: ['darija', 'german'] });
    http.expectOne('/api/learn/labels').flush(LABELS);
    http.expectOne('/api/learn/sets/german/browse').flush(german);
    http.expectOne('/api/learn/sets/german/words').flush({ words: [] });
    await answer('/api/learn/clips/g-abcd1234.m4a', new Blob(['g'], { type: 'audio/mp4' }));

    await vi.waitFor(() => expect(store.saved()).toEqual([{ language: 'german', savedAt: expect.any(Date), cards: 1 }]));
    const [set] = await savedSets();
    // Darija stays the language offline starts in
    expect(set.languages).toEqual({ chosen: 'darija', languages: ['darija', 'german'], learns: ['darija', 'german'], labelIds: [5, 7] });
  });

  it('removes a saved language with its clips once the account stops learning it', async () => {
    await saveChosen();

    dispatcher.dispatch(learnApiEvents.membershipChanged({ chosen: 'german', languages: ['german'], learns: ['german'], labelIds: [] }));

    await vi.waitFor(async () => expect(await savedSets()).toEqual([]));
    expect(store.saved()).toEqual([]);
    expect(await clipCached('a-abcd1234.m4a')).toBe(false);
  });

  it('fetches on update only the clips not saved yet', async () => {
    await saveChosen();

    dispatcher.dispatch(offlinePanelEvents.saveChosen({ language: 'darija' }));
    answerLists();

    await vi.waitFor(() => expect(store.saving()).toBeNull());
    expect(http.match(request => request.url.includes('/learn/clips/'))).toHaveLength(0);
    expect(store.savedChosen()?.cards).toBe(3);
  });

  it('saves nothing when a clip cannot be fetched, and says so', async () => {
    dispatcher.dispatch(offlinePanelEvents.saveChosen({ language: 'darija' }));
    answerLists();
    const clip = await vi.waitFor(() => {
      const [found] = http.match('/api/learn/clips/a-abcd1234.m4a');
      if (!found) throw new Error('no clip request yet');
      return found;
    });
    clip.flush(new Blob(['Not found']), { status: 404, statusText: 'Not Found' });

    await vi.waitFor(() => expect(store.error()).toEqual({ language: 'darija', message: 'The server answered 404' }));
    expect(store.saving()).toBeNull();
    expect(store.savedChosen()).toBeUndefined();
    expect(await savedSets()).toEqual([]);
    // The others still on their way were dropped
    http.match(request => request.url.includes('/learn/clips/'));
  });

  it('saves from the API, never from what is saved already', async () => {
    await saveChosen();

    dispatcher.dispatch(offlinePanelEvents.saveChosen({ language: 'darija' }));
    await noConnection('/api/learn/languages');

    await vi.waitFor(() => expect(store.error()).toEqual({ language: 'darija', message: 'No connection to the server' }));
    http.match(() => true);
  });

  it('removes what the account may no longer learn, and what another account saved, with their clips', async () => {
    await saveChosen();
    await firstValueFrom(storage.put(savedSet({ language: 'german', account: 'u2', browse: { cards: [] }, words: { words: [] } })));

    dispatcher.dispatch(learnApiEvents.languagesLoaded({ chosen: 'german', languages: ['german'], learns: ['german'], labelIds: [] }));

    await vi.waitFor(async () => expect(await savedSets()).toEqual([]));
    expect(store.saved()).toEqual([]);
    expect(await clipCached('a-abcd1234.m4a')).toBe(false);
  });

  it('follows the connection as the browser reports it', () => {
    dispatcher.dispatch(networkEvents.wentOffline());
    expect(store.online()).toBe(false);

    window.dispatchEvent(new Event('online'));
    expect(store.online()).toBe(true);
  });

  it('stops saving when a logout makes the device forget, and clears what the save wrote meanwhile', async () => {
    dispatcher.dispatch(offlinePanelEvents.saveChosen({ language: 'darija' }));
    answerLists();
    await answer('/api/learn/clips/a-abcd1234.m4a', new Blob(['a'], { type: 'audio/mp4' }));
    await vi.waitFor(() => expect(store.saving()?.done).toBe(1));

    // As the header's logout does; a clip arrives before this app hears of it
    await firstValueFrom(deviceMemory.forget());
    http.expectOne('/api/learn/clips/b-abcd1234.m4a').flush(new Blob(['b'], { type: 'audio/mp4' }));

    await vi.waitFor(() => expect(store.saving()).toBeNull());
    expect(store.saved()).toEqual([]);
    expect(store.error()).toBeNull();
    // The rest was dropped
    http.match(request => request.url.includes('/learn/clips/'));
    await vi.waitFor(async () => expect(await clipCached('b-abcd1234.m4a')).toBe(false), { timeout: 4000 });
    expect(await savedSets()).toEqual([]);
  });

  it('stops saving a language the account leaves meanwhile, and keeps nothing of it', async () => {
    dispatcher.dispatch(offlinePanelEvents.saveChosen({ language: 'darija' }));
    answerLists();
    await answer('/api/learn/clips/a-abcd1234.m4a', new Blob(['a'], { type: 'audio/mp4' }));
    await vi.waitFor(() => expect(store.saving()?.done).toBe(1));

    // Left on the settings page (ADR 0019); one more clip had been on its way
    dispatcher.dispatch(learnApiEvents.membershipChanged({ chosen: 'german', languages: ['german'], learns: ['german'], labelIds: [] }));
    expect(http.match(request => request.url.includes('/learn/clips/')).every(request => request.cancelled)).toBe(true);
    // Another save waits until what the stopped one wrote is gone
    expect(store.saving()).not.toBeNull();

    await vi.waitFor(() => expect(store.saving()).toBeNull(), { timeout: 4000 });
    expect(store.error()).toBeNull();
    expect(store.saved()).toEqual([]);
    expect(await savedSets()).toEqual([]);
    expect(await clipCached('a-abcd1234.m4a')).toBe(false);
  });

  it('keeps the clips of a set being saved when the languages load meanwhile', async () => {
    await firstValueFrom(storage.put(savedSet({ language: 'german', account: 'u2', browse: { cards: [] }, words: { words: [] } })));
    dispatcher.dispatch(offlinePanelEvents.saveChosen({ language: 'darija' }));
    answerLists();
    await answer('/api/learn/clips/a-abcd1234.m4a', new Blob(['a'], { type: 'audio/mp4' }));
    await vi.waitFor(() => expect(store.saving()?.done).toBe(1));

    // From another tab, say; the set of the other account goes
    dispatcher.dispatch(learnApiEvents.languagesLoaded({ chosen: 'darija', languages: ['darija'], learns: ['darija'], labelIds: [2, 3] }));
    await vi.waitFor(async () => expect(await savedSets()).toEqual([]));

    expect(await clipCached('a-abcd1234.m4a')).toBe(true);
    await answer('/api/learn/clips/b-abcd1234.m4a', new Blob(['b'], { type: 'audio/mp4' }));
    await answer('/api/learn/clips/c-abcd1234.m4a', new Blob(['c'], { type: 'audio/mp4' }));
    await vi.waitFor(() => expect(store.savedChosen()?.cards).toBe(3));
    expect(await clipCached('a-abcd1234.m4a')).toBe(true);
  });
});
