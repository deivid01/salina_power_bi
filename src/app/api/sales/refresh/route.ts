import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission, rateLimit, scope } from '@/server/auth';
import { fail, jsonBody, sameOrigin } from '@/server/http';
import { salesScope } from '@/server/sales';
import { requestSalesRefresh, salesRefreshState } from '@/server/sales-refresh';
import { canRefreshSales, salesRefreshDays } from '@/domain/sales-refresh';
import { localDay } from '@/domain/sync-jobs';
import { date } from '@/domain/validation';

const input = z
  .object({ start: date, end: date, storeIds: z.array(z.number().int()).min(1).max(4) })
  .strict()
  .refine((v) => v.end >= v.start && v.end <= localDay(), 'Período inválido.')
  .refine(
    (v) => canRefreshSales(v.start, v.end),
    `Selecione um período de até ${salesRefreshDays} dias.`,
  );

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const range = await salesScope(await requirePermission('sales:read'), params);
    return NextResponse.json(await salesRefreshState(range, params.get('job') ?? undefined));
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const actor = await requirePermission('sales:read');
    await rateLimit('sales-refresh:' + actor.id, 30);
    const range = input.parse(await jsonBody(request));
    const job = await requestSalesRefresh(
      { ...range, storeIds: scope(actor, range.storeIds) },
      actor.id,
    );
    return NextResponse.json({ job }, { status: 202 });
  } catch (error) {
    return fail(error);
  }
}
