'use client';
import { useEffect, useState } from 'react';
import { api } from './api';
import {
  industryConcept,
  comparableReference,
  classifications,
  type IndustryReference,
} from '@/domain/industry';
import { unitLabels } from '@/domain/indicators';
import { Button } from './ui/button';
export function ContextualReferences({
  name,
  indicatorId,
  unit,
  onAdopt,
}: {
  name: string;
  indicatorId?: string;
  unit: string;
  onAdopt: (reference: IndustryReference) => void;
}) {
  const [rows, setRows] = useState<IndustryReference[]>([]),
    [error, setError] = useState('');
  const concept = industryConcept(name);
  useEffect(() => {
    if (!concept) return;
    const abort = new AbortController();
    const q = {
      net_profit: 'lucro liquido',
      flvo_loss: 'hortifruti',
      gross_margin: 'margem bruta',
      loss: 'perdas',
      efficiency: 'eficiencia',
      ivs: 'vendas',
      ips: 'precos',
    }[concept]!;
    api<IndustryReference[]>('/api/industry?q=' + encodeURIComponent(q), { signal: abort.signal })
      .then((data) => {
        setRows(data);
        setError('');
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [concept]);
  if (!name.trim() || !concept) return null;
  const relevant = rows
    .filter(
      (row) => row.metricKey === concept || (concept === 'flvo_loss' && row.metricKey === 'loss'),
    )
    .slice(0, 3);
  return (
    <div className="contextual-references span-all">
      {error && <p role="alert">Não foi possível consultar as referências: {error}</p>}
      {relevant.map((row) => (
        <div className="contextual-reference" key={row.id}>
          <div>
            <strong>
              {row.organization} · {row.name}
            </strong>
            <span>
              {row.value === null
                ? 'Metodologia'
                : `${Number(row.value).toLocaleString('pt-BR')} ${unitLabels[row.unit]}`}{' '}
              · {row.period} · {classifications[row.classification]}
            </span>
            <details>
              <summary>Metodologia e fonte</summary>
              <p>{row.methodology}</p>
              <p>
                Publicação: {row.publicationTitle}.{' '}
                {row.publishedDate
                  ? `Data: ${row.publishedDate}`
                  : 'Dia de publicação não informado'}
                .
              </p>
              <a href={row.sourceUrl} target="_blank" rel="noopener noreferrer">
                Consultar publicação original
              </a>
            </details>
          </div>
          {comparableReference({ id: indicatorId ?? '', name }, row, unit) ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (
                  window.confirm(
                    'Conferiu a equivalência da definição, base e recorte? Usar este valor no formulário não salva nem sobrescreve a meta.',
                  )
                )
                  onAdopt(row);
              }}
            >
              Usar valor como sugestão
            </Button>
          ) : (
            <small>Referência contextual · equivalência não validada</small>
          )}
        </div>
      ))}
      {!error && concept === 'gross_margin' && relevant.length === 0 && (
        <small>Sem referência de margem bruta comparável no catálogo verificado.</small>
      )}
    </div>
  );
}
