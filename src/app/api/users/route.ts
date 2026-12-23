import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hash, argon2id } from 'argon2';
import { can, networkStores } from '@/domain/access';
import { userCreateInput } from '@/domain/users';
import { db } from '@/server/db';
import { requirePermission } from '@/server/auth';
import { ensureAvailable, userSelect } from '@/server/users';
import { ApiError, fail, jsonBody, sameOrigin } from '@/server/http';
export async function GET() {
  try {
    await requirePermission('users:read');
    const users = await db.user.findMany({
      select: userSelect,
      orderBy: { name: 'asc' },
      take: 200,
    });
    const logins = await db.audit.groupBy({
      by: ['actorId'],
      where: { action: 'login', actorId: { in: users.map((user) => user.id) } },
      _max: { createdAt: true },
    });
    const lastLogin = new Map(logins.map((row) => [row.actorId, row._max.createdAt]));
    return NextResponse.json(
      users.map((user) => ({ ...user, lastLogin: lastLogin.get(user.id) ?? null })),
    );
  } catch (e) {
    return fail(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const actor = await requirePermission('users:write');
    const input = userCreateInput
      .extend({
        email: userCreateInput.shape.email.optional(),
        role: userCreateInput.shape.role.optional(),
        storeIds: z
          .array(
            z
              .number()
              .int()
              .refine((n) => [1, 3, 4, 5].includes(n)),
          )
          .min(1)
          .max(4)
          .optional(),
        sensitive: z.boolean().default(false),
      })
      .parse(await jsonBody(request));
    if (input.role === 'administrador_ti' && !can(actor, 'users:reset_password'))
      throw new ApiError(403, 'FORBIDDEN', 'Somente o administrador cadastra outro administrador.');
    const { password } = input;
    const data = {
      name: input.name,
      username: input.username,
      email: input.email ?? null,
      role: input.role ?? 'diretoria',
      storeIds: [...networkStores],
      sensitive: true,
      // Quem cadastra conhece a senha padrão; a pessoa define a própria no primeiro acesso.
      mustChangePassword: true,
    };
    await ensureAvailable(db, data);
    const passwordHash = await hash(password, {
      type: argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    const user = await db.$transaction(async (tx) => {
      const created = await tx.user.create({ data: { ...data, passwordHash }, select: userSelect });
      await tx.audit.create({
        data: {
          actorId: actor.id,
          action: 'create',
          entity: 'User',
          entityId: created.id,
          after: {
            name: created.name,
            username: created.username,
            email: created.email,
            role: created.role,
            storeIds: created.storeIds,
            sensitive: created.sensitive,
            mustChangePassword: created.mustChangePassword,
          },
        },
      });
      return created;
    });
    return NextResponse.json(user, { status: 201 });
  } catch (e) {
    return fail(e);
  }
}
