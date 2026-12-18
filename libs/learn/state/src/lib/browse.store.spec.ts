import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { Dispatcher } from '@ngrx/signals/events';
import { LEAVE_APP } from '@jost/shared';
import { BrowseStore, SWIPED_KEY } from './browse.store';
import { browsePageEvents, capturePageEvents } from './learn-events';
import { cardDto, languagesKnown } from './test-data';

describe('BrowseStore', () => {
  let store: InstanceType<typeof BrowseStore>;
  let http: HttpTestingController;
  let dispatcher: Dispatcher;
  let leaveApp: ReturnType<typeof vi.fn<(href: string) => void>>;

  beforeEach(() => {
    localStorage.removeItem(SWIPED_KEY);
    leaveApp = vi.fn<(href: string) => void>();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: LEAVE_APP, useValue: leaveApp }],
    });
    store = TestBed.inject(BrowseStore);
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
    languagesKnown(dispatcher);
    // The labels are there already, as after the capture page
    dispatcher.dispatch(capturePageEvents.opened());
    http.expectOne('/api/learn/labels').flush([2, 3].map(id => ({ id, name: `Label ${id}`, color: 'mint' })));
  });

  afterEach(() => http.verify());

  function openWith(ids: string[], labelIds: number[] = []) {
    dispatcher.dispatch(browsePageEvents.opened({ labelIds }));
    const request = http.expectOne(req => req.url === '/api/learn/sets/darija/browse');
    request.flush({ cards: ids.map(id => cardDto(id)) });
    return request;
  }

  const shown = () => store.current()?.id;

  it('loads every card of the labels and shows the first, its answer hidden', () => {
    const request = openWith(['a', 'b'], [3]);

    expect(request.request.params.get('labels')).toBe('3');
    expect(shown()).toBe('a');
    expect(store.revealed()).toBe(false);
    expect(store.current()?.clipUrl).toBe('/api/learn/clips/a-abcd1234.m4a');
  });

  it('goes back and forth, each card hidden again, and finishes after the last', () => {
    openWith(['a', 'b']);
    dispatcher.dispatch(browsePageEvents.wentBack({ swiped: false }));
    expect(shown()).toBe('a');
    expect(store.isFirst()).toBe(true);

    dispatcher.dispatch(browsePageEvents.answerShown());
    dispatcher.dispatch(browsePageEvents.movedOn({ swiped: false }));
    expect(shown()).toBe('b');
    expect(store.revealed()).toBe(false);

    dispatcher.dispatch(browsePageEvents.movedOn({ swiped: false }));
    expect(store.isFinished()).toBe(true);
    dispatcher.dispatch(browsePageEvents.movedOn({ swiped: false }));
    dispatcher.dispatch(browsePageEvents.wentBack({ swiped: false }));
    expect(shown()).toBe('b');
  });

  it('shuffles again from the start', () => {
    openWith(['a', 'b']);
    dispatcher.dispatch(browsePageEvents.movedOn({ swiped: false }));
    dispatcher.dispatch(browsePageEvents.movedOn({ swiped: false }));

    dispatcher.dispatch(browsePageEvents.reshuffled());
    http.expectOne('/api/learn/sets/darija/browse').flush({ cards: [cardDto('b'), cardDto('a')] });

    expect(shown()).toBe('b');
    expect(store.isFinished()).toBe(false);
  });

  it('says why the cards could not be loaded', () => {
    dispatcher.dispatch(browsePageEvents.opened({ labelIds: [] }));
    http.expectOne('/api/learn/sets/darija/browse').flush({ message: 'Database down' }, { status: 503, statusText: 'Service Unavailable' });

    expect(store.status()).toBe('failed');
    expect(store.error()).toBe('Database down');
    expect(leaveApp).not.toHaveBeenCalled();
  });

  it('sends a visitor to the login, and back here, while no account is shared', () => {
    dispatcher.dispatch(browsePageEvents.opened({ labelIds: [] }));
    http.expectOne('/api/learn/sets/darija/browse').flush({ message: 'Login required' }, { status: 401, statusText: 'Unauthorized' });

    expect(leaveApp).toHaveBeenCalledWith('/login?returnUrl=%2F');
    // No error flashes up while the page leaves
    expect(store.status()).toBe('loading');
  });

  it('keeps the filter in the address and drops labels that do not exist', async () => {
    dispatcher.dispatch(browsePageEvents.opened({ labelIds: [2, 99] }));
    const [first, second] = http.match(req => req.url === '/api/learn/sets/darija/browse');
    expect(first.cancelled).toBe(true);
    expect(second.request.params.get('labels')).toBe('2');
    second.flush({ cards: [] });
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/?labels=2'));

    dispatcher.dispatch(browsePageEvents.labelsFiltered({ labelIds: [2, 3] }));
    http.expectOne(req => req.url === '/api/learn/sets/darija/browse').flush({ cards: [] });
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/?labels=2,3'));
  });

  describe('swipe hint', () => {
    afterEach(() => localStorage.removeItem(SWIPED_KEY));

    it('shows until the first swipe, not after keys or buttons, and the device remembers it', () => {
      openWith(['a', 'b', 'c']);
      expect(store.swipeHint()).toBe(true);

      dispatcher.dispatch(browsePageEvents.movedOn({ swiped: false }));
      expect(store.swipeHint()).toBe(true);
      expect(localStorage.getItem(SWIPED_KEY)).toBeNull();

      dispatcher.dispatch(browsePageEvents.wentBack({ swiped: true }));
      expect(store.swipeHint()).toBe(false);
      expect(localStorage.getItem(SWIPED_KEY)).toBe('yes');
      // A key afterwards does not bring it back
      dispatcher.dispatch(browsePageEvents.movedOn({ swiped: false }));
      expect(store.swipeHint()).toBe(false);
    });

    it('does not show on a device that has swiped before', () => {
      localStorage.setItem(SWIPED_KEY, 'yes');
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });

      expect(TestBed.inject(BrowseStore).swipeHint()).toBe(false);
    });
  });

  describe('clips', () => {
    let played: string[];

    beforeEach(() => {
      played = [];
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
        played.push(new URL(this.src).pathname);
        return Promise.resolve();
      });
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    });

    it('plays each card when it comes up, going back too, and again on request', () => {
      openWith(['a', 'b']);
      dispatcher.dispatch(browsePageEvents.answerShown());
      dispatcher.dispatch(browsePageEvents.movedOn({ swiped: false }));
      dispatcher.dispatch(browsePageEvents.wentBack({ swiped: false }));
      dispatcher.dispatch(browsePageEvents.clipPlayed({ url: '/api/learn/clips/a-abcd1234.m4a' }));

      expect(played).toEqual(['a', 'b', 'a', 'a'].map(id => `/api/learn/clips/${id}-abcd1234.m4a`));
    });

    it('plays nothing after the page closed', () => {
      openWith(['a', 'b']);
      dispatcher.dispatch(browsePageEvents.closed());
      dispatcher.dispatch(browsePageEvents.movedOn({ swiped: false }));

      expect(played).toEqual(['/api/learn/clips/a-abcd1234.m4a']);
    });
  });
});
