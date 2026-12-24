import { NextResponse } from 'next/server';
import { can } from '@/domain/access';
import { userUpdateInput } from '@/domain/users';
import { requirePermission } from '@/server/auth';
import { db } from '@/server/db';
import { ensureAvailable, userSelect } from '@/server/users';
import { ApiError, fail, jsonBody, sameOrigin } from '@/server/http';
const admin = 'administrador_ti';
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    sameOrigin(request);
    const actor = await requirePermission('users:write');
    const { id } = await context.params;
    const { active, ...profile } = userUpdateInput.parse(await jsonBody(request));
    if (active !== undefined && !can(actor, 'users:activate'))
      throw new ApiError(403, 'FORBIDDEN', 'Somente o administrador ativa ou desativa contas.');
    if (id === actor.id && active === false)
      throw new ApiError(400, 'SELF_DISABLE', 'Você não pode desativar a própria conta.');
    const user = await db.$transaction(
      async (tx) => {
        const before = await tx.user.findUnique({ where: { id }, select: userSelect });
        if (!before) throw new ApiError(404, 'NOT_FOUND', 'Usuário não encontrado.');
        if (active === false && (await tx.user.count({ where: { active: true } })) <= 1)
          throw new ApiError(409, 'LAST_ACCOUNT', 'A última conta ativa não pode ser desativada.');
        const changes = Object.fromEntries(
          Object.entries({ ...profile, ...(active === undefined ? {} : { active }) }).filter(
            ([key, value]) => value !== undefined && value !== before[key as keyof typeof before],
          ),
        ) as Partial<Pick<typeof before, 'name' | 'username' | 'email' | 'role' | 'active'>>;
        if (!Object.keys(changes).length) return before;
        const { active: changedActive, ...changedProfile } = changes;
        const edited = Object.keys(changedProfile).length > 0;
        if (
          edited &&
          [before.role, changes.role].includes(admin) &&
          !can(actor, 'users:reset_password')
        )
          throw new ApiError(
            403,
            'FORBIDDEN',
            'Somente o administrador altera a conta ou o perfil de um administrador.',
          );
        if (
          before.role === admin &&
          before.active &&
          changes.role &&
          (await tx.user.count({ where: { active: true, role: admin } })) <= 1
        )
          throw new ApiError(
            409,
            'LAST_ADMIN',
            'Cadastre outro administrador antes de mudar o perfil do único que existe.',
          );
        await ensureAvailable(tx, changes, id);
        const after = await tx.user.update({ where: { id }, data: changes, select: userSelect });
        if (changedActive === false) await tx.session.deleteMany({ where: { userId: id } });
        await tx.audit.create({
          data: {
            actorId: actor.id,
            action: edited ? 'update' : changedActive ? 'activate' : 'deactivate',
            entity: 'User',
            entityId: id,
            before: Object.fromEntries(
              Object.keys(changes).map((key) => [key, before[key as keyof typeof changes] ?? null]),
            ),
            after: changes,
          },
        });
        return after;
      },
      { isolationLevel: 'Serializable' },
    );
    return NextResponse.json(user);
  } catch (e) {
    return fail(e);
  }
}
