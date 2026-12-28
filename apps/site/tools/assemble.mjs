// Turns the prerendered build into the folder a plain file server can serve:
// the "not found" page goes where the server looks for it, and the sitemap
// lists exactly the pages that were built. Run by `nx run site:assemble`.
import { cpSync, globSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ORIGIN = 'https://jost.business';
const dist = resolve(import.meta.dirname, '../../../dist');
const from = join(dist, 'apps/site/browser');
const to = join(dist, 'site-static');

rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
renameSync(join(to, '404/index.html'), join(to, '404.html'));
rmSync(join(to, '404'), { recursive: true });
// The empty page for rendering in the browser only: every address has its own page here
rmSync(join(to, 'index.csr.html'), { force: true });

const files = globSync('**/index.html', { cwd: to });

// An error while a page renders is only logged by the Angular build, which
// still succeeds and writes the broken page. So look at what was written.
const required = [/<h1[^>]*>[^<]*\w/, /<h2[^>]*>[^<]*\w/, /<\/footer>/, /rel="canonical"/, /name="description"/, /property="og:image"/];
const broken = files.flatMap(file => {
  const html = readFileSync(join(to, file), 'utf8');
  const missing = required.filter(part => !part.test(html));
  return missing.length > 0 ? [`${file} lacks ${missing.join(', ')}`] : [];
});
if (broken.length > 0) {
  rmSync(to, { recursive: true });
  console.error(`Prerendering failed, see the errors of site:build:\n${broken.join('\n')}`);
  process.exit(1);
}

const addresses = files
  .map(file => dirname(file).replaceAll('\\', '/'))
  .map(path => (path === '.' ? '/' : `/${path}`))
  .sort();
const urls = addresses.map(address => `  <url><loc>${ORIGIN}${address}</loc></url>`).join('\n');
writeFileSync(
  join(to, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
);
console.log(`dist/site-static: ${addresses.length} pages (${addresses.join(', ')}) and 404.html`);
