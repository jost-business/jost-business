import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Dispatcher } from '@ngrx/signals/events';
import { page, userEvent } from 'vitest/browser';
import { type DaySummaryDto, type MealDto, sumNutrients } from '@jost/models';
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

  it('adds the meal again for now, once however often it is tried, and opens the new one', async () => {
    await open(`/${ID}`);
    await answerMeal(CONFIRMED);
    const button = page.getByRole('button', { name: 'Eat again now' });
    await userEvent.click(button);
    const first = http.expectOne(`/api/meals/${ID}/copies`);
    first.error(new ProgressEvent('error'));
    await expect.element(page.getByRole('alert')).toHaveTextContent('No connection to the server');

    await userEvent.click(button);
    const second = await vi.waitFor(() => http.expectOne(`/api/meals/${ID}/copies`));
    expect(second.request.body.id).toBe(first.request.body.id);
    const copy = '00000000-0000-4000-8000-000000000002';
    second.flush({ ...CONFIRMED, id: copy, estimates: [] });

    await vi.waitFor(() => http.expectOne(`/api/meals/${copy}`).flush({ ...CONFIRMED, id: copy, estimates: [] }));
    expect(TestBed.inject(Router).url).toBe(`/${copy}`);
    await expect.element(page.getByText('Rice, cooked', { exact: true })).toBeVisible();
    expect(page.getByRole('checkbox').elements()).toHaveLength(0);
    // Said where the button was, so nobody adds it twice to be sure
    await expect.element(page.getByRole('status')).toMatchTextContent(/Added again for now/);
    await expect.element(page.getByRole('heading', { level: 1 })).toHaveFocus();
    await expect.element(button).not.toBeInTheDocument();
  });

  it('repeats a meal only as it is saved', async () => {
    await open(`/${ID}`);
    await answerMeal(CONFIRMED);
    const button = page.getByRole('button', { name: 'Eat again now' });
    await expect.element(button).toBeEnabled();
    // Changed, but not saved: it would repeat something else than what is shown
    await userEvent.click(page.getByRole('button', { name: '10 g less' }));
    await expect.element(button).toBeDisabled();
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

  it('shows a week against the goal, and the month it is in', async () => {
    const day = (date: string, grams: number): DaySummaryDto => ({
      date,
      goalKcal: 500,
      checked: grams > 0 ? 1 : 0,
      open: 0,
      totals: sumNutrients(grams > 0 ? [{ grams, values: RICE.values }] : []),
    });
    // The past stays the past, whenever this test runs
    await open('/history?date=2026-01-07');
    http.expectOne('/api/meals/days?from=2026-01-05&to=2026-01-11').flush([day('2026-01-05', 200), day('2026-01-06', 400), day('2026-01-07', 0)]);

    await expect.element(page.getByRole('heading', { level: 1, name: '5 Jan – 11 Jan 2026' })).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Mon 5 260 kcal' })).toHaveAttribute('href', '/?date=2026-01-05');
    await expect.element(page.getByRole('link', { name: 'Tue 6 520 kcal , over the goal' })).toBeVisible();
    await expect.element(page.getByRole('region', { name: 'An average day' }).getByText('390 kcal').first()).toBeVisible();
    await expect.element(page.getByText('over 2 days')).toBeVisible();

    await userEvent.click(page.getByRole('link', { name: 'Month', exact: true }));
    await vi.waitFor(() => http.expectOne('/api/meals/days?from=2026-01-01&to=2026-01-31').flush([]));
    await expect.element(page.getByRole('heading', { level: 1, name: 'January 2026' })).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Month before' })).toHaveAttribute('href', '/history?view=month&date=2025-12-31');
  });

  it('moves the history on to the new week after midnight, and tries again when loading failed', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 27, 23, 50) });
    await open('/history');
    http.expectOne('/api/meals/days?from=2026-12-21&to=2026-12-27').flush([]);

    vi.setSystemTime(new Date(2026, 11, 28, 7, 0));
    TestBed.inject(Dispatcher).dispatch(documentEvents.becameVisible());
    await vi.waitFor(() => http.expectOne('/api/meals/days?from=2026-12-28&to=2026-12-28').error(new ProgressEvent('error')));

    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() =>
      http
        .expectOne('/api/meals/days?from=2026-12-28&to=2026-12-28')
        .flush([{ date: '2026-12-28', goalKcal: null, checked: 0, open: 0, totals: sumNutrients([]) } satisfies DaySummaryDto]),
    );
    // Today without a date, so its page moves on at midnight too
    await expect.element(page.getByRole('link', { name: 'Mon 28 –' })).toHaveAttribute('href', '/');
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
