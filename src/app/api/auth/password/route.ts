import { NextResponse } from 'next/server';
import { hash, verify, argon2id } from 'argon2';
import { passwordChangeInput } from '@/domain/credentials';
import { currentSession, rateLimit } from '@/server/auth';
import { db } from '@/server/db';
import { ApiError, fail, jsonBody, sameOrigin } from '@/server/http';

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    // A troca é a única operação aberta a quem ainda usa a senha padrão.
    const { id: sessionId, user: current } = await currentSession();
    await rateLimit(`password:${current.id}`);
    const input = passwordChangeInput.parse(await jsonBody(request));
    const user = await db.user.findUnique({ where: { id: current.id } });
    if (!user || !user.active) throw new ApiError(401, 'UNAUTHENTICATED', 'Sua sessão expirou.');
    if (!(await verify(user.passwordHash, input.currentPassword)))
      throw new ApiError(400, 'CURRENT_PASSWORD', 'A senha atual está incorreta.');
    const passwordHash = await hash(input.newPassword, {
      type: argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    await db.$transaction(async (tx) => {
      const result = await tx.user.updateMany({
        where: { id: current.id, active: true, passwordHash: user.passwordHash },
        data: { passwordHash, mustChangePassword: false },
      });
      if (result.count !== 1)
        throw new ApiError(
          409,
          'PASSWORD_CONFLICT',
          'A conta foi alterada em outra sessão. Entre novamente.',
        );
      // Outras pessoas conhecem a senha padrão: sessões abertas com ela não continuam.
      if (user.mustChangePassword)
        await tx.session.deleteMany({ where: { userId: current.id, id: { not: sessionId } } });
      await tx.audit.create({
        data: {
          actorId: current.id,
          action: 'password_change',
          entity: 'User',
          entityId: current.id,
          after: { passwordChanged: true, defaultReplaced: user.mustChangePassword },
        },
      });
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error, { module: 'auth', operation: 'password_change' });
  }
}
