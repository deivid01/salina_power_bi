'use client';
import { useRef, useState, useEffect } from 'react';
import { Plus, ReceiptText } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { Button } from './ui/button';
import { api, brl } from './api';
import type { Me, Expense, PurchasePlan } from './types';
import { DataTable } from './data-table';
import { purchaseBudget } from '@/domain/financial';
import {
  ExpenseCoreFields,
  expenseDefaults,
  expensePayload,
  expenseFormValues,
  type ExpenseForm,
} from './expense-fields';
import { RecurrencePanel } from './recurrence-panel';
import { EmptyState, Notice } from './ui/feedback';
import { revealForm } from './ui/reveal';
import { monthLabel } from './analytics-format';
function useUnsavedChanges(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const listener = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', listener);
    return () => window.removeEventListener('beforeunload', listener);
  }, [dirty]);
}
function StoreField({
  me,
  register,
}: {
  me: Me;
  register: ReturnType<typeof useForm<Record<string, unknown>>>['register'];
}) {
  return (
    <label>
      Loja
      <select {...register('storeId', { valueAsNumber: true })}>
        {me.stores.map((s) => (
          <option key={s.id} value={s.id}>
            Loja {s.id} · {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}
export { KpiPanel as TargetPanel } from './kpi-panel';
import { Col, Num } from './ui/table';
export function ExpensePanel({ me, month, store }: { me: Me; month: string; store: string }) {
  type List = {
    rows: Expense[];
    total: number;
    amount: string | null;
    totalsByStore: { storeId: number; amount: string | null }[];
    corporateAmount: string | null;
  };
  const [rows, setRows] = useState<Expense[]>([]),
    [total, setTotal] = useState(0),
    [page, setPage] = useState(1),
    [query, setQuery] = useState(''),
    [amount, setAmount] = useState<string | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [editing, setEditing] = useState<Expense | null>(null),
    [formError, setFormError] = useState(''),
    [totalsByStore, setTotalsByStore] = useState<List['totalsByStore']>([]),
    [corporateAmount, setCorporateAmount] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const defaults = expenseDefaults(me, month, store);
  const form = useForm<ExpenseForm>({ defaultValues: defaults });
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { isSubmitting, isDirty },
  } = form;
  const status = useWatch({ control, name: 'status' });
  const url = `/api/expenses?month=${month}&page=${page}&q=${encodeURIComponent(query)}${store ? '&store=' + store : ''}`;
  async function reload() {
    const r = await api<List>(url);
    setRows(r.rows);
    setTotal(r.total);
    setAmount(r.amount);
    setTotalsByStore(r.totalsByStore);
    setCorporateAmount(r.corporateAmount);
  }
  useEffect(() => {
    let active = true;
    api<List>(url)
      .then((r) => {
        if (active) {
          setRows(r.rows);
          setTotal(r.total);
          setAmount(r.amount);
          setTotalsByStore(r.totalsByStore);
          setCorporateAmount(r.corporateAmount);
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
    const listener = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', listener);
    return () => window.removeEventListener('beforeunload', listener);
  }, [isDirty]);
  return (
    <>
      <div className="metric-row">
        <article className="metric">
          <span>Despesas no período</span>
          <strong className={amount === null ? 'is-empty' : undefined}>
            {amount === null ? 'Nenhuma despesa lançada' : brl(amount)}
          </strong>
          <small>
            {monthLabel(month)} · {store ? 'somente a loja filtrada' : 'todas as lojas somadas'}
          </small>
        </article>
        <article className="metric">
          <span>Lançamentos</span>
          <strong>{total}</strong>
          <small>As exclusões continuam no histórico</small>
        </article>
      </div>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {notice && <Notice onClose={() => setNotice('')}>{notice}</Notice>}
      <section className="panel expense-list">
        <div className="panel-heading">
          <div>
            <h2>Despesas operacionais</h2>
            <p>Lançamentos de {monthLabel(month)}.</p>
          </div>
          {me.permissions.includes('expenses:write') && (
            <Button type="button" onClick={() => revealForm(formRef.current)}>
              <Plus size={17} />
              Nova despesa
            </Button>
          )}
        </div>
        <div className="list-search">
          <label className="search-label">
            Pesquisar descrição
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar por parte da descrição"
            />
          </label>
        </div>
        <DataTable
          rows={rows}
          paginate={false}
          empty={
            <EmptyState
              icon={ReceiptText}
              title={query ? 'Nenhuma despesa com essa descrição' : 'Nenhuma despesa neste mês'}
            >
              <p>
                {query
                  ? 'Tente outra palavra ou apague a pesquisa.'
                  : 'Mude o período ou a loja nos filtros, ou registre a primeira despesa.'}
              </p>
            </EmptyState>
          }
          columns={[
            { accessorKey: 'description', header: 'Descrição' },
            {
              accessorKey: 'storeId',
              header: 'Loja / distribuição',
              cell: ({ row }) =>
                row.original.corporate
                  ? 'Corporativa'
                  : row.original.storeId
                    ? `Loja ${row.original.storeId}`
                    : 'Rateada',
            },
            {
              id: 'origin',
              header: 'Origem',
              cell: ({ row }) => (row.original.recurrenceId ? 'Recorrente' : 'Avulsa'),
            },
            {
              id: 'parts',
              header: 'Parcelas',
              cell: ({ row }) =>
                row.original.allocations.length ? (
                  <details>
                    <summary>Ver parcelas</summary>
                    {row.original.allocations.map((p) => (
                      <p key={`${p.storeId}:${p.costCenter}`}>
                        Loja {p.storeId} · {p.costCenter}: {brl(p.amount)}
                      </p>
                    ))}
                  </details>
                ) : (
                  '—'
                ),
            },
            { accessorKey: 'category', header: 'Categoria' },
            {
              accessorKey: 'dueDate',
              header: 'Vencimento',
              cell: ({ getValue }) => String(getValue()).split('-').reverse().join('/'),
            },
            {
              accessorKey: 'amount',
              header: 'Valor',
              meta: { unit: 'currency' },
              cell: ({ getValue }) => brl(getValue() as string),
            },
            {
              accessorKey: 'status',
              header: 'Pagamento',
              cell: ({ getValue }) => (
                <span className={`chip ${getValue() === 'paid' ? 'positive' : 'pending'}`}>
                  {getValue() === 'paid' ? 'Pago' : 'Pendente'}
                </span>
              ),
            },
            ...(me.permissions.includes('expenses:write')
              ? [
                  {
                    id: 'actions',
                    header: 'Ações',
                    cell: ({ row }: { row: { original: Expense } }) => (
                      <div className="row-actions">
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setEditing(row.original);
                            reset(expenseFormValues(row.original));
                            revealForm(formRef.current);
                          }}
                        >
                          Editar
                        </Button>
                        <Button
                          variant="danger"
                          onClick={async () => {
                            if (
                              !window.confirm(
                                `Excluir a despesa “${row.original.description}”? O histórico será preservado.`,
                              )
                            )
                              return;
                            try {
                              await api('/api/expenses/' + row.original.id, {
                                method: 'DELETE',
                                body: JSON.stringify({ version: row.original.version }),
                              });
                              await reload();
                              setNotice('Despesa excluída.');
                            } catch (e) {
                              setError((e as Error).message);
                            }
                          }}
                        >
                          Excluir
                        </Button>
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
        />
        <div className="table-footer">
          <span>{total} registros</span>
          <div>
            <Button variant="ghost" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              Anterior
            </Button>
            <span>Página {page}</span>
            <Button
              variant="ghost"
              disabled={page * 25 >= total}
              onClick={() => setPage((p) => p + 1)}
            >
              Próxima
            </Button>
          </div>
        </div>
      </section>
      {me.permissions.includes('expenses:write') && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>{editing ? 'Editar despesa' : 'Nova despesa'}</h2>
              <p>O registro fica no Salina BI e não altera o ERP.</p>
            </div>
          </div>
          <form
            ref={formRef}
            data-dirty={isDirty || undefined}
            className="form-grid"
            onSubmit={handleSubmit(async (values) => {
              try {
                setFormError('');
                setNotice('');
                const data = {
                  ...expensePayload(values),
                  competence: values.competence,
                  dueDate: values.dueDate,
                  status: values.status,
                  paymentDate: values.status === 'paid' ? values.paymentDate : null,
                };
                await api('/api/expenses' + (editing ? '/' + editing.id : ''), {
                  method: editing ? 'PATCH' : 'POST',
                  body: JSON.stringify({
                    ...data,
                    ...(editing ? { version: editing.version } : {}),
                  }),
                });
                reset(defaults);
                setEditing(null);
                await reload();
                setNotice('Despesa salva.');
              } catch (e) {
                setFormError((e as Error).message);
              }
            })}
          >
            {formError && (
              <p className="error-message span-all" role="alert">
                {formError}
              </p>
            )}
            <ExpenseCoreFields me={me} form={form} />
            <label>
              Competência
              <input
                type="month"
                required
                readOnly={Boolean(editing?.recurrenceId)}
                {...register('competence')}
              />
            </label>
            <label>
              Vencimento
              <input type="date" required {...register('dueDate')} />
            </label>
            <label>
              Pagamento
              <select {...register('status')}>
                <option value="pending">Pendente</option>
                <option value="paid">Pago</option>
              </select>
            </label>
            {status === 'paid' && (
              <label>
                Data do pagamento
                <input type="date" required {...register('paymentDate')} />
              </label>
            )}
            <div className="form-actions">
              <Button type="submit" loading={isSubmitting}>
                Salvar despesa
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  reset(defaults);
                  setEditing(null);
                  setFormError('');
                }}
              >
                Descartar alterações
              </Button>
            </div>
          </form>
        </section>
      )}
      <section className="panel expense-totals">
        <h2>Totais por loja e corporativo</h2>
        <div className="table-scroll">
          <table className="report-table">
            <thead>
              <tr>
                <Col text>Distribuição</Col>
                <Col unit="currency">Valor no mês</Col>
              </tr>
            </thead>
            <tbody>
              {totalsByStore.map((p) => (
                <tr key={p.storeId}>
                  <th scope="row">Loja {p.storeId}</th>
                  <Num>{p.amount === null ? 'Sem lançamentos' : brl(p.amount)}</Num>
                </tr>
              ))}
              {!store && (
                <tr>
                  <th scope="row">Corporativa sem rateio</th>
                  <Num>{corporateAmount === null ? 'Sem lançamentos' : brl(corporateAmount)}</Num>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      <RecurrencePanel me={me} month={month} store={store} onGenerated={reload} />
    </>
  );
}
export function BudgetPanel({ me, month, store }: { me: Me; month: string; store: string }) {
  const [rows, setRows] = useState<PurchasePlan[]>([]),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [version, setVersion] = useState<number | undefined>();
  const defaults = {
    storeId: store ? Number(store) : me.stores[0]?.id,
    sectionId: 0,
    month,
    forecastCogs: '',
    openingStock: '',
    desiredStock: '',
    pendingReceipts: '',
    approved: '',
    used: '',
    valuation: '',
  };
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { isSubmitting, isDirty },
  } = useForm<Record<string, unknown>>({ defaultValues: defaults });
  useUnsavedChanges(isDirty);
  const values = useWatch({ control });
  let preview: ReturnType<typeof purchaseBudget> | null = null;
  if (
    ['forecastCogs', 'openingStock', 'desiredStock', 'pendingReceipts', 'approved', 'used'].every(
      (k) => /^\d+(\.\d+)?$/.test(String(values[k] ?? '')),
    )
  )
    preview = purchaseBudget(values as unknown as Parameters<typeof purchaseBudget>[0]);
  const url = `/api/budgets?month=${month}${store ? '&store=' + store : ''}`;
  useEffect(() => {
    let active = true;
    api<PurchasePlan[]>(url)
      .then((r) => {
        if (active) setRows(r);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [url]);
  return (
    <>
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
      {notice && <Notice onClose={() => setNotice('')}>{notice}</Notice>}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Planejamento de compras</h2>
            <p>Valores previstos, aprovados e realizados informados pela administração.</p>
          </div>
        </div>
        <DataTable
          rows={rows}
          columns={[
            { accessorKey: 'storeId', header: 'Loja' },
            {
              accessorKey: 'sectionId',
              header: 'Seção',
              cell: ({ getValue }) =>
                Number(getValue()) === 0
                  ? 'Toda a loja'
                  : me.sections.find((s) => s.id === getValue())?.name,
            },
            {
              accessorKey: 'planned',
              header: 'Compras planejadas',
              meta: { unit: 'currency' },
              cell: ({ getValue }) => brl(getValue() as string),
            },
            {
              accessorKey: 'approved',
              header: 'Aprovado',
              meta: { unit: 'currency' },
              cell: ({ getValue }) => brl(getValue() as string),
            },
            {
              accessorKey: 'used',
              header: 'Utilizado',
              meta: { unit: 'currency' },
              cell: ({ getValue }) => brl(getValue() as string),
            },
            {
              accessorKey: 'balance',
              header: 'Saldo',
              meta: { unit: 'currency' },
              cell: ({ getValue }) => brl(getValue() as string),
            },
            ...(me.permissions.includes('budget:write')
              ? [
                  {
                    id: 'edit',
                    header: '',
                    cell: ({ row }: { row: { original: PurchasePlan } }) => (
                      <Button
                        variant="ghost"
                        onClick={() => {
                          const r = row.original;
                          reset(
                            Object.fromEntries(
                              Object.keys(defaults).map((k) => [k, r[k as keyof PurchasePlan]]),
                            ),
                          );
                          setVersion(r.version);
                        }}
                      >
                        Editar
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </section>
      {me.permissions.includes('budget:write') && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>{version ? 'Editar planejamento' : 'Novo planejamento'}</h2>
              <p>Modelo inicial sujeito à aprovação das regras de valoração da empresa.</p>
            </div>
          </div>
          <form
            data-dirty={isDirty || undefined}
            className="form-grid"
            onSubmit={handleSubmit(async (data) => {
              try {
                setError('');
                await api('/api/budgets', {
                  method: 'POST',
                  body: JSON.stringify({ ...data, version }),
                });
                setRows(await api(url));
                reset(defaults);
                setVersion(undefined);
                setNotice('Planejamento salvo.');
              } catch (e) {
                setError((e as Error).message);
              }
            })}
          >
            <StoreField me={me} register={register} />
            <label>
              Seção
              <select {...register('sectionId', { valueAsNumber: true })}>
                <option value={0}>Toda a loja</option>
                {me.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Competência
              <input type="month" required {...register('month')} />
            </label>
            {Object.entries({
              forecastCogs: 'CMV previsto',
              openingStock: 'Estoque inicial',
              desiredStock: 'Estoque final desejado',
              pendingReceipts: 'Entradas pendentes comprometidas',
              approved: 'Orçamento aprovado',
              used: 'Compras realizadas',
            }).map(([key, label]) => (
              <label key={key}>
                {label} (R$)
                <input type="number" min="0" step="0.000001" required {...register(key)} />
              </label>
            ))}
            <label className="span-2">
              Critério de valoração
              <input
                required
                minLength={5}
                maxLength={200}
                placeholder="Informe o custo e os tributos considerados"
                {...register('valuation')}
              />
            </label>
            <div className="calculation span-all">
              <span>
                Compras planejadas = CMV previsto + estoque final − estoque inicial − entradas
                pendentes
              </span>
              <strong>{brl(preview?.planned)}</strong>
              {preview && Number(preview.excess) > 0 && (
                <p role="status" className="warning-text">
                  O planejamento supera o orçamento aprovado em {brl(preview.excess)}.
                </p>
              )}
            </div>
            <div className="form-actions">
              <Button disabled={isSubmitting} type="submit">
                Salvar planejamento
              </Button>
              <Button
                variant="ghost"
                type="button"
                onClick={() => {
                  reset(defaults);
                  setVersion(undefined);
                }}
              >
                Limpar formulário
              </Button>
            </div>
          </form>
        </section>
      )}
    </>
  );
}
