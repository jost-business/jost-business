import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { Dispatcher } from '@ngrx/signals/events';
import { capturePageEvents, learnApiEvents, wordsPageEvents } from './learn-events';
import { cardDto, languagesKnown, wordDto } from './test-data';
import { WordsStore } from './words.store';

describe('WordsStore', () => {
  let store: InstanceType<typeof WordsStore>;
  let http: HttpTestingController;
  let dispatcher: Dispatcher;

  const WORDS = [
    wordDto('a', { front: '3afak', back: 'please', labelIds: [2] }),
    wordDto('b', { front: 'bzaf', back: 'a lot', usage: 'shukran bzaf: thanks a lot', labelIds: [3] }),
    wordDto('c', { front: 'Ṣmaḥli', back: 'excuse me', labelIds: [2, 3] }),
    wordDto('d', { front: 'daba', back: 'now' }),
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    store = TestBed.inject(WordsStore);
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
    languagesKnown(dispatcher);
    // The labels are there already, as after the capture page
    dispatcher.dispatch(capturePageEvents.opened());
    http.expectOne('/api/learn/labels').flush([2, 3].map(id => ({ id, name: `Label ${id}`, color: 'mint' })));
  });

  afterEach(() => http.verify());

  function open(labelIds: number[] = []) {
    dispatcher.dispatch(wordsPageEvents.opened({ labelIds }));
    http.expectOne('/api/learn/sets/darija/words').flush({ words: WORDS });
  }

  const shown = () => store.shown().map(word => word.id);

  it('loads every word in the order the server sends', () => {
    open();

    expect(store.status()).toBe('ready');
    expect(shown()).toEqual(['a', 'b', 'c', 'd']);
    expect(store.shown()[0].clipUrl).toBe('/api/learn/clips/a-abcd1234.m4a');
  });

  it('searches the word, its meaning and notes, without minding case or accents', () => {
    open();

    dispatcher.dispatch(wordsPageEvents.searched({ query: 'SMAHLI' }));
    expect(shown()).toEqual(['c']);

    dispatcher.dispatch(wordsPageEvents.searched({ query: 'thanks' }));
    expect(shown()).toEqual(['b']);

    dispatcher.dispatch(wordsPageEvents.searched({ query: 'excuse me' }));
    expect(shown()).toEqual(['c']);

    dispatcher.dispatch(wordsPageEvents.searched({ query: '  ' }));
    expect(shown()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('shows the words with any of the labels, together with the search, without loading again', async () => {
    open();

    dispatcher.dispatch(wordsPageEvents.labelsFiltered({ labelIds: [3] }));
    expect(shown()).toEqual(['b', 'c']);
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/?labels=3'));

    dispatcher.dispatch(wordsPageEvents.searched({ query: 'excuse' }));
    expect(shown()).toEqual(['c']);
  });

  it('shows the words without a label, alone or next to chosen labels, and forgets it on the next visit', () => {
    open();

    dispatcher.dispatch(wordsPageEvents.unlabelledFiltered({ unlabelled: true }));
    expect(shown()).toEqual(['d']);

    dispatcher.dispatch(wordsPageEvents.labelsFiltered({ labelIds: [3] }));
    expect(shown()).toEqual(['b', 'c', 'd']);

    dispatcher.dispatch(wordsPageEvents.closed());
    open();
    expect(shown()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('drops labels from the address that do not exist', async () => {
    open([2, 99]);

    expect(store.labelIds()).toEqual([2]);
    expect(shown()).toEqual(['a', 'c']);
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/?labels=2'));
  });

  it('shows every word when the labels cannot be loaded, as the filter could not be taken away', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    store = TestBed.inject(WordsStore);
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
    languagesKnown(dispatcher);

    dispatcher.dispatch(wordsPageEvents.opened({ labelIds: [2] }));
    http.expectOne('/api/learn/labels').flush({ message: 'Database down' }, { status: 500, statusText: 'Server Error' });
    http.expectOne('/api/learn/sets/darija/words').flush({ words: WORDS });

    expect(store.labelIds()).toEqual([]);
    expect(shown()).toHaveLength(4);
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/'));
  });

  it('starts without a search on the next visit', () => {
    open();
    dispatcher.dispatch(wordsPageEvents.searched({ query: 'bzaf' }));
    dispatcher.dispatch(wordsPageEvents.closed());

    open();

    expect(store.query()).toBe('');
    expect(shown()).toHaveLength(4);
  });

  it('says why the words could not be loaded, and loads them again', () => {
    dispatcher.dispatch(wordsPageEvents.opened({ labelIds: [] }));
    http.expectOne('/api/learn/sets/darija/words').flush({ message: 'Database down' }, { status: 500, statusText: 'Server Error' });
    expect(store.status()).toBe('failed');
    expect(store.error()).toBe('Database down');

    dispatcher.dispatch(wordsPageEvents.retried());
    expect(store.status()).toBe('loading');
    http.expectOne('/api/learn/sets/darija/words').flush({ words: WORDS });
    expect(store.status()).toBe('ready');
  });

  describe('clips', () => {
    let played: string[];
    let paused: number;

    beforeEach(() => {
      played = [];
      paused = 0;
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
        played.push(new URL(this.src).pathname);
        return Promise.resolve();
      });
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => void paused++);
    });

    it('plays a clip only when asked, one at a time', () => {
      open();
      expect(played).toEqual([]);

      dispatcher.dispatch(wordsPageEvents.clipPlayed({ url: '/api/learn/clips/a-abcd1234.m4a' }));
      dispatcher.dispatch(wordsPageEvents.clipPlayed({ url: '/api/learn/clips/b-abcd1234.m4a' }));

      expect(played).toEqual(['/api/learn/clips/a-abcd1234.m4a', '/api/learn/clips/b-abcd1234.m4a']);
      expect(paused).toBe(1);
    });

    it('stops the clip when the page closes', () => {
      open();
      dispatcher.dispatch(wordsPageEvents.clipPlayed({ url: '/api/learn/clips/a-abcd1234.m4a' }));
      dispatcher.dispatch(wordsPageEvents.closed());

      expect(paused).toBe(1);
    });
  });
  describe('labels of a word', () => {
    it("saves the card's labels and shows them once the API has", () => {
      open();
      dispatcher.dispatch(wordsPageEvents.cardLabelsChanged({ id: 'd', labelIds: [3] }));

      const request = http.expectOne('/api/learn/cards/d');
      expect(request.request.method).toBe('PATCH');
      expect(request.request.body).toEqual({ labelIds: [3] });
      expect(store.shown().find(word => word.id === 'd')?.labelIds).toEqual([]);
      request.flush(cardDto('d', { front: 'daba', back: 'now', labelIds: [3] }));

      expect(store.shown().find(word => word.id === 'd')).toMatchObject({ labelIds: [3] });
      dispatcher.dispatch(wordsPageEvents.labelsFiltered({ labelIds: [3] }));
      expect(shown()).toEqual(['b', 'c', 'd']);
    });

    it('keeps the labels and says why when saving fails, until the next change', () => {
      open();
      dispatcher.dispatch(wordsPageEvents.cardLabelsChanged({ id: 'a', labelIds: [] }));
      http.expectOne('/api/learn/cards/a').flush({ message: 'Label not found' }, { status: 400, statusText: 'Bad Request' });

      expect(store.labelError()).toBe('Label not found');
      expect(store.shown()[0].labelIds).toEqual([2]);

      dispatcher.dispatch(wordsPageEvents.cardLabelsChanged({ id: 'a', labelIds: [3] }));
      expect(store.labelError()).toBeNull();
      http.expectOne('/api/learn/cards/a').flush(cardDto('a', { labelIds: [3] }));
    });

    it('takes a deleted label off the words', () => {
      open();

      dispatcher.dispatch(learnApiEvents.labelRemoved({ id: 2 }));

      expect(store.shown().map(word => word.labelIds)).toEqual([[], [3], [3], []]);
    });
  });
});
