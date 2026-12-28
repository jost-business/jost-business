import { defineConfig } from '@playwright/test';

// The pictures the site needs besides screenshots: previews for shared links
// and the platform's diagram, drawn from HTML: `npx nx run site-e2e:previews`.
// They need no server.
export default defineConfig({
  testDir: './screenshots',
  testMatch: '*.shots.ts',
  outputDir: '../../dist/.playwright/apps/site-e2e/screenshots',
  reporter: 'list',
  projects: [{ name: 'chromium' }],
});
