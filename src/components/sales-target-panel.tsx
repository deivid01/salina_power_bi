'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { Info, Target } from 'lucide-react';
import type { listSalesTargets, salesTargetProgress, targetPreview } from '@/server/sales-targets';
import { localDay } from '@/domain/sync-jobs';
import { salesGiveawaySection } from '@/domain/financial';
import type { Me } from './types';
import { api, brl, pct } from './api';
import { dateRange, brazilianDay } from './report-filters';
import { SalesChart } from './chart';
import { EmptyState, LoadingInline, Notice } from './ui/feedback';
import { revealForm } from './ui/reveal';
import { monthLabel } from './analytics-format';
import { Button } from './ui/button';
import { useReport, type DemandRange } from './use-report';
import { Col, Num, Value } from './ui/table';
import { PanelTitle } from './ui/panel-title';

type Progress = Awaited<ReturnType<typeof salesTargetProgress>>;
type Preview = Awaited<ReturnType<typeof targetPreview>>;
type SalesTarget = Awaited<ReturnType<typeof listSalesTargets>>[number];
const references = ['Mês anterior', 'Mesmo mês do ano anterior'];
const pendingMonth = (data: Progress): DemandRange[] =>
  data.missing
    ? [
        {
          start: data.start,
          end: data.end < localDay() ? data.end : localDay(),
          storeIds: data.stores.map((s) => s.storeId),
        },
      ]
    : [];
const noRanges = () => [];

function targetUrl(month: string, store: string, section: string, growth?: string) {
  return (
    '/api/sales-targets?' +
    new URLSearchParams({
      month,
      ...(store ? { store } : {}),
      ...(section ? { section } : {}),
      ...(growth !== undefined ? { growth } : {}),
    })
  );
}

export function TargetProgressPanel({
  month,
  store,
  section,
  dark,
  compact,
  revision = 0,
}: {
  month: string;
  store: string;
  section: string;
  dark: boolean;
  compact?: boolean;
  revision?: number;
}) {
  const [showDaily, setShowDaily] = useState(false);
  const [selectedStore, setSelectedStore] = useState<number>();
  const { data: report, error } = useReport<Progress>(
    targetUrl(month, store, section),
    pendingMonth,
    revision,
  );
  const individual = report?.individual ?? [];
  const data =
    individual.find((item) => item.stores[0].storeId === selectedStore) ?? individual[0] ?? report;
  const relevant = data?.daily.filter((day) => day.date <= localDay()) ?? [];
  const latest = relevant.at(-1);
  const hasTarget = data?.previousYearTarget != null;
  const configuredGrowth = data?.stores.filter((entry) => entry.growth !== null) ?? [];
  const missingStoreNames = report?.stores
    .filter((entry) => entry.growth === null)
    .map((entry) => 'Loja ' + entry.storeId);
  const targets = data
    ? [
        {
          label: 'Mesmo mês do ano anterior',
          target: data.previousYearTarget,
          ...data.yearProgress,
        },
        { label: 'Mês anterior', target: data.previousMonthTarget, ...data.monthProgress },
      ]
    : [];
  const primary = targets[0];
  const achievement = primary?.achievement;
  return (
    <section className="panel target-progress">
      <div className="panel-heading">
        <PanelTitle title="Meta mensal de vendas">
          Meta = vendas do mesmo mês do ano anterior × (1 + crescimento cadastrado ÷ 100). Alcance =
          vendas do mês ÷ meta. O ritmo compara as vendas até hoje com a meta dividida igualmente
          pelos dias do mês. Exemplo: base de R$ 100.000,00 com crescimento de 5% dá meta de R$
          105.000,00.
        </PanelTitle>
        <span className="chip">{monthLabel(month)}</span>
      </div>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <LoadingInline>Consultando metas…</LoadingInline>}
      {data && report && (
        <>
          {individual.length === 1 && <h3>Loja {data.stores[0].storeId}</h3>}
          {individual.length > 1 && (
            <label className="target-store-picker">
              Loja da meta
              <select
                value={data.stores[0].storeId}
                onChange={(event) => setSelectedStore(Number(event.target.value))}
              >
                {individual.map(({ stores: [entry] }) => (
                  <option key={entry.storeId} value={entry.storeId}>
                    Loja {entry.storeId}
                  </option>
                ))}
              </select>
            </label>
          )}
          {data.missing > 0 && (
            <p role="status" className="muted">
              Atualizando as vendas do mês. Faltam {data.missing} leituras de dia e loja.
            </p>
          )}
          <div className="target-overview">
            <dl className="report-facts target-card target-summary">
              <div className="monthly-target-growth">
                <dt>% de meta de vendas do mês</dt>
                <dd>
                  {configuredGrowth.length === 0 ? (
                    <span className="target-empty">Sem meta cadastrada</span>
                  ) : data.stores.length === 1 ? (
                    <strong>{pct(configuredGrowth[0].growth)}</strong>
                  ) : (
                    <ul className="target-store-growth">
                      {configuredGrowth.map((entry) => (
                        <li key={entry.storeId}>
                          <span>Loja {entry.storeId}</span> <strong>{pct(entry.growth)}</strong>
                        </li>
                      ))}
                    </ul>
                  )}
                </dd>
              </div>
              <div className="monthly-target-value">
                <dt>
                  Meta principal do mês
                  {compact && hasTarget && (
                    <details className="metric-help">
                      <summary aria-label="Como é calculado: Meta principal do mês">
                        <Info aria-hidden="true" size={13} />
                      </summary>
                      <p>
                        Para cada loja, o sistema multiplica as vendas do mesmo mês do ano anterior
                        por (1 + percentual cadastrado ÷ 100). A meta consolidada soma os valores
                        das lojas selecionadas quando todas têm meta.
                      </p>
                    </details>
                  )}
                </dt>
                <dd>
                  <strong className={hasTarget ? undefined : 'is-empty'}>
                    {brl(data.previousYearTarget)}
                  </strong>
                  {hasTarget && <small>Sobre as vendas do mesmo mês do ano anterior</small>}
                </dd>
              </div>
            </dl>
            {hasTarget && (
              <div className="target-card target-reach">
                <div className="target-reach-label">
                  <span>Alcance da meta principal</span>
                  <strong>{pct(achievement)}</strong>
                </div>
                {achievement != null && (
                  <progress
                    aria-label="Alcance da meta principal"
                    aria-valuetext={pct(achievement)}
                    max={100}
                    value={Math.max(0, Math.min(100, Number(achievement)))}
                  />
                )}
              </div>
            )}
          </div>
          <dl className="report-facts target-operations">
            <div>
              <dt>Vendas no mês</dt>
              <dd>{brl(data.sales)}</dd>
            </div>
            {hasTarget && (
              <>
                <div>
                  <dt>Falta para a meta</dt>
                  <dd>{brl(primary.remaining)}</dd>
                </div>
                <div>
                  <dt>Meta diária</dt>
                  <dd>{brl(latest?.daily ?? data.daily[0]?.daily)}</dd>
                </div>
                <div>
                  <dt>Participação do último dia</dt>
                  <dd>{pct(latest?.contribution)}</dd>
                </div>
                <div>
                  <dt>Ritmo em relação à meta</dt>
                  <dd>
                    {latest?.deviation == null
                      ? 'Indisponível'
                      : (Number(latest.deviation) < 0 ? 'Abaixo ' : 'Acima ') +
                        brl(Math.abs(Number(latest.deviation)))}
                  </dd>
                </div>
              </>
            )}
          </dl>
          {hasTarget && (
            <div className="table-wrap">
              <table className="report-table">
                <thead>
                  <tr>
                    <th>Referência histórica</th>
                    <Col unit="currency">Meta</Col>
                    <th>Alcance</th>
                    <th>Desvio</th>
                    <th>Crescimento</th>
                  </tr>
                </thead>
                <tbody>
                  {targets.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      <Num>{brl(row.target)}</Num>
                      <Num>{pct(row.achievement)}</Num>
                      <Num>{pct(row.deviation)}</Num>
                      <Num>{pct(row.growth)}</Num>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {report.previousYearTarget === null && (
            <EmptyState
              icon={Target}
              title={
                individual.length > 0
                  ? 'Falta a meta de algumas lojas'
                  : 'Nenhuma meta de vendas neste mês'
              }
            >
              <p>
                {individual.length > 0
                  ? `Para calcular a meta consolidada, cadastre as metas de ${new Intl.ListFormat('pt-BR').format(missingStoreNames ?? [])}.`
                  : 'Informe quanto cada loja deve crescer para acompanhar o quanto falta e o ritmo do mês.'}
              </p>
              {compact && (
                <Link
                  className="button button-outline"
                  href={
                    '/metas?' +
                    new URLSearchParams({
                      month,
                      ...(store && !store.includes(',') ? { store } : {}),
                    })
                  }
                >
                  Abrir metas da operação
                </Link>
              )}
            </EmptyState>
          )}
          {report.stores.some((s) => s.legacyTarget !== null) && (
            <details>
              <summary>Metas monetárias anteriores</summary>
              <ul>
                {report.stores
                  .filter((s) => s.legacyTarget !== null)
                  .map((s) => (
                    <li key={s.storeId}>
                      Loja {s.storeId} · {brl(s.legacyTarget)}
                    </li>
                  ))}
              </ul>
            </details>
          )}
          {hasTarget && (
            <details onToggle={(event) => setShowDaily(event.currentTarget.open)}>
              <summary>Acompanhamento diário</summary>
              {showDaily && (
                <>
                  {(
                    [
                      ['Vendas e meta diária', 'sales', 'daily'],
                      ['Vendas e meta acumulada', 'accumulated', 'expectedAccumulated'],
                    ] as const
                  ).map(([label, value, target]) => (
                    <div key={label}>
                      <h3>{label}</h3>
                      <SalesChart
                        dark={dark}
                        description={label}
                        stores={[
                          { id: 0, name: 'Vendas' },
                          { id: -1, name: 'Meta' },
                        ]}
                        labels={{ 0: 'Vendas', [-1]: 'Meta' }}
                        daily={data.daily.flatMap((row) => [
                          { date: row.date, storeId: 0, sales: row[value] },
                          { date: row.date, storeId: -1, sales: row[target] },
                        ])}
                      />
                    </div>
                  ))}
                  <div className="table-wrap">
                    <table className="report-table">
                      <thead>
                        <tr>
                          <th>Dia</th>
                          <Col unit="currency">Vendas</Col>
                          <Col unit="currency">Meta diária</Col>
                          <th>Participação na meta mensal</th>
                          <th>Alcance diário</th>
                          <Col unit="currency">Meta acumulada</Col>
                          <Col unit="currency">Desvio do ritmo</Col>
                        </tr>
                      </thead>
                      <tbody>
                        {data.daily.map((day) => (
                          <tr key={day.date}>
                            <th scope="row">{brazilianDay(day.date)}</th>
                            <Num>{brl(day.sales)}</Num>
                            <Num>{brl(day.daily)}</Num>
                            <Num>{pct(day.contribution)}</Num>
                            <Num>{pct(day.achievement)}</Num>
                            <Num>{brl(day.expectedAccumulated)}</Num>
                            <Num>{brl(day.deviation)}</Num>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </details>
          )}
        </>
      )}
    </section>
  );
}

export function SalesTargets({
  me,
  month,
  store,
  dark,
  onSavedMonth,
}: {
  me: Me;
  month: string;
  store: string;
  dark: boolean;
  onSavedMonth: (month: string) => void;
}) {
  const [section, setSection] = useState('');
  const [targetMonth, setTargetMonth] = useState(month);
  const [growth, setGrowth] = useState('');
  const [editing, setEditing] = useState<SalesTarget | null>(null);
  const [previewFor, setPreviewFor] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const previewUrl =
    targetMonth && growth ? targetUrl(targetMonth, store, section, growth.replace(',', '.')) : '';
  const { data: targets, error: listError } = useReport<SalesTarget[]>(
    targetUrl(month, store, '') + '&list=1',
    noRanges,
    revision,
  );
  const activePreview = !!previewFor && previewFor === previewUrl;
  const demands = (data: Preview) =>
    data.references
      .filter((row) => row.missing > 0)
      .map(({ start, end }) => ({ start, end, storeIds: [Number(store)] }));
  const [previewSelection, setPreviewSelection] = useState(() => demands);
  const preview = useReport<Preview>(activePreview ? previewFor : '', previewSelection, revision);
  const editable = me.permissions.includes('targets:write');
  const dirty = editing ? growth !== editing.growth.replace('.', ',') : !!growth;
  const existing =
    !editing && targetMonth === month && targets?.some((row) => row.sectionId === Number(section));
  function resetForm() {
    setEditing(null);
    setSection('');
    setTargetMonth(month);
    setGrowth('');
    setPreviewFor('');
  }
  async function remove(target: SalesTarget, name: string) {
    if (
      !window.confirm(
        `Excluir a meta de vendas da Loja ${store} em ${monthLabel(month)} para ${name}?`,
      )
    )
      return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await api('/api/sales-targets', {
        method: 'DELETE',
        body: JSON.stringify({
          storeId: Number(store),
          month,
          sectionId: target.sectionId,
          version: target.version,
        }),
      });
      if (editing?.sectionId === target.sectionId) resetForm();
      setNotice('Meta de vendas excluída.');
      setRevision((value) => value + 1);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <section className="panel">
        <div className="panel-heading">
          <h2>Metas de vendas cadastradas</h2>
          <span className="chip">{monthLabel(month)}</span>
        </div>
        {listError && (
          <p className="error-message" role="alert">
            {listError}
          </p>
        )}
        {targets?.length ? (
          <div className="table-wrap">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Seção</th>
                  <th>Crescimento</th>
                  <Col unit="currency">Meta principal do mês</Col>
                  {editable && <th>Ações</th>}
                </tr>
              </thead>
              <tbody>
                {targets.map((target) => {
                  const name =
                    target.sectionId === 0
                      ? 'Todas as seções'
                      : (me.sections.find((item) => item.id === target.sectionId)?.name ??
                        String(target.sectionId));
                  return (
                    <tr key={target.sectionId}>
                      <th scope="row">{name}</th>
                      <Num>{pct(target.growth)}</Num>
                      <td>
                        <strong>
                          <Value>{brl(target.mainTarget)}</Value>
                        </strong>
                      </td>
                      {editable && (
                        <td>
                          <div className="report-actions">
                            <Button
                              variant="ghost"
                              disabled={saving}
                              onClick={() => {
                                if (dirty && !window.confirm('Descartar as alterações não salvas?'))
                                  return;
                                setEditing(target);
                                setGrowth(target.growth.replace('.', ','));
                                setTargetMonth(month);
                                setSection(String(target.sectionId || ''));
                                setPreviewFor('');
                                setError('');
                                setNotice('');
                                revealForm(formRef.current);
                              }}
                            >
                              Editar
                            </Button>
                            <Button
                              variant="danger"
                              disabled={saving}
                              onClick={() => void remove(target, name)}
                            >
                              Excluir
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          !listError &&
          (targets ? (
            <p role="status" className="muted">
              Nenhuma meta de vendas cadastrada para esta loja no mês.
            </p>
          ) : (
            <LoadingInline>Consultando metas cadastradas…</LoadingInline>
          ))
        )}
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>{editing ? 'Editar meta de vendas' : 'Crescimento de vendas'}</h2>
            <p>
              Informe quanto a loja deve crescer sobre o mesmo mês do ano anterior. Calcule para
              conferir e depois salve.
            </p>
          </div>
        </div>
        <form
          ref={formRef}
          className="sales-target-form"
          data-dirty={dirty || undefined}
          onSubmit={(event) => {
            event.preventDefault();
            setPreviewSelection(() => demands);
            setPreviewFor(previewUrl);
            setError('');
            setNotice('');
          }}
        >
          <div className="report-fields">
            <label>
              Mês da meta
              <input
                type="month"
                value={targetMonth}
                required
                min="1901-01"
                disabled={saving || !!editing}
                onChange={(e) => setTargetMonth(e.target.value)}
              />
            </label>
            <label>
              Seção
              <select
                value={section}
                disabled={saving || !!editing}
                onChange={(e) => setSection(e.target.value)}
              >
                <option value="">Todas as seções</option>
                {me.sections
                  .filter((s) => s.id > 0 && s.id !== salesGiveawaySection)
                  .map((s) => (
                    <option value={s.id} key={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Crescimento desejado
              <span className="percentage-input">
                <input
                  required
                  disabled={saving}
                  inputMode="decimal"
                  value={growth}
                  pattern="[0-9]+([.,][0-9]{1,6})?"
                  placeholder="5,1"
                  onChange={(e) => setGrowth(e.target.value)}
                />
                <span aria-hidden="true">%</span>
              </span>
            </label>
          </div>
          <div className="report-actions">
            <Button type="submit" variant="outline" disabled={saving}>
              Calcular metas
            </Button>
            {editable && (
              <Button
                type="button"
                disabled={
                  saving ||
                  !targets ||
                  existing ||
                  !preview.data?.references.every((row) => row.sales !== null)
                }
                onClick={async () => {
                  setSaving(true);
                  setError('');
                  setNotice('');
                  try {
                    await api('/api/sales-targets', {
                      method: 'POST',
                      body: JSON.stringify({
                        storeId: Number(store),
                        sectionId: Number(section),
                        month: targetMonth,
                        growth: growth.replace(',', '.'),
                        version: editing?.version ?? 0,
                      }),
                    });
                    setNotice('Meta de vendas registrada.');
                    setRevision((value) => value + 1);
                    setEditing(null);
                    setGrowth('');
                    setPreviewFor('');
                    if (targetMonth !== month) onSavedMonth(targetMonth);
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                Salvar meta
              </Button>
            )}
            {editing && (
              <Button type="button" variant="ghost" disabled={saving} onClick={resetForm}>
                Cancelar edição
              </Button>
            )}
          </div>
        </form>
        {existing && growth && (
          <p className="muted">
            Já existe uma meta para esta seção no mês. Use Editar na lista de metas cadastradas.
          </p>
        )}
        {(error || preview.error) && (
          <p className="error-message" role="alert">
            {error || preview.error}
          </p>
        )}
        {notice && <Notice onClose={() => setNotice('')}>{notice}</Notice>}
        {activePreview && !preview.data && !preview.error && (
          <LoadingInline>Consultando vendas históricas…</LoadingInline>
        )}
        {preview.data && (
          <div className="table-wrap">
            <p>
              A meta principal usa as vendas do mesmo mês do ano anterior. O mês anterior serve de
              comparação.
            </p>
            <table className="report-table">
              <thead>
                <tr>
                  <th>Referência</th>
                  <Col text>Datas da base</Col>
                  <Col unit="currency">Vendas da base</Col>
                  <Col unit="currency">Meta calculada</Col>
                </tr>
              </thead>
              <tbody>
                {preview.data.references.map((row, i) => (
                  <tr key={row.key}>
                    <th scope="row">{references[i]}</th>
                    <td className="text-cell">{dateRange(row.start, row.end)}</td>
                    <Num>{row.missing ? 'Atualizando histórico…' : brl(row.sales)}</Num>
                    <Num>{brl(row.target)}</Num>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <TargetProgressPanel
        month={month}
        store={store}
        section={section}
        revision={revision}
        dark={dark}
      />
    </>
  );
}
