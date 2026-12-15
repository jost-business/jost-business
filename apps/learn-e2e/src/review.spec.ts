import { expect, queueCard, test } from './fixtures';

test.describe('reviewing cards', () => {
  test('goes through the due cards with the keyboard and sums up the session', async ({ page, learnApi }) => {
    learnApi.queue = [queueCard('a', 'shukran', 'Thank you'), queueCard('b', 'bzaf', 'A lot')];
    await page.goto('/');

    await expect(page.getByText('shukran')).toBeVisible();
    await expect(page.getByText('2 to go')).toBeVisible();

    await page.keyboard.press('5');
    await expect(page.getByText('Thank you')).toBeVisible();
    await page.keyboard.press('3');

    await expect(page.getByText('bzaf')).toBeVisible();
    // Space after a rating plays the new card again, it does not reveal it
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();
    await page.keyboard.press('5');
    await expect(page.getByText('A lot')).toBeVisible();
    await page.keyboard.press('1');

    await expect(page.getByRole('heading', { name: 'Done for today' })).toBeVisible();
    await expect(page.getByText('You reviewed 2 cards: 1 Again, 0 Hard, 1 Good, 0 Easy.')).toBeVisible();
    expect(learnApi.ratings).toEqual([
      { id: 'a', rating: 3 },
      { id: 'b', rating: 1 },
    ]);
  });

  test('points to capturing words when nothing is due', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Nothing to review' })).toBeVisible();
    await page.getByRole('link', { name: 'Capture words' }).click();
    await expect(page.getByRole('heading', { name: 'Capture', exact: true })).toBeVisible();
  });
});

test.describe('reviewing cards on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('works by tapping', async ({ page, learnApi }) => {
    learnApi.queue = [queueCard('a', 'shukran', 'Thank you')];
    await page.goto('/');

    await page.getByRole('button', { name: 'Show answer' }).tap();
    await page.getByRole('button', { name: /^Easy/ }).tap();

    await expect(page.getByRole('heading', { name: 'Done for today' })).toBeVisible();
    expect(learnApi.ratings).toEqual([{ id: 'a', rating: 4 }]);
  });
});
