import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    ...(process.env.HARBORSHIFT_BROWSER_CHANNEL ? { channel: process.env.HARBORSHIFT_BROWSER_CHANNEL } : {}),
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: process.platform === 'win32' ? 'build\\harborshift.exe 5173' : './build/harborshift 5173',
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    url: 'http://127.0.0.1:5173/health',
    reuseExistingServer: false,
  },
});
