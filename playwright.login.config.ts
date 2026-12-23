import { defineConfig } from '@playwright/test';
import base from './playwright.config';
export default defineConfig({
  ...base,
  testMatch: ['functional.spec.ts', 'regressions.spec.ts'],
  grep: /login inválido|administração:|expiração no servidor/,
  outputDir: '.local/qa-login/test-results',
  reporter: [['list'], ['json', { outputFile: '.local/qa-login/results.json' }]],
});
