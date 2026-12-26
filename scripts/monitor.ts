export {};
try {
  process.loadEnvFile();
} catch {}
const { createCollector, logFailure } = await import('../src/monitor/collect');
const { evaluate, overall } = await import('../src/monitor/rules');
const collect = createCollector();

if (process.argv.includes('--once')) {
  // Diagnóstico pelo terminal, sem login: útil quando nem o banco responde.
  await collect();
  await new Promise((resolve) => setTimeout(resolve, 3000));
  const reading = await collect();
  const checks = evaluate(reading, Date.now());
  console.log(JSON.stringify({ level: overall(checks), checks, ...reading }, null, 2));
} else {
  const { startMonitor } = await import('../src/monitor/server');
  const { db } = await import('../src/server/db');
  const monitor = await startMonitor({
    port: Number(process.env.MONITOR_PORT || 3011),
    folder: process.env.STATE_DIRECTORY || '.local/monitor',
    assets: process.env.MONITOR_ASSETS || 'monitor',
    collect,
  });
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      if (stopping) return;
      stopping = true;
      void monitor
        .stop()
        .then(() => db.$disconnect())
        .catch((error) => logFailure('stop', error))
        .finally(() => process.exit());
    });
}
