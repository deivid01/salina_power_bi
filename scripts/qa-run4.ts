import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { Pool } from 'pg';
import { createHash } from 'node:crypto';
import { assertLocalQaDatabase } from './qa-environment';
process.loadEnvFile();
const config = JSON.parse(await readFile('.local/qa-run3.json', 'utf8')) as { databaseUrl: string };
process.env.DATABASE_URL = config.databaseUrl;
assertLocalQaDatabase();
if (new URL(config.databaseUrl).port !== '15433')
  throw new Error('Run 4 exige o cluster local de QA 15433.');
process.env.APP_URL = 'http://127.0.0.1:3001';
process.env.SESSION_SECURE = 'false';
process.env.PLAYWRIGHT_BROWSERS_PATH = '.local/playwright';
process.env.QA_ARTIFACTS_DIR = 'artifacts/qa-despesas-run4';
await mkdir(process.env.QA_ARTIFACTS_DIR, { recursive: true });
const command = process.argv[2];
const args =
  command === 'schema'
    ? [
        'node_modules/prisma/build/index.js',
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
        '--exit-code',
      ]
    : command === 'migrate'
      ? ['node_modules/prisma/build/index.js', 'migrate', 'deploy']
      : command === 'start'
        ? ['scripts/start.mjs']
        : command === 'http'
          ? ['node_modules/tsx/dist/cli.mjs', '--test', 'tests/integration/*.test.ts']
          : command === 'e2e'
            ? ['node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(3)]
            : null;
if (args) {
  const child = spawn(process.execPath, args, { stdio: 'inherit', env: process.env });
  const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
  process.exitCode = code ?? 1;
} else if (command === 'baseline' || command === 'preserve') {
  const pool = new Pool({ connectionString: config.databaseUrl, max: 1 });
  try {
    const names = await pool.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
    );
    if (command === 'baseline') {
      const baseline: Record<string, { columns: string[]; rows: { hash: string }[] }> = {};
      for (const { tablename } of names.rows) {
        if (['User', 'Session', 'RateLimit', '_prisma_migrations'].includes(tablename)) continue;
        const rows = await pool.query(`SELECT * FROM "${tablename.replaceAll('"', '""')}"`);
        baseline[tablename] = {
          columns: rows.fields.map((f) => f.name),
          rows: rows.rows.map((row) => ({
            hash: createHash('sha256').update(JSON.stringify(row)).digest('hex'),
          })),
        };
      }
      await writeFile('.local/qa-run4-baseline.json', JSON.stringify(baseline));
      console.log('Snapshot privado dos registros preexistentes de QA gravado.');
    } else {
      const baseline = JSON.parse(await readFile('.local/qa-run4-baseline.json', 'utf8')) as Record<
        string,
        { columns: string[]; rows: { hash: string }[] }
      >;
      const results = [];
      for (const [table, before] of Object.entries(baseline)) {
        if (['User', 'Session', 'RateLimit', '_prisma_migrations'].includes(table)) continue;
        const result = await pool.query(
          `SELECT ${before.columns.map((c) => `"${c}"`).join(',')} FROM "${table}"`,
        );
        const hashes = new Set(
          result.rows.map((row) => createHash('sha256').update(JSON.stringify(row)).digest('hex')),
        );
        results.push({
          table,
          previousRows: before.rows.length,
          preserved: before.rows.every((r) => hashes.has(r.hash)),
        });
      }
      await writeFile(
        'artifacts/qa-despesas-run4/qa-preservation.json',
        JSON.stringify(results, null, 2),
      );
      if (results.some((r) => !r.preserved))
        throw new Error('Registro preexistente de QA foi alterado.');
      console.log('Registros preexistentes de QA preservados.');
    }
  } finally {
    await pool.end();
  }
} else if (command === 'cleanup') {
  const { db } = await import('../src/server/db');
  const ids = (
    await db.recurringExpenseRevision.findMany({
      where: { data: { path: ['costCenter'], equals: 'QA RUN4' } },
      select: { recurrenceId: true },
    })
  ).map((r) => r.recurrenceId);
  await db.$transaction(async (tx) => {
    const expenses = await tx.expense.findMany({
      where: { OR: [{ costCenter: 'QA RUN4' }, { recurrenceId: { in: ids } }] },
      select: { id: true },
    });
    await tx.expenseAllocation.deleteMany({
      where: { expenseId: { in: expenses.map((e) => e.id) } },
    });
    await tx.expense.deleteMany({ where: { id: { in: expenses.map((e) => e.id) } } });
    await tx.recurringExpenseRevision.deleteMany({ where: { recurrenceId: { in: ids } } });
    await tx.recurringExpense.deleteMany({ where: { id: { in: ids } } });
  });
  await db.$disconnect();
  console.log('Lançamentos e modelos QA RUN4 removidos; auditoria preservada.');
} else throw new Error('Use migrate, start, http, e2e, baseline, preserve ou cleanup.');
