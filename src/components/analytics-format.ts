import Decimal from 'decimal.js';
import { brl } from './api';

export type Unit = 'currency' | 'percentage' | 'ratio' | 'days' | 'quantity' | 'points';
type Value = string | null | undefined;
const fixed = (value: string, digits: number, minimum = digits) =>
  // Somar zero elimina o sinal de um negativo arredondado para zero.
  (Number(new Decimal(value).toFixed(digits)) + 0).toLocaleString('pt-BR', {
    minimumFractionDigits: minimum,
    maximumFractionDigits: digits,
  });
export const dayValue = (value: Value) =>
  value == null
    ? 'Indefinido'
    : `${fixed(value, 1)} ${Math.abs(Number(value)) === 1 ? 'dia' : 'dias'}`;
export const ratioValue = (value: Value) => (value == null ? 'Indefinido' : fixed(value, 2));
export const quantityValue = (value: Value) =>
  value == null ? 'Indisponível' : fixed(value, 3, 0);
export const pointValue = (value: Value) =>
  value == null ? 'Indefinido' : `${fixed(value, 2)} p.p.`;
export function formatUnit(unit: Unit, value: Value) {
  switch (unit) {
    case 'currency':
      return brl(value);
    case 'percentage':
      return value == null ? 'Indisponível' : `${fixed(value, 2)}%`;
    case 'days':
      return dayValue(value);
    case 'ratio':
      return ratioValue(value);
    case 'points':
      return pointValue(value);
    default:
      return quantityValue(value);
  }
}
export function signed(unit: Unit, value: Value) {
  const small = unit === 'ratio' && value != null && Math.abs(Number(value)) < 0.01;
  const text = small ? fixed(value, 3) : formatUnit(unit, value);
  return value != null && Number(value) > 0 ? `+${text}` : text;
}
const monthNames = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];
export const monthLabel = (month: string) =>
  `${monthNames[Number(month.slice(5, 7)) - 1]}/${month.slice(2, 4)}`;
