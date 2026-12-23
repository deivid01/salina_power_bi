import Decimal from 'decimal.js';
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export const salesGiveawaySection = 200;
/* Tipos de saída que o ABC de Vendas do Solidus soma: 0 é PDV, 4 é Venda Balcão e 5 é N.F. de
   Cliente, que inclui a NF-e emitida no caixa. Transferências entre lojas ficam fora. */
export const salesExitTypes = [0, 4, 5] as const;
type Value = Decimal.Value | null | undefined;
function decimal(v: Value) {
  return v == null ? null : new Decimal(v);
}
export function ratio(n: Value, d: Value, percent = true): string | null {
  const a = decimal(n),
    b = decimal(d);
  if (a === null || b === null || b.isZero()) return null;
  return a
    .div(b)
    .mul(percent ? 100 : 1)
    .toFixed(6);
}
export function grossMargin(revenue: Value, cogs: Value) {
  if (revenue == null || cogs == null) return null;
  return ratio(new Decimal(revenue).minus(cogs), revenue);
}
export function commercialIndicators(sales: string | null, replacementCost: string | null) {
  const profit =
    sales !== null && replacementCost !== null
      ? new Decimal(sales).minus(replacementCost).toString()
      : null;
  const margin = ratio(profit, sales);
  return {
    sales,
    replacementCost,
    profit,
    margin,
    markup: ratio(profit, replacementCost),
    markdown: margin,
  };
}
export function variation(current: Value, previous: Value) {
  if (current == null || previous == null || new Decimal(previous).isZero()) return null;
  return new Decimal(current).div(previous).minus(1).mul(100).toFixed(6);
}
export function sumComplete(values: Value[]): string | null {
  if (!values.length || values.some((v) => v == null)) return null;
  return values.reduce<Decimal>((s, v) => s.plus(v!), new Decimal(0)).toFixed(6);
}
export function purchaseBudget(input: {
  forecastCogs: Decimal.Value;
  desiredStock: Decimal.Value;
  openingStock: Decimal.Value;
  pendingReceipts: Decimal.Value;
  approved: Decimal.Value;
  used: Decimal.Value;
}) {
  const planned = new Decimal(input.forecastCogs)
    .plus(input.desiredStock)
    .minus(input.openingStock)
    .minus(input.pendingReceipts);
  return {
    planned: planned.toFixed(2),
    balance: new Decimal(input.approved).minus(input.used).toFixed(2),
    excess: Decimal.max(0, planned.minus(input.approved)).toFixed(2),
  };
}
export function allocateCents(total: string, weights: { storeId: number; weight: string }[]) {
  if (
    !weights.length ||
    new Set(weights.map((w) => w.storeId)).size !== weights.length ||
    weights.some((w) => new Decimal(w.weight).isNegative())
  )
    throw new Error('Rateio inválido');
  const sum = weights.reduce((s, w) => s.plus(w.weight), new Decimal(0));
  if (sum.isZero()) throw new Error('Rateio sem pesos');
  const cents = new Decimal(total).mul(100);
  if (!cents.isInteger() || cents.isNegative()) throw new Error('Valor inválido');
  const parts = weights.map((w) => {
    const raw = cents.mul(w.weight).div(sum);
    return { ...w, cents: raw.floor(), remainder: raw.minus(raw.floor()) };
  });
  let remaining = cents.minus(parts.reduce((s, p) => s.plus(p.cents), new Decimal(0))).toNumber();
  const ranked = [...parts].sort(
    (a, b) => b.remainder.comparedTo(a.remainder) || a.storeId - b.storeId,
  );
  for (const p of ranked) {
    if (remaining-- <= 0) break;
    p.cents = p.cents.plus(1);
  }
  return parts.map((p) => ({ storeId: p.storeId, amount: p.cents.div(100).toFixed(2) }));
}
