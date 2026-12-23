import { NextResponse } from 'next/server';
import { z } from 'zod';
import { reportPeriodInput } from '@/domain/validation';
import { localDay } from '@/domain/sync-jobs';
import { requirePermission } from '@/server/auth';
import { auditExport, exportFormat, spreadsheet } from '@/server/export';
import { fail } from '@/server/http';
import { horizontalReport } from '@/server/horizontal';
import { salesScope } from '@/server/sales';

export async function GET(request: Request) {
  try {
    const actor = await requirePermission('finance:read');
    const params = new URL(request.url).searchParams;
    const { start, end, storeIds, sectionId } = await salesScope(actor, params);
    const base = reportPeriodInput.parse({
      start: params.get('baseStart'),
      end: params.get('baseEnd'),
    });
    z.string()
      .refine((day) => day <= localDay(), 'Selecione um período até hoje.')
      .parse(base.end);
    const format = exportFormat(params);
    const report = await horizontalReport({
      base,
      comparison: { start, end },
      storeIds,
      sectionId,
    });
    if (!format) return NextResponse.json(report);
    await auditExport(actor.id, 'Horizontal', { base, start, end, storeIds, sectionId });
    return spreadsheet('analise-horizontal', format, [
      [
        'Base',
        report.base.start,
        report.base.end,
        'Comparação',
        report.comparison.start,
        report.comparison.end,
      ],
      [
        'Indicador',
        'Base',
        'Comparação',
        'Variação absoluta',
        'Variação (%)',
        'Variação (p.p.)',
        'Índice (base 100)',
        'Observação',
      ],
      ...report.indicators.map((row) => [
        row.name,
        row.base,
        row.comparison,
        row.absolute,
        row.percentage,
        row.points,
        row.index,
        row.reason,
      ]),
    ]);
  } catch (error) {
    return fail(error);
  }
}
