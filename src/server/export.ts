import writeXlsxFile from 'write-excel-file/node';
import type { Prisma } from '@/generated/prisma/client';
import { db } from './db';
import { ApiError } from './errors';

type Cell = string | number | null | undefined;
export function exportFormat(params: URLSearchParams) {
  const format = params.get('format');
  if (!format) return null;
  if (format !== 'csv' && format !== 'xlsx')
    throw new ApiError(400, 'EXPORT_FORMAT', 'Formato de exportação inválido.');
  return format;
}
const numeric = /^-?\d+(\.\d+)?$/;
// Colunas de texto preservam códigos com zeros à esquerda; as demais viram números na planilha.
export async function spreadsheet(
  name: string,
  format: 'csv' | 'xlsx',
  rows: Cell[][],
  textColumns: number[] = [],
) {
  const headers = {
    'Content-Disposition': `attachment; filename="${name}.${format}"`,
    'Cache-Control': 'no-store',
  };
  if (format === 'csv') {
    const csv = rows
      .map((row) =>
        row
          .map((cell) => {
            let value = String(cell ?? '');
            if (/^\s*[=+@-]/.test(value) && !numeric.test(value)) value = "'" + value;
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
    rows.map((row) =>
      row.map((cell, column) => {
        const value = cell ?? '';
        return typeof value === 'string' && numeric.test(value) && !textColumns.includes(column)
          ? { value: Number(value), type: Number }
          : { value };
      }),
    ),
  ).toBuffer();
  return new Response(new Uint8Array(file), {
    headers: {
      ...headers,
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  });
}
export const auditExport = (actorId: string, entity: string, scope: Prisma.InputJsonValue) =>
  db.audit.create({
    data: { actorId, action: 'export', entity, entityId: entity, after: scope },
  });
