import { TestBed } from '@angular/core/testing';
import { HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { Dispatcher } from '@ngrx/signals/events';
import { capturePageEvents, learnApiEvents, markingPageEvents } from './learn-events';
import { LearnLibraryStore } from './library.store';
import { toCard, toQueueCard } from './learn-models';
import { at, cardDto, DAY, languagesKnown, noLabels, queueCardDto, sourceDto } from './test-data';

describe('LearnLibraryStore', () => {
  let store: InstanceType<typeof LearnLibraryStore>;
  let http: HttpTestingController;
  let dispatcher: Dispatcher;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([{ path: 'capture', children: [] }])] });
    store = TestBed.inject(LearnLibraryStore);
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
    languagesKnown(dispatcher);
    noLabels(dispatcher);
  });

  afterEach(() => http.verify());

  const recording = (title = 'Greetings') => ({ file: new Blob(['audio']), fileName: 'tab.webm', title, reelUrl: null, creator: null });

  function open(sources = [sourceDto('source-1', { cardCount: 2 })], cards = [cardDto('b', { startMs: 3000, endMs: 3500 }), cardDto('a')]) {
    dispatcher.dispatch(capturePageEvents.opened());
    http.expectOne('/api/learn/sets/darija/sources').flush(sources);
    http.expectOne('/api/learn/sets/darija/cards').flush(cards);
  }

  it('loads sources and cards when the page opens, cards in the order of the recording', () => {
    dispatcher.dispatch(capturePageEvents.opened());
    expect(store.status()).toBe('loading');
    http.expectOne('/api/learn/sets/darija/sources').flush([sourceDto('source-1', { cardCount: 2 })]);
    http.expectOne('/api/learn/sets/darija/cards').flush([cardDto('b', { startMs: 3000, endMs: 3500 }), cardDto('a')]);

    expect(store.status()).toBe('ready');
    expect(store.sources()[0].audioUrl).toBe('/api/learn/sources/source-1/audio');
    expect(
      store
        .cardsBySource()
        .get('source-1')
        ?.map(card => card.id),
    ).toEqual(['a', 'b']);
  });

  it('marks a recording done and keeps it, its sound gone', () => {
    open();
    dispatcher.dispatch(markingPageEvents.sourceMarkedDone({ id: 'source-1' }));
    expect(store.isSaving()).toBe(true);

    const request = http.expectOne('/api/learn/sources/source-1/done');
    expect(request.request.method).toBe('POST');
    request.flush(sourceDto('source-1', { cardCount: 2, doneAt: at(0) }));

    expect(store.isSaving()).toBe(false);
    expect(store.sources()[0].doneAt).toEqual(new Date(at(0)));
    expect(store.cardsBySource().get('source-1')).toHaveLength(2);
  });

  it('loads for the marking page only what is not there yet', () => {
    dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-1', language: 'darija' }));
    expect(store.status()).toBe('loading');
    http.expectOne('/api/learn/sets/darija/sources').flush([sourceDto('source-1')]);
    http.expectOne('/api/learn/sets/darija/cards').flush([]);

    // Coming from the list: everything is there, nothing is asked again
    dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-1', language: 'darija' }));
    http.expectNone('/api/learn/sets/darija/sources');
    expect(store.status()).toBe('ready');
  });

  it('tries again for the marking page after the library failed', () => {
    dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-1', language: 'darija' }));
    http.expectOne('/api/learn/sets/darija/sources').flush(null, { status: 502, statusText: 'Bad Gateway' });
    expect(http.expectOne('/api/learn/sets/darija/cards').cancelled).toBe(true);
    expect(store.status()).toBe('failed');

    dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-1', language: 'darija' }));
    http.expectOne('/api/learn/sets/darija/sources').flush([sourceDto('source-1')]);
    http.expectOne('/api/learn/sets/darija/cards').flush([]);
    expect(store.status()).toBe('ready');
  });

  describe('another language (ADR 0013)', () => {
    const german = { chosen: 'german' as const, languages: ['darija' as const, 'german' as const], labelIds: [] };

    it('lists the recordings of the new language on the open capture page', () => {
      open();

      dispatcher.dispatch(learnApiEvents.languageChanged(german));

      expect(store.status()).toBe('loading');
      http.expectOne('/api/learn/sets/german/sources').flush([]);
      http.expectOne('/api/learn/sets/german/cards').flush([]);
      expect(store.sources()).toEqual([]);
    });

    it('loads nothing while no capture page is open, and again when one opens', () => {
      open();
      dispatcher.dispatch(capturePageEvents.closed());

      dispatcher.dispatch(learnApiEvents.languageChanged(german));

      expect(store.status()).toBe('idle');
      dispatcher.dispatch(capturePageEvents.opened());
      http.expectOne('/api/learn/sets/german/sources').flush([]);
      http.expectOne('/api/learn/sets/german/cards').flush([]);
    });

    it('loads the set of the recording for the marking page, whatever is chosen or loaded', () => {
      open();
      dispatcher.dispatch(capturePageEvents.closed());

      dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-9', language: 'german' }));

      expect(store.status()).toBe('loading');
      http.expectOne('/api/learn/sets/german/sources').flush([sourceDto('source-9', { language: 'german' })]);
      http.expectOne('/api/learn/sets/german/cards').flush([]);
      expect(store.language()).toBe('german');
      expect(store.sources().map(source => source.id)).toEqual(['source-9']);
    });

    it('does not list a recording that finished uploading after the list moved to another set', () => {
      open();
      dispatcher.dispatch(capturePageEvents.recordingSubmitted(recording()));
      const upload = http.expectOne({ method: 'POST', url: '/api/learn/sets/darija/sources' });

      dispatcher.dispatch(learnApiEvents.languageChanged(german));
      http.expectOne('/api/learn/sets/german/sources').flush([]);
      http.expectOne('/api/learn/sets/german/cards').flush([]);
      upload.flush(sourceDto('late'));

      expect(store.sources()).toEqual([]);
      expect(store.isUploading()).toBe(false);
    });

    it('sends the marking page back to the list: its recording is of the language left', async () => {
      open();
      dispatcher.dispatch(capturePageEvents.closed());
      dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-1', language: 'darija' }));

      dispatcher.dispatch(learnApiEvents.languageChanged(german));

      await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/capture'));
    });

    it('drops labels the new language does not use from the filter', () => {
      open();
      dispatcher.dispatch(capturePageEvents.labelsFiltered({ labelIds: [2, 3] }));

      dispatcher.dispatch(learnApiEvents.languageChanged({ ...german, labelIds: [3] }));

      expect(store.labelFilter()).toEqual([3]);
      http.expectOne('/api/learn/sets/german/sources').flush([]);
      http.expectOne('/api/learn/sets/german/cards').flush([]);
    });
  });

  it('says why the library could not be loaded', () => {
    dispatcher.dispatch(capturePageEvents.opened());
    http.expectOne('/api/learn/sets/darija/sources').flush({ message: 'Login required' }, { status: 401, statusText: 'Unauthorized' });
    // forkJoin drops the other request once one fails
    expect(http.expectOne('/api/learn/sets/darija/cards').cancelled).toBe(true);

    expect(store.status()).toBe('failed');
    expect(store.error()).toBe('Login required');
  });

  it('uploads a recording with its fields before the file, shows progress and adds the source', () => {
    open([], []);
    const file = new Blob(['audio'], { type: 'audio/webm' });

    dispatcher.dispatch(capturePageEvents.recordingSubmitted({ file, fileName: 'tab.webm', title: 'Greetings', reelUrl: null, creator: 'darija.daily' }));

    expect(store.upload()).toEqual({ status: 'uploading', percent: 0 });
    const request = http.expectOne('/api/learn/sets/darija/sources');
    expect([...(request.request.body as FormData).keys()]).toEqual(['title', 'creator', 'file']);
    request.event({ type: HttpEventType.UploadProgress, loaded: 40, total: 100 });
    expect(store.upload()).toEqual({ status: 'uploading', percent: 40 });
    // Sent completely: the server converts it now
    request.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    expect(store.upload()).toEqual({ status: 'processing', percent: 100 });
    request.flush(sourceDto('new'));
    expect(store.upload().status).toBe('idle');
    expect(store.sources().map(source => source.id)).toEqual(['new']);
  });

  it('shows 0 % while the browser does not know the size yet', () => {
    open([], []);
    dispatcher.dispatch(capturePageEvents.recordingSubmitted(recording()));

    const request = http.expectOne('/api/learn/sets/darija/sources');
    request.event({ type: HttpEventType.UploadProgress, loaded: 40 });

    expect(store.upload()).toEqual({ status: 'uploading', percent: 0 });
    request.flush(sourceDto('new'));
  });

  it('takes one recording at a time and drops a second one sent meanwhile', () => {
    open([], []);
    dispatcher.dispatch(capturePageEvents.recordingSubmitted(recording('first')));
    const request = http.expectOne('/api/learn/sets/darija/sources');
    request.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });

    dispatcher.dispatch(capturePageEvents.recordingSubmitted(recording('second')));

    expect(store.upload().percent).toBe(50);
    expect(store.isUploading()).toBe(true);
    request.flush(sourceDto('first'));
    http.expectNone('/api/learn/sets/darija/sources');
    expect(store.isUploading()).toBe(false);
  });

  it('keeps an upload failure and a change failure apart', () => {
    open();

    dispatcher.dispatch(capturePageEvents.recordingSubmitted(recording()));
    http.expectOne('/api/learn/sets/darija/sources').flush({ message: 'No audio found in this file' }, { status: 415, statusText: 'Unsupported Media Type' });
    expect(store.upload().status).toBe('failed');
    expect(store.error()).toBe('No audio found in this file');
    expect(store.isSaving()).toBe(false);

    dispatcher.dispatch(markingPageEvents.cardDeleted({ id: 'a' }));
    http.expectOne('/api/learn/cards/a').flush({ message: 'No such card' }, { status: 404, statusText: 'Not Found' });
    expect(store.upload().status).toBe('failed');
    expect(store.error()).toBe('No such card');
    expect(store.isSaving()).toBe(false);
  });

  it('adds a saved card once the API has stored it and counts it on its source', () => {
    open();

    dispatcher.dispatch(markingPageEvents.cardSubmitted({ sourceId: 'source-1', startMs: 5000, endMs: 5600, front: 'bzzaf', back: 'a lot' }));
    expect(store.isSaving()).toBe(true);
    expect(store.cards()).toHaveLength(2);
    http.expectOne({ method: 'POST', url: '/api/learn/sources/source-1/cards' }).flush(cardDto('c', { front: 'bzzaf', startMs: 5000, endMs: 5600 }));

    expect(store.isSaving()).toBe(false);
    expect(
      store
        .cardsBySource()
        .get('source-1')
        ?.map(card => card.front),
    ).toEqual(['word a', 'word b', 'bzzaf']);
    expect(store.sources()[0].cardCount).toBe(3);
  });

  it('stays saving until every change sent has been answered', () => {
    open();

    dispatcher.dispatch(markingPageEvents.cardEdited({ id: 'a', changes: { back: 'one' } }));
    dispatcher.dispatch(markingPageEvents.cardEdited({ id: 'b', changes: { back: 'two' } }));
    http.expectOne('/api/learn/cards/a').flush(cardDto('a', { back: 'one' }));

    expect(store.isSaving()).toBe(true);
    http.expectOne('/api/learn/cards/b').flush(cardDto('b', { back: 'two' }));
    expect(store.isSaving()).toBe(false);
  });

  it('sends the edit of a card before its deletion, in the order the user made them', () => {
    open();

    dispatcher.dispatch(markingPageEvents.cardEdited({ id: 'a', changes: { startMs: 900, endMs: 1700 } }));
    dispatcher.dispatch(markingPageEvents.cardDeleted({ id: 'a' }));

    const edit = http.expectOne({ method: 'PATCH', url: '/api/learn/cards/a' });
    http.expectNone({ method: 'DELETE', url: '/api/learn/cards/a' });
    edit.flush(cardDto('a', { startMs: 900, endMs: 1700 }));
    http.expectOne({ method: 'DELETE', url: '/api/learn/cards/a' }).flush(null, { status: 204, statusText: 'No Content' });
    expect(store.cards().map(card => card.id)).toEqual(['b']);
    expect(store.error()).toBeNull();
  });

  it('does not list a new card twice when a reload brought it first', () => {
    open();
    dispatcher.dispatch(markingPageEvents.cardSubmitted({ sourceId: 'source-1', startMs: 5000, endMs: 5600, front: 'bzzaf', back: 'a lot' }));
    const save = http.expectOne({ method: 'POST', url: '/api/learn/sources/source-1/cards' });

    open([sourceDto('source-1', { cardCount: 3 })], [cardDto('a'), cardDto('b'), cardDto('c')]);
    save.flush(cardDto('c'));

    expect(store.cards().map(card => card.id)).toEqual(['a', 'b', 'c']);
    expect(store.sources()[0].cardCount).toBe(3);
  });

  it('renames a source', () => {
    open();

    dispatcher.dispatch(capturePageEvents.sourceEdited({ id: 'source-1', changes: { title: 'Greetings' } }));
    const request = http.expectOne({ method: 'PATCH', url: '/api/learn/sources/source-1' });
    expect(request.request.body).toEqual({ title: 'Greetings' });
    request.flush(sourceDto('source-1', { title: 'Greetings', cardCount: 2 }));

    expect(store.sources()[0].title).toBe('Greetings');
  });

  it('replaces an edited card with what the API saved, including a new clip', () => {
    open();

    dispatcher.dispatch(markingPageEvents.cardEdited({ id: 'a', changes: { startMs: 900, endMs: 1700 } }));
    http.expectOne('/api/learn/cards/a').flush(cardDto('a', { startMs: 900, endMs: 1700, clip: 'a-ffff0000.m4a' }));

    expect(store.cards().find(card => card.id === 'a')?.clipUrl).toBe('/api/learn/clips/a-ffff0000.m4a');
  });

  it('removes a deleted card and keeps cards of a deleted source', () => {
    open();

    dispatcher.dispatch(markingPageEvents.cardDeleted({ id: 'a' }));
    http.expectOne('/api/learn/cards/a').flush(null, { status: 204, statusText: 'No Content' });
    expect(store.sources()[0].cardCount).toBe(1);

    dispatcher.dispatch(capturePageEvents.sourceDeleted({ id: 'source-1' }));
    http.expectOne('/api/learn/sources/source-1').flush(null, { status: 204, statusText: 'No Content' });
    expect(store.sources()).toEqual([]);
    expect(store.cards()).toEqual([expect.objectContaining({ id: 'b', sourceId: null })]);
  });

  it('keeps the list as it is and says why when a change is not saved', () => {
    open();

    dispatcher.dispatch(capturePageEvents.sourceEdited({ id: 'source-1', changes: { title: 'New' } }));
    http.expectOne('/api/learn/sources/source-1').flush({ message: 'No such source' }, { status: 404, statusText: 'Not Found' });

    expect(store.sources()[0].title).toBe('Reel source-1');
    expect(store.error()).toBe('No such source');
    expect(store.isSaving()).toBe(false);
  });

  it('takes the new schedule of a card reviewed in a learning session', () => {
    open();

    dispatcher.dispatch(learnApiEvents.cardRated({ card: toQueueCard(queueCardDto('a', { due: at(4 * DAY), reps: 1, status: 'review' }), '/api'), rating: 4 }));

    expect(store.cards().find(card => card.id === 'a')).toMatchObject({ reps: 1, status: 'review', due: new Date(at(4 * DAY)) });
    expect(store.cards().find(card => card.id === 'a')).not.toHaveProperty('nextDue');
  });

  describe('labels', () => {
    // Labels sit on cards (ADR 0010); a recording has those of its cards
    const sources = () => [sourceDto('market'), sourceDto('kitchen'), sourceDto('greeting')];
    const cards = () => [
      cardDto('m1', { sourceId: 'market', labelIds: [2] }),
      cardDto('k1', { sourceId: 'kitchen', labelIds: [3, 6] }),
      cardDto('k2', { sourceId: 'kitchen', labelIds: [6] }),
    ];
    const source = (id: string) => store.shownSources().find(shown => shown.id === id);

    it('gives each recording the labels of its cards, and those all of them have', () => {
      open(sources(), cards());

      expect(source('kitchen')).toMatchObject({ labelIds: [3, 6], sharedLabelIds: [6] });
      expect(source('market')).toMatchObject({ labelIds: [2], sharedLabelIds: [2] });
      expect(source('greeting')).toMatchObject({ labelIds: [], sharedLabelIds: [] });
    });

    it('shows only the recordings with a card of any of the chosen labels', () => {
      open(sources(), cards());
      expect(store.shownSources()).toHaveLength(3);

      dispatcher.dispatch(capturePageEvents.labelsFiltered({ labelIds: [2, 3] }));
      expect(store.shownSources().map(shown => shown.id)).toEqual(['market', 'kitchen']);

      dispatcher.dispatch(capturePageEvents.labelsFiltered({ labelIds: [] }));
      expect(store.shownSources()).toHaveLength(3);
    });

    it('puts labels on and takes them off every card of a recording, leaving the others', () => {
      open(sources(), cards());
      dispatcher.dispatch(capturePageEvents.sourceCardLabelsChanged({ id: 'kitchen', add: [8], remove: [6] }));
      expect(store.isSaving()).toBe(true);

      const request = http.expectOne('/api/learn/sources/kitchen/card-labels');
      expect(request.request.method).toBe('PATCH');
      expect(request.request.body).toEqual({ add: [8], remove: [6] });
      request.flush(sourceDto('kitchen', { cardCount: 2, labelIds: [3, 8] }));

      expect(store.isSaving()).toBe(false);
      expect(store.cards().map(card => [card.id, card.labelIds])).toEqual([
        ['m1', [2]],
        ['k1', [3, 8]],
        ['k2', [8]],
      ]);
      expect(source('kitchen')).toMatchObject({ labelIds: [3, 8], sharedLabelIds: [8] });
    });

    it('takes the labels of a word saved on the words page', () => {
      open(sources(), cards());

      dispatcher.dispatch(learnApiEvents.wordLabelsSaved(toCard(cardDto('m1', { sourceId: 'market', labelIds: [2, 3] }), '/api')));
      dispatcher.dispatch(learnApiEvents.wordLabelsSaved(toCard(cardDto('elsewhere', { labelIds: [3] }), '/api')));

      expect(source('market')?.labelIds).toEqual([2, 3]);
      expect(store.cards().map(card => card.id)).toEqual(['m1', 'k1', 'k2']);
    });

    it('takes a deleted label off the cards and out of the filter', () => {
      open(sources(), cards());
      dispatcher.dispatch(capturePageEvents.labelsFiltered({ labelIds: [3, 2] }));

      dispatcher.dispatch(learnApiEvents.labelRemoved({ id: 3 }));

      expect(store.cards().find(card => card.id === 'k1')?.labelIds).toEqual([6]);
      expect(store.labelFilter()).toEqual([2]);
      expect(store.shownSources().map(shown => shown.id)).toEqual(['market']);
    });
  });
});
