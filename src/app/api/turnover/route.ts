import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { auditExport, exportFormat, spreadsheet } from '@/server/export';
import { ApiError, fail } from '@/server/http';
import { turnoverReport, turnoverScope } from '@/server/turnover';
import { db } from '@/server/db';

const exportLimit = 40000;
export async function GET(request: Request) {
  try {
    const actor = await requirePermission('sales:read');
    const params = new URL(request.url).searchParams;
    const input = await turnoverScope(actor, params);
    const format = exportFormat(params);
    if (!format) return NextResponse.json(await turnoverReport(input));
    const report = await turnoverReport({ ...input, page: 1 }, exportLimit);
    if (!report.complete || !report.detail)
      throw new ApiError(409, 'COVERAGE', 'Aguarde a atualização do período antes de exportar.');
    if (report.total > exportLimit)
      throw new ApiError(400, 'EXPORT_LIMIT', 'Aplique filtros para exportar até 40.000 itens.');
    await auditExport(actor.id, 'Turnover', input);
    const sections = new Map((await db.section.findMany()).map((row) => [row.id, row.name]));
    return spreadsheet(
      'giro-de-estoque',
      format,
      [
        ['Início', report.detail.start, 'Fim', report.detail.end, 'Dias', report.detail.days],
        ['Lojas', input.storeIds.join(', '), 'Estoque atual em', report.closingDay],
        [
          'Código',
          'Produto',
          'Seção',
          'Unidade',
          'Estoque atual (quantidade)',
          'Estoque atual (R$)',
          'Estoque médio (quantidade)',
          'Estoque médio (R$)',
          'Quantidade vendida',
          'CMV (R$)',
          'Giro',
          'Tempo médio (dias)',
          'Cobertura (dias)',
          'Última venda',
        ],
        ...report.products.map((row) => [
          row.productId,
          row.productName,
          sections.get(row.sectionId) ?? row.sectionId,
          row.unit,
          row.closingQuantity,
          row.closingValue,
          row.averageQuantity,
          row.averageValue,
          row.soldQuantity,
          row.cogs,
          row.turnover,
          row.stockDays,
          row.coverageDays,
          row.lastSale,
        ]),
      ],
      [0, 1],
    );
  } catch (error) {
    return fail(error);
  }
}
