import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: './tests/e2e/setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60000,
  expect: { timeout: 10000 },
  outputDir: `${process.env.QA_ARTIFACTS_DIR || 'artifacts/qa-visual-run3'}/test-results`,
  reporter: [
    ['list'],
    [
      'json',
      {
        outputFile: `${process.env.QA_ARTIFACTS_DIR || 'artifacts/qa-visual-run3'}/playwright-results.json`,
      },
    ],
  ],
  use: {
    baseURL: process.env.QA_BASE_URL || 'http://127.0.0.1:3002',
    browserName: 'chromium',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: '1920x1080', use: { viewport: { width: 1920, height: 1080 } } },
    { name: '1366x768', use: { viewport: { width: 1366, height: 768 } } },
    {
      name: '820x1180',
      testMatch: /(run9|redesign|user-admin|charts|sales-refresh|monitor)\.spec\.ts/,
      use: { viewport: { width: 820, height: 1180 } },
    },
    {
      name: '390x844',
      use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ],
});
