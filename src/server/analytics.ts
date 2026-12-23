import { db } from './db';
import { sumComplete } from '@/domain/financial';
import { scope } from './auth';
import type { Actor } from '@/domain/access';
import { periodInput } from '@/domain/validation';
import { z } from 'zod';
import { SOURCE_VERSION } from './oracle';
import { storeIds } from '@/domain/filters';
import { periodCoverage } from '@/domain/coverage';
export async function analytics(user: Actor, params: URLSearchParams) {
  const { start, end } = periodInput.parse({ start: params.get('start'), end: params.get('end') });
  const stores = scope(user, storeIds(params.get('store')));
  const section = params.get('section')
    ? z.coerce.number().int().parse(params.get('section'))
    : undefined;
  const where = {
    date: { gte: start, lte: end },
    storeId: { in: stores },
    ...(section !== undefined ? { sectionId: section } : {}),
    sourceVersion: SOURCE_VERSION,
  };
  const [daily, sections, coverage, targets, storeNames, sectionNames] = await Promise.all([
    db.salesDaily.groupBy({
      by: ['date', 'storeId'],
      where,
      _sum: { sales: true, itemRows: true },
      _count: { sales: true, _all: true },
    }),
    db.salesDaily.groupBy({
      by: ['sectionId', 'storeId'],
      where,
      _sum: { sales: true, itemRows: true },
      _count: { sales: true, _all: true },
    }),
    db.syncCoverage.findMany({
      where: {
        date: { gte: start, lte: end },
        storeId: { in: stores },
        sourceVersion: SOURCE_VERSION,
      },
      select: { date: true, storeId: true, completedAt: true },
    }),
    db.target.findMany({
      where: {
        month: start.slice(0, 7),
        storeId: { in: stores },
        kind: 'sales',
        unit: 'currency',
        sectionId: section ?? 0,
      },
    }),
    db.store.findMany({ where: { id: { in: stores } } }),
    db.section.findMany(),
  ]);
  const status = periodCoverage(start, end, stores, coverage);
  const { complete } = status;
  const values = daily.map((r) =>
    r._count.sales === r._count._all ? (r._sum.sales?.toString() ?? null) : null,
  );
  const total = complete ? (values.length ? sumComplete(values) : '0.000000') : null;
  const target =
    start.slice(0, 7) === end.slice(0, 7) && targets.length === stores.length
      ? sumComplete(targets.map((t) => t.value.toString()))
      : null;
  return {
    ...status,
    quality: 'provisional',
    sales: total,
    observedSales: sumComplete(values),
    coverage: coverage.map((c) => ({ date: c.date, storeId: c.storeId })),
    target,
    netRevenue: null,
    cogs: null,
    grossMargin: null,
    netResult: null,
    source: 'INTERSOLID.TAB_PRODUTO_PDV.VAL_TOTAL_PRODUTO',
    definition:
      'Soma de VAL_TOTAL_PRODUTO dos itens com FLG_CUPOM_CANCELADO=N e TIPO_SAIDA=0. Indicador operacional provisório; há divergências na conciliação com outubro/2026.',
    stores: storeNames,
    sections: sectionNames,
    daily: daily.map((r) => ({
      date: r.date,
      storeId: r.storeId,
      sales: r._count.sales === r._count._all ? (r._sum.sales?.toString() ?? null) : null,
    })),
    breakdown: sections.map((r) => ({
      storeId: r.storeId,
      sectionId: r.sectionId,
      sectionName: sectionNames.find((s) => s.id === r.sectionId)?.name || 'Sem seção identificada',
      sales: r._count.sales === r._count._all ? (r._sum.sales?.toString() ?? null) : null,
      itemRows: r._sum.itemRows,
    })),
  };
}
