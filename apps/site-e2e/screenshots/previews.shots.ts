import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Page, test } from '@playwright/test';
import { ARCHITECTURE_TOPICS, PRODUCTS, PROFILE } from '@jost/site/content';
import sharp from 'sharp';

const workspace = resolve(import.meta.dirname, '../../..');
const site = join(workspace, 'apps/site/public');
mkdirSync(join(site, 'previews'), { recursive: true });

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

interface Preview {
  id: string;
  heading: string;
  text: string;
  /** A screenshot in apps/site/public. */
  image?: string;
  /** A page of the built site, whose diagram is shown. */
  diagramOn?: string;
}

const previews: Preview[] = [
  { id: 'home', heading: PROFILE.role, text: PROFILE.claim },
  { id: 'products', heading: 'Architecture and products', text: 'Built, running, explained', diagramOn: '/products' },
  { id: 'about', heading: `About ${PROFILE.name}`, text: PROFILE.role },
  ...PRODUCTS.map(product => ({ id: product.id, heading: product.name, text: product.tagline, image: product.screenshots[0].src })),
  ...ARCHITECTURE_TOPICS.map(topic => ({ id: topic.id, heading: topic.name, text: topic.tagline, diagramOn: `/architecture/${topic.id}` })),
];

async function pictureOf(page: Page, { image, diagramOn }: Preview): Promise<string | undefined> {
  if (image) {
    const file = join(site, image);
    if (!existsSync(file)) throw new Error(`${file} is missing: take the screenshots first (learn-e2e, meals-e2e and travel-e2e)`);
    return embed(file, 'image/webp');
  }
  if (!diagramOn) return undefined;
  await page.goto(diagramOn);
  await page.evaluate(() => document.fonts.ready);
  // Round corners would bring the light page along; the preview rounds them itself
  await page.addStyleTag({ content: 'jost-diagram svg { border-radius: 0 !important; }' });
  const picture = await page.locator('jost-diagram svg').screenshot();
  // Its edge may lie between two pixels and be light too: clip-path below cuts it off
  return `data:image/png;base64,${picture.toString('base64')}`;
}

for (const preview of previews) {
  test(`the preview of ${preview.id}`, async ({ page }) => {
    const image = await pictureOf(page, preview);
    const picture = await draw(
      page,
      1200,
      630,
      `
      body { display: grid; grid-template-columns: 1fr ${image ? '480px' : ''}; gap: 56px; align-items: center; padding: 0 0 0 72px; overflow: hidden; }
      p { color: #d4b062; font-size: 24px; font-weight: 700; letter-spacing: 0.14em; }
      h1 { margin: 22px 0; font-size: ${image ? 62 : 88}px; line-height: 1.05; }
      h2 { max-width: 22em; padding-right: 24px; font-size: ${image ? 28 : 32}px; font-weight: 400; line-height: 1.4; }
      img { width: 100%; height: 630px; object-fit: cover; object-position: top left; }
      img.diagram { justify-self: center; width: auto; max-width: 440px; height: auto; max-height: 580px; margin-right: 28px; clip-path: inset(2px round 14px); }
    `,
      `<div><p>JOST.BUSINESS</p><h1>${preview.heading}</h1><h2>${preview.text}</h2></div>${image ? `<img class="${preview.diagramOn ? 'diagram' : ''}" src="${image}">` : ''}`,
    );
    await sharp(picture)
      // No palette: it leaves blotches in the gradient
      .png({ compressionLevel: 9 })
      .toFile(join(site, 'previews', `${preview.id}.png`));
  });
}
