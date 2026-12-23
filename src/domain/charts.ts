import Decimal from 'decimal.js';

export const chartKinds = ['line', 'column', 'bar', 'pie'] as const;
export type ChartKind = (typeof chartKinds)[number];
export const chartNames: Record<ChartKind, string> = {
  line: 'Linha',
  column: 'Barras verticais',
  bar: 'Barras horizontais',
  pie: 'Pizza',
};
type Value = string | null;
export type ChartShape = {
  // time: datas; ordered: faixas ou classificação; nominal: nomes sem ordem própria.
  axis: 'time' | 'ordered' | 'nominal';
  categories: string[];
  series: { name: string; values: Value[]; type?: 'line' | 'bar' }[];
  // O que divide o total na pizza. Sem isso, os valores não são partes de um mesmo todo.
  parts?: 'categories' | 'series';
  // Total de cada série quando o gráfico mostra só uma parte das categorias.
  whole?: Value[];
};
// `rank` identifica a parte entre as maiores; nulo é o agrupamento das demais.
export type Slice = {
  name: string;
  value: string;
  share: string;
  index: number | null;
  rank: number | null;
};
export type Pie = { title: string; slices: Slice[] };

const maxSlices = 4;
const maxPies = 2;
const columnLimit = 124;
const barLimit = 48;
const nameLimit = 12;

type Whole = { title: string; values: Value[]; total?: Value };
function split(names: string[], wholes: Whole[]): Pie[] | string {
  if (names.length < 2) return 'A pizza precisa de pelo menos duas partes.';
  if (wholes.some(({ values, total }) => total === null || values.some((value) => value === null)))
    return 'Há valores indisponíveis, e a pizza precisa do total completo.';
  const rows = wholes.map(({ values }) => names.map((_, i) => new Decimal(values[i]!)));
  if (rows.flat().some((value) => value.lessThan(0)))
    return 'Há valores negativos, que não podem ser fatias de um total.';
  const add = (values: Decimal[]) =>
    values.reduce((total, value) => total.plus(value), new Decimal(0));
  const totals = rows.map((row, i) => Decimal.max(add(row), wholes[i].total ?? 0));
  if (totals.some((total) => total.isZero())) return 'Não há valor a dividir neste recorte.';
  // As maiores partes são as mesmas em todas as pizzas, para a cor identificar sempre o mesmo item.
  const weight = names.map((_, i) => add(rows.map((row, r) => row[i].div(totals[r]))));
  const order = names
    .map((_, i) => i)
    .filter((i) => !weight[i].isZero())
    .sort((a, b) => weight[b].comparedTo(weight[a]) || a - b);
  const leaders = order.slice(0, maxSlices);
  return wholes.map(({ title }, r) => {
    const total = totals[r];
    const slice = (name: string, value: Decimal, index: number | null, rank: number | null) => ({
      name,
      value: value.toString(),
      share: value.div(total).times(100).toString(),
      index,
      rank,
    });
    const rest = total.minus(add(leaders.map((i) => rows[r][i])));
    return {
      title,
      slices: [
        ...leaders
          .map((i, rank) => slice(names[i], rows[r][i], i, rank))
          .filter((item) => Number(item.value) > 0),
        // As participações arredondadas na origem podem somar 99,99%.
        ...(rest.div(total).greaterThan('0.0005') ? [slice('Demais', rest, null, null)] : []),
      ],
    };
  });
}

// Devolve as pizzas do gráfico ou o motivo de não haver uma.
export function pieData({ axis, categories, series, parts, whole }: ChartShape): Pie[] | string {
  if (!parts) return 'Os valores não são partes de um mesmo total.';
  const measures = series.filter((item) => item.type !== 'line');
  if (parts === 'series')
    return split(
      measures.map((item) => item.name),
      [
        {
          title: '',
          values: measures.map(({ values }) =>
            values.some((value) => value === null)
              ? null
              : values.reduce((total, value) => total.plus(value!), new Decimal(0)).toString(),
          ),
        },
      ],
    );
  if (axis === 'time' && categories.length > maxSlices)
    return 'São muitos pontos no tempo para uma pizza.';
  if (measures.length > maxPies) return 'São muitas medidas para comparar em pizzas.';
  return split(
    categories,
    measures.map((item, i) => ({
      title: measures.length > 1 ? item.name : '',
      values: categories.map((_, index) => item.values[index] ?? null),
      total: whole?.[i],
    })),
  );
}

// Motivo que impede cada tipo; nulo quando o tipo serve para os dados.
export function chartReasons(shape: ChartShape): Record<ChartKind, string | null> {
  const { axis, categories, series } = shape;
  const marks = categories.length * series.length;
  const pie = pieData(shape);
  return {
    line:
      axis === 'nominal'
        ? 'A linha mostra evolução, e estes itens não têm uma sequência.'
        : categories.length < 2
          ? 'A linha precisa de pelo menos dois pontos.'
          : null,
    column:
      marks > columnLimit
        ? 'São muitos pontos para barras. Use a linha.'
        : axis === 'nominal' && categories.length > nameLimit
          ? 'São muitos nomes para o eixo. Use barras horizontais.'
          : null,
    bar:
      axis !== 'nominal' && marks > barLimit
        ? 'São muitos pontos para barras horizontais. Use linha ou barras verticais.'
        : null,
    pie: typeof pie === 'string' ? pie : null,
  };
}

// Tipo exibido: a escolha da pessoa, o padrão do gráfico ou o primeiro que serve aos dados.
export function resolveChart(
  reasons: Record<ChartKind, string | null>,
  preferred: ChartKind,
  chosen?: ChartKind,
): ChartKind {
  return (
    [chosen, preferred, 'column' as const, 'bar' as const, 'line' as const].find(
      (kind) => kind && !reasons[kind],
    ) ?? preferred
  );
}
