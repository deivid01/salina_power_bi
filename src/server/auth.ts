import { cookies } from 'next/headers';
import { db } from './db';
import { can, allowedStores, type Actor } from '@/domain/access';
import { ApiError } from './errors';
import { SESSION_COOKIE, findSession, openSession, sessionCookie } from './session';
export { SESSION_COOKIE, rateLimit, rateLimitId } from './session';
// Sessão válida, mesmo com a troca da senha padrão pendente. Use somente no fluxo de senha.
export async function currentSession() {
  return findSession((await cookies()).get(SESSION_COOKIE)?.value);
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
  const { token, expiresAt } = await openSession(userId);
  (await cookies()).set(SESSION_COOKIE, token, sessionCookie(expiresAt));
}
