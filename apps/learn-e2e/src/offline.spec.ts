import { expect, LEARNER, queueCard, test } from './fixtures';

test.describe('learning offline', () => {
  test.use({ access: LEARNER });

  test('saves the cards, then flips, listens and looks up words without a connection, with sound', async ({ page, learnApi }) => {
    // Four, so Listen has four meanings to offer
    learnApi.notDue = [
      queueCard('a', 'shukran', 'Thank you'),
      queueCard('b', 'bzaf', 'A lot'),
      queueCard('c', 'khobz', 'Bread'),
      queueCard('d', 'salam', 'Hello'),
    ];
    await page.goto('/');

    await page.getByRole('button', { name: 'Save for offline' }).click();
    await expect(page.getByText(/Saved for offline use \d+ \w+: 4 cards/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Update' })).toBeVisible();

    // On the plane: no request gets an answer (the routes added last come first),
    // the browser says it is offline, and what plays is noted
    await page.route('**/api/**', route => route.abort('internetdisconnected'));
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'onLine', { get: () => false });
      const played: string[] = [];
      (window as unknown as { played: string[] }).played = played;
      HTMLMediaElement.prototype.play = function () {
        played.push(this.src);
        return Promise.resolve();
      };
    });
    await page.reload();

    await expect(page.getByText(/You are offline: cards saved on \d+ \w+/)).toBeVisible();
    await expect(page.getByText('1 of 4')).toBeVisible();
    await page.getByRole('button', { name: 'Show answer' }).click();
    await expect(page.getByRole('button', { name: 'Save for offline' }).or(page.getByRole('button', { name: 'Update' }))).toBeDisabled();
    await expect(page.getByText('Saving needs a connection.')).toBeVisible();
    // The clip came from the device
    await expect.poll(() => page.evaluate(() => (window as unknown as { played: string[] }).played)).toContainEqual(expect.stringMatching(/^blob:/));

    await page.getByRole('navigation', { name: 'Ways through the cards' }).getByRole('link', { name: 'Listen' }).click();
    await expect(page.getByRole('heading', { name: 'What does it mean?' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Thank you', exact: true })).toBeVisible();

    await page.goto('/words');
    await expect(page.getByRole('listitem').locator('.front')).toHaveText(['bzaf', 'khobz', 'salam', 'shukran']);
  });
});
