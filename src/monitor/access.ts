import { createHash } from 'node:crypto';
import { can, type Actor } from '@/domain/access';
import { ApiError } from '@/server/errors';
import type { findSession } from '@/server/session';

type Session = Awaited<ReturnType<typeof findSession>>;

export function allow(user: Actor, mustChangePassword: boolean) {
  if (!can(user, 'monitor:read'))
    throw new ApiError(403, 'FORBIDDEN', 'O monitor é restrito ao perfil Administrador (TI).');
  if (mustChangePassword)
    throw new ApiError(
      403,
      'PASSWORD_CHANGE_REQUIRED',
      'Entre no Salina BI e troque a senha padrão antes de abrir o monitor.',
    );
}

/* Com o banco no ar, toda consulta confere a sessão. Com o banco fora do ar, vale a última
   conferência de quem já estava no monitor: é quando a TI mais precisa dele. */
export function createAccess(
  find: (token: string | undefined) => Promise<Session>,
  opened: (userId: string) => Promise<unknown>,
) {
  const known = new Map<string, { user: Actor; expires: number }>();
  return async (token: string | undefined, now = Date.now()): Promise<Actor> => {
    for (const [id, { expires }] of known) if (expires <= now) known.delete(id);
    // O token em si não fica guardado na memória.
    const id = createHash('sha256')
      .update(token ?? '')
      .digest('hex');
    let session: Session;
    try {
      session = await find(token);
    } catch (error) {
      if (error instanceof ApiError) {
        known.delete(id);
        throw error;
      }
      const last = known.get(id);
      if (last) return last.user;
      throw new ApiError(
        503,
        'UNAVAILABLE',
        'O banco do BI não respondeu, e sem ele não é possível confirmar a sua conta.',
      );
    }
    try {
      allow(session.user, session.mustChangePassword);
    } catch (error) {
      known.delete(id);
      throw error;
    }
    if (!known.has(id)) await opened(session.user.id);
    known.set(id, { user: session.user, expires: session.expiresAt.getTime() });
    return session.user;
  };
}
