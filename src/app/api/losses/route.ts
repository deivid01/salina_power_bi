import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { ApiError, fail } from '@/server/http';
import { lossReport, lossScope } from '@/server/losses';
import writeXlsxFile from 'write-excel-file/node';
import { db } from '@/server/db';

export async function GET(request: Request) {
  try {
    const actor = await requirePermission('sales:read');
    const params = new URL(request.url).searchParams;
    const input = await lossScope(actor, params);
    const format = params.get('format');
    if (!format)
      return NextResponse.json(await lossReport(input, 25, params.get('summary') !== 'yes'));
    if (!['csv', 'xlsx'].includes(format))
      throw new ApiError(400, 'EXPORT_FORMAT', 'Formato de exportação inválido.');
    const result = await lossReport({ ...input, page: 1 }, 10000);
    if (!result.complete)
      throw new ApiError(
        409,
        'LOSS_COVERAGE',
        'Aguarde a atualização do período antes de exportar.',
      );
    if (result.hasNext)
      throw new ApiError(
        400,
        'EXPORT_LIMIT',
        'Reduza o período ou aplique filtros para exportar até 10.000 itens.',
      );
    await db.audit.create({
      data: {
        actorId: actor.id,
        action: 'export',
        entity: 'InventoryAdjustment',
        entityId: input.start + ':' + input.end,
        after: input,
      },
    });
    const data = [
      ['Início', input.start, 'Fim', input.end, 'Lojas', input.storeIds.join(', ')],
      [
        'Vendas (R$)',
        result.sales,
        'Quebra visível (R$)',
        result.visible.amount,
        'Quebra invisível (R$)',
        result.invisible.amount,
      ],
      ['Quebra visível (%)', result.visible.rate, 'Quebra invisível (%)', result.invisible.rate],
      [
        'Código',
        'Produto',
        'Seção',
        'Grupo',
        'Subgrupo',
        'Ajuste',
        'Tipo',
        'Quantidade ajustada',
        'Unidade',
        'Valor sem imposto',
        'Custo médio',
        'Custo de reposição',
        'Preço de venda',
      ],
      ...result.products.map((row) => [
        row.productId,
        row.productName,
        row.sectionId,
        row.groupId,
        row.subgroupId,
        row.code,
        row.type === 'visible' ? 'Visível' : 'Invisível',
        row.quantity,
        row.unit,
        row.withoutTax,
        row.averageCost,
        row.replacementCost,
        row.retail,
      ]),
    ];
    const headers = {
      'Content-Disposition': 'attachment; filename="quebras.' + format + '"',
      'Cache-Control': 'no-store',
    };
    if (format === 'csv') {
      const csv = data
        .map((row) =>
          row
            .map((cell) => {
              let value = String(cell ?? '');
              if (/^\s*[=+@-]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value)) value = "'" + value;
              return '"' + value.replaceAll('"', '""') + '"';
            })
            .join(';'),
        )
        .join('\r\n');
      return new Response('\uFEFF' + csv, {
        headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8' },
      });
    }
    const file = await writeXlsxFile(
      data.map((row) => row.map((value) => ({ value: value ?? '' }))),
    ).toBuffer();
    return new Response(new Uint8Array(file), {
      headers: {
        ...headers,
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
    });
  } catch (error) {
    return fail(error);
  }
}
