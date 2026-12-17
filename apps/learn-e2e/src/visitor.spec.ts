import { expect, queueCard, test } from './fixtures';

// Visitors go through the shared cards without logging in (ADR 0011)
test.describe('a visitor without a login', () => {
  test.beforeEach(async ({ page, learnApi }) => {
    // Registered after the fixture's, so this answer wins
    await page.route('**/api/auth/session', route => route.fulfill({ json: { user: null } }));
    learnApi.notDue = [queueCard('a', 'shukran', 'Thank you')];
  });

  test('goes through the cards, with the answer, and is not asked to log in', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByText('shukran')).toBeVisible();
    await page.getByRole('button', { name: 'Show answer' }).click();
    await expect(page.getByText('Thank you')).toBeVisible();
    expect(new URL(page.url()).pathname).not.toContain('/login');
  });

  test('is sent to the login page for the words', async ({ page }) => {
    await page.goto('/words');

    await page.waitForURL(url => url.pathname === '/login');
    expect(new URL(page.url()).searchParams.get('returnUrl')).toContain('/words');
  });
});
