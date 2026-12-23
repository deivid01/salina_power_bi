import { test } from 'node:test';
import { brl } from '../../src/components/api';
import assert from 'node:assert/strict';
import {
  expenseFields,
  dueDateFor,
  expenseDistribution,
  monthsBetween,
  brazilMonth,
} from '../../src/domain/expenses';
const base = expenseFields.parse({
  description: 'Teste de despesas',
  category: 'Internet',
  costCenter: 'Operação',
  storeId: null,
  amount: '100.01',
  allocation: {
    mode: 'equal',
    parts: [1, 3, 4, 5].map((storeId) => ({ storeId, costCenter: 'Operação' })),
  },
});
test('rateio integrado igualitário: quatro lojas e centavo residual', () => {
  assert.deepEqual(
    expenseDistribution(base).map((p) => p.amount),
    ['25.01', '25.00', '25.00', '25.00'],
  );
});
test('rateio percentual exige 100 e valores manuais fecham centavos', () => {
  const input = expenseFields.parse({
    ...base,
    amount: '100.00',
    allocation: {
      mode: 'percentage',
      parts: [
        { storeId: 1, costCenter: 'A', value: '60' },
        { storeId: 3, costCenter: 'B', value: '40' },
      ],
    },
  });
  assert.deepEqual(
    expenseDistribution(input).map((p) => p.amount),
    ['60.00', '40.00'],
  );
  assert.throws(
    () =>
      expenseDistribution({
        ...input,
        allocation: { ...input.allocation!, parts: input.allocation!.parts.slice(0, 1) },
      }),
    /100/,
  );
  const manual = {
    ...input,
    allocation: {
      ...input.allocation!,
      mode: 'manual' as const,
      parts: [
        { storeId: 1, costCenter: 'A', value: '33.33' },
        { storeId: 3, costCenter: 'B', value: '66.67' },
      ],
    },
  };
  assert.deepEqual(
    expenseDistribution(manual).map((p) => p.amount),
    ['33.33', '66.67'],
  );
  assert.throws(() => expenseDistribution({ ...manual, amount: '100.01' }), /exatamente/);
});
test('centros na mesma loja são distintos; duplicatas e loja única junto de rateio são rejeitadas', () => {
  const input = {
    ...base,
    amount: '0.01',
    allocation: {
      mode: 'equal' as const,
      parts: [
        { storeId: 1, costCenter: 'B', value: '0' },
        { storeId: 1, costCenter: 'A', value: '0' },
      ],
    },
  };
  assert.deepEqual(expenseDistribution(input), [
    { storeId: 1, costCenter: 'A', amount: '0.01' },
    { storeId: 1, costCenter: 'B', amount: '0.00' },
  ]);
  assert.throws(() => expenseDistribution({ ...input, storeId: 1 }));
  assert.throws(() =>
    expenseDistribution({
      ...input,
      allocation: {
        ...input.allocation,
        parts: [input.allocation.parts[0], input.allocation.parts[0]],
      },
    }),
  );
});
test('precisão de rateio preserva centavos em valores de 14 dígitos', () => {
  const parts = expenseDistribution({ ...base, amount: '99999999999999.99' });
  assert.deepEqual(
    parts.map((p) => p.amount),
    ['25000000000000.00', '25000000000000.00', '25000000000000.00', '24999999999999.99'],
  );
});
test('competências atravessam anos sem timezone do host e geração tem limite', () => {
  assert.deepEqual(monthsBetween('2026-12', '2027-02'), ['2026-12', '2027-01', '2027-02']);
  assert.throws(() => monthsBetween('2026-01', '2027-02'));
  assert.equal(brazilMonth(new Date('2026-12-01T01:00:00Z')), '2026-11');
});
test('vencimento 31 usa 28/29 em fevereiro e 30 nos meses curtos', () => {
  assert.equal(dueDateFor('2027-02', 31), '2027-02-28');
  assert.equal(dueDateFor('2028-02', 31), '2028-02-29');
  assert.equal(dueDateFor('2027-04', 31), '2027-04-30');
  assert.equal(dueDateFor('2027-01', 31), '2027-01-31');
});

test('formatação monetária não perde o último centavo de valores grandes', () => {
  assert.equal(brl('99999999999999.99'), 'R$\u00a099.999.999.999.999,99');
  assert.equal(brl(null), 'Indisponível');
});
