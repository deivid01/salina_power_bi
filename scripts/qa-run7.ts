import { readFile, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { Client } from 'pg';
import { assertLocalQaDatabase } from './qa-environment';
process.loadEnvFile();
const originalUrl = process.env.DATABASE_URL;
const config = JSON.parse(await readFile('.local/qa-run3.json', 'utf8')) as { databaseUrl: string };
process.env.DATABASE_URL = config.databaseUrl;
assertLocalQaDatabase();
if (new URL(config.databaseUrl).port !== '15433') throw new Error('Run 7 exige QA isolado 15433.');
// A 3001 pertence ao npm run dev, ligado ao banco local. O QA grava dados e usa porta própria.
const port = process.env.QA_PORT ?? '3002';
if (port === '3001') throw new Error('A porta 3001 é do ambiente local. Use outra em QA_PORT.');
Object.assign(process.env, {
  APP_URL: `http://127.0.0.1:${port}`,
  QA_BASE_URL: `http://127.0.0.1:${port}`,
  SESSION_SECURE: 'false',
  HOSTNAME: '127.0.0.1',
  PORT: port,
  PLAYWRIGHT_BROWSERS_PATH: '.local/playwright',
  QA_ARTIFACTS_DIR: 'artifacts/qa-run7/' + (process.env.QA_MODE ?? 'final'),
});
const command = process.argv[2];
await mkdir(process.env.QA_ARTIFACTS_DIR!, { recursive: true });
if (command === 'copy-readings') {
  const url = new URL(originalUrl!);
  if (url.hostname !== '127.0.0.1' || url.port !== '15432')
    throw new Error('Origem local exigida.');
  const source = new Client({ connectionString: originalUrl });
  const target = new Client({ connectionString: config.databaseUrl });
  await source.connect();
  await target.connect();
  try {
    await source.query('BEGIN READ ONLY');
    await target.query('BEGIN');
    for (const table of ['Store', 'Section', 'SalesDaily', 'SyncCoverage']) {
      const { rows } = await source.query(`SELECT * FROM "${table}"`);
      for (const row of rows) {
        const keys = Object.keys(row),
          pk =
            table === 'SalesDaily'
              ? ['date', 'storeId', 'sectionId']
              : table === 'SyncCoverage'
                ? ['date', 'storeId']
                : ['id'];
        await target.query(
          `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) ON CONFLICT (${pk.map((k) => `"${k}"`).join(',')}) DO UPDATE SET ${keys
            .filter((k) => !pk.includes(k))
            .map((k) => `"${k}"=EXCLUDED."${k}"`)
            .join(',')}`,
          keys.map((k) => row[k]),
        );
      }
      console.log(`${table}: ${rows.length} leituras reais copiadas para QA.`);
    }
    await target.query(
      `INSERT INTO "Setting"(key,value,"updatedAt") VALUES ('sync','{"enabled":false,"intervalMinutes":5}',CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,"updatedAt"=CURRENT_TIMESTAMP`,
    );
    await target.query('COMMIT');
    await source.query('COMMIT');
  } catch (e) {
    await target.query('ROLLBACK');
    throw e;
  } finally {
    await source.end();
    await target.end();
  }
} else {
  const args =
    command === 'migrate'
      ? ['node_modules/prisma/build/index.js', 'migrate', 'deploy']
      : command === 'start'
        ? ['.next/standalone/server.js']
        : command === 'worker'
          ? ['--import', 'tsx', 'scripts/worker.ts', ...process.argv.slice(3)]
          : command === 'http'
            ? ['--import', 'tsx', '--test', 'tests/integration/*.test.ts']
            : command === 'e2e'
              ? ['node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(3)]
              : command === 'schema'
                ? [
                    'node_modules/prisma/build/index.js',
                    'migrate',
                    'diff',
                    '--from-config-datasource',
                    '--to-schema',
                    'prisma/schema.prisma',
                    '--exit-code',
                  ]
                : null;
  if (!args) throw new Error('Use copy-readings, migrate, start, worker, http, e2e ou schema.');
  const child = spawn(process.execPath, args, { stdio: 'inherit', env: process.env });
  child.once('exit', (code) => {
    process.exitCode = code ?? 1;
  });
}
