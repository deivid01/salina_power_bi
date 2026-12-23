import Decimal from 'decimal.js';
import { z } from 'zod';
const Exact = Decimal.clone({ precision: 64, rounding: Decimal.ROUND_HALF_UP });
const amount = z.string().regex(/^\d{1,14}(\.\d{1,6})?$/);
export const purchasingInput = z
  .object({
    unitCost: amount,
    sellingPrice: amount,
    soldQuantity: amount,
    replenishmentQuantity: amount,
  })
  .strict();
export function calculatePurchase(input: z.input<typeof purchasingInput>) {
  const data = purchasingInput.parse(input);
  const revenue = new Exact(data.sellingPrice).mul(data.soldQuantity);
  const cogs = new Exact(data.unitCost).mul(data.soldQuantity);
  const grossProfit = revenue.minus(cogs);
  return {
    revenue: revenue.toFixed(2),
    cogs: cogs.toFixed(2),
    grossProfit: grossProfit.toFixed(2),
    margin: revenue.isZero() ? null : grossProfit.div(revenue).mul(100).toFixed(2),
    replenishmentCost: new Exact(data.unitCost).mul(data.replenishmentQuantity).toFixed(2),
  };
}
