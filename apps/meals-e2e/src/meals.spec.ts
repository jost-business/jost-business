import type { Page } from '@playwright/test';
import { sumNutrients } from '@jost/models';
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
  await page.getByRole('link', { name: 'Settings' }).click();
  const goal = page.getByRole('spinbutton', { name: 'Calories a day, not more than (kcal)' });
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

for (const width of [360, 393, 440]) {
  test(`another photo is one tap away, in one line on a phone ${width} px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/add');
    await page.getByLabel('Choose a photo').setInputFiles(PHOTO);
    const [retake, other] = [page.locator('label', { hasText: 'Retake' }), page.locator('label', { hasText: 'Choose another' })];
    await expect(retake).toBeVisible();
    const boxes = [await retake.boundingBox(), await other.boundingBox()];
    expect(boxes[0]?.y).toBe(boxes[1]?.y);
    // Two lines of text would make it higher than the 3rem of a large button
    expect(boxes.map(box => box?.height)).toEqual([48, 48]);
  });
}

test('the models are compared over the weighed meals, on a way there from the day', async ({ page, mealsApi }, testInfo) => {
  const how = { promptVersion: '1', photoEdge: 640, status: 'done', durationMs: 6000 } as const;
  mealsApi.measurements = [
    {
      id: '00000000-0000-4000-8000-000000000001',
      eatenOn: '2026-12-28',
      kcal: 520,
      sugar: 6,
      estimates: [
        { ...how, estimator: 'hosted', model: 'hosted-model', kcal: 555, sugar: 7, costUsd: 0.013 },
        { ...how, estimator: 'ollama', model: 'local-model', kcal: 400, sugar: 3, costUsd: null, durationMs: 190_000 },
      ],
    },
    {
      id: '00000000-0000-4000-8000-000000000002',
      eatenOn: '2026-12-27',
      kcal: 700,
      sugar: 12,
      estimates: [
        { ...how, estimator: 'hosted', model: 'hosted-model', kcal: 655, sugar: 10, costUsd: 0.011 },
        { ...how, estimator: 'ollama', model: 'local-model', kcal: null, sugar: null, costUsd: null, status: 'failed' },
      ],
    },
  ];
  await page.goto('/');
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: 'Compare the models' }).click();

  const results = page.getByRole('region', { name: 'Over all meals' }).getByRole('listitem');
  await expect(results.first()).toContainText('Hosted model');
  await expect(results.first()).toContainText('40 kcal off per meal');
  await expect(results.nth(1)).toContainText('120 kcal off per meal');
  await expect(results.nth(1)).toContainText('1 without an answer');
  await expect(page.getByRole('region', { name: 'Meal by meal' })).toContainText('Local model: −120 kcal');
  // Nothing to scroll sideways on a phone
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await testInfo.attach('models', { body: await page.screenshot({ fullPage: true, path: testInfo.outputPath('models.png') }), contentType: 'image/png' });
});

test('a month at a glance leads to each of its days', async ({ page, mealsApi }, testInfo) => {
  mealsApi.day = date => {
    const number = Number(date.slice(8));
    const eaten = number % 7 !== 0;
    return {
      date,
      goalKcal: 1900,
      checked: eaten ? 3 : 0,
      open: number === 12 ? 1 : 0,
      totals: sumNutrients(eaten ? [{ grams: 900 + ((number * 137) % 700), values: RICE.values }] : []),
    };
  };
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/history?view=month&date=2026-03-10');

  await expect(page.getByRole('heading', { name: 'March 2026' })).toBeVisible();
  const days = page.getByRole('region', { name: 'Calories' }).getByRole('listitem');
  await expect(days).toHaveCount(31);
  await expect(days.nth(11)).toContainText('1 not checked');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await testInfo.attach('history', { body: await page.screenshot({ fullPage: true, path: testInfo.outputPath('history.png') }), contentType: 'image/png' });

  await days.nth(11).getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Thursday, 12 March' })).toBeVisible();
});

test('a meal of another day is eaten again today', async ({ page, mealsApi }) => {
  mealsApi.meals = [
    {
      id: '00000000-0000-4000-8000-000000000001',
      eatenAt: '2026-03-10T11:00:00.000Z',
      eatenOn: '2026-03-10',
      hint: null,
      status: 'confirmed',
      weighed: false,
      items: [{ foodId: RICE.id, name: RICE.name, grams: 200, values: RICE.values, suggestedName: null, suggestedGrams: null }],
      estimates: [SUGGESTION],
      version: 1,
      canEdit: true,
    },
  ];
  await page.goto('/?date=2026-03-10');
  await page.getByRole('link', { name: /260 kcal/ }).click();
  await page.getByRole('button', { name: 'Eat again now' }).click();
  await expect(page).not.toHaveURL(/000000000001$/);

  await page.getByRole('group', { name: 'Weight of Rice, cooked' }).getByRole('button', { name: '10 g less' }).click();
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Eaten' })).toContainText('247 kcal');
});
