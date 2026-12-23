import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cycleTimeline, monthParts } from '../../src/domain/finance';
import { searchHierarchy, type HierarchyRow } from '../../src/domain/hierarchy';

test('período é separado em meses inteiros e trechos lidos por dia', () => {
  assert.deepEqual(monthParts({ start: '2026-10-15', end: '2026-11-30' }), {
    full: ['2026-11'],
    partial: [{ month: '2026-10', start: '2026-10-15', end: '2026-10-31' }],
  });
  assert.deepEqual(monthParts({ start: '2026-02-01', end: '2026-02-28' }), {
    full: ['2026-02'],
    partial: [],
  });
  assert.deepEqual(monthParts({ start: '2026-05-10', end: '2026-05-16' }), {
    full: [],
    partial: [{ month: '2026-05', start: '2026-05-10', end: '2026-05-16' }],
  });
});

const lengths = (rows: { key: string; from: number; to: number }[]) =>
  rows.map((row) => [row.key, row.to - row.from]);
test('as duas faixas do ciclo começam e terminam juntas em qualquer situação', () => {
  // Estoque 30, recebe 20 dias depois e paga em 25: faltam 25 dias, cobertos pela empresa.
  const positive = cycleTimeline({ stockDays: '30', operating: '50', paymentDays: '25' })!;
  assert.deepEqual(lengths(positive.path), [
    ['stock', 30],
    ['receipt', 20],
  ]);
  assert.deepEqual(lengths(positive.funding), [
    ['payment', 25],
    ['own', 25],
  ]);
  assert.deepEqual(
    positive.events.map((row) => row.key),
    ['purchase', 'payment', 'sale', 'receipt'],
  );
  // Paga em 60: o dinheiro entra 10 dias antes de sair.
  const negative = cycleTimeline({ stockDays: '30', operating: '50', paymentDays: '60' })!;
  assert.deepEqual(lengths(negative.path), [
    ['stock', 30],
    ['receipt', 20],
    ['slack', 10],
  ]);
  assert.deepEqual(lengths(negative.funding), [['payment', 60]]);
  const even = cycleTimeline({ stockDays: '30', operating: '50', paymentDays: '50' })!;
  assert.deepEqual(lengths(even.path), [
    ['stock', 30],
    ['receipt', 20],
  ]);
  assert.deepEqual(lengths(even.funding), [['payment', 50]]);
  for (const timeline of [positive, negative, even])
    for (const rows of [timeline.path, timeline.funding]) {
      assert.equal(rows[0].from, 0);
      assert.equal(rows.at(-1)!.to, timeline.end);
    }
  assert.equal(cycleTimeline({ stockDays: null, operating: '50', paymentDays: '25' }), null);
  assert.equal(cycleTimeline({ stockDays: '-3', operating: '5', paymentDays: '25' }), null);
});

test('localizar encontra o subgrupo pelo nome, sem exigir o grupo nem acentos', () => {
  const row = (
    groupId: number,
    subgroupId: number | null,
    name: string,
    group: string | null,
  ): HierarchyRow => ({ sectionId: 1, groupId, subgroupId, name, section: 'MERCEARIA', group });
  const rows = [
    row(4, null, 'FARINACEOS', null),
    row(4, 40, 'FARINHA MANDIOCA', 'FARINACEOS'),
    row(1, null, 'CEREAIS', null),
    row(1, 10, 'ARROZ 5KG', 'CEREAIS'),
    row(1, 20, 'ARROZ 2KG', 'CEREAIS'),
    row(9, 50, 'BISCOITO ARROZ', 'MATINAIS'),
  ];
  const names = (query: string) => searchHierarchy(rows, query).map((item) => item.name);
  assert.deepEqual(names('arroz 5kg'), ['ARROZ 5KG']);
  assert.deepEqual(names('5KG arroz'), ['ARROZ 5KG']);
  assert.deepEqual(names('arroz'), ['ARROZ 5KG', 'ARROZ 2KG', 'BISCOITO ARROZ']);
  assert.deepEqual(names('farináceos'), ['FARINACEOS', 'FARINHA MANDIOCA']);
  assert.deepEqual(names('mercearia cereais arroz 2'), ['ARROZ 2KG']);
  assert.deepEqual(names('  '), []);
  assert.deepEqual(names('inexistente'), []);
});
