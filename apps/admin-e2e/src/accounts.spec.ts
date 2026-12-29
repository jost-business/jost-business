import { expect, test } from './fixtures';

test('creates an account for a German learner and shows her progress', async ({ page, adminApi }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Accounts' })).toBeVisible();

  await page.getByRole('link', { name: 'New account' }).click();
  await page.getByRole('textbox', { name: 'E-mail' }).fill('fatima@example.com');
  await page.getByRole('textbox', { name: 'Name' }).fill('Fatima');
  await page.getByLabel('Password').fill('Ein gutes Passwort!');
  await page.getByRole('group', { name: 'Learns' }).getByRole('checkbox', { name: 'German' }).check();
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Fatima' })).toBeVisible();
  expect(adminApi.accounts.find(account => account.email === 'fatima@example.com')).toMatchObject({ admin: false, sets: ['german'] });
  expect(Object.values(adminApi.passwords)).toEqual(['Ein gutes Passwort!']);

  adminApi.progress['a1'] = {
    accountId: 'a1',
    lastLoginAt: null,
    sets: [
      {
        language: 'german',
        cards: 12,
        new: 7,
        learning: 3,
        learned: 2,
        dueToday: 4,
        reviewsLast7Days: 21,
        hardWords: [{ cardId: 'c1', front: 'Eichhörnchen', back: 'squirrel', lapses: 2 }],
        lastReviewAt: '2026-12-18T07:30:00.000Z',
        streakDays: 3,
        timeSpentMs: 25 * 60_000,
      },
    ],
  };
  await page.getByRole('link', { name: 'Progress' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Progress of Fatima' })).toBeVisible();
  const german = page.getByRole('region', { name: 'German' });
  await expect(german.getByText('Eichhörnchen')).toBeVisible();
  await expect(german).toContainText('25 min');
  await expect(german).toContainText('3 days');
});

test('deactivates an account after asking, and reactivates it', async ({ page, adminApi }) => {
  adminApi.accounts.push({ ...adminApi.accounts[0], id: 'f1', email: 'fatima@example.com', name: 'Fatima', admin: false, sets: ['german'] });
  await page.goto('/');

  await page.getByRole('button', { name: 'Deactivate Fatima' }).click();
  await page.getByRole('dialog', { name: 'Deactivate Fatima?' }).getByRole('button', { name: 'Deactivate' }).click();

  await expect(page.getByRole('button', { name: 'Reactivate Fatima' })).toBeVisible();
  expect(adminApi.accounts.find(account => account.id === 'f1')?.disabledAt).not.toBeNull();

  await page.getByRole('button', { name: 'Reactivate Fatima' }).click();
  await expect(page.getByRole('button', { name: 'Deactivate Fatima' })).toBeVisible();
});

test('opens an account from a deep link and changes its sets, Learn SRS and the sets it speaks', async ({ page, adminApi }) => {
  adminApi.accounts.push({ ...adminApi.accounts[0], id: 'f1', email: 'fatima@example.com', name: 'Fatima', admin: false, sets: ['german'] });
  await page.goto('/accounts/f1');

  await page.getByRole('group', { name: 'Learns' }).getByRole('checkbox', { name: 'Darija' }).check();
  await page
    .getByRole('group', { name: /^Learn SRS/ })
    .getByRole('checkbox', { name: 'Darija' })
    .check();
  await page
    .getByRole('group', { name: /^Speaks/ })
    .getByRole('checkbox', { name: 'Darija' })
    .check();
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByRole('status')).toHaveText('Saved.');
  expect(adminApi.accounts.find(account => account.id === 'f1')).toMatchObject({
    sets: ['darija', 'german'],
    srs: ['darija'],
    speaks: ['darija'],
    meals: false,
  });
});
