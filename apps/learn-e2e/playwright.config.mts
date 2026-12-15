import { defineConfig, devices } from '@playwright/test';
import { nxE2EPreset } from '@nx/playwright/preset';

// The port learn:serve listens on (its project.json). It binds to 127.0.0.1, not
// localhost: Node may resolve localhost to ::1, where nothing listens.
const port = 4311;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  ...nxE2EPreset(import.meta.dirname, { testDir: './src' }),
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  // Locally a dev server you already run on this port is reused; on CI Playwright starts it
  webServer: {
    command: 'npx nx run learn:serve',
    url: baseURL,
    reuseExistingServer: !process.env['CI'],
    cwd: '../..',
    timeout: 120_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
