export {};
try {
  process.loadEnvFile();
} catch {}
const { workerTick } = await import('../src/server/jobs');
const { db } = await import('../src/server/db');
const { readOracle, closeOracle } = await import('../src/server/oracle');
let stop = false;
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    stop = true;
  });
process.on('disconnect', () => {
  stop = true;
});
process.on('message', (message) => {
  if (message === 'stop') stop = true;
});
let connection = 'unknown';
try {
  await readOracle('ping');
  connection = 'connected';
} catch {
  connection = 'failed';
}
try {
  do {
    try {
      const result = await workerTick(connection);
      connection = 'unknown';
      if (!['idle', 'other_worker'].includes(result.status))
        console.log(
          JSON.stringify({ timestamp: new Date().toISOString(), module: 'worker', ...result }),
        );
    } catch (error) {
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          module: 'worker',
          operation: 'tick',
          code: (error as { code?: string }).code ?? 'WORKER_ERROR',
        }),
      );
    }
    if (process.argv.includes('--once')) break;
    for (let n = 0; n < 10 && !stop; n++) await new Promise((r) => setTimeout(r, 200));
  } while (!stop);
} finally {
  await db.$disconnect();
  await closeOracle();
  if (process.connected) process.disconnect?.();
}
