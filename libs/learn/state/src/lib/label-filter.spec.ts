import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { signalStore, type } from '@ngrx/signals';
import { Dispatcher, eventGroup } from '@ngrx/signals/events';
import { labelIdsFrom, withLabelFilter } from './label-filter';
import { LabelStore } from './label.store';
import { capturePageEvents } from './learn-events';
import { languagesKnown } from './test-data';

describe('labelIdsFrom', () => {
  it('reads ids and drops repeats', () => {
    expect(labelIdsFrom('2,5,2')).toEqual([2, 5]);
  });

  it('ignores anything else', () => {
    expect(labelIdsFrom(null)).toEqual([]);
    expect(labelIdsFrom('0,2')).toEqual([]);
    expect(labelIdsFrom('2;5')).toEqual([]);
  });
});

function pageEvents<Source extends string>(source: Source) {
  return eventGroup({
    source,
    events: {
      opened: type<{ labelIds: number[] }>(),
      labelsFiltered: type<{ labelIds: number[] }>(),
      unknownLabelsDropped: type<{ labelIds: number[] }>(),
      closed: type<void>(),
    },
  });
}

const one = pageEvents('One Page');
const other = pageEvents('Other Page');
const OneStore = signalStore({ providedIn: 'root' }, withLabelFilter(one));
const OtherStore = signalStore({ providedIn: 'root' }, withLabelFilter(other));

describe('withLabelFilter', () => {
  let http: HttpTestingController;
  let dispatcher: Dispatcher;
  let store: InstanceType<typeof OneStore>;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
    languagesKnown(dispatcher);
    router = TestBed.inject(Router);
    store = TestBed.inject(OneStore);
    TestBed.inject(OtherStore);
  });

  afterEach(() => http.verify());

  function open(labelIds: number[]) {
    dispatcher.dispatch(one.opened({ labelIds }));
  }

  it('takes the labels from the opening and the filter, and keeps the filter in the address', async () => {
    open([2]);
    expect(store.labelIds()).toEqual([2]);

    dispatcher.dispatch(one.labelsFiltered({ labelIds: [2, 3] }));

    expect(store.labelIds()).toEqual([2, 3]);
    await vi.waitFor(() => expect(router.url).toBe('/?labels=2,3'));
  });

  /** The labels load when a learn page opens; the test pages are not learn pages, so the capture page's opening asks for them. */
  function loadLabels(answer: (request: ReturnType<HttpTestingController['expectOne']>) => void) {
    TestBed.inject(LabelStore);
    dispatcher.dispatch(capturePageEvents.opened());
    answer(http.expectOne('/api/learn/labels'));
  }
  const LABEL_2 = [{ id: 2, name: 'Label 2', color: 'mint' }];

  it('drops labels that do not exist once the labels are known', async () => {
    open([2, 99]);
    loadLabels(request => request.flush(LABEL_2));

    expect(store.labelIds()).toEqual([2]);
    await vi.waitFor(() => expect(router.url).toBe('/?labels=2'));
  });

  it('drops the whole filter when the labels cannot be loaded: it could not be shown or taken away', async () => {
    await router.navigateByUrl('/?labels=2');
    open([2]);
    loadLabels(request => request.flush({ message: 'Database down' }, { status: 500, statusText: 'Server Error' }));

    expect(store.labelIds()).toEqual([]);
    await vi.waitFor(() => expect(router.url).toBe('/'));
  });

  it('leaves the address alone when the page closed before the labels came', async () => {
    await router.navigateByUrl('/?labels=99');
    open([2, 99]);
    dispatcher.dispatch(one.closed());

    loadLabels(request => request.flush(LABEL_2));

    expect(store.labelIds()).toEqual([2, 99]);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(router.url).toBe('/?labels=99');
  });

  it('leaves the filters of other pages alone', () => {
    const otherStore = TestBed.inject(OtherStore);
    dispatcher.dispatch(other.opened({ labelIds: [99] }));
    dispatcher.dispatch(other.closed());
    open([2, 99]);

    loadLabels(request => request.flush(LABEL_2));

    // Only the open page drops label 99; the other page's filter stays as it was
    expect(store.labelIds()).toEqual([2]);
    expect(otherStore.labelIds()).toEqual([99]);
  });
});
