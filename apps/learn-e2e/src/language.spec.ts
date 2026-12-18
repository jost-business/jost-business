import { expect, queueCard, test } from './fixtures';

// One switch for the whole app, for accounts with more than one set (ADR 0013)
test.describe('a learner of two languages', () => {
  test.beforeEach(({ learnApi }) => {
    learnApi.languages = ['darija', 'german'];
    learnApi.notDue = [queueCard('a', 'shukran', 'Thank you')];
  });

  test('switches to German: the page shows its cards on plain paper, and the choice stays', async ({ page, learnApi }) => {
    await page.goto('/');
    await expect(page.getByText('shukran')).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.body, '::before').backgroundImage)).toMatch(/darija.*\.webp/);

    // What the API answers once German is chosen
    learnApi.notDue = [queueCard('b', 'Entschuldigung', 'Excuse me')];
    await page.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'German' }).click();

    await expect(page.getByText('Entschuldigung')).toBeVisible();
    await expect(page.getByRole('button', { name: 'German' })).toHaveAttribute('aria-pressed', 'true');
    // No German picture yet: the paper of the site
    expect(await page.evaluate(() => getComputedStyle(document.body, '::before').backgroundImage)).toBe('none');
    // The app asks for the German set by name; the account starts there next time
    expect(learnApi.askedSets.at(-1)).toBe('german');
    expect(learnApi.chosen).toBe('german');

    // Another page, the same language
    await page.goto('/words');
    await expect(page.getByRole('button', { name: 'German' })).toHaveAttribute('aria-pressed', 'true');
  });
});

test('shows no switch with one language', async ({ page, learnApi }) => {
  learnApi.notDue = [queueCard('a', 'shukran', 'Thank you')];

  await page.goto('/');

  await expect(page.getByText('shukran')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Language' })).toHaveCount(0);
});
