'use client';
import { useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { normalizeName } from '@/domain/indicators';
import type { Indicator } from './kpi-panel';
export function IndicatorCombobox({
  value,
  indicators,
  onChange,
  onSelect,
  disabled,
}: {
  value: string;
  indicators: Indicator[];
  onChange: (value: string) => void;
  onSelect: (indicator: Indicator) => void;
  disabled?: boolean;
}) {
  const id = useId(),
    input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false),
    [active, setActive] = useState(0);
  const matches = indicators.filter(
    (i) => i.active && normalizeName(i.name).includes(normalizeName(value)),
  );
  function select(indicator: Indicator) {
    onSelect(indicator);
    setOpen(false);
    input.current?.focus();
  }
  return (
    <div
      className="indicator-combobox"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <label htmlFor={id}>Indicador</label>
      <div className="combobox-input">
        <input
          id={id}
          ref={input}
          role="combobox"
          aria-expanded={open}
          aria-controls={id + '-list'}
          aria-autocomplete="list"
          aria-activedescendant={open && matches[active] ? `${id}-${active}` : undefined}
          required
          disabled={disabled}
          value={value}
          placeholder="Digite ou selecione um indicador"
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setOpen(true);
              setActive((n) =>
                matches.length
                  ? !open
                    ? e.key === 'ArrowDown'
                      ? 0
                      : matches.length - 1
                    : (n + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
                  : 0,
              );
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              setOpen(false);
            }
            if (e.key === 'Enter' && open && matches[active]) {
              e.preventDefault();
              select(matches[active]);
            }
          }}
        />
        <button
          type="button"
          aria-label="Abrir sugestões de indicadores"
          disabled={disabled}
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            setActive(0);
            input.current?.focus();
          }}
        >
          <ChevronDown size={18} aria-hidden />
        </button>
      </div>
      {open && (
        <ul
          id={id + '-list'}
          role="listbox"
          className="combobox-options"
          aria-label="Indicadores existentes"
        >
          {matches.map((indicator, index) => (
            <li
              id={`${id}-${index}`}
              key={indicator.id}
              role="option"
              aria-selected={active === index}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => select(indicator)}
            >
              {indicator.name}
            </li>
          ))}
          {!matches.length && (
            <li role="presentation">Novo indicador: {value || 'digite um nome'}</li>
          )}
        </ul>
      )}
    </div>
  );
}
