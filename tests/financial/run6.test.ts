import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cashInput, projectCash, paymentSchedule, type CashInput } from '../../src/domain/cash';
import { splitSyncBatches } from '../../src/domain/sync-jobs';
import { decimalInput } from '../../src/domain/numbers';
import { referenceInput } from '../../src/domain/industry';
const base = (): CashInput =>
  cashInput.parse({
    storeId: 1,
    name: 'QA cálculo',
    startDate: '2098-01-01',
    endDate: '2098-01-03',
    openingBalance: '1000',
    reserve: '200',
    completenessConfirmed: true,
    movements: [
      {
        id: 'p1',
        date: '2098-01-01',
        direction: 'payment',
        amount: '300',
        description: 'Fornecedor já contratado',
        sourceReference: 'NF-001',
      },
      {
        id: 'r1',
        date: '2098-01-02',
        direction: 'receipt',
        amount: '100',
        description: 'Recebimento previsto',
        sourceReference: 'REC-001',
      },
    ],
    products: [
      {
        code: 'QA',
        name: 'Produto de teste',
        quantity: '80',
        unitCost: '10',
        unitPrice: '20',
        costSource: 'Cotação controlada QA',
        stock: '5',
        dailySales: '2',
        leadDays: 2,
        coverageDays: 5,
        safetyStock: '1',
      },
    ],
    installments: [{ date: '2098-01-01', percent: '100' }],
  });
test('caixa: compra à vista de 800 com reserva 200 excede capacidade 500 e identifica data', () => {
  const r = projectCash(base());
  assert.equal(r.proposed, '800.00');
  assert.equal(r.capacity, '500.00');
  assert.equal(r.minimum, '-100.00');
  assert.equal(r.shortageDate, '2098-01-01');
  assert.equal(r.days[1].after, '0.00');
});
test('caixa: pagar depois do recebimento aumenta capacidade para 600 sem tratar vendas como recebimentos', () => {
  const v = base();
  v.installments = [{ date: '2098-01-02', percent: '100' }];
  const r = projectCash(v);
  assert.equal(r.capacity, '600.00');
  assert.equal(r.days[0].after, '700.00');
  assert.equal(r.shortageDate, '2098-01-02');
});
test('caixa: parcelas preservam centavos, total e menor saldo limitam a compra', () => {
  const v = base();
  v.products[0].quantity = '1';
  v.products[0].unitCost = '100.01';
  v.installments = [
    { date: '2098-01-01', percent: '50' },
    { date: '2098-01-03', percent: '50' },
  ];
  const r = projectCash(v);
  assert.deepEqual(
    r.schedule.map((p) => p.amount),
    ['50.01', '50.00'],
  );
  assert.equal(r.capacity, '600.00');
  assert.equal(r.minimum, '649.99');
  assert.equal(r.shortageDate, null);
});
test('caixa: falta de saldo datado, confirmação ou horizonte completo impede declarar capacidade', () => {
  for (const edit of [
    (v: CashInput) => {
      v.openingBalance = null;
    },
    (v: CashInput) => {
      v.completenessConfirmed = false;
    },
    (v: CashInput) => {
      v.installments[0].date = '2098-02-01';
    },
  ]) {
    const v = base();
    edit(v);
    const r = projectCash(v);
    assert.equal(r.capacity, null);
    assert.equal(r.minimum, null);
    assert.ok(r.reasons.length);
  }
});
test('caixa: despesas entram uma vez e cenário aplica fator apenas aos recebimentos', () => {
  const v = base();
  v.receiptsFactor = '50';
  v.installments[0].date = '2098-01-03';
  const r = projectCash(v, [
    { id: 'e1', date: '2098-01-02', direction: 'payment', amount: '100', source: 'expense:e1' },
  ]);
  assert.equal(r.receipts, '50.00');
  assert.equal(r.commitments, '400.00');
  assert.equal(r.capacity, '450.00');
});
test('caixa: reserva já violada antes de compra resulta em capacidade zero', () => {
  const v = base();
  v.openingBalance = '100';
  const r = projectCash(v);
  assert.equal(r.capacity, '0.00');
  assert.equal(r.shortageDate, v.startDate);
});
test('caixa: saldo inicial negativo é uma falta de caixa, sem capacidade positiva', () => {
  const v = base();
  v.openingBalance = '-100';
  const r = projectCash(v);
  assert.equal(r.capacity, '0.00');
  assert.equal(r.shortageDate, v.startDate);
});
test('produtos: necessidade, margem comercial e markup têm denominadores distintos', () => {
  const r = projectCash(base());
  assert.equal(r.products[0].replenishment, '10.000');
  assert.equal(r.products[0].commercialMargin, '50.000000');
  assert.equal(r.products[0].markup, '100.000000');
});
test('produtos: custo zero não inventa markup; estoque ou giro ausente não gera reposição', () => {
  const v = base();
  v.products[0].unitCost = '0';
  v.products[0].stock = null;
  const r = projectCash(v);
  assert.equal(r.products[0].markup, null);
  assert.equal(r.products[0].replenishment, null);
});
test('caixa: ids/referências repetidas, percentuais inválidos e datas externas são rejeitados', () => {
  const v = base();
  v.movements.push({ ...v.movements[0] });
  assert.equal(cashInput.safeParse(v).success, false);
  const x = base();
  x.installments[0].percent = '99';
  assert.equal(cashInput.safeParse(x).success, false);
});
test('fila: mês completo vira oito lotes de até quatro dias e cobertura já concluída é pulada', () => {
  const all = splitSyncBatches('2026-10-01', '2026-10-31');
  assert.equal(all.length, 8);
  assert.deepEqual(all.at(-1), { startDate: '2026-10-29', endDate: '2026-10-31' });
  assert.deepEqual(splitSyncBatches('2026-10-01', '2026-10-06', ['2026-10-02', '2026-10-05']), [
    { startDate: '2026-10-01', endDate: '2026-10-01' },
    { startDate: '2026-10-03', endDate: '2026-10-04' },
    { startDate: '2026-10-06', endDate: '2026-10-06' },
  ]);
});
test('números BR: 31,5 e 1.234,56 são normalizados somente no envio', () => {
  assert.equal(decimalInput('31,5'), '31.5');
  assert.equal(decimalInput('1.234,56'), '1234.56');
  assert.equal(decimalInput(' 31.5 '), '31.5');
  assert.throws(() => decimalInput('1,2,3'));
});
test('fontes oficiais: URL maliciosa e organização incompatível são rejeitadas', () => {
  const v = {
    organization: 'ABRAS',
    metricKey: 'loss',
    name: 'Perdas',
    value: '1.82',
    unit: 'percentage',
    period: '2025',
    publishedDate: '2026-05-04',
    sourceUrl: 'https://www.abras.com.br/publicacao',
    methodology: 'Metodologia setorial com período de referência.',
  };
  assert.equal(referenceInput.safeParse(v).success, true);
  assert.equal(
    referenceInput.safeParse({ ...v, sourceUrl: 'https://abras.com.br.evil.test' }).success,
    false,
  );
  assert.equal(referenceInput.safeParse({ ...v, organization: 'APAS' }).success, false);
});

test('caixa: capacidade em centavos é máxima sob arredondamento cumulativo das parcelas', () => {
  for (const headroom of ['0.00', '0.01', '0.02', '1.00'])
    for (const percent of ['1', '33.33', '50', '99']) {
      const v = base();
      v.openingBalance = headroom;
      v.reserve = '0';
      v.movements = [
        {
          id: 'receipt',
          date: '2098-01-02',
          direction: 'receipt',
          amount: '1000',
          description: 'Recebimento QA',
          sourceReference: 'QA',
        },
      ];
      v.installments = [
        { date: '2098-01-01', percent },
        { date: '2098-01-03', percent: String(100 - Number(percent)) },
      ];
      const r = projectCash(v);
      const capacity = Number(r.capacity);
      const schedule = paymentSchedule(String(capacity), v.installments);
      const next = paymentSchedule((capacity + 0.01).toFixed(2), v.installments);
      assert.ok(Number(schedule[0].amount) <= Number(headroom));
      assert.ok(Number(next[0].amount) > Number(headroom));
      assert.equal(
        schedule.reduce((s, p) => s + Math.round(Number(p.amount) * 100), 0),
        Math.round(capacity * 100),
      );
    }
});
