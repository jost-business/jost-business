import type { Page } from '@playwright/test';
import { expect, queueCard, source, test } from './fixtures';

/**
 * Nothing may stick out sideways: a phone cuts it off at the right edge.
 * Measured against the device's width, since a phone browser widens the
 * page to fit what sticks out.
 */
async function expectNoSidewaysOverflow(page: Page): Promise<void> {
  const screen = page.viewportSize()?.width ?? 0;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(screen);
}

test.describe('the pages on a narrow phone', () => {
  // An iPhone 17
  test.use({ viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true });

  test.beforeEach(({ learnApi }) => {
    learnApi.labels = [
      { id: 2, name: 'Shopping & souk', color: 'coral' },
      { id: 3, name: 'Food & drink', color: 'sand' },
      { id: 4, name: 'Greetings and small talk', color: 'mint' },
      { id: 5, name: 'Family and friends', color: 'sky' },
    ];
    learnApi.sources = [source('souk', new Date(2026, 11, 12, 11, 30))];
    learnApi.queue = [queueCard('a', 'bshhal', 'How much', 'souk', [2, 3, 4, 5])];
    learnApi.notDue = [queueCard('b', 'shukran', 'Thank you', 'souk')];
  });

  for (const [name, path, filter] of [
    ['the cards', '/', 'Labels to browse'],
    ['Learn SRS', '/srs', 'Labels to learn'],
    ['the words', '/words', 'Labels to show'],
    ['the recordings', '/capture', 'Show recordings with the labels'],
  ] as const) {
    test(`keeps ${name} within the screen with many labels chosen`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByText(/shukran|bshhal|12 Dec 2026/).first()).toBeVisible();
      const summary = page.locator('summary', { hasText: `${filter}:` });

      // Chosen by hand, as the capture page does not read them from the address
      await summary.click();
      const group = page.getByRole('group', { name: filter });
      for (const label of ['Shopping & souk', 'Food & drink', 'Greetings and small talk', 'Family and friends']) {
        await group.getByRole('button', { name: label }).click();
        await expect(group.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true');
      }
      await expectNoSidewaysOverflow(page);

      await summary.click();
      await expect(summary).toContainText('Family and friends');
      await expectNoSidewaysOverflow(page);
    });
  }

  test('keeps the marking page within the screen', async ({ page }) => {
    await page.goto('/capture/darija/souk');
    await expect(page.getByRole('heading', { name: 'Recording of 12 Dec 2026, 11:30' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Mark a word' })).toBeVisible();

    await expectNoSidewaysOverflow(page);
  });
});
