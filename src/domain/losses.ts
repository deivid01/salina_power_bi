import Decimal from 'decimal.js';
import { ratio } from './financial';

export const visibleLossCodes = [3, 16, 17, 19, 20, 22, 24, 26, 28, 33, 43, 44] as const;
export const invisibleLossCode = 994;
export const lossSourceVersion = 'solidus-ajuste-v1';

export function lossRate(signedReplacementCost: string | null, sales: string | null) {
  const amount =
    signedReplacementCost === null ? null : new Decimal(signedReplacementCost).abs().toString();
  return {
    amount,
    rate: sales === null || new Decimal(sales).lte(0) ? null : ratio(amount, sales),
  };
}
