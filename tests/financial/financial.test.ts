import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  grossMargin,
  ratio,
  variation,
  sumComplete,
  purchaseBudget,
  allocateCents,
} from '../../src/domain/financial';
test('margem e CMV: receita 1000 e CMV 700 resultam em 30% e 70%', () => {
  assert.equal(grossMargin('1000', '700'), '30.000000');
  assert.equal(ratio('700', '1000'), '70.000000');
});
test('consolidado é ponderado pelos valores, sem somar margens', () => {
  const revenue = sumComplete(['1000', '100']);
  const cost = sumComplete(['700', '90']);
  assert.equal(grossMargin(revenue, cost), '28.181818');
});
test('divisão por zero e ausência não são apresentados como zero', () => {
  assert.equal(ratio('10', '0'), null);
  assert.equal(grossMargin(null, '0'), null);
  assert.equal(ratio(undefined, '100'), null);
  assert.equal(sumComplete(['10', null]), null);
  assert.equal(sumComplete([]), null);
});
test('zero observado permanece zero', () => {
  assert.equal(ratio('0', '100'), '0.000000');
  assert.equal(sumComplete(['0', '0']), '0.000000');
});
test('precisão decimal em somas e receita negativa', () => {
  assert.equal(sumComplete(['0.1', '0.2']), '0.300000');
  assert.equal(grossMargin('-100', '20'), '120.000000');
});
test('meta 600 sobre 500 resulta em 120%, ticket 600 / 10 = 60', () => {
  assert.equal(ratio('600', '500'), '120.000000');
  assert.equal(ratio('600', '10', false), '60.000000');
});
test('variação de 100 para 120 = 20%; base ausente ou zero é indisponível', () => {
  assert.equal(variation('120', '100'), '20.000000');
  assert.equal(variation('120', '0'), null);
  assert.equal(variation('0', '100'), '-100.000000');
});
test('compras: 700 + 300 - 200 - 100 = 700; saldo 800 - 250 = 550', () => {
  assert.deepEqual(
    purchaseBudget({
      forecastCogs: '700',
      desiredStock: '300',
      openingStock: '200',
      pendingReceipts: '100',
      approved: '800',
      used: '250',
    }),
    { planned: '700.00', balance: '550.00', excess: '0.00' },
  );
});
test('excesso de compras e plano negativo ficam explícitos', () => {
  assert.equal(
    purchaseBudget({
      forecastCogs: '700',
      desiredStock: '300',
      openingStock: '200',
      pendingReceipts: '100',
      approved: '600',
      used: '650',
    }).excess,
    '100.00',
  );
  assert.equal(
    purchaseBudget({
      forecastCogs: '0',
      desiredStock: '0',
      openingStock: '200',
      pendingReceipts: '100',
      approved: '0',
      used: '0',
    }).planned,
    '-300.00',
  );
});
test('rateio preserva todos os centavos com desempate estável por loja', () => {
  assert.deepEqual(
    allocateCents('100.00', [
      { storeId: 1, weight: '1' },
      { storeId: 3, weight: '1' },
      { storeId: 4, weight: '1' },
    ]),
    [
      { storeId: 1, amount: '33.34' },
      { storeId: 3, amount: '33.33' },
      { storeId: 4, amount: '33.33' },
    ],
  );
});
test('rateio rejeita pesos negativos, soma zero e loja duplicada', () => {
  assert.throws(() => allocateCents('10', [{ storeId: 1, weight: '0' }]));
  assert.throws(() => allocateCents('10', [{ storeId: 1, weight: '-1' }]));
  assert.throws(() =>
    allocateCents('10', [
      { storeId: 1, weight: '1' },
      { storeId: 1, weight: '1' },
    ]),
  );
});
