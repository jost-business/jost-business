import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Dispatcher } from '@ngrx/signals/events';
import type { LearnCardDto } from '@jost/models';
import { reviewPageEvents } from './learn-events';
import { ReviewStore } from './review.store';
import { at, DAY, MINUTE, queueCardDto } from './test-data';

// The server reviewed at at(0); due is relative to that
const reviewed = (id: string, dueIn: number, overrides: Partial<LearnCardDto> = {}) =>
  queueCardDto(id, { due: at(dueIn), lastReviewAt: at(0), reps: 1, status: dueIn < DAY ? 'learning' : 'review', ...overrides });

describe('ReviewStore', () => {
  let store: InstanceType<typeof ReviewStore>;
  let http: HttpTestingController;
  let dispatcher: Dispatcher;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    store = TestBed.inject(ReviewStore);
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
  });

  afterEach(() => http.verify());

  function current() {
    const card = store.current();
    if (!card) throw new Error('No card in the queue');
    return card;
  }

  function openWith(...ids: string[]) {
    dispatcher.dispatch(reviewPageEvents.opened());
    http.expectOne('/api/learn/review-queue').flush({ cards: ids.map(id => queueCardDto(id)), newLeftToday: 3 });
  }

  function rate(rating: 1 | 2 | 3 | 4) {
    const card = current();
    dispatcher.dispatch(reviewPageEvents.cardRated({ card, rating }));
    return http.expectOne(`/api/learn/cards/${card.id}/review`);
  }

  it('loads the queue when the page opens and shows its first card', () => {
    dispatcher.dispatch(reviewPageEvents.opened());
    expect(store.status()).toBe('loading');

    http.expectOne('/api/learn/review-queue').flush({ cards: [queueCardDto('a'), queueCardDto('b')], newLeftToday: 3 });

    expect(store.status()).toBe('ready');
    expect(current().id).toBe('a');
    expect(current().clipUrl).toBe('/api/learn/clips/a-abcd1234.m4a');
    expect(current().nextDue.easy).toEqual(new Date(at(4 * DAY)));
    expect(store.newLeftToday()).toBe(3);
    expect(store.isDone()).toBe(false);
  });

  it('says why the queue could not be loaded', () => {
    dispatcher.dispatch(reviewPageEvents.opened());
    http.expectOne('/api/learn/review-queue').flush({ message: 'Login required' }, { status: 401, statusText: 'Unauthorized' });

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
    dispatcher.dispatch(reviewPageEvents.opened());
    http.expectOne('/api/learn/review-queue').flush({ cards: [queueCardDto('a'), queueCardDto('b')], newLeftToday: 3 });
    expect(store.queue().map(card => card.id)).toEqual(['b']);

    request.flush(reviewed('a', 4 * DAY));
    expect(store.queue().map(card => card.id)).toEqual(['b']);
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
