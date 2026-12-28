import { defineConfig } from '@playwright/test';

// The previews for shared links, drawn from HTML: `npx nx run site-e2e:previews`.
// The built site is served for them, as those of the architecture show its diagrams.
const port = 4314;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './screenshots',
  testMatch: '*.shots.ts',
  outputDir: '../../dist/.playwright/apps/site-e2e/screenshots',
  reporter: 'list',
  use: { baseURL },
  webServer: {
    command: 'npx nx run site:serve-static',
    url: baseURL,
    reuseExistingServer: true,
    cwd: '../..',
    timeout: 180_000,
  },
  projects: [{ name: 'chromium' }],
});
