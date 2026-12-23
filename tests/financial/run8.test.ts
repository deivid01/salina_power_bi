import { test } from 'node:test';
import assert from 'node:assert/strict';
import Decimal from 'decimal.js';
import {
  accumulatedValues,
  dailyTarget,
  monetaryTarget,
  monthWindow,
  targetBaselines,
  targetProgress,
} from '../../src/domain/sales-targets';
import { commercialIndicators, sumComplete } from '../../src/domain/financial';
import { lossRate, invisibleLossCode, visibleLossCodes } from '../../src/domain/losses';

test('meta mensal distingue alcance, desvio e crescimento', () => {
  const target = monetaryTarget('2000000.50', '5.1');
  assert.equal(target, '2102000.5255');
  const progress = targetProgress('2010000.00', target, '2000000.50');
  assert.equal(Number(progress.achievement).toFixed(2), '95.62');
  assert.equal(Number(progress.deviation).toFixed(2), '-4.38');
  assert.equal(Number(progress.growth).toFixed(2), '0.50');
  assert.equal(monetaryTarget(null, '5.1'), null);
});

test('dois históricos independentes, janeiro e calendário bissexto', () => {
  const december = targetBaselines('2026-12');
  assert.equal(december.previousMonth.start, '2026-11-01');
  assert.equal(december.previousMonth.end, '2026-11-30');
  assert.equal(december.previousYear.start, '2025-12-01');
  assert.equal(december.previousYear.end, '2025-12-31');
  assert.equal(targetBaselines('2026-01').previousMonth.start, '2025-12-01');
  assert.deepEqual(
    ['2026-02', '2024-02', '2026-11', '2026-12'].map((m) => monthWindow(m).days),
    [28, 29, 30, 31],
  );
  assert.deepEqual(
    ['800', '600'].map((value) => monetaryTarget(value, '5')),
    ['840', '630'],
  );
});

test('meta diária preserva o valor do mês e distingue participação de alcance', () => {
  const amount = '2100000';
  const daily = dailyTarget(amount, '100000', 31, 1);
  assert.equal(new Decimal(daily.daily!).toFixed(2), '67741.94');
  assert.equal(Number(daily.expectedShare).toFixed(2), '3.23');
  assert.equal(Number(daily.contribution).toFixed(2), '4.76');
  assert.equal(Number(daily.achievement).toFixed(2), '147.62');
  assert.equal(dailyTarget(amount, null, 31, 31).expectedAccumulated, amount);
  assert.equal(dailyTarget(amount, null, 31, 31).contribution, null);
});

test('consolidação pondera valores e acumulado interrompe em lacunas', () => {
  const target = sumComplete([monetaryTarget('1000', '5'), monetaryTarget('3000', '10')]);
  assert.equal(target, '4350.000000');
  assert.equal(targetProgress('4350', target, '4000').achievement, '100.000000');
  assert.deepEqual(accumulatedValues(['50000', '100000', '75000']), ['50000', '150000', '225000']);
  assert.deepEqual(accumulatedValues(['1', null, '3']), ['1', null, null]);
});

test('quebras usam custo de reposição líquido, preservam estornos e dividem pelas vendas', () => {
  assert.equal(visibleLossCodes.includes(16), true);
  assert.equal(invisibleLossCode, 994);
  const cases = [
    ['100.00', '14000.00', '1000000.00', '0.01', '1.40'],
    ['37300.00', '9800.00', '500000.00', '7.46', '1.96'],
    ['22600.00', '69000.00', '2000000.00', '1.13', '3.45'],
  ];
  for (const [visible, invisible, sales, vRate, iRate] of cases) {
    assert.equal(Number(lossRate('-' + visible, sales).rate).toFixed(2), vRate);
    assert.equal(Number(lossRate('-' + invisible, sales).rate).toFixed(2), iRate);
  }
  assert.deepEqual(lossRate(sumComplete(['-100', '20']), '1000'), {
    amount: '80',
    rate: '8.000000',
  });
  assert.deepEqual(lossRate(null, '0'), { amount: null, rate: null });
  assert.deepEqual(lossRate('0', '1000'), { amount: '0', rate: '0.000000' });
  assert.equal(lossRate('-100', '0').rate, null);
});

test('Mark-UP usa o custo como base e Mark-Down usa as vendas, como no ABC do Solidus', () => {
  for (const [sales, cost, profit, markup, markdown] of [
    ['1000000.00', '700000.00', '300000.00', '42.86', '30.00'],
    ['250000.10', '187500.05', '62500.05', '33.33', '25.00'],
    ['999.99', '666.66', '333.33', '50.00', '33.33'],
    ['80000.00', '64000.00', '16000.00', '25.00', '20.00'],
  ]) {
    const result = commercialIndicators(sales, cost);
    assert.equal(new Decimal(result.profit!).toFixed(2), profit);
    assert.equal(new Decimal(result.markup!).toFixed(2), markup);
    assert.equal(new Decimal(result.markdown!).toFixed(2), markdown);
    assert.equal(result.markdown, result.margin);
  }
});
