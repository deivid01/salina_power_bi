'use client';
import { useOptimistic, useState, useTransition } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Store } from './types';
export function StoreFilter({
  stores,
  value,
  onChange,
}: {
  stores: Store[];
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [optimistic, setOptimistic] = useOptimistic(value);
  const [, startTransition] = useTransition();
  const selected = optimistic ? optimistic.split(',').map(Number) : stores.map((s) => s.id);
  function change(next: string) {
    startTransition(() => {
      setOptimistic(next);
      onChange(next);
    });
  }
  return (
    <div
      className="store-filter"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <span id="store-filter-label">Lojas</span>
      <button
        type="button"
        className="store-filter-trigger"
        aria-labelledby="store-filter-label"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {optimistic ? selected.map((id) => `Loja ${id}`).join(', ') : 'Todas as lojas'}{' '}
        <ChevronDown size={17} aria-hidden />
      </button>
      {open && (
        <fieldset className="store-filter-options">
          <legend className="sr-only">Selecionar lojas para comparar</legend>
          <button type="button" onClick={() => change('')}>
            Todas as lojas
          </button>
          {stores.map((store) => (
            <div className="store-filter-row" key={store.id}>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={selected.includes(store.id)}
                  onChange={() => {
                    const next = selected.includes(store.id)
                      ? selected.filter((id) => id !== store.id)
                      : [...selected, store.id];
                    change(
                      next.length === stores.length ? '' : next.sort((a, b) => a - b).join(','),
                    );
                  }}
                />
                Loja {store.id} · {store.name.replace(/^SM SALINA /, '')}
              </label>
              <button
                type="button"
                aria-label={`Somente Loja ${store.id}`}
                onClick={() => change(String(store.id))}
              >
                Somente
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setOpen(false)}>
            Concluir seleção
          </button>
        </fieldset>
      )}
      <button
        type="button"
        className="clear-store-filter"
        onClick={() => {
          change('');
          setOpen(false);
        }}
      >
        Limpar seleção de lojas
      </button>
    </div>
  );
}
