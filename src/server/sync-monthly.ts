import { Prisma } from '@/generated/prisma/client';
import { db } from './db';
import { readOracle } from './oracle';
import {
  monthlySourceVersions,
  monthsBetween,
  openingPartition,
  payableRole,
  productDailyCoverage,
  receiptMethod,
  receivableRole,
  type MonthlyDataset,
} from '@/domain/finance';
import { contiguousStart, networkCoverage } from '@/domain/monthly-sync';
import { dayCount, monthWindow, shiftDay } from '@/domain/sales-targets';
import { localDay } from '@/domain/sync-jobs';

type Tx = Prisma.TransactionClient;
type Extraction = { rowCount: number; save: (tx: Tx, completedAt: Date) => Promise<void> };
const chunk = 2000;
async function insert<T>(rows: T[], create: (rows: T[]) => Promise<unknown>) {
  for (let offset = 0; offset < rows.length; offset += chunk)
    await create(rows.slice(offset, offset + chunk));
}
async function cover(
  tx: Tx,
  dataset: MonthlyDataset,
  month: string,
  storeId: number,
  through: string,
  completedAt: Date,
) {
  const data = { through, completedAt, sourceVersion: monthlySourceVersions[dataset] };
  await tx.datasetCoverage.upsert({
    where: { dataset_month_storeId: { dataset, month, storeId } },
    create: { dataset, month, storeId, ...data },
    update: data,
  });
}

type StockRow = { SECTION_ID: number } & Record<string, string | number | null>;
type StockProductRow = {
  PRODUCT_ID: string;
  PRODUCT_NAME: string | null;
  UNIT: string | null;
  SECTION_ID: number;
  GROUP_ID: number;
  SUBGROUP_ID: number;
  QUANTITY_DAYS: string;
  VALUE_DAYS: string;
  CLOSING_QUANTITY: string;
  CLOSING_VALUE: string;
  LAST_SALE: string | null;
};
type SaleRow = {
  SALE_DATE: string | null;
  PRODUCT_ID: string | null;
  PRODUCT_NAME: string | null;
  UNIT: string | null;
  SECTION_ID: number;
  GROUP_ID: number;
  SUBGROUP_ID: number;
  COGS: string;
  REPLACEMENT_COST: string;
  SALES: string;
  SALES_WITHOUT_COST: string;
  QUANTITY: string;
};

type ProductSaleRow = {
  SALE_DATE: string;
  PRODUCT_ID: string;
  QUANTITY: string;
  SALES: string;
  REPLACEMENT_COST: string;
};
// O mês é lido em faixas curtas para manter cada consulta ao ERP pequena.
const saleSlice = 8;
async function productSales(storeId: number, start: string, end: string) {
  const rows: ProductSaleRow[] = [];
  for (let from = start; from <= end; from = shiftDay(from, saleSlice)) {
    const until = shiftDay(from, saleSlice - 1);
    rows.push(
      ...(await readOracle<ProductSaleRow>('salesByDayProduct', {
        storeId,
        fromDate: from,
        toDate: until > end ? end : until,
      })),
    );
  }
  return rows;
}
async function saveProductSales(
  tx: Tx,
  month: string,
  storeId: number,
  rows: ProductSaleRow[],
  through: string,
  completedAt: Date,
) {
  const window = monthWindow(month);
  await tx.productDaily.deleteMany({
    where: { storeId, date: { gte: window.start, lte: window.end } },
  });
  const size = 10000;
  for (let offset = 0; offset < rows.length; offset += size) {
    const part = rows.slice(offset, offset + size);
    await tx.$executeRaw`INSERT INTO "ProductDaily" ("storeId","date","productId","quantity","sales","replacementCost")
      SELECT ${storeId}::int,* FROM unnest(${part.map((row) => row.SALE_DATE)}::text[],
        ${part.map((row) => row.PRODUCT_ID)}::text[],${part.map((row) => row.QUANTITY)}::numeric[],
        ${part.map((row) => row.SALES)}::numeric[],${part.map((row) => row.REPLACEMENT_COST)}::numeric[])`;
  }
  const { dataset, sourceVersion } = productDailyCoverage;
  const data = { through, completedAt, sourceVersion };
  await tx.datasetCoverage.upsert({
    where: { dataset_month_storeId: { dataset, month, storeId } },
    create: { dataset, month, storeId, ...data },
    update: data,
  });
}

async function inventory(month: string, storeId: number): Promise<Extraction> {
  const window = monthWindow(month);
  const yesterday = shiftDay(localDay(), -1);
  const last = window.end > yesterday ? yesterday : window.end;
  const binds = { storeId, fromDate: window.start };
  if (last < window.start)
    return {
      rowCount: 0,
      save: async (tx, now) => {
        await saveProductSales(tx, month, storeId, [], last, now);
        await cover(tx, 'inventory', month, storeId, last, now);
      },
    };
  const pending = readOracle<SaleRow>('inventorySales', { ...binds, toDate: last });
  pending.catch(() => {});
  const stock = await readOracle<StockRow>('inventoryDays', binds);
  const column = (date: string) => date.slice(8);
  const filled = (date: string) => stock.some((row) => Number(row['V' + column(date)] ?? 0) !== 0);
  // O ERP grava o saldo na virada do dia; um dia sem saldo algum ainda não foi processado.
  let through = last;
  while (through >= window.start && !filled(through)) through = shiftDay(through, -1);
  const sales = await pending;
  if (through < window.start) {
    // Sem saldo no ERP: histórico inexistente, ou primeiro dia do mês ainda não processado.
    const value = month === localDay().slice(0, 7) ? through : '';
    return {
      rowCount: 0,
      save: async (tx, now) => {
        await tx.stockDaily.deleteMany({
          where: { storeId, date: { gte: window.start, lte: window.end } },
        });
        await tx.productMonth.deleteMany({ where: { month, storeId } });
        await saveProductSales(tx, month, storeId, [], value, now);
        await cover(tx, 'inventory', month, storeId, value, now);
      },
    };
  }
  const products = await readOracle<StockProductRow>('inventoryProducts', {
    ...binds,
    lastDay: Number(column(through)),
  });
  const groups = await readOracle<{
    SECTION_ID: number;
    GROUP_ID: number;
    SUBGROUP_ID: number;
    NAME: string | null;
  }>('productGroups');
  const daily = new Map<string, Prisma.StockDailyCreateManyInput>();
  const day = (date: string, sectionId: number) => {
    const key = date + ':' + sectionId;
    const existing = daily.get(key);
    if (existing) return existing;
    const created = {
      date,
      storeId,
      sectionId,
      stockValue: '0',
      negativeValue: '0',
      cogs: '0',
      salesWithoutCost: '0',
    };
    daily.set(key, created);
    return created;
  };
  for (const row of stock)
    for (let index = 0; index < dayCount(window.start, through); index++) {
      const date = shiftDay(window.start, index);
      const target = day(date, row.SECTION_ID);
      target.stockValue = String(row['V' + column(date)] ?? '0');
      target.negativeValue = String(row['N' + column(date)] ?? '0');
    }
  const facts = new Map<string, Prisma.ProductMonthCreateManyInput>();
  for (const row of products)
    facts.set(row.PRODUCT_ID, {
      month,
      storeId,
      productId: row.PRODUCT_ID,
      productName: row.PRODUCT_NAME ?? `Produto ${row.PRODUCT_ID}`,
      unit: row.UNIT,
      sectionId: row.SECTION_ID,
      groupId: row.GROUP_ID,
      subgroupId: row.SUBGROUP_ID,
      stockQuantityDays: row.QUANTITY_DAYS,
      stockValueDays: row.VALUE_DAYS,
      closingQuantity: row.CLOSING_QUANTITY,
      closingValue: row.CLOSING_VALUE,
      soldQuantity: '0',
      cogs: '0',
      sales: '0',
      replacementCost: '0',
      lastSale: row.LAST_SALE,
    });
  // Quando o saldo termina antes das vendas, o total por produto incluiria dias sem estoque.
  const rows =
    through === last
      ? sales
      : await readOracle<SaleRow>('inventorySales', { ...binds, toDate: through });
  for (const row of rows) {
    if (row.SALE_DATE) {
      const target = day(row.SALE_DATE, row.SECTION_ID);
      target.cogs = row.COGS;
      target.salesWithoutCost = row.SALES_WITHOUT_COST;
    } else if (row.PRODUCT_ID) {
      const target = facts.get(row.PRODUCT_ID) ?? {
        month,
        storeId,
        productId: row.PRODUCT_ID,
        productName: row.PRODUCT_NAME ?? `Produto ${row.PRODUCT_ID}`,
        unit: row.UNIT,
        sectionId: row.SECTION_ID,
        groupId: row.GROUP_ID,
        subgroupId: row.SUBGROUP_ID,
        stockQuantityDays: '0',
        stockValueDays: '0',
        closingQuantity: '0',
        closingValue: '0',
        soldQuantity: '0',
        cogs: '0',
        sales: '0',
        replacementCost: '0',
        lastSale: null,
      };
      Object.assign(target, {
        soldQuantity: row.QUANTITY,
        cogs: row.COGS,
        sales: row.SALES,
        replacementCost: row.REPLACEMENT_COST,
      });
      facts.set(row.PRODUCT_ID, target);
    }
  }
  const detail = await productSales(storeId, window.start, through);
  return {
    rowCount: daily.size + facts.size + detail.length,
    save: async (tx, now) => {
      await tx.stockDaily.deleteMany({
        where: { storeId, date: { gte: window.start, lte: window.end } },
      });
      await tx.productMonth.deleteMany({ where: { month, storeId } });
      await insert([...daily.values()], (data) => tx.stockDaily.createMany({ data }));
      await insert([...facts.values()], (data) => tx.productMonth.createMany({ data }));
      await tx.productGroup.deleteMany();
      await tx.productGroup.createMany({
        data: groups.map((row) => ({
          sectionId: row.SECTION_ID,
          groupId: row.GROUP_ID,
          subgroupId: row.SUBGROUP_ID,
          name: row.NAME ?? `Grupo ${row.GROUP_ID}`,
        })),
        skipDuplicates: true,
      });
      await saveProductSales(tx, month, storeId, detail, through, now);
      await cover(tx, 'inventory', month, storeId, through, now);
    },
  };
}

type TitleRow = {
  STORE_ID: number;
  CATEGORY_ID: number | null;
  ENTRY_DATE: string;
  DUE_DATE: string | null;
  SETTLED_DATE: string | null;
  AMOUNT: string;
  TITLES: number;
};
type PayableRow = TitleRow & {
  SUPPLIER_ID: number;
  SUPPLIER_NAME: string | null;
  SUBCATEGORY_ID: number | null;
};
type ReceivableRow = TitleRow & { ENTITY_ID: number | null; BRAND: string | null };
const day = (value: string) => new Date(value + 'T00:00:00Z');
function title(row: TitleRow, month: string) {
  // Baixas anteriores à entrada não geram saldo.
  const settled =
    row.SETTLED_DATE && row.SETTLED_DATE < row.ENTRY_DATE ? row.ENTRY_DATE : row.SETTLED_DATE;
  return {
    month,
    storeId: row.STORE_ID,
    entryDate: day(row.ENTRY_DATE),
    dueDate: day(row.DUE_DATE ?? row.ENTRY_DATE),
    settledDate: settled ? day(settled) : null,
    amount: row.AMOUNT,
    titles: row.TITLES,
  };
}
async function titles(month: string, binds: Record<string, string>) {
  const opening = month === openingPartition;
  const payables = await readOracle<PayableRow>(opening ? 'payablesOpening' : 'payables', binds);
  const receivables = await readOracle<ReceivableRow>(
    opening ? 'receivablesOpening' : 'receivables',
    binds,
  );
  return [
    ...payables.map((row) => ({
      ...title(row, month),
      kind: 'payable',
      role: payableRole(row.CATEGORY_ID, row.SUBCATEGORY_ID),
      supplierId: row.SUPPLIER_ID,
      supplierName: row.SUPPLIER_NAME,
      method: null,
    })),
    ...receivables
      .map((row) => ({
        ...title(row, month),
        kind: 'receivable',
        role: receivableRole(row.ENTITY_ID, row.CATEGORY_ID),
        supplierId: null,
        supplierName: null,
        method: receiptMethod(row.ENTITY_ID, row.BRAND),
      }))
      .filter((row) => row.role !== 'other'),
  ];
}
async function finance(months: string[]): Promise<Extraction> {
  const today = localDay();
  const facts: Awaited<ReturnType<typeof titles>> = [];
  for (const month of months) {
    const window = monthWindow(month);
    facts.push(...(await titles(month, { fromDate: window.start, toDate: window.end })));
  }
  const coverage = await db.datasetCoverage.findMany({
    where: { dataset: 'finance', sourceVersion: monthlySourceVersions.finance },
  });
  const opening = coverage.find((row) => row.month === openingPartition)?.through ?? null;
  const first = contiguousStart(
    [...months, ...coverage.map((row) => row.month)],
    today.slice(0, 7),
  );
  const start = first ? `${first}-01` : opening;
  const reload =
    start && (!opening || start < opening || months.includes(opening.slice(0, 7))) ? start : null;
  if (reload) facts.push(...(await titles(openingPartition, { fromDate: reload })));
  return {
    rowCount: facts.length,
    save: async (tx, now) => {
      await tx.financeTitle.deleteMany({
        where: { month: { in: [...months, ...(reload ? [openingPartition] : [])] } },
      });
      await insert(facts, (data) => tx.financeTitle.createMany({ data }));
      for (const month of months) {
        const end = monthWindow(month).end;
        await cover(tx, 'finance', month, networkCoverage, end > today ? today : end, now);
      }
      if (reload) await cover(tx, 'finance', openingPartition, networkCoverage, reload, now);
    },
  };
}

async function accounting(months: string[]): Promise<Extraction> {
  const today = localDay();
  const facts: Prisma.AccountBalanceCreateManyInput[] = [];
  const available = new Set<string>();
  for (const month of months) {
    const rows = await readOracle<{
      CODE: string;
      NAME: string | null;
      ACCOUNT_LEVEL: number;
      OPENING: string | null;
      DEBIT: string | null;
      CREDIT: string | null;
      CLOSING: string | null;
    }>('accounting', { accountingMonth: month.replace('-', '') });
    if (rows.length) available.add(month);
    facts.push(
      ...rows.map((row) => ({
        month,
        code: row.CODE,
        name: row.NAME ?? row.CODE,
        level: row.ACCOUNT_LEVEL,
        opening: row.OPENING ?? '0',
        debit: row.DEBIT ?? '0',
        credit: row.CREDIT ?? '0',
        closing: row.CLOSING ?? '0',
      })),
    );
  }
  return {
    rowCount: facts.length,
    save: async (tx, now) => {
      await tx.accountBalance.deleteMany({ where: { month: { in: months } } });
      await insert(facts, (data) => tx.accountBalance.createMany({ data }));
      for (const month of months) {
        const end = monthWindow(month).end;
        const through = !available.has(month) ? '' : end > today ? today : end;
        await cover(tx, 'accounting', month, networkCoverage, through, now);
      }
    },
  };
}

export async function synchronizeMonthly(
  dataset: MonthlyDataset,
  input: { start: string; end: string; storeIds: number[] },
  runId: string,
  actorId: string,
  progress?: (units: number) => Promise<void>,
  batchId?: string,
) {
  const months = monthsBetween(input.start, input.end);
  let rowCount = 0;
  let units = 0;
  // Cada loja e mês é substituído em transação própria, junto com sua cobertura.
  const save = async (extraction: Extraction) => {
    await db.$transaction((tx) => extraction.save(tx, new Date()), { timeout: 60000 });
    rowCount += extraction.rowCount;
    if (progress) await progress(++units);
  };
  if (dataset === 'inventory')
    for (const month of months)
      for (const storeId of input.storeIds) await save(await inventory(month, storeId));
  else await save(await (dataset === 'finance' ? finance : accounting)(months));
  await db.$transaction(
    async (tx) => {
      const now = new Date();
      await tx.syncRun.update({
        where: { id: runId },
        data: { status: 'success', rowCount, finishedAt: now },
      });
      if (batchId)
        await tx.syncBatch.update({
          where: { id: batchId },
          data: { status: 'success', runId, finishedAt: now, errorCode: null },
        });
      await tx.audit.create({
        data: {
          actorId,
          action: 'synchronize',
          entity: 'SyncRun',
          entityId: runId,
          after: {
            dataset,
            months,
            stores: input.storeIds,
            sourceVersion: monthlySourceVersions[dataset],
            rowCount,
          },
        },
      });
    },
    { timeout: 15000 },
  );
  return { id: runId, status: 'success', rowCount };
}
