import { expect, test as base } from '@playwright/test';
import { ARCHITECTURE_OVERVIEW, ARCHITECTURE_TOPICS, PRODUCTS } from '@jost/site/content';

const PAGES = [
  '/',
  '/products',
  ...PRODUCTS.map(product => `/products/${product.id}`),
  ...ARCHITECTURE_TOPICS.map(topic => `/architecture/${topic.id}`),
  '/about',
];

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

  test('sends addresses that moved or have no page of their own to the architecture', async ({ request }) => {
    // The platform was a product before its parts got pages; the other is what is left when a topic is cut off
    for (const address of ['/products/platform', '/products/platform/', '/architecture', '/architecture/']) {
      const response = await request.get(address, { maxRedirects: 0 });
      expect(response.status(), address).toBe(301);
      expect(response.headers()['location'], address).toBe('/products');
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

  test('shows a part of the architecture with its diagram', async ({ page }) => {
    await page.goto('/products');
    await page.getByRole('main').getByRole('link', { name: 'Permissions as relations' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Permissions as relations' })).toBeVisible();
    await expect(page.getByRole('img', { name: /Mia is a learner/ })).toBeVisible();
  });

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

// SVG text neither wraps nor pushes anything aside: too long, it runs over the
// edge. Measured here and not in a unit test, because only the built site has its font
test('keeps every word of the diagrams inside its box and off the others', async ({ page }) => {
  const diagrams = [
    { address: '/products', diagram: ARCHITECTURE_OVERVIEW },
    ...ARCHITECTURE_TOPICS.map(({ id, diagram }) => ({ address: `/architecture/${id}`, diagram })),
  ];
  for (const { address, diagram } of diagrams) {
    await page.goto(address);
    const result = await page.getByRole('img', { name: diagram.alt }).evaluate(async element => {
      await document.fonts.ready;
      const svg = element as unknown as SVGSVGElement;
      const problems: string[] = [];
      const inside = (what: SVGGraphicsElement, frame: DOMRect, space: number) => {
        const box = what.getBBox();
        const fits =
          box.x >= frame.x + space && box.x + box.width <= frame.x + frame.width - space && box.y >= frame.y && box.y + box.height <= frame.y + frame.height;
        if (!fits) problems.push(`${what.textContent || what.tagName} runs over the edge`);
      };
      const rects = [...svg.querySelectorAll('rect')];
      const texts = [...svg.querySelectorAll('g text')];
      const labels = [...svg.querySelectorAll<SVGTextElement>('.label')];
      for (const rect of rects) inside(rect, svg.viewBox.baseVal, 0);
      for (const text of texts) inside(text as SVGTextElement, (text.closest('g')?.querySelector('rect') as SVGRectElement).getBBox(), 3);
      for (const label of labels) {
        inside(label, svg.viewBox.baseVal, 0);
        const { x, y, width, height } = label.getBBox();
        const hit = rects.map(rect => rect.getBBox()).some(box => x < box.x + box.width && box.x < x + width && y < box.y + box.height && box.y < y + height);
        if (hit) problems.push(`${label.textContent} lies on a box`);
      }
      const font = [...document.fonts].some(({ family, status }) => family.includes('Roboto') && status === 'loaded');
      return { problems, font, boxes: rects.length, texts: texts.length, labels: labels.length };
    });

    expect(result.font, 'measured in the font of the site').toBe(true);
    expect([result.boxes, result.labels], address).toEqual([diagram.boxes.length, diagram.labels?.length ?? 0]);
    expect(result.texts, address).toBeGreaterThanOrEqual(diagram.boxes.length);
    expect(result.problems, address).toEqual([]);
  }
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
