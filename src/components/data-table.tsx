'use client';
import { useState } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  flexRender,
  type Cell,
  type ColumnDef,
  type RowData,
  type SortingState,
} from '@tanstack/react-table';
import type { Unit } from './analytics-format';
import { Button } from './ui/button';
import { UnitMark, Value } from './ui/table';

declare module '@tanstack/react-table' {
  // Coluna com unidade é numérica: alinha à direita e mostra a unidade só no cabeçalho.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    unit?: Unit;
    numeric?: boolean;
  }
}
const numeric = <T,>({ meta }: ColumnDef<T>) => Boolean(meta?.unit || meta?.numeric);
function content<T>(cell: Cell<T, unknown>) {
  const render = cell.column.columnDef.cell;
  const value = typeof render === 'function' ? render(cell.getContext()) : render;
  return typeof value === 'string' ? <Value>{value}</Value> : value;
}
export function DataTable<T>({
  rows,
  columns,
  paginate = true,
  empty = 'Nenhum registro para os filtros selecionados.',
}: {
  rows: T[];
  columns: ColumnDef<T>[];
  paginate?: boolean;
  empty?: React.ReactNode;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: paginate ? getPaginationRowModel() : undefined,
    initialState: { pagination: { pageSize: 10 } },
  });
  if (!rows.length && typeof empty !== 'string') return empty;
  return (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((h) => (
                  <th
                    key={h.id}
                    scope="col"
                    className={numeric(h.column.columnDef) ? 'num' : undefined}
                    aria-sort={
                      h.column.getIsSorted() === 'asc'
                        ? 'ascending'
                        : h.column.getIsSorted() === 'desc'
                          ? 'descending'
                          : 'none'
                    }
                  >
                    {h.column.getCanSort() ? (
                      <button className="sort-button" onClick={h.column.getToggleSortingHandler()}>
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        <UnitMark unit={h.column.columnDef.meta?.unit} />
                        {h.column.getIsSorted() === 'asc'
                          ? ' ↑'
                          : h.column.getIsSorted() === 'desc'
                            ? ' ↓'
                            : ''}
                      </button>
                    ) : (
                      flexRender(h.column.columnDef.header, h.getContext())
                    )}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.length ? (
              table.getRowModel().rows.map((row) => (
                <tr key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <td
                      key={cell.id}
                      className={numeric(cell.column.columnDef) ? 'num' : undefined}
                    >
                      {content(cell)}
                    </td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={columns.length} className="empty-cell">
                  {empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {paginate && rows.length > 10 && (
        <div className="table-footer">
          <span>{rows.length} registros</span>
          <div>
            <Button
              variant="ghost"
              disabled={!table.getCanPreviousPage()}
              onClick={() => table.previousPage()}
            >
              Anterior
            </Button>
            <span>
              Página {table.getState().pagination.pageIndex + 1} de {table.getPageCount()}
            </span>
            <Button
              variant="ghost"
              disabled={!table.getCanNextPage()}
              onClick={() => table.nextPage()}
            >
              Próxima
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
