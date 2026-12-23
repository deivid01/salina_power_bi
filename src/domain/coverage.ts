export type CoverageRow = { date: string; storeId: number; completedAt: Date };
export function periodCoverage(start: string, end: string, stores: number[], rows: CoverageRow[]) {
  const covered = new Set(rows.map((r) => `${r.date}:${r.storeId}`));
  const missing: { date: string; storeId: number }[] = [];
  for (let d = Date.parse(start); d <= Date.parse(end); d += 86400000) {
    const date = new Date(d).toISOString().slice(0, 10);
    for (const storeId of stores)
      if (!covered.has(`${date}:${storeId}`)) missing.push({ date, storeId });
  }
  const times = rows.map((r) => r.completedAt.getTime());
  const oldestUpdate = times.length ? new Date(Math.min(...times)) : null;
  const lastUpdate = times.length ? new Date(Math.max(...times)) : null;
  const complete = stores.length > 0 && missing.length === 0;
  return {
    start,
    end,
    storeIds: stores,
    complete,
    missing,
    missingCount: missing.length,
    oldestUpdate,
    lastUpdate,
    lastCompleteExtraction: complete ? lastUpdate : null,
    stale:
      !oldestUpdate ||
      Date.now() - oldestUpdate.getTime() > 1800000 ||
      oldestUpdate.getTime() > Date.now() + 60000,
  };
}
