import Decimal from 'decimal.js';
import type { Actor } from '@/domain/access';
import { cashInput, projectCash, type CashMovement } from '@/domain/cash';
import { db } from './db';
import { scope } from './auth';
import { snapshot } from './audit';
import { ApiError } from './http';
import { monthsBetween } from '@/domain/expenses';

export async function simulateCash(user: Actor, body: unknown, save = false) {
  const input = cashInput.parse(body);
  scope(user, [input.storeId]);
  const expenses = await db.expense.findMany({
    where: {
      deletedAt: null,
      OR: [
        { status: 'pending', dueDate: { lte: input.endDate } },
        { status: 'paid', paymentDate: { gte: input.startDate, lte: input.endDate } },
      ],
      AND: [
        {
          OR: [
            { storeId: input.storeId, allocationMode: 'none' },
            { allocations: { some: { storeId: input.storeId } } },
            { allocationMode: 'corporate' },
          ],
        },
      ],
    },
    include: { allocations: true },
    take: 5001,
  });
  if (expenses.length > 5000)
    throw new ApiError(400, 'EXPENSE_LIMIT', 'Reduza o horizonte: há mais de 5.000 despesas.');
  if (input.excludedExpenseIds.some((id) => !expenses.some((e) => e.id === id)))
    throw new ApiError(
      400,
      'INVALID_EXPENSE',
      'A despesa substituída não pertence ao horizonte e à loja.',
    );
  for (const movement of input.movements) {
    if (movement.expenseId || movement.sourceReference.startsWith('expense:')) {
      const id = movement.expenseId || movement.sourceReference.split(':')[1];
      if (!input.excludedExpenseIds.includes(id))
        throw new ApiError(
          400,
          'DUPLICATE_EXPENSE',
          'Uma despesa vinculada manualmente deve ser substituída explicitamente para não contar duas vezes.',
        );
    }
  }
  const movements: CashMovement[] = [],
    unresolved: string[] = [];
  for (const id of input.excludedExpenseIds)
    if (
      !input.movements.some(
        (m) =>
          m.direction === 'payment' &&
          (m.expenseId === id || m.sourceReference.split(':')[1] === id),
      )
    )
      throw new ApiError(
        400,
        'MISSING_REPLACEMENT',
        'Cada despesa substituída exige um movimento de pagamento vinculado.',
      );
  const months = monthsBetween(input.startDate.slice(0, 7), input.endDate.slice(0, 7), 14);
  const [models, generated] = await Promise.all([
    db.recurringExpense.findMany({
      where: { status: 'active', startMonth: { lte: months.at(-1) } },
      include: { revisions: { orderBy: { effectiveMonth: 'desc' } } },
      take: 1001,
    }),
    db.expense.findMany({
      where: { recurrenceId: { not: null }, competence: { in: months } },
      select: { recurrenceId: true, competence: true },
      take: 15001,
    }),
  ]);
  if (models.length > 1000 || generated.length > 15000)
    unresolved.push(
      'Reduza o horizonte ou confira os modelos recorrentes: limite de conferência excedido.',
    );
  for (const model of models)
    for (const month of months) {
      const revision = model.revisions.find((r) => r.effectiveMonth <= month);
      const rule = revision?.data as { endMonth?: string | null } | undefined;
      if (
        model.startMonth <= month &&
        revision &&
        (revision.corporate || revision.storeIds.includes(input.storeId)) &&
        (!rule?.endMonth || rule.endMonth >= month) &&
        !generated.some((e) => e.recurrenceId === model.id && e.competence === month)
      )
        unresolved.push(`Gere a despesa recorrente de ${month} antes de concluir esta projeção.`);
    }
  for (const e of expenses) {
    if (input.excludedExpenseIds.includes(e.id)) continue;
    if (e.allocationMode === 'corporate') {
      unresolved.push(
        `Despesa corporativa sem atribuição de caixa: ${e.description}. Registre a parcela da loja e justifique a substituição.`,
      );
      continue;
    }
    const date = e.status === 'paid' ? e.paymentDate! : e.dueDate;
    if (date < input.startDate) {
      unresolved.push(`Defina nova data de pagamento da despesa vencida ${e.description}.`);
      continue;
    }
    const amount = e.allocations.length
      ? e.allocations
          .filter((a) => a.storeId === input.storeId)
          .reduce((s, a) => s.plus(a.amount.toString()), new Decimal(0))
          .toFixed(2)
      : e.amount.toFixed(2);
    movements.push({ id: e.id, date, direction: 'payment', amount, source: `expense:${e.id}` });
  }
  const result = projectCash(input, movements, unresolved);
  if (!save)
    return {
      input,
      result,
      expenses: expenses.map((e) => ({
        id: e.id,
        description: e.description,
        dueDate: e.dueDate,
        status: e.status,
        allocationMode: e.allocationMode,
      })),
    };
  if (
    input.revisionOf &&
    !(await db.cashScenario.findFirst({ where: { id: input.revisionOf, storeId: input.storeId } }))
  )
    throw new ApiError(
      400,
      'INVALID_REVISION',
      'Simulação anterior não encontrada para esta loja.',
    );
  const row = await db.$transaction(async (tx) => {
    const row = await tx.cashScenario.create({
      data: {
        storeId: input.storeId,
        name: input.name,
        startDate: input.startDate,
        endDate: input.endDate,
        openingBalance: input.openingBalance,
        reserve: input.reserve,
        input: snapshot(input),
        result: snapshot(result),
        revisionOf: input.revisionOf,
        createdBy: user.id,
      },
    });
    await tx.audit.create({
      data: {
        actorId: user.id,
        action: 'simulate',
        entity: 'CashScenario',
        entityId: row.id,
        after: snapshot({ input, result }),
      },
    });
    return row;
  });
  return { input, result, id: row.id, createdAt: row.createdAt };
}
