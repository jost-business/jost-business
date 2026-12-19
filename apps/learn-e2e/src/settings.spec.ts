import { expect, LEARNER, queueCard, test } from './fixtures';

test.describe('settings', () => {
  test.use({ access: LEARNER });

  test('the learner joins German, leaves the language they had chosen, and cannot leave the last one', async ({ page, learnApi }) => {
    learnApi.notDue = [queueCard('a', 'shukran', 'Thank you')];
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    // One language: no switch
    const languageSwitch = page.getByRole('group', { name: 'Language', exact: true });
    await expect(languageSwitch).toHaveCount(0);

    // A box changes once the change is saved: clicked, not checked
    await page.getByRole('checkbox', { name: 'German' }).click();
    await expect(page.getByRole('checkbox', { name: 'German' })).toBeChecked();
    await expect(page.getByRole('region', { name: 'German' }).getByRole('button', { name: 'Save for offline' })).toBeVisible();
    expect(learnApi.learns).toEqual(['darija', 'german']);
    // Two now: the switch on every learn page offers German
    await expect(languageSwitch.getByRole('button', { name: 'German' })).toBeVisible();

    // Darija was chosen: German is now
    await page.getByRole('checkbox', { name: 'Darija' }).click();
    await expect(page.getByRole('checkbox', { name: 'Darija' })).not.toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'German' })).toBeDisabled();
    await expect(page.getByText('You learn at least one language.')).toBeVisible();
    expect(learnApi.learns).toEqual(['german']);
    await expect(languageSwitch).toHaveCount(0);

    // The cards are German's
    await page.goto('/');
    await expect(page.getByText('shukran')).toBeVisible();
    expect(learnApi.askedSets.at(-1)).toBe('german');
  });
});
