import { hash, argon2id } from 'argon2';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { assertLocalQaDatabase } from './qa-environment';
try {
  process.loadEnvFile();
} catch {}
assertLocalQaDatabase();
const { db } = await import('../src/server/db');
const password = randomBytes(24).toString('base64url');
const passwordHash = await hash(password, {
  type: argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
});
const users = [];
try {
  for (const [name, role, storeIds] of [
    ['QA Diretoria', 'diretoria', [1, 3, 4, 5]],
    ['QA Loja 1', 'gerente_loja', [1]],
    ['QA Financeiro', 'financeiro', [1]],
    ['QA Técnico', 'administrador_ti', [1, 3, 4, 5]],
  ] as const) {
    const email = role + '@qa.salina.invalid';
    const user = await db.user.upsert({
      where: { email },
      create: {
        username: email,
        email,
        name,
        role,
        storeIds: [...storeIds],
        passwordHash,
        sensitive: false,
      },
      update: { active: true, passwordHash },
    });
    users.push({ id: user.id, email, role });
  }
  await mkdir('.local', { recursive: true });
  await writeFile('.local/qa.json', JSON.stringify({ password, users }));
  console.log('Usuários temporários de QA preparados em ambiente local.');
} finally {
  await db.$disconnect();
}
