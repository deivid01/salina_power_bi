import Decimal from 'decimal.js';
import { z } from 'zod';
import { date, money, periodInput } from './validation';
import { grossMargin, ratio } from './financial';

const quantity = z.string().regex(/^\d{1,10}(\.\d{1,6})?$/);
export const cashInput = z
  .object({
    storeId: z
      .number()
      .int()
      .refine((v) => [1, 3, 4, 5].includes(v)),
    name: z.string().trim().min(2).max(100),
    startDate: date,
    endDate: date,
    openingBalance: z
      .string()
      .regex(/^-?\d{1,14}(\.\d{1,2})?$/)
      .nullable(),
    reserve: money,
    completenessConfirmed: z.boolean(),
    receiptsFactor: z
      .string()
      .regex(/^\d{1,3}(\.\d{1,4})?$/)
      .refine((v) => new Decimal(v).lte(200))
      .default('100'),
    scenario: z.enum(['conservative', 'expected', 'optimistic']).default('expected'),
    movements: z
      .array(
        z
          .object({
            id: z.string().min(1).max(100),
            date,
            direction: z.enum(['receipt', 'payment']),
            amount: money,
            description: z.string().trim().min(2).max(200),
            sourceReference: z.string().trim().min(2).max(150),
            expenseId: z.string().min(1).max(100).optional(),
          })
          .strict(),
      )
      .max(500),
    products: z
      .array(
        z
          .object({
            code: z.string().trim().min(1).max(30),
            name: z.string().trim().min(1).max(100),
            quantity,
            unitCost: quantity,
            unitPrice: quantity.nullable(),
            costSource: z.string().trim().min(8).max(250),
            stock: z
              .string()
              .regex(/^-?\d{1,10}(\.\d{1,6})?$/)
              .nullable(),
            dailySales: quantity.nullable(),
            leadDays: z.number().int().min(0).max(365),
            coverageDays: z.number().int().min(1).max(365),
            safetyStock: quantity,
          })
          .strict(),
      )
      .max(100),
    installments: z
      .array(z.object({ date, percent: z.string().regex(/^\d{1,3}(\.\d{1,6})?$/) }).strict())
      .min(1)
      .max(24),
    excludedExpenseIds: z.array(z.string().min(1).max(100)).max(200).default([]),
    exclusionReason: z.string().trim().max(300).default(''),
    revisionOf: z.string().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!periodInput.safeParse({ start: v.startDate, end: v.endDate }).success)
      ctx.addIssue({ code: 'custom', message: 'Defina um horizonte válido de até 367 dias.' });
    if (
      new Set(v.movements.map((m) => m.id)).size !== v.movements.length ||
      new Set(v.movements.map((m) => m.sourceReference)).size !== v.movements.length
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Não repita identificadores ou referências de movimentos.',
      });
    if (v.movements.some((m) => m.date < v.startDate || m.date > v.endDate))
      ctx.addIssue({ code: 'custom', message: 'Movimentos devem estar dentro do horizonte.' });
    if (v.installments.some((m) => m.date < v.startDate))
      ctx.addIssue({ code: 'custom', message: 'Parcelas não podem anteceder o saldo inicial.' });
    if (!v.installments.reduce((s, m) => s.plus(m.percent), new Decimal(0)).eq(100))
      ctx.addIssue({ code: 'custom', message: 'Parcelas devem somar 100%.' });
    if (v.excludedExpenseIds.length && v.exclusionReason.length < 8)
      ctx.addIssue({
        code: 'custom',
        message: 'Justifique a substituição de despesas por movimentos manuais.',
      });
  });
export type CashInput = z.infer<typeof cashInput>;
export type CashMovement = {
  id: string;
  date: string;
  direction: 'receipt' | 'payment';
  amount: string;
  source: string;
};
export function paymentSchedule(total: string, installments: CashInput['installments']) {
  let percent = new Decimal(0),
    previous = new Decimal(0);
  return [...installments]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((part) => {
      percent = percent.plus(part.percent);
      const cumulative = new Decimal(total)
        .mul(percent)
        .div(100)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      const amount = cumulative.minus(previous).toFixed(2);
      previous = cumulative;
      return { ...part, amount };
    });
}

export function projectCash(
  input: CashInput,
  expenses: CashMovement[] = [],
  unresolved: string[] = [],
) {
  const proposed = input.products
    .reduce((s, p) => s.plus(new Decimal(p.quantity).mul(p.unitCost)), new Decimal(0))
    .toDecimalPlaces(2);
  const schedule = paymentSchedule(proposed.toFixed(2), input.installments);
  const reasons = [...unresolved];
  if (input.openingBalance === null) reasons.push('Informe saldo disponível na data inicial.');
  if (!input.completenessConfirmed)
    reasons.push('Confirme a inclusão dos recebimentos e obrigações do horizonte.');
  if (schedule.some((p) => p.date > input.endDate))
    reasons.push('Amplie o horizonte para incluir todas as parcelas da compra.');
  const movements: CashMovement[] = [
    ...input.movements.map((m) => ({
      ...m,
      source: `manual:${m.sourceReference}`,
      amount:
        m.direction === 'receipt'
          ? new Decimal(m.amount).mul(input.receiptsFactor).div(100).toFixed(2)
          : m.amount,
    })),
    ...expenses,
  ];
  let balance = new Decimal(input.openingBalance ?? 0);
  let paid = new Decimal(0),
    fraction = new Decimal(0);
  let minimum = balance,
    baseMinimum = balance;
  let shortageDate: string | null = balance.lt(input.reserve) ? input.startDate : null;
  let capacity: Decimal | null = null;
  const days = [];
  for (
    let time = Date.parse(input.startDate);
    time <= Date.parse(input.endDate);
    time += 86400000
  ) {
    const day = new Date(time).toISOString().slice(0, 10);
    const receipts = movements
      .filter((m) => m.date === day && m.direction === 'receipt')
      .reduce((s, m) => s.plus(m.amount), new Decimal(0));
    const payments = movements
      .filter((m) => m.date === day && m.direction === 'payment')
      .reduce((s, m) => s.plus(m.amount), new Decimal(0));
    const opening = balance.minus(paid);
    balance = balance.plus(receipts).minus(payments);
    const purchase = schedule
      .filter((p) => p.date === day)
      .reduce((s, p) => s.plus(p.amount), new Decimal(0));
    paid = paid.plus(purchase);
    fraction = fraction.plus(
      schedule
        .filter((p) => p.date === day)
        .reduce((s, p) => s.plus(p.percent).div(1), new Decimal(0))
        .div(100),
    );
    const after = balance.minus(paid);
    minimum = Decimal.min(minimum, after);
    baseMinimum = Decimal.min(baseMinimum, balance);
    if (after.lt(input.reserve) && !shortageDate) shortageDate = day;
    if (fraction.gt(0))
      capacity =
        capacity === null
          ? balance.minus(input.reserve).mul(100).plus('0.5').div(fraction).ceil().minus(1).div(100)
          : Decimal.min(
              capacity,
              balance
                .minus(input.reserve)
                .mul(100)
                .plus('0.5')
                .div(fraction)
                .ceil()
                .minus(1)
                .div(100),
            );
    days.push({
      date: day,
      opening: opening.toFixed(2),
      receipts: receipts.toFixed(2),
      payments: payments.toFixed(2),
      purchase: purchase.toFixed(2),
      before: balance.toFixed(2),
      after: after.toFixed(2),
    });
  }
  const complete = reasons.length === 0;
  const affordable =
    complete && capacity !== null
      ? Decimal.max(0, baseMinimum.lt(input.reserve) ? 0 : capacity)
          .toDecimalPlaces(2, Decimal.ROUND_FLOOR)
          .toFixed(2)
      : null;
  return {
    classification: 'manual_forecast',
    complete,
    reasons,
    proposed: proposed.toFixed(2),
    capacity: affordable,
    minimum: complete ? minimum.toFixed(2) : null,
    shortageDate: complete ? shortageDate : null,
    days: input.openingBalance === null ? [] : days,
    schedule,
    movements,
    receipts: movements
      .filter((m) => m.direction === 'receipt')
      .reduce((s, m) => s.plus(m.amount), new Decimal(0))
      .toFixed(2),
    commitments: movements
      .filter((m) => m.direction === 'payment')
      .reduce((s, m) => s.plus(m.amount), new Decimal(0))
      .toFixed(2),
    products: input.products.map((p) => ({
      ...p,
      total: new Decimal(p.quantity).mul(p.unitCost).toFixed(2),
      commercialMargin: grossMargin(p.unitPrice, p.unitCost),
      markup: ratio(
        p.unitPrice === null ? null : new Decimal(p.unitPrice).minus(p.unitCost),
        p.unitCost,
      ),
      replenishment:
        p.dailySales === null || p.stock === null
          ? null
          : Decimal.max(
              0,
              new Decimal(p.dailySales)
                .mul(p.leadDays + p.coverageDays)
                .plus(p.safetyStock)
                .minus(p.stock),
            )
              .toDecimalPlaces(3, Decimal.ROUND_UP)
              .toFixed(3),
    })),
  };
}
