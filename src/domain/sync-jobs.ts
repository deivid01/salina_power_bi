import { z } from 'zod';
import { date, periodInput, reportPeriodInput } from './validation';
import { isMonthly, monthlyDatasets } from './finance';
export const syncDefaults = {
  enabled: true,
  intervalMinutes: 2,
  financeMinutes: 60,
  accountingMinutes: 360,
  inventoryMinutes: 360,
};
export const isWorkerReady = (heartbeat: { at?: string } | undefined) =>
  !!heartbeat?.at && Math.abs(Date.now() - Date.parse(heartbeat.at)) < 30000;
export const jobInput = z
  .object({
    start: date,
    end: date,
    storeIds: z
      .array(
        z
          .number()
          .int()
          .refine((v) => [1, 3, 4, 5].includes(v)),
      )
      .min(1)
      .max(4),
    type: z
      .enum(['manual', 'historical', 'automatic', 'demand', 'refresh', 'rolling', 'reconcile'])
      .default('manual'),
    dataset: z.enum(['sales', 'losses', ...monthlyDatasets]).default('sales'),
    commercial: z.boolean().default(false),
    reprocess: z.boolean().default(false),
  })
  .strict()
  .refine(
    (v) =>
      (v.type === 'demand' || isMonthly(v.dataset) ? reportPeriodInput : periodInput).safeParse(v)
        .success && new Set(v.storeIds).size === v.storeIds.length,
    'Período ou lojas inválidos.',
  )
  .refine((v) => v.end <= localDay(), 'A sincronização de vendas não aceita datas futuras.');
export function splitSyncBatches(start: string, end: string, completedDates: string[] = []) {
  const batches: { startDate: string; endDate: string }[] = [];
  for (let t = Date.parse(start); t <= Date.parse(end); t += 86400000) {
    const day = new Date(t).toISOString().slice(0, 10);
    if (completedDates.includes(day)) continue;
    const last = batches.at(-1);
    if (
      last &&
      Date.parse(day) - Date.parse(last.endDate) === 86400000 &&
      Date.parse(day) - Date.parse(last.startDate) < 4 * 86400000
    )
      last.endDate = day;
    else batches.push({ startDate: day, endDate: day });
  }
  return batches;
}
export function missingSyncBatches(
  start: string,
  end: string,
  stores: number[],
  coverage: { date: string; storeId: number }[],
) {
  const result: { startDate: string; endDate: string; storeIds: number[] }[] = [];
  const covered = new Set(coverage.map((c) => `${c.date}:${c.storeId}`));
  for (let d = Date.parse(start); d <= Date.parse(end); d += 86400000) {
    const date = new Date(d).toISOString().slice(0, 10);
    const missing = stores.filter((id) => !covered.has(`${date}:${id}`));
    if (!missing.length) continue;
    const last = result.at(-1);
    if (
      last &&
      last.storeIds.join(',') === missing.join(',') &&
      Date.parse(date) - Date.parse(last.endDate) === 86400000 &&
      Date.parse(date) - Date.parse(last.startDate) < 4 * 86400000
    )
      last.endDate = date;
    else result.push({ startDate: date, endDate: date, storeIds: missing });
  }
  return result;
}
export const localDay = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
