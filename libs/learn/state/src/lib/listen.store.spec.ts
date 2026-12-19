import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { Dispatcher } from '@ngrx/signals/events';
import type { LearnCardDto } from '@jost/models';
import { LEAVE_APP } from '@jost/shared';
import { capturePageEvents, learnApiEvents, listenPageEvents } from './learn-events';
import { LISTEN_RANDOM, ListenStore } from './listen.store';
import { cardDto, languagesKnown } from './test-data';

const meaning = (id: string) => `word ${id} in English`;

describe('ListenStore', () => {
  let store: InstanceType<typeof ListenStore>;
  let http: HttpTestingController;
  let dispatcher: Dispatcher;
  let leaveApp: ReturnType<typeof vi.fn<(href: string) => void>>;

  beforeEach(() => {
    leaveApp = vi.fn<(href: string) => void>();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: LEAVE_APP, useValue: leaveApp },
        // Nothing moves: the cards are asked in their order, the right meaning comes first
        { provide: LISTEN_RANDOM, useValue: () => 0.999 },
      ],
    });
    store = TestBed.inject(ListenStore);
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
    languagesKnown(dispatcher);
    dispatcher.dispatch(capturePageEvents.opened());
    http.expectOne('/api/learn/labels').flush([2, 3].map(id => ({ id, name: `Label ${id}`, color: 'mint' })));
  });

  afterEach(() => http.verify());

  function openWith(cards: LearnCardDto[], labelIds: number[] = []) {
    dispatcher.dispatch(listenPageEvents.opened({ labelIds }));
    const request = http.expectOne(req => req.url === '/api/learn/sets/darija/browse');
    request.flush({ cards });
    return request;
  }

  const five = () => ['a', 'b', 'c', 'd', 'e'].map(id => cardDto(id));
  const asked = () => store.current()?.card.id;

  it('loads every card of the language, whatever the labels, and asks those of the labels', () => {
    const cards = five();
    cards[1].labelIds = [3];
    const request = openWith(cards, [3]);

    expect(request.request.params.has('labels')).toBe(false);
    expect(store.status()).toBe('ready');
    expect(store.questions().map(question => question.card.id)).toEqual(['b']);
    expect(store.current()?.choices).toEqual([meaning('b'), meaning('a'), meaning('c'), meaning('d')]);
    expect(store.current()?.card.clipUrl).toBe('/api/learn/clips/b-abcd1234.m4a');
  });

  it('counts a right first answer', () => {
    openWith(five());

    dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning('a') }));
    expect(store.isRight()).toBe(true);
    // A second answer to the same question changes nothing
    dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning('b') }));
    expect(store.chosen()).toBe(meaning('a'));
    expect(store.rightFirstTime()).toBe(1);
    expect(store.questions()).toHaveLength(5);

    dispatcher.dispatch(listenPageEvents.movedOn());
    expect(asked()).toBe('b');
    expect(store.answered()).toBe(false);
  });

  it('skips a question moved past unanswered: it does not come again or count', () => {
    openWith(five().slice(0, 4));

    dispatcher.dispatch(listenPageEvents.movedOn());
    expect(asked()).toBe('b');
    for (const id of ['b', 'c', 'd']) {
      dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning(id) }));
      dispatcher.dispatch(listenPageEvents.movedOn());
    }

    expect(store.isFinished()).toBe(true);
    expect(store.questions()).toHaveLength(4);
    expect(store.asked()).toBe(3);
    expect(store.rightFirstTime()).toBe(3);
    // Past the end, nothing moves
    dispatcher.dispatch(listenPageEvents.movedOn());
    expect(store.index()).toBe(4);
  });

  it('goes back to look at the questions passed, as they were answered, and forward again', () => {
    openWith(five());
    dispatcher.dispatch(listenPageEvents.wentBack());
    expect(store.reviewing()).toBe(false);

    dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning('b') }));
    dispatcher.dispatch(listenPageEvents.movedOn());
    dispatcher.dispatch(listenPageEvents.movedOn());
    dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning('c') }));

    dispatcher.dispatch(listenPageEvents.wentBack());
    expect(store.shown()?.card.id).toBe('b');
    expect(store.reviewing()).toBe(true);
    expect(store.shownChosen()).toBeNull();
    dispatcher.dispatch(listenPageEvents.wentBack());
    expect(store.shown()?.card.id).toBe('a');
    expect(store.shownChosen()).toBe(meaning('b'));
    // Before the first there is nothing; looking back takes no answer
    dispatcher.dispatch(listenPageEvents.wentBack());
    dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning('a') }));
    expect(store.shown()?.card.id).toBe('a');
    expect(store.shownChosen()).toBe(meaning('b'));
    // Only c counts, answered right before looking back
    expect(store.rightFirstTime()).toBe(1);

    dispatcher.dispatch(listenPageEvents.movedOn());
    dispatcher.dispatch(listenPageEvents.movedOn());
    // Back at the question being asked, with its answer, nothing skipped on the way
    expect(store.reviewing()).toBe(false);
    expect(store.shown()?.card.id).toBe('c');
    expect(store.shownChosen()).toBe(meaning('c'));
    expect(store.index()).toBe(2);
  });

  it('still counts a card answered wrongly when it is skipped the second time', () => {
    openWith(five().slice(0, 4));

    dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning('b') }));
    for (let i = 0; i < 5; i++) dispatcher.dispatch(listenPageEvents.movedOn());

    expect(store.isFinished()).toBe(true);
    expect(store.asked()).toBe(1);
    expect(store.rightFirstTime()).toBe(0);
  });

  it('asks a card answered wrongly again at the end, its meanings in another order, until it is right', () => {
    openWith(five().slice(0, 4));

    dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning('b') }));
    expect(store.isRight()).toBe(false);
    expect(store.questions()).toHaveLength(5);
    const again = store.questions()[4];
    expect(again).toMatchObject({ again: true, choices: [meaning('b'), meaning('c'), meaning('d'), meaning('a')] });
    expect(again.card.id).toBe('a');

    for (const id of ['b', 'c', 'd']) {
      dispatcher.dispatch(listenPageEvents.movedOn());
      dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning(id) }));
    }
    dispatcher.dispatch(listenPageEvents.movedOn());
    expect(store.current()).toBe(again);
    dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning('c') }));
    dispatcher.dispatch(listenPageEvents.movedOn());
    dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning('a') }));
    dispatcher.dispatch(listenPageEvents.movedOn());

    expect(store.isFinished()).toBe(true);
    expect(store.asked()).toBe(4);
    // Right the second or third time does not count
    expect(store.rightFirstTime()).toBe(3);
  });

  it('deals a new round from the cards it has, for a new order or other labels', async () => {
    const cards = five();
    cards[2].labelIds = [2];
    openWith(cards);
    dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning('a') }));
    dispatcher.dispatch(listenPageEvents.movedOn());

    dispatcher.dispatch(listenPageEvents.reshuffled());
    expect(asked()).toBe('a');
    expect(store.rightFirstTime()).toBe(0);

    dispatcher.dispatch(listenPageEvents.labelsFiltered({ labelIds: [2] }));
    http.expectNone(req => req.url === '/api/learn/sets/darija/browse');
    expect(store.questions().map(question => question.card.id)).toEqual(['c']);
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/?labels=2'));
  });

  it('knows when the language has too few meanings to ask', () => {
    openWith([cardDto('a'), cardDto('b'), cardDto('c'), cardDto('d', { back: 'Word A in English' })]);

    expect(store.questions()).toEqual([]);
    expect(store.tooFewMeanings()).toBe(true);
  });

  it('loads the cards of another language', () => {
    openWith(five());

    dispatcher.dispatch(learnApiEvents.languageChanged({ chosen: 'german', languages: ['darija', 'german'], learns: ['darija', 'german'], labelIds: [] }));
    expect(store.status()).toBe('loading');
    http.expectOne('/api/learn/sets/german/browse').flush({ cards: [] });

    expect(store.status()).toBe('ready');
    expect(store.questions()).toEqual([]);
  });

  it('deals the round with labels filtered while the cards still load, without asking again', () => {
    const cards = five();
    cards[3].labelIds = [2];
    dispatcher.dispatch(listenPageEvents.opened({ labelIds: [] }));
    dispatcher.dispatch(listenPageEvents.labelsFiltered({ labelIds: [2] }));
    expect(store.status()).toBe('loading');

    http.expectOne('/api/learn/sets/darija/browse').flush({ cards });

    expect(store.questions().map(question => question.card.id)).toEqual(['d']);
  });

  it('deals nothing for a page closed while its cards load', () => {
    dispatcher.dispatch(listenPageEvents.opened({ labelIds: [] }));
    const request = http.expectOne('/api/learn/sets/darija/browse');

    dispatcher.dispatch(listenPageEvents.closed());

    expect(request.cancelled).toBe(true);
    expect(store.status()).toBe('idle');
    expect(store.questions()).toEqual([]);
  });

  it('says why the cards could not be loaded, and sends an ended session to the login, way and labels kept', async () => {
    await TestBed.inject(Router).navigateByUrl('/?mode=listen&labels=3');
    dispatcher.dispatch(listenPageEvents.opened({ labelIds: [] }));
    http.expectOne('/api/learn/sets/darija/browse').flush({ message: 'Database down' }, { status: 503, statusText: 'Service Unavailable' });
    expect(store.status()).toBe('failed');
    expect(store.error()).toBe('Database down');

    dispatcher.dispatch(listenPageEvents.retried());
    http.expectOne('/api/learn/sets/darija/browse').flush({ message: 'Login required' }, { status: 401, statusText: 'Unauthorized' });
    expect(leaveApp).toHaveBeenCalledWith(`/login?returnUrl=${encodeURIComponent('/?mode=listen&labels=3')}`);
  });

  describe('clips', () => {
    let played: string[];

    beforeEach(() => {
      played = [];
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
        played.push(new URL(this.src).pathname.replace(/^\/api\/learn\/clips\/(\w+)-abcd1234\.m4a$/, '$1'));
        return Promise.resolve();
      });
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    });

    it('plays each question when it comes up, again on request and after a wrong answer, not after a right one', () => {
      openWith(five());
      dispatcher.dispatch(listenPageEvents.clipPlayed({ url: '/api/learn/clips/a-abcd1234.m4a' }));
      dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning('b') }));
      dispatcher.dispatch(listenPageEvents.movedOn());
      dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning('b') }));
      dispatcher.dispatch(listenPageEvents.movedOn());

      expect(played).toEqual(['a', 'a', 'a', 'b', 'c']);
    });

    it('plays the next question when one is skipped, and nothing after the last', () => {
      openWith(five().slice(0, 4));
      for (let i = 0; i < 4; i++) dispatcher.dispatch(listenPageEvents.movedOn());

      expect(played).toEqual(['a', 'b', 'c', 'd']);
    });

    it('plays the question looked back at, and the one being asked on the way forward', () => {
      openWith(five());
      dispatcher.dispatch(listenPageEvents.answerChosen({ meaning: meaning('a') }));
      dispatcher.dispatch(listenPageEvents.movedOn());
      dispatcher.dispatch(listenPageEvents.wentBack());
      dispatcher.dispatch(listenPageEvents.movedOn());

      expect(played).toEqual(['a', 'b', 'a', 'b']);
    });

    it('plays nothing after the page closed', () => {
      openWith(five());
      dispatcher.dispatch(listenPageEvents.closed());
      dispatcher.dispatch(listenPageEvents.clipPlayed({ url: '/api/learn/clips/b-abcd1234.m4a' }));

      expect(played).toEqual(['a']);
    });
  });
});
