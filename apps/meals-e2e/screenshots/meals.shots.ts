import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { type MeasuredMealDto, sumNutrients } from '@jost/models';
import sharp from 'sharp';
import { estimate, expect, RICE, SALMON, test } from '../src/fixtures';

const workspace = resolve(import.meta.dirname, '../../..');

/** Drawn, not photographed: no photo of anyone's meal belongs on the public site. */
const PLATE = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
  <rect width="1200" height="900" fill="#8a6b4a"/>
  <path d="M0 220H1200M0 450H1200M0 680H1200" stroke="#7a5d3f" stroke-width="6"/>
  <ellipse cx="600" cy="470" rx="400" ry="376" fill="#00000033"/>
  <circle cx="600" cy="450" r="376" fill="#f6f3ec"/>
  <circle cx="600" cy="450" r="286" fill="#ece7db"/>
  <path d="M370 440C370 300 480 220 590 250C640 270 620 380 590 450C560 540 520 610 460 590C400 560 370 510 370 440Z" fill="#fffdf6"/>
  <g stroke="#ddd5c0" stroke-width="7" stroke-linecap="round">
    <path d="M420 400l22 10M470 330l20-12M520 300l22 8M450 470l24-8M500 420l20 12M550 360l20-10M480 540l22-10M540 480l14-18M410 480l14 16M560 290l16 12"/>
  </g>
  <path d="M640 330C740 270 850 330 850 430C850 500 760 520 690 490C630 460 590 370 640 330Z" fill="#ef8f6b"/>
  <g stroke="#f9c3a8" stroke-width="9" fill="none" stroke-linecap="round">
    <path d="M670 350q40 50 30 120M720 330q50 60 40 160M775 330q50 50 35 150"/>
  </g>
  <g fill="#4d8a3f"><circle cx="640" cy="590" r="46"/><circle cx="700" cy="560" r="44"/><circle cx="745" cy="610" r="48"/><circle cx="680" cy="640" r="42"/></g>
  <g fill="#6aa855"><circle cx="630" cy="578" r="18"/><circle cx="705" cy="548" r="18"/><circle cx="752" cy="598" r="18"/><circle cx="682" cy="630" r="16"/></g>
</svg>`;

const BROCCOLI = { id: 5, name: 'Broccoli, steamed', values: { kcal: 34, sugar: 1.5, protein: 3 } };

async function save(page: Page, name: string): Promise<void> {
  await expect(page.getByRole('link', { name: 'Jost home' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
  await sharp(await page.screenshot())
    .webp({ quality: 82 })
    .toFile(join(workspace, 'apps/site/public/images', name));
}

test.beforeEach(async ({ page }) => {
  // The real header, as built; the tests' fixture leaves it out
  await page.route('**/components/header/*', route =>
    route.fulfill({ path: join(workspace, 'dist/components/header/browser', new URL(route.request().url()).pathname.split('/').at(-1) ?? '') }),
  );
  const plate = await sharp(Buffer.from(PLATE)).png().toBuffer();
  await page.route('**/api/meals/*/photo*', route => route.fulfill({ contentType: 'image/png', body: plate }));
});

test('checking what a model suggests', async ({ page, mealsApi }) => {
  const foods = (rice: number, salmon: number, broccoli: number) => [
    { name: 'rice, cooked', grams: rice, food: RICE, alternatives: [] },
    { name: 'salmon, steamed', grams: salmon, food: SALMON, alternatives: [] },
    { name: 'broccoli, steamed', grams: broccoli, food: BROCCOLI, alternatives: [] },
  ];
  const id = '00000000-0000-4000-8000-000000000001';
  mealsApi.estimates = [estimate('hosted', foods(180, 140, 90)), estimate('ollama', foods(220, 150, 120))];
  mealsApi.meals = [
    {
      id,
      eatenAt: '2026-03-10T11:30:00.000Z',
      eatenOn: '2026-03-10',
      hint: null,
      status: 'suggested',
      weighed: false,
      items: [],
      estimates: mealsApi.estimates,
      version: 0,
      canEdit: true,
    },
  ];
  await page.goto('/?date=2026-03-10');
  await page.locator(`a[href*="${id}"]`).first().click();
  await expect(page.getByRole('group', { name: 'Weight of Rice, cooked' })).toBeVisible();
  await save(page, 'meals-check.webp');
});

test('the models compared', async ({ page, mealsApi }) => {
  const how = { promptVersion: '1', photoEdge: 640, status: 'done' } as const;
  // Sample numbers: the page says so beside the picture
  const meal = (day: number, kcal: number, hosted: number, local: number): MeasuredMealDto => ({
    id: `00000000-0000-4000-8000-0000000000${day}`,
    eatenOn: `2026-03-${day}`,
    kcal,
    sugar: 6,
    estimates: [
      { ...how, estimator: 'hosted', model: 'claude-opus-5-6', kcal: hosted, sugar: 7, costUsd: 0.013, durationMs: 6000 },
      { ...how, estimator: 'ollama', model: 'qwen3-vl:4b-instruct', kcal: local, sugar: 4, costUsd: null, durationMs: 140_000 },
    ],
  });
  mealsApi.measurements = [meal(14, 520, 565, 640), meal(13, 700, 655, 590), meal(12, 430, 470, 555), meal(11, 610, 590, 730)];
  await page.goto('/models');
  await expect(page.getByRole('region', { name: 'Over all meals' })).toBeVisible();
  await save(page, 'meals-models.webp');
});

test('a month', async ({ page, mealsApi }) => {
  mealsApi.day = date => {
    const number = Number(date.slice(8));
    return {
      date,
      goalKcal: 2000,
      checked: 3,
      open: 0,
      totals: sumNutrients([{ grams: 1200 + ((number * 137) % 500), values: RICE.values }]),
    };
  };
  await page.goto('/history?view=month&date=2026-03-10');
  await expect(page.getByRole('heading', { name: 'March 2026' })).toBeVisible();
  await save(page, 'meals-history.webp');
});
