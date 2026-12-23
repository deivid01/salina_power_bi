import { z } from 'zod';
import { networkStores } from './access';

// A URL mantém o parâmetro legado `store`; listas usam IDs separados por vírgula.
export function storeIds(value: string | null) {
  if (!value) return undefined;
  const ids = value.split(',').map((id) => z.coerce.number().int().parse(id));
  return z
    .array(z.number().refine((id) => networkStores.includes(id as 1)))
    .min(1)
    .max(4)
    .refine((list) => new Set(list).size === list.length)
    .parse(ids)
    .sort((a, b) => a - b);
}
export function validStoreFilter(value: string | null, allowed: number[] = [...networkStores]) {
  const ids = [
    ...new Set(
      (value ?? '')
        .split(',')
        .filter((id) => /^\d+$/.test(id))
        .map(Number),
    ),
  ]
    .filter((id) => allowed.includes(id))
    .sort((a, b) => a - b);
  return ids.length === allowed.length ? '' : ids.join(',');
}
export const singleStore = (value: string) => (value && !value.includes(',') ? value : '');
