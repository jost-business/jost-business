import { expect, test, wav } from './fixtures';

test.describe('capturing words', () => {
  test('uploads a file, marks a word with the keyboard and saves it as a card', async ({ page, learnApi }) => {
    await page.goto('/capture');

    await page.getByLabel('Choose a file').setInputFiles({ name: 'market.wav', mimeType: 'audio/wav', buffer: wav(3) });
    await expect(page.getByLabel('Title')).toHaveValue('market');
    await page.getByLabel('Title').fill('At the market');
    await page.getByRole('button', { name: 'Upload' }).click();

    await page.getByRole('link', { name: 'Mark words in At the market' }).click();
    await expect(page.getByRole('heading', { name: 'At the market' })).toBeVisible();

    // The range starts at 0–1.5 s; move it to 1–2 s
    const start = page.getByRole('slider', { name: 'Start' });
    const end = page.getByRole('slider', { name: 'End' });
    await end.focus();
    await page.keyboard.press('PageUp');
    await start.focus();
    await page.keyboard.press('PageUp');
    await end.focus();
    for (let step = 0; step < 5; step++) await page.keyboard.press('Shift+ArrowLeft');
    await expect(start).toHaveAttribute('aria-valuenow', '1000');
    await expect(end).toHaveAttribute('aria-valuenow', '2000');

    await page.getByLabel('Darija (Arabizi)').fill('shukran');
    await page.getByLabel('English').fill('Thank you');
    await page.getByRole('button', { name: 'Save & next' }).click();

    await expect(page.getByRole('region', { name: 'Cards from this recording' }).getByRole('button', { name: 'Play shukran' })).toBeVisible();
    expect(learnApi.newCards).toEqual([{ sourceId: 's1', startMs: 1000, endMs: 2000, front: 'shukran', back: 'Thank you', usage: null, example: null }]);
  });
});
