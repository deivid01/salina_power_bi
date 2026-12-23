'use client';
import { useEffect, useRef, useState } from 'react';
import { Repeat } from 'lucide-react';
import { useForm } from 'react-hook-form';
import type { ExpenseFields } from '@/domain/expenses';
import { brazilMonth } from '@/domain/expenses';
import {
  ExpenseCoreFields,
  expenseDefaults,
  expensePayload,
  type ExpenseForm,
} from './expense-fields';
import { api, brl } from './api';
import { EmptyState, Notice } from './ui/feedback';
import { revealForm } from './ui/reveal';
import { Button } from './ui/button';
import { DataTable } from './data-table';
import { monthLabel } from './analytics-format';
import { brazilianDay } from './report-filters';
import type { Me } from './types';
type Rule = ExpenseFields & { dueDay: number; duePolicy: 'last_day'; endMonth: string | null };
type Model = {
  id: string;
  startMonth: string;
  version: number;
  status: string;
  revisions: { effectiveMonth: string; version: number; data: Rule }[];
};
type Generated = {
  competence: string;
  status: string;
  amount?: string;
  dueDate?: string;
  expenseId?: string;
};
const states: Record<string, string> = {
  active: 'Ativa',
  paused: 'Pausada',
  ended: 'Encerrada',
  planned: 'Prevista',
  created: 'Gerada',
  existing: 'Já lançada',
  deleted: 'Excluída — não recriar',
  outside: 'Fora da vigência',
  no_day: 'Sem vencimento válido',
};
export function RecurrencePanel({
  me,
  month,
  store,
  onGenerated,
}: {
  me: Me;
  month: string;
  store: string;
  onGenerated: () => Promise<void>;
}) {
  const [models, setModels] = useState<Model[]>([]),
    [total, setTotal] = useState(0),
    [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Model | null>(null),
    [selected, setSelected] = useState<Model | null>(null);
  const [from, setFrom] = useState(month),
    [to, setTo] = useState(month),
    [result, setResult] = useState<Generated[]>([]);
  const [error, setError] = useState(''),
    [errorTarget, setErrorTarget] = useState('list'),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const generationRef = useRef<HTMLDivElement>(null);
  const defaults = {
    ...expenseDefaults(me, month, store),
    startMonth: month,
    endMonth: '',
    dueDay: 1,
    effectiveMonth: month,
  };
  const form = useForm<ExpenseForm>({ defaultValues: defaults });
  const {
    register,
    handleSubmit,
    reset,
    formState: { isDirty, isSubmitting },
  } = form;
  const url = `/api/recurrences?page=${page}`;
  async function reload() {
    const r = await api<{ rows: Model[]; total: number }>(url);
    setModels(r.rows);
    setTotal(r.total);
  }
  useEffect(() => {
    let active = true;
    api<{ rows: Model[]; total: number }>(url)
      .then((r) => {
        if (active) {
          setModels(r.rows);
          setTotal(r.total);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [url]);
  useEffect(() => {
    if (!isDirty) return;
    const listener = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', listener);
    return () => window.removeEventListener('beforeunload', listener);
  }, [isDirty]);
  async function status(model: Model, value: string) {
    setErrorTarget('list');
    if (
      value === 'ended' &&
      !confirm(
        'Encerrar a recorrência? Os lançamentos existentes serão preservados. Uma série encerrada não pode ser reativada.',
      )
    )
      return;
    try {
      setError('');
      setNotice('');
      await api(`/api/recurrences/${model.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ version: model.version, status: value }),
      });
      await reload();
      setSelected(null);
      setResult([]);
      setNotice('Situação da recorrência atualizada.');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function generate(preview: boolean) {
    setErrorTarget('generation');
    if (!selected) return;
    try {
      setBusy(true);
      setError('');
      setNotice('');
      const r = await api<{ rows: Generated[]; created: number }>(
        `/api/recurrences/${selected.id}/generate`,
        { method: 'POST', body: JSON.stringify({ start: from, end: to, preview }) },
      );
      setResult(r.rows);
      if (!preview) {
        await onGenerated();
        setNotice(
          `${r.created} lançamento(s) gerado(s). Competências já lançadas ou excluídas não foram recriadas.`,
        );
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="panel recurrence-list">
        <div className="panel-heading">
          <div>
            <h2>Despesas recorrentes</h2>
            <p>
              Modelos de despesas que se repetem todo mês. O modelo só vira despesa quando você gera
              os lançamentos.
            </p>
          </div>
        </div>
        {error && errorTarget === 'list' && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        {notice && <Notice onClose={() => setNotice('')}>{notice}</Notice>}
        <DataTable
          paginate={false}
          rows={models}
          empty={
            <EmptyState icon={Repeat} title="Nenhum modelo recorrente">
              <p>Cadastre abaixo as despesas que se repetem todo mês, como aluguel e internet.</p>
            </EmptyState>
          }
          columns={[
            {
              id: 'description',
              header: 'Modelo',
              cell: ({ row }) => row.original.revisions[0]?.data.description,
            },
            {
              id: 'amount',
              header: 'Valor padrão',
              meta: { unit: 'currency' },
              cell: ({ row }) => brl(row.original.revisions[0]?.data.amount),
            },
            {
              id: 'effective',
              header: 'Vale a partir de',
              cell: ({ row }) =>
                row.original.revisions[0] && monthLabel(row.original.revisions[0].effectiveMonth),
            },
            {
              accessorKey: 'status',
              header: 'Situação',
              cell: ({ getValue }) => (
                <span
                  className={`chip ${{ active: 'positive', paused: 'pending' }[String(getValue())] ?? 'neutral'}`}
                >
                  {states[String(getValue())]}
                </span>
              ),
            },
            {
              id: 'actions',
              header: 'Ações',
              cell: ({ row }) => (
                <div className="row-actions recurrence-actions">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setSelected(row.original);
                      setFrom(month);
                      setTo(month);
                      setResult([]);
                      setTimeout(() => revealForm(generationRef.current));
                    }}
                  >
                    Prévia e geração
                  </Button>
                  {row.original.status !== 'ended' && (
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          if (isDirty && !confirm('Descartar as alterações não salvas do modelo?'))
                            return;
                          const model = row.original,
                            rev = model.revisions[0],
                            rule = rev.data;
                          const current = brazilMonth(),
                            next = current.endsWith('-12')
                              ? `${Number(current.slice(0, 4)) + 1}-01`
                              : `${current.slice(0, 4)}-${String(Number(current.slice(5)) + 1).padStart(2, '0')}`;
                          setEditing(model);
                          reset({
                            ...defaults,
                            ...rule,
                            startMonth: model.startMonth,
                            endMonth: rule.endMonth ?? '',
                            mode: rule.corporate ? 'corporate' : (rule.allocation?.mode ?? 'none'),
                            parts: rule.allocation?.parts ?? [],
                            storeId: rule.storeId ?? me.stores[0]?.id,
                            effectiveMonth: [next, rev.effectiveMonth].sort().at(-1),
                          });
                          revealForm(formRef.current);
                        }}
                      >
                        Editar modelo
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() =>
                          status(
                            row.original,
                            row.original.status === 'active' ? 'paused' : 'active',
                          )
                        }
                      >
                        {row.original.status === 'active' ? 'Pausar' : 'Reativar'}
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        onClick={() => status(row.original, 'ended')}
                      >
                        Encerrar
                      </Button>
                    </>
                  )}
                </div>
              ),
            },
          ]}
        />
        <div className="table-footer">
          <span>{total} modelos</span>
          <div>
            <Button
              type="button"
              variant="ghost"
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Modelos anteriores
            </Button>
            <span>Página {page}</span>
            <Button
              type="button"
              variant="ghost"
              disabled={page * 20 >= total}
              onClick={() => setPage((p) => p + 1)}
            >
              Próximos modelos
            </Button>
          </div>
        </div>
      </section>
      <section className="panel recurrence-form-panel">
        <div className="panel-heading">
          <div>
            <h2>{editing ? 'Editar modelo recorrente' : 'Novo modelo recorrente'}</h2>
            <p>
              Se o mês não tiver o dia escolhido, o vencimento será no último dia. Meses já gerados
              não mudam.
            </p>
          </div>
        </div>
        <form
          ref={formRef}
          data-dirty={isDirty || undefined}
          className="form-grid recurrence-form"
          onSubmit={handleSubmit(async (values) => {
            try {
              setErrorTarget('model');
              setError('');
              setNotice('');
              const fields = {
                ...expensePayload(values),
                dueDay: Number(values.dueDay),
                duePolicy: 'last_day',
                endMonth: values.endMonth || null,
              };
              await api('/api/recurrences' + (editing ? '/' + editing.id : ''), {
                method: editing ? 'PATCH' : 'POST',
                body: JSON.stringify({
                  ...fields,
                  ...(editing
                    ? { version: editing.version, effectiveMonth: values.effectiveMonth }
                    : { startMonth: values.startMonth }),
                }),
              });
              reset(defaults);
              setEditing(null);
              await reload();
              setNotice('Modelo salvo. Use “Prévia e geração” para lançar as despesas.');
            } catch (e) {
              setError((e as Error).message);
            }
          })}
        >
          {error && errorTarget === 'model' && (
            <p className="error-message span-all" role="alert">
              {error}
            </p>
          )}
          <ExpenseCoreFields me={me} form={form} />
          <label>
            Dia do vencimento
            <input type="number" required min={1} max={31} {...register('dueDay')} />
          </label>
          {editing ? (
            <label>
              Vigência da alteração
              <input type="month" required {...register('effectiveMonth')} />
            </label>
          ) : (
            <label>
              Competência inicial
              <input type="month" required {...register('startMonth')} />
            </label>
          )}
          <label>
            Competência final (opcional)
            <input type="month" {...register('endMonth')} />
          </label>
          <div className="form-actions">
            <Button type="submit" loading={isSubmitting}>
              Salvar modelo
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                reset(defaults);
                setEditing(null);
              }}
            >
              Descartar modelo
            </Button>
          </div>
        </form>
      </section>
      {selected && (
        <section className="panel recurrence-generation">
          {error && errorTarget === 'generation' && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}
          <div className="panel-heading">
            <div>
              <h2>Prévia e geração de despesas</h2>
              <p>
                {selected.revisions[0].data.description} · {states[selected.status]}
              </p>
            </div>
          </div>
          <div className="inline-form" ref={generationRef}>
            <label>
              Gerar de
              <input
                type="month"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setResult([]);
                }}
              />
            </label>
            <label>
              Gerar até
              <input
                type="month"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setResult([]);
                }}
              />
            </label>
            <Button type="button" variant="outline" disabled={busy} onClick={() => generate(true)}>
              Conferir competências
            </Button>
            <Button
              type="button"
              loading={busy}
              disabled={busy || selected.status !== 'active'}
              onClick={() => generate(false)}
            >
              {busy ? 'Processando…' : 'Gerar despesas'}
            </Button>
          </div>
          <p className="source-note">
            Gere até 12 meses por vez. O sistema não gera despesas sozinho. Para ver um lançamento
            futuro, escolha o mês dele no filtro da tela.
          </p>
          <DataTable
            rows={result}
            empty="Clique em “Conferir competências” para ver o que será lançado."
            columns={[
              {
                accessorKey: 'competence',
                header: 'Mês',
                cell: ({ getValue }) => monthLabel(getValue() as string),
              },
              {
                accessorKey: 'dueDate',
                header: 'Vencimento',
                cell: ({ getValue }) => (getValue() ? brazilianDay(getValue() as string) : '—'),
              },
              {
                accessorKey: 'amount',
                header: 'Valor',
                meta: { unit: 'currency' },
                cell: ({ getValue }) => brl(getValue() as string | undefined),
              },
              {
                accessorKey: 'status',
                header: 'Condição',
                cell: ({ getValue }) => states[String(getValue())],
              },
            ]}
          />
        </section>
      )}
    </>
  );
}
