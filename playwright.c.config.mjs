import { defineConfig } from './frontend/node_modules/@playwright/test/index.mjs';
import original from './frontend/playwright.config.js';

export default defineConfig({
  ...original,
  testDir: './frontend/tests',
  outputDir: './build/test-results',
});
