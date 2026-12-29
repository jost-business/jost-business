import { test as base, type Page, type Route } from '@playwright/test';
import type {
  AdminAccountChanges,
  AdminAccountCreate,
  AdminAccountDto,
  EvaluationsRequest,
  EvaluationsResponse,
  LearnerProgressDto,
  SessionDto,
} from '@jost/models';

const ADMIN: SessionDto = { user: { id: 'me', email: 'me@example.com', name: 'Jost' } };

/**
 * The admin API, kept in memory for one test: what the app saves, it reads
 * back. Progress is what a test puts there.
 */
export class FakeAdminApi {
  accounts: AdminAccountDto[] = [
    {
      id: 'me',
      email: 'me@example.com',
      name: 'Jost',
      admin: true,
      sets: ['darija'],
      srs: [],
      speaks: [],
      meals: false,
      createdAt: '2026-01-01T10:00:00.000Z',
      lastLoginAt: '2026-12-18T07:00:00.000Z',
      disabledAt: null,
    },
  ];
  progress: Record<string, LearnerProgressDto> = {};
  readonly passwords: Record<string, string> = {};

  async attach(page: Page): Promise<void> {
    await page.route('**/api/admin/**', route => this.answer(route));
  }

  private async answer(route: Route): Promise<void> {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname.replace(/^\/api\/admin/, '');

    if (method === 'GET' && path === '/accounts') return route.fulfill({ json: this.accounts });
    if (method === 'POST' && path === '/accounts') {
      const { password, ...input } = request.postDataJSON() as AdminAccountCreate;
      if (this.accounts.some(known => known.email === input.email.toLowerCase())) {
        return route.fulfill({ status: 409, json: { message: 'There is an account with this e-mail already' } });
      }
      const created: AdminAccountDto = {
        ...input,
        id: `a${this.accounts.length}`,
        email: input.email.toLowerCase(),
        createdAt: new Date().toISOString(),
        lastLoginAt: null,
        disabledAt: null,
      };
      this.accounts = [...this.accounts, created];
      this.passwords[created.id] = password;
      return route.fulfill({ status: 201, json: created });
    }
    const one = /^\/accounts\/([^/]+)(?:\/([a-z]+))?$/.exec(path);
    const account = one && this.accounts.find(known => known.id === one[1]);
    if (!one || !account) return route.fulfill({ status: 404, json: { message: 'Not found' } });
    const change = (changed: AdminAccountDto) => {
      this.accounts = this.accounts.map(known => (known.id === changed.id ? changed : known));
      return route.fulfill({ json: changed });
    };
    if (method === 'GET' && !one[2]) return route.fulfill({ json: account });
    if (method === 'PUT' && !one[2]) return change({ ...account, ...(request.postDataJSON() as AdminAccountChanges) });
    if (method === 'PUT' && one[2] === 'password') {
      this.passwords[account.id] = (request.postDataJSON() as { password: string }).password;
      return route.fulfill({ status: 204 });
    }
    if (method === 'POST' && one[2] === 'deactivate') return change({ ...account, disabledAt: new Date().toISOString() });
    if (method === 'POST' && one[2] === 'reactivate') return change({ ...account, disabledAt: null });
    if (method === 'GET' && one[2] === 'progress') {
      const sets = account.sets.map(language => ({
        language,
        cards: 0,
        new: 0,
        learning: 0,
        learned: 0,
        dueToday: 0,
        reviewsLast7Days: 0,
        hardWords: [],
        lastReviewAt: null,
        streakDays: 0,
        timeSpentMs: 0,
      }));
      return route.fulfill({ json: this.progress[account.id] ?? { accountId: account.id, lastLoginAt: account.lastLoginAt, sets } });
    }
    return route.fulfill({ status: 404, json: { message: `Not in the fake API: ${method} ${path}` } });
  }
}

/**
 * The app runs on the real dev server, logged in as an admin; the API is
 * answered here, so the tests need no database and no login.
 */
export const test = base.extend<{ adminApi: FakeAdminApi }>({
  // Playwright reads the first parameter to see which fixtures this one needs: none
  // eslint-disable-next-line no-empty-pattern
  adminApi: async ({}, use) => {
    await use(new FakeAdminApi());
  },
  page: async ({ page, adminApi }, use) => {
    await page.route('**/api/auth/session', route => route.fulfill({ json: ADMIN }));
    // The PDP (ADR 0012): an admin may do everything
    await page.route('**/api/access/v1/evaluations', route => {
      const { evaluations } = route.request().postDataJSON() as EvaluationsRequest;
      return route.fulfill({ json: { evaluations: evaluations.map(() => ({ decision: true })) } satisfies EvaluationsResponse });
    });
    // No changes pushed in these tests: the stream stays quiet
    await page.route('**/api/access/v1/events', route => route.fulfill({ contentType: 'text/event-stream', body: 'retry: 600000\n\n' }));
    // The site header is its own app, served by nginx in production
    await page.route('**/components/header/**', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
    await adminApi.attach(page);
    await use(page);
  },
});

export { expect } from '@playwright/test';
