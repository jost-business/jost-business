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
