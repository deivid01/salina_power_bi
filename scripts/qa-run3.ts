import EmbeddedPostgres from 'embedded-postgres';
import { Pool } from 'pg';
import { hash, argon2id } from 'argon2';
import { randomBytes, createHash } from 'node:crypto';
import { access, mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { assertLocalQaDatabase } from './qa-environment';
import { isLocalPostgresTarget } from './local-postgres-config.mjs';

process.loadEnvFile();
const configPath = '.local/qa-run3.json';
const command = process.argv[2];
const sourceUrl = process.env.DATABASE_URL!;
const tables = ['Store', 'Section', 'SalesDaily', 'SyncCoverage', 'SyncRun', 'SyncCheckpoint'];
type Config = {
  password: string;
  databaseUrl: string;
  sourceFingerprint: unknown;
  users?: unknown;
};
async function fingerprint(pool: Pool) {
  const names = await pool.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
  );
  const result: Record<string, unknown> = {};
  for (const { tablename } of names.rows) {
    const rows = await pool.query(`SELECT * FROM "${tablename.replaceAll('"', '""')}"`);
    const serialized = rows.rows.map((r) => JSON.stringify(r)).sort();
    result[tablename] = {
      rows: serialized.length,
      sha256: createHash('sha256').update(JSON.stringify(serialized)).digest('hex'),
    };
  }
  return result;
}
async function run(args: string[]) {
  const child = spawn(process.execPath, args, { stdio: 'inherit', env: process.env });
  const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
  if (code !== 0) throw new Error('Comando QA terminou com falha.');
}
async function provisionQa(config: Config) {
  try {
    await access('.local/qa.json');
    throw new Error('Manifesto de contas QA existente; não será sobrescrito.');
  } catch (e) {
    if ((e as { code?: string }).code !== 'ENOENT') throw e;
  }
  const { db } = await import('../src/server/db');
  try {
    if (await db.user.count())
      throw new Error('Limpe as contas da rodada anterior antes de retomar.');
    const password = randomBytes(24).toString('base64url');
    const passwordHash = await hash(password, {
      type: argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    const users = await db.$transaction(async (tx) => {
      const created = [];
      for (const [role, stores] of [
        ['diretoria', [1, 3, 4, 5]],
        ['gerente_loja', [1]],
        ['financeiro', [1]],
        ['administrador_ti', [1, 3, 4, 5]],
        ['comprador', [1]],
        ['visualizador', [1]],
      ] as const) {
        const email = `run3-${role}@qa.salina.invalid`;
        const user = await tx.user.create({
          data: {
            username: email,
            email,
            name: `QA ${role}`,
            role,
            storeIds: [...stores],
            passwordHash,
          },
        });
        created.push({ id: user.id, email, role });
      }
      return created;
    });
    await writeFile('.local/qa.json', JSON.stringify({ password, users }));
    config.users = users;
    await writeFile(configPath, JSON.stringify(config));
  } finally {
    await db.$disconnect();
  }
}
if (command === 'prepare') {
  assertLocalQaDatabase();
  if (!isLocalPostgresTarget(new URL(sourceUrl)))
    throw new Error('Origem deve ser o banco local configurado.');
  try {
    await access(configPath);
    throw new Error(
      'Configuração QA existente: não será sobrescrita. Use resume/start/check/cleanup.',
    );
  } catch (e) {
    if ((e as { code?: string }).code !== 'ENOENT') throw e;
  }
  await mkdir('.local', { recursive: true });
  await mkdir('artifacts/qa-visual-run3', { recursive: true });
  const password = randomBytes(32).toString('hex');
  const databaseUrl = `postgresql://salina_local:${password}@127.0.0.1:15433/salina_bi_test`;
  const source = new Pool({ connectionString: sourceUrl, max: 1 });
  const sourceFingerprint = await fingerprint(source);
  const config: Config = { password, databaseUrl, sourceFingerprint };
  // O manifesto privado permite retomada/limpeza mesmo se uma etapa posterior falhar.
  await writeFile(configPath, JSON.stringify(config));
  const pg = new EmbeddedPostgres({
    databaseDir: '.local/postgres-qa-run3',
    user: 'salina_local',
    password,
    port: 15433,
    persistent: true,
    authMethod: 'scram-sha-256',
    postgresFlags: ['-h', '127.0.0.1'],
    onLog: () => {},
    onError: () => {},
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('salina_bi_test');
  process.env.DATABASE_URL = databaseUrl;
  assertLocalQaDatabase();
  await run(['node_modules/prisma/build/index.js', 'migrate', 'deploy']);
  const target = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    await target.query('BEGIN');
    for (const table of tables) {
      const { rows } = await source.query(`SELECT * FROM "${table}"`);
      for (const row of rows) {
        const keys = Object.keys(row);
        await target.query(
          `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')})`,
          keys.map((k) => row[k]),
        );
      }
    }
    await target.query('COMMIT');
  } catch (e) {
    await target.query('ROLLBACK');
    throw e;
  } finally {
    await target.end();
    await source.end();
  }
  await provisionQa(config);
  console.log(
    'QA pronto em PostgreSQL isolado 15433; contas aleatórias somente em .local/qa.json.',
  );
  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  setInterval(() => {}, 60000);
} else {
  const config = JSON.parse(await readFile(configPath, 'utf8')) as Config;
  process.env.DATABASE_URL = config.databaseUrl;
  assertLocalQaDatabase();
  process.env.APP_URL = 'http://127.0.0.1:3001';
  process.env.SESSION_SECURE = 'false';
  process.env.PLAYWRIGHT_BROWSERS_PATH = '.local/playwright';
  if (command === 'serve')
    await run([
      'node_modules/next/dist/bin/next',
      'dev',
      '--hostname',
      '127.0.0.1',
      '--port',
      '3001',
    ]);
  else if (command === 'stop') {
    const executable = resolve('.local/pgtools/pgsql/bin/pg_ctl.exe');
    await access(executable);
    const child = spawn(
      executable,
      ['-D', resolve('.local/postgres-qa-run3'), '-m', 'fast', '-w', 'stop'],
      { stdio: 'inherit' },
    );
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    if (code !== 0) throw new Error('Não foi possível encerrar o PostgreSQL de QA.');
    console.log('PostgreSQL de QA encerrado; cluster preservado.');
  } else if (command === 'resume') {
    const pg = new EmbeddedPostgres({
      databaseDir: '.local/postgres-qa-run3',
      user: 'salina_local',
      password: config.password,
      port: 15433,
      persistent: true,
      authMethod: 'scram-sha-256',
      postgresFlags: ['-h', '127.0.0.1'],
      onLog: () => {},
      onError: () => {},
    });
    await pg.start();
    await run(['node_modules/prisma/build/index.js', 'migrate', 'deploy']);
    try {
      await access('.local/qa.json');
    } catch (e) {
      if ((e as { code?: string }).code !== 'ENOENT') throw e;
      await provisionQa(config);
    }
    console.log('Cluster QA retomado em 15433; bancos originais não foram alterados.');
    const stop = async () => {
      await pg.stop();
      process.exit(0);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    setInterval(() => {}, 60000);
  } else if (command === 'start') await run(['scripts/start.mjs']);
  else if (command === 'http')
    await run(['node_modules/tsx/dist/cli.mjs', '--test', 'tests/integration/http.test.ts']);
  else if (command === 'e2e')
    await run(['node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(3)]);
  else if (command === 'check') {
    const pool = new Pool({ connectionString: sourceUrl, max: 1 });
    const current = await fingerprint(pool);
    await pool.end();
    const unchanged = JSON.stringify(current) === JSON.stringify(config.sourceFingerprint);
    await writeFile(
      'artifacts/qa-visual-run3/database-preservation.json',
      JSON.stringify({ unchanged, before: config.sourceFingerprint, after: current }, null, 2),
    );
    if (!unchanged) throw new Error('O fingerprint do banco original mudou.');
    console.log('Banco original preservado: todas as tabelas e hashes coincidem.');
  } else if (command === 'cleanup') {
    const { db } = await import('../src/server/db');
    const qa = JSON.parse(await readFile('.local/qa.json', 'utf8')) as {
      users: { id: string; email: string }[];
    };
    const ids = qa.users.map((u) => u.id);
    // Este banco foi criado vazio por esta run; os registros administrativos são todos de QA.
    await db.session.deleteMany({ where: { userId: { in: ids } } });
    await db.user.deleteMany({ where: { email: { endsWith: '@qa.salina.invalid' } } });
    await db.expense.deleteMany({ where: { costCenter: 'QA RUN3' } });
    await db.target.deleteMany({ where: { month: '2098-03' } });
    await db.purchasePlan.deleteMany({ where: { month: '2098-03' } });
    await db.rateLimit.deleteMany();
    const cleanup = {
      usersRemaining: await db.user.count(),
      sessionsRemaining: await db.session.count(),
      expensesRemaining: await db.expense.count(),
      targetsRemaining: await db.target.count(),
      plansRemaining: await db.purchasePlan.count(),
    };
    await writeFile('artifacts/qa-visual-run3/cleanup.json', JSON.stringify(cleanup, null, 2));
    console.log(JSON.stringify(cleanup));
    await db.$disconnect();
    await unlink('.local/qa.json');
    for (const user of qa.users) {
      try {
        await unlink(`.local/qa-run3-auth-${user.email.replace('run3-', '').split('@')[0]}.json`);
      } catch (e) {
        if ((e as { code?: string }).code !== 'ENOENT') throw e;
      }
    }
  } else throw new Error('Use prepare, resume, start, http, e2e, check, cleanup ou stop.');
}
