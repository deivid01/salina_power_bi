'use client';

import { useId, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Filter, GitCompareArrows, CalendarDays, RotateCcw, X } from 'lucide-react';
import { localDay } from '@/domain/sync-jobs';
import { reportPeriodInput } from '@/domain/validation';
import { normalizeName } from '@/domain/indicators';
import { salesGiveawaySection } from '@/domain/financial';
import { shiftMonth } from '@/domain/finance';
import { monthWindow, shiftDay } from '@/domain/sales-targets';
import { Button } from './ui/button';
import { comparisonRef, revealComparison, revealPanel } from './ui/reveal';
import type { Me } from './types';

export const brazilianDay = (date: string) => date.split('-').reverse().join('/');
export const dateRange = (start: string, end: string) =>
  start === end ? brazilianDay(start) : brazilianDay(start) + ' a ' + brazilianDay(end);

export function writeReportFilters(params: URLSearchParams) {
  window.history.pushState(null, '', window.location.pathname + (params.size ? '?' + params : ''));
}
type Range = { start: string; end: string };
export function reportRange(
  search: URLSearchParams | ReturnType<typeof useSearchParams>,
  fallback?: Range,
) {
  const today = localDay();
  const initial = fallback ?? { start: today, end: today };
  const start = search.get('start') ?? initial.start;
  const end = search.get('end') ?? initial.end;
  return reportPeriodInput.safeParse({ start, end }).success && end <= today
    ? { start, end }
    : initial;
}
export const previousMonth = () => monthWindow(shiftMonth(localDay().slice(0, 7), -1));
const periodPresets = (): [string, Range][] => {
  const today = localDay();
  const yesterday = shiftDay(today, -1);
  return [
    ['Mês anterior', previousMonth()],
    ['Mês atual', { start: today.slice(0, 7) + '-01', end: today }],
    ['Últimos 90 dias', { start: shiftDay(yesterday, -89), end: yesterday }],
    [
      'Últimos 12 meses',
      { start: shiftMonth(today.slice(0, 7), -12) + '-01', end: previousMonth().end },
    ],
  ];
};
const dailyPresets = (): [string, Range][] => {
  const today = localDay();
  const yesterday = shiftDay(today, -1);
  return [
    ['Hoje', { start: today, end: today }],
    ['Ontem', { start: yesterday, end: yesterday }],
    ['Últimos 7 dias', { start: shiftDay(today, -6), end: today }],
    ['Mês atual', { start: today.slice(0, 7) + '-01', end: today }],
    ['Mês anterior', previousMonth()],
  ];
};
// Preenche as datas do formulário; o filtro só é aplicado na confirmação.
export function PeriodPresets({ from, to }: { from: string; to: string }) {
  return (
    <div className="report-presets" role="group" aria-label="Períodos rápidos">
      {periodPresets().map(([label, range]) => (
        <button
          key={label}
          type="button"
          className="text-button"
          onClick={(event) => {
            const form = event.currentTarget.form!;
            (form.elements.namedItem(from) as HTMLInputElement).value = range.start;
            (form.elements.namedItem(to) as HTMLInputElement).value = range.end;
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function SearchSelect({
  label,
  name,
  value,
  options,
}: {
  label: string;
  name: string;
  value: string;
  options: { value: string; label: string }[];
}) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(value);
  const id = useId();
  const visible = options.filter(
    (row) => row.value === selected || normalizeName(row.label).includes(normalizeName(query)),
  );
  return (
    <div className="search-field">
      <div>
        <label htmlFor={id}>{label}</label>
        <select id={id} name={name} value={selected} onChange={(e) => setSelected(e.target.value)}>
          {visible.map((row) => (
            <option key={row.value} value={row.value}>
              {row.label}
            </option>
          ))}
        </select>
      </div>
      <input
        aria-label={'Buscar em ' + label.toLowerCase()}
        type="search"
        placeholder="Buscar"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
    </div>
  );
}

type Mode = 'filter' | 'stores' | 'periods';
// No celular a faixa de períodos rola: o período em uso precisa começar visível.
function showSelectedPeriod(group: HTMLDivElement | null) {
  const selected = group?.querySelector<HTMLElement>('[aria-pressed="true"]');
  if (group && selected) group.scrollLeft = selected.offsetLeft - group.offsetLeft - 24;
}

export function ReportToolbar({
  me,
  store,
  section,
  loss = false,
  dimensions = [],
  range,
  withSection = true,
  resetKeys = [],
}: {
  me: Me;
  store: string;
  section: string;
  loss?: boolean;
  dimensions?: { groupId: number | null; subgroupId: number | null }[];
  range?: Range;
  withSection?: boolean;
  resetKeys?: string[];
}) {
  const current = useSearchParams();
  const [mode, setMode] = useState<Mode | null>(null);
  const [error, setError] = useState('');
  const { start, end } = reportRange(current, range);
  const today = localDay();
  const stores = [
    { value: '', label: 'Todas as lojas' },
    ...me.stores.map((s) => ({ value: String(s.id), label: 'Loja ' + s.id })),
  ];
  const sections = [
    { value: '', label: 'Todas as seções' },
    ...me.sections
      .filter((s) => s.id > 0 && (loss || s.id !== salesGiveawaySection))
      .map((s) => ({ value: String(s.id), label: s.name })),
  ];
  const selectedStore =
    stores.find((s) => s.value === store)?.label ?? 'Lojas ' + store.replaceAll(',', ', ');
  const selectedSection = sections.find((s) => s.value === section)?.label;
  const groupOptions = (key: 'groupId' | 'subgroupId', param: string) =>
    [
      ...new Set([
        ...dimensions
          .map((row) => row[key])
          .filter((value) => value != null)
          .map(String),
        ...(current.get(param) ? [current.get(param)!] : []),
      ]),
    ].sort((a, b) => Number(a) - Number(b));
  const applyPeriod = (next: Range) => {
    const params = new URLSearchParams(current.toString());
    params.set('start', next.start);
    params.set('end', next.end);
    for (const key of ['page', 'product', ...resetKeys]) params.delete(key);
    writeReportFilters(params);
    setMode(null);
    setError('');
  };
  const action = (next: Mode) => {
    setMode(mode === next ? null : next);
    setError('');
  };
  const clear = () => {
    if (current.size) writeReportFilters(new URLSearchParams());
    setMode(null);
    setError('');
  };
  const ranges =
    mode === 'stores'
      ? [
          {
            from: 'compareStart',
            to: 'compareEnd',
            label: 'Período',
            start: current.get('compareStart') ?? start,
            end: current.get('compareEnd') ?? end,
          },
        ]
      : mode === 'periods'
        ? [
            {
              from: 'periodStart',
              to: 'periodEnd',
              label: 'Primeiro período',
              start: current.get('periodStart') ?? start,
              end: current.get('periodEnd') ?? end,
            },
            {
              from: 'secondStart',
              to: 'secondEnd',
              label: 'Segundo período',
              start: current.get('secondStart') ?? start,
              end: current.get('secondEnd') ?? end,
            },
          ]
        : [{ from: 'start', to: 'end', label: '', start, end }];
  return (
    <section className="report-toolbar" aria-label="Filtros e comparações">
      <div className="toolbar-row">
        <div
          ref={showSelectedPeriod}
          className="report-toggle quick-periods"
          role="group"
          aria-label="Período rápido"
        >
          {(range ? periodPresets() : dailyPresets()).map(([label, preset]) => (
            <button
              key={label}
              type="button"
              aria-pressed={preset.start === start && preset.end === end}
              onClick={() => applyPeriod(preset)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="report-actions">
          <Button
            variant={mode === 'filter' ? 'default' : 'outline'}
            onClick={() => action('filter')}
            aria-expanded={mode === 'filter'}
          >
            <Filter size={17} />
            Filtrar resultados
          </Button>
          <Button
            variant={mode === 'stores' ? 'default' : 'outline'}
            onClick={() => action('stores')}
            aria-expanded={mode === 'stores'}
          >
            <GitCompareArrows size={17} />
            Comparar lojas
          </Button>
          <Button
            variant={mode === 'periods' ? 'default' : 'outline'}
            onClick={() => action('periods')}
            aria-expanded={mode === 'periods'}
          >
            <CalendarDays size={17} />
            Comparar períodos
          </Button>
          {!loss && (
            <Button variant="outline" onClick={clear} disabled={!current.size && !mode}>
              <RotateCcw size={16} />
              Limpar filtros
            </Button>
          )}
        </div>
      </div>
      <div className="active-filters">
        <span>{dateRange(start, end)}</span>
        <span>{selectedStore}</span>
        {withSection && section && <span>{selectedSection}</span>}
        {loss &&
          ['group', 'subgroup', 'q', 'code', 'type'].map(
            (key) =>
              current.get(key) && (
                <span key={key}>
                  {
                    {
                      group: 'Grupo ',
                      subgroup: 'Subgrupo ',
                      q: 'Produto ',
                      code: 'Ajuste ',
                      type: 'Quebra ',
                    }[key]
                  }
                  {key === 'type'
                    ? current.get(key) === 'visible'
                      ? 'visível'
                      : 'invisível'
                    : current.get(key)}
                </span>
              ),
          )}
        {loss &&
          (current.get('start') ||
            current.get('end') ||
            store ||
            section ||
            ['group', 'subgroup', 'code', 'type', 'q', 'product'].some((key) =>
              current.has(key),
            )) && (
            <button type="button" className="text-button" onClick={clear}>
              Restaurar visão de hoje
            </button>
          )}
      </div>
      {mode && (
        <form
          className="panel report-filter-form"
          key={mode}
          ref={revealPanel}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setMode(null);
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            const next = new URLSearchParams(current.toString());
            for (const range of ranges) {
              const start = String(fields.get(range.from)),
                end = String(fields.get(range.to));
              if (!reportPeriodInput.safeParse({ start, end }).success || end > today) {
                setError('Informe datas válidas até hoje, com intervalo de até 397 dias.');
                return;
              }
            }
            if (mode === 'stores' || mode === 'periods') {
              const chosen = fields.getAll('compareStore');
              if (mode === 'stores' && chosen.length < 2) {
                setError('Selecione pelo menos duas lojas.');
                return;
              }
              next.set(mode === 'stores' ? 'compare' : 'periodStores', chosen.join(','));
            }
            for (const [key, value] of fields) {
              if (key === 'compareStore') continue;
              if (value || key === 'compareSection' || key === 'periodSection')
                next.set(key, String(value));
              else next.delete(key);
            }
            if (mode === 'filter') {
              next.delete('page');
              next.delete('product');
              for (const key of resetKeys) next.delete(key);
            }
            writeReportFilters(next);
            if (mode !== 'filter') revealComparison(mode);
            setMode(null);
          }}
        >
          <div className="panel-heading">
            <h2>
              {mode === 'filter'
                ? 'Filtros'
                : mode === 'stores'
                  ? 'Comparação por loja'
                  : 'Comparação por período'}
            </h2>
            <button
              type="button"
              className="icon-button"
              aria-label="Fechar painel"
              onClick={() => setMode(null)}
            >
              <X size={16} />
            </button>
          </div>
          {mode !== 'filter' && (
            <fieldset className="report-store-checks">
              <legend>{mode === 'periods' ? 'Lojas dos dois períodos' : 'Lojas'}</legend>
              {me.stores.map((s) => (
                <label key={s.id}>
                  <input
                    type="checkbox"
                    name="compareStore"
                    value={s.id}
                    defaultChecked={(
                      current.get(mode === 'stores' ? 'compare' : 'periodStores') ?? store
                    )
                      .split(',')
                      .includes(String(s.id))}
                  />
                  Loja {s.id}
                </label>
              ))}
              {mode === 'periods' && (
                <small className="muted">Seleção vazia inclui todas as lojas.</small>
              )}
            </fieldset>
          )}
          <div className="report-fields">
            {mode === 'filter' && (
              <SearchSelect
                name="store"
                label="Selecione a loja"
                value={store}
                options={
                  store.includes(',') ? [...stores, { value: store, label: selectedStore }] : stores
                }
              />
            )}
            {ranges.map((range) => (
              <fieldset key={range.from} className="report-dates">
                {range.label && <legend>{range.label}</legend>}
                <label>
                  Filtrar de
                  <input
                    required
                    name={range.from}
                    type="date"
                    max={today}
                    defaultValue={range.start}
                  />
                </label>
                <label>
                  Até
                  <input
                    required
                    name={range.to}
                    type="date"
                    max={today}
                    defaultValue={range.end}
                  />
                </label>
              </fieldset>
            ))}
            {withSection && (
              <SearchSelect
                name={
                  mode === 'stores'
                    ? 'compareSection'
                    : mode === 'periods'
                      ? 'periodSection'
                      : 'section'
                }
                label="Seção"
                value={
                  mode === 'filter'
                    ? section
                    : (current.get(mode === 'stores' ? 'compareSection' : 'periodSection') ??
                      section)
                }
                options={sections}
              />
            )}
            {loss && mode === 'filter' && (
              <>
                <label>
                  Grupo
                  <select name="group" defaultValue={current.get('group') ?? ''}>
                    <option value="">Todos</option>
                    {groupOptions('groupId', 'group').map((code) => (
                      <option key={code}>{code}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Subgrupo
                  <select name="subgroup" defaultValue={current.get('subgroup') ?? ''}>
                    <option value="">Todos</option>
                    {groupOptions('subgroupId', 'subgroup').map((code) => (
                      <option key={code}>{code}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Produto
                  <input
                    name="q"
                    type="search"
                    maxLength={100}
                    defaultValue={current.get('q') ?? ''}
                    placeholder="Código ou descrição"
                  />
                </label>
                <label>
                  Tipo de quebra
                  <select name="type" defaultValue={current.get('type') ?? ''}>
                    <option value="">Visível e invisível</option>
                    <option value="visible">Visível</option>
                    <option value="invisible">Invisível</option>
                  </select>
                </label>
                <label>
                  Código de ajuste
                  <input
                    name="code"
                    min="0"
                    type="number"
                    defaultValue={current.get('code') ?? ''}
                    placeholder="Todos"
                  />
                </label>
              </>
            )}
          </div>
          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}
          <Button type="submit">
            {mode === 'filter' ? 'Realizar filtragem' : 'Aplicar comparação'}
          </Button>
        </form>
      )}
    </section>
  );
}

const comparisonRefs = { stores: comparisonRef('stores'), periods: comparisonRef('periods') };
export function ComparisonPanel({
  period = false,
  children,
}: {
  period?: boolean;
  children: React.ReactNode;
}) {
  const title = period ? 'Comparação por período' : 'Comparação por loja';
  return (
    <section
      ref={comparisonRefs[period ? 'periods' : 'stores']}
      className="panel"
      tabIndex={-1}
      aria-label={title}
    >
      <ComparisonHeading period={period}>{title}</ComparisonHeading>
      {children}
    </section>
  );
}

function ComparisonHeading({ children, period }: { children: React.ReactNode; period: boolean }) {
  const search = useSearchParams();
  return (
    <div className="panel-heading">
      <h2>{children}</h2>
      <button
        type="button"
        className="text-button"
        onClick={() => {
          const params = new URLSearchParams(search.toString());
          for (const key of period
            ? [
                'periodStart',
                'periodEnd',
                'secondStart',
                'secondEnd',
                'periodStores',
                'periodSection',
              ]
            : ['compare', 'compareStart', 'compareEnd', 'compareSection'])
            params.delete(key);
          writeReportFilters(params);
        }}
      >
        Fechar comparação
      </button>
    </div>
  );
}
