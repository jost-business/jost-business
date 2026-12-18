import type { LearnWishDto } from '@jost/models';
import { expect, LEARNER, test } from './fixtures';

// Chromium's fake microphone (a beep), allowed without asking
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }, permissions: ['microphone'] });

const PLEASE: LearnWishDto = {
  id: 'w-please',
  language: 'darija',
  meaning: 'please',
  labelIds: [],
  wishedBy: 'Jost',
  createdAt: new Date().toISOString(),
  canWithdraw: false,
};

test.describe('as a learner', () => {
  test.use({ access: LEARNER });

  test('asks for a word by its English meaning and sees it wait for a speaker', async ({ page, learnApi }) => {
    await page.goto('/wishes');

    await page.getByRole('textbox', { name: 'Word in English' }).fill('bread');
    await page.getByRole('checkbox', { name: 'Food & drink' }).check();
    await page.getByRole('button', { name: 'Ask for it' }).click();

    await expect(page.getByRole('button', { name: 'Withdraw “bread”' })).toBeVisible();
    expect(learnApi.wishes).toMatchObject([{ meaning: 'bread', labelIds: [3] }]);
    expect(learnApi.askedSets).toContain('darija');
  });
});

test('a speaker records a wished word with the microphone and saves it as a card', async ({ page, learnApi }) => {
  learnApi.toRecord = [PLEASE];
  await page.goto('/wishes');

  const please = page.getByRole('form', { name: 'please' });
  await expect(page.getByText('1 word waits for your voice')).toBeVisible();
  await please.getByRole('textbox', { name: 'Darija (Arabizi)' }).fill('3afak');
  await please.getByRole('button', { name: 'Record' }).click();
  await expect(please.getByRole('status')).toHaveText('Recording. Say the word, then stop.');
  await page.waitForTimeout(500);
  await please.getByRole('button', { name: 'Stop' }).click();

  await expect(please.getByLabel('Your recording of please')).toBeAttached();
  await please.getByRole('button', { name: 'Save card' }).click();

  await expect(page.getByText('Saved: 3afak (please). 0 words wait for your voice')).toBeVisible();
  expect(learnApi.recordings).toEqual([{ wishId: 'w-please', front: '3afak', bytes: expect.any(Number) }]);
  // More than the text fields: the take went along
  expect(learnApi.recordings[0].bytes).toBeGreaterThan(400);
});
