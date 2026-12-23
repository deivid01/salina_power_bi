import { NextResponse } from 'next/server';
import { hash, argon2id } from 'argon2';
import { passwordResetInput } from '@/domain/credentials';
import { rateLimit, rateLimitId, requirePermission } from '@/server/auth';
import { db } from '@/server/db';
import { ApiError, fail, jsonBody, sameOrigin } from '@/server/http';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    sameOrigin(request);
    const actor = await requirePermission('users:reset_password');
    await rateLimit(`password-reset:${actor.id}`, 30);
    const { id } = await context.params;
    if (id === actor.id)
      throw new ApiError(
        400,
        'SELF_RESET',
        'Para trocar a sua senha, use Alterar senha, no alto da tela.',
      );
    const { newPassword } = passwordResetInput.parse(await jsonBody(request));
    const passwordHash = await hash(newPassword, {
      type: argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    await db.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id }, select: { username: true } });
      if (!user) throw new ApiError(404, 'NOT_FOUND', 'Usuário não encontrado.');
      await tx.user.update({ where: { id }, data: { passwordHash, mustChangePassword: true } });
      await tx.session.deleteMany({ where: { userId: id } });
      // Quem errou a senha várias vezes entra com a nova sem esperar o bloqueio terminar.
      await tx.rateLimit.deleteMany({ where: { key: rateLimitId(`login:${user.username}`) } });
      await tx.audit.create({
        data: {
          actorId: actor.id,
          action: 'password_reset',
          entity: 'User',
          entityId: id,
          after: { passwordReset: true, mustChangePassword: true },
        },
      });
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error, { module: 'auth', operation: 'password_reset' });
  }
}
