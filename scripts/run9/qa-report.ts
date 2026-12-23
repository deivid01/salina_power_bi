import { readFile } from 'node:fs/promises';
import { assertLocalQaDatabase } from '../qa-environment';

process.loadEnvFile();
process.env.DATABASE_URL = (
  JSON.parse(await readFile('.local/qa-run3.json', 'utf8')) as { databaseUrl: string }
).databaseUrl;
assertLocalQaDatabase();
const { cycleReport } = await import('../../src/server/cycle');
const { liquidityReport } = await import('../../src/server/liquidity');
const { horizontalReport } = await import('../../src/server/horizontal');
const { turnoverReport, turnoverScope } = await import('../../src/server/turnover');
const { verticalReport, verticalScope } = await import('../../src/server/vertical');
const { db } = await import('../../src/server/db');
const storeIds = [1, 3, 4, 5];
const [start = '2026-11-01', end = '2026-11-30'] = process.argv.slice(2);
const actor = {
  id: 'qa',
  name: 'qa',
  username: 'qa',
  email: null,
  role: 'diretoria',
  storeIds,
  sensitive: true,
};
const params = (extra = {}) => new URLSearchParams({ start, end, ...extra });
const turnover = await turnoverScope(actor, params());
const vertical = await verticalScope(actor, params());
const products = await verticalScope(actor, params({ view: 'products' }));
const reports = {
  ciclo: () => cycleReport({ start, end, storeIds }),
  giro: () => turnoverReport(turnover),
  liquidez: () => liquidityReport({}),
  horizontal: () =>
    horizontalReport({
      base: { start: '2026-10-01', end: '2026-10-31' },
      comparison: { start, end },
      storeIds,
      sectionId: 0,
    }),
  vertical: () => verticalReport(vertical),
  'vertical por produto': () => verticalReport(products),
};
const rounds = 5;
const summary: Record<string, unknown> = {};
for (const [name, run] of Object.entries(reports)) {
  summary[name] = await run();
  const times: number[] = [];
  for (let i = 0; i < rounds; i++) {
    const started = performance.now();
    await run();
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  console.log(
    `${name}: mediana ${Math.round(times[Math.floor(rounds / 2)])} ms, máximo ${Math.round(times.at(-1)!)} ms`,
  );
}
if (process.argv.includes('--json')) console.log(JSON.stringify(summary, null, 1));
else {
  const { ciclo, giro, liquidez, horizontal, vertical } = summary as {
    [K in keyof typeof reports]: Awaited<ReturnType<(typeof reports)[K]>>;
  };
  console.log(ciclo.period, ciclo.network, ciclo.accounting, ciclo.methods);
  console.table(
    ciclo.months.map((m) => ({ mes: m.start, ...m.measures })),
    ['mes', 'stockDays', 'receiptDays', 'paymentDays', 'financial', 'stock'],
  );
  console.log(giro.network, giro.closing, giro.closingDay, giro.total, giro.detail);
  console.table(giro.sections, ['sectionId', 'turnover', 'stockDays', 'stock', 'closing', 'cogs']);
  console.table(giro.products.slice(0, 4), [
    'productName',
    'closingQuantity',
    'averageQuantity',
    'soldQuantity',
    'turnover',
    'lastSale',
  ]);
  console.log(liquidez.selected, liquidez.compared, liquidez.missing, liquidez.current?.titles);
  console.table(liquidez.months, ['month', 'status', 'current', 'quick', 'immediate', 'general']);
  console.table(horizontal.indicators, [
    'key',
    'base',
    'comparison',
    'absolute',
    'percentage',
    'points',
    'reason',
  ]);
  console.log(horizontal.missing);
  console.table(vertical.rows, ['name', 'sales', 'share', 'cumulative', 'abc', 'profitShare']);
  console.table(vertical.statement?.lines, ['name', 'value', 'share']);
}
await db.$disconnect();
