import { createHash, randomBytes } from 'node:crypto';
import { verify } from 'argon2';
import { loginErrors, loginInput } from '@/domain/credentials';
import { networkStores, type Actor } from '@/domain/access';
import type { User } from '@/generated/prisma/client';
import { db } from './db';
import { ApiError } from './errors';

/* Sessão e senha sem depender do Next: o painel e o monitor de recursos seguem as mesmas regras. */
export const SESSION_COOKIE = 'salina_session';
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const sessionCookie = (expires: Date) =>
  ({
    httpOnly: true,
    secure: process.env.SESSION_SECURE !== 'false',
    sameSite: 'strict',
    path: '/',
    expires,
  }) as const;

export const actorOf = ({ id, name, username, email, role }: User): Actor => ({
  id,
  name,
  username,
  email,
  role,
  storeIds: [...networkStores],
  sensitive: true,
});

// Sessão válida, mesmo com a troca da senha padrão pendente.
export async function findSession(token: string | undefined) {
  if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'Entre para continuar.');
  const session = await db.session.findUnique({
    where: { id: hashToken(token) },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date() || !session.user.active)
    throw new ApiError(401, 'UNAUTHENTICATED', 'Sua sessão expirou.');
  const { id, user, expiresAt } = session;
  return { id, user: actorOf(user), mustChangePassword: user.mustChangePassword, expiresAt };
}

const rateBucket = () => Math.floor(Date.now() / 900000);
export const rateLimitId = (key: string, bucket = rateBucket()) => hashToken(`${key}:${bucket}`);
export async function rateLimit(key: string, max = 10) {
  const bucket = rateBucket();
  const id = rateLimitId(key, bucket);
  const entry = await db.rateLimit.upsert({
    where: { key: id },
    create: { key: id, count: 1, expiresAt: new Date((bucket + 1) * 900000) },
    update: { count: { increment: 1 } },
  });
  if (entry.count > max) throw new ApiError(429, 'RATE_LIMIT', loginErrors.RATE_LIMIT);
}

// A leitura do corpo vem depois do primeiro limite, para não processar pedidos em excesso.
export async function verifyLogin(read: () => Promise<unknown>) {
  await rateLimit('login:global', 100);
  const { username, password } = loginInput.parse(await read());
  await rateLimit(`login:${username}`);
  const user = await db.user.findUnique({ where: { username } });
  const valid = user ? await verify(user.passwordHash, password) : false;
  if (!user || !valid) throw new ApiError(401, 'INVALID_LOGIN', loginErrors.INVALID_LOGIN);
  if (!user.active) throw new ApiError(401, 'INACTIVE_ACCOUNT', loginErrors.INACTIVE_ACCOUNT);
  return user;
}

export async function openSession(userId: string) {
  await db.$transaction(async (tx) => {
    await tx.audit.create({
      data: { actorId: userId, action: 'login', entity: 'User', entityId: userId },
    });
    await tx.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await tx.rateLimit.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  });
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 8 * 3600000);
  await db.session.create({ data: { id: hashToken(token), userId, expiresAt } });
  return { token, expiresAt };
}

export async function closeSession(token: string) {
  const id = hashToken(token);
  await db.$transaction(async (tx) => {
    const session = await tx.session.findUnique({ where: { id } });
    if (session)
      await tx.audit.create({
        data: {
          actorId: session.userId,
          action: 'logout',
          entity: 'Session',
          entityId: session.userId,
        },
      });
    await tx.session.deleteMany({ where: { id } });
  });
}
