import { expect, queueCard, source, test } from './fixtures';

test.describe('reviewing cards', () => {
  test('goes through the due cards with the keyboard and sums up the session', async ({ page, learnApi }) => {
    learnApi.queue = [queueCard('a', 'shukran', 'Thank you'), queueCard('b', 'bzaf', 'A lot')];
    await page.goto('/srs');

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

    await expect(page.getByRole('heading', { name: 'All caught up' })).toBeVisible();
    await expect(page.getByText('You reviewed 2 cards: 1 Again, 0 Hard, 1 Good, 0 Easy.')).toBeVisible();
    expect(learnApi.ratings).toEqual([
      { id: 'a', rating: 3 },
      { id: 'b', rating: 1 },
    ]);
  });

  test('points to capturing words when nothing is due', async ({ page }) => {
    await page.goto('/srs');

    await expect(page.getByRole('heading', { name: 'Nothing to review' })).toBeVisible();
    await page.getByRole('link', { name: 'Capture words' }).click();
    await expect(page.getByRole('heading', { name: 'Capture', exact: true })).toBeVisible();
  });
});

test.describe('labels and practice', () => {
  test('learns only the cards of the labels chosen, and keeps the choice in the address', async ({ page, learnApi }) => {
    learnApi.sources = [source('kitchen'), source('souk', new Date(2026, 11, 12, 11, 30))];
    learnApi.queue = [queueCard('a', 'khobz', 'Bread', 'kitchen', [3]), queueCard('b', 'bshhal', 'How much', 'souk', [2])];
    await page.goto('/srs');
    await expect(page.getByText('2 to go')).toBeVisible();

    await page.getByText(/^Labels to learn:/).click();
    await page.getByRole('group', { name: 'Labels to learn' }).getByRole('button', { name: 'Shopping & souk' }).click();

    await expect(page.getByText('bshhal')).toBeVisible();
    await expect(page.getByText('1 to go')).toBeVisible();
    await expect(page).toHaveURL(/\/srs\?labels=2$/);

    await page.reload();
    await expect(page.getByText('bshhal')).toBeVisible();
    await expect(page.getByText(/^Labels to learn:\s*Shopping & souk$/)).toBeVisible();
  });

  test('practises cards that are not due, without touching the schedule', async ({ page, learnApi }) => {
    learnApi.notDue = [queueCard('a', 'shukran', 'Thank you')];
    await page.goto('/srs');

    await expect(page.getByRole('heading', { name: 'Nothing to review' })).toBeVisible();
    await page.getByRole('button', { name: 'Practice more' }).click();

    await expect(page.getByText('Practice round: your schedule stays as it is.')).toBeVisible();
    await page.keyboard.press('5');
    await expect(page.getByRole('button', { name: 'Good', exact: true })).toBeVisible();
    await page.keyboard.press('3');

    await expect(page.getByRole('heading', { name: 'Practice round done' })).toBeVisible();
    expect(learnApi.ratings).toEqual([]);
  });
});

test.describe('browsing without rating', () => {
  test('guesses, shows the answer and moves on, on the start page with its labels', async ({ page, learnApi }) => {
    learnApi.sources = [source('kitchen'), source('souk', new Date(2026, 11, 12, 11, 30))];
    learnApi.notDue = [
      queueCard('a', 'khobz', 'Bread', 'kitchen', [3]),
      queueCard('b', 'atay', 'Tea', 'kitchen', [3]),
      queueCard('c', 'bshhal', 'How much', 'souk', [2]),
    ];
    await page.goto('/?labels=3');

    await expect(page.getByText('1 of 2')).toBeVisible();
    await expect(page.getByText('khobz')).toBeVisible();
    await expect(page.getByText('Bread')).toBeHidden();

    await page.keyboard.press('5');
    await expect(page.getByText('Bread')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByText('atay')).toBeVisible();
    await page.keyboard.press('ArrowRight');

    await expect(page.getByRole('heading', { name: 'You went through all 2 cards' })).toBeVisible();
    expect(learnApi.ratings).toEqual([]);
  });
});

test.describe('reviewing cards on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('works by tapping', async ({ page, learnApi }) => {
    learnApi.queue = [queueCard('a', 'shukran', 'Thank you')];
    await page.goto('/srs');

    await page.getByRole('button', { name: 'Show answer' }).tap();
    await page.getByRole('button', { name: /^Easy/ }).tap();

    await expect(page.getByRole('heading', { name: 'All caught up' })).toBeVisible();
    expect(learnApi.ratings).toEqual([{ id: 'a', rating: 4 }]);
  });
});

test.describe('listening', () => {
  test('hears each card, picks its meaning, and asks a wrong one again at the end', async ({ page, learnApi }) => {
    // A known order: nothing is shuffled, the right meaning comes first
    await page.addInitScript(() => {
      Math.random = () => 0.999;
    });
    learnApi.queue = [queueCard('a', 'shukran', 'Thank you'), queueCard('b', 'bzaf', 'A lot')];
    learnApi.notDue = [queueCard('c', 'khobz', 'Bread'), queueCard('d', 'salam', 'Hello')];
    await page.goto('/');

    await page.getByRole('navigation', { name: 'Ways through the cards' }).getByRole('link', { name: 'Listen' }).click();
    await expect(page).toHaveURL(/\?mode=listen$/);
    await expect(page.getByRole('heading', { name: 'What does it mean?' })).toBeVisible();
    await expect(page.getByText('shukran')).toBeHidden();

    await page.getByRole('button', { name: 'A lot', exact: true }).click();
    await expect(page.getByText('shukran', { exact: true })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Not this one: it means “Thank you”.' })).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();

    for (const word of ['bzaf', 'khobz', 'salam']) {
      await page.keyboard.press('1');
      await expect(page.getByText(word, { exact: true })).toBeVisible();
      await page.keyboard.press('ArrowRight');
    }
    // Asked again, its meanings one place on
    await expect(page.getByText('5 of 5')).toBeVisible();
    await page.keyboard.press('4');
    await expect(page.getByRole('status').filter({ hasText: 'Right.' })).toBeVisible();
    await page.keyboard.press('ArrowRight');

    await expect(page.getByRole('heading', { name: '3 of 4 right the first time' })).toBeVisible();
    // Listening sends nothing: the schedule stays as it is
    expect(learnApi.ratings).toEqual([]);
  });
});
