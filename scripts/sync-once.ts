try {
  process.loadEnvFile();
} catch {}
const { synchronize } = await import('../src/server/sync');
const { db } = await import('../src/server/db');
const { closeOracle } = await import('../src/server/oracle');
try {
  const [start, end] = process.argv.slice(2);
  if (!start || !end) throw new Error('Informe início e fim no formato YYYY-MM-DD.');
  console.log(await synchronize({ start, end, storeIds: [1, 3, 4, 5] }, 'local-cli'));
} finally {
  await db.$disconnect();
  await closeOracle();
}
export {};
