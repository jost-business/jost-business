import type { Page } from '@playwright/test';
import { estimate, expect, PIXEL, RICE, SALMON, test, TROUT } from './fixtures';

const PHOTO = { name: 'plate.png', mimeType: 'image/png', buffer: PIXEL };

const SUGGESTION = estimate('hosted', [
  { name: 'rice', grams: 200, food: RICE, alternatives: [] },
  { name: 'pink fish', grams: 150, food: null, alternatives: [SALMON, TROUT] },
]);

/** From the day to a meal just sent, without a word about it. */
async function sendPhoto(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: 'Add a meal' }).click();
  await page.getByLabel('Choose a photo').setInputFiles(PHOTO);
  await expect(page.getByRole('img', { name: 'The photo chosen' })).toBeVisible();
  await page.getByRole('button', { name: 'Suggest foods' }).click();
}

test('a photo becomes a meal: sent, suggested, corrected, confirmed, counted', async ({ page, mealsApi, mealsChanged }) => {
  mealsApi.estimates = [estimate('hosted', [], 'running'), estimate('ollama', [], 'queued')];
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.getByText(/2.000 kcal left/)).toBeVisible();

  await page.getByRole('link', { name: 'Add a meal' }).click();
  await page.getByLabel('Take a photo').setInputFiles(PHOTO);
  await page.getByLabel('What the photo does not show (optional)').fill('fish fried in butter');
  await page.getByRole('button', { name: 'Suggest foods' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'Looking at the photo' })).toBeVisible();
  expect(mealsApi.uploads[0]).toContain('fish fried in butter');

  // The hosted model is done; the local one still at it
  mealsApi.estimates = [SUGGESTION, estimate('ollama', [], 'running')];
  await mealsChanged();
  const confirm = page.getByRole('button', { name: 'Confirm' });
  await expect(page.getByText('Choose 1 food from the table')).toBeVisible();
  await expect(confirm).toBeDisabled();

  await page.getByRole('button', { name: 'Choose food for pink fish' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Trout, steamed/ })
    .click();
  await page.getByRole('group', { name: 'Weight of Rice, cooked' }).getByRole('button', { name: '10 g less' }).click();
  await page.getByRole('button', { name: 'Add Butter' }).click();
  await page
    .getByRole('dialog')
    .getByRole('list', { name: 'Foods found' })
    .getByRole('button', { name: /Butter/ })
    .click();
  await page.getByRole('group', { name: 'Weight of Butter' }).getByRole('spinbutton').fill('10');

  // The slower model changes nothing of that
  mealsApi.estimates = [SUGGESTION, estimate('ollama', [{ name: 'rice', grams: 500, food: RICE, alternatives: [] }])];
  await mealsChanged();
  await expect(page.getByRole('listitem').filter({ hasText: 'Local model' })).toContainText('650 kcal');
  await expect(page.getByRole('group', { name: 'Weight of Rice, cooked' }).getByRole('spinbutton')).toHaveValue('190');

  await page.getByRole('checkbox', { name: /I weighed the foods/ }).check();
  await confirm.click();

  // 190 g rice 247, 150 g trout 180, 10 g butter 75
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.getByText(/1.498 kcal left/)).toBeVisible();
  await expect(page.getByRole('link', { name: /502 kcal/ })).toBeVisible();
  expect(mealsApi.confirmed).toEqual([
    {
      version: 0,
      weighed: true,
      filledFrom: 'hosted',
      items: [
        { foodId: TROUT.id, grams: 150, suggestedName: 'pink fish', suggestedGrams: 150 },
        { foodId: RICE.id, grams: 190, suggestedName: 'rice', suggestedGrams: 200 },
        { foodId: 4, grams: 10 },
      ],
    },
  ]);
});

test('without a connection the photo is kept and sent on the next try', async ({ page, mealsApi }) => {
  mealsApi.failingUploads = 1;
  mealsApi.estimates = [SUGGESTION];
  await sendPhoto(page);

  await expect(page.getByRole('alert')).toHaveText('No connection to the server');
  await page.getByRole('button', { name: 'Suggest foods' }).click();

  await expect(page.getByRole('heading', { name: 'Check the meal' })).toBeVisible();
  expect(mealsApi.uploads).toHaveLength(1);
});

test('when no model answers, the user asks again or deletes the meal', async ({ page, mealsApi }) => {
  mealsApi.estimates = [estimate('hosted', [], 'failed')];
  await sendPhoto(page);
  await expect(page.getByRole('alert')).toContainText('No model could suggest anything');

  mealsApi.estimates = [SUGGESTION];
  await page.getByRole('button', { name: 'Ask again' }).click();
  await expect(page.getByRole('group', { name: 'Weight of Rice, cooked' })).toBeVisible();

  await page.getByRole('button', { name: 'Delete meal' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('No meals on this day.')).toBeVisible();
  expect(mealsApi.meals).toEqual([]);
});

test('the goal is one number, and none is fine too', async ({ page, mealsApi }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Goal' }).click();
  const goal = page.getByRole('spinbutton', { name: 'Not more than (kcal)' });
  await expect(goal).toHaveValue('2000');

  await goal.fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  expect(mealsApi.goalKcal).toBeNull();

  await page.getByRole('link', { name: 'Back to the day' }).click();
  await expect(page.getByText('0 kcal').first()).toBeVisible();
  await expect(page.getByText(/kcal left/)).toHaveCount(0);
});

test('fits a small phone, with the dialog open too', async ({ page, mealsApi }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  mealsApi.estimates = [SUGGESTION];
  await sendPhoto(page);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await expect(page.getByRole('group', { name: 'Weight of Rice, cooked' })).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Add a food' }).click();
  await page.getByRole('searchbox').fill('steamed');
  await expect(page.getByRole('dialog').getByRole('button', { name: /Trout/ })).toBeVisible();
  const box = await page.getByRole('dialog').boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 360).toBe(true);
});
