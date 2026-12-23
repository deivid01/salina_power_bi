import { NextResponse } from 'next/server';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { db } from '@/server/db';
import { requirePermission } from '@/server/auth';
import { fail, sameOrigin, jsonBody, ApiError } from '@/server/http';
import { snapshot } from '@/server/audit';
import { normalizeName } from '@/domain/indicators';
export async function GET() {
  try {
    await requirePermission('targets:read');
    return NextResponse.json(
      await db.indicator.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }] }),
    );
  } catch (e) {
    return fail(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = await requirePermission('targets:write');
    const input = z
      .object({
        name: z.string().trim().min(2).max(100),
        unit: z.enum(['percentage', 'currency', 'quantity', 'ratio', 'days']),
      })
      .strict()
      .parse(await jsonBody(request));
    const row = await db.$transaction(async (tx) => {
      const row = await tx.indicator.create({
        data: {
          id: 'custom_' + randomUUID().replaceAll('-', ''),
          ...input,
          nameKey: normalizeName(input.name),
          calculation: null,
        },
      });
      await tx.audit.create({
        data: {
          actorId: user.id,
          action: 'create',
          entity: 'Indicator',
          entityId: row.id,
          after: snapshot(row),
        },
      });
      return row;
    });
    return NextResponse.json(row, { status: 201 });
  } catch (e) {
    return fail(e);
  }
}
export async function PATCH(request: Request) {
  try {
    sameOrigin(request);
    const user = await requirePermission('targets:write');
    const { id, version, ...data } = z
      .object({
        id: z.string(),
        version: z.number().int().positive(),
        name: z.string().trim().min(2).max(100),
        active: z.boolean(),
      })
      .strict()
      .parse(await jsonBody(request));
    const row = await db.$transaction(async (tx) => {
      const before = await tx.indicator.findUnique({ where: { id } });
      const changed = await tx.indicator.updateMany({
        where: { id, version },
        data: { ...data, nameKey: normalizeName(data.name), version: { increment: 1 } },
      });
      if (!changed.count)
        throw new ApiError(409, 'CONFLICT', 'Indicador alterado em outra sessão.');
      const row = await tx.indicator.findUniqueOrThrow({ where: { id } });
      await tx.audit.create({
        data: {
          actorId: user.id,
          action: 'update',
          entity: 'Indicator',
          entityId: id,
          before: snapshot(before),
          after: snapshot(row),
        },
      });
      return row;
    });
    return NextResponse.json(row);
  } catch (e) {
    return fail(e);
  }
}
