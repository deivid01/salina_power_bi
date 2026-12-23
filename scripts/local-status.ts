try {
  process.loadEnvFile();
} catch {}
const { db } = await import('../src/server/db');
try {
  const [users, qaUsers, sessions, expenses, targets, budgets, facts, coverage, stores, sections] =
    await Promise.all([
      db.user.count(),
      db.user.count({ where: { email: { endsWith: '@qa.salina.invalid' } } }),
      db.session.count(),
      db.expense.count(),
      db.target.count(),
      db.purchasePlan.count(),
      db.salesDaily.count(),
      db.syncCoverage.count(),
      db.store.count(),
      db.section.count(),
    ]);
  console.log(
    JSON.stringify({
      users,
      qaUsers,
      sessions,
      expenses,
      targets,
      budgets,
      facts,
      coverage,
      stores,
      sections,
    }),
  );
} finally {
  await db.$disconnect();
}
export {};
