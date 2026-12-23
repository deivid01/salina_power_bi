import assert from 'node:assert/strict';
import test from 'node:test';
import { commercialIndicators, salesExitTypes } from '@/domain/financial';
import { queries } from '@/server/oracle';

test('vendas somam PDV, venda balcão e nota fiscal de cliente, sem transferências', () => {
  const rows = [
    { type: 0, sales: 1000, cost: 700 },
    { type: 4, sales: 200, cost: 150 },
    { type: 5, sales: 300, cost: 250 },
    { type: 3, sales: 999, cost: 999 },
  ].filter((row) => (salesExitTypes as readonly number[]).includes(row.type));
  const sum = (key: 'sales' | 'cost') => rows.reduce((total, row) => total + row[key], 0);
  const result = commercialIndicators(String(sum('sales')), String(sum('cost')));
  assert.equal(Number(result.sales), 1500);
  assert.equal(Number(result.replacementCost), 1100);
  assert.equal(Number(result.profit), 400);
});

test('todas as consultas de venda do ERP usam os mesmos tipos de saída', () => {
  for (const id of [
    'daily',
    'inventorySales',
    'salesByDayProduct',
    'productSales',
    'velocity',
  ] as const) {
    assert.match(queries[id], /TIPO_SAIDA IN \(0,4,5\)/, id);
    assert.match(queries[id], /FLG_CUPOM_CANCELADO='N'/, id);
  }
});
