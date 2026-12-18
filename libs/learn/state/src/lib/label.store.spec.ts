import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Dispatcher } from '@ngrx/signals/events';
import type { LearnLabelDto } from '@jost/models';
import { capturePageEvents, markingPageEvents, reviewPageEvents } from './learn-events';
import { LabelStore } from './label.store';

const FOOD: LearnLabelDto = { id: 3, name: 'Food & drink', color: 'sand' };
const SOUK: LearnLabelDto = { id: 2, name: 'Shopping & souk', color: 'coral' };

describe('LabelStore', () => {
  let store: InstanceType<typeof LabelStore>;
  let http: HttpTestingController;
  let dispatcher: Dispatcher;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    store = TestBed.inject(LabelStore);
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
  });

  afterEach(() => http.verify());

  function open(labels = [FOOD, SOUK]) {
    dispatcher.dispatch(capturePageEvents.opened());
    http.expectOne('/api/learn/labels').flush(labels);
  }

  it('loads the labels once, whichever page opens first', () => {
    dispatcher.dispatch(reviewPageEvents.opened({ labelIds: [] }));
    expect(store.status()).toBe('loading');
    http.expectOne('/api/learn/labels').flush([FOOD, SOUK]);
    expect(store.labels()).toEqual([FOOD, SOUK]);

    dispatcher.dispatch(capturePageEvents.opened());
    http.expectNone('/api/learn/labels');
    expect(store.status()).toBe('ready');
  });

  it('loads them for a recording opened by its address, to label its cards', () => {
    dispatcher.dispatch(markingPageEvents.opened({ sourceId: 's1', language: 'darija' }));
    http.expectOne('/api/learn/labels').flush([FOOD]);
    expect(store.labels()).toEqual([FOOD]);
  });

  it('tries again on the next opening when loading failed', () => {
    dispatcher.dispatch(capturePageEvents.opened());
    http.expectOne('/api/learn/labels').flush({ message: 'Database down' }, { status: 500, statusText: 'Server Error' });
    expect(store.status()).toBe('failed');
    expect(store.error()).toBe('Database down');

    open();
    expect(store.labels()).toHaveLength(2);
  });

  it('adds a new label once saved, in alphabetical order', () => {
    open();
    dispatcher.dispatch(capturePageEvents.labelCreated({ name: 'Animals', color: 'olive' }));
    expect(store.pending()).toBe(1);

    const request = http.expectOne('/api/learn/labels');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ name: 'Animals', color: 'olive' });
    request.flush({ id: 11, name: 'Animals', color: 'olive' });

    expect(store.pending()).toBe(0);
    expect(store.labels().map(label => label.name)).toEqual(['Animals', 'Food & drink', 'Shopping & souk']);
  });

  it('renames and recolours a label and keeps the order', () => {
    open();
    dispatcher.dispatch(capturePageEvents.labelEdited({ id: 2, changes: { name: 'Bazaar', color: 'amber' } }));

    const request = http.expectOne('/api/learn/labels/2');
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ name: 'Bazaar', color: 'amber' });
    request.flush({ id: 2, name: 'Bazaar', color: 'amber' });

    expect(store.labels()).toEqual([{ id: 2, name: 'Bazaar', color: 'amber' }, FOOD]);
  });

  it('deletes a label once the API has', () => {
    open();
    dispatcher.dispatch(capturePageEvents.labelDeleted({ id: 3 }));
    expect(store.labels()).toHaveLength(2);

    const request = http.expectOne('/api/learn/labels/3');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });

    expect(store.labels()).toEqual([SOUK]);
  });

  it('says why a change failed and sends the next one after it', () => {
    open();
    dispatcher.dispatch(capturePageEvents.labelCreated({ name: 'Food & Drink', color: 'mint' }));
    dispatcher.dispatch(capturePageEvents.labelDeleted({ id: 2 }));
    expect(store.pending()).toBe(2);

    http.expectOne('/api/learn/labels').flush({ message: 'There is a label with this name already' }, { status: 409, statusText: 'Conflict' });
    expect(store.error()).toBe('There is a label with this name already');
    expect(store.labels()).toEqual([FOOD, SOUK]);

    http.expectOne('/api/learn/labels/2').flush(null, { status: 204, statusText: 'No Content' });
    expect(store.pending()).toBe(0);
    expect(store.labels()).toEqual([FOOD]);
  });
});
