'use client';

import { useEffect, useId, useState } from 'react';
import { Search } from 'lucide-react';
import { searchHierarchy, type HierarchyRow } from '@/domain/hierarchy';
import { salesGiveawaySection } from '@/domain/financial';
import { api } from './api';
import type { Me } from './types';
import { PanelTitle } from './ui/panel-title';

export type HierarchySelection = { section: string; group: string; subgroup: string };

const placeOf = (row: HierarchyRow) => [row.section, row.group].filter(Boolean).join(' › ');
const selectionOf = (row: HierarchyRow): HierarchySelection => ({
  section: String(row.sectionId),
  group: String(row.groupId),
  subgroup: row.subgroupId === null ? '' : String(row.subgroupId),
});

export function HierarchyFilter({
  me,
  value,
  onChange,
}: {
  me: Me;
  value: HierarchySelection;
  onChange: (value: HierarchySelection) => void;
}) {
  const [rows, setRows] = useState<HierarchyRow[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    const stop = new AbortController();
    api<HierarchyRow[]>('/api/vertical/hierarchy', { signal: stop.signal })
      .then(setRows)
      .catch((failure: Error) => {
        if (!stop.signal.aborted) setError(failure.message);
      });
    return () => stop.abort();
  }, []);
  const groups = rows.filter(
    (row) => row.subgroupId === null && String(row.sectionId) === value.section,
  );
  const subgroups = rows.filter(
    (row) =>
      row.subgroupId !== null &&
      String(row.sectionId) === value.section &&
      String(row.groupId) === value.group,
  );
  return (
    <section className="panel hierarchy-filter" aria-label="Filtro por seção, grupo e subgrupo">
      <PanelTitle title="Seção, grupo e subgrupo">
        Usa a classificação de produtos do ERP. Escolha seção, grupo e subgrupo em ordem, ou digite
        o nome em Localizar para ir direto. O filtro vale para toda a página.
      </PanelTitle>
      <div className="hierarchy-fields">
        <HierarchySearch rows={rows} onSelect={(row) => onChange(selectionOf(row))} />
        <label>
          Seção
          <select
            value={value.section}
            onChange={(event) => onChange({ section: event.target.value, group: '', subgroup: '' })}
          >
            <option value="">Todas</option>
            {me.sections
              .filter((row) => row.id > 0 && row.id !== salesGiveawaySection)
              .map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Grupo
          <select
            value={value.group}
            disabled={!value.section}
            onChange={(event) => onChange({ ...value, group: event.target.value, subgroup: '' })}
          >
            <option value="">{value.section ? 'Todos' : 'Escolha a seção'}</option>
            {groups.map((row) => (
              <option key={row.groupId} value={row.groupId}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Subgrupo
          <select
            value={value.subgroup}
            disabled={!value.group}
            onChange={(event) => onChange({ ...value, subgroup: event.target.value })}
          >
            <option value="">{value.group ? 'Todos' : 'Escolha o grupo'}</option>
            {subgroups.map((row) => (
              <option key={row.subgroupId} value={row.subgroupId!}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function HierarchySearch({
  rows,
  onSelect,
}: {
  rows: HierarchyRow[];
  onSelect: (row: HierarchyRow) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const found = searchHierarchy(rows, query);
  const visible = open && query.trim().length > 0;
  const choose = (row: HierarchyRow) => {
    onSelect(row);
    setQuery('');
    setOpen(false);
  };
  return (
    <div className="hierarchy-search">
      <label htmlFor={id}>Localizar</label>
      <span>
        <Search size={16} aria-hidden />
        <input
          id={id}
          type="search"
          role="combobox"
          autoComplete="off"
          maxLength={60}
          placeholder="Ex.: arroz 5kg"
          aria-expanded={visible}
          aria-controls={id + '-opcoes'}
          aria-activedescendant={visible && found[active] ? `${id}-${active}` : undefined}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false);
            if (!visible || !found.length) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const step = event.key === 'ArrowDown' ? 1 : -1;
              setActive((active + step + found.length) % found.length);
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              choose(found[active]);
            }
          }}
        />
      </span>
      {visible && (
        <ul id={id + '-opcoes'} role="listbox" aria-label="Grupos e subgrupos encontrados">
          {found.map((row, index) => (
            <li
              key={`${row.sectionId}.${row.groupId}.${row.subgroupId}`}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === active}
              // O clique precisa acontecer antes de o campo perder o foco.
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(row)}
            >
              <strong>{row.name}</strong>
              <small>
                {row.subgroupId === null ? 'Grupo' : 'Subgrupo'} em {placeOf(row)}
              </small>
            </li>
          ))}
          {!found.length && (
            <li className="hierarchy-empty" role="option" aria-selected={false} aria-disabled>
              Nenhum grupo ou subgrupo com esse nome.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
