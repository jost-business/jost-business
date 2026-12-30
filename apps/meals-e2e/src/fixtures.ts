import { test as base, type Page, type Route } from '@playwright/test';
import { sumNutrients } from '@jost/models';
import type {
  EstimateStatus,
  EstimatorName,
  EvaluationsRequest,
  EvaluationsResponse,
  FoodDto,
  MealConfirm,
  MealCopy,
  MealDayDto,
  MealDto,
  MealEstimateDto,
  MealGoalChange,
  MeasuredMealDto,
  DaySummaryDto,
  SessionDto,
  SuggestedFoodDto,
} from '@jost/models';

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

/** The smallest PNG there is: one pixel. */
export const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

export const RICE: FoodDto = { id: 1, name: 'Rice, cooked', values: { kcal: 130, sugar: 0, protein: 3 } };
export const SALMON: FoodDto = { id: 2, name: 'Salmon, steamed', values: { kcal: 200, sugar: 0, protein: 20 } };
export const TROUT: FoodDto = { id: 3, name: 'Trout, steamed', values: { kcal: 120, sugar: 0, protein: 20 } };
export const BUTTER: FoodDto = { id: 4, name: 'Butter', values: { kcal: 750, sugar: 1, protein: 1 } };
const FOODS = [RICE, SALMON, TROUT, BUTTER];

export function estimate(estimator: EstimatorName, foods: SuggestedFoodDto[], status: EstimateStatus = 'done'): MealEstimateDto {
  return { estimator, model: `${estimator}-model`, status, foods, durationMs: status === 'done' ? 5000 : null, costUsd: null };
}

/**
 * The Meals API, kept in memory for one test. The estimates of a new meal
 * are what the test says; the event stream is answered by the test too.
 */
export class FakeMealsApi {
  meals: MealDto[] = [];
  goalKcal: number | null = 2000;
  /** What the models have made of a meal once it is asked for again. */
  estimates: MealEstimateDto[] = [];
  /** Uploads that fail before one works, as without a connection. */
  failingUploads = 0;
  /** Bodies of the uploads, as text: field names and values are readable in it. */
  readonly uploads: string[] = [];
  readonly confirmed: MealConfirm[] = [];
  /** The weighed meals as the API sums them up. */
  measurements: MeasuredMealDto[] = [];
  /** What the API says about each day asked for. */
  day: (date: string) => DaySummaryDto = date => ({ date, goalKcal: null, checked: 0, open: 0, totals: sumNutrients([]) });

  async attach(page: Page): Promise<void> {
    await page.route(/\/api\/meals(\/|\?|$)/, route => this.answer(route));
  }

  private status({ status, estimates }: MealDto): MealDto['status'] {
    if (status === 'confirmed') return status;
    if (estimates.some(one => one.status === 'done')) return 'suggested';
    return estimates.some(one => one.status === 'queued' || one.status === 'running') ? 'estimating' : 'failed';
  }

  private async answer(route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname.replace(/^\/api\/meals/, '');

    if (method === 'GET' && path === '') {
      const date = url.searchParams.get('date') ?? '';
      const day: MealDayDto = { date, goalKcal: this.goalKcal, meals: this.meals.filter(({ eatenOn }) => eatenOn === date) };
      return route.fulfill({ json: day });
    }
    if (method === 'POST' && path === '') {
      if (this.failingUploads-- > 0) return route.abort('internetdisconnected');
      const body = request.postDataBuffer()?.toString('latin1') ?? '';
      this.uploads.push(body);
      const field = (name: string) => new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`).exec(body)?.[1];
      const meal: MealDto = {
        id: field('id') ?? '',
        eatenAt: field('eatenAt') ?? '',
        eatenOn: field('eatenOn') ?? '',
        hint: field('hint') ?? null,
        status: 'estimating',
        weighed: false,
        items: [],
        estimates: this.estimates,
        version: 0,
        canEdit: true,
      };
      meal.status = this.status(meal);
      this.meals.push(meal);
      return route.fulfill({ status: 201, json: meal });
    }
    if (path === '/days') {
      const to = Date.parse(url.searchParams.get('to') ?? '');
      const days: DaySummaryDto[] = [];
      for (let at = Date.parse(url.searchParams.get('from') ?? ''); at <= to; at += 86_400_000) days.push(this.day(new Date(at).toISOString().slice(0, 10)));
      return route.fulfill({ json: days });
    }
    if (path === '/measurements') return route.fulfill({ json: this.measurements });
    if (path === '/foods') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      return route.fulfill({ json: FOODS.filter(({ name }) => name.toLowerCase().includes(q)) });
    }
    if (path === '/goal') {
      if (method === 'PUT') this.goalKcal = (request.postDataJSON() as MealGoalChange).kcal;
      return route.fulfill({ json: { kcal: this.goalKcal } });
    }

    const [, id, part] = path.split('/');
    const meal = this.meals.find(known => known.id === id);
    if (!meal) return route.fulfill({ status: 404, json: { message: 'This meal was deleted meanwhile' } });
    if (part === 'photo') return route.fulfill({ contentType: 'image/png', body: PIXEL });
    if (part === 'copies') {
      const copy: MealDto = { ...meal, ...(request.postDataJSON() as MealCopy), weighed: false, estimates: [], version: 0 };
      this.meals.push(copy);
      return route.fulfill({ status: 201, json: copy });
    }
    if (method === 'DELETE') {
      this.meals = this.meals.filter(known => known !== meal);
      return route.fulfill({ status: 204 });
    }
    if (method === 'PUT') {
      const input = request.postDataJSON() as MealConfirm;
      this.confirmed.push(input);
      if (input.version !== meal.version) return route.fulfill({ status: 409, json: { message: 'This meal was changed on another device' } });
      meal.version++;
      meal.status = 'confirmed';
      meal.weighed = input.weighed;
      meal.items = input.items.map(({ foodId, grams, suggestedName, suggestedGrams }) => {
        const food = FOODS.find(known => known.id === foodId) as FoodDto;
        return { foodId, grams, name: food.name, values: food.values, suggestedName: suggestedName ?? null, suggestedGrams: suggestedGrams ?? null };
      });
    } else if (meal.status !== 'confirmed') {
      meal.estimates = this.estimates;
      meal.status = this.status(meal);
    }
    return route.fulfill({ json: meal });
  }
}

type Fixtures = {
  mealsApi: FakeMealsApi;
  /** Sends `meals-changed` over the account's event stream, as the API does when an estimate is there. */
  mealsChanged: () => Promise<void>;
};

/**
 * The app runs on the real dev server, logged in; the API is answered here,
 * so the tests need no database, no model and no login.
 */
export const test = base.extend<Fixtures>({
  // Playwright reads the first parameter to see which fixtures this one needs: none
  // eslint-disable-next-line no-empty-pattern
  mealsApi: async ({}, use) => {
    await use(new FakeMealsApi());
  },
  page: async ({ page, mealsApi }, use) => {
    await page.route('**/api/auth/session', route => route.fulfill({ json: LOGGED_IN }));
    // The PDP (ADR 0012)
    await page.route('**/api/access/v1/evaluations', route => {
      const { evaluations } = route.request().postDataJSON() as EvaluationsRequest;
      const answer: EvaluationsResponse = {
        evaluations: evaluations.map(({ action, resource }) => ({ decision: `${action?.name} ${resource?.type}:${resource?.id}` === 'can_view app:meals' })),
      };
      return route.fulfill({ json: answer });
    });
    // A stream the test writes to: a routed answer would have to end first
    await page.addInitScript(() => {
      const sources: EventTarget[] = [];
      class FakeEventSource extends EventTarget {
        static readonly CLOSED = 2;
        readyState = 1;
        constructor() {
          super();
          sources.push(this);
          setTimeout(() => this.dispatchEvent(new Event('open')));
        }
        close() {
          this.readyState = 2;
        }
      }
      Object.assign(window, { EventSource: FakeEventSource, mealsChanged: () => sources.forEach(source => source.dispatchEvent(new Event('meals-changed'))) });
    });
    // The site header is its own app, served by nginx in production
    await page.route('**/components/header/**', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
    await mealsApi.attach(page);
    await use(page);
  },
  mealsChanged: async ({ page }, use) => {
    await use(() => page.evaluate(() => (window as unknown as { mealsChanged(): void }).mealsChanged()));
  },
});

export { expect } from '@playwright/test';
