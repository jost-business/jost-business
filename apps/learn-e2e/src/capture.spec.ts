import { expect, queueCard, source, test, wav } from './fixtures';

test.describe('capturing words', () => {
  test('uploads a file, marks a word with the keyboard and saves it as a card', async ({ page, learnApi }) => {
    await page.goto('/capture');

    await page.getByLabel('Choose a file').setInputFiles({ name: 'market.wav', mimeType: 'audio/wav', buffer: wav(3) });
    await page.getByRole('button', { name: 'Upload' }).click();

    // Named by when it was made, nothing to fill in
    await page.getByRole('link', { name: 'Mark words in the 0:03 recording of 18 Dec 2026, 09:15' }).click();
    await expect(page.getByRole('heading', { name: 'Recording of 18 Dec 2026, 09:15' })).toBeVisible();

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
    expect(learnApi.newCards).toEqual([
      { sourceId: 's1', startMs: 1000, endMs: 2000, front: 'shukran', back: 'Thank you', usage: null, example: null, labelIds: [] },
    ]);
  });

  test('makes a label, gives it to the cards of a recording and shows only the recordings with it', async ({ page, learnApi }) => {
    learnApi.sources = [source('kitchen'), source('cafe', new Date(2026, 11, 12, 11, 30))];
    learnApi.cards = [queueCard('k', 'khobz', 'Bread', 'kitchen', [3]), queueCard('a', 'atay', 'Tea', 'cafe'), queueCard('q', 'qahwa', 'Coffee', 'cafe')];
    await page.goto('/capture');

    await page.getByText('Manage labels').click();
    await page.getByRole('textbox', { name: 'Name' }).fill('Animals');
    await page.getByRole('radio', { name: 'Olive' }).check();
    await page.getByRole('button', { name: 'Add label' }).click();
    await expect(page.getByRole('button', { name: 'Edit Animals' })).toBeVisible();

    await page.getByRole('button', { name: 'Labels of the cards of the 0:03 recording of 12 Dec 2026, 11:30' }).click();
    const dialog = page.getByRole('dialog', { name: 'Labels of the cards of the 0:03 recording of 12 Dec 2026, 11:30' });
    await dialog.getByRole('checkbox', { name: 'Animals' }).check();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    expect(learnApi.cards.map(card => [card.id, card.labelIds])).toEqual([
      ['k', [3]],
      ['a', [4]],
      ['q', [4]],
    ]);

    await page.getByText(/^Show recordings with the labels:/).click();
    await page.getByRole('group', { name: 'Show recordings with the labels' }).getByRole('button', { name: 'Animals' }).click();
    await expect(page.getByRole('heading', { name: '12 Dec 2026, 11:30' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '12 Dec 2026, 10:00' })).toBeHidden();
  });
});
