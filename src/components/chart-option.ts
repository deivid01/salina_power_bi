import type { EChartsCoreOption } from 'echarts/core';
import type { ChartKind, ChartShape, Pie, Slice } from '@/domain/charts';
import { pct } from './api';
import { formatUnit, type Unit } from './analytics-format';

// Ordem fixa validada para daltonismo e contraste nas superfícies clara e escura.
export const chartPalette = {
  light: ['#3568c4', '#12876d', '#b8591a', '#7e57c9'],
  dark: ['#5b8bea', '#1fa287', '#d17a35', '#9a78e0'],
};
// Cinza neutro para a série de referência, com contraste mínimo de 3:1.
export const referenceColor = { light: '#8b95a7', dark: '#7c879b' };
type Theme = 'light' | 'dark';
export type ChartSeries = ChartShape['series'][number] & { color?: number; muted?: boolean };
export const seriesColor = (item: ChartSeries, index: number, theme: Theme) =>
  item.muted ? referenceColor[theme] : chartPalette[theme][(item.color ?? index) % 4];
const storeSlot: Record<number, number> = { 1: 0, 3: 1, 4: 2, 5: 3 };
export const storeColor = (id: number) => storeSlot[id] ?? 0;

export type ChartData = Omit<ChartShape, 'series'> & {
  series: ChartSeries[];
  // Cor própria de cada categoria, como a de cada loja.
  colors?: number[];
};
export const sliceColor = (slice: Slice, { parts, series, colors }: ChartData, theme: Theme) =>
  slice.index === null
    ? referenceColor[theme]
    : parts === 'series'
      ? seriesColor(series[slice.index], slice.index, theme)
      : chartPalette[theme][colors?.[slice.index] ?? slice.rank!];

const axisNumber = (unit: Unit) => (value: number) => {
  if (unit === 'percentage') return `${value.toLocaleString('pt-BR')}%`;
  if (unit !== 'currency') return value.toLocaleString('pt-BR');
  const size = Math.abs(value);
  if (size >= 1e6) return `${(value / 1e6).toLocaleString('pt-BR')} mi`;
  if (size >= 1e3) return `${(value / 1e3).toLocaleString('pt-BR')} mil`;
  return value.toLocaleString('pt-BR');
};
// Mesmo limite da regra @container em reports.css.
const pieStackWidth = 520;
export const barHeight = (data: ChartData) =>
  Math.max(170, data.categories.length * (data.series.length * 15 + 14) + 60);

export function chartOption({
  element,
  data,
  kind,
  pies,
  unit,
  theme,
  max,
  legend,
}: {
  element: HTMLElement;
  data: ChartData;
  kind: ChartKind;
  pies: Pie[];
  unit: Unit;
  theme: Theme;
  max?: number;
  legend: boolean;
}): EChartsCoreOption {
  const style = getComputedStyle(document.documentElement);
  const [muted, border, surface, text] = ['--muted', '--border', '--surface', '--text'].map(
    (name) => style.getPropertyValue(name).trim(),
  );
  const width = element.clientWidth;
  const { axis, categories, series, colors } = data;
  const value = (item: unknown) =>
    formatUnit(unit, item == null || item === '-' ? null : String(item));
  const tooltip = {
    backgroundColor: surface,
    borderColor: border,
    textStyle: { color: text, fontSize: 12 },
    confine: true,
  };
  const common = {
    animation: false,
    // O ECharts mede os rótulos em canvas, que não resolve 'inherit'.
    textStyle: { fontFamily: getComputedStyle(element).fontFamily },
    legend: {
      show: legend,
      bottom: 0,
      icon: 'roundRect',
      itemWidth: 14,
      itemHeight: kind === 'line' ? 4 : 9,
      textStyle: { color: muted, fontSize: 13 },
      // Ocultar uma fatia mudaria o círculo sem mudar as participações escritas.
      selectedMode: kind !== 'pie',
      formatter: (name: string) => {
        const slice = pies.length === 1 && pies[0].slices.find((item) => item.name === name);
        return slice ? `${name} ${pct(slice.share)}` : name;
      },
    },
  };
  if (kind === 'pie') {
    // Lado a lado em pouca largura, os rótulos das duas pizzas se sobreporiam.
    const stacked = pies.length > 1 && width < pieStackWidth;
    const share = (i: number) => (i + 0.5) / pies.length;
    return {
      ...common,
      title: pies.map((pie, i) => ({
        text: pie.title,
        left: stacked ? '50%' : `${share(i) * 100}%`,
        top: stacked ? `${(i / pies.length) * 100}%` : 0,
        textAlign: 'center',
        textStyle: { color: muted, fontSize: 13, fontWeight: 600 },
      })),
      tooltip: {
        ...tooltip,
        trigger: 'item',
        valueFormatter: (item: unknown) => value(item),
      },
      series: pies.map((pie, i) => ({
        type: 'pie',
        name: pie.title,
        center: stacked
          ? ['50%', `${share(i) * 100 + 3}%`]
          : [`${share(i) * 100}%`, legend ? '46%' : '52%'],
        radius: stacked ? '46%' : '70%',
        itemStyle: { borderColor: surface, borderWidth: 2 },
        label: {
          color: text,
          fontSize: 13,
          formatter: ({ data: slice }: { data: { share: string } }) => pct(slice.share),
        },
        labelLine: { length: 8, length2: 6, lineStyle: { color: border } },
        data: pie.slices.map((slice) => ({
          name: slice.name,
          value: Number(slice.value),
          share: slice.share,
          itemStyle: { color: sliceColor(slice, data, theme) },
          // Fatias finas ficam só na legenda e na dica, para os rótulos não se sobreporem.
          ...(Number(slice.share) < 3
            ? { label: { show: false }, labelLine: { show: false } }
            : {}),
        })),
      })),
    };
  }
  const horizontal = kind === 'bar';
  const wide = width >= 480;
  const slot = (width - 70) / categories.length;
  const named = axis === 'nominal' && !horizontal;
  const labels = {
    type: 'category',
    data: categories,
    inverse: horizontal,
    axisLine: { lineStyle: { color: border } },
    axisTick: { show: false },
    axisLabel: {
      color: muted,
      ...(horizontal
        ? {
            width: wide ? 150 : 110,
            overflow: categories.length > 12 ? 'truncate' : 'break',
          }
        : named
          ? {
              interval: 0,
              // Sem largura para o nome inteiro, o rótulo inclina em vez de sumir.
              ...(slot >= 64
                ? { width: slot - 8, overflow: 'break' }
                : { rotate: 50, width: 96, overflow: 'truncate' }),
            }
          : { hideOverlap: true }),
    },
  };
  const values = {
    type: 'value',
    max,
    axisLabel: { color: muted, formatter: axisNumber(unit), hideOverlap: true },
    splitLine: { lineStyle: { color: border } },
  };
  const valueLabels = horizontal && wide && series.length === 1;
  return {
    ...common,
    grid: {
      left: 8,
      right: valueLabels ? 112 : 16,
      top: 14,
      bottom: legend ? 36 : 4,
      containLabel: true,
    },
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      axisPointer: { type: kind === 'line' ? 'line' : 'shadow' },
      valueFormatter: (item: unknown) => value(item),
    },
    xAxis: horizontal ? values : labels,
    yAxis: horizontal ? labels : values,
    series: series.map((item, index) => {
      const color = seriesColor(item, index, theme);
      const type = kind === 'line' ? 'line' : (item.type ?? 'bar');
      return {
        name: item.name,
        type,
        data: item.values.map((entry, i) =>
          entry === null
            ? null
            : type === 'bar' && colors
              ? {
                  value: Number(entry),
                  itemStyle: { color: chartPalette[theme][colors[i]] },
                }
              : Number(entry),
        ),
        itemStyle: {
          color,
          ...(type === 'bar'
            ? { borderRadius: horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0] }
            : { borderColor: surface, borderWidth: 2 }),
        },
        ...(type === 'bar'
          ? {
              barMaxWidth: 22,
              barGap: '12%',
              ...(valueLabels
                ? {
                    label: {
                      show: true,
                      position: 'right',
                      color: text,
                      fontSize: 12,
                      formatter: ({ dataIndex }: { dataIndex: number }) =>
                        value(item.values[dataIndex]),
                    },
                  }
                : {}),
            }
          : {
              symbol: 'circle',
              symbolSize: 8,
              // Em séries longas os marcadores se tocariam e esconderiam a linha.
              showAllSymbol: categories.length > 31 ? 'auto' : true,
              connectNulls: false,
              lineStyle: { width: 2, color, cap: 'round', join: 'round' },
              ...(legend && series.length === 1 ? { areaStyle: { color, opacity: 0.1 } } : {}),
            }),
      };
    }),
  };
}
