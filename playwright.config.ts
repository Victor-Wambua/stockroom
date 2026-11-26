import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:4251/stockroom/';
const live = !!process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  timeout: 60_000,
  use: {
    baseURL,
    acceptDownloads: true,
    trace: 'retain-on-failure',
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
    ...devices['Pixel 7'],
    // Pixel 7 is a Chromium phone profile; keep the default browser.
    defaultBrowserType: 'chromium',
  },
  webServer: live
    ? undefined
    : {
        command: 'npm run build:pages && npm run preview',
        url: 'http://localhost:4251/stockroom/',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
