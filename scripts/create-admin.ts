import { hash, argon2id } from 'argon2';
import { z } from 'zod';
import { passwordMinLength, usernameInput } from '../src/domain/credentials';
import { isLocalPostgresTarget } from './local-postgres-config.mjs';
try {
  process.loadEnvFile();
} catch {}
const input = z
  .object({
    username: usernameInput,
    name: z.string().min(2),
    password: z
      .string()
      .min(passwordMinLength, `Use pelo menos ${passwordMinLength} caracteres.`)
      .max(200),
  })
  .parse({
    username: process.env.ADMIN_USERNAME || process.env.ADMIN_EMAIL,
    name: process.env.ADMIN_NAME,
    password: process.env.ADMIN_PASSWORD,
  });
const { db } = await import('../src/server/db');
try {
  const localInitial = process.argv.includes('--local-initial');
  if (localInitial) {
    const url = new URL(process.env.DATABASE_URL || '');
    if (!isLocalPostgresTarget(url) || input.username !== 'ti')
      throw new Error(
        'O provisionamento inicial local é permitido somente para TI no banco local do projeto.',
      );
  }
  if (await db.user.count())
    throw new Error('Administrador já provisionado; utilize a gestão de usuários.');
  const passwordHash = await hash(input.password, {
    type: argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
  await db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        username: input.username,
        email: null,
        name: input.name,
        passwordHash,
        role: 'administrador_ti',
        storeIds: [1, 3, 4, 5],
        sensitive: true,
      },
    });
    await tx.audit.create({
      data: {
        actorId: user.id,
        action: 'bootstrap',
        entity: 'User',
        entityId: user.id,
        after: { role: user.role, storeIds: user.storeIds },
      },
    });
  });
  console.log('Primeira conta provisionada com acesso completo e auditoria.');
} finally {
  await db.$disconnect();
}
