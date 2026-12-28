import { expect, test, TRIPS } from './fixtures';

test.describe('travel app', () => {
  test('opens a completed trip from the dashboard in the gallery and comes back', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('row', { name: /Casablanca.*in 31 days/ })).toBeVisible();

    await page.getByRole('row', { name: /Alanya/ }).click();

    // The gallery opens with the trip's filter already set
    await expect(page).toHaveURL(/\/gallery\?trip=2025-10-turkey$/);
    await expect(page.getByRole('button', { name: 'Alanya October 2025' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'Alanya, Turkey' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Open photo/ })).toHaveCount(3);

    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('filters the gallery by trip, with the filter in the URL', async ({ page }) => {
    await page.goto('/gallery');

    // Only trips with photos get a filter; "All" groups the photos by trip
    const filters = page.getByRole('group', { name: 'Show photos of' }).getByRole('button');
    await expect(filters).toHaveText(['All', 'Alanya October 2025']);
    await expect(page.getByRole('heading', { name: 'Alanya October 2025' })).toBeVisible();

    await filters.filter({ hasText: 'Alanya' }).click();
    await expect(page).toHaveURL(/\/gallery\?trip=2025-10-turkey$/);
    await expect(page.getByRole('heading', { name: 'Alanya, Turkey' })).toBeVisible();

    await filters.filter({ hasText: 'All' }).click();
    await expect(page).toHaveURL(/\/gallery$/);
  });

  test('filters the dashboard', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.getByRole('row', { name: /Casablanca/ })).toBeVisible();

    await page.getByRole('button', { name: 'Completed' }).click();

    await expect(page.getByRole('row', { name: /Casablanca/ })).toBeHidden();
    await expect(page.getByRole('row', { name: /Lima/ })).toBeVisible();
  });

  test('sends an old trip link to the gallery, with the route of a road trip above the photos', async ({ page }) => {
    await page.route('**/api/trips', route =>
      route.fulfill({ json: TRIPS.map(trip => (trip.id === '2025-10-turkey' ? { ...trip, routeMap: 'route-1.webp' } : trip)) }),
    );
    // A landscape picture with a line on it, like a map with the route
    await page.route('**/api/photos/2025-10-turkey/route-1.webp', route =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#cfe3d6"/><path d="M150 700 C 500 200, 900 800, 1450 250" stroke="#ff765f" stroke-width="14" fill="none"/></svg>',
      }),
    );
    await page.goto('/trip/2025-10-turkey');

    await expect(page).toHaveURL(/\/gallery\?trip=2025-10-turkey$/);
    await expect(page.getByRole('heading', { name: 'Alanya, Turkey' })).toBeVisible();
    await expect(page.getByText('Road Trip')).toBeVisible();
    await expect(page.getByRole('button', { name: /Open photo/ })).toHaveCount(3);

    await page.getByRole('button', { name: 'Show the route map larger' }).click();
    await expect(page.getByRole('dialog', { name: 'Route map' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Route map' })).toBeHidden();
  });

  test('has no route for a trip that is not a road trip', async ({ page }) => {
    await page.goto('/gallery?trip=2025-10-turkey');

    await expect(page.getByRole('heading', { name: 'Alanya, Turkey' })).toBeVisible();
    await expect(page.getByText('Road Trip')).toBeHidden();
  });

  test('says so for a trip that does not exist', async ({ page }) => {
    await page.goto('/trip/nowhere');

    await expect(page.getByText('Trip not found.')).toBeVisible();
  });
});

test.describe('when the API fails once', () => {
  test.use({
    // eslint-disable-next-line no-empty-pattern -- Playwright fixture with no dependencies
    tripsApi: async ({}, use) => {
      let calls = 0;
      await use(route => (++calls === 1 ? route.fulfill({ status: 503, body: 'down' }) : route.fulfill({ json: TRIPS })));
    },
  });

  test('offers a retry that recovers', async ({ page }) => {
    await page.goto('/dashboard');
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('The trips could not be loaded.');

    await page.getByRole('button', { name: 'Try again' }).click();

    await expect(page.getByRole('row', { name: /Lima/ })).toBeVisible();
    await expect(alert).toBeHidden();
  });
});

// Linked from the public product page (ADR 0020), so visitors open them first
for (const { address, title, regions, country } of [
  {
    address: '/visa-free',
    title: 'Visa-Free Countries',
    regions: ['Africa', 'Asia', 'Oceania', 'Americas'],
    country: 'Syria (visa-free in theory, but not advisable in practice)',
  },
  { address: '/e-visa', title: 'E-Visa Countries', regions: ['Europe', 'Asia', 'Africa', 'Oceania', 'Americas'], country: 'South Africa' },
]) {
  test(`shows visitors ${address} in English`, async ({ page }) => {
    // The maps' tiles and markers come from public servers
    await page.route(/openstreetmap\.org|unpkg\.com/, route => route.abort());
    await page.goto(address);

    await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3 })).toHaveText(regions);
    await expect(page.getByRole('columnheader')).toHaveText(regions.map(() => 'Country'));
    await expect(page.getByRole('cell', { name: country })).toBeVisible();
  });
}
