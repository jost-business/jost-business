import { defineConfig } from 'vitest/config';
import { join } from 'node:path';

/**
 * The API's tests run in Node, not in a browser like the Angular ones. Route
 * tests need Postgres (DATABASE_URL; each test file creates and drops its own
 * database) and ffmpeg.
 */
export default defineConfig({
  root: import.meta.dirname,
  cacheDir: join(import.meta.dirname, '../../node_modules/.vite/apps/api'),
  resolve: { tsconfigPaths: true },
  test: {
    name: 'api',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    reporters: ['default'],
    // ffmpeg and a fresh database take longer than the default 5 s
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
