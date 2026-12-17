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
