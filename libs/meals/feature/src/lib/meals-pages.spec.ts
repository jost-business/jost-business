import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Dispatcher } from '@ngrx/signals/events';
import { page, userEvent } from 'vitest/browser';
import type { MealDto } from '@jost/models';
import { documentEvents } from '@jost/shared';
import { MEALS_ROUTES } from './meals.routes';

const ID = '00000000-0000-4000-8000-000000000001';
const RICE = { id: 1, name: 'Rice, cooked', values: { kcal: 130, sugar: 0 } };

const CONFIRMED: MealDto = {
  id: ID,
  eatenAt: new Date(2026, 11, 24, 12, 30).toISOString(),
  eatenOn: '2026-12-24',
  hint: 'in butter',
  status: 'confirmed',
  weighed: false,
  items: [{ foodId: 1, name: RICE.name, values: RICE.values, grams: 200, suggestedName: 'rice', suggestedGrams: 250 }],
  estimates: [
    {
      estimator: 'hosted',
      model: 'big',
      status: 'done',
      foods: [{ name: 'rice', grams: 250, food: RICE, alternatives: [] }],
      durationMs: 5000,
      costUsd: 0.02,
    },
  ],
  version: 1,
  canEdit: true,
};

describe('Meals pages', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter(MEALS_ROUTES, withComponentInputBinding()), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => vi.useRealTimers());

  async function open(url: string): Promise<void> {
    await RouterTestingHarness.create(url);
  }

  const answerMeal = (meal: MealDto) => vi.waitFor(() => http.expectOne(`/api/meals/${ID}`).flush(meal));

  it("shows an admin another account's meal without anything to change it", async () => {
    await open(`/${ID}`);
    await answerMeal({ ...CONFIRMED, canEdit: false });

    await expect.element(page.getByText('Rice, cooked', { exact: true })).toBeVisible();
    await expect.element(page.getByText('Your note: in butter')).toBeVisible();
    // What the model had said, beside what was on the plate
    await expect.element(page.getByText('325 kcal · 0 g sugar')).toBeVisible();
    expect(page.getByRole('button').elements()).toHaveLength(0);
    expect(page.getByRole('checkbox').elements()).toHaveLength(0);
  });

  it('goes back to the day of the meal after saving a change', async () => {
    await open(`/${ID}`);
    await answerMeal(CONFIRMED);

    await userEvent.click(page.getByRole('button', { name: '10 g less' }));
    await userEvent.click(page.getByRole('button', { name: 'Save' }));
    http.expectOne({ method: 'PUT', url: `/api/meals/${ID}` }).flush(CONFIRMED);

    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/?date=2026-12-24'));
  });

  it('says on the day that a change failed after its page was left', async () => {
    await open(`/${ID}`);
    await answerMeal(CONFIRMED);
    await userEvent.click(page.getByRole('button', { name: 'Save' }));
    await userEvent.click(page.getByRole('link', { name: 'Back to the day' }));
    await vi.waitFor(() => http.expectOne('/api/meals?date=2026-12-24').flush({ date: '2026-12-24', goalKcal: null, meals: [CONFIRMED] }));

    http.expectOne({ method: 'PUT', url: `/api/meals/${ID}` }).error(new ProgressEvent('error'));

    await expect.element(page.getByRole('alert')).toHaveTextContent('Your last change to a meal was not saved: No connection to the server');
  });

  it('compares the models over the weighed meals, and each meal', async () => {
    await open('/models');
    const estimate = { model: 'big', promptVersion: '1', photoEdge: 640, status: 'done', sugar: null, durationMs: 4000 } as const;
    http.expectOne('/api/meals/measurements').flush([
      {
        id: ID,
        eatenOn: '2026-12-24',
        kcal: 500,
        sugar: null,
        estimates: [
          { ...estimate, estimator: 'hosted', kcal: 535, costUsd: 0.02 },
          { ...estimate, estimator: 'ollama', kcal: 380, costUsd: null },
        ],
      },
    ]);

    await expect.element(page.getByText(/A first impression only/).first()).toBeVisible();
    const hosted = page.getByRole('region', { name: 'Over all meals' }).getByRole('listitem').first();
    await expect.element(hosted.getByRole('heading', { name: 'Hosted model' })).toBeVisible();
    await expect.element(hosted.getByText('35 kcal off per meal')).toBeVisible();
    await expect.element(hosted.getByText('2.0 US cents')).toBeVisible();
    await expect.element(page.getByText('Local model: −120 kcal')).toBeVisible();
    await expect.element(page.getByRole('link', { name: '24 December, 500 kcal' })).toHaveAttribute('href', `/${ID}`);
  });

  it('offers to load the comparison again', async () => {
    await open('/models');
    http.expectOne('/api/meals/measurements').error(new ProgressEvent('error'));
    await expect.element(page.getByRole('alert')).toMatchTextContent(/No connection to the server/);

    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => http.expectOne('/api/meals/measurements').flush([]));
    await expect.element(page.getByText(/No weighed meals yet/)).toBeVisible();
  });

  it('says when a meal is gone, without offering to try again', async () => {
    await open(`/${ID}`);
    await vi.waitFor(() => http.expectOne(`/api/meals/${ID}`).flush({ message: 'gone' }, { status: 404, statusText: 'Not Found' }));

    await expect.element(page.getByText('This meal is not here any more.')).toBeVisible();
    expect(page.getByRole('button', { name: 'Try again' }).elements()).toHaveLength(0);
  });

  it('adds a meal to the day the user came from', async () => {
    await open('/add?date=2026-12-24');

    await expect.element(page.getByLabelText('Eaten at')).toHaveValue('2026-12-24T12:00');
    await userEvent.click(page.getByRole('button', { name: 'Suggest foods' }));
    await expect.element(page.getByRole('alert')).toHaveTextContent('Take or choose a photo first');

    await userEvent.upload(page.getByLabelText('Choose a photo'), new File(['x'], 'plate.jpg', { type: 'image/jpeg' }));
    await expect.element(page.getByRole('img', { name: 'The photo chosen' })).toBeInTheDocument();
    await userEvent.click(page.getByRole('button', { name: 'Suggest foods' }));
    const request = await vi.waitFor(() => http.expectOne({ method: 'POST', url: '/api/meals' }));
    const form = request.request.body as FormData;
    expect(form.get('eatenOn')).toBe('2026-12-24');
    expect(form.get('eatenAt')).toBe(new Date(2026, 11, 24, 12, 0).toISOString());
    expect(form.get('id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('moves on to the new day when the app comes back into view after midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 29, 23, 50) });
    await open('/');
    await vi.waitFor(() => http.expectOne('/api/meals?date=2026-12-29').flush({ date: '2026-12-29', goalKcal: null, meals: [] }));

    vi.setSystemTime(new Date(2026, 11, 30, 7, 0));
    TestBed.inject(Dispatcher).dispatch(documentEvents.becameVisible());

    await vi.waitFor(() => http.expectOne('/api/meals?date=2026-12-30').flush({ date: '2026-12-30', goalKcal: null, meals: [] }));
    await expect.element(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  });
});
