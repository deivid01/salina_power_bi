import { spawn } from 'node:child_process';
import { mkdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
try {
  process.loadEnvFile();
} catch {}
const { databaseUrl } = await import('../src/server/config.ts');
const url = new URL(databaseUrl(true));
const env = {
  ...process.env,
  PGHOST: url.hostname,
  PGPORT: url.port || '5432',
  PGDATABASE: url.pathname.slice(1),
  PGUSER: decodeURIComponent(url.username),
  PGPASSWORD: decodeURIComponent(url.password),
};
if (url.searchParams.get('sslmode')) env.PGSSLMODE = url.searchParams.get('sslmode');
const [operation, file] = process.argv.slice(2);
let command, args;
if (operation === 'backup') {
  await mkdir('backups', { recursive: true });
  const output = resolve(
    'backups',
    `salina-bi-${new Date().toISOString().replaceAll(':', '-')}.dump`,
  );
  command = 'pg_dump';
  args = ['--format=custom', '--no-owner', '--no-acl', '--file', output];
  console.log('Criando backup dedicado em', output);
} else if (operation === 'verify') {
  if (!file) throw new Error('Informe o arquivo de backup.');
  await stat(file);
  command = 'pg_restore';
  args = ['--list', resolve(file)];
} else if (operation === 'restore') {
  if (!file) throw new Error('Informe o arquivo de backup.');
  if (
    env.PGDATABASE !== 'salina_bi_test' ||
    process.env.SALINA_RESTORE_ACK !== 'RESTORE_DEDICATED_TEST_DATABASE'
  )
    throw new Error(
      'Restauração automática permitida somente no banco vazio salina_bi_test com SALINA_RESTORE_ACK=RESTORE_DEDICATED_TEST_DATABASE. Para produção, siga o procedimento documentado.',
    );
  await stat(file);
  command = 'pg_restore';
  args = [
    '--exit-on-error',
    '--single-transaction',
    '--no-owner',
    '--no-acl',
    '--dbname',
    'salina_bi_test',
    resolve(file),
  ];
} else throw new Error('Operação esperada: backup, verify ou restore.');
if (process.env.PG_BIN_DIR)
  command = resolve(process.env.PG_BIN_DIR, command + (process.platform === 'win32' ? '.exe' : ''));
const child = spawn(command, args, { env, stdio: 'inherit' });
child.on('error', () => {
  console.error(
    'Cliente PostgreSQL indisponível. Instale ferramentas compatíveis com a versão do servidor.',
  );
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
