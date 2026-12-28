import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { expect, test } from '../src/fixtures';

const workspace = resolve(import.meta.dirname, '../../..');

async function save(page: Page, name: string): Promise<void> {
  await expect(page.getByRole('link', { name: 'Jost home' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
  await sharp(await page.screenshot())
    .webp({ quality: 82 })
    .toFile(join(workspace, 'apps/site/public/images', name));
}

test.beforeEach(async ({ page }) => {
  // The real header, as built; the dev server does not have it
  await page.route('**/components/header/*', route =>
    route.fulfill({ path: join(workspace, 'dist/components/header/browser', new URL(route.request().url()).pathname.split('/').at(-1) ?? '') }),
  );
});

test('the dashboard with sample trips', async ({ page }) => {
  await page.route('**/api/auth/session', route => route.fulfill({ json: { user: { id: 'u1', email: 'me@example.com', name: 'Me' } } }));
  await page.goto('/dashboard');
  await expect(page.getByText('Casablanca, Morocco').first()).toBeVisible();
  await save(page, 'travel-dashboard.webp');
});

// As a visitor sees it. The map's tiles come from its public server
test('countries without a visa', async ({ page }) => {
  await page.goto('/visa-free');
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeAttached();
  // Leaflet fades tiles in by the clock, which stands still in the fixture
  await page.addStyleTag({ content: '.leaflet-tile { opacity: 1 !important; }' });
  await save(page, 'travel-visa-free.webp');
});
