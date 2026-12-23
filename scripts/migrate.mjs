import { spawn } from 'node:child_process';
try {
  process.loadEnvFile();
} catch {}
const { databaseUrl } = await import('../src/server/config.ts');
databaseUrl(true);
const child = spawn(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
  stdio: 'inherit',
  env: process.env,
});
child.on('exit', (code) => process.exit(code ?? 1));
