import { expect, queueCard, test } from './fixtures';

// A scene of the language behind every page; the content lies on frosted paper over it
test('shows the Darija scene behind the page, and it loads', async ({ page, learnApi }) => {
  learnApi.notDue = [queueCard('a', 'shukran', 'Thank you')];
  const scene = page.waitForResponse(response => /darija.*\.webp/.test(response.url()) && response.ok());

  await page.goto('/');

  await scene;
  const background = await page.evaluate(() => getComputedStyle(document.body, '::before').backgroundImage);
  expect(background).toMatch(/darija.*\.webp/);
});

test('shows the Alpine scene for German, and it loads', async ({ page, learnApi }) => {
  learnApi.languages = ['darija', 'german'];
  learnApi.chosen = 'german';
  learnApi.notDue = [queueCard('a', 'danke', 'Thank you')];
  const scene = page.waitForResponse(response => /german.*\.webp/.test(response.url()) && response.ok());

  await page.goto('/');

  await scene;
  const background = await page.evaluate(() => getComputedStyle(document.body, '::before').backgroundImage);
  expect(background).toMatch(/german.*\.webp/);
});

test.describe('on a very wide screen', () => {
  test.use({ viewport: { width: 2560, height: 1000 } });

  test('keeps the scene as wide as the header content, not the whole screen', async ({ page, learnApi }) => {
    learnApi.notDue = [queueCard('a', 'shukran', 'Thank you')];

    await page.goto('/');
    await expect(page.getByText('shukran')).toBeVisible();

    // 1200px content and 24px on each side (--jost-content-width, --jost-content-inset)
    const scene = await page.evaluate(() => getComputedStyle(document.body, '::before').width);
    expect(scene).toBe('1248px');
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 402, height: 874 } });

  test('lays the page on the scene itself, with a pill behind text that has no surface', async ({ page, learnApi }) => {
    learnApi.notDue = [queueCard('a', 'shukran', 'Thank you')];

    await page.goto('/');
    const progress = page.getByText('1 of 1');
    await expect(progress).toBeVisible();

    const pill = await progress.evaluate(element => getComputedStyle(element).backgroundColor);
    expect(pill).not.toBe('rgba(0, 0, 0, 0)');
    const panel = await page.locator('main.content > :not(router-outlet, .connection)').evaluate(element => getComputedStyle(element).backdropFilter);
    expect(panel).toBe('none');
  });
});

test('lays the page on a frosted panel from tablet width, without pills', async ({ page, learnApi }) => {
  learnApi.notDue = [queueCard('a', 'shukran', 'Thank you')];

  await page.goto('/');
  const progress = page.getByText('1 of 1');
  await expect(progress).toBeVisible();

  expect(await progress.evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  const panel = await page.locator('main.content > :not(router-outlet, .connection)').evaluate(element => getComputedStyle(element).backdropFilter);
  expect(panel).toContain('blur');
});
