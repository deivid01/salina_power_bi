import { spawn } from 'node:child_process';
try {
  process.loadEnvFile();
} catch {}
let worker;
let restart;
let closing = false;
function startWorker() {
  worker = spawn(process.execPath, ['.next/standalone/worker.mjs'], {
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    env: process.env,
  });
  worker.once('error', (error) =>
    console.error(JSON.stringify({ module: 'start', operation: 'worker', code: error.code })),
  );
  worker.once('close', (code, signal) => {
    if (closing) return;
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        module: 'start',
        operation: 'restart_worker',
        code,
        signal,
      }),
    );
    restart = setTimeout(startWorker, 5000);
  });
}
startWorker();
const child = spawn(process.execPath, ['.next/standalone/server.js'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    HOSTNAME: process.env.BIND_HOST || '127.0.0.1',
    PORT: process.env.PORT || '3001',
  },
});
child.on('close', (code) => {
  closing = true;
  clearTimeout(restart);
  if (worker?.connected) {
    worker.once('close', () => process.exit(code ?? 1));
    worker.send('stop');
  } else process.exit(code ?? 1);
});
child.once('error', (error) =>
  console.error(JSON.stringify({ module: 'start', operation: 'web', code: error.code })),
);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
process.on('message', (message) => {
  if (message === 'stop') child.kill();
});
