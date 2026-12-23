import { NextResponse } from 'next/server';
import { requirePermission, scope } from '@/server/auth';
import { db } from '@/server/db';
import { targetInput, month } from '@/domain/validation';
import { ApiError, fail, sameOrigin, jsonBody } from '@/server/http';
import { snapshot } from '@/server/audit';
import { validateSection } from '@/server/references';
import { storeIds } from '@/domain/filters';
import Decimal from 'decimal.js';
import { comparableReference } from '@/domain/industry';
import { z } from 'zod';
export async function GET(request: Request) {
  try {
    const user = await requirePermission('targets:read');
    const p = new URL(request.url).searchParams;
    const m = month.parse(p.get('month'));
    const store = p.get('store');
    return NextResponse.json(
      await db.target.findMany({
        where: { month: m, storeId: { in: scope(user, storeIds(store)) } },
        orderBy: [{ storeId: 'asc' }, { sectionId: 'asc' }],
        include: { indicator: true },
      }),
    );
  } catch (e) {
    return fail(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = await requirePermission('targets:write');
    const data = targetInput.parse(await jsonBody(request));
    if (data.kind === 'sales')
      throw new ApiError(
        400,
        'SALES_TARGET_PERCENTAGE',
        'Cadastre a meta de vendas por percentual de crescimento em Metas da operação.',
      );
    scope(user, [data.storeId]);
    await validateSection(data.sectionId);
    const indicator = await db.indicator.findUnique({ where: { id: data.kind } });
    if (!indicator?.active)
      throw new ApiError(400, 'INDICATOR_INACTIVE', 'Indicador não encontrado ou arquivado.');
    if (data.referenceId) {
      const reference = await db.industryReference.findUnique({ where: { id: data.referenceId } });
      if (
        !reference ||
        !comparableReference(
          indicator,
          { ...reference, value: reference.value?.toString() ?? null },
          data.unit ?? indicator.unit,
        ) ||
        !data.methodologyConfirmed
      )
        throw new ApiError(
          400,
          'REFERENCE_METHOD',
          'Confirme a equivalência metodológica da referência com o indicador.',
        );
    }
    const { id, version, methodologyConfirmed, ...baseValues } = data;
    const result = await db.$transaction(async (tx) => {
      const key = {
        storeId: data.storeId,
        sectionId: data.sectionId,
        month: data.month,
        kind: data.kind,
      };
      const before = await tx.target.findUnique({
        where: id ? { id } : { storeId_sectionId_month_kind: key },
      });
      if (before) {
        scope(user, [before.storeId]);
        if (before.kind !== data.kind)
          throw new ApiError(400, 'INDICATOR_CHANGE', 'O indicador de uma meta é fixo.');
      }
      if (before && version !== before.version)
        throw new ApiError(
          409,
          'CONFLICT',
          'A meta foi alterada por outra pessoa. Recarregue os dados.',
        );
      if (!before && version) throw new ApiError(409, 'CONFLICT', 'Meta não encontrada.');
      if (id) {
        const occupied = await tx.target.findUnique({
          where: { storeId_sectionId_month_kind: key },
          select: { id: true },
        });
        if (occupied && occupied.id !== id)
          throw new ApiError(
            409,
            'CONFLICT',
            'Já existe uma meta para esse indicador, loja, seção e mês.',
          );
      }
      const unit = data.unit ?? before?.unit ?? indicator.unit;
      if (unit === 'percentage' && data.kind !== 'growth' && new Decimal(data.value).gt(100))
        throw new ApiError(400, 'PERCENTAGE_RANGE', 'Percentual deve estar entre 0 e 100.');
      if (
        unit === 'currency' &&
        [data.value, data.manualValue].some(
          (value) => value != null && new Decimal(value).decimalPlaces() > 2,
        )
      )
        throw new ApiError(
          400,
          'CURRENCY_SCALE',
          'Valor monetário aceita até duas casas decimais.',
        );
      if (
        data.manualValue != null &&
        ((indicator.calculation && unit === indicator.unit) ||
          !data.evidenceNote ||
          data.evidenceNote.length < 8)
      )
        throw new ApiError(
          400,
          'MANUAL_EVIDENCE',
          'Informe a fonte da medição manual; indicadores calculados não aceitam substituição.',
        );
      const values = {
        ...baseValues,
        indicatorId: indicator.id,
        indicatorName: indicator.name,
        unit,
      };
      if (before) {
        const updated = await tx.target.updateMany({
          where: { id: before.id, version },
          data: {
            ...key,
            value: data.value,
            ...(data.manualValue !== undefined
              ? { manualValue: data.manualValue, evidenceNote: data.evidenceNote ?? null }
              : {}),
            referenceId: data.referenceId ?? null,
            indicatorName: indicator.name,
            unit,
            version: { increment: 1 },
          },
        });
        if (!updated.count) throw new ApiError(409, 'CONFLICT', 'Meta alterada em outra sessão.');
      }
      const after = before
        ? await tx.target.findUniqueOrThrow({ where: { id: before.id } })
        : await tx.target.create({ data: values });
      await tx.audit.create({
        data: {
          actorId: user.id,
          action: before ? 'update' : 'create',
          entity: 'Target',
          entityId: after.id,
          before: before ? snapshot(before) : undefined,
          after: snapshot({ ...after, methodologyConfirmed }),
        },
      });
      return after;
    });
    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(request: Request) {
  try {
    sameOrigin(request);
    const actor = await requirePermission('targets:write');
    const { id, version } = z
      .object({ id: z.string().min(1).max(128), version: z.number().int().positive() })
      .strict()
      .parse(await jsonBody(request));
    await db.$transaction(async (tx) => {
      const before = await tx.target.findUnique({ where: { id } });
      if (!before) throw new ApiError(404, 'NOT_FOUND', 'Meta não encontrada.');
      scope(actor, [before.storeId]);
      const removed = await tx.target.deleteMany({ where: { id, version } });
      if (!removed.count)
        throw new ApiError(
          409,
          'CONFLICT',
          'A meta mudou desde a última leitura. Atualize a consulta.',
        );
      await tx.audit.create({
        data: {
          actorId: actor.id,
          action: 'delete',
          entity: 'Target',
          entityId: id,
          before: snapshot(before),
        },
      });
    });
    return NextResponse.json({ id });
  } catch (error) {
    return fail(error, { module: 'targets', operation: 'delete' });
  }
}
