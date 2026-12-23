import { NextResponse } from 'next/server';
import writeExcelFile from 'write-excel-file/node';
import { requirePermission } from '@/server/auth';
import { analytics } from '@/server/analytics';
import { salesReport, salesScope } from '@/server/sales';
import { db } from '@/server/db';
import { ApiError, fail } from '@/server/http';
function safeCsv(value: unknown) {
  let s = String(value ?? '');
  if (/^[\s]*[=+@\-]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const user = await requirePermission('sales:read');
    const commercial =
      params.get('basis') === 'solidus' ? await salesReport(await salesScope(user, params)) : null;
    const legacy = commercial ? null : await analytics(user, params);
    const data = commercial ?? legacy!;
    const rows = commercial
      ? [
          ['Data', 'Loja', 'Vendas (R$)', 'Reposição (R$)', 'Origem'],
          ...commercial.stores.flatMap((store) =>
            store.daily.map((row) => [
              row.date,
              store.storeId,
              row.sales === null ? null : Number(row.sales),
              row.replacementCost === null ? null : Number(row.replacementCost),
              commercial.sourceVersion,
            ]),
          ),
          [
            'Total',
            '',
            commercial.sales === null ? null : Number(commercial.sales),
            commercial.replacementCost === null ? null : Number(commercial.replacementCost),
            commercial.sourceVersion,
          ],
        ]
      : [
          ['Loja', 'Seção', 'Valor PDV (BRL)', 'Situação', 'Origem', 'Atualização'],
          ...legacy!.breakdown.map((r) => [
            r.storeId,
            r.sectionName,
            r.sales == null ? null : Number(r.sales),
            data.complete ? 'Provisório' : 'Provisório · cobertura incompleta',
            legacy!.source,
            data.lastUpdate?.toISOString() ?? '',
          ]),
        ];
    await db.audit.create({
      data: {
        actorId: user.id,
        action: 'export',
        entity: 'Analytics',
        entityId: `${data.start}:${data.end}`,
        after: {
          start: data.start,
          end: data.end,
          storeIds: commercial?.storeIds ?? legacy!.stores.map((s) => s.id),
          complete: data.complete,
          basis: commercial ? 'solidus' : 'pdv',
        },
      },
    });
    const format = params.get('format') || 'csv';
    if (format === 'csv')
      return new NextResponse('\uFEFF' + rows.map((r) => r.map(safeCsv).join(';')).join('\r\n'), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="salina-bi.csv"',
          'Cache-Control': 'no-store',
        },
      });
    if (format !== 'xlsx') throw new ApiError(400, 'FORMAT', 'Formato não suportado.');
    const cells = [
      ['Período', `${data.start} a ${data.end}`],
      ['Cobertura', data.complete ? 'Completa' : 'Parcial: há períodos sem sincronização'],
      ...rows,
    ].map((row, index) =>
      row.map((value) => ({
        value: value ?? 'Indisponível',
        type: typeof value === 'number' ? Number : String,
        ...(index === 2 ? { fontWeight: 'bold' as const } : {}),
      })),
    );
    const buffer = await writeExcelFile(cells, {
      sheet: 'Vendas',
      columns: Array.from({ length: 6 }, () => ({ width: 28 })),
    }).toBuffer();
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="salina-bi.xlsx"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return fail(e);
  }
}
