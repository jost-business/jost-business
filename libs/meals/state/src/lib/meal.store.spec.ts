import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Dispatcher, Events } from '@ngrx/signals/events';
import { Subject } from 'rxjs';
import type { MealDto } from '@jost/models';
import { ACCOUNT_EVENTS, type AccountEvent } from '@jost/shared';
import { MealStore } from './meal.store';
import { mealPageEvents, mealsApiEvents } from './meals-events';
import { BUTTER, estimate, meal, RICE, SALMON } from './test-data';

const ID = 'm1';

describe('MealStore', () => {
  let store: InstanceType<typeof MealStore>;
  let http: HttpTestingController;
  let stream: Subject<AccountEvent>;
  let dispatcher: Dispatcher;

  beforeEach(() => {
    stream = new Subject();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ACCOUNT_EVENTS, useValue: stream }],
    });
    store = TestBed.inject(MealStore);
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
  });

  afterEach(() => http.verify());

  const answer = (dto: MealDto) => http.expectOne({ method: 'GET', url: `/api/meals/${ID}` }).flush(dto);

  function open(dto: MealDto): void {
    dispatcher.dispatch(mealPageEvents.opened({ id: ID }));
    answer(dto);
  }

  const suggestion = estimate('hosted', [
    { name: 'rice', grams: 200, food: RICE, alternatives: [] },
    { name: 'pink fish', grams: 150, food: null, alternatives: [SALMON] },
    { name: 'salmon', grams: 200, food: SALMON, alternatives: [BUTTER] },
  ]);

  it('starts from the first estimate that is there: what must be chosen first, then the most calories', () => {
    open(meal({ estimates: [estimate('ollama', [], 'running'), suggestion] }));

    expect(store.rows().map(({ suggestedName, grams }) => [suggestedName, grams])).toEqual([
      ['pink fish', 150],
      ['salmon', 200],
      ['rice', 200],
    ]);
    expect(store.filledFrom()).toBe('hosted');
    expect(store.unmatchedCount()).toBe(1);
    expect(store.canConfirm()).toBe(false);
    // 200 g of 130 and of 200 kcal; the unclear fish is not in it
    expect(store.totals().kcal).toEqual({ amount: 660, missing: 0 });
  });

  it('fills in when the suggestion comes, over the event stream', () => {
    open(meal({ status: 'estimating', estimates: [estimate('hosted', [], 'running')] }));
    expect(store.rows()).toEqual([]);

    stream.next('meals-changed');
    answer(meal({ estimates: [suggestion] }));

    expect(store.rows()).toHaveLength(3);
    expect(store.edited()).toBe(false);
  });

  it('never changes the rows for the slower model, before and after the user edits them', () => {
    open(meal({ estimates: [estimate('ollama', [], 'running'), suggestion] }));
    const rows = store.rows();
    const slower = estimate('ollama', [{ name: 'butter', grams: 10, food: BUTTER, alternatives: [] }]);

    stream.next('meals-changed');
    answer(meal({ estimates: [slower, suggestion] }));
    expect(store.rows()).toEqual(rows);

    dispatcher.dispatch(mealPageEvents.gramsChanged({ key: rows[1].key, grams: 120 }));
    stream.next('reconnected');
    answer(meal({ estimates: [slower, suggestion] }));

    expect(store.rows()[1].grams).toBe(120);
    expect(store.filledFrom()).toBe('hosted');
    // Only shown beside it
    expect(store.estimates().map(({ estimator, kcal, unmatched }) => [estimator, kcal, unmatched])).toEqual([
      ['ollama', 75, 0],
      ['hosted', 660, 1],
    ]);
  });

  it('still takes the suggestion after "weighed" was ticked, and keeps the tick', () => {
    open(meal({ status: 'failed', estimates: [estimate('hosted', [], 'failed')] }));
    dispatcher.dispatch(mealPageEvents.weighedChanged({ weighed: true }));

    stream.next('meals-changed');
    answer(meal({ estimates: [suggestion] }));

    expect(store.rows()).toHaveLength(3);
    expect(store.weighed()).toBe(true);
  });

  it('confirms what is on the plate now, with what the model had said', () => {
    open(meal({ estimates: [suggestion] }));
    const [fish, salmon, rice] = store.rows().map(({ key }) => key);
    dispatcher.dispatch(mealPageEvents.foodChosen({ key: fish, food: SALMON }));
    dispatcher.dispatch(mealPageEvents.rowRemoved({ key: salmon }));
    dispatcher.dispatch(mealPageEvents.gramsChanged({ key: rice, grams: 180 }));
    dispatcher.dispatch(mealPageEvents.foodAdded({ food: BUTTER }));
    dispatcher.dispatch(mealPageEvents.weighedChanged({ weighed: true }));
    expect(store.canConfirm()).toBe(true);

    dispatcher.dispatch(mealPageEvents.confirmed());
    // A second tap while it is on its way
    dispatcher.dispatch(mealPageEvents.confirmed());
    expect(store.canConfirm()).toBe(false);

    const request = http.expectOne({ method: 'PUT', url: `/api/meals/${ID}` });
    expect(request.request.body).toEqual({
      version: 0,
      weighed: true,
      filledFrom: 'hosted',
      items: [
        { foodId: SALMON.id, grams: 150, suggestedName: 'pink fish', suggestedGrams: 150 },
        { foodId: RICE.id, grams: 180, suggestedName: 'rice', suggestedGrams: 200 },
        { foodId: BUTTER.id, grams: 100 },
      ],
    });
    request.flush(meal({ status: 'confirmed', weighed: true, items: [] }));
    expect(store.edited()).toBe(false);
    expect(store.busy()).toBe(false);
  });

  it('keeps the food a row had within reach after another was chosen', () => {
    open(meal({ estimates: [suggestion] }));
    const row = store.rows()[1];

    dispatcher.dispatch(mealPageEvents.foodChosen({ key: row.key, food: BUTTER }));

    expect(store.rows()[1]).toMatchObject({ food: BUTTER, alternatives: [SALMON] });
  });

  it('cannot be confirmed with a weight that is none, or without foods', () => {
    open(meal({ estimates: [estimate('hosted', [{ name: 'rice', grams: 200, food: RICE, alternatives: [] }])] }));
    const [{ key }] = store.rows();

    for (const grams of [0, -5, 12.5, 5001]) {
      dispatcher.dispatch(mealPageEvents.gramsChanged({ key, grams }));
      expect(store.canConfirm(), `${grams} g`).toBe(false);
    }
    dispatcher.dispatch(mealPageEvents.rowRemoved({ key }));
    expect(store.canConfirm()).toBe(false);
  });

  it('keeps the edits when saving fails', () => {
    open(meal({ estimates: [estimate('hosted', [{ name: 'rice', grams: 200, food: RICE, alternatives: [] }])] }));
    dispatcher.dispatch(mealPageEvents.gramsChanged({ key: store.rows()[0].key, grams: 90 }));

    dispatcher.dispatch(mealPageEvents.confirmed());
    http.expectOne({ method: 'PUT', url: `/api/meals/${ID}` }).error(new ProgressEvent('error'));

    expect(store.changeError()).toBe('No connection to the server');
    expect(store.rows()[0].grams).toBe(90);
    expect(store.edited()).toBe(true);
    expect(store.canConfirm()).toBe(true);
  });

  it('saves on the version its rows came from, not on one another device made meanwhile', () => {
    open(meal({ estimates: [estimate('hosted', [{ name: 'rice', grams: 200, food: RICE, alternatives: [] }])] }));
    dispatcher.dispatch(mealPageEvents.gramsChanged({ key: store.rows()[0].key, grams: 90 }));
    stream.next('meals-changed');
    answer(meal({ status: 'confirmed', version: 1 }));

    dispatcher.dispatch(mealPageEvents.confirmed());

    expect(http.expectOne({ method: 'PUT', url: `/api/meals/${ID}` }).request.body).toMatchObject({ version: 0 });
  });

  it('opens a confirmed meal with its own foods, not with an estimate', () => {
    const { id: foodId, name, values } = RICE;
    open(
      meal({
        status: 'confirmed',
        weighed: true,
        items: [{ foodId, name, values, grams: 90, suggestedName: 'rice', suggestedGrams: 200 }],
        estimates: [suggestion],
      }),
    );

    expect(store.rows()).toMatchObject([{ food: RICE, grams: 90, suggestedGrams: 200 }]);
    expect(store.weighed()).toBe(true);
  });

  it('asks the models again after they failed', () => {
    open(meal({ status: 'failed', estimates: [estimate('hosted', [], 'failed')] }));

    dispatcher.dispatch(mealPageEvents.estimatesRequested());
    expect(store.busy()).toBe(true);
    http.expectOne({ method: 'POST', url: `/api/meals/${ID}/estimates` }).flush(meal({ status: 'estimating', estimates: [estimate('hosted', [], 'queued')] }));

    expect(store.loaded()?.status).toBe('estimating');
    expect(store.busy()).toBe(false);
  });

  it('counts a meal deleted elsewhere as deleted, and says when one is gone', () => {
    const deleted: string[] = [];
    TestBed.inject(Events)
      .on(mealsApiEvents.mealDeleted)
      .subscribe(({ payload }) => deleted.push(payload.eatenOn));
    open(meal({ estimates: [suggestion] }));

    dispatcher.dispatch(mealPageEvents.deleted());
    http.expectOne({ method: 'DELETE', url: `/api/meals/${ID}` }).flush({ message: 'gone' }, { status: 404, statusText: 'Not Found' });
    expect(deleted).toEqual(['2026-12-29']);

    dispatcher.dispatch(mealPageEvents.opened({ id: ID }));
    http.expectOne(`/api/meals/${ID}`).flush({ message: 'gone' }, { status: 404, statusText: 'Not Found' });
    expect(store.gone()).toBe(true);
  });

  it('leaves the next meal alone when the answer for the one before comes, and saves both', () => {
    open(meal({ estimates: [suggestion, estimate('ollama', [])] }));
    dispatcher.dispatch(mealPageEvents.foodChosen({ key: store.rows()[0].key, food: SALMON }));
    dispatcher.dispatch(mealPageEvents.confirmed());
    const first = http.expectOne({ method: 'PUT', url: `/api/meals/${ID}` });
    dispatcher.dispatch(mealPageEvents.closed());

    dispatcher.dispatch(mealPageEvents.opened({ id: 'm2' }));
    http.expectOne('/api/meals/m2').flush(meal({ id: 'm2', estimates: [estimate('hosted', [{ name: 'rice', grams: 50, food: RICE, alternatives: [] }])] }));
    dispatcher.dispatch(mealPageEvents.gramsChanged({ key: store.rows()[0].key, grams: 70 }));
    dispatcher.dispatch(mealPageEvents.confirmed());

    first.flush(meal({ status: 'confirmed', version: 1 }));
    expect(store.loaded()?.id).toBe('m2');
    expect(store.rows()).toMatchObject([{ grams: 70 }]);
    expect(store.busy()).toBe(true);

    const second = http.expectOne({ method: 'PUT', url: '/api/meals/m2' });
    expect(second.request.body).toMatchObject({ items: [{ foodId: RICE.id, grams: 70 }] });
    second.flush({ message: 'no' }, { status: 409, statusText: 'Conflict' });
    expect(store.changeError()).toBe('no');
  });

  it('reads the estimate it skipped while saving, once saving has failed', () => {
    open(meal({ estimates: [estimate('hosted', [{ name: 'rice', grams: 200, food: RICE, alternatives: [] }]), estimate('ollama', [], 'running')] }));
    dispatcher.dispatch(mealPageEvents.confirmed());
    stream.next('meals-changed');
    http.expectNone({ method: 'GET', url: `/api/meals/${ID}` });

    http.expectOne({ method: 'PUT', url: `/api/meals/${ID}` }).error(new ProgressEvent('error'));
    answer(meal({ estimates: [estimate('hosted', []), estimate('ollama', [])] }));

    expect(store.estimates()[1].status).toBe('done');
  });

  it('reads an estimate again whose loading was cancelled for a change that failed', () => {
    open(meal({ estimates: [estimate('hosted', [{ name: 'rice', grams: 200, food: RICE, alternatives: [] }]), estimate('ollama', [], 'running')] }));
    stream.next('meals-changed');
    const loading = http.expectOne({ method: 'GET', url: `/api/meals/${ID}` });
    dispatcher.dispatch(mealPageEvents.confirmed());
    expect(loading.cancelled).toBe(true);

    http.expectOne({ method: 'PUT', url: `/api/meals/${ID}` }).error(new ProgressEvent('error'));
    answer(meal({ estimates: [estimate('hosted', []), estimate('ollama', [])] }));

    expect(store.estimates()[1].status).toBe('done');
  });

  it('takes what the user chose last time for a clear food, and only offers it for an unclear one', () => {
    open(
      meal({
        estimates: [
          estimate('hosted', [
            { name: 'rice', grams: 100, food: RICE, remembered: SALMON, alternatives: [BUTTER] },
            { name: 'cheese', grams: 50, food: null, remembered: BUTTER, alternatives: [SALMON, BUTTER] },
          ]),
        ],
      }),
    );

    const [cheese, rice] = store.rows();
    expect(cheese).toMatchObject({ food: null, alternatives: [BUTTER, SALMON], remembered: false });
    expect(rice).toMatchObject({ food: SALMON, alternatives: [RICE, BUTTER], remembered: true });
    // The model said rice: 130 kcal, not the 200 of the salmon
    expect(store.estimates()[0]).toMatchObject({ kcal: 130, unmatched: 1 });

    dispatcher.dispatch(mealPageEvents.foodChosen({ key: rice.key, food: RICE }));
    expect(store.rows()[1]).toMatchObject({ food: RICE, remembered: false });
  });

  it('says that a meal was just added again, and leaves another open one alone', () => {
    const now = { eatenAt: '2026-12-30T11:00:00.000Z', eatenOn: '2026-12-30' };
    const copies = `/api/meals/${ID}/copies`;
    open(meal({ status: 'confirmed' }));
    dispatcher.dispatch(mealPageEvents.eatenAgain({ copyId: 'c1', ...now }));
    const late = http.expectOne(copies);

    dispatcher.dispatch(mealPageEvents.opened({ id: 'm2' }));
    http.expectOne('/api/meals/m2').flush(meal({ id: 'm2', status: 'confirmed' }));
    dispatcher.dispatch(mealPageEvents.deleted());
    late.flush(meal({ id: 'c1', status: 'confirmed' }));
    expect(store.busy()).toBe(true);
    http.expectOne({ method: 'DELETE', url: '/api/meals/m2' }).flush(null);
    dispatcher.dispatch(mealPageEvents.opened({ id: 'c1' }));
    http.expectOne('/api/meals/c1').flush(meal({ id: 'c1', status: 'confirmed' }));
    expect(store.justCopied()).toBe(false);

    open(meal({ status: 'confirmed' }));
    dispatcher.dispatch(mealPageEvents.eatenAgain({ copyId: 'c2', ...now }));
    http.expectOne(copies).flush(meal({ id: 'c2', status: 'confirmed' }));
    expect(store.justCopied()).toBe(false);
    dispatcher.dispatch(mealPageEvents.opened({ id: 'c2' }));
    http.expectOne('/api/meals/c2').flush(meal({ id: 'c2', status: 'confirmed' }));
    expect(store.justCopied()).toBe(true);
  });

  it('forgets the meal and stops listening when the page closes', () => {
    open(meal({ estimates: [suggestion] }));

    dispatcher.dispatch(mealPageEvents.closed());

    expect(stream.observed).toBe(false);
    expect(store.rows()).toEqual([]);
    expect(store.edited()).toBe(false);
  });
});
