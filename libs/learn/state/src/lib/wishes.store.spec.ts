import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Dispatcher } from '@ngrx/signals/events';
import { Subject } from 'rxjs';
import type { LearnWishDto } from '@jost/models';
import { type AccountEvent, ACCOUNT_EVENTS } from '@jost/shared';
import { wishesPageEvents } from './learn-events';
import { languagesKnown, noLabels } from './test-data';
import { WishesStore } from './wishes.store';

function wishDto(id: string, overrides: Partial<LearnWishDto> = {}): LearnWishDto {
  return {
    id,
    language: 'darija',
    meaning: `meaning ${id}`,
    front: null,
    usage: null,
    example: null,
    labelIds: [],
    wishedBy: 'Jost',
    createdAt: '2026-12-18T10:00:00.000Z',
    canWithdraw: true,
    ...overrides,
  };
}

describe('WishesStore', () => {
  let store: InstanceType<typeof WishesStore>;
  let http: HttpTestingController;
  let dispatcher: Dispatcher;
  let stream: Subject<AccountEvent>;

  beforeEach(() => {
    stream = new Subject<AccountEvent>();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ACCOUNT_EVENTS, useValue: stream }] });
    store = TestBed.inject(WishesStore);
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
    languagesKnown(dispatcher);
    noLabels(dispatcher);
  });

  afterEach(async () => {
    http.verify();
    vi.restoreAllMocks();
  });

  function open(wishes = [wishDto('a')]) {
    dispatcher.dispatch(wishesPageEvents.opened());
    answer(wishes);
  }

  function answer(wishes: LearnWishDto[]) {
    http.expectOne('/api/learn/sets/darija/wishes').flush(wishes);
  }

  it('loads the wishes of the chosen set, and nothing to record: that is the Record page', () => {
    open();
    expect(store.status()).toBe('ready');
    expect(store.wishes().map(wish => wish.id)).toEqual(['a']);
    http.expectNone('/api/learn/wishes/to-record');
  });

  it('loads again when the stream says something changed, only while the page is open', () => {
    open();
    stream.next('wishes-changed');
    answer([wishDto('a'), wishDto('b')]);
    expect(store.wishes().map(wish => wish.id)).toEqual(['a', 'b']);
    // The list stays shown while it loads again
    stream.next('reconnected');
    expect(store.status()).toBe('ready');
    answer([]);
    // The languages too, which may have changed meanwhile (LanguageStore)
    expect(http.match('/api/learn/languages')).toHaveLength(1);

    dispatcher.dispatch(wishesPageEvents.closed());
    stream.next('wishes-changed');
    http.expectNone('/api/learn/sets/darija/wishes');
  });

  it('sends a wish for the chosen set and shows it once saved; a refusal says why', () => {
    open([]);
    dispatcher.dispatch(wishesPageEvents.wished({ meaning: 'please', labelIds: [2], front: null, usage: null, example: null }));
    expect(store.wishing()).toBe(true);
    const request = http.expectOne({ method: 'POST', url: '/api/learn/sets/darija/wishes' });
    expect(request.request.body).toEqual({ meaning: 'please', labelIds: [2] });
    request.flush(wishDto('p', { meaning: 'please' }));
    expect(store.wishes().map(wish => wish.meaning)).toEqual(['please']);
    expect(store.wishesMade()).toBe(1);

    dispatcher.dispatch(wishesPageEvents.wished({ meaning: 'goodbye', labelIds: [], front: null, usage: null, example: null }));
    http
      .expectOne({ method: 'POST', url: '/api/learn/sets/darija/wishes' })
      .flush({ message: 'Darija has this word already: bslama (goodbye)' }, { status: 409, statusText: 'Conflict' });
    expect(store.wishError()).toBe('Darija has this word already: bslama (goodbye)');
    expect(store.wishing()).toBe(false);
    expect(store.wishesMade()).toBe(1);
  });

  it('sends the word written ahead, with its notes', () => {
    open([]);
    dispatcher.dispatch(wishesPageEvents.wished({ meaning: 'water', labelIds: [], front: 'Wasser', usage: null, example: 'Ein Glas Wasser, bitte.' }));
    const request = http.expectOne({ method: 'POST', url: '/api/learn/sets/darija/wishes' });
    // Empty ones are left out, as the API takes no null for the word
    expect(request.request.body).toEqual({ meaning: 'water', labelIds: [], front: 'Wasser', example: 'Ein Glas Wasser, bitte.' });
  });

  it('withdraws a wish', () => {
    open();
    dispatcher.dispatch(wishesPageEvents.withdrawn({ id: 'a' }));
    http.expectOne({ method: 'DELETE', url: '/api/learn/wishes/a' }).flush(null, { status: 204, statusText: 'No Content' });
    expect(store.wishes()).toEqual([]);
  });

  it('counts a wish that is gone already as withdrawn, as after a second tap', () => {
    open();
    dispatcher.dispatch(wishesPageEvents.withdrawn({ id: 'a' }));
    http.expectOne({ method: 'DELETE', url: '/api/learn/wishes/a' }).flush({ message: 'Not found' }, { status: 404, statusText: 'Not Found' });
    expect(store.wishes()).toEqual([]);
    expect(store.withdrawError()).toBeNull();
  });
});
