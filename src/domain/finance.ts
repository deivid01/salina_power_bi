import Decimal from 'decimal.js';
import { ratio } from './financial';
import { dayCount, monthWindow, shiftDay } from './sales-targets';

type Value = string | null;
const both = (a: Value, b: Value, apply: (a: Decimal, b: Decimal) => Decimal) =>
  a === null || b === null ? null : apply(new Decimal(a), new Decimal(b)).toFixed(6);

export const plus = (a: Value, b: Value) => both(a, b, (x, y) => x.plus(y));
export const minus = (a: Value, b: Value) => both(a, b, (x, y) => x.minus(y));

// Prazo médio: saldo médio ÷ fluxo do período × dias. Saldo ou fluxo não positivo não tem leitura em dias.
export function averagePeriod(averageBalance: Value, flow: Value, days: number): Value {
  if (averageBalance === null || flow === null || days <= 0) return null;
  const balance = new Decimal(averageBalance);
  const total = new Decimal(flow);
  if (total.lte(0) || balance.isNegative()) return null;
  return balance.div(total).mul(days).toFixed(6);
}

export function turnover(cogs: Value, averageStock: Value): Value {
  if (cogs === null || averageStock === null || new Decimal(averageStock).lte(0)) return null;
  return ratio(cogs, averageStock, false);
}

export const cycles = (stock: Value, receipt: Value, payment: Value) => {
  const operating = plus(stock, receipt);
  return { operating, financial: minus(operating, payment) };
};

export type BalanceSheet = {
  currentAssets: Value;
  inventories: Value;
  cash: Value;
  longTermReceivables: Value;
  currentLiabilities: Value;
  nonCurrentLiabilities: Value;
};
export function liquidity(sheet: BalanceSheet) {
  const liabilities = plus(sheet.currentLiabilities, sheet.nonCurrentLiabilities);
  return {
    current: ratio(sheet.currentAssets, sheet.currentLiabilities, false),
    quick: ratio(minus(sheet.currentAssets, sheet.inventories), sheet.currentLiabilities, false),
    immediate: ratio(sheet.cash, sheet.currentLiabilities, false),
    general: ratio(plus(sheet.currentAssets, sheet.longTermReceivables), liabilities, false),
    workingCapital: minus(sheet.currentAssets, sheet.currentLiabilities),
  };
}

export type Change = {
  absolute: Value;
  percentage: Value;
  index: Value;
  points: Value;
  reason: string | null;
};
export function horizontalChange(base: Value, comparison: Value, percentageUnit = false): Change {
  const absolute = minus(comparison, base);
  if (absolute === null)
    return { absolute, percentage: null, index: null, points: null, reason: 'Sem dados' };
  if (percentageUnit)
    return { absolute: null, percentage: null, index: null, points: absolute, reason: null };
  const start = new Decimal(base!);
  if (start.lte(0))
    return {
      absolute,
      percentage: null,
      index: null,
      points: null,
      reason: start.isZero() ? 'Base zero' : 'Base negativa',
    };
  const relation = new Decimal(comparison!).div(start).mul(100);
  return {
    absolute,
    percentage: relation.minus(100).toFixed(6),
    index: relation.toFixed(6),
    points: null,
    reason: null,
  };
}

export type AbcThresholds = { a: number; b: number };
export const defaultAbc: AbcThresholds = { a: 80, b: 95 };
export type AbcClass = 'A' | 'B' | 'C';

// O item recebe a classe da faixa em que começa: acumulado anterior < A, < B ou o restante.
// Assim, o item que cruza o limite fica na classe superior; empates são ordenados pelo identificador.
export function classifyAbc<T extends { id: string; sales: string }>(
  items: T[],
  thresholds: AbcThresholds = defaultAbc,
) {
  const total = items.reduce((sum, item) => sum.plus(item.sales), new Decimal(0));
  const sorted = items
    .map((item) => ({ item, sales: new Decimal(item.sales) }))
    .sort(
      (x, y) =>
        y.sales.comparedTo(x.sales) || (x.item.id < y.item.id ? -1 : x.item.id > y.item.id ? 1 : 0),
    );
  let accumulated = new Decimal(0);
  const rows = sorted.map(({ item, sales }) => {
    const before = total.gt(0) ? accumulated.div(total).mul(100) : null;
    accumulated = accumulated.plus(sales);
    const eligible = before !== null && sales.gt(0);
    const abc: AbcClass =
      eligible && before.lt(thresholds.a) ? 'A' : eligible && before.lt(thresholds.b) ? 'B' : 'C';
    return {
      ...item,
      share: total.gt(0) ? ratio(item.sales, total.toString()) : null,
      cumulative: total.gt(0) ? ratio(accumulated.toString(), total.toString()) : null,
      abc,
    };
  });
  return { total: total.toFixed(6), rows };
}

export function monthsBetween(start: string, end: string) {
  const months: string[] = [];
  for (let month = start.slice(0, 7); month <= end.slice(0, 7);) {
    months.push(month);
    month = shiftDay(monthWindow(month).end, 1).slice(0, 7);
  }
  return months;
}
export function shiftMonth(month: string, count: number) {
  const [year, value] = month.split('-').map(Number);
  const index = year * 12 + value - 1 + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}
export const wholeMonths = (start: string, end: string) =>
  start.endsWith('-01') && end === monthWindow(end.slice(0, 7)).end;

// Estoque e títulos são apurados pelo fechamento do dia; o dia corrente ainda não fechou.
export function closedPeriod(start: string, end: string, today: string) {
  const last = shiftDay(today, -1);
  const until = end > last ? last : end;
  return until < start ? null : { start, end: until, days: dayCount(start, until) };
}

/* Mercadorias e matéria-prima. Imobilizado (50), consumo (11), comodato (106) e demais seções
   administrativas não são estoque para venda; o conjunto concilia com a conta 1.1.5. */
export const merchandiseSections: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 102];

/* Compras de mercadorias: fornecedores à vista, a prazo e produto rural. Guias, Funrural, frete e
   acordos comerciais ficam fora do prazo de pagamento. */
const merchandiseSubcategories = [198, 199, 202];
export const payableRole = (category: number | null, subcategory: number | null) =>
  category === 100 && merchandiseSubcategories.includes(subcategory ?? -1)
    ? 'merchandise'
    : 'other';

const saleEntities = [2, 3, 4, 5, 6, 7, 9, 15, 16, 17, 18, 19, 28, 36, 55];
// Boletos substituem convênios já faturados: compõem o saldo, mas não repetem a venda no fluxo.
const billingEntities = [8, 24, 25, 37, 38, 41, 53, 54];
export function receivableRole(entity: number | null, category: number | null) {
  if (entity === 20) return 'supplier_return';
  if (category !== 1) return 'other';
  if (saleEntities.includes(entity ?? -1)) return 'sale';
  return billingEntities.includes(entity ?? -1) ? 'billing' : 'other';
}
export function receiptMethod(entity: number | null, brand: string | null) {
  const name = (brand ?? '').toUpperCase();
  if (/\bPIX\b/.test(name)) return 'PIX';
  if (
    [5, 7, 9, 28].includes(entity ?? -1) &&
    (entity === 9 || /VOUCHER|ALIMENT|REFEI|BENEF|TICKET|ACCREDITO/.test(name))
  )
    return 'Vale-alimentação e refeição';
  if (entity === 6 || entity === 19) return 'Cartão de crédito';
  if (entity === 7 || entity === 5) return 'Cartão de débito';
  if (entity === 28) return 'Carteira digital';
  if ([2, 3, 36].includes(entity ?? -1)) return 'Cheque';
  if ([4, 15, 16, 17, 18, 55].includes(entity ?? -1)) return 'Convênios e vales';
  if (billingEntities.includes(entity ?? -1)) return 'Boleto de cliente';
  return 'Outros';
}

export const monthlyDatasets = ['inventory', 'finance', 'accounting'] as const;
export type MonthlyDataset = (typeof monthlyDatasets)[number];
export const isMonthly = (dataset: string): dataset is MonthlyDataset =>
  (monthlyDatasets as readonly string[]).includes(dataset);
export const monthlySourceVersions: Record<MonthlyDataset, string> = {
  inventory: 'solidus-produto-mensal-v2',
  finance: 'solidus-fluxo-nf-v1',
  accounting: 'solidus-saldo-contabil-v1',
};
// Vendas por dia e produto, gravadas na mesma transação do estoque do mês.
export const productDailyCoverage = {
  dataset: 'productDaily',
  sourceVersion: 'solidus-abc-produto-dia-v2',
} as const;
// Títulos em aberto no início da janela, anteriores ao primeiro mês extraído.
export const openingPartition = 'anterior';

/* Saldos negativos no ERP reduzem o estoque médio. A partir de 5%
   do estoque, informa o prazo de estocagem sem eles. */
export function negativeStockEffect(
  stock: string,
  negativeStock: string,
  cogs: string,
  days: number,
) {
  const amount = new Decimal(negativeStock).abs();
  const positive = new Decimal(stock).plus(amount);
  if (positive.lte(0) || amount.div(positive).lt(0.05)) return null;
  return {
    amount: amount.toFixed(6),
    share: ratio(amount.toString(), positive.toString()),
    stockDays: averagePeriod(positive.toFixed(6), cogs, days),
  };
}

/* Separa o período em meses inteiros, já somados por produto, e trechos lidos dia a dia.
   Exemplo: 15/10 a 30/11 usa 15 a 31/10 por dia e novembro inteiro. */
export function monthParts(period: { start: string; end: string }) {
  const full: string[] = [];
  const partial: { month: string; start: string; end: string }[] = [];
  for (const month of monthsBetween(period.start, period.end)) {
    const window = monthWindow(month);
    const start = period.start > window.start ? period.start : window.start;
    const end = period.end < window.end ? period.end : window.end;
    if (start === window.start && end === window.end) full.push(month);
    else partial.push({ month, start, end });
  }
  return { full, partial };
}

export type CycleSegment = {
  key: 'stock' | 'receipt' | 'payment' | 'own' | 'slack';
  from: number;
  to: number;
};
/* Leitura do ciclo em duas faixas com o mesmo início e o mesmo fim: o caminho da mercadoria até o
   dinheiro entrar e quem paga por esse tempo. A diferença entre recebimento e pagamento completa
   a faixa mais curta. */
export function cycleTimeline(values: {
  stockDays: string | null;
  operating: string | null;
  paymentDays: string | null;
}) {
  if (values.stockDays === null || values.operating === null || values.paymentDays === null)
    return null;
  const [sale, receipt, payment] = [values.stockDays, values.operating, values.paymentDays].map(
    Number,
  );
  if (sale < 0 || receipt < sale || payment < 0) return null;
  const end = Math.max(receipt, payment);
  if (end <= 0) return null;
  const segments = (rows: CycleSegment[]) => rows.filter((row) => row.to > row.from);
  return {
    end,
    path: segments([
      { key: 'stock', from: 0, to: sale },
      { key: 'receipt', from: sale, to: receipt },
      { key: 'slack', from: receipt, to: end },
    ]),
    funding: segments([
      { key: 'payment', from: 0, to: payment },
      { key: 'own', from: payment, to: end },
    ]),
    events: [
      { key: 'purchase' as const, day: 0 },
      { key: 'sale' as const, day: sale },
      { key: 'receipt' as const, day: receipt },
      { key: 'payment' as const, day: payment },
    ].sort((a, b) => a.day - b.day),
  };
}
