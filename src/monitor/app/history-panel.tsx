import { useEffect, useMemo, useState } from 'react';
import { AnalyticsChart } from '@/components/analytics-chart';
import type { Unit } from '@/components/analytics-format';
import { Loading } from '@/components/ui/feedback';
import { useDark } from '@/components/ui/theme';
import type { MetricName, Range, Series } from '../types';
import { request } from './request';

const ranges: [Range, string][] = [
  ['1h', '1 hora'],
  ['24h', '24 horas'],
  ['7d', '7 dias'],
];
const charts: { title: string; unit: Unit; max?: number; lines: [MetricName, string][] }[] = [
  {
    title: 'Processador e memória (%)',
    unit: 'percentage',
    max: 100,
    lines: [
      ['cpu', 'Processador'],
      ['memory', 'Memória'],
    ],
  },
  {
    title: 'Disco em uso (%)',
    unit: 'percentage',
    max: 100,
    lines: [['disk', 'Disco /']],
  },
  {
    title: 'Tempo de resposta (ms)',
    unit: 'quantity',
    lines: [
      ['web', 'Painel do BI'],
      ['postgres', 'PostgreSQL'],
    ],
  },
  {
    title: 'Rede (KB por segundo)',
    unit: 'quantity',
    lines: [
      ['received', 'Recebida'],
      ['sent', 'Enviada'],
    ],
  },
  {
    title: 'Duração da leitura do Solidus (segundos)',
    unit: 'quantity',
    lines: [['solidus', 'Leitura do Solidus']],
  },
  {
    title: 'Conexões do PostgreSQL',
    unit: 'quantity',
    lines: [['connections', 'Conexões em uso']],
  },
];

function HistoryChart({
  chart: { title, unit, max, lines },
  history,
  dark,
}: {
  chart: (typeof charts)[number];
  history: Series;
  dark: boolean;
}) {
  const series = useMemo(
    () => lines.map(([name, label]) => ({ name: label, values: history.values[name] })),
    [lines, history],
  );
  return (
    <div>
      <h3>{title}</h3>
      <AnalyticsChart
        categories={history.labels}
        series={series}
        unit={unit}
        max={max}
        dark={dark}
        description={title}
      />
    </div>
  );
}

export function HistoryPanel() {
  const dark = useDark();
  const [range, setRange] = useState<Range>('24h');
  const [loaded, setLoaded] = useState<{ range: Range; history: Series } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const history = await request<Series>('/api/history?range=' + range);
        if (!active) return;
        setLoaded({ range, history });
        setFailed(false);
      } catch {
        if (active) setFailed(true);
      }
    };
    void load();
    const timer = setInterval(load, 60000);
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [range]);
  return (
    <section
      className="panel"
      aria-labelledby="history-title"
      aria-busy={!failed && loaded?.range !== range}
    >
      <div className="panel-heading">
        <div>
          <h2 id="history-title">Histórico</h2>
          <p>Médias de cada intervalo. O monitor guarda 7 dias.</p>
        </div>
        <div className="segmented" role="group" aria-label="Período do histórico">
          {ranges.map(([value, name]) => (
            <button
              key={value}
              type="button"
              aria-pressed={range === value}
              onClick={() => setRange(value)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      {failed && (
        <p className="error-message" role="alert">
          Não foi possível ler o histórico agora. A página tenta de novo em um minuto.
        </p>
      )}
      {loaded ? (
        <div className="monitor-charts">
          {charts.map((chart) => (
            <HistoryChart key={chart.title} chart={chart} history={loaded.history} dark={dark} />
          ))}
        </div>
      ) : (
        !failed && <Loading>Lendo o histórico...</Loading>
      )}
    </section>
  );
}
