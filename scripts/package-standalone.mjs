import { build } from 'esbuild';
import { cp, rm, access, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
const root = resolve('.next/standalone');
await access(resolve(root, 'server.js'));
const releaseDir = resolve(root, 'node_modules/oracledb/build/Release');
const binaries = await readdir(releaseDir);
if (!binaries.some((name) => name.endsWith(`-${process.platform}-${process.arch}.node`)))
  throw new Error('Binário nativo do node-oracledb ausente no standalone.');
await cp('public', resolve(root, 'public'), { recursive: true });
await cp('.next/static', resolve(root, '.next/static'), { recursive: true });
// O rastreamento do Next inclui .env no standalone local. Segredos são fornecidos pelo processo.
for (const name of await readdir(root))
  if (/^\.env(?:\.|$)/.test(name) && name !== '.env.example')
    await rm(resolve(root, name), { force: true });
console.log(
  'Standalone preparado sem .env. Bibliotecas nativas são específicas da plataforma de build.',
);

// Processos à parte do Next: a leitura do ERP e o monitor de recursos.
await build({
  entryPoints: { worker: 'scripts/worker.ts', monitor: 'scripts/monitor.ts' },
  outdir: root,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  // Somente o que o standalone já leva em node_modules; o restante é embutido em cada arquivo.
  external: ['oracledb', 'argon2', 'pg', '@prisma/client', '@prisma/adapter-pg'],
  target: 'node24',
});
await build({
  entryPoints: { app: 'src/monitor/app/main.tsx' },
  outdir: resolve(root, 'monitor'),
  bundle: true,
  minify: true,
  format: 'iife',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  target: 'es2022',
});
await cp('public/logo-salina.png', resolve(root, 'monitor/logo.png'));
await cp('src/app/favicon.ico', resolve(root, 'monitor/favicon.ico'));
console.log('Worker e monitor independentes preparados no standalone.');
