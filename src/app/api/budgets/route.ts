import { NextResponse } from 'next/server';
import { requirePermission, scope } from '@/server/auth';
import { db } from '@/server/db';
import { planInput, month } from '@/domain/validation';
import { purchaseBudget } from '@/domain/financial';
import { ApiError, fail, jsonBody, sameOrigin } from '@/server/http';
import { snapshot } from '@/server/audit';
import { validateSection } from '@/server/references';
import { storeIds } from '@/domain/filters';
export async function GET(request: Request) {
  try {
    const user = await requirePermission('budget:read');
    const p = new URL(request.url).searchParams;
    const rows = await db.purchasePlan.findMany({
      where: {
        month: month.parse(p.get('month')),
        storeId: { in: scope(user, storeIds(p.get('store'))) },
      },
      orderBy: { storeId: 'asc' },
    });
    return NextResponse.json(
      rows.map((r) => ({
        ...r,
        ...purchaseBudget({
          forecastCogs: r.forecastCogs.toString(),
          openingStock: r.openingStock.toString(),
          desiredStock: r.desiredStock.toString(),
          pendingReceipts: r.pendingReceipts.toString(),
          approved: r.approved.toString(),
          used: r.used.toString(),
        }),
      })),
    );
  } catch (e) {
    return fail(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = await requirePermission('budget:write');
    const { version, ...data } = planInput.parse(await jsonBody(request));
    scope(user, [data.storeId]);
    await validateSection(data.sectionId);
    const result = await db.$transaction(async (tx) => {
      const key = { storeId: data.storeId, sectionId: data.sectionId, month: data.month };
      const before = await tx.purchasePlan.findUnique({ where: { storeId_sectionId_month: key } });
      if (before) {
        if (version !== before.version)
          throw new ApiError(409, 'CONFLICT', 'Orçamento alterado em outra sessão.');
        const changed = await tx.purchasePlan.updateMany({
          where: { id: before.id, version },
          data: { ...data, version: { increment: 1 } },
        });
        if (!changed.count)
          throw new ApiError(409, 'CONFLICT', 'Orçamento alterado em outra sessão.');
      }
      const after = before
        ? await tx.purchasePlan.findUniqueOrThrow({ where: { id: before.id } })
        : await tx.purchasePlan.create({ data });
      await tx.audit.create({
        data: {
          actorId: user.id,
          action: before ? 'update' : 'create',
          entity: 'PurchasePlan',
          entityId: after.id,
          before: before ? snapshot(before) : undefined,
          after: snapshot(after),
        },
      });
      return after;
    });
    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    return fail(e);
  }
}
