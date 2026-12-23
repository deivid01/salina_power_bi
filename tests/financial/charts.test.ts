import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartReasons, pieData, resolveChart, type ChartShape } from '../../src/domain/charts';

const days = (n: number) => Array.from({ length: n }, (_, i) => `dia ${i + 1}`);
const shape = (value: Partial<ChartShape>): ChartShape => ({
  axis: 'time',
  categories: days(12),
  series: [{ name: 'Vendas', values: days(12).map(() => '10') }],
  ...value,
});
const available = (value: ChartShape) =>
  Object.entries(chartReasons(value))
    .filter(([, reason]) => !reason)
    .map(([kind]) => kind);

test('série mensal aceita linha e barras, e recusa pizza com muitos pontos no tempo', () => {
  assert.deepEqual(available(shape({ parts: 'categories' })), ['line', 'column', 'bar']);
  assert.match(chartReasons(shape({ parts: 'categories' })).pie!, /muitos pontos no tempo/);
});

test('ano diário de quatro lojas fica só na linha, e a pizza soma cada loja', () => {
  const values = days(365).map(() => '1.10');
  const year = shape({
    categories: days(365),
    series: ['Loja 1', 'Loja 3', 'Loja 4', 'Loja 5'].map((name) => ({ name, values })),
    parts: 'series',
  });
  assert.deepEqual(available(year), ['line', 'pie']);
  const [pie] = pieData(year) as Exclude<ReturnType<typeof pieData>, string>;
  assert.deepEqual(
    pie.slices.map((slice) => [slice.name, slice.value, slice.share]),
    ['Loja 1', 'Loja 3', 'Loja 4', 'Loja 5'].map((name) => [name, '401.5', '25']),
  );
});

test('itens sem sequência recusam linha, e muitos nomes recusam barras verticais', () => {
  const sections = shape({
    axis: 'nominal',
    categories: days(13),
    series: [{ name: 'Vendas', values: days(13).map(() => '10') }],
  });
  assert.deepEqual(available(sections), ['bar']);
  assert.deepEqual(
    available(
      shape({
        axis: 'nominal',
        categories: ['Loja 1', 'Loja 3'],
        series: [{ name: 'Margem', values: ['30', '28'] }],
      }),
    ),
    ['column', 'bar'],
  );
});

test('um único dia não vira linha', () => {
  const today = shape({ categories: ['23/12'], series: [{ name: 'Rede', values: ['10'] }] });
  assert.ok(chartReasons(today).line);
  assert.equal(resolveChart(chartReasons(today), 'line'), 'column');
});

test('pizza exige partes de um total, valores completos e não negativos', () => {
  const stores = (values: (string | null)[], extra: Partial<ChartShape> = {}) =>
    pieData(
      shape({
        axis: 'nominal',
        categories: ['a', 'b', 'c'],
        series: [{ name: 'x', values }],
        parts: 'categories',
        ...extra,
      }),
    );
  assert.match(stores(['1', '2', '3'], { parts: undefined }) as string, /mesmo total/);
  assert.match(stores(['1', null, '3']) as string, /indisponíveis/);
  assert.match(stores(['1', '2', '3'], { whole: [null] }) as string, /indisponíveis/);
  assert.match(stores(['1', '-2', '3']) as string, /negativos/);
  assert.match(stores(['0', '0', '0']) as string, /Não há valor/);
  assert.ok(Array.isArray(stores(['1', '0', '3'])));
});

test('pizza agrupa o restante e usa o total informado', () => {
  const [pie] = pieData(
    shape({
      axis: 'nominal',
      categories: ['a', 'b', 'c', 'd', 'e', 'f'],
      series: [{ name: 'x', values: ['5', '40', '10', '20', '1', '4'] }],
      parts: 'categories',
      whole: ['100'],
    }),
  ) as Exclude<ReturnType<typeof pieData>, string>;
  assert.deepEqual(
    pie.slices.map(({ name, value, rank }) => [name, value, rank]),
    [
      ['b', '40', 0],
      ['d', '20', 1],
      ['c', '10', 2],
      ['a', '5', 3],
      ['Demais', '25', null],
    ],
  );
});

test('duas pizzas usam os mesmos itens principais, com a mesma posição de cor', () => {
  const pies = pieData(
    shape({
      axis: 'ordered',
      categories: ['a', 'b', 'c', 'd', 'e'],
      series: [
        { name: 'A pagar', values: ['50', '20', '10', '15', '5'] },
        { name: 'A receber', values: ['1', '60', '30', '5', '4'] },
      ],
      parts: 'categories',
    }),
  ) as Exclude<ReturnType<typeof pieData>, string>;
  assert.deepEqual(
    pies.map((pie) => pie.title),
    ['A pagar', 'A receber'],
  );
  const ranks = pies.map((pie) => Object.fromEntries(pie.slices.map((s) => [s.name, s.rank])));
  assert.deepEqual(ranks[0], ranks[1]);
});

test('linha de acumulado não entra na pizza do Pareto', () => {
  const [pie] = pieData(
    shape({
      axis: 'ordered',
      categories: ['a', 'b'],
      series: [
        { name: 'Participação', values: ['60', '40'] },
        { name: 'Acumulado', type: 'line', values: ['60', '100'] },
      ],
      parts: 'categories',
      whole: ['100'],
    }),
  ) as Exclude<ReturnType<typeof pieData>, string>;
  assert.deepEqual(
    pie.slices.map((slice) => slice.share),
    ['60', '40'],
  );
});

test('escolha inadequada aos novos dados volta ao padrão do gráfico', () => {
  const reasons = chartReasons(shape({ parts: 'categories' }));
  assert.equal(resolveChart(reasons, 'line', 'bar'), 'bar');
  assert.equal(resolveChart(reasons, 'line', 'pie'), 'line');
});
