import { expect, test as base } from '@playwright/test';
import { PRODUCTS } from '@jost/site/content';

const PAGES = ['/', '/products', ...PRODUCTS.map(product => `/products/${product.id}`), '/about'];

/** Stands in for the site header, which is an app of its own: its plain links, in the light DOM like the real one. */
const HEADER = `
  customElements.define('jost-header', class extends HTMLElement {
    connectedCallback() {
      this.innerHTML = '<nav aria-label="Header"><a href="/products">Products</a><a href="/travel/">Travel</a></nav>';
    }
  });
`;

const test = base.extend({
  page: async ({ page }, use) => {
    await page.route('**/components/header/**', route => route.fulfill({ contentType: 'text/javascript', body: HEADER }));
    await use(page);
  },
});

test.describe('the HTML as delivered, before any JavaScript', () => {
  test('has its own title, description and preview on every page', async ({ request }) => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();

    for (const address of PAGES) {
      const response = await request.get(address);
      expect(response.status(), address).toBe(200);
      const html = await response.text();
      const content = (name: string) => new RegExp(`<meta (?:name|property)="${name}" content="([^"]+)"`).exec(html)?.[1] ?? '';

      titles.add(/<title>([^<]+)<\/title>/.exec(html)?.[1] ?? '');
      descriptions.add(content('description'));
      expect(html, address).toMatch(/<h1[^>]*>[^<]*\w/);
      expect(html, address).toContain(`<link rel="canonical" href="https://jost.business${address}">`);
      expect(content('og:url'), address).toBe(`https://jost.business${address}`);

      // The preview exists and is a PNG of the size it says
      const image = await request.get(new URL(content('og:image')).pathname);
      expect(image.status(), address).toBe(200);
      const png = await image.body();
      expect([png.toString('latin1', 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)], address).toEqual(['PNG', 1200, 630]);
    }

    expect(titles.size).toBe(PAGES.length);
    expect(descriptions.size).toBe(PAGES.length);
    expect(descriptions).not.toContain('');
  });

  test('answers an unknown address with a 404 that search engines leave out', async ({ request }) => {
    // Folders of files too: the server would list what is in them
    for (const address of ['/nothing-here', '/products/nothing-here', '/images/', '/previews/']) {
      const response = await request.get(address);
      expect(response.status(), address).toBe(404);
      const html = await response.text();
      expect(html).toContain('Page not found');
      expect(html).toContain('<meta name="robots" content="noindex">');
    }
  });

  // Most load only once scrolled to, so a wrong file name would go unnoticed
  test('has every screenshot of the products', async ({ request }) => {
    for (const { src } of PRODUCTS.flatMap(product => product.screenshots)) {
      const response = await request.get(src);
      expect(response.status(), src).toBe(200);
      expect(response.headers()['content-type'], src).toBe('image/webp');
    }
  });

  test('lists every page in the sitemap', async ({ request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();

    const listed = [...sitemap.matchAll(/<loc>https:\/\/jost\.business([^<]+)<\/loc>/g)].map(match => match[1]);
    expect(listed.sort()).toEqual([...PAGES].sort());
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('leads from the start page to a case study', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('main').getByRole('link', { name: 'See the products' }).click();
    await page.getByRole('link', { name: 'Learn', exact: true }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Learn' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Offline on purpose, not by accident' })).toBeVisible();
  });
});

test('takes over the delivered page without errors', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text());
  });
  page.on('pageerror', error => problems.push(error.message));

  for (const address of PAGES) {
    await page.goto(address);
    // Angular removes ngh once it has taken over an element
    await expect(page.locator('app-root[ngh]')).toHaveCount(0);
    await expect(page.locator('app-root')).toHaveCount(1);
  }

  expect(problems).toEqual([]);
});

test('opens its pages from the header without loading the site anew', async ({ page }) => {
  await page.goto('/about');
  await expect(page.locator('app-root[ngh]')).toHaveCount(0);
  await page.evaluate(() => Object.assign(window, { stayed: true }));

  await page.getByRole('navigation', { name: 'Header' }).getByRole('link', { name: 'Products' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Built, running, explained' })).toBeVisible();
  await expect(page).toHaveTitle('Products – Jost');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://jost.business/products');
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
  // The keyboard continues at the new page's start
  await expect(page.getByRole('main')).toBeFocused();
  expect(await page.evaluate(() => 'stayed' in window)).toBe(true);
});

test('goes back to the top when the header links to the page that is open', async ({ page }) => {
  await page.goto('/products');
  await expect(page.locator('app-root[ngh]')).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 300));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  // Not click(): it would scroll to the link, which is at the top in this stand-in
  await page.getByRole('navigation', { name: 'Header' }).getByRole('link', { name: 'Products' }).dispatchEvent('click');

  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('leaves links to the other apps to the browser', async ({ page }) => {
  await page.route('**/travel/', route => route.fulfill({ contentType: 'text/html', body: '<h1>The travel app</h1>' }));
  await page.goto('/');
  await expect(page.locator('app-root[ngh]')).toHaveCount(0);

  await page.getByRole('navigation', { name: 'Header' }).getByRole('link', { name: 'Travel' }).click();

  await expect(page.getByRole('heading', { name: 'The travel app' })).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('fits the width on every page', async ({ page }) => {
    for (const address of PAGES) {
      await page.goto(address);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), address).toBeLessThanOrEqual(360);
    }
  });
});
