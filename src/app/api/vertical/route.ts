import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { auditExport, exportFormat, spreadsheet } from '@/server/export';
import { ApiError, fail } from '@/server/http';
import { verticalReport, verticalScope } from '@/server/vertical';

const exportLimit = 60000;
export async function GET(request: Request) {
  try {
    const actor = await requirePermission('finance:read');
    const params = new URL(request.url).searchParams;
    const input = await verticalScope(actor, params);
    const format = exportFormat(params);
    if (!format)
      return NextResponse.json(await verticalReport(input, 25, params.get('summary') === 'yes'));
    const report = await verticalReport({ ...input, page: 1 }, exportLimit, true);
    if (!report.complete)
      throw new ApiError(409, 'COVERAGE', 'Aguarde a atualização do período antes de exportar.');
    await auditExport(actor.id, 'Vertical', input);
    return spreadsheet(
      'analise-vertical',
      format,
      [
        ['Início', report.period.start, 'Fim', report.period.end, 'Total (R$)', report.total],
        [
          'Código',
          'Descrição',
          'Cadastro',
          'Unidade',
          'Quantidade',
          'Vendas (R$)',
          'Participação (%)',
          'Acumulado (%)',
          'Classe ABC',
          'Lucro bruto comercial (R$)',
          'Participação no lucro (%)',
          'Margem (%)',
          'Custo de reposição (R$)',
          'Markup (%)',
        ],
        ...report.rows.map((row) => [
          row.id.split('.').at(-1)!,
          row.name,
          row.place,
          row.unit,
          row.quantity,
          row.sales,
          row.share,
          row.cumulative,
          row.abc,
          row.profit,
          row.profitShare,
          row.margin,
          row.replacementCost,
          row.markup,
        ]),
      ],
      [0, 1, 2],
    );
  } catch (error) {
    return fail(error);
  }
}
