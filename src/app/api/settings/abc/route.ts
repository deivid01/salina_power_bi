import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { snapshot } from '@/server/audit';
import { db } from '@/server/db';
import { fail, jsonBody, sameOrigin } from '@/server/http';
import { abcInput } from '@/server/vertical';

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const actor = await requirePermission('settings:write');
    const value = abcInput.parse(await jsonBody(request));
    await db.$transaction(async (tx) => {
      const before = await tx.setting.findUnique({ where: { key: 'abc' } });
      await tx.setting.upsert({
        where: { key: 'abc' },
        create: { key: 'abc', value },
        update: { value },
      });
      await tx.audit.create({
        data: {
          actorId: actor.id,
          action: 'update',
          entity: 'Setting',
          entityId: 'abc',
          before: before ? snapshot(before.value) : undefined,
          after: value,
        },
      });
    });
    return NextResponse.json(value);
  } catch (error) {
    return fail(error);
  }
}
