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

await build({
  entryPoints: ['scripts/worker.ts'],
  outfile: resolve(root, 'worker.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  // Somente o que o standalone já leva em node_modules; o restante é embutido no worker.
  external: ['oracledb', 'argon2', 'pg', '@prisma/client', '@prisma/adapter-pg'],
  target: 'node24',
});
console.log('Worker independente preparado no standalone.');
