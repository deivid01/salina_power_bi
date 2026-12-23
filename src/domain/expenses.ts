import Decimal from 'decimal.js';
import { z } from 'zod';
import { allocateCents } from './financial';
import { networkStores } from './access';
import { date, month, money } from './validation';

export const expenseStores = networkStores;
const store = z
  .number()
  .int()
  .refine((n) => expenseStores.includes(n as 1));
const nonnegativeMoney = z.string().regex(/^\d{1,14}(\.\d{1,2})?$/);
export const allocationRule = z
  .object({
    mode: z.enum(['equal', 'percentage', 'manual']),
    parts: z
      .array(
        z
          .object({
            storeId: store,
            costCenter: z.string().trim().min(1).max(80),
            value: z
              .string()
              .regex(/^\d{1,14}(\.\d{1,6})?$/)
              .default('0'),
          })
          .strict(),
      )
      .min(1)
      .max(40),
  })
  .strict();
export const expenseFields = z
  .object({
    description: z.string().trim().min(3).max(200),
    category: z.string().trim().min(2).max(80),
    costCenter: z.string().trim().min(1).max(80),
    storeId: store.nullable(),
    amount: money.refine((v) => new Decimal(v).gt(0), 'Informe um valor positivo.'),
    sensitive: z.boolean().default(false),
    allocation: allocationRule.nullable().optional().default(null),
    corporate: z.boolean().optional().default(false),
  })
  .strict();
export const expenseWrite = expenseFields
  .extend({
    competence: month,
    dueDate: date,
    paymentDate: date.nullable().default(null),
    status: z.enum(['pending', 'paid']),
  })
  .strict()
  .superRefine((v, ctx) => {
    if ((v.status === 'paid') !== (v.paymentDate !== null))
      ctx.addIssue({
        code: 'custom',
        path: ['paymentDate'],
        message: 'Informe a data somente para despesas pagas.',
      });
  });
export type ExpenseFields = z.infer<typeof expenseFields>;
export type AllocationRule = z.infer<typeof allocationRule>;
export function expenseDistribution(input: ExpenseFields) {
  const total = new Decimal(input.amount);
  if (input.corporate) {
    if (input.storeId !== null || input.allocation)
      throw new Error('Despesa corporativa não pode ter loja ou rateio.');
    return [];
  }
  if (!input.allocation) {
    if (input.storeId === null) throw new Error('Selecione a loja da despesa.');
    return [];
  }
  if (input.storeId !== null) throw new Error('Despesa rateada não deve ter uma loja única.');
  const { parts, mode } = input.allocation;
  const ordered = [...parts].sort(
    (a, b) =>
      a.storeId - b.storeId ||
      (a.costCenter < b.costCenter ? -1 : a.costCenter > b.costCenter ? 1 : 0),
  );
  if (new Set(ordered.map((p) => `${p.storeId}:${p.costCenter}`)).size !== parts.length)
    throw new Error('Não repita a mesma loja e centro de custo no rateio.');
  const sum = ordered.reduce((s, p) => s.plus(p.value), new Decimal(0));
  if (mode === 'percentage' && !sum.eq(100))
    throw new Error('Os percentuais devem totalizar exatamente 100%.');
  if (mode === 'manual') {
    if (ordered.some((p) => !nonnegativeMoney.safeParse(p.value).success) || !sum.eq(total))
      throw new Error(
        'Os valores das parcelas devem fechar exatamente o valor da despesa, em centavos.',
      );
    return ordered.map((p) => ({
      storeId: p.storeId,
      costCenter: p.costCenter,
      amount: new Decimal(p.value).toFixed(2),
    }));
  }
  // A posição canônica desempata por loja/centro, permitindo vários centros na mesma loja.
  const allocated = allocateCents(
    input.amount,
    ordered.map((p, i) => ({ storeId: i + 1, weight: mode === 'equal' ? '1' : p.value })),
  );
  return ordered.map((p, i) => ({
    storeId: p.storeId,
    costCenter: p.costCenter,
    amount: allocated[i].amount,
  }));
}
export function distributionStores(input: ExpenseFields) {
  return input.corporate
    ? []
    : input.allocation
      ? [...new Set(input.allocation.parts.map((p) => p.storeId))]
      : input.storeId === null
        ? []
        : [input.storeId];
}
export function brazilMonth(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
  }).format(now);
}
export function monthsBetween(start: string, end: string, limit = 12) {
  month.parse(start);
  month.parse(end);
  if (end < start) throw new Error('A competência final deve ser igual ou posterior à inicial.');
  const result: string[] = [];
  let current = start;
  while (current <= end) {
    if (result.length >= limit) throw new Error(`Selecione até ${limit} competências por geração.`);
    result.push(current);
    const year = Number(current.slice(0, 4)),
      m = Number(current.slice(5));
    if (year === 9999 && m === 12) break;
    current =
      m === 12
        ? `${String(year + 1).padStart(4, '0')}-01`
        : `${String(year).padStart(4, '0')}-${String(m + 1).padStart(2, '0')}`;
  }
  return result;
}
export const recurrenceFields = expenseFields
  .extend({
    dueDay: z.number().int().min(1).max(31),
    duePolicy: z.literal('last_day').default('last_day'),
    endMonth: month.nullable().default(null),
  })
  .strict();
export function dueDateFor(competence: string, day: number) {
  month.parse(competence);
  z.number().int().min(1).max(31).parse(day);
  const year = Number(competence.slice(0, 4)),
    m = Number(competence.slice(5));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const last = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  return `${competence}-${String(Math.min(day, last)).padStart(2, '0')}`;
}
export const recurrenceCreate = recurrenceFields.extend({ startMonth: month }).strict();
export const recurrenceChange = recurrenceFields
  .extend({ effectiveMonth: month, version: z.number().int().positive() })
  .strict();
