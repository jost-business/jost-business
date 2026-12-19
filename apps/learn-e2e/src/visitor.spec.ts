import { expect, LEARNER, queueCard, test } from './fixtures';

// The cards are for the learners of their set (ADR 0013, which supersedes 0011)
test.describe('a visitor without a login', () => {
  test.beforeEach(async ({ page, learnApi }) => {
    // Registered after the fixture's, so this answer wins
    await page.route('**/api/auth/session', route => route.fulfill({ json: { user: null } }));
    learnApi.notDue = [queueCard('a', 'shukran', 'Thank you')];
  });

  for (const path of ['/', '/words']) {
    test(`is sent to the login page from ${path}, and back afterwards`, async ({ page }) => {
      await page.goto(path);

      await page.waitForURL(url => url.pathname === '/login');
      expect(new URL(page.url()).searchParams.get('returnUrl')).toBe(path);
    });
  }
});

test.describe('a learner of the set', () => {
  test.use({ access: LEARNER });

  test('goes through the cards and the words, without capturing or labelling', async ({ page, learnApi }) => {
    learnApi.notDue = [queueCard('a', 'shukran', 'Thank you')];

    await page.goto('/');
    await expect(page.getByText('shukran')).toBeVisible();
    await page.getByRole('button', { name: 'Show answer' }).click();
    await expect(page.getByText('Thank you')).toBeVisible();

    // The decision arrives on its own: wait for it before checking what is missing
    const decided = page.waitForResponse('**/api/access/v1/evaluations');
    await page.goto('/words');
    await decided;
    await expect(page.getByRole('button', { name: 'Play shukran' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Labels of/ })).toHaveCount(0);
  });

  test('without Learn SRS, lands on the cards from its address', async ({ page }) => {
    await page.goto('/srs');

    await expect(page).toHaveURL(/:\d+\/$/);
    await expect(page.getByRole('heading', { name: 'Cards', exact: true })).toBeAttached();
  });

  test('is not pointed to capturing when there are no cards', async ({ page }) => {
    await page.goto('/');

    // Shown only once the answer is there (an editor gets the capture text)
    await expect(page.getByText('There are no cards for you to learn yet.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Capture words' })).toHaveCount(0);
  });
});
