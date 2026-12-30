import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Dispatcher } from '@ngrx/signals/events';
import { Subject } from 'rxjs';
import { sumNutrients } from '@jost/models';
import { ACCOUNT_EVENTS, type AccountEvent, serviceWorkerEvents } from '@jost/shared';
import { MealsUpdateStore } from './app-update.store';
import { addDays, dayOf, isDay, monthOf, weekOf } from './day';
import { DayStore } from './day.store';
import { FoodSearchStore, SEARCH_DELAY_MS } from './food-search.store';
import { GoalStore } from './goal.store';
import { addPageEvents, dayPageEvents, foodSearchEvents, mealPageEvents, mealsApiEvents, settingsPageEvents } from './meals-events';
import { NewMealStore } from './new-meal.store';
import { averageDay } from './history.store';
import { MealApi } from './meal-api';
import { BUTTER, estimate, meal, RICE, SALMON } from './test-data';

const PHOTO = new File(['x'], 'plate.jpg', { type: 'image/jpeg' });
const EATEN = { eatenAt: '2026-12-29T11:30:00.000Z', eatenOn: '2026-12-29' };

describe('Meals stores', () => {
  let http: HttpTestingController;
  let dispatcher: Dispatcher;
  let stream: Subject<AccountEvent>;

  beforeEach(() => {
    stream = new Subject();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ACCOUNT_EVENTS, useValue: stream }],
    });
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
  });

  afterEach(() => http.verify());

  describe('DayStore', () => {
    const item = (food: typeof RICE, grams: number) => ({
      foodId: food.id,
      name: food.name,
      values: food.values,
      grams,
      suggestedName: null,
      suggestedGrams: null,
    });

    it('sums the confirmed meals only, and counts the others', () => {
      const store = TestBed.inject(DayStore);
      dispatcher.dispatch(dayPageEvents.opened({ date: '2026-12-29' }));
      http.expectOne('/api/meals?date=2026-12-29').flush({
        date: '2026-12-29',
        goalKcal: 2000,
        meals: [
          meal({ id: 'a', status: 'confirmed', items: [item(RICE, 200), item(BUTTER, 10)] }),
          meal({ id: 'b', status: 'confirmed', items: [item(SALMON, 100)] }),
          meal({ id: 'c', status: 'suggested', estimates: [estimate('hosted', [])] }),
        ],
      });

      expect(store.eatenKcal()).toBe(260 + 75 + 200);
      // The table has no sugar for salmon
      expect(store.totals().sugar.missing).toBe(1);
      expect(store.openCount()).toBe(1);
      expect(store.foodCount()).toBe(3);
    });

    it("does not show one day's meals under another day, and drops a late answer", () => {
      const store = TestBed.inject(DayStore);
      dispatcher.dispatch(dayPageEvents.opened({ date: '2026-12-29' }));
      http.expectOne('/api/meals?date=2026-12-29').flush({ date: '2026-12-29', goalKcal: null, meals: [meal()] });

      dispatcher.dispatch(dayPageEvents.opened({ date: '2026-12-28' }));
      expect(store.day()).toBeNull();
      dispatcher.dispatch(dayPageEvents.opened({ date: '2026-12-27' }));

      expect(http.expectOne('/api/meals?date=2026-12-28').cancelled).toBe(true);
      http.expectOne('/api/meals?date=2026-12-27').flush({ date: '2026-12-27', goalKcal: null, meals: [] });
      expect(store.day()?.date).toBe('2026-12-27');
    });

    it('keeps a failed change of a meal already left until a day has shown it', () => {
      const store = TestBed.inject(DayStore);
      dispatcher.dispatch(mealPageEvents.opened({ id: 'b' }));
      dispatcher.dispatch(mealsApiEvents.mealChangeFailed({ id: 'b', message: 'shown on its own page' }));
      expect(store.changeError()).toBeNull();
      dispatcher.dispatch(mealsApiEvents.mealChangeFailed({ id: 'a', message: 'No connection to the server' }));
      dispatcher.dispatch(mealPageEvents.closed());

      dispatcher.dispatch(dayPageEvents.opened({ date: '2026-12-29' }));
      http.expectOne('/api/meals?date=2026-12-29').flush({ date: '2026-12-29', goalKcal: null, meals: [] });
      expect(store.changeError()).toBe('No connection to the server');
      dispatcher.dispatch(dayPageEvents.closed());
      expect(store.changeError()).toBeNull();
    });

    it('loads again when a meal changed, until the page closes', () => {
      TestBed.inject(DayStore);
      dispatcher.dispatch(dayPageEvents.opened({ date: '2026-12-29' }));
      const url = '/api/meals?date=2026-12-29';
      http.expectOne(url).flush({ date: '2026-12-29', goalKcal: null, meals: [] });

      stream.next('wishes-changed');
      http.expectNone(url);
      stream.next('meals-changed');
      http.expectOne(url).flush({ date: '2026-12-29', goalKcal: null, meals: [] });

      dispatcher.dispatch(dayPageEvents.closed());
      stream.next('meals-changed');
      http.expectNone(url);
    });
  });

  describe('NewMealStore', () => {
    it('sends the photo last, after the fields the API reads first', () => {
      TestBed.inject(NewMealStore);
      dispatcher.dispatch(addPageEvents.photoChosen({ photo: PHOTO, id: 'new' }));
      dispatcher.dispatch(addPageEvents.submitted({ ...EATEN, hint: '  in butter ' }));
      // A second tap
      dispatcher.dispatch(addPageEvents.submitted({ ...EATEN, hint: '' }));

      const request = http.expectOne({ method: 'POST', url: '/api/meals' });
      const fields = [...(request.request.body as FormData).entries()];
      expect(fields.map(([name]) => name)).toEqual(['id', 'eatenAt', 'eatenOn', 'hint', 'photo']);
      expect(fields[3][1]).toBe('in butter');
      request.flush(meal(), { status: 201, statusText: 'Created' });
    });

    it('asks for a photo, and keeps it when sending fails', () => {
      const store = TestBed.inject(NewMealStore);
      dispatcher.dispatch(addPageEvents.submitted({ ...EATEN, hint: '' }));
      expect(store.error()).toBe('Take or choose a photo first');
      http.expectNone('/api/meals');

      dispatcher.dispatch(addPageEvents.photoChosen({ photo: PHOTO, id: 'new' }));
      dispatcher.dispatch(addPageEvents.submitted({ ...EATEN, hint: '' }));
      http.expectOne('/api/meals').error(new ProgressEvent('error'));

      expect(store.error()).toBe('No connection to the server');
      expect(store.photo()).toBe(PHOTO);
      expect(store.id()).toBe('new');
      expect(store.sending()).toBe(false);
    });
  });

  it('asks the API past the service worker, whose own answer would hide a missing connection', () => {
    const api = TestBed.inject(MealApi);
    const calls = [
      api.day('2026-12-29'),
      api.add({ ...EATEN, id: 'new' }, PHOTO),
      api.meal('m1'),
      api.confirm('m1', { items: [], weighed: false, version: 0 }),
      api.delete('m1'),
      api.estimateAgain('m1'),
      api.eatAgain('m1', { ...EATEN, id: 'new' }),
      api.foods('rice'),
      api.goal('2026-12-29'),
      api.setGoal({ kcal: null, from: '2026-12-29' }),
      api.measurements(),
      api.days('2026-12-21', '2026-12-27'),
    ];
    for (const call of calls) call.subscribe();

    const requests = http.match(() => true);
    expect(requests).toHaveLength(calls.length);
    for (const { request } of requests) expect(request.headers.has('ngsw-bypass'), `${request.method} ${request.url}`).toBe(true);
  });

  describe('FoodSearchStore', () => {
    it('asks once the user pauses, for what is typed then', async () => {
      const store = TestBed.inject(FoodSearchStore);
      dispatcher.dispatch(foodSearchEvents.opened());
      dispatcher.dispatch(foodSearchEvents.typed({ text: 'ri' }));
      dispatcher.dispatch(foodSearchEvents.typed({ text: 'rice ' }));

      const request = await vi.waitFor(() => http.expectOne('/api/meals/foods?q=rice'));
      request.flush([RICE]);
      expect(store.foods()).toEqual([RICE]);

      dispatcher.dispatch(foodSearchEvents.typed({ text: ' ' }));
      expect(store.foods()).toBeNull();
    });

    it('does not show an answer in the next dialog', async () => {
      const store = TestBed.inject(FoodSearchStore);
      dispatcher.dispatch(foodSearchEvents.typed({ text: 'rice' }));
      dispatcher.dispatch(foodSearchEvents.opened());
      await new Promise(resolve => setTimeout(resolve, SEARCH_DELAY_MS * 1.5));

      http.expectNone('/api/meals/foods?q=rice');
      expect(store.foods()).toBeNull();
    });
  });

  it('GoalStore saves a goal that starts today', () => {
    const store = TestBed.inject(GoalStore);
    const today = dayOf(new Date());
    dispatcher.dispatch(settingsPageEvents.opened());
    http.expectOne(`/api/meals/goal?date=${today}`).flush({ kcal: null });
    expect(store.status()).toBe('ready');

    dispatcher.dispatch(settingsPageEvents.goalSubmitted({ kcal: 1900 }));
    const request = http.expectOne({ method: 'PUT', url: '/api/meals/goal' });
    expect(request.request.body).toEqual({ kcal: 1900, from: today });
    request.flush({ kcal: 1900 });

    expect(store.kcal()).toBe(1900);
    expect(store.saved()).toBe(true);
  });

  it('MealsUpdateStore waits with its notice while a photo or corrections would be lost', () => {
    const store = TestBed.inject(MealsUpdateStore);
    dispatcher.dispatch(serviceWorkerEvents.versionReady());
    expect(store.notice()).toBe('ready');

    dispatcher.dispatch(addPageEvents.photoChosen({ photo: PHOTO, id: 'new' }));
    expect(store.notice()).toBeNull();
    dispatcher.dispatch(addPageEvents.submitted({ ...EATEN, hint: '' }));
    http.expectOne('/api/meals').flush(meal());
    expect(store.notice()).toBe('ready');

    dispatcher.dispatch(mealPageEvents.foodAdded({ food: RICE }));
    expect(store.notice()).toBeNull();
  });
});

describe('days', () => {
  it('count in the calendar, over the ends of months and clock changes', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(addDays('2026-10-25', 1)).toBe('2026-10-26');
  });

  it('belong to a week from Monday to Sunday and to a month', () => {
    // A Sunday, over the end of the year; a leap year
    expect(weekOf('2027-01-03')).toEqual({ from: '2026-12-28', to: '2027-01-03' });
    expect(weekOf('2026-12-28')).toEqual({ from: '2026-12-28', to: '2027-01-03' });
    expect(monthOf('2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthOf('2026-12-31')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('are days of the calendar only', () => {
    expect(isDay('2026-12-29')).toBe(true);
    for (const text of [undefined, '', 'today', '2026-02-30', '2026-13-01', '29.12.2026']) expect(isDay(text), `${text}`).toBe(false);
  });
});

describe('averageDay', () => {
  const day = (date: string, grams: number, open = 0) => ({
    date,
    goalKcal: null,
    checked: grams > 0 ? 1 : 0,
    open,
    totals: sumNutrients(grams > 0 ? [{ grams, values: RICE.values }] : []),
  });

  it('leaves out today, days without a meal and days with a meal still to check', () => {
    const average = averageDay(
      [day('2026-12-25', 100), day('2026-12-26', 300), day('2026-12-27', 0), day('2026-12-28', 100, 1), day('2026-12-29', 900)],
      '2026-12-29',
    );

    expect(average?.days).toBe(2);
    expect(average?.totals.kcal).toEqual({ amount: 260, missing: 0 });
    expect(averageDay([day('2026-12-29', 900)], '2026-12-29')).toBeNull();
  });
});

describe('sumNutrients', () => {
  it('counts by weight and says for how many foods the table has no value', () => {
    const totals = sumNutrients([
      { grams: 200, values: RICE.values },
      { grams: 50, values: SALMON.values },
    ]);

    expect(totals.kcal).toEqual({ amount: 360, missing: 0 });
    expect(totals.sugar).toEqual({ amount: 0, missing: 1 });
    // Not 0: nothing is known
    expect(totals.fibre).toEqual({ amount: null, missing: 2 });
  });
});
