import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission, rateLimit, scope } from '@/server/auth';
import { fail, jsonBody, sameOrigin } from '@/server/http';
import { enqueueSync } from '@/server/jobs';
import { localDay } from '@/domain/sync-jobs';
import { monthlyDatasets } from '@/domain/finance';
import { date, reportPeriodInput } from '@/domain/validation';

const demandInput = z
  .object({
    start: date,
    end: date,
    storeIds: z.array(z.number().int()).min(1).max(4),
    dataset: z.enum(['sales', 'losses', ...monthlyDatasets]).default('sales'),
    commercial: z.boolean().default(true),
  })
  .strict()
  .refine(
    (v) => reportPeriodInput.safeParse(v).success && v.end <= localDay(),
    'Período inválido.',
  );

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const actor = await requirePermission('sales:read');
    await rateLimit('historical:' + actor.id, 90);
    const data = z
      .object({ ranges: z.array(demandInput).min(1).max(8) })
      .strict()
      .parse(await jsonBody(request));
    const results = [];
    for (const range of data.ranges) {
      const job = await enqueueSync(
        { ...range, storeIds: scope(actor, range.storeIds), type: 'demand' },
        actor.id,
      );
      results.push({ id: job?.id, status: job?.status });
    }
    return NextResponse.json({ jobs: results }, { status: 202 });
  } catch (error) {
    return fail(error);
  }
}
