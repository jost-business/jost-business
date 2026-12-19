import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { Dispatcher } from '@ngrx/signals/events';
import { Subject } from 'rxjs';
import type { LearnLanguagesDto } from '@jost/models';
import { type AccountEvent, ACCOUNT_EVENTS } from '@jost/shared';
import { BrowseStore } from './browse.store';
import { LanguageStore } from './language.store';
import { browsePageEvents, languageSwitchEvents, learnApiEvents, settingsPageEvents, wordsPageEvents } from './learn-events';
import { toCard, toSource } from './learn-models';
import { cardDto, sourceDto, wordDto } from './test-data';
import { WordsStore } from './words.store';

const BOTH: LearnLanguagesDto = { chosen: 'darija', languages: ['darija', 'german'], learns: ['darija', 'german'], labelIds: [2] };

describe('LanguageStore', () => {
  let store: InstanceType<typeof LanguageStore>;
  let http: HttpTestingController;
  let dispatcher: Dispatcher;
  let stream: Subject<AccountEvent>;

  beforeEach(() => {
    stream = new Subject<AccountEvent>();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: ACCOUNT_EVENTS, useValue: stream }],
    });
    store = TestBed.inject(LanguageStore);
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
    // The page the tests open; its store loads the cards
    TestBed.inject(BrowseStore);
  });

  afterEach(() => http.verify());

  function open(dto: LearnLanguagesDto = BOTH) {
    dispatcher.dispatch(browsePageEvents.opened({ labelIds: [] }));
    http.expectOne('/api/learn/labels').flush([2, 3].map(id => ({ id, name: `Label ${id}`, color: 'mint' })));
    http.expectOne('/api/learn/languages').flush(dto);
    http.expectOne(`/api/learn/sets/${dto.chosen}/browse`).flush({ cards: [] });
  }

  it('loads the languages with the first page, once', () => {
    open();
    TestBed.inject(WordsStore);
    dispatcher.dispatch(wordsPageEvents.opened({ labelIds: [] }));
    http.expectOne('/api/learn/sets/darija/words').flush({ words: [] });

    expect(store.status()).toBe('ready');
    expect(store.chosen()).toBe('darija');
    expect(store.showsSwitch()).toBe(true);
    // Labels are shared by all sets; the filters offer those the language uses
    expect(store.filterLabels().map(label => label.id)).toEqual([2]);
  });

  it('loads them again when another tab or the admin changed them, or the stream was away', () => {
    expect(stream.observed).toBe(false);
    open();

    stream.next('access-changed');
    http.expectOne('/api/learn/languages').flush({ chosen: 'darija', languages: ['darija'], learns: ['darija'], labelIds: [2] });
    expect(store.languages()).toEqual(['darija']);
    expect(store.showsSwitch()).toBe(false);

    stream.next('reconnected');
    http.expectOne('/api/learn/languages').flush(BOTH);
    expect(store.learns()).toEqual(['darija', 'german']);
    stream.next('wishes-changed');
  });

  it('asks for the cards of the set it shows, once that is known; with no set there is nothing to ask', () => {
    const browse = TestBed.inject(BrowseStore);
    dispatcher.dispatch(browsePageEvents.opened({ labelIds: [] }));
    http.expectOne('/api/learn/labels').flush([]);
    // Not before the language is known
    expect(http.match(req => req.url.includes('/browse'))).toEqual([]);
    http.expectOne('/api/learn/languages').flush({ chosen: null, languages: [], learns: [], labelIds: [] });

    expect(http.match(req => req.url.includes('/browse'))).toEqual([]);
    expect(browse.status()).toBe('ready');
    expect(browse.cards()).toEqual([]);
  });

  it('says why the cards cannot be loaded when the languages cannot', () => {
    const browse = TestBed.inject(BrowseStore);
    dispatcher.dispatch(browsePageEvents.opened({ labelIds: [] }));
    http.expectOne('/api/learn/labels').flush([]);
    http.expectOne('/api/learn/languages').flush({ message: 'Database down' }, { status: 500, statusText: 'Server Error' });

    expect(browse.status()).toBe('failed');
    expect(browse.error()).toBe('Database down');

    // Trying again asks for the languages again, then for the cards
    dispatcher.dispatch(browsePageEvents.retried());
    http.expectOne('/api/learn/languages').flush(BOTH);
    http.expectOne('/api/learn/sets/darija/browse').flush({ cards: [] });
    expect(browse.status()).toBe('ready');
  });

  it('shows no switch with one set', () => {
    open({ chosen: 'german', languages: ['german'], learns: ['german'], labelIds: [] });

    expect(store.showsSwitch()).toBe(false);
  });

  it('shows the new language once it is saved, and the open page loads its cards', () => {
    open();

    dispatcher.dispatch(languageSwitchEvents.languageChosen({ language: 'german' }));
    expect(store.saving()).toBe(true);
    // Not before the API has saved it (ADR 0006)
    expect(store.chosen()).toBe('darija');
    const put = http.expectOne('/api/learn/language/german');
    expect(put.request.method).toBe('PUT');
    put.flush({ chosen: 'german', languages: ['darija', 'german'], learns: ['darija', 'german'], labelIds: [3] });

    expect(store.chosen()).toBe('german');
    expect(store.saving()).toBe(false);
    expect(store.filterLabels().map(label => label.id)).toEqual([3]);
    http.expectOne('/api/learn/sets/german/browse').flush({ cards: [] });
  });

  it('keeps the language and says so when the choice is not saved', () => {
    open();

    dispatcher.dispatch(languageSwitchEvents.languageChosen({ language: 'german' }));
    http.expectOne('/api/learn/language/german').flush({ message: 'Not found' }, { status: 404, statusText: 'Not Found' });

    expect(store.chosen()).toBe('darija');
    expect(store.saving()).toBe(false);
    expect(store.error()).toContain('Not found');
  });

  it('reloads only the open page; a page left loads when it opens again', () => {
    open();
    const words = TestBed.inject(WordsStore);
    dispatcher.dispatch(wordsPageEvents.opened({ labelIds: [] }));
    http.expectOne('/api/learn/sets/darija/words').flush({ words: [] });
    dispatcher.dispatch(wordsPageEvents.closed());

    dispatcher.dispatch(learnApiEvents.languageChanged({ ...BOTH, chosen: 'german' }));

    expect(words.status()).toBe('idle');
    http.expectOne('/api/learn/sets/german/browse').flush({ cards: [] });
    expect(http.match('/api/learn/sets/darija/words')).toEqual([]);
  });

  it('takes a label only the language left has out of the open filter and its address', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?labels=2');
    dispatcher.dispatch(browsePageEvents.opened({ labelIds: [2] }));
    http.expectOne('/api/learn/labels').flush([2, 3].map(id => ({ id, name: `Label ${id}`, color: 'mint' })));
    http.expectOne('/api/learn/languages').flush(BOTH);
    http.expectOne(req => req.url === '/api/learn/sets/darija/browse').flush({ cards: [] });

    dispatcher.dispatch(learnApiEvents.languageChanged({ ...BOTH, chosen: 'german', labelIds: [3] }));

    // Otherwise the filter would hide what it filters by, and show nothing
    expect(TestBed.inject(BrowseStore).labelIds()).toEqual([]);
    expect(http.expectOne(req => req.url === '/api/learn/sets/german/browse').request.params.has('labels')).toBe(false);
    await vi.waitFor(() => expect(router.url).toBe('/'));
  });

  it('takes a label no card of the chosen language has out of an address', async () => {
    dispatcher.dispatch(browsePageEvents.opened({ labelIds: [2, 3] }));
    http.expectOne('/api/learn/labels').flush([2, 3].map(id => ({ id, name: `Label ${id}`, color: 'mint' })));
    http.expectOne('/api/learn/languages').flush(BOTH);

    const [first, second] = http.match(req => req.url === '/api/learn/sets/darija/browse');
    expect(first.cancelled).toBe(true);
    expect(second.request.params.get('labels')).toBe('2');
    second.flush({ cards: [] });
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/?labels=2'));
  });

  it('offers a label in the filters once a card of the language has it', () => {
    open();

    dispatcher.dispatch(learnApiEvents.wordLabelsSaved(toCard(cardDto('a', { labelIds: [3] }), '/api')));
    expect(store.labelIds()).toEqual([2, 3]);

    // A card of another language does not count
    dispatcher.dispatch(learnApiEvents.wordLabelsSaved(toCard({ ...wordDto('b', { labelIds: [7] }), language: 'german' }, '/api')));
    expect(store.labelIds()).toEqual([2, 3]);
  });

  it('offers a label in the filters once it went on the cards of a recording of the language', () => {
    open();

    dispatcher.dispatch(learnApiEvents.sourceCardsLabelled({ source: toSource(sourceDto('s1', { labelIds: [3] }), '/api'), add: [3], remove: [] }));
    expect(store.labelIds()).toEqual([2, 3]);

    dispatcher.dispatch(
      learnApiEvents.sourceCardsLabelled({ source: toSource(sourceDto('s2', { language: 'german', labelIds: [7] }), '/api'), add: [7], remove: [] }),
    );
    expect(store.labelIds()).toEqual([2, 3]);
  });

  describe('choosing what to learn (ADR 0019)', () => {
    function openSettings(dto: LearnLanguagesDto) {
      dispatcher.dispatch(settingsPageEvents.opened());
      http.expectOne('/api/learn/languages').flush(dto);
    }

    it('starts learning a language once the API saved it, and shows it then', () => {
      openSettings({ chosen: 'darija', languages: ['darija'], learns: ['darija'], labelIds: [] });

      dispatcher.dispatch(settingsPageEvents.languageJoined({ language: 'german' }));
      expect(store.changing()).toBe('german');
      expect(store.learns()).toEqual(['darija']);
      http.expectOne({ method: 'PUT', url: '/api/learn/sets/german/membership' }).flush(BOTH);

      expect(store.changing()).toBeNull();
      expect(store.learns()).toEqual(['darija', 'german']);
      expect(store.showsSwitch()).toBe(true);
    });

    it('stops learning a language, and keeps it when the API refuses', () => {
      openSettings(BOTH);

      dispatcher.dispatch(settingsPageEvents.languageLeft({ language: 'german' }));
      http
        .expectOne({ method: 'DELETE', url: '/api/learn/sets/german/membership' })
        .flush({ chosen: 'darija', languages: ['darija'], learns: ['darija'], labelIds: [] });
      expect(store.learns()).toEqual(['darija']);

      dispatcher.dispatch(settingsPageEvents.languageLeft({ language: 'darija' }));
      http
        .expectOne({ method: 'DELETE', url: '/api/learn/sets/darija/membership' })
        .flush({ message: 'Keep at least one language' }, { status: 409, statusText: 'Conflict' });

      expect(store.learns()).toEqual(['darija']);
      expect(store.changing()).toBeNull();
      expect(store.membershipError()).toBe('Keep at least one language');
    });
  });
});
