'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { init, use as registerCharts } from 'echarts/core';
import { BarChart, LineChart, PieChart } from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
} from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import { chartReasons, pieData, resolveChart, type ChartKind } from '@/domain/charts';
import { pct } from './api';
import { formatUnit, type Unit } from './analytics-format';
import { barHeight, chartOption, seriesColor, sliceColor, type ChartData } from './chart-option';
import { ChartTypeToggle } from './chart-type-toggle';
import { Col, Num } from './ui/table';

registerCharts([
  BarChart,
  LineChart,
  PieChart,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
  SVGRenderer,
]);

// A escolha sobrevive à troca de filtros e de página, mas não ao recarregar.
const choices = new Map<string, ChartKind>();

export function AnalyticsChart({
  axis = 'time',
  categories,
  series,
  parts,
  whole,
  colors,
  unit,
  description,
  dark,
  kind: preferred = 'line',
  max,
  className = 'analytics-chart',
  innerLegend = false,
  table = true,
}: Omit<ChartData, 'axis'> & {
  axis?: ChartData['axis'];
  unit: Unit;
  description: string;
  dark: boolean;
  kind?: ChartKind;
  max?: number;
  className?: string;
  // Legenda dentro do gráfico, que oculta e mostra séries ao clicar.
  innerLegend?: boolean;
  table?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState(() => choices.get(description));
  const theme = dark ? 'dark' : 'light';
  const data = useMemo<ChartData>(
    () => ({ axis, categories, series, parts, whole, colors }),
    [axis, categories, series, parts, whole, colors],
  );
  const reasons = useMemo(() => chartReasons(data), [data]);
  const kind = resolveChart(reasons, preferred, chosen);
  const pies = useMemo(() => {
    const result = kind === 'pie' ? pieData(data) : [];
    return typeof result === 'string' ? [] : result;
  }, [data, kind]);
  const legend = innerLegend;
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const chart = init(element, undefined, { renderer: 'svg' });
    let width = 0;
    const draw = () => {
      if (!element.clientWidth) return;
      chart.resize();
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      chart.setOption(chartOption({ element, data, kind, pies, unit, theme, max, legend }), true);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [data, kind, pies, unit, theme, max, legend]);
  const entries =
    kind === 'pie'
      ? [
          ...new Map(
            pies.flatMap((pie) => pie.slices).map((slice) => [slice.name, slice] as const),
          ).values(),
        ].map((slice) => ({
          name: slice.name,
          detail: pies.length === 1 ? pct(slice.share) : '',
          line: false,
          color: sliceColor(slice, data, theme),
        }))
      : series.length > 1
        ? series.map((item, index) => ({
            name: item.name,
            detail: '',
            line: kind === 'line' || item.type === 'line',
            color: seriesColor(item, index, theme),
          }))
        : [];
  return (
    <div className="chart-block">
      <div className="chart-head">
        {!innerLegend && entries.length > 0 && (
          <ul className="chart-legend" aria-hidden>
            {entries.map((item) => (
              <li key={item.name}>
                <span
                  data-kind={item.line ? 'line' : undefined}
                  style={{ background: item.color }}
                />
                {item.name}
                {item.detail && <b>{item.detail}</b>}
              </li>
            ))}
          </ul>
        )}
        <ChartTypeToggle
          label={description}
          value={kind}
          reasons={reasons}
          onChange={(next) => {
            choices.set(description, next);
            setChosen(next);
          }}
        />
      </div>
      <div
        ref={ref}
        className={className}
        style={kind === 'bar' ? { height: barHeight(data) + (legend ? 32 : 0) } : undefined}
        role="img"
        aria-label={description}
        data-chart={kind}
        data-pies={pies.length || undefined}
      />
      {table && (
        <details className="chart-data">
          <summary>Ver dados em tabela</summary>
          <div className="table-wrap">
            <table className="report-table">
              <thead>
                <tr>
                  <th scope="col">Referência</th>
                  {series.map((item) => (
                    <Col key={item.name} unit={unit}>
                      {item.name}
                    </Col>
                  ))}
                </tr>
              </thead>
              <tbody>
                {categories.map((category, i) => (
                  <tr key={category + i}>
                    <th scope="row">{category}</th>
                    {series.map((item) => (
                      <Num key={item.name}>{formatUnit(unit, item.values[i])}</Num>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
