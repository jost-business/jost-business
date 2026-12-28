import { defineConfig, devices } from '@playwright/test';
import { nxE2EPreset } from '@nx/playwright/preset';

// Unlike the other apps, the tests look at the built site, served the way its
// container does (site:serve-static): what matters here is the HTML that was
// written, and the dev server does not write any (ADR 0020).
const port = 4314;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  ...nxE2EPreset(import.meta.dirname, { testDir: './src' }),
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  webServer: {
    command: 'npx nx run site:serve-static',
    url: baseURL,
    reuseExistingServer: !process.env['CI'],
    cwd: '../..',
    timeout: 180_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
