import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { Dispatcher } from '@ngrx/signals/events';
import { Subject } from 'rxjs';
import { type AccountEvent, ACCOUNT_EVENTS } from '@jost/shared';
import type { LearnCardDto } from '@jost/models';
import { capturePageEvents, reviewPageEvents } from './learn-events';
import { ReviewStore } from './review.store';
import { at, DAY, languagesKnown, MINUTE, queueCardDto } from './test-data';

// The server reviewed at at(0); due is relative to that
const reviewed = (id: string, dueIn: number, overrides: Partial<LearnCardDto> = {}) =>
  queueCardDto(id, { due: at(dueIn), lastReviewAt: at(0), reps: 1, status: dueIn < DAY ? 'learning' : 'review', ...overrides });

describe('ReviewStore', () => {
  let store: InstanceType<typeof ReviewStore>;
  let http: HttpTestingController;
  let dispatcher: Dispatcher;
  let accountEvents: Subject<AccountEvent>;

  beforeEach(() => {
    accountEvents = new Subject<AccountEvent>();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), { provide: ACCOUNT_EVENTS, useValue: accountEvents }],
    });
    store = TestBed.inject(ReviewStore);
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
    languagesKnown(dispatcher);
    // The labels are there already, as after the capture page
    dispatcher.dispatch(capturePageEvents.opened());
    http.expectOne('/api/learn/labels').flush([2, 3, 4, 5, 7].map(id => ({ id, name: `Label ${id}`, color: 'mint' })));
  });

  afterEach(() => http.verify());

  function current() {
    const card = store.current();
    if (!card) throw new Error('No card in the queue');
    return card;
  }

  function openWith(...ids: string[]) {
    dispatcher.dispatch(reviewPageEvents.opened({ labelIds: [] }));
    http.expectOne('/api/learn/sets/darija/review-queue').flush({ cards: ids.map(id => queueCardDto(id)) });
  }

  function rate(rating: 1 | 2 | 3 | 4) {
    const card = current();
    dispatcher.dispatch(reviewPageEvents.cardRated({ card, rating }));
    return http.expectOne(`/api/learn/cards/${card.id}/review`);
  }

  it('asks again for a queue it was refused once the access changed, as when Learn SRS is turned on', () => {
    dispatcher.dispatch(reviewPageEvents.opened({ labelIds: [] }));
    http.expectOne('/api/learn/sets/darija/review-queue').flush({ message: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });
    expect(store.status()).toBe('failed');

    accountEvents.next('wishes-changed');
    http.expectNone('/api/learn/sets/darija/review-queue');
    accountEvents.next('access-changed');
    http.expectOne('/api/learn/sets/darija/review-queue').flush({ cards: [queueCardDto('a')] });
    expect(store.status()).toBe('ready');

    // A round under way stays as it is: the guard and the page decide what shows
    accountEvents.next('access-changed');
    http.expectNone('/api/learn/sets/darija/review-queue');
    dispatcher.dispatch(reviewPageEvents.closed());
    accountEvents.next('access-changed');
    expect(store.status()).toBe('idle');
    // The languages load again each time too (LanguageStore)
    expect(http.match('/api/learn/languages')).toHaveLength(3);
  });

  it('loads the queue when the page opens and shows its first card', () => {
    dispatcher.dispatch(reviewPageEvents.opened({ labelIds: [] }));
    expect(store.status()).toBe('loading');

    http.expectOne('/api/learn/sets/darija/review-queue').flush({ cards: [queueCardDto('a'), queueCardDto('b')] });

    expect(store.status()).toBe('ready');
    expect(current().id).toBe('a');
    expect(current().clipUrl).toBe('/api/learn/clips/a-abcd1234.m4a');
    expect(current().nextDue.easy).toEqual(new Date(at(4 * DAY)));
    expect(store.isDone()).toBe(false);
  });

  it('says why the queue could not be loaded', () => {
    dispatcher.dispatch(reviewPageEvents.opened({ labelIds: [] }));
    http.expectOne('/api/learn/sets/darija/review-queue').flush({ message: 'Login required' }, { status: 401, statusText: 'Unauthorized' });

    expect(store.status()).toBe('failed');
    expect(store.error()).toBe('Login required');
  });

  it('shows the answer, then takes the rated card off at once and counts it once saved', () => {
    openWith('a', 'b');
    dispatcher.dispatch(reviewPageEvents.answerShown());
    expect(store.revealed()).toBe(true);

    const request = rate(3);

    expect(current().id).toBe('b');
    expect(store.revealed()).toBe(false);
    expect(store.isSaving()).toBe(true);
    expect(request.request.body).toEqual({ rating: 3 });
    request.flush(reviewed('a', 4 * DAY));
    expect(store.isSaving()).toBe(false);
    expect(store.reviewedCount()).toBe(1);
    expect(store.queue().map(card => card.id)).toEqual(['b']);
  });

  it('brings a card due again within 20 minutes of its review back at the end', () => {
    openWith('a', 'b', 'c');

    rate(1).flush(reviewed('a', 19 * MINUTE));
    rate(1).flush(reviewed('b', 20 * MINUTE));

    expect(store.queue().map(card => card.id)).toEqual(['c', 'a']);
  });

  it('decides with the server times, whatever the clock of the device says', () => {
    openWith('a');

    // Reviewed and due a minute apart, both long before the device's "now"
    rate(1).flush(queueCardDto('a', { lastReviewAt: at(-30 * DAY), due: at(-30 * DAY + MINUTE), reps: 1 }));

    expect(store.queue().map(card => card.id)).toEqual(['a']);
  });

  it('is not done while the last rating may still bring its card back', () => {
    openWith('a');

    const request = rate(1);
    expect(store.isDone()).toBe(false);

    request.flush(reviewed('a', MINUTE));
    expect(store.isDone()).toBe(false);
    expect(current().id).toBe('a');

    rate(4).flush(reviewed('a', 4 * DAY));
    expect(store.isDone()).toBe(true);
    expect(store.ratings()).toEqual({ 1: 1, 2: 0, 3: 0, 4: 1 });
  });

  it('puts the card back in front and says so when the rating is not saved', () => {
    openWith('a', 'b');

    rate(2).flush(null, { status: 0, statusText: 'Unknown Error' });

    expect(current().id).toBe('a');
    expect(store.error()).toBe('No connection to the server');
    expect(store.reviewedCount()).toBe(0);
    expect(store.isSaving()).toBe(false);
  });

  it('saves ratings one after the other, in the order given, also after one fails', () => {
    openWith('a', 'b');

    dispatcher.dispatch(reviewPageEvents.cardRated({ card: current(), rating: 4 }));
    dispatcher.dispatch(reviewPageEvents.cardRated({ card: current(), rating: 4 }));

    http.expectNone('/api/learn/cards/b/review');
    http.expectOne('/api/learn/cards/a/review').flush(null, { status: 500, statusText: 'Server Error' });
    http.expectOne('/api/learn/cards/b/review').flush(reviewed('b', 4 * DAY));
    expect(store.queue().map(card => card.id)).toEqual(['a']);
    expect(store.ratings()).toEqual({ 1: 0, 2: 0, 3: 0, 4: 1 });
  });

  it('does not show a card again whose rating was still being saved when the queue was reloaded', () => {
    openWith('a', 'b');
    const request = rate(3);

    // The server answers the reload before the rating is saved, with a's old state
    dispatcher.dispatch(reviewPageEvents.opened({ labelIds: [] }));
    http.expectOne('/api/learn/sets/darija/review-queue').flush({ cards: [queueCardDto('a'), queueCardDto('b')] });
    expect(store.queue().map(card => card.id)).toEqual(['b']);

    request.flush(reviewed('a', 4 * DAY));
    expect(store.queue().map(card => card.id)).toEqual(['b']);
  });

  describe('labels', () => {
    it('loads only the cards of the labels from the address', () => {
      dispatcher.dispatch(reviewPageEvents.opened({ labelIds: [2, 5] }));

      const request = http.expectOne(req => req.url === '/api/learn/sets/darija/review-queue');
      expect(request.request.params.get('labels')).toBe('2,5');
      request.flush({ cards: [queueCardDto('a')] });
      expect(store.labelIds()).toEqual([2, 5]);
    });

    it('loads again when the filter changes, drops the older answer and keeps the filter in the address', async () => {
      openWith('a');
      dispatcher.dispatch(reviewPageEvents.labelsFiltered({ labelIds: [3] }));
      dispatcher.dispatch(reviewPageEvents.labelsFiltered({ labelIds: [3, 4] }));

      const [older, newer] = http.match(req => req.url === '/api/learn/sets/darija/review-queue');
      expect(older.cancelled).toBe(true);
      expect(newer.request.params.get('labels')).toBe('3,4');
      newer.flush({ cards: [queueCardDto('b')] });
      expect(current().id).toBe('b');

      await TestBed.inject(Router).navigated;
      await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/?labels=3,4'));

      dispatcher.dispatch(reviewPageEvents.labelsFiltered({ labelIds: [] }));
      const all = http.expectOne('/api/learn/sets/darija/review-queue');
      expect(all.request.params.has('labels')).toBe(false);
      all.flush({ cards: [] });
      await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/'));
    });
  });

  describe('changing the filter while a rating is saved', () => {
    it('keeps the answered card out of the new round and its summary', () => {
      openWith('a', 'b');
      const request = rate(1);
      dispatcher.dispatch(reviewPageEvents.labelsFiltered({ labelIds: [3] }));
      http.expectOne(req => req.url === '/api/learn/sets/darija/review-queue').flush({ cards: [queueCardDto('c')] });

      // "Again" would bring it back at the end of the round it came from
      request.flush(reviewed('a', MINUTE));

      expect(store.queue().map(card => card.id)).toEqual(['c']);
      expect(store.reviewedCount()).toBe(0);
      expect(store.isSaving()).toBe(false);
    });

    it('does not put a card whose rating failed into the new round', () => {
      openWith('a');
      const request = rate(3);
      dispatcher.dispatch(reviewPageEvents.labelsFiltered({ labelIds: [3] }));
      http.expectOne(req => req.url === '/api/learn/sets/darija/review-queue').flush({ cards: [queueCardDto('c')] });

      request.flush({ message: 'Offline' }, { status: 503, statusText: 'Service Unavailable' });

      expect(store.queue().map(card => card.id)).toEqual(['c']);
      expect(store.error()).toBe('Offline');
    });
  });

  describe('unknown labels', () => {
    it('drops labels that do not exist from the filter, and loads again', async () => {
      dispatcher.dispatch(reviewPageEvents.opened({ labelIds: [3, 99] }));

      const [first, second] = http.match(req => req.url === '/api/learn/sets/darija/review-queue');
      expect(first.cancelled).toBe(true);
      expect(second.request.params.get('labels')).toBe('3');
      second.flush({ cards: [] });
      expect(store.labelIds()).toEqual([3]);
      await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/?labels=3'));
    });
  });

  describe('practice', () => {
    function practiseWith(...ids: string[]) {
      dispatcher.dispatch(reviewPageEvents.practiceStarted());
      expect(store.status()).toBe('loading');
      http.expectOne(req => req.url === '/api/learn/sets/darija/practice').flush({ cards: ids.map(id => queueCardDto(id)) });
    }

    it('loads a round of the filtered cards, due or not', () => {
      dispatcher.dispatch(reviewPageEvents.opened({ labelIds: [7] }));
      http.expectOne(req => req.url === '/api/learn/sets/darija/review-queue').flush({ cards: [] });
      expect(store.isDone()).toBe(true);

      dispatcher.dispatch(reviewPageEvents.practiceStarted());
      const request = http.expectOne(req => req.url === '/api/learn/sets/darija/practice');
      expect(request.request.params.get('labels')).toBe('7');
      request.flush({ cards: [queueCardDto('a'), queueCardDto('b')] });

      expect(store.mode()).toBe('practice');
      expect(current().id).toBe('a');
    });

    it('rates in the browser only: nothing is sent, "Again" brings the card back at the end', () => {
      practiseWith('a', 'b');

      dispatcher.dispatch(reviewPageEvents.cardRated({ card: current(), rating: 1 }));
      expect(store.queue().map(card => card.id)).toEqual(['b', 'a']);
      dispatcher.dispatch(reviewPageEvents.cardRated({ card: current(), rating: 3 }));
      dispatcher.dispatch(reviewPageEvents.cardRated({ card: current(), rating: 4 }));

      http.expectNone(req => req.url.includes('/review'));
      expect(store.isDone()).toBe(true);
      expect(store.ratings()).toEqual({ 1: 1, 2: 0, 3: 1, 4: 1 });
      expect(store.reviewedCount()).toBe(3);
    });

    it('goes back to the due cards of the same labels', () => {
      dispatcher.dispatch(reviewPageEvents.opened({ labelIds: [4] }));
      http.expectOne(req => req.url === '/api/learn/sets/darija/review-queue').flush({ cards: [] });
      practiseWith('a');

      dispatcher.dispatch(reviewPageEvents.practiceEnded());

      const request = http.expectOne(req => req.url === '/api/learn/sets/darija/review-queue');
      expect(request.request.params.get('labels')).toBe('4');
      request.flush({ cards: [queueCardDto('b')] });
      expect(store.mode()).toBe('review');
      expect(current().id).toBe('b');
    });

    it('leaves practice when the page opens again', () => {
      practiseWith('a');
      dispatcher.dispatch(reviewPageEvents.opened({ labelIds: [] }));

      http.expectOne('/api/learn/sets/darija/review-queue').flush({ cards: [queueCardDto('b')] });
      expect(store.mode()).toBe('review');
    });
  });

  describe('clips', () => {
    let played: string[];
    let paused: number;

    beforeEach(() => {
      played = [];
      paused = 0;
      // No real sound in tests: note what would play, and play "forever"
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
        played.push(new URL(this.src).pathname);
        return Promise.resolve();
      });
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => void paused++);
    });

    it("plays each card's clip once when it comes up", () => {
      openWith('a', 'b');
      expect(played).toEqual(['/api/learn/clips/a-abcd1234.m4a']);

      dispatcher.dispatch(reviewPageEvents.answerShown());
      expect(played).toHaveLength(1);

      rate(3).flush(reviewed('a', 4 * DAY));
      expect(played).toEqual(['/api/learn/clips/a-abcd1234.m4a', '/api/learn/clips/b-abcd1234.m4a']);
    });

    it('plays the clip again when asked, ending what played before', () => {
      openWith('a');

      dispatcher.dispatch(reviewPageEvents.clipPlayed({ url: current().clipUrl }));

      expect(played).toEqual(['/api/learn/clips/a-abcd1234.m4a', '/api/learn/clips/a-abcd1234.m4a']);
      expect(paused).toBe(1);
    });

    it('does not play the card in front again when a rating saved in the background', () => {
      openWith('a', 'b');
      rate(1).flush(reviewed('a', MINUTE));

      // a comes back at the end; b stays in front
      expect(store.queue().map(card => card.id)).toEqual(['b', 'a']);
      expect(played).toEqual(['/api/learn/clips/a-abcd1234.m4a', '/api/learn/clips/b-abcd1234.m4a']);
    });

    it('stops when the page closes', () => {
      openWith('a');

      dispatcher.dispatch(reviewPageEvents.closed());

      expect(paused).toBe(1);
    });

    it('plays nothing after the page closed, when a rating is answered late', () => {
      openWith('a');
      const request = rate(1);
      dispatcher.dispatch(reviewPageEvents.closed());

      // "Again": the card comes back into the session, but the page is gone
      request.flush(reviewed('a', MINUTE));

      expect(store.current()?.id).toBe('a');
      expect(played).toEqual(['/api/learn/clips/a-abcd1234.m4a']);
    });
  });
});
