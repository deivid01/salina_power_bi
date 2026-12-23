import Decimal from 'decimal.js';
import { z } from 'zod';
import type { Actor } from '@/domain/access';
import { can } from '@/domain/access';
import {
  distributionStores,
  expenseDistribution,
  expenseWrite,
  type ExpenseFields,
} from '@/domain/expenses';
import { month } from '@/domain/validation';
import { Prisma } from '@/generated/prisma/client';
import { db } from './db';
import { scope } from './auth';
import { ApiError } from './http';
import { snapshot } from './audit';
import { storeIds } from '@/domain/filters';

export const withAllocations = {
  allocations: { orderBy: [{ storeId: 'asc' as const }, { costCenter: 'asc' as const }] },
};
type ExpenseRecord = Prisma.ExpenseGetPayload<{ include: typeof withAllocations }>;
export function corporateAccess(user: Actor) {
  return can(user, 'expenses:read');
}
export function validateDistribution(user: Actor, input: ExpenseFields) {
  if (input.corporate && !corporateAccess(user))
    throw new ApiError(
      403,
      'CORPORATE_SCOPE',
      'Seu acesso não permite despesas corporativas sem rateio.',
    );
  scope(user, distributionStores(input));
  try {
    return expenseDistribution(input);
  } catch (e) {
    throw new ApiError(400, 'ALLOCATION', (e as Error).message);
  }
}
export function writableExpense(user: Actor, row: ExpenseRecord) {
  return can(user, 'expenses:write') && !row.deletedAt;
}
function requireExistingAccess(
  user: Actor,
  row: ExpenseRecord | null,
): asserts row is ExpenseRecord {
  if (!row || row.deletedAt) throw new ApiError(404, 'NOT_FOUND', 'Despesa não encontrada.');
  if (!writableExpense(user, row))
    throw new ApiError(
      403,
      'EXPENSE_SCOPE',
      'A edição exige acesso a todas as lojas participantes e aos dados sensíveis do lançamento.',
    );
}
export function expenseData(input: ExpenseFields) {
  return {
    description: input.description,
    category: input.category,
    costCenter: input.costCenter,
    storeId: input.storeId,
    amount: input.amount,
    sensitive: input.sensitive,
    allocationMode: input.corporate ? 'corporate' : (input.allocation?.mode ?? 'none'),
    allocationConfig: input.allocation ? snapshot(input.allocation) : null,
  };
}
export async function createExpense(user: Actor, body: unknown) {
  const input = expenseWrite.parse(body);
  const allocations = validateDistribution(user, input);
  return db.$transaction(async (tx) => {
    const { allocationConfig, ...data } = expenseData(input);
    const row = await tx.expense.create({
      data: {
        ...data,
        allocationConfig: allocationConfig ?? undefined,
        competence: input.competence,
        dueDate: input.dueDate,
        paymentDate: input.paymentDate,
        status: input.status,
        allocations: { create: allocations },
      },
      include: withAllocations,
    });
    await tx.audit.create({
      data: {
        actorId: user.id,
        action: 'create',
        entity: 'Expense',
        entityId: row.id,
        after: snapshot(row),
      },
    });
    return {
      ...row,
      allocation: input.allocation,
      corporate: input.corporate,
      canEdit: true,
      isPartial: false,
    };
  });
}
export async function changeExpense(user: Actor, id: string, body: unknown, remove = false) {
  const object = z.record(z.string(), z.unknown()).parse(body);
  const version = z.number().int().positive().parse(object.version);
  const input = remove
    ? null
    : expenseWrite.parse(
        Object.fromEntries(Object.entries(object).filter(([k]) => k !== 'version')),
      );
  if (remove) z.object({ version: z.number() }).strict().parse(object);
  const allocations = input ? validateDistribution(user, input) : [];
  return db.$transaction(async (tx) => {
    const before = await tx.expense.findUnique({ where: { id }, include: withAllocations });
    requireExistingAccess(user, before);
    if (before.recurrenceId && input && input.competence !== before.competence)
      throw new ApiError(
        400,
        'RECURRENCE_MONTH',
        'A competência de um lançamento recorrente não pode ser transferida. Edite o valor deste mês ou o modelo futuro.',
      );
    const fields = input ? expenseData(input) : null;
    const changed = await tx.expense.updateMany({
      where: { id, version, deletedAt: null },
      data: remove
        ? { deletedAt: new Date(), version: { increment: 1 } }
        : {
            ...fields!,
            allocationConfig: fields!.allocationConfig ?? Prisma.DbNull,
            competence: input!.competence,
            dueDate: input!.dueDate,
            paymentDate: input!.paymentDate,
            status: input!.status,
            version: { increment: 1 },
          },
    });
    if (!changed.count)
      throw new ApiError(409, 'CONFLICT', 'Despesa alterada em outra sessão. Recarregue os dados.');
    if (!remove) {
      await tx.expenseAllocation.deleteMany({ where: { expenseId: id } });
      if (allocations.length)
        await tx.expenseAllocation.createMany({
          data: allocations.map((p) => ({ ...p, expenseId: id })),
        });
    }
    const after = await tx.expense.findUniqueOrThrow({ where: { id }, include: withAllocations });
    await tx.audit.create({
      data: {
        actorId: user.id,
        action: remove ? 'delete' : 'update',
        entity: 'Expense',
        entityId: id,
        before: snapshot(before),
        after: snapshot(after),
      },
    });
    return {
      ...after,
      allocation: input?.allocation ?? null,
      corporate: after.allocationMode === 'corporate',
      canEdit: true,
      isPartial: false,
    };
  });
}
export async function listExpenses(user: Actor, params: URLSearchParams) {
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(10000)
    .parse(params.get('page') || 1);
  const competence = month.parse(params.get('month'));
  const query = z
    .string()
    .max(100)
    .parse(params.get('q') || '');
  const requestedStore = params.get('store');
  const stores = scope(user, storeIds(requestedStore));
  const includeCorporate = !requestedStore && corporateAccess(user);
  const where: Prisma.ExpenseWhereInput = {
    competence,
    deletedAt: null,
    description: { contains: query, mode: 'insensitive' },
    OR: [
      { allocationMode: 'none', storeId: { in: stores } },
      { allocations: { some: { storeId: { in: stores } } } },
      ...(includeCorporate ? [{ allocationMode: 'corporate' }] : []),
    ],
  };
  const [rows, total, single, split, corporate, singleStores, splitStores] = await db.$transaction([
    db.expense.findMany({
      where,
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * 25,
      take: 25,
      include: withAllocations,
    }),
    db.expense.count({ where }),
    db.expense.aggregate({ where: { ...where, allocationMode: 'none' }, _sum: { amount: true } }),
    db.expenseAllocation.aggregate({
      where: { expense: where, storeId: { in: stores } },
      _sum: { amount: true },
    }),
    db.expense.aggregate({
      where: { ...where, allocationMode: 'corporate' },
      _sum: { amount: true },
    }),
    db.expense.groupBy({
      by: ['storeId'],
      where: { ...where, allocationMode: 'none' },
      _sum: { amount: true },
    }),
    db.expenseAllocation.groupBy({
      by: ['storeId'],
      where: { expense: where, storeId: { in: stores } },
      _sum: { amount: true },
    }),
  ]);
  const visible = rows.map((row) => {
    const full = true;
    const allocations = row.allocations.filter((p) => stores.includes(p.storeId));
    const amount = row.allocations.length
      ? allocations.reduce((sum, p) => sum.plus(p.amount.toString()), new Decimal(0)).toFixed(2)
      : row.amount.toFixed(2);
    const { allocationConfig, ...safe } = row;
    return {
      ...safe,
      amount,
      allocations: allocations.map((p) => ({
        storeId: p.storeId,
        costCenter: p.costCenter,
        amount: p.amount.toFixed(2),
      })),
      ...(full
        ? {
            originalAmount: row.amount.toFixed(2),
            allocation: allocationConfig,
            corporate: row.allocationMode === 'corporate',
          }
        : { allocation: null, corporate: false }),
      canEdit: writableExpense(user, row),
      isPartial:
        !full ||
        (requestedStore !== null && row.allocations.some((p) => !stores.includes(p.storeId))),
    };
  });
  const sum = [single._sum.amount, split._sum.amount, corporate._sum.amount].reduce<Decimal>(
    (s, v) => s.plus(v?.toString() ?? '0'),
    new Decimal(0),
  );
  const totalsByStore = stores.map((storeId) => {
    const singleValue = singleStores.find((s) => s.storeId === storeId)?._sum.amount;
    const splitValue = splitStores.find((s) => s.storeId === storeId)?._sum.amount;
    return {
      storeId,
      amount:
        singleValue == null && splitValue == null
          ? null
          : new Decimal(singleValue?.toString() ?? '0')
              .plus(splitValue?.toString() ?? '0')
              .toFixed(2),
    };
  });
  return {
    rows: visible,
    total,
    page,
    pageSize: 25,
    amount: total ? sum.toFixed(2) : null,
    totalsByStore,
    corporateAmount: corporate._sum.amount?.toFixed(2) ?? null,
    corporateAvailable: corporateAccess(user),
  };
}
