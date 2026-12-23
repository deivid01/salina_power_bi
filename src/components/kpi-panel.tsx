'use client';
import { useEffect, useRef, useState } from 'react';
import { Target as TargetIcon } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { EmptyState, Notice } from './ui/feedback';
import { revealForm } from './ui/reveal';
import { monthLabel } from './analytics-format';
import { Button } from './ui/button';
import { DataTable } from './data-table';
import { api, brl } from './api';
import { decimalInput } from '@/domain/numbers';
import type { Me, Target } from './types';
import { IndicatorCombobox } from './indicator-combobox';
import { ContextualReferences } from './contextual-references';
import { normalizeName, unitLabels as units } from '@/domain/indicators';
export type Indicator = {
  id: string;
  name: string;
  unit: string;
  calculation: string | null;
  active: boolean;
  version: number;
};
export function KpiPanel({
  me,
  month,
  store,
  onSavedMonth,
}: {
  me: Me;
  month: string;
  store: string;
  onSavedMonth: (month: string) => void;
}) {
  const [indicators, setIndicators] = useState<Indicator[]>([]),
    [rows, setRows] = useState<
      (Target & {
        indicatorName: string;
        unit: string;
        manualValue: string | null;
        evidenceNote: string | null;
        referenceId: string | null;
      })[]
    >([]),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [name, setName] = useState(''),
    [unit, setUnit] = useState(''),
    [selectionId, setSelectionId] = useState<string | null>(null),
    [changed, setChanged] = useState(false),
    [referenceId, setReferenceId] = useState<string | undefined>(),
    [editing, setEditing] = useState<Pick<Target, 'id' | 'version'>>(),
    [deleting, setDeleting] = useState(false),
    [editingDefinition, setEditingDefinition] = useState<Indicator | null>(null),
    [reload, setReload] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const form = useForm<Record<string, string>>({
    defaultValues: {
      sectionId: '0',
      month,
      value: '',
    },
  });
  const {
    register,
    handleSubmit,
    reset,
    formState: { isSubmitting, isDirty },
  } = form;
  const selected = indicators.find(
    (i) => i.id === selectionId || normalizeName(i.name) === normalizeName(name),
  );
  const url = `/api/targets?month=${month}${store ? '&store=' + store : ''}`;
  useEffect(() => {
    let active = true;
    Promise.all([api<Indicator[]>('/api/indicators'), api<typeof rows>(url)])
      .then(([definitions, targets]) => {
        if (active) {
          setIndicators(definitions);
          setRows(targets.filter((target) => target.kind !== 'sales'));
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [url, reload]);
  function clear() {
    setEditing(undefined);
    setName('');
    setUnit('');
    setSelectionId(null);
    setChanged(false);
    setReferenceId(undefined);
    reset({
      sectionId: '0',
      month,
      value: '',
    });
  }
  async function deleteTarget(target: Target & { indicatorName: string }) {
    if (
      !window.confirm(
        `Excluir a meta de ${target.indicatorName} da Loja ${store} em ${monthLabel(month)}?`,
      )
    )
      return;
    setDeleting(true);
    setError('');
    setNotice('');
    try {
      await api('/api/targets', {
        method: 'DELETE',
        body: JSON.stringify({ id: target.id, version: target.version }),
      });
      if (editing?.id === target.id) clear();
      setNotice('Meta excluída.');
      setReload((value) => value + 1);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setDeleting(false);
    }
  }
  return (
    <>
      <section className="panel">
        <div className="panel-heading">
          <h2>Metas e indicadores</h2>
          <span className="chip">{monthLabel(month)}</span>
        </div>
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        {notice && <Notice onClose={() => setNotice('')}>{notice}</Notice>}
        <DataTable
          rows={rows}
          empty={
            <EmptyState icon={TargetIcon} title={`Nenhuma meta cadastrada em ${monthLabel(month)}`}>
              <p>Preencha o formulário abaixo para criar a primeira meta desta loja.</p>
            </EmptyState>
          }
          columns={[
            { accessorKey: 'indicatorName', header: 'Indicador' },
            {
              accessorKey: 'sectionId',
              header: 'Seção',
              cell: ({ getValue }) =>
                Number(getValue()) === 0
                  ? 'Toda a loja'
                  : me.sections.find((s) => s.id === Number(getValue()))?.name,
            },
            {
              accessorKey: 'value',
              header: 'Meta',
              meta: { numeric: true },
              cell: ({ row }) =>
                row.original.unit === 'currency'
                  ? brl(row.original.value)
                  : `${Number(row.original.value).toLocaleString('pt-BR')} ${units[row.original.unit]}`,
            },
            {
              id: 'actions',
              header: 'Ações',
              cell: ({ row }) => (
                <div className="report-actions">
                  <Button
                    variant="ghost"
                    disabled={deleting || isSubmitting}
                    onClick={() => {
                      if (
                        (isDirty || changed) &&
                        !window.confirm('Descartar as alterações não salvas?')
                      )
                        return;
                      const r = row.original;
                      setError('');
                      setNotice('');
                      reset({
                        sectionId: String(r.sectionId),
                        month: r.month,
                        value: r.value,
                      });
                      setName(indicators.find((i) => i.id === r.kind)?.name ?? r.indicatorName);
                      setUnit(r.unit);
                      setSelectionId(r.kind);
                      setReferenceId(r.referenceId ?? undefined);
                      setChanged(false);
                      setEditing({ id: r.id, version: r.version });
                      revealForm(formRef.current);
                    }}
                  >
                    Editar
                  </Button>
                  <Button
                    variant="danger"
                    disabled={deleting || isSubmitting}
                    onClick={() => void deleteTarget(row.original)}
                  >
                    Excluir
                  </Button>
                </div>
              ),
            },
          ]}
        />
      </section>
      <section className="panel">
        <h2>{editing ? 'Editar meta' : 'Cadastrar meta'}</h2>
        <form
          ref={formRef}
          className="form-grid kpi-form"
          data-dirty={isDirty || changed || undefined}
          onSubmit={handleSubmit(async (values) => {
            try {
              setError('');
              setNotice('');
              if (!unit) throw new Error('Selecione a unidade da meta.');
              let indicator = selected;
              if (!indicator) {
                indicator = await api<Indicator>('/api/indicators', {
                  method: 'POST',
                  body: JSON.stringify({ name: name.trim(), unit }),
                });
                setIndicators((old) => [...old, indicator!]);
              }
              await api('/api/targets', {
                method: 'POST',
                body: JSON.stringify({
                  storeId: Number(store),
                  sectionId: Number(values.sectionId),
                  month: values.month,
                  kind: indicator.id,
                  unit,
                  ...(referenceId ? { referenceId, methodologyConfirmed: true } : {}),
                  value: decimalInput(values.value),
                  ...editing,
                }),
              });
              setNotice('Meta salva.');
              clear();
              setReload((v) => v + 1);
              if (month !== values.month) onSavedMonth(values.month);
            } catch (e) {
              setError((e as Error).message);
            }
          })}
        >
          <div className="kpi-definition-row span-all">
            <IndicatorCombobox
              value={name}
              indicators={indicators.filter((indicator) => indicator.id !== 'sales')}
              disabled={!!editing}
              onChange={(value) => {
                setName(value);
                setSelectionId(null);
                setChanged(true);
                setReferenceId(undefined);
              }}
              onSelect={(indicator) => {
                setName(indicator.name);
                setSelectionId(indicator.id);
                setUnit(indicator.unit);
                setChanged(true);
                setReferenceId(undefined);
              }}
            />
            <label className="kpi-unit">
              Unidade
              <select
                aria-label="Unidade da meta"
                required
                value={unit}
                onChange={(e) => {
                  setUnit(e.target.value);
                  setChanged(true);
                  setReferenceId(undefined);
                }}
              >
                <option value="" disabled>
                  Selecione
                </option>
                {Object.entries(units)
                  .filter(([v]) => v !== 'ratio' || unit === 'ratio')
                  .map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Valor da meta <span>{units[unit]}</span>
              <input inputMode="decimal" required {...register('value')} />
            </label>
          </div>
          <ContextualReferences
            name={name}
            indicatorId={selected?.id}
            unit={unit}
            onAdopt={(reference) => {
              form.setValue('value', reference.value!.replace('.', ','), { shouldDirty: true });
              setReferenceId(reference.id);
            }}
          />
          <label>
            Seção
            <select {...register('sectionId')}>
              <option value="0">Toda a loja</option>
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
          <div className="form-actions">
            <Button type="submit" loading={isSubmitting} disabled={isSubmitting || deleting}>
              {isSubmitting ? 'Salvando...' : 'Salvar meta'}
            </Button>
            <Button type="button" variant="ghost" onClick={clear}>
              {editing ? 'Cancelar edição' : 'Limpar formulário'}
            </Button>
          </div>
        </form>
      </section>
      <details className="panel">
        <summary>Gerenciar indicadores</summary>
        <div className="indicator-list">
          {indicators.map((i) => (
            <div key={i.id}>
              <span>
                {i.name}{' '}
                <small>
                  {units[i.unit]} · {i.active ? 'Ativo' : 'Arquivado'}
                </small>
              </span>
              <Button variant="ghost" onClick={() => setEditingDefinition(i)}>
                Alterar indicador
              </Button>
            </div>
          ))}
        </div>
        {editingDefinition && (
          <form
            className="form-grid"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api('/api/indicators', {
                  method: 'PATCH',
                  body: JSON.stringify({
                    id: editingDefinition.id,
                    version: editingDefinition.version,
                    name: editingDefinition.name,
                    active: editingDefinition.active,
                  }),
                });
                setEditingDefinition(null);
                setReload((v) => v + 1);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <label>
              Nome do indicador
              <input
                required
                value={editingDefinition.name}
                onChange={(e) =>
                  setEditingDefinition({ ...editingDefinition, name: e.target.value })
                }
              />
            </label>
            <label>
              Estado
              <select
                value={String(editingDefinition.active)}
                onChange={(e) =>
                  setEditingDefinition({ ...editingDefinition, active: e.target.value === 'true' })
                }
              >
                <option value="true">Ativo</option>
                <option value="false">Arquivado</option>
              </select>
            </label>
            <Button>Salvar indicador</Button>
            <Button type="button" variant="ghost" onClick={() => setEditingDefinition(null)}>
              Cancelar
            </Button>
          </form>
        )}
      </details>
    </>
  );
}
