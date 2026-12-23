import { NextResponse } from 'next/server';
import { requirePermission } from '@/server/auth';
import { cycleReport } from '@/server/cycle';
import { auditExport, exportFormat, spreadsheet } from '@/server/export';
import { ApiError, fail } from '@/server/http';
import { salesScope } from '@/server/sales';

export async function GET(request: Request) {
  try {
    const actor = await requirePermission('finance:read');
    const params = new URL(request.url).searchParams;
    const { start, end, storeIds } = await salesScope(actor, params);
    const format = exportFormat(params);
    const report = await cycleReport({ start, end, storeIds }, params.get('summary') === 'yes');
    if (!format) return NextResponse.json(report);
    if (!report.complete || !report.network || !report.period)
      throw new ApiError(409, 'COVERAGE', 'Aguarde a atualização do período antes de exportar.');
    await auditExport(actor.id, 'Cycle', { start, end, storeIds });
    const measures = [
      ['Estoque médio (R$)', 'stock'],
      ['CMV (R$)', 'cogs'],
      ['Fornecedores médio (R$)', 'payables'],
      ['Compras líquidas (R$)', 'netPurchases'],
      ['Recebíveis médio (R$)', 'receivables'],
      ['Vendas a prazo (R$)', 'creditSales'],
      ['PME (dias)', 'stockDays'],
      ['PMP (dias)', 'paymentDays'],
      ['PMR (dias)', 'receiptDays'],
      ['Ciclo operacional (dias)', 'operating'],
      ['Ciclo financeiro (dias)', 'financial'],
    ] as const;
    const { network, period } = report;
    return spreadsheet('ciclo-financeiro', format, [
      ['Início', period.start, 'Fim', period.end, 'Dias', period.days],
      ['Medida', 'Consolidado', ...report.stores.map((row) => `Loja ${row.storeId}`)],
      ...measures.map(([name, key]) => [
        name,
        network[key],
        ...report.stores.map((row) => row[key]),
      ]),
      [],
      [
        'Fornecedor',
        'Compras (R$)',
        'Participação (%)',
        'Saldo médio (R$)',
        'Prazo contratado',
        'Prazo efetivo',
      ],
      ...report.suppliers.map((row) => [
        row.name,
        row.purchases,
        row.share,
        row.balance,
        row.contract,
        row.actual,
      ]),
    ]);
  } catch (error) {
    return fail(error);
  }
}
