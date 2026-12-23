import { z } from 'zod';
import { can, type Actor } from '@/domain/access';
import {
  brazilMonth,
  dueDateFor,
  monthsBetween,
  recurrenceCreate,
  recurrenceChange,
  recurrenceFields,
} from '@/domain/expenses';
import { month } from '@/domain/validation';
import type { Prisma } from '@/generated/prisma/client';
import { db } from './db';
import { snapshot } from './audit';
import { ApiError } from './http';
import { expenseData, validateDistribution, withAllocations } from './expenses';
type Tx = Prisma.TransactionClient;
const included = {
  revisions: { orderBy: [{ effectiveMonth: 'desc' as const }, { version: 'desc' as const }] },
};
type Model = Prisma.RecurringExpenseGetPayload<{ include: typeof included }>;
function ruleOf(revision: Model['revisions'][number]) {
  return recurrenceFields.parse(revision.data);
}
function requireModel(user: Actor, model: Model | null): asserts model is Model {
  if (!model) throw new ApiError(404, 'NOT_FOUND', 'Recorrência não encontrada.');
  for (const rev of model.revisions) validateDistribution(user, ruleOf(rev));
}
async function lockModel(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "RecurringExpense" WHERE id = ${id} FOR UPDATE`;
  return tx.recurringExpense.findUnique({ where: { id }, include: included });
}
function validateRange(start: string, effective: string, end: string | null) {
  if (effective < start || (end && end < effective))
    throw new ApiError(400, 'MONTH_RANGE', 'Revise as competências inicial, final e de vigência.');
}
function revisionData(
  input: z.infer<typeof recurrenceFields>,
  effectiveMonth: string,
  version: number,
) {
  return {
    version,
    effectiveMonth,
    data: snapshot(input),
    storeIds: input.corporate
      ? []
      : input.allocation
        ? [...new Set(input.allocation.parts.map((p) => p.storeId))]
        : [input.storeId!],
    sensitive: input.sensitive,
    corporate: input.corporate,
  };
}
export async function createRecurrence(user: Actor, body: unknown) {
  const { startMonth, ...input } = recurrenceCreate.parse(body);
  validateDistribution(user, input);
  validateRange(startMonth, startMonth, input.endMonth);
  return db.$transaction(async (tx) => {
    const model = await tx.recurringExpense.create({
      data: { startMonth, revisions: { create: revisionData(input, startMonth, 1) } },
      include: included,
    });
    await tx.audit.create({
      data: {
        actorId: user.id,
        action: 'create',
        entity: 'RecurringExpense',
        entityId: model.id,
        after: snapshot(model),
      },
    });
    return model;
  });
}
export async function listRecurrences(user: Actor, params: URLSearchParams) {
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(10000)
    .parse(params.get('page') || '1');
  const where: Prisma.RecurringExpenseWhereInput = {};
  const [models, total] = await db.$transaction([
    db.recurringExpense.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * 20,
      take: 20,
      include: { revisions: { orderBy: { version: 'desc' }, take: 1 } },
    }),
    db.recurringExpense.count({ where }),
  ]);
  return { rows: models, total, page, pageSize: 20 };
}
export async function changeRecurrence(user: Actor, id: string, body: unknown) {
  const object = z.record(z.string(), z.unknown()).parse(body);
  return db.$transaction(async (tx) => {
    const before = await lockModel(tx, id);
    requireModel(user, before);
    if (before.status === 'ended')
      throw new ApiError(
        409,
        'ENDED',
        'A recorrência foi encerrada. Crie outro modelo para uma nova série.',
      );
    let data: Prisma.RecurringExpenseUpdateManyMutationInput;
    let revision: ReturnType<typeof revisionData> | null = null;
    if ('status' in object) {
      const change = z
        .object({
          version: z.number().int().positive(),
          status: z.enum(['active', 'paused', 'ended']),
        })
        .strict()
        .parse(body);
      if (change.version !== before.version)
        throw new ApiError(409, 'CONFLICT', 'Recorrência alterada em outra sessão.');
      data = { status: change.status, version: { increment: 1 } };
    } else {
      const { version, effectiveMonth, ...input } = recurrenceChange.parse(body);
      if (version !== before.version)
        throw new ApiError(409, 'CONFLICT', 'Recorrência alterada em outra sessão.');
      if (effectiveMonth <= brazilMonth())
        throw new ApiError(
          400,
          'FUTURE_ONLY',
          'A alteração do modelo deve começar em uma competência futura. Para um lançamento já gerado, edite apenas a despesa.',
        );
      validateRange(before.startMonth, effectiveMonth, input.endMonth);
      validateDistribution(user, input);
      revision = revisionData(input, effectiveMonth, before.version + 1);
      data = { version: { increment: 1 } };
    }
    const changed = await tx.recurringExpense.updateMany({
      where: { id, version: before.version },
      data,
    });
    if (!changed.count)
      throw new ApiError(409, 'CONFLICT', 'Recorrência alterada em outra sessão.');
    if (revision)
      await tx.recurringExpenseRevision.create({ data: { ...revision, recurrenceId: id } });
    const after = await tx.recurringExpense.findUniqueOrThrow({ where: { id }, include: included });
    await tx.audit.create({
      data: {
        actorId: user.id,
        action: revision ? 'revise' : `status:${after.status}`,
        entity: 'RecurringExpense',
        entityId: id,
        before: snapshot(before),
        after: snapshot(after),
      },
    });
    return after;
  });
}
export async function generateRecurrence(user: Actor, id: string, body: unknown) {
  const { start, end, preview } = z
    .object({ start: month, end: month, preview: z.boolean().default(false) })
    .strict()
    .parse(body);
  if (!preview && !can(user, 'expenses:write'))
    throw new ApiError(403, 'FORBIDDEN', 'Seu perfil não permite gerar lançamentos.');
  let months: string[];
  try {
    months = monthsBetween(start, end);
  } catch (e) {
    throw new ApiError(400, 'MONTH_RANGE', (e as Error).message);
  }
  return db.$transaction(
    async (tx) => {
      const model = preview
        ? await tx.recurringExpense.findUnique({ where: { id }, include: included })
        : await lockModel(tx, id);
      requireModel(user, model);
      if (!preview && model.status !== 'active')
        throw new ApiError(
          409,
          'INACTIVE',
          'A recorrência está pausada ou encerrada. Os lançamentos existentes foram preservados.',
        );
      const rows = [];
      for (const competence of months) {
        const revision = model.revisions.find((r) => r.effectiveMonth <= competence);
        const input = revision ? ruleOf(revision) : null;
        const existing = await tx.expense.findUnique({
          where: { recurrenceId_competence: { recurrenceId: id, competence } },
          select: { id: true, amount: true, deletedAt: true },
        });
        if (existing) {
          rows.push({
            competence,
            status: existing.deletedAt ? 'deleted' : 'existing',
            expenseId: existing.id,
            amount: existing.amount.toFixed(2),
          });
          continue;
        }
        if (
          !input ||
          competence < model.startMonth ||
          (input.endMonth && competence > input.endMonth)
        ) {
          rows.push({ competence, status: 'outside' });
          continue;
        }
        const dueDate = dueDateFor(competence, input.dueDay);
        if (!dueDate) {
          rows.push({ competence, status: 'no_day' });
          continue;
        }
        const allocations = validateDistribution(user, input);
        if (preview) {
          rows.push({
            competence,
            dueDate,
            amount: input.amount,
            allocations,
            status: model.status === 'active' ? 'planned' : model.status,
          });
          continue;
        }
        const { allocationConfig, ...data } = expenseData(input);
        const expense = await tx.expense.create({
          data: {
            ...data,
            allocationConfig: allocationConfig ?? undefined,
            competence,
            dueDate,
            status: 'pending',
            paymentDate: null,
            recurrenceId: id,
            recurrenceRevisionId: revision!.id,
            allocations: { create: allocations },
          },
          include: withAllocations,
        });
        await tx.audit.create({
          data: {
            actorId: user.id,
            action: 'generate',
            entity: 'Expense',
            entityId: expense.id,
            after: snapshot(expense),
          },
        });
        rows.push({
          competence,
          dueDate,
          amount: input.amount,
          status: 'created',
          expenseId: expense.id,
        });
      }
      if (!preview)
        await tx.audit.create({
          data: {
            actorId: user.id,
            action: 'generate',
            entity: 'RecurringExpense',
            entityId: id,
            after: snapshot({ start, end, rows }),
          },
        });
      return { rows, created: rows.filter((r) => r.status === 'created').length, preview };
    },
    { maxWait: 5000, timeout: 15000 },
  );
}
