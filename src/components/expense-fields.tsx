'use client';
import { useFieldArray, useWatch, type UseFormReturn } from 'react-hook-form';
import {
  expenseFields,
  expenseDistribution,
  type ExpenseFields,
  type AllocationRule,
} from '@/domain/expenses';
import { Button } from './ui/button';
import { brl } from './api';
import type { Me, Expense } from './types';
import { Col, Num } from './ui/table';
import { singleStore } from '@/domain/filters';
export const expenseCategories = [
  'Folha de pagamento',
  'Encargos trabalhistas',
  'Benefícios',
  'Energia elétrica',
  'Água',
  'Internet',
  'Telefonia',
  'Aluguel',
  'Manutenção',
  'Limpeza',
  'Segurança',
  'TI e softwares',
  'Fretes e logística',
  'Despesas administrativas',
  'Despesas financeiras',
  'Tributos não incorporados aos demais cálculos',
  'Outras despesas',
];
export type ExpenseForm = {
  description: string;
  category: string;
  costCenter: string;
  storeId: number;
  amount: string;
  sensitive: boolean;
  mode: string;
  parts: AllocationRule['parts'];
  competence: string;
  dueDate: string;
  paymentDate: string;
  status: string;
  startMonth?: string;
  endMonth?: string;
  dueDay?: number;
  effectiveMonth?: string;
};
export function expenseDefaults(me: Me, month: string, store: string): ExpenseForm {
  return {
    storeId: singleStore(store) ? Number(store) : (me.stores[0]?.id ?? 1),
    description: '',
    category: expenseCategories[0],
    costCenter: '',
    competence: month,
    dueDate: month + '-01',
    paymentDate: '',
    amount: '',
    status: 'pending',
    sensitive: false,
    mode: 'none',
    parts: [],
  };
}
export function expensePayload(values: Record<string, unknown>): ExpenseFields {
  const mode = String(values.mode || 'none');
  return {
    description: String(values.description ?? ''),
    category: String(values.category ?? ''),
    costCenter: String(values.costCenter ?? ''),
    amount: String(values.amount ?? ''),
    sensitive: Boolean(values.sensitive),
    storeId: mode === 'none' ? Number(values.storeId) : null,
    corporate: mode === 'corporate',
    allocation: ['equal', 'percentage', 'manual'].includes(mode)
      ? {
          mode: mode as AllocationRule['mode'],
          parts: (
            (values.parts || []) as { storeId: number; costCenter: string; value: string }[]
          ).map((p) => ({
            storeId: Number(p.storeId),
            costCenter: p.costCenter,
            value: String(p.value ?? '0'),
          })),
        }
      : null,
  };
}
export function expenseFormValues(row: Expense): ExpenseForm {
  return {
    description: row.description,
    category: row.category,
    costCenter: row.costCenter,
    storeId: row.storeId ?? 1,
    competence: row.competence,
    dueDate: row.dueDate,
    paymentDate: row.paymentDate || '',
    amount: row.originalAmount ?? row.amount,
    status: row.status,
    sensitive: row.sensitive,
    mode: row.corporate ? 'corporate' : (row.allocation?.mode ?? 'none'),
    parts: row.allocation?.parts ?? [],
  };
}
export function ExpenseCoreFields({ me, form }: { me: Me; form: UseFormReturn<ExpenseForm> }) {
  const { register, control, getValues, setValue } = form;
  const values = useWatch({ control });
  const mode = String(values.mode || 'none'),
    split = ['equal', 'percentage', 'manual'].includes(mode);
  const { fields, append, remove, replace } = useFieldArray({ control, name: 'parts' });
  let preview: ReturnType<typeof expenseDistribution> | null = null,
    error = '';
  if (split && values.amount) {
    try {
      preview = expenseDistribution(expenseFields.parse(expensePayload(values)));
    } catch (e) {
      error =
        e instanceof Error && e.name !== 'ZodError'
          ? e.message
          : 'Preencha valor, centro de custo e parcelas para conferir o rateio.';
    }
  }
  return (
    <>
      <label className="span-2">
        Descrição
        <input required minLength={3} maxLength={200} {...register('description')} />
      </label>
      <label>
        Categoria
        <select {...register('category')}>
          {expenseCategories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        Centro de custo
        <input required maxLength={80} {...register('costCenter')} />
      </label>
      <label>
        Valor (R$)
        <input type="number" min="0.01" step="0.01" required {...register('amount')} />
      </label>
      <label>
        Distribuição
        <select
          {...register('mode')}
          onChange={(e) => {
            setValue('mode', e.target.value, { shouldDirty: true });
            if (!['none', 'corporate'].includes(e.target.value) && !fields.length)
              replace(
                me.stores.map((s) => ({
                  storeId: s.id,
                  costCenter: String(getValues('costCenter') || 'Operação'),
                  value: e.target.value === 'percentage' ? '25' : '0',
                })),
              );
          }}
        >
          <option value="none">Uma loja paga tudo</option>
          <option value="equal">Dividir em partes iguais</option>
          <option value="percentage">Dividir por percentual</option>
          <option value="manual">Dividir por valor</option>
          <option value="corporate">Despesa da empresa, sem loja</option>
        </select>
      </label>
      {mode === 'none' && (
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
      )}
      <label className="checkbox-label">
        <input type="checkbox" {...register('sensitive')} />
        Classificar como sensível
      </label>
      {mode === 'corporate' && (
        <p className="source-note span-all">
          A despesa entra uma única vez no total da empresa e não aparece no total de nenhuma loja.
          Todas as contas ativas podem consultar e editar o lançamento.
        </p>
      )}
      {split && (
        <fieldset className="span-all allocation-editor">
          <legend>Parcelas por loja e centro de custo</legend>
          {fields.map((field, i) => (
            <div className="allocation-row" key={field.id}>
              <label>
                Loja da parcela {i + 1}
                <select {...register(`parts.${i}.storeId`, { valueAsNumber: true })}>
                  {me.stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      Loja {s.id}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Centro de custo da parcela {i + 1}
                <input required maxLength={80} {...register(`parts.${i}.costCenter`)} />
              </label>
              {mode !== 'equal' && (
                <label>
                  {mode === 'percentage'
                    ? `Percentual da parcela ${i + 1} (%)`
                    : `Valor da parcela ${i + 1} (R$)`}
                  <input
                    type="number"
                    min="0"
                    step={mode === 'percentage' ? '0.000001' : '0.01'}
                    required
                    {...register(`parts.${i}.value`)}
                  />
                </label>
              )}
              <Button
                variant="danger"
                type="button"
                aria-label={`Remover parcela ${i + 1}`}
                onClick={() => remove(i)}
              >
                Remover
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            disabled={fields.length >= 40}
            onClick={() =>
              append({
                storeId: me.stores[0]?.id,
                costCenter: String(getValues('costCenter') || 'Operação'),
                value: '0',
              })
            }
          >
            Adicionar parcela
          </Button>
          <div className="calculation allocation-preview">
            <span>
              Como o valor será dividido · total {brl(values.amount ? String(values.amount) : null)}
            </span>
            {error && (
              <p role="status" className="warning-text">
                {error}
              </p>
            )}
            {preview && (
              <div className="table-scroll">
                <table className="report-table">
                  <thead>
                    <tr>
                      <Col text>Loja</Col>
                      <Col text>Centro de custo</Col>
                      <Col unit="currency">Parcela</Col>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((p) => (
                      <tr key={`${p.storeId}:${p.costCenter}`}>
                        <td>Loja {p.storeId}</td>
                        <td className="text-cell">{p.costCenter}</td>
                        <Num>{brl(p.amount)}</Num>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <small>
              Os percentuais precisam somar 100%. Os valores precisam somar o total da despesa.
            </small>
          </div>
        </fieldset>
      )}
    </>
  );
}
