import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Client } from 'pg';
import { readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { assertLocalQaDatabase } from './qa-environment';
try {
  process.loadEnvFile();
} catch {}
assertLocalQaDatabase();
const sourceUrl = new URL(process.env.DATABASE_URL!);
if (sourceUrl.pathname !== '/salina_bi')
  throw new Error('Execute a partir da base local salina_bi.');
const toolDir = process.env.PG_BIN_DIR || resolve('.local/pgtools/pgsql/bin');
async function run(args: string[], env: Partial<NodeJS.ProcessEnv> = {}) {
  await new Promise<void>((ok, fail) => {
    const child = spawn(process.execPath, args, {
      env: { ...process.env, PG_BIN_DIR: toolDir, ...env },
      stdio: 'pipe',
    });
    let diagnostic = '';
    child.stderr.on('data', (chunk) => {
      diagnostic += chunk;
    });
    child.on('error', fail);
    child.on('exit', (code) =>
      code === 0
        ? ok()
        : fail(
            new Error(
              `Ferramenta PostgreSQL retornou ${code}: ${diagnostic.replaceAll(decodeURIComponent(sourceUrl.password), '[REDACTED]')}`,
            ),
          ),
    );
  });
}
async function controls(client: Client) {
  const result: Record<string, unknown> = {};
  for (const table of [
    'User',
    'Session',
    'Store',
    'Section',
    'Target',
    'Expense',
    'PurchasePlan',
    'SalesDaily',
    'SyncRun',
    'SyncCoverage',
    'SyncCheckpoint',
    'Audit',
    'RateLimit',
    'Setting',
    '_prisma_migrations',
  ])
    result[table] = (
      await client.query(`SELECT COUNT(*)::text AS count FROM "${table}"`)
    ).rows[0].count;
  result.sales = (
    await client.query(
      'SELECT SUM(sales)::text AS amount, SUM("itemRows")::text AS items FROM "SalesDaily"',
    )
  ).rows[0];
  return result;
}
const source = new Client({ connectionString: sourceUrl.toString() });
await source.connect();
let restored: Client | undefined;
try {
  if ((await source.query("SELECT 1 FROM pg_database WHERE datname='salina_bi_test'")).rowCount)
    throw new Error(
      'salina_bi_test já existe; nenhuma alteração realizada. Use um banco de ensaio novo e vazio preparado pelo administrador.',
    );
  const beforeFiles = new Set(await readdir('backups').catch(() => []));
  await run(['scripts/database-ops.mjs', 'backup']);
  const dumpFiles = (await readdir('backups')).filter(
    (f) => f.endsWith('.dump') && !beforeFiles.has(f),
  );
  assert.equal(dumpFiles.length, 1);
  const file = resolve('backups', dumpFiles[0]);
  await run(['scripts/database-ops.mjs', 'verify', file]);
  const expected = await controls(source);
  // Somente a base de ensaio nominalmente autorizada, no cluster local exclusivo.
  await source.query('CREATE DATABASE salina_bi_test');
  const destination = new URL(sourceUrl);
  destination.pathname = '/salina_bi_test';
  await run(['scripts/database-ops.mjs', 'restore', file], {
    DATABASE_URL: destination.toString(),
    SALINA_RESTORE_ACK: 'RESTORE_DEDICATED_TEST_DATABASE',
  });
  restored = new Client({ connectionString: destination.toString() });
  await restored.connect();
  const actual = await controls(restored);
  assert.deepEqual(actual, expected);
  const check = {
    verifiedAt: new Date().toISOString(),
    toolVersion: '18.6',
    database: 'salina_bi_test',
    status: 'passed',
    backupFile: file,
    bytes: (await stat(file)).size,
    sha256: createHash('sha256')
      .update(await readFile(file))
      .digest('hex'),
    controls: actual,
  };
  await writeFile('data/private/backup-validation.json', JSON.stringify(check, null, 2));
  console.log(
    JSON.stringify({
      status: check.status,
      database: check.database,
      bytes: check.bytes,
      sha256: check.sha256,
      tablesVerified: Object.keys(actual).length - 1,
    }),
  );
} finally {
  if (restored) await restored.end();
  await source.end();
}
