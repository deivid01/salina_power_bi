import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculatePurchase } from '../../src/domain/purchasing';
import { storeIds, validStoreFilter } from '../../src/domain/filters';
import { periodCoverage } from '../../src/domain/coverage';
import { missingSyncBatches } from '../../src/domain/sync-jobs';
import { normalizeName } from '../../src/domain/indicators';
import { industryConcept, comparableReference } from '../../src/domain/industry';
const example = {
  unitCost: '7',
  sellingPrice: '9.49',
  soldQuantity: '1000',
  replenishmentQuantity: '1000',
};
test('run7: exemplo exato de receita, custo, lucro bruto, margem e reposição', () => {
  assert.deepEqual(calculatePurchase(example), {
    revenue: '9490.00',
    cogs: '7000.00',
    grossProfit: '2490.00',
    margin: '26.24',
    replenishmentCost: '7000.00',
  });
});
test('run7: custo, preço e quantidades afetam apenas os resultados correspondentes', () => {
  assert.equal(calculatePurchase({ ...example, unitCost: '8' }).grossProfit, '1490.00');
  assert.equal(calculatePurchase({ ...example, sellingPrice: '10' }).revenue, '10000.00');
  assert.equal(calculatePurchase({ ...example, soldQuantity: '500' }).grossProfit, '1245.00');
  assert.deepEqual(calculatePurchase({ ...example, replenishmentQuantity: '200' }), {
    ...calculatePurchase(example),
    replenishmentCost: '1400.00',
  });
});
test('run7: decimais não perdem centavos, receita zero não gera percentual e negativos são rejeitados', () => {
  assert.equal(
    calculatePurchase({ ...example, unitCost: '0.1', sellingPrice: '0.3', soldQuantity: '3' })
      .grossProfit,
    '0.60',
  );
  assert.equal(calculatePurchase({ ...example, soldQuantity: '0' }).margin, null);
  assert.equal(calculatePurchase({ ...example, sellingPrice: '0' }).grossProfit, '-7000.00');
  for (const key of Object.keys(example))
    assert.throws(() => calculatePurchase({ ...example, [key]: '-1' }));
  assert.equal(
    calculatePurchase({
      unitCost: '99999999999999.999999',
      sellingPrice: '99999999999999.999999',
      soldQuantity: '99999999999999.999999',
      replenishmentQuantity: '99999999999999.999999',
    }).cogs,
    '9999999999999999999800000000.00',
  );
});
test('run7: filtros aceitam subconjuntos válidos, rejeitam IDs externos e limpam URLs antigas', () => {
  assert.deepEqual(storeIds('4,1'), [1, 4]);
  assert.equal(storeIds(''), undefined);
  for (const value of ['2', '1,1', '1,2', 'NaN', '1,']) assert.throws(() => storeIds(value));
  assert.equal(validStoreFilter('2,1,1,4,999'), '1,4');
  assert.equal(validStoreFilter('1,3,4,5'), '');
});
test('run7: cenário 1–9/11 mantém 7/11 como ausente nas quatro lojas', () => {
  const rows = Array.from({ length: 9 }, (_, n) => `2026-11-${String(n + 1).padStart(2, '0')}`)
    .filter((d) => d !== '2026-11-07')
    .flatMap((date) =>
      [1, 3, 4, 5].map((storeId) => ({
        date,
        storeId,
        completedAt: new Date('2026-11-09T10:00:00Z'),
      })),
    );
  const status = periodCoverage('2026-11-01', '2026-11-09', [1, 3, 4, 5], rows);
  assert.equal(status.complete, false);
  assert.equal(status.missingCount, 4);
  assert.equal(status.lastCompleteExtraction, null);
  const complete = periodCoverage(
    '2026-11-01',
    '2026-11-02',
    [1],
    [
      { date: '2026-11-01', storeId: 1, completedAt: new Date('2026-11-04T10:00:00Z') },
      { date: '2026-11-02', storeId: 1, completedAt: new Date('2026-11-09T10:00:00Z') },
    ],
  );
  assert.equal(complete.oldestUpdate?.toISOString(), '2026-11-04T10:00:00.000Z');
  assert.equal(complete.lastCompleteExtraction?.toISOString(), '2026-11-09T10:00:00.000Z');
  assert.deepEqual(
    status.missing,
    [1, 3, 4, 5].map((storeId) => ({ date: '2026-11-07', storeId })),
  );
  assert.deepEqual(missingSyncBatches('2026-11-01', '2026-11-09', [1, 3, 4, 5], rows), [
    { startDate: '2026-11-07', endDate: '2026-11-07', storeIds: [1, 3, 4, 5] },
  ]);
});
test('run7: fila agenda somente pares pendentes e limita cada lote a quatro dias', () => {
  assert.deepEqual(
    missingSyncBatches(
      '2026-11-01',
      '2026-11-02',
      [1, 3],
      [
        { date: '2026-11-01', storeId: 1 },
        { date: '2026-11-02', storeId: 3 },
      ],
    ),
    [
      { startDate: '2026-11-01', endDate: '2026-11-01', storeIds: [3] },
      { startDate: '2026-11-02', endDate: '2026-11-02', storeIds: [1] },
    ],
  );
  const batches = missingSyncBatches('2026-10-01', '2026-10-31', [1], []);
  assert.equal(batches.length, 8);
  assert.equal(batches.at(-1)?.endDate, '2026-10-31');
});
test('run7: nomes e conceitos aceitam acentos sem inventar equivalência de quebra FLVO', () => {
  assert.equal(normalizeName('  LÚCRO   Líquido  '), 'lucro liquido');
  assert.equal(industryConcept('lucro liquido'), 'net_profit');
  assert.equal(industryConcept('quebras hortifruti'), 'flvo_loss');
  assert.equal(
    comparableReference(
      { id: 'custom_x', name: 'Lucro líquido' },
      { metricKey: 'net_profit', unit: 'percentage', value: '2.9' },
      'percentage',
    ),
    true,
  );
  assert.equal(
    comparableReference(
      { id: 'custom_x', name: 'Quebras hortifruti' },
      { metricKey: 'flvo_loss', unit: 'percentage', value: '5.04' },
      'percentage',
    ),
    false,
  );
  assert.equal(
    comparableReference(
      { id: 'margin', name: 'Margem bruta' },
      { metricKey: 'net_profit', unit: 'percentage', value: '2.9' },
      'percentage',
    ),
    false,
  );
});
