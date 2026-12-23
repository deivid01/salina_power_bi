import { signed } from '../../src/components/analytics-format';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  averagePeriod,
  classifyAbc,
  closedPeriod,
  cycles,
  horizontalChange,
  liquidity,
  monthsBetween,
  negativeStockEffect,
  payableRole,
  receiptMethod,
  receivableRole,
  shiftMonth,
  turnover,
  wholeMonths,
} from '../../src/domain/finance';
import {
  balanceSheet,
  incomeStatement,
  ledger,
  monthStatus,
  overNetRevenue,
  statementLines,
  type Account,
} from '../../src/domain/accounting';
import { aging } from '../../src/domain/aging';
import { contiguousStart, missingMonths, monthlyBatches } from '../../src/domain/monthly-sync';
import { jobInput } from '../../src/domain/sync-jobs';
import { targetInput } from '../../src/domain/validation';

const close = (actual: string | null, expected: number) => {
  assert.notEqual(actual, null);
  assert.ok(Math.abs(Number(actual) - expected) < 1e-6, `${actual} difere de ${expected}`);
};

test('giro e prazo de estocagem do exemplo de aceite', () => {
  close(turnover('120000', '100000'), 1.2);
  close(averagePeriod('100000', '120000', 30), 25);
});
test('prazos de pagamento e recebimento do exemplo de aceite', () => {
  close(averagePeriod('100000', '100000', 30), 30);
  close(averagePeriod('80000', '300000', 30), 8);
});
test('prazo usa os dias reais do período', () => {
  close(averagePeriod('100000', '100000', 31), 31);
  close(averagePeriod('100000', '100000', 28), 28);
});
test('ciclos operacional e financeiro, inclusive zero e negativo', () => {
  const positive = cycles('25', '8', '30');
  close(positive.operating, 33);
  close(positive.financial, 3);
  close(cycles('15', '5', '30').financial, -10);
  close(cycles('20', '10', '30').financial, 0);
});
test('ciclo incompleto não vira zero', () => {
  assert.deepEqual(cycles('25', null, '30'), { operating: null, financial: null });
  const partial = cycles('25', '8', null);
  close(partial.operating, 33);
  assert.equal(partial.financial, null);
});
test('denominador zero, negativo ou ausente deixa o indicador indefinido', () => {
  assert.equal(averagePeriod('100', '0', 30), null);
  assert.equal(averagePeriod('100', '-5', 30), null);
  assert.equal(averagePeriod('-100', '50', 30), null);
  assert.equal(averagePeriod(null, '50', 30), null);
  assert.equal(averagePeriod('100', '50', 0), null);
  assert.equal(turnover('100', '0'), null);
  assert.equal(turnover('100', '-1'), null);
  assert.equal(turnover(null, '10'), null);
  close(averagePeriod('0', '50', 30), 0);
});
test('consolidado sai dos valores somados, não da média das razões', () => {
  const stores = [
    { stock: 100, cogs: 200 },
    { stock: 900, cogs: 300 },
  ];
  const consolidated = averagePeriod('1000', '500', 30);
  close(consolidated, 60);
  const mean =
    stores.reduce(
      (sum, row) => sum + Number(averagePeriod(String(row.stock), String(row.cogs), 30)),
      0,
    ) / 2;
  assert.notEqual(Number(consolidated), mean);
});

const sheet = {
  currentAssets: '1500000',
  inventories: '600000',
  cash: '100000',
  longTermReceivables: '200000',
  currentLiabilities: '1000000',
  nonCurrentLiabilities: '700000',
};
test('índices de liquidez', () => {
  const result = liquidity(sheet);
  close(result.current, 1.5);
  close(result.quick, 0.9);
  close(result.immediate, 0.1);
  close(result.general, 1);
  close(result.workingCapital, 500000);
});
test('liquidez sem passivo fica indefinida e mantém o capital de giro', () => {
  const result = liquidity({ ...sheet, currentLiabilities: '0', nonCurrentLiabilities: '0' });
  assert.equal(result.current, null);
  assert.equal(result.general, null);
  close(result.workingCapital, 1500000);
  assert.equal(liquidity({ ...sheet, currentAssets: null }).current, null);
});

test('variação horizontal do exemplo de aceite', () => {
  const change = horizontalChange('2000000', '2100000');
  close(change.absolute, 100000);
  close(change.percentage, 5);
  close(change.index, 105);
  assert.equal(change.points, null);
});
test('variação com base zero, negativa ou ausente', () => {
  assert.deepEqual(
    [horizontalChange('0', '10'), horizontalChange('-10', '5')].map((row) => [
      row.percentage,
      row.reason,
    ]),
    [
      [null, 'Base zero'],
      [null, 'Base negativa'],
    ],
  );
  close(horizontalChange('-10', '5').absolute, 15);
  assert.equal(horizontalChange(null, '5').absolute, null);
  close(horizontalChange('10', '-5').percentage, -150);
});
test('indicador percentual varia em pontos percentuais', () => {
  const change = horizontalChange('20', '22.5', true);
  close(change.points, 2.5);
  assert.equal(change.percentage, null);
});

const abc = (sales: number[], thresholds?: { a: number; b: number }) =>
  classifyAbc(
    sales.map((value, i) => ({ id: String(i + 1).padStart(3, '0'), sales: String(value) })),
    thresholds,
  );
test('participação vertical dos exemplos de aceite', () => {
  close(abc([250000, 750000]).rows[1].share, 25);
  const { rows } = abc([50, 20, 15, 15]);
  assert.deepEqual(
    rows.map((row) => Number(row.share)),
    [50, 20, 15, 15],
  );
  assert.deepEqual(
    rows.map((row) => Number(row.cumulative)),
    [50, 70, 85, 100],
  );
  assert.deepEqual(
    rows.map((row) => row.abc),
    ['A', 'A', 'A', 'B'],
  );
});
test('fronteiras exatas da curva ABC', () => {
  assert.deepEqual(
    abc([80, 15, 5]).rows.map((row) => row.abc),
    ['A', 'B', 'C'],
  );
  assert.deepEqual(
    abc([100]).rows.map((row) => row.abc),
    ['A'],
  );
  assert.deepEqual(
    abc([50, 30, 20], { a: 50, b: 80 }).rows.map((row) => row.abc),
    ['A', 'B', 'C'],
  );
});
test('empate na curva ABC segue o identificador', () => {
  const items = ['b', 'c', 'a'].map((id) => ({ id, sales: '10' }));
  const ids = (list: typeof items) => classifyAbc(list).rows.map((row) => row.id);
  assert.deepEqual(ids(items), ['a', 'b', 'c']);
  assert.deepEqual(ids([...items].reverse()), ['a', 'b', 'c']);
});
test('venda negativa reduz o total, fica na classe C e a soma fecha em 100%', () => {
  const { total, rows } = abc([90, 20, -10]);
  close(total, 100);
  assert.equal(rows.at(-1)?.abc, 'C');
  close(rows.reduce((sum, row) => sum + Number(row.share), 0).toFixed(6), 100);
});
test('curva sem venda não inventa participação', () => {
  assert.deepEqual(
    abc([0, 0]).rows.map((row) => [row.share, row.abc]),
    [
      [null, 'C'],
      [null, 'C'],
    ],
  );
  assert.deepEqual(abc([]).rows, []);
});

test('meses e períodos fechados', () => {
  assert.deepEqual(monthsBetween('2025-11-15', '2026-02-01'), [
    '2025-11',
    '2025-12',
    '2026-01',
    '2026-02',
  ]);
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2025-12', 2), '2026-02');
  assert.equal(wholeMonths('2026-02-01', '2026-02-28'), true);
  assert.equal(wholeMonths('2026-02-01', '2026-02-27'), false);
  assert.deepEqual(closedPeriod('2026-12-01', '2026-12-23', '2026-12-23'), {
    start: '2026-12-01',
    end: '2026-12-22',
    days: 22,
  });
  assert.equal(closedPeriod('2026-12-23', '2026-12-23', '2026-12-23'), null);
});

test('classificação de títulos a pagar', () => {
  assert.equal(payableRole(100, 199), 'merchandise');
  assert.equal(payableRole(100, 206), 'other');
  assert.equal(payableRole(5, 199), 'other');
  assert.equal(payableRole(null, null), 'other');
});
test('boleto de convênio compõe o saldo sem repetir a venda', () => {
  assert.equal(receivableRole(17, 1), 'sale');
  assert.equal(receivableRole(25, 1), 'billing');
  assert.equal(receivableRole(20, 101), 'supplier_return');
  assert.equal(receivableRole(13, 1), 'other');
  assert.equal(receivableRole(7, 2), 'other');
});
test('forma de recebimento separa PIX e vales do débito', () => {
  assert.equal(receiptMethod(7, 'PIX STONE'), 'PIX');
  assert.equal(receiptMethod(7, 'VISA ELECTRON'), 'Cartão de débito');
  assert.equal(receiptMethod(9, null), 'Vale-alimentação e refeição');
  assert.equal(receiptMethod(6, 'MASTERCARD'), 'Cartão de crédito');
});

const account = (code: string, opening: number, debit: number, credit: number): Account => ({
  code,
  name: code,
  level: code.split('.').length,
  opening: String(opening),
  debit: String(debit),
  credit: String(credit),
  closing: String(opening + debit - credit),
});
const month = ledger([
  account('1.1', 1000, 600, 100),
  account('1.1.1', 100, 0, 0),
  account('1.1.5', 600, 0, 0),
  account('2.1', -900, 0, 100),
  account('2.2', -500, 0, 0),
  account('3', -5000, 100, 1030),
  account('3.1.1', -5000, 0, 1000),
  account('3.1.2', 0, 100, 0),
  account('3.1.3', 0, 0, 30),
  account('4', 3000, 600, 0),
  account('5', 1000, 220, 0),
  account('5.1', 1000, 220, 0),
  account('5.1.1', 500, 120, 0),
  account('5.1.4', 100, 50, 0),
]);
test('balanço usa as contas consolidadas uma única vez', () => {
  const result = balanceSheet(month);
  close(result.currentAssets, 1500);
  close(result.currentLiabilities, 1000);
  close(liquidity(result).current, 1.5);
  close(result.longTermReceivables, 0);
});
test('demonstração do resultado fecha com as contas 3, 4 e 5', () => {
  const statement = incomeStatement([month]);
  close(statement.netRevenue, 900);
  close(statement.grossProfit, 300);
  close(statement.operatingExpenses, 170);
  close(statement.general, 50);
  close(statement.financialResult, -20);
  close(statement.otherIncome, 0);
  close(statement.netIncome, 110);
  const vertical = overNetRevenue(statement);
  assert.equal(vertical.length, statementLines.length);
  close(vertical.find((row) => row.key === 'netRevenue')!.share, 100);
  close(vertical.find((row) => row.key === 'cogs')!.share, 66.666667);
});
test('situação do mês distingue aberto, provisório e encerrado', () => {
  assert.equal(monthStatus(month, '2026-11', '2026-12-23'), 'provisional');
  assert.equal(monthStatus(month, '2026-12', '2026-12-23'), 'open');
  const noRevenue = ledger([account('3', -100, 0, 0), account('3.1.1', -100, 0, 0)]);
  assert.equal(monthStatus(noRevenue, '2026-11', '2026-12-23'), 'open');
  const closing = ledger([account('3', -100, 130, 30), account('3.1.1', -100, 130, 30)]);
  assert.equal(monthStatus(closing, '2025-12', '2026-12-23'), 'closed');
});

test('vencimentos: parcelas nas fronteiras das faixas', () => {
  const result = aging([
    { days: 0, amount: '10' },
    { days: -7, amount: '20' },
    { days: -8, amount: '30' },
    { days: 1, amount: '40' },
    { days: 366, amount: '50' },
  ]);
  close(result.total, 150);
  close(result.overdue, 90);
  const amount = (id: string) => result.buckets.find((row) => row.id === id)!.amount;
  close(amount('due7'), 30);
  close(amount('due30'), 30);
  close(amount('late30'), 40);
  close(amount('lateOld'), 50);
  close(result.buckets.reduce((sum, row) => sum + Number(row.amount), 0).toFixed(6), 150);
});

test('lotes mensais: estoque por loja, títulos em até quatro meses', () => {
  const covered = [{ month: '2026-11', storeId: 1 }];
  const stock = missingMonths('inventory', '2026-11-01', '2026-12-10', [1, 3], covered);
  assert.deepEqual(monthlyBatches('inventory', stock, [1, 3], '2026-12-10'), [
    { startDate: '2026-11-01', endDate: '2026-11-30', storeIds: [3] },
    { startDate: '2026-12-01', endDate: '2026-12-10', storeIds: [1, 3] },
  ]);
  const titles = missingMonths(
    'finance',
    '2026-01-01',
    '2026-12-10',
    [1, 3],
    [{ month: '2026-06', storeId: 0 }],
  );
  assert.deepEqual(
    monthlyBatches('finance', titles, [1, 3], '2026-12-10').map((row) => [
      row.startDate,
      row.endDate,
    ]),
    [
      ['2026-01-01', '2026-04-30'],
      ['2026-05-01', '2026-05-31'],
      ['2026-07-01', '2026-10-31'],
      ['2026-11-01', '2026-12-10'],
    ],
  );
});
test('saldo de abertura só recua por meses contíguos', () => {
  assert.equal(contiguousStart(['2026-12', '2026-11', '2026-09'], '2026-12'), '2026-11');
  assert.equal(contiguousStart(['2026-11'], '2026-12'), null);
});
test('sincronização mensal aceita a janela de 13 meses e recusa conjunto desconhecido', () => {
  const input = { start: '2025-12-01', end: '2026-12-23', storeIds: [1, 3, 4, 5] };
  assert.equal(jobInput.safeParse({ ...input, dataset: 'finance' }).success, true);
  assert.equal(jobInput.safeParse({ ...input, dataset: 'sales' }).success, false);
  assert.equal(jobInput.safeParse({ ...input, dataset: 'outro' }).success, false);
});
test('metas aceitam indicadores em dias e giro', () => {
  const base = { storeId: 1, month: '2026-12', value: '28', sectionId: 2 };
  assert.equal(targetInput.safeParse({ ...base, kind: 'stock_days', unit: 'days' }).success, true);
  assert.equal(
    targetInput.safeParse({ ...base, kind: 'stock_turnover', unit: 'ratio', value: '1.2' }).success,
    true,
  );
});

test('saldo negativo só é destacado quando reduz o estoque em 5% ou mais', () => {
  // 100 positivo − 20 negativo = 80 líquido; CMV 100 em 30 dias.
  assert.deepEqual(negativeStockEffect('80', '-20', '100', 30), {
    amount: '20.000000',
    share: '20.000000',
    stockDays: '30.000000',
  });
  assert.equal(negativeStockEffect('96', '-4', '100', 30), null);
  assert.equal(negativeStockEffect('0', '0', '100', 30), null);
});

test('variação que arredonda para zero não aparece como negativo zero', () => {
  assert.equal(signed('percentage', '-0.001').startsWith('-'), false);
  assert.equal(signed('ratio', '-0.0032'), '-0,003');
  assert.equal(signed('ratio', '0.25'), '+0,25');
  assert.equal(signed('ratio', '0'), '0,000');
});
