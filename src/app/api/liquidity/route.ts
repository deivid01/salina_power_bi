import { NextResponse } from 'next/server';
import { month } from '@/domain/validation';
import { requirePermission } from '@/server/auth';
import { auditExport, exportFormat, spreadsheet } from '@/server/export';
import { ApiError, fail } from '@/server/http';
import { liquidityReport } from '@/server/liquidity';

const status = { closed: 'Encerrado', provisional: 'Provisório', open: 'Aberto' };
export async function GET(request: Request) {
  try {
    const actor = await requirePermission('finance:read');
    const params = new URL(request.url).searchParams;
    const optional = (key: string) => (params.get(key) ? month.parse(params.get(key)) : undefined);
    const input = { month: optional('month'), compare: optional('compareMonth') };
    const format = exportFormat(params);
    const report = await liquidityReport(input);
    if (!format) return NextResponse.json(report);
    const { current, comparison } = report;
    if (!current)
      throw new ApiError(409, 'COVERAGE', 'Aguarde a atualização do mês antes de exportar.');
    await auditExport(actor.id, 'Liquidity', { month: report.selected, compare: report.compared });
    const line = (name: string, key: keyof typeof current) => [
      name,
      current[key] as string | null,
      (comparison?.[key] ?? null) as string | null,
    ];
    return spreadsheet('liquidez', format, [
      ['Indicador', current.month, comparison?.month],
      ['Situação', status[current.status], comparison && status[comparison.status]],
      line('Liquidez corrente', 'current'),
      line('Liquidez seca', 'quick'),
      line('Liquidez imediata', 'immediate'),
      line('Liquidez geral', 'general'),
      line('Capital de giro líquido (R$)', 'workingCapital'),
      line('Ativo circulante (R$)', 'currentAssets'),
      line('Estoques (R$)', 'inventories'),
      line('Caixa e equivalentes (R$)', 'cash'),
      line('Realizável a longo prazo (R$)', 'longTermReceivables'),
      line('Passivo circulante (R$)', 'currentLiabilities'),
      line('Passivo não circulante (R$)', 'nonCurrentLiabilities'),
      [],
      ['Conta', 'Descrição', 'Saldo (R$)'],
      ...[...current.assets, ...current.liabilities, ...current.longTermLiabilities].map((row) => [
        row.code,
        row.name,
        row.value,
      ]),
      [],
      ['Vencimento em ' + current.titlesDay, 'A pagar (R$)', 'A receber (R$)'],
      ...(current.titles?.payable.buckets ?? []).map((row, i) => [
        row.name,
        row.amount,
        current.titles!.receivable.buckets[i].amount,
      ]),
    ]);
  } catch (error) {
    return fail(error);
  }
}
