import { NextResponse } from 'next/server';
import { z } from 'zod';
import Decimal from 'decimal.js';
import { requirePermission, scope, rateLimit } from '@/server/auth';
import { readOracle, SOURCE_VERSION } from '@/server/oracle';
import { fail, ApiError } from '@/server/http';
import { localDay } from '@/domain/sync-jobs';
import { periodInput } from '@/domain/validation';
import { periodCoverage } from '@/domain/coverage';
import { db } from '@/server/db';
export async function GET(request: Request) {
  try {
    const user = await requirePermission('budget:read');
    await rateLimit(`product:${user.id}`, 40);
    const p = new URL(request.url).searchParams;
    const storeId = z.coerce.number().int().parse(p.get('store'));
    scope(user, [storeId]);
    if (p.has('q')) {
      const term = z.string().trim().min(3).max(80).parse(p.get('q'));
      return NextResponse.json(
        await readOracle(/^\d+$/.test(term) ? 'productCodeSearch' : 'productNameSearch', {
          storeId,
          term: /^\d+$/.test(term)
            ? term
            : term.toLocaleUpperCase('pt-BR').replace(/[\\%_]/g, '\\$&') + '%',
        }),
      );
    }
    const product = z
      .string()
      .regex(/^\d{1,20}$/)
      .parse(p.get('product'));
    const end = localDay(),
      start = new Date(Date.parse(end) - 30 * 86400000).toISOString().slice(0, 10);
    const rows = await readOracle<{
      COD_PRODUTO: string;
      DES_PRODUTO: string;
      DES_UNIDADE_VENDA: string;
      STOCK: string | null;
      REPLACEMENT_COST: string | null;
      SELLING_PRICE: string | null;
    }>('planning', { storeId, product });
    if (!rows.length)
      throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produto não encontrado nesta loja.');
    const velocity = await readOracle<{ ITEM_ROWS: number; QUANTITY: string | null }>('velocity', {
      storeId,
      product,
      fromDate: start,
      toDate: end,
    });
    const period = periodInput.parse({ start: p.get('start') ?? start, end: p.get('end') ?? end });
    const coverage = periodCoverage(
      period.start,
      period.end,
      [storeId],
      await db.syncCoverage.findMany({
        where: {
          date: { gte: period.start, lte: period.end },
          storeId,
          sourceVersion: SOURCE_VERSION,
        },
      }),
    );
    const supported = Date.parse(period.end) - Date.parse(period.start) < 31 * 86400000;
    const quantity =
      coverage.complete && supported
        ? ((
            await readOracle<{ QUANTITY: string | null }>('productSales', {
              storeId,
              product,
              fromDate: period.start,
              toDate: period.end,
            })
          )[0]?.QUANTITY ?? null)
        : null;
    return NextResponse.json({
      ...rows[0],
      periodSales: {
        quantity,
        complete: coverage.complete,
        missingCount: coverage.missingCount,
        supported,
        ...period,
      },
      dailySales:
        velocity[0]?.QUANTITY != null && new Decimal(velocity[0].QUANTITY).gte(0)
          ? new Decimal(velocity[0].QUANTITY).div(30).toFixed(6)
          : null,
      readAt: new Date().toISOString(),
      window: { start, end, days: 30 },
      costClassification: 'replacement_estimate',
      costUnitBasis: 'requires_confirmation',
      costSource:
        'TAB_PRODUTO_LOJA.VAL_CUSTO_REP; valor de reposição cadastrado. Confirme sua base unitária antes de usar. Não é CMV nem cotação de fornecedor.',
      velocitySource:
        'TAB_PRODUTO_PDV.QTD_TOTAL_PRODUTO; PDV, balcão e N.F. de cliente não cancelados, últimos 30 dias encerrados',
    });
  } catch (e) {
    return fail(e);
  }
}
