'use client';
import { useEffect, useState } from 'react';
import type { CashInput } from '@/domain/cash';
import type { projectCash } from '@/domain/cash';
import { decimalInput } from '@/domain/numbers';
import { api, brl, timestamp } from './api';
import { Button } from './ui/button';
import { DataTable } from './data-table';
import { SalesChart } from './chart';
import type { Me } from './types';

type Result = ReturnType<typeof projectCash>;
type Saved = {
  id: string;
  name: string;
  storeId: number;
  createdAt: string;
  input: CashInput;
  result: Result;
};
const plusDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
function initial(storeId: number, start: string): CashInput {
  return {
    storeId,
    name: 'Planejamento de compras',
    startDate: start,
    endDate: plusDays(start, 35),
    openingBalance: null,
    reserve: '0',
    completenessConfirmed: false,
    receiptsFactor: '100',
    scenario: 'expected',
    movements: [],
    products: [],
    installments: [{ date: start, percent: '100' }],
    excludedExpenseIds: [],
    exclusionReason: '',
  };
}
export function CashPlanner({
  me,
  start,
  store,
  dark,
}: {
  me: Me;
  start: string;
  store: string;
  dark: boolean;
}) {
  const [input, setInput] = useState<CashInput>(() =>
      initial(Number(store) || me.stores[0].id, start),
    ),
    [result, setResult] = useState<Result | null>(null),
    [history, setHistory] = useState<Saved[]>([]),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [code, setCode] = useState(''),
    [source, setSource] = useState<Record<string, string | null> | null>(null),
    [expenses, setExpenses] = useState<
      { id: string; description: string; dueDate: string; allocationMode: string }[]
    >([]),
    [dirty, setDirty] = useState(false),
    [savedAt, setSavedAt] = useState<string | null>(null);
  const load = () => api<Saved[]>('/api/cash' + (store ? '?store=' + store : '')).then(setHistory);
  useEffect(() => {
    let active = true;
    api<Saved[]>('/api/cash' + (store ? '?store=' + store : ''))
      .then((rows) => {
        if (active) setHistory(rows);
      })
      .catch((e) => setError(e.message));
    return () => {
      active = false;
    };
  }, [store]);
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', handler);
    return () => removeEventListener('beforeunload', handler);
  }, [dirty]);
  function change(next: CashInput) {
    setInput(next);
    setResult(null);
    setSavedAt(null);
    setDirty(true);
  }
  function product(
    index: number,
    key: keyof CashInput['products'][number],
    value: string | number,
  ) {
    change({
      ...input,
      products: input.products.map((p, i) => (i === index ? { ...p, [key]: value } : p)),
    });
  }
  function normalized(): CashInput {
    return {
      ...input,
      openingBalance:
        input.openingBalance === null || input.openingBalance === ''
          ? null
          : decimalInput(input.openingBalance),
      reserve: decimalInput(input.reserve),
      receiptsFactor: decimalInput(input.receiptsFactor),
      movements: input.movements.map((m) => ({ ...m, amount: decimalInput(m.amount) })),
      installments: input.installments.map((p) => ({ ...p, percent: decimalInput(p.percent) })),
      products: input.products.map((p) => ({
        ...p,
        quantity: decimalInput(p.quantity),
        unitCost: decimalInput(p.unitCost),
        unitPrice: p.unitPrice ? decimalInput(p.unitPrice) : null,
        stock: p.stock ? decimalInput(p.stock) : null,
        dailySales: p.dailySales ? decimalInput(p.dailySales) : null,
        safetyStock: decimalInput(p.safetyStock),
      })),
    };
  }
  async function run(save = false) {
    try {
      setBusy(true);
      setError('');
      const response = await api<{
        result: Result;
        expenses?: typeof expenses;
        createdAt?: string;
      }>('/api/cash', {
        method: 'POST',
        body: JSON.stringify({ ...normalized(), action: save ? 'save' : 'preview' }),
      });
      setResult(response.result);
      if (response.expenses) setExpenses(response.expenses);
      if (save) {
        setDirty(false);
        setSavedAt(response.createdAt ?? null);
        setNotice('Simulação salva com premissas, despesas e auditoria.');
        await load();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="cash-planner">
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Compra e disponibilidade de caixa</h2>
            <p>Projeção por loja · valores informados e estimativas</p>
          </div>
          <a href="#cash-flow">Consultar fluxo de caixa</a>
        </div>
        <form
          data-dirty={dirty || undefined}
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <fieldset disabled={busy} className="cash-fields">
            <div className="form-grid">
              <label>
                Loja do caixa
                <select
                  aria-label="Loja do caixa"
                  value={input.storeId}
                  onChange={(e) => {
                    change({ ...input, storeId: Number(e.target.value) });
                    setSource(null);
                  }}
                >
                  {me.stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      Loja {s.id}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Nome da simulação
                <input
                  value={input.name}
                  required
                  onChange={(e) => change({ ...input, name: e.target.value })}
                />
              </label>
              <label>
                Data do saldo inicial
                <input
                  type="date"
                  required
                  value={input.startDate}
                  onChange={(e) => change({ ...input, startDate: e.target.value })}
                />
              </label>
              <label>
                Fim da projeção
                <input
                  type="date"
                  required
                  value={input.endDate}
                  onChange={(e) => change({ ...input, endDate: e.target.value })}
                />
              </label>
              <label>
                Saldo disponível informado R$
                <input
                  inputMode="decimal"
                  value={input.openingBalance ?? ''}
                  onChange={(e) => change({ ...input, openingBalance: e.target.value || null })}
                />
              </label>
              <label>
                Reserva mínima R$
                <input
                  inputMode="decimal"
                  required
                  value={input.reserve}
                  onChange={(e) => change({ ...input, reserve: e.target.value })}
                />
              </label>
            </div>
            <details className="cash-section" open>
              <summary>Produtos e necessidade de reposição</summary>
              <div className="inline-controls">
                <label>
                  Código do produto
                  <input
                    value={code}
                    onChange={(e) => {
                      setCode(e.target.value);
                      setSource(null);
                    }}
                  />
                </label>
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    try {
                      setBusy(true);
                      setError('');
                      setSource(
                        await api(
                          '/api/products?store=' +
                            input.storeId +
                            '&product=' +
                            encodeURIComponent(code),
                        ),
                      );
                    } catch (e) {
                      setError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Consultar produto
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() =>
                    change({
                      ...input,
                      products: [
                        ...input.products,
                        {
                          code: '',
                          name: '',
                          quantity: '1',
                          unitCost: '',
                          unitPrice: null,
                          costSource: '',
                          stock: null,
                          dailySales: null,
                          leadDays: 0,
                          coverageDays: 7,
                          safetyStock: '0',
                        },
                      ],
                    })
                  }
                >
                  Adicionar cotação manual
                </Button>
              </div>
              {source && (
                <div className="product-quote">
                  <h3>{source.DES_PRODUTO}</h3>
                  <span>
                    Estoque: {source.STOCK ?? 'Sem leitura'} · Preço cadastrado:{' '}
                    {brl(source.SELLING_PRICE)}
                  </span>
                  <p>
                    Reposição estimada: {brl(source.REPLACEMENT_COST)} · consulta em{' '}
                    {timestamp(source.readAt)}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      if (!source.REPLACEMENT_COST) {
                        setError('Informe uma cotação manual com origem de custo.');
                        return;
                      }
                      change({
                        ...input,
                        products: [
                          ...input.products,
                          {
                            code: source.COD_PRODUTO!,
                            name: source.DES_PRODUTO!,
                            quantity: '1',
                            unitCost: source.REPLACEMENT_COST,
                            unitPrice: source.SELLING_PRICE,
                            costSource: `ERP: reposição atual em ${source.readAt}; estimativa, não CMV`,
                            stock: source.STOCK,
                            dailySales: source.dailySales,
                            leadDays: 0,
                            coverageDays: 7,
                            safetyStock: '0',
                          },
                        ],
                      });
                      setSource(null);
                    }}
                  >
                    Usar estimativa de reposição
                  </Button>
                </div>
              )}
              {input.products.map((p, index) => (
                <div className="product-editor" key={index}>
                  <div className="form-grid">
                    <label>
                      Código
                      <input
                        required
                        value={p.code}
                        onChange={(e) => product(index, 'code', e.target.value)}
                      />
                    </label>
                    <label>
                      Produto
                      <input
                        required
                        value={p.name}
                        onChange={(e) => product(index, 'name', e.target.value)}
                      />
                    </label>
                    <label>
                      Quantidade de compra
                      <input
                        required
                        inputMode="decimal"
                        value={p.quantity}
                        onChange={(e) => product(index, 'quantity', e.target.value)}
                      />
                    </label>
                    <label>
                      Custo unitário R$
                      <input
                        required
                        inputMode="decimal"
                        value={p.unitCost}
                        onChange={(e) => product(index, 'unitCost', e.target.value)}
                      />
                    </label>
                    <label>
                      Preço de venda R$ (opcional)
                      <input
                        inputMode="decimal"
                        value={p.unitPrice ?? ''}
                        onChange={(e) => product(index, 'unitPrice', e.target.value)}
                      />
                    </label>
                    <label>
                      Fonte do custo
                      <input
                        required
                        minLength={8}
                        value={p.costSource}
                        onChange={(e) => product(index, 'costSource', e.target.value)}
                      />
                    </label>
                  </div>
                  <details>
                    <summary>Premissas de reposição</summary>
                    <div className="form-grid">
                      {(
                        [
                          ['stock', 'Estoque atual'],
                          ['dailySales', 'Venda média diária observada'],
                          ['safetyStock', 'Estoque de segurança'],
                        ] as const
                      ).map(([key, label]) => (
                        <label key={key}>
                          {label}
                          <input
                            inputMode="decimal"
                            value={p[key] ?? ''}
                            onChange={(e) => product(index, key, e.target.value)}
                          />
                        </label>
                      ))}
                      <label>
                        Prazo do fornecedor (dias)
                        <input
                          type="number"
                          min="0"
                          max="365"
                          value={p.leadDays}
                          onChange={(e) => product(index, 'leadDays', Number(e.target.value))}
                        />
                      </label>
                      <label>
                        Cobertura desejada (dias)
                        <input
                          type="number"
                          min="1"
                          max="365"
                          value={p.coverageDays}
                          onChange={(e) => product(index, 'coverageDays', Number(e.target.value))}
                        />
                      </label>
                    </div>
                  </details>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() =>
                      change({ ...input, products: input.products.filter((_, i) => i !== index) })
                    }
                  >
                    Remover produto
                  </Button>
                </div>
              ))}
            </details>
            <details className="cash-section" open>
              <summary>Recebimentos e obrigações adicionais</summary>
              <p className="source-note">
                Despesas registradas entram automaticamente pela data de pagamento ou vencimento.
                Não as lance novamente como obrigação adicional.
              </p>
              {input.movements.map((m, index) => (
                <div className="movement-editor" key={m.id}>
                  <label>
                    Descrição
                    <input
                      required
                      value={m.description}
                      onChange={(e) =>
                        change({
                          ...input,
                          movements: input.movements.map((x, i) =>
                            i === index ? { ...x, description: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </label>
                  <label>
                    Movimento
                    <select
                      value={m.direction}
                      onChange={(e) =>
                        change({
                          ...input,
                          movements: input.movements.map((x, i) =>
                            i === index
                              ? { ...x, direction: e.target.value as 'receipt' | 'payment' }
                              : x,
                          ),
                        })
                      }
                    >
                      <option value="receipt">Recebimento previsto</option>
                      <option value="payment">Pagamento previsto</option>
                    </select>
                  </label>
                  <label>
                    Data
                    <input
                      type="date"
                      required
                      value={m.date}
                      onChange={(e) =>
                        change({
                          ...input,
                          movements: input.movements.map((x, i) =>
                            i === index ? { ...x, date: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </label>
                  <label>
                    Valor R$
                    <input
                      required
                      inputMode="decimal"
                      value={m.amount}
                      onChange={(e) =>
                        change({
                          ...input,
                          movements: input.movements.map((x, i) =>
                            i === index ? { ...x, amount: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </label>
                  <label>
                    Documento ou referência
                    <input
                      required
                      value={m.sourceReference}
                      onChange={(e) =>
                        change({
                          ...input,
                          movements: input.movements.map((x, i) =>
                            i === index ? { ...x, sourceReference: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() =>
                      change({ ...input, movements: input.movements.filter((_, i) => i !== index) })
                    }
                  >
                    Remover movimento
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  change({
                    ...input,
                    movements: [
                      ...input.movements,
                      {
                        id: crypto.randomUUID(),
                        date: input.startDate,
                        direction: 'receipt',
                        description: '',
                        amount: '',
                        sourceReference: '',
                      },
                    ],
                  })
                }
              >
                Adicionar movimento
              </Button>
            </details>
            <details className="cash-section" open>
              <summary>Pagamento da compra e cenário</summary>
              <div className="form-grid">
                <label>
                  Condição de pagamento
                  <select
                    defaultValue="0"
                    onChange={(e) => {
                      if (e.target.value !== 'custom')
                        change({
                          ...input,
                          installments: [
                            {
                              date: plusDays(input.startDate, Number(e.target.value)),
                              percent: '100',
                            },
                          ],
                        });
                    }}
                  >
                    {[0, 7, 14, 21, 28].map((n) => (
                      <option key={n} value={n}>
                        {n === 0 ? 'À vista' : `${n} dias`}
                      </option>
                    ))}
                    <option value="custom">Parcelas personalizadas</option>
                  </select>
                </label>
                <label>
                  Cenário
                  <select
                    value={input.scenario}
                    onChange={(e) =>
                      change({ ...input, scenario: e.target.value as CashInput['scenario'] })
                    }
                  >
                    <option value="conservative">Conservador</option>
                    <option value="expected">Esperado</option>
                    <option value="optimistic">Otimista</option>
                  </select>
                </label>
                <label>
                  Recebimentos considerados %
                  <input
                    required
                    inputMode="decimal"
                    value={input.receiptsFactor}
                    onChange={(e) => change({ ...input, receiptsFactor: e.target.value })}
                  />
                </label>
              </div>
              {input.installments.map((p, index) => (
                <div className="inline-controls" key={index}>
                  <label>
                    Data da parcela
                    <input
                      type="date"
                      required
                      value={p.date}
                      onChange={(e) =>
                        change({
                          ...input,
                          installments: input.installments.map((x, i) =>
                            i === index ? { ...x, date: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </label>
                  <label>
                    Percentual da parcela %
                    <input
                      required
                      inputMode="decimal"
                      value={p.percent}
                      onChange={(e) =>
                        change({
                          ...input,
                          installments: input.installments.map((x, i) =>
                            i === index ? { ...x, percent: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </label>
                  {input.installments.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() =>
                        change({
                          ...input,
                          installments: input.installments.filter((_, i) => i !== index),
                        })
                      }
                    >
                      Remover parcela
                    </Button>
                  )}
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  change({
                    ...input,
                    installments: [...input.installments, { date: input.endDate, percent: '0' }],
                  })
                }
              >
                Adicionar parcela
              </Button>
            </details>
            <details className="cash-section">
              <summary>Conferir despesas e evitar duplicidades</summary>
              {expenses.length === 0 ? (
                <p>Use Simular compra para carregar as despesas do horizonte.</p>
              ) : (
                expenses.map((e) => (
                  <label className="checkbox-label" key={e.id}>
                    <input
                      type="checkbox"
                      checked={input.excludedExpenseIds.includes(e.id)}
                      onChange={(event) =>
                        change({
                          ...input,
                          excludedExpenseIds: event.target.checked
                            ? [...input.excludedExpenseIds, e.id]
                            : input.excludedExpenseIds.filter((id) => id !== e.id),
                          movements: event.target.checked
                            ? [
                                ...input.movements,
                                {
                                  id: crypto.randomUUID(),
                                  date: e.dueDate < input.startDate ? input.startDate : e.dueDate,
                                  direction: 'payment',
                                  amount: '',
                                  description: e.description,
                                  sourceReference: 'Substituição de despesa ' + e.id,
                                  expenseId: e.id,
                                },
                              ]
                            : input.movements.filter((m) => m.expenseId !== e.id),
                        })
                      }
                    />
                    Substituir {e.description} · {e.dueDate} por pagamento manual vinculado
                  </label>
                ))
              )}
              <label>
                Justificativa da substituição
                <input
                  value={input.exclusionReason}
                  onChange={(e) => change({ ...input, exclusionReason: e.target.value })}
                />
              </label>
            </details>
            <label className="checkbox-label cash-confirm">
              <input
                type="checkbox"
                checked={input.completenessConfirmed}
                onChange={(e) => change({ ...input, completenessConfirmed: e.target.checked })}
              />
              Conferi saldo datado, recebimentos, fornecedores e demais obrigações desta loja no
              horizonte.
            </label>
            <div className="form-actions">
              <Button type="submit">{busy ? 'Calculando...' : 'Simular compra'}</Button>
              <Button type="button" variant="outline" onClick={() => void run(true)}>
                Salvar simulação
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setInput(initial(Number(store) || me.stores[0].id, start));
                  setResult(null);
                  setSource(null);
                  setDirty(false);
                  setSavedAt(null);
                  setError('');
                  setNotice('');
                }}
              >
                Descartar alterações
              </Button>
            </div>
          </fieldset>
        </form>
      </section>
      {result && (
        <section className="panel" id="cash-flow">
          <div className="panel-heading">
            <h2>Fluxo de caixa projetado · Loja {input.storeId}</h2>
            <span className="chip">
              {savedAt ? 'Snapshot salvo em ' + timestamp(savedAt) : 'Simulação manual'}
            </span>
          </div>
          {!result.complete && (
            <div className="callout">
              <ul>
                {result.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="metric-row cash-metrics">
            {[
              ['Saldo inicial informado', brl(input.openingBalance)],
              ['Compra proposta', brl(result.proposed)],
              ['Recebimentos previstos', brl(result.receipts)],
              ['Obrigações existentes', brl(result.commitments)],
              [
                'Capacidade de compra',
                result.capacity === null ? 'Dados incompletos' : brl(result.capacity),
              ],
              [
                'Menor saldo após compra',
                result.minimum === null ? 'Dados incompletos' : brl(result.minimum),
              ],
              ['Reserva mínima', brl(input.reserve)],
            ].map(([label, value]) => (
              <article className="metric" key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
              </article>
            ))}
          </div>
          {result.complete && (
            <p className={result.shortageDate ? 'error-message' : 'notice'} role="status">
              {result.shortageDate
                ? `Reserva violada em ${result.shortageDate}.`
                : 'A compra respeita a reserva no fechamento diário projetado.'}
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const field = document.querySelector<HTMLInputElement>(
                '.product-editor input[inputmode="decimal"]',
              );
              field?.focus();
              field?.scrollIntoView({ block: 'center' });
            }}
          >
            Ajustar orçamento
          </Button>
          <p className="source-note">
            Projeção sujeita às premissas informadas. Saldos intradiários, obrigações omitidas e
            eventos futuros podem alterar a liquidez. O caixa de outra loja não financia esta
            simulação.
          </p>
          <SalesChart
            dark={dark}
            labels={{ 1: 'Saldo sem compra', 2: 'Saldo após compra', 3: 'Reserva mínima' }}
            stores={[
              { id: 1, name: 'Sem compra' },
              { id: 2, name: 'Após compra' },
              { id: 3, name: 'Reserva' },
            ]}
            daily={result.days.flatMap((d) => [
              { date: d.date, storeId: 1, sales: d.before },
              { date: d.date, storeId: 2, sales: d.after },
              { date: d.date, storeId: 3, sales: input.reserve },
            ])}
          />
          <DataTable
            rows={result.days}
            columns={[
              { accessorKey: 'date', header: 'Data' },
              ...(['opening', 'receipts', 'payments', 'purchase', 'before', 'after'] as const).map(
                (key, index) => ({
                  accessorKey: key,
                  header: [
                    'Abertura projetada',
                    'Recebimentos',
                    'Obrigações',
                    'Parcelas novas',
                    'Saldo sem compra',
                    'Saldo após compra',
                  ][index],
                  cell: ({ getValue }: { getValue: () => unknown }) => brl(getValue() as string),
                }),
              ),
            ]}
          />
          <details>
            <summary>Ver necessidade de reposição e margens comerciais</summary>
            <DataTable
              rows={result.products}
              columns={[
                { accessorKey: 'name', header: 'Produto' },
                {
                  accessorKey: 'total',
                  header: 'Compra',
                  cell: ({ getValue }) => brl(getValue() as string),
                },
                {
                  accessorKey: 'replenishment',
                  header: 'Necessidade estimada',
                  cell: ({ getValue }) =>
                    getValue() === null
                      ? 'Informe giro e estoque'
                      : Number(getValue()).toLocaleString('pt-BR', { maximumFractionDigits: 3 }),
                },
                {
                  accessorKey: 'commercialMargin',
                  header: 'Margem comercial estimada %',
                  cell: ({ getValue }) =>
                    getValue() === null
                      ? 'Sem base'
                      : Number(getValue()).toLocaleString('pt-BR', { maximumFractionDigits: 2 }),
                },
                {
                  accessorKey: 'markup',
                  header: 'Markup %',
                  cell: ({ getValue }) =>
                    getValue() === null
                      ? 'Sem base'
                      : Number(getValue()).toLocaleString('pt-BR', { maximumFractionDigits: 2 }),
                },
                { accessorKey: 'costSource', header: 'Fonte do custo' },
              ]}
            />
          </details>
        </section>
      )}
      <section className="panel">
        <h2>Simulações salvas por loja</h2>
        <DataTable
          rows={history}
          columns={[
            { accessorKey: 'storeId', header: 'Loja' },
            { accessorKey: 'name', header: 'Simulação' },
            {
              id: 'scenario',
              header: 'Cenário / recebimentos',
              cell: ({ row }) =>
                ({ conservative: 'Conservador', expected: 'Esperado', optimistic: 'Otimista' })[
                  row.original.input.scenario
                ] +
                ' · ' +
                row.original.input.receiptsFactor +
                '%',
            },
            {
              id: 'planned',
              header: 'Compra proposta',
              cell: ({ row }) => brl(row.original.result.proposed),
            },
            {
              id: 'minimum',
              header: 'Menor saldo',
              cell: ({ row }) => brl(row.original.result.minimum),
            },
            {
              accessorKey: 'createdAt',
              header: 'Data',
              cell: ({ getValue }) => timestamp(getValue() as string),
            },
            {
              id: 'capacity',
              header: 'Capacidade estimada',
              cell: ({ row }) => brl(row.original.result.capacity),
            },
            {
              id: 'load',
              header: '',
              cell: ({ row }) => (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setInput({ ...row.original.input, revisionOf: row.original.id });
                    setResult(row.original.result);
                    setSavedAt(row.original.createdAt);
                    setDirty(false);
                  }}
                >
                  Carregar simulação
                </Button>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}
