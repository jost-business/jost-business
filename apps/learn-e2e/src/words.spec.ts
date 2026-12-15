import { expect, queueCard, source, test } from './fixtures';

test.describe('looking through the words', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('finds a word captured before, by a part of it, and opens its recording', async ({ page, learnApi }) => {
    learnApi.sources = [source('kitchen', 'In the kitchen', [3]), source('souk', 'At the souk', [2])];
    learnApi.queue = [queueCard('a', 'khobz', 'Bread', 'kitchen'), queueCard('b', 'bshhal', 'How much', 'souk')];
    learnApi.notDue = [queueCard('c', 'Shukran', 'Thank you', 'kitchen')];
    await page.goto('/words');
    // The app's update notice is a status too
    const count = page.locator('jost-words-page').getByRole('status');

    await expect(count).toHaveText('3 words');
    await expect(page.getByRole('listitem').locator('.front')).toHaveText(['bshhal', 'khobz', 'Shukran']);

    await page.getByRole('searchbox', { name: 'Search words' }).fill('shuk');
    await expect(count).toHaveText('1 of 3 words');
    await expect(page.getByRole('listitem')).toHaveCount(1);

    await page.getByRole('link', { name: 'In the kitchen' }).click();
    await expect(page).toHaveURL(/\/capture\/kitchen$/);
  });
});
