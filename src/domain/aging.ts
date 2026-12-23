import Decimal from 'decimal.js';
export const agingBuckets = [
  { id: 'due7', name: 'Vence em até 7 dias', overdue: false, from: -7, to: 0 },
  { id: 'due30', name: 'Vence em 8 a 30 dias', overdue: false, from: -30, to: -8 },
  { id: 'due60', name: 'Vence em 31 a 60 dias', overdue: false, from: -60, to: -31 },
  { id: 'due61', name: 'Vence após 60 dias', overdue: false, from: -Infinity, to: -61 },
  { id: 'late30', name: 'Vencido há 1 a 30 dias', overdue: true, from: 1, to: 30 },
  { id: 'late90', name: 'Vencido há 31 a 90 dias', overdue: true, from: 31, to: 90 },
  { id: 'late365', name: 'Vencido há 91 a 365 dias', overdue: true, from: 91, to: 365 },
  { id: 'lateOld', name: 'Vencido há mais de 1 ano', overdue: true, from: 366, to: Infinity },
] as const;
// Dias decorridos do vencimento até a data-base: zero ou negativo ainda não venceu.
export function aging(rows: { days: number; amount: string }[]) {
  const total = (items: typeof rows) =>
    items.reduce((sum, row) => sum.plus(row.amount), new Decimal(0)).toFixed(6);
  return {
    total: total(rows),
    overdue: total(rows.filter((row) => row.days > 0)),
    buckets: agingBuckets.map(({ id, name, overdue, from, to }) => ({
      id,
      name,
      overdue,
      amount: total(rows.filter((row) => row.days >= from && row.days <= to)),
    })),
  };
}
