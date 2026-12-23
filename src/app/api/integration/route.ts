import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission, scope, rateLimit } from '@/server/auth';
import { fail, sameOrigin, jsonBody } from '@/server/http';
import { date, periodInput } from '@/domain/validation';
import { storeIds } from '@/domain/filters';
import { enqueueSync, retrySync, syncStatus } from '@/server/jobs';
import { localDay } from '@/domain/sync-jobs';
import { monthlyDatasets } from '@/domain/finance';
export async function GET(request: Request) {
  try {
    const user = await requirePermission('integration:read');
    const p = new URL(request.url).searchParams;
    const end = p.get('end') ?? localDay();
    const period = periodInput.parse({ start: p.get('start') ?? end.slice(0, 7) + '-01', end });
    return NextResponse.json(
      await syncStatus(
        { ...period, storeIds: scope(user, storeIds(p.get('store'))) },
        p.get('job') ?? undefined,
      ),
    );
  } catch (e) {
    return fail(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = await requirePermission('integration:write');
    await rateLimit(`sync:${user.id}`, 12);
    const body = await jsonBody(request);
    if (body?.action === 'retry') {
      const input = z
        .object({ action: z.literal('retry'), jobId: z.string() })
        .strict()
        .parse(body);
      return NextResponse.json(await retrySync(input.jobId, user.id));
    }
    const input = z
      .object({
        start: date.optional(),
        end: date.optional(),
        storeIds: z.array(z.number().int()).min(1).max(4).optional(),
        type: z.enum(['manual', 'historical']).optional(),
        dataset: z.enum(['sales', 'losses', ...monthlyDatasets]).optional(),
        reprocess: z.boolean().optional(),
      })
      .strict()
      .parse(body);
    const end = input.end ?? localDay(),
      start = input.start ?? new Date(Date.parse(end) - 86400000).toISOString().slice(0, 10);
    const stores = scope(user, input.storeIds);
    return NextResponse.json(
      await enqueueSync(
        {
          start,
          end,
          storeIds: stores,
          type: input.type ?? 'manual',
          dataset: input.dataset ?? 'sales',
          reprocess: input.reprocess ?? true,
        },
        user.id,
      ),
      { status: 202 },
    );
  } catch (e) {
    return fail(e);
  }
}
