import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission, scope } from '@/server/auth';
import { fail, jsonBody, sameOrigin } from '@/server/http';
import { storeIds } from '@/domain/filters';
import {
  salesTargetInput,
  targetPreview,
  saveSalesTarget,
  salesTargetProgress,
  salesTargetDeletion,
  deleteSalesTarget,
  listSalesTargets,
} from '@/server/sales-targets';
import { validateSection } from '@/server/references';
import { localDay } from '@/domain/sync-jobs';

export async function GET(request: Request) {
  try {
    const actor = await requirePermission('targets:read');
    const params = new URL(request.url).searchParams;
    const month = params.get('month') ?? localDay().slice(0, 7);
    const stores = scope(actor, storeIds(params.get('store')));
    if (params.get('list') === '1') return NextResponse.json(await listSalesTargets(month, stores));
    const sectionId = z.coerce
      .number()
      .int()
      .nonnegative()
      .parse(params.get('section') ?? 0);
    await validateSection(sectionId);
    const growth = params.get('growth');
    if (growth !== null) {
      const preview = salesTargetInput.parse({
        storeId: stores.length === 1 ? stores[0] : null,
        sectionId,
        month,
        growth,
      });
      return NextResponse.json(await targetPreview(preview));
    }
    return NextResponse.json(await salesTargetProgress(month, stores, sectionId));
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: Request) {
  try {
    sameOrigin(request);
    const actor = await requirePermission('targets:write');
    const input = salesTargetDeletion.parse(await jsonBody(request));
    scope(actor, [input.storeId]);
    await validateSection(input.sectionId);
    return NextResponse.json(await deleteSalesTarget(input, actor.id));
  } catch (error) {
    return fail(error, { module: 'sales-targets', operation: 'delete' });
  }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const actor = await requirePermission('targets:write');
    const input = salesTargetInput.parse(await jsonBody(request));
    scope(actor, [input.storeId]);
    await validateSection(input.sectionId);
    return NextResponse.json(await saveSalesTarget(input, actor.id), { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
