import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import { assertLocalQaDatabase } from './qa-environment';
process.loadEnvFile();
const config = JSON.parse(await readFile('.local/qa-run3.json', 'utf8')) as { databaseUrl: string };
process.env.DATABASE_URL = config.databaseUrl;
assertLocalQaDatabase();
if (new URL(config.databaseUrl).port !== '15433') throw new Error('Run 5 exige QA isolado 15433.');
process.env.APP_URL = 'http://127.0.0.1:3001';
process.env.SESSION_SECURE = 'false';
process.env.PLAYWRIGHT_BROWSERS_PATH = '.local/playwright';
const mode = process.env.QA_RUN5_MODE || 'production';
process.env.QA_ARTIFACTS_DIR = `artifacts/qa-login-run5/${mode}`;
const command = process.argv[2];
const args =
  command === 'dev'
    ? ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', '3001']
    : command === 'start'
      ? ['scripts/start.mjs']
      : command === 'http'
        ? ['node_modules/tsx/dist/cli.mjs', '--test', 'tests/integration/*.test.ts']
        : command === 'e2e'
          ? ['node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(3)]
          : null;
if (!args) throw new Error('Use dev, start, http ou e2e.');
if (command === 'http' || command === 'e2e') {
  const deadline = Date.now() + 30000;
  for (;;) {
    try {
      const response = await fetch('http://127.0.0.1:3001/api/ready', {
        signal: AbortSignal.timeout(3000),
      });
      if (response.ok) break;
    } catch {}
    if (Date.now() >= deadline)
      throw new Error('Aplicação QA indisponível em 3001; testes não iniciados.');
    await setTimeout(300);
  }
}
const child = spawn(process.execPath, args, { stdio: 'inherit', env: process.env });
child.once('exit', (code) => {
  process.exitCode = code ?? 1;
});
