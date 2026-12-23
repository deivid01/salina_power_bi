import { spawn } from 'node:child_process';
import { access, readdir } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { Pool } from 'pg';
import { isLocalPostgresTarget, localPostgresPort } from './local-postgres-config.mjs';

process.loadEnvFile();
const target = new URL(process.env.DATABASE_URL || 'postgresql://127.0.0.1:1/unconfigured');
if (!['postgresql:', 'postgres:'].includes(target.protocol) || target.pathname !== '/salina_bi')
  throw new Error('Configure DATABASE_URL para o banco dedicado salina_bi.');
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  connectionTimeoutMillis: 1500,
});
async function ready() {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
let postgres;
let next;
let worker;
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  if (next?.exitCode === null) {
    if (process.platform === 'win32') {
      const child = spawn('taskkill.exe', ['/PID', String(next.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      await new Promise((resolve) => {
        child.once('exit', resolve);
        child.once('error', resolve);
      });
    } else next.kill('SIGTERM');
  }
  if (worker?.connected) {
    const done = new Promise((resolve) => worker.once('exit', resolve));
    worker.send('stop');
    await done;
  }
  await pool.end();
  // Ask the owned local database wrapper to stop its cluster gracefully on Windows.
  if (postgres?.connected) {
    const closed = new Promise((resolve) => postgres.once('exit', resolve));
    postgres.send('stop');
    await closed;
  }
  process.exit(code);
}
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
process.on('message', (message) => {
  if (message === 'stop') void stop();
});
try {
  if (!(await ready())) {
    if (!isLocalPostgresTarget(target))
      throw new Error('PostgreSQL indisponível. Inicie o servidor configurado antes do Next.js.');
    await access('.local/postgres/PG_VERSION');
    if (!process.env.LOCAL_POSTGRES_PASSWORD)
      throw new Error('LOCAL_POSTGRES_PASSWORD ausente. Recupere o .env original.');
    console.log(`Iniciando o cluster local existente em 127.0.0.1:${localPostgresPort()}...`);
    postgres = spawn(process.execPath, ['--import', 'tsx', 'scripts/local-db.ts'], {
      stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
      env: process.env,
    });
    const deadline = Date.now() + 30000;
    while (!(await ready())) {
      if (postgres.exitCode !== null)
        throw new Error(
          'O PostgreSQL local encerrou antes de ficar disponível. Veja o diagnóstico acima e .local/postgres-local.log, quando houver log nativo.',
        );
      if (Date.now() >= deadline)
        throw new Error(
          'O PostgreSQL local não ficou disponível em 30 segundos. Consulte .local/postgres-local.log.',
        );
      await setTimeout(300);
    }
  }
  const applied = await pool.query(
    'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
  );
  const expected = (await readdir('prisma/migrations', { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  if (expected.some((name) => !applied.rows.some((row) => row.migration_name === name)))
    throw new Error(
      'Há migrations pendentes. Verifique o destino, faça backup e execute npm run db:migrate.',
    );
  console.log(
    `Banco confirmado: ${target.hostname}:${target.port || '5432'}/salina_bi. Migrations aplicadas.`,
  );
  worker = spawn(process.execPath, ['--import', 'tsx', 'scripts/worker.ts'], {
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    env: process.env,
  });
  worker.once('error', () =>
    console.error('Não foi possível iniciar o processamento de atualizações.'),
  );
  next = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', '3001'],
    {
      stdio: 'inherit',
      env: process.env,
    },
  );
  next.once('exit', (code) => void stop(code ?? 1));
} catch (error) {
  console.error(
    error.code === 'ENOENT'
      ? 'Cluster local ausente. Siga o provisionamento do README; nenhum banco foi criado.'
      : error.message?.includes('postgresql:')
        ? 'Falha ao verificar o banco local.'
        : error.message,
  );
  await stop(1);
}
