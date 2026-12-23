import { z } from 'zod';
export const date = z.iso.date();
export const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const money = z.string().regex(/^\d{1,14}(\.\d{1,2})?$/);
const amount = z.string().regex(/^\d{1,14}(\.\d{1,6})?$/);
export const targetInput = z
  .object({
    id: z.string().min(1).max(128).optional(),
    storeId: z.number().int().positive(),
    sectionId: z.number().int().min(0).default(0),
    month,
    kind: z
      .string()
      .regex(
        /^(sales|margin|loss|loss_visible|loss_invisible|growth|efficiency|stock_turnover|stock_days|payment_days|receipt_days|financial_cycle|custom_[a-f0-9]{32})$/,
      ),
    unit: z.enum(['percentage', 'currency', 'quantity', 'ratio', 'days']).optional(),
    manualValue: z
      .string()
      .regex(/^-?\d{1,14}(\.\d{1,6})?$/)
      .nullable()
      .optional(),
    evidenceNote: z.string().trim().max(300).optional(),
    referenceId: z.string().optional(),
    methodologyConfirmed: z.boolean().optional(),
    value: amount,
    version: z.number().int().positive().optional(),
  })
  .strict()
  .refine((v) => !v.id || v.version !== undefined, 'Informe a versão da meta.')
  .refine(
    (v) =>
      !(
        v.unit === 'percentage' ||
        (!v.unit &&
          ['margin', 'loss', 'loss_visible', 'loss_invisible', 'efficiency'].includes(v.kind))
      ) ||
      v.kind === 'growth' ||
      Number(v.value) <= 100,
    'Percentual deve estar entre 0 e 100',
  );
export const planInput = z
  .object({
    storeId: z.number().int().positive(),
    sectionId: z.number().int().min(0).default(0),
    month,
    forecastCogs: amount,
    openingStock: amount,
    desiredStock: amount,
    pendingReceipts: amount,
    approved: amount,
    used: amount,
    valuation: z.string().trim().min(5).max(200),
    version: z.number().int().positive().optional(),
  })
  .strict();
export const periodInput = z
  .object({ start: date, end: date })
  .refine(
    (v) => v.end >= v.start && (Date.parse(v.end) - Date.parse(v.start)) / 86400000 <= 366,
    'Período inválido ou superior a 366 dias',
  );
export const reportPeriodInput = z
  .object({ start: date, end: date })
  .refine(
    (v) => v.end >= v.start && (Date.parse(v.end) - Date.parse(v.start)) / 86400000 <= 396,
    'Período inválido ou superior a 397 dias.',
  );
