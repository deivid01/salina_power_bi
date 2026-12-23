import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission, scope, rateLimit } from '@/server/auth';
import { readOracle } from '@/server/oracle';
import { fail } from '@/server/http';
export async function GET(request: Request) {
  try {
    const user = await requirePermission('sales:read');
    await rateLimit(`stock:${user.id}`, 40);
    const p = new URL(request.url).searchParams;
    const product = z
      .string()
      .regex(/^\d{1,20}$/)
      .parse(p.get('product'));
    const storeId = z.coerce.number().int().parse(p.get('store'));
    scope(user, [storeId]);
    const rows = await readOracle('stock', { product, storeId });
    return NextResponse.json({
      rows,
      readAt: new Date().toISOString(),
      source: 'INTERSOLID.TAB_PRODUTO_LOJA.QTD_EST_ATUAL',
      definition:
        'Quantidade de estoque atual registrada por produto e loja. Não representa disponibilidade líquida, ruptura ou estoque valorizado.',
    });
  } catch (e) {
    return fail(e);
  }
}
