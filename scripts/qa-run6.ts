import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { hash, argon2id } from 'argon2';
import { assertLocalQaDatabase } from './qa-environment';
process.loadEnvFile();
const config = JSON.parse(await readFile('.local/qa-run3.json', 'utf8')) as { databaseUrl: string };
process.env.DATABASE_URL = config.databaseUrl;
assertLocalQaDatabase();
if (new URL(config.databaseUrl).port !== '15433') throw new Error('Run 6 exige QA isolado 15433.');
process.env.APP_URL = 'http://127.0.0.1:3001';
process.env.SESSION_SECURE = 'false';
process.env.HOSTNAME = '127.0.0.1';
process.env.PORT = '3001';
process.env.PLAYWRIGHT_BROWSERS_PATH = '.local/playwright';
process.env.QA_ARTIFACTS_DIR = 'artifacts/qa-run6/' + (process.env.QA_MODE ?? 'production');
const command = process.argv[2];
if (command === 'prepare') {
  const { db } = await import('../src/server/db');
  try {
    if (await db.user.count()) throw new Error('Contas de QA existentes; não serão sobrescritas.');
    const password = randomBytes(24).toString('base64url'),
      passwordHash = await hash(password, {
        type: argon2id,
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 1,
      });
    const users = [];
    for (const role of [
      'diretoria',
      'gerente_loja',
      'financeiro',
      'administrador_ti',
      'comprador',
      'visualizador',
    ]) {
      const email = `run3-${role}@qa.salina.invalid`;
      const user = await db.user.create({
        data: {
          username: email,
          email,
          name: `QA ${role}`,
          role,
          storeIds: [1, 3, 4, 5],
          passwordHash,
        },
      });
      users.push({ id: user.id, email, role });
    }
    await writeFile('.local/qa.json', JSON.stringify({ password, users }));
    console.log('Seis contas temporárias criadas somente no QA.');
  } finally {
    await db.$disconnect();
  }
} else {
  const args =
    command === 'migrate'
      ? ['node_modules/prisma/build/index.js', 'migrate', 'deploy']
      : command === 'dev'
        ? ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', '3001']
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
  if (!args) throw new Error('Use prepare, migrate, dev, start, worker, http, e2e ou schema.');
  await mkdir(process.env.QA_ARTIFACTS_DIR, { recursive: true });
  const child = spawn(process.execPath, args, { stdio: 'inherit', env: process.env });
  child.once('exit', (code) => {
    process.exitCode = code ?? 1;
  });
}
