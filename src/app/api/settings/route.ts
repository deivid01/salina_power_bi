import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/server/auth';
import { db } from '@/server/db';
import { ApiError, fail, sameOrigin, jsonBody } from '@/server/http';
import { snapshot } from '@/server/audit';
import { syncSettings } from '@/server/jobs';
export async function GET() {
  try {
    await requirePermission('integration:read');
    return NextResponse.json(await syncSettings());
  } catch (e) {
    return fail(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const actor = await requirePermission('settings:write');
    const changes = z
      .object({
        enabled: z.boolean(),
        intervalMinutes: z.number().int().min(1).max(1440),
        financeMinutes: z.number().int().min(15).max(1440).optional(),
        accountingMinutes: z.number().int().min(60).max(10080).optional(),
        inventoryMinutes: z.number().int().min(60).max(1440).optional(),
      })
      .strict()
      .parse(await jsonBody(request));
    const input = { ...(await syncSettings()), ...changes };
    if (input.enabled) {
      const state = (await db.setting.findUnique({ where: { key: 'worker-heartbeat' } }))?.value as
        { at?: string } | undefined;
      if (
        !state?.at ||
        !Number.isFinite(Date.parse(state.at)) ||
        Math.abs(Date.now() - Date.parse(state.at)) > 30000
      )
        throw new ApiError(
          409,
          'WORKER_OFFLINE',
          'Inicie o processamento de atualizações antes de ativar o automático.',
        );
    }
    await db.$transaction(async (tx) => {
      const before = await tx.setting.findUnique({ where: { key: 'sync' } });
      await tx.setting.upsert({
        where: { key: 'sync' },
        create: { key: 'sync', value: input },
        update: { value: input },
      });
      await tx.audit.create({
        data: {
          actorId: actor.id,
          action: 'update',
          entity: 'Setting',
          entityId: 'sync',
          before: before ? snapshot(before.value) : undefined,
          after: input,
        },
      });
    });
    return NextResponse.json(input);
  } catch (e) {
    return fail(e);
  }
}
