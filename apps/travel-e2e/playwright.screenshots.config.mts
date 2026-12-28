import { defineConfig } from '@playwright/test';
import base from './playwright.config.mts';

// Pictures of the app for the public site (ADR 0020), taken from the sample
// data of the tests: `npx nx run travel-e2e:screenshots`. Not a test run, so
// the file is not called playwright.config, which Nx would take for one.
export default defineConfig({
  ...base,
  testDir: './screenshots',
  testMatch: '*.shots.ts',
  outputDir: '../../dist/.playwright/apps/travel-e2e/screenshots',
  reporter: 'list',
  use: { ...base.use, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.25, reducedMotion: 'reduce' },
  projects: [{ name: 'chromium' }],
});
