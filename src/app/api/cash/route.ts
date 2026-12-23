import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/server/db';
import { requirePermission, scope } from '@/server/auth';
import { fail, sameOrigin, jsonBody } from '@/server/http';
import { simulateCash } from '@/server/cash';
export async function GET(request: Request) {
  try {
    const user = await requirePermission('budget:read');
    const store = new URL(request.url).searchParams.get('store');
    return NextResponse.json(
      await db.cashScenario.findMany({
        where: {
          storeId: { in: scope(user, store ? [z.coerce.number().int().parse(store)] : undefined) },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    );
  } catch (e) {
    return fail(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = await requirePermission('budget:write');
    const { action, ...input } = z
      .object({ action: z.enum(['preview', 'save']) })
      .passthrough()
      .parse(await jsonBody(request));
    return NextResponse.json(await simulateCash(user, input, action === 'save'), {
      status: action === 'save' ? 201 : 200,
    });
  } catch (e) {
    return fail(e);
  }
}
