import { expect, queueCard, source, test } from './fixtures';

test.describe('looking through the words', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('finds a word captured before, by a part of it, and opens its recording', async ({ page, learnApi }) => {
    learnApi.sources = [source('kitchen'), source('souk', new Date(2026, 11, 12, 11, 30))];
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

    await page.getByRole('link', { name: 'Recording of Shukran' }).click();
    await expect(page).toHaveURL(/\/capture\/darija\/kitchen$/);
  });

  test('labels one word of a recording, and then the cards of that label are only it', async ({ page, learnApi }) => {
    learnApi.sources = [source('souk', new Date(2026, 11, 12, 11, 30))];
    learnApi.notDue = [queueCard('a', 'bshhal', 'How much', 'souk'), queueCard('b', 'khobz', 'Bread', 'souk')];
    await page.goto('/words');

    await page.getByRole('button', { name: 'Labels of khobz' }).click();
    const dialog = page.getByRole('dialog', { name: 'Labels of "khobz"' });
    await dialog.getByRole('checkbox', { name: 'Food & drink' }).check();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('listitem').filter({ hasText: 'khobz' }).getByText('Food & drink')).toBeVisible();
    expect(learnApi.notDue.map(card => card.labelIds)).toEqual([[], [3]]);

    await page.goto('/?labels=3');
    await expect(page.getByText('1 of 1')).toBeVisible();
    await expect(page.getByText('khobz')).toBeVisible();
  });
});
