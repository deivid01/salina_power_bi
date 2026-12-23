import { cookies } from 'next/headers';
import { createHash, randomBytes } from 'node:crypto';
import { db } from './db';
import { can, allowedStores, networkStores, type Actor } from '@/domain/access';
import { loginErrors } from '@/domain/credentials';
import { ApiError } from './http';
export const SESSION_COOKIE = 'salina_session';
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
// Sessão válida, mesmo com a troca da senha padrão pendente. Use somente no fluxo de senha.
export async function currentSession() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'Entre para continuar.');
  const session = await db.session.findUnique({
    where: { id: hashToken(token) },
    include: { user: true },
  });
  if (!session || session.expiresAt < new Date() || !session.user.active)
    throw new ApiError(401, 'UNAUTHENTICATED', 'Sua sessão expirou.');
  const { id, name, username, email, role } = session.user;
  const user: Actor = {
    id,
    name,
    username,
    email,
    role,
    storeIds: [...networkStores],
    sensitive: true,
  };
  return { id: session.id, user, mustChangePassword: session.user.mustChangePassword };
}
export async function actor(): Promise<Actor> {
  const { user, mustChangePassword } = await currentSession();
  if (mustChangePassword)
    throw new ApiError(
      403,
      'PASSWORD_CHANGE_REQUIRED',
      'Troque a senha padrão por uma senha pessoal para continuar.',
    );
  return user;
}
export async function requirePermission(permission: string) {
  const user = await actor();
  if (!can(user, permission))
    throw new ApiError(403, 'FORBIDDEN', 'Seu perfil não permite esta operação.');
  await db.audit.create({
    data: { actorId: user.id, action: 'access', entity: 'Operation', entityId: permission },
  });
  return user;
}
export function scope(user: Actor, ids?: number[]) {
  try {
    return allowedStores(user, ids);
  } catch {
    throw new ApiError(
      400,
      'INVALID_NETWORK_STORE',
      'Selecione uma loja da rede Salina: 1, 3, 4 ou 5.',
    );
  }
}
export async function createSession(userId: string) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 8 * 3600000);
  await db.session.create({ data: { id: hashToken(token), userId, expiresAt } });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.SESSION_SECURE !== 'false',
    sameSite: 'strict',
    path: '/',
    expires: expiresAt,
  });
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
