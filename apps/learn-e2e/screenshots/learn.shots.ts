import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { expect, queueCard, test } from '../src/fixtures';

const workspace = resolve(import.meta.dirname, '../../..');

async function save(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
  await sharp(await page.screenshot())
    .webp({ quality: 82 })
    .toFile(join(workspace, 'apps/site/public/images', name));
}

test.beforeEach(async ({ page, learnApi }) => {
  // The real header, as built; the tests' fixture leaves it out
  await page.route('**/components/header/*', route =>
    route.fulfill({ path: join(workspace, 'dist/components/header/browser', new URL(route.request().url()).pathname.split('/').at(-1) ?? '') }),
  );
  learnApi.queue = [
    queueCard('a', 'shukran', 'Thank you'),
    queueCard('b', 'khobz', 'Bread', 's0', [3]),
    queueCard('c', 'bshhal', 'How much?', 's0', [2]),
    queueCard('d', 'atay', 'Tea', 's0', [3]),
    queueCard('e', 'bzaf', 'A lot'),
    queueCard('f', 'mezyan', 'Good'),
    queueCard('g', 'suq', 'Market', 's0', [2]),
  ];
});

test('a card before the answer', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Jost home' })).toBeVisible();
  await save(page, 'learn-card.webp');
});

test('rating a card', async ({ page }) => {
  await page.goto('/srs');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.getByText('Thank you')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Jost home' })).toBeVisible();
  await save(page, 'learn-review.webp');
});

test('the word list', async ({ page }) => {
  await page.goto('/words');
  await expect(page.getByRole('button', { name: 'Play shukran' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Jost home' })).toBeVisible();
  await save(page, 'learn-words.webp');
});
