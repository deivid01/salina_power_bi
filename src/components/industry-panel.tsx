'use client';
import { useEffect, useRef, useState } from 'react';
import { SearchX } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { api } from './api';
import { EmptyState, LoadingInline, Notice } from './ui/feedback';
import { revealForm } from './ui/reveal';
import { Button } from './ui/button';
import { decimalInput } from '@/domain/numbers';
import type { Me } from './types';
import { brazilianDay } from './report-filters';
import {
  classifications,
  categories,
  type IndustryReference as Reference,
} from '@/domain/industry';
export function IndustryPanel({ me, month }: { me: Me; month: string }) {
  const [rows, setRows] = useState<Reference[]>([]),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [adopting, setAdopting] = useState<Reference | null>(null),
    [reload, setReload] = useState(0),
    [query, setQuery] = useState(''),
    [organization, setOrganization] = useState(''),
    [category, setCategory] = useState(''),
    [year, setYear] = useState(''),
    [documentType, setDocumentType] = useState(''),
    [page, setPage] = useState(1),
    [loading, setLoading] = useState(true);
  const adoptRef = useRef<HTMLFormElement>(null);
  const form = useForm<Record<string, string>>({
    defaultValues: {
      organization: 'ABRAS',
      metricKey: 'loss',
      unit: 'percentage',
      name: '',
      value: '',
      period: '',
      publishedDate: '',
      sourceUrl: '',
      methodology: '',
      revisionOf: '',
      category: 'outros',
      aliases: '',
      publicationTitle: '',
      referenceYear: '',
      documentType: 'pesquisa',
      classification: 'sector_observation',
    },
  });
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      const params = new URLSearchParams({
        q: query,
        organization,
        category,
        year,
        documentType,
        page: String(page),
      });
      api<Reference[]>('/api/industry?' + params, { signal: abort.signal })
        .then((rows) => {
          setRows(rows);
          setError('');
        })
        .catch((e) => {
          if (!abort.signal.aborted) setError(e.message);
        })
        .finally(() => {
          if (!abort.signal.aborted) setLoading(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [reload, query, organization, category, year, documentType, page]);
  return (
    <>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {notice && <Notice onClose={() => setNotice('')}>{notice}</Notice>}
      <section className="panel reference-library">
        <label className="reference-search">
          Pesquisar indicador ou assunto
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Lucro líquido, hortifruti, perdas…"
          />
        </label>
        <div className="inline-controls reference-filters">
          <label>
            Organização da pesquisa
            <select
              value={organization}
              onChange={(e) => {
                setOrganization(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Todas</option>
              <option>ABRAS</option>
              <option>APAS</option>
            </select>
          </label>
          <label>
            Categoria da pesquisa
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Todas</option>
              {Object.entries(categories).map(([v, l]) => (
                <option value={v} key={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            Ano de referência
            <input
              type="number"
              min="1990"
              max="2100"
              value={year}
              onChange={(e) => {
                setYear(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label>
            Tipo de documento
            <select
              value={documentType}
              onChange={(e) => {
                setDocumentType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Todos</option>
              <option value="pesquisa">Pesquisa</option>
              <option value="noticia">Notícia</option>
              <option value="metodologia">Metodologia</option>
            </select>
          </label>
        </div>
        {loading ? (
          <LoadingInline>Pesquisando referências…</LoadingInline>
        ) : !rows.length ? (
          <EmptyState icon={SearchX} title="Nenhuma referência encontrada para esta pesquisa.">
            <p>Tente outra palavra ou volte os filtros para “Todas”.</p>
          </EmptyState>
        ) : (
          <div className="reference-results">
            {rows.map((r) => (
              <article className="reference-entry" key={r.id}>
                <div>
                  <h3>
                    {r.organization} · {r.name}
                  </h3>
                  <span>
                    {r.period} · {classifications[r.classification]}
                    {r.publishedDate ? ' · publicado em ' + brazilianDay(r.publishedDate) : ''}
                  </span>
                </div>
                <strong className={r.value === null ? 'is-empty' : undefined}>
                  {r.value === null
                    ? 'Publicação de método, sem número'
                    : Number(r.value).toLocaleString('pt-BR') +
                      ' ' +
                      (r.unit === 'percentage' ? '%' : r.unit)}
                </strong>
                <details>
                  <summary>Como o número foi obtido</summary>
                  <p>{r.methodology}</p>
                  <p>
                    {r.publicationTitle || r.name}
                    {r.publishedDate ? '' : ' · dia de publicação não informado'}
                  </p>
                  <p>
                    {r.revisionOf
                      ? `Revisão da publicação ${r.revisionOf}`
                      : 'Publicação original cadastrada'}
                  </p>
                </details>
                <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer">
                  Consultar publicação original
                </a>
                <small>
                  {r.verification === 'official_checked'
                    ? 'Fonte pública conferida'
                    : 'Revisão interna registrada'}
                  {r.revisionOf ? ' · nova revisão' : ''}
                </small>
                {r.value !== null && ['loss', 'efficiency'].includes(r.metricKey) && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setAdopting(r);
                      setTimeout(() => revealForm(adoptRef.current));
                    }}
                  >
                    Usar como sugestão de meta
                  </Button>
                )}
              </article>
            ))}
          </div>
        )}
        <div className="form-actions">
          <Button variant="ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Anterior
          </Button>
          <span>Página {page}</span>
          <Button variant="ghost" disabled={rows.length < 25} onClick={() => setPage(page + 1)}>
            Próxima
          </Button>
        </div>
      </section>
      {adopting && (
        <section className="panel">
          <h2>Adotar referência como meta</h2>
          <form
            ref={adoptRef}
            className="form-grid"
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              try {
                await api('/api/targets', {
                  method: 'POST',
                  body: JSON.stringify({
                    storeId: Number(data.get('storeId')),
                    sectionId: 0,
                    month: String(data.get('month')),
                    kind: adopting.metricKey,
                    value: decimalInput(String(data.get('value'))),
                    referenceId: adopting.id,
                    methodologyConfirmed: data.get('methodology') === 'on',
                  }),
                });
                setNotice('Sugestão adotada. Metas existentes não foram sobrescritas.');
                setAdopting(null);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <label>
              Loja
              <select name="storeId">
                {me.stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    Loja {s.id}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Competência
              <input name="month" type="month" defaultValue={month} required />
            </label>
            <label>
              Meta %
              <input
                name="value"
                inputMode="decimal"
                defaultValue={adopting.value!.replace('.', ',')}
                required
              />
            </label>
            <label className="checkbox-label span-all">
              <input name="methodology" type="checkbox" required />
              Conferi que a definição e a base do indicador da empresa correspondem à referência.
            </label>
            <div className="form-actions">
              <Button>Adotar sugestão</Button>
              <Button type="button" variant="ghost" onClick={() => setAdopting(null)}>
                Cancelar
              </Button>
            </div>
          </form>
        </section>
      )}
      <details className="panel">
        <summary>Registrar publicação ou nova revisão</summary>
        <form
          className="form-grid"
          onSubmit={form.handleSubmit(async (values) => {
            try {
              await api('/api/industry', {
                method: 'POST',
                body: JSON.stringify({
                  ...values,
                  value: values.value ? decimalInput(values.value) : null,
                  publishedDate: values.publishedDate || null,
                  referenceYear: values.referenceYear ? Number(values.referenceYear) : null,
                  revisionOf: values.revisionOf || undefined,
                }),
              });
              form.reset();
              setReload((v) => v + 1);
              setNotice('Publicação registrada sem alterar fontes anteriores.');
            } catch (e) {
              setError((e as Error).message);
            }
          })}
        >
          <label>
            Organização
            <select {...form.register('organization')}>
              <option>ABRAS</option>
              <option>APAS</option>
            </select>
          </label>
          <label>
            Indicador de referência
            <select {...form.register('metricKey')}>
              <option value="loss">Perdas</option>
              <option value="efficiency">Eficiência</option>
              <option value="ivs">IVS</option>
              <option value="ips">IPS</option>
              <option value="net_profit">Margem líquida</option>
              <option value="flvo_loss">Perdas de FLVO</option>
              <option value="gross_margin">Margem bruta</option>
            </select>
          </label>
          <label>
            Título da publicação
            <input required {...form.register('publicationTitle')} />
          </label>
          <label>
            Categoria
            <select {...form.register('category')}>
              {Object.entries(categories).map(([v, l]) => (
                <option value={v} key={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            Outros nomes e assuntos para a busca
            <input {...form.register('aliases')} />
          </label>
          <label>
            Ano dos dados
            <input type="number" min="1990" max="2100" {...form.register('referenceYear')} />
          </label>
          <label>
            Tipo da publicação
            <select {...form.register('documentType')}>
              <option value="pesquisa">Pesquisa</option>
              <option value="noticia">Notícia</option>
              <option value="metodologia">Metodologia</option>
            </select>
          </label>
          <label>
            Natureza da referência
            <select {...form.register('classification')}>
              {Object.entries(classifications).map(([v, l]) => (
                <option value={v} key={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            Nome
            <input required {...form.register('name')} />
          </label>
          <label>
            Valor publicado % (opcional)
            <input inputMode="decimal" {...form.register('value')} />
          </label>
          <label>
            Período
            <input required {...form.register('period')} />
          </label>
          <label>
            Data de publicação
            <input type="date" {...form.register('publishedDate')} />
          </label>
          <label className="span-all">
            Publicação oficial (URL)
            <input type="url" required {...form.register('sourceUrl')} />
          </label>
          <label className="span-all">
            Metodologia e recorte
            <input required minLength={20} {...form.register('methodology')} />
          </label>
          <label>
            Revisão de
            <select {...form.register('revisionOf')}>
              <option value="">Nova publicação</option>
              {rows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.organization} · {r.name} · {r.period}
                </option>
              ))}
            </select>
          </label>
          <div className="form-actions">
            <Button disabled={form.formState.isSubmitting}>Registrar publicação</Button>
            <Button type="button" variant="ghost" onClick={() => form.reset()}>
              Limpar formulário
            </Button>
          </div>
        </form>
      </details>
    </>
  );
}
