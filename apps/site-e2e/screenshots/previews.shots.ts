import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Page, test } from '@playwright/test';
import { PRODUCTS, PROFILE } from '@jost/site/content';
import sharp from 'sharp';

const workspace = resolve(import.meta.dirname, '../../..');
const site = join(workspace, 'apps/site/public');
mkdirSync(join(site, 'previews'), { recursive: true });
mkdirSync(join(site, 'images'), { recursive: true });

const embed = (file: string, type: string) => `data:${type};base64,${readFileSync(file).toString('base64')}`;
const font = (weight: number) =>
  `@font-face { font-family: Roboto; font-weight: ${weight}; src: url(${embed(join(workspace, `node_modules/@fontsource/roboto/files/roboto-latin-${weight}-normal.woff2`), 'font/woff2')}); }`;

// The palette of libs/shared/src/styles/theme.scss; a picture cannot use its variables
const STYLE = `
  ${font(400)} ${font(500)} ${font(700)}
  * { box-sizing: border-box; margin: 0; }
  body { height: 100vh; font-family: Roboto; color: #f4ecd8; background: radial-gradient(circle at 82% 10%, #3d4a30, transparent 40%), linear-gradient(118deg, #13201b, #1f3a30); }
`;

async function draw(page: Page, width: number, height: number, style: string, body: string): Promise<Buffer> {
  await page.setViewportSize({ width, height });
  await page.setContent(`<style>${STYLE}${style}</style>${body}`);
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot();
}

const previews: { id: string; heading: string; text: string; image?: string }[] = [
  { id: 'home', heading: PROFILE.role, text: PROFILE.claim },
  { id: 'products', heading: 'Products', text: 'Built, running, explained', image: PRODUCTS[0].screenshots[0].src },
  { id: 'about', heading: `About ${PROFILE.name}`, text: PROFILE.role },
  ...PRODUCTS.map(product => ({ id: product.id, heading: product.name, text: product.tagline, image: product.screenshots[0].src })),
];

// Drawn first: the platform's preview shows it
test('the diagram of the platform', async ({ page }) => {
  const box = (title: string, text: string, kind = '') => `<div class="box ${kind}"><b>${title}</b><span>${text}</span></div>`;
  const picture = await draw(
    page,
    1600,
    1000,
    `
    body { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 26px; }
    .row { display: flex; gap: 22px; }
    .box { display: grid; gap: 8px; width: 250px; padding: 24px; border: 2px solid #6e6a45; border-radius: 14px; background: #1a2d26; text-align: center; }
    .wide { width: 1066px; border-color: #d4b062; }
    .half { width: 522px; }
    b { font-size: 27px; } span { color: #a9bfae; font-size: 20px; line-height: 1.35; }
    i { width: 2px; height: 34px; background: #d4b062; }
  `,
    `
    ${box('Browser', 'computer or phone')}<i></i>
    ${box('nginx', 'one domain, HTTPS, a path for every app', 'wide')}<i></i>
    <div class="row">
      ${box('Public site', 'prerendered HTML')}${box('Learn', 'installable, offline')}${box('Travel', 'trips and maps')}${box('Admin', 'accounts')}
    </div>
    ${box('Shared header', 'a web component the apps load at runtime', 'wide')}<i></i>
    <div class="row">${box('API', 'Fastify, one login, one place that decides', 'half')}${box('Database', 'PostgreSQL', 'half')}</div>
  `,
  );
  await sharp(picture).webp({ quality: 88 }).toFile(join(site, 'images/platform.webp'));
});

for (const preview of previews) {
  test(`the preview of ${preview.id}`, async ({ page }) => {
    const image = preview.image ? join(site, preview.image) : undefined;
    if (image && !existsSync(image)) throw new Error(`${image} is missing: take the screenshots first (learn-e2e and travel-e2e)`);
    const picture = await draw(
      page,
      1200,
      630,
      `
      body { display: grid; grid-template-columns: 1fr ${image ? '480px' : ''}; gap: 56px; align-items: center; padding: 0 0 0 72px; overflow: hidden; }
      p { color: #d4b062; font-size: 24px; font-weight: 700; letter-spacing: 0.14em; }
      h1 { margin: 22px 0; font-size: ${image ? 68 : 88}px; line-height: 1.05; }
      h2 { max-width: 22em; padding-right: 24px; font-size: 32px; font-weight: 400; line-height: 1.4; }
      img { width: 100%; height: 630px; object-fit: ${preview.id === 'platform' ? 'contain' : 'cover'}; object-position: ${preview.id === 'platform' ? 'center' : 'top left'}; }
    `,
      `<div><p>JOST.BUSINESS</p><h1>${preview.heading}</h1><h2>${preview.text}</h2></div>${image ? `<img src="${embed(image, 'image/webp')}">` : ''}`,
    );
    await sharp(picture)
      // No palette: it leaves blotches in the gradient
      .png({ compressionLevel: 9 })
      .toFile(join(site, 'previews', `${preview.id}.png`));
  });
}
