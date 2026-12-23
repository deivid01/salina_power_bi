import Decimal from 'decimal.js';
import { ratio, variation } from './financial';

const dayMs = 86400000;
export const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
export const shiftDay = (day: string, count: number) => isoDay(Date.parse(day) + count * dayMs);
export const dayCount = (start: string, end: string) =>
  (Date.parse(end) - Date.parse(start)) / dayMs + 1;
export const daysBetween = (start: string, end: string) =>
  Array.from({ length: Math.max(0, dayCount(start, end)) }, (_, i) => shiftDay(start, i));

export function monthWindow(month: string) {
  const start = `${month}-01`;
  const next = new Date(`${start}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const end = shiftDay(next.toISOString().slice(0, 10), -1);
  return { start, end, days: dayCount(start, end) };
}

export function targetBaselines(month: string) {
  const previousMonth = shiftDay(`${month}-01`, -1).slice(0, 7);
  const [year, m] = month.split('-');
  return {
    previousMonth: monthWindow(previousMonth),
    previousYear: monthWindow(`${Number(year) - 1}-${m}`),
  };
}

export function monetaryTarget(sales: string | null, growth: string) {
  return sales === null
    ? null
    : new Decimal(sales).mul(new Decimal(growth).div(100).plus(1)).toString();
}

export function targetProgress(
  actual: string | null,
  target: string | null,
  baseline: string | null,
) {
  return {
    achievement: ratio(actual, target),
    deviation: variation(actual, target),
    growth: variation(actual, baseline),
    remaining:
      actual === null || target === null
        ? null
        : Decimal.max(0, new Decimal(target).minus(actual)).toString(),
  };
}

export function dailyTarget(
  target: string | null,
  sales: string | null,
  days: number,
  elapsed: number,
) {
  const daily = target === null ? null : new Decimal(target).div(days).toString();
  return {
    daily,
    expectedShare: ratio(1, days),
    contribution: ratio(sales, target),
    achievement: ratio(sales, daily),
    expectedAccumulated:
      target === null ? null : new Decimal(target).mul(elapsed).div(days).toString(),
  };
}

export function accumulatedValues(values: (string | null)[]) {
  let total: Decimal | null = new Decimal(0);
  return values.map((value) => {
    total = total === null || value === null ? null : total.plus(value);
    return total?.toString() ?? null;
  });
}
