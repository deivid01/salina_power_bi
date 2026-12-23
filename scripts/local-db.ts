import { readFile, appendFile, access, mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { assertLocalPortAvailable, localPostgresPort } from './local-postgres-config.mjs';
try {
  process.loadEnvFile();
} catch {}
await mkdir('.local', { recursive: true });
const port = localPostgresPort();
try {
  await assertLocalPortAvailable(port);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
  if (process.connected) process.disconnect?.();
}
try {
  if (!process.exitCode) {
    let password = process.env.LOCAL_POSTGRES_PASSWORD;
    if (!password) {
      try {
        await access('.local/postgres/PG_VERSION');
        throw new Error(
          'O cluster já existe e LOCAL_POSTGRES_PASSWORD está ausente. Recupere o .env original antes de iniciar.',
        );
      } catch (e) {
        if ((e as { code?: string }).code !== 'ENOENT') throw e;
      }
      password = randomBytes(32).toString('hex');
      await appendFile(
        '.env',
        `\nLOCAL_POSTGRES_PASSWORD=${password}\nDATABASE_URL=postgresql://salina_local:${password}@127.0.0.1:${port}/salina_bi?schema=public\n`,
      );
    }
    const { default: EmbeddedPostgres } = await import('embedded-postgres');
    const pg = new EmbeddedPostgres({
      databaseDir: '.local/postgres',
      user: 'salina_local',
      password,
      port,
      persistent: true,
      authMethod: 'scram-sha-256',
      postgresFlags: ['-h', '127.0.0.1'],
      onLog: (message) => {
        void appendFile(
          '.local/postgres-local.log',
          String(message).replaceAll(password!, '[REDACTED]'),
        ).catch(() => console.error('Não foi possível gravar .local/postgres-local.log.'));
      },
      onError: (error) =>
        console.error(
          JSON.stringify({
            timestamp: new Date().toISOString(),
            module: 'postgres-local',
            operation: 'process',
            message: String(error).replaceAll(password!, '[REDACTED]'),
          }),
        ),
    });
    let initialized = true;
    try {
      await access('.local/postgres/PG_VERSION');
    } catch {
      initialized = false;
    }
    if (!initialized) await pg.initialise();
    await pg.start();
    if (!initialized) await pg.createDatabase('salina_bi');
    console.log(`PostgreSQL de desenvolvimento isolado em 127.0.0.1:${port}.`);
    console.log('Use Ctrl+C para encerrá-lo.');
    await readFile('.local/postgres/PG_VERSION');
    const keepAlive = setInterval(() => {}, 60000);
    let stopping = false;
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      clearInterval(keepAlive);
      await pg.stop();
      if (process.connected) process.disconnect?.();
      process.exitCode = 0;
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    process.on('message', (message) => {
      if (message === 'stop') void stop();
    });
  }
} catch (error) {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      module: 'postgres-local',
      operation: 'start',
      code: (error as { code?: string } | undefined)?.code || 'START_FAILED',
      message:
        'Falha ao iniciar PostgreSQL local. Consulte .local/postgres-local.log para a causa nativa.',
    }),
  );
  process.exitCode = 1;
  if (process.connected) process.disconnect?.();
}
