import { test, expect } from '@playwright/test';
import { authenticate } from './helpers';
import { db } from '../../src/server/db';

test.afterAll(async () => {
  await db.$disconnect();
});

test('Outubro de 2025 é consultado automaticamente e as vendas aparecem sem sair do painel', async ({
  page,
  context,
}, info) => {
  test.setTimeout(140000);
  await authenticate(context);
  const storeId = info.project.name === '1920x1080' ? 1 : info.project.name === '1366x768' ? 3 : 4;
  const range = { start: '2025-10-01', end: '2025-10-31', storeIds: [storeId], commercial: true };
  const where = {
    storeId,
    date: { gte: range.start, lte: range.end },
    commercialVersion: 'solidus-abc-pdv-balcao-nf-v2',
  };
  const cached = await db.syncCoverage.count({ where });
  const start = Date.now();
  const scheduled =
    cached < 31
      ? page.waitForResponse(
          (response) =>
            response.url().endsWith('/api/coverage') && response.request().method() === 'POST',
        )
      : null;
  await page.goto('/dashboard?start=2025-10-01&end=2025-10-31&store=' + storeId);
  if (scheduled) {
    const response = await scheduled;
    expect(response.status()).toBe(202);
    const first = await response.json();
    const duplicate = await context.request.post('/api/coverage', {
      headers: { Origin: process.env.QA_BASE_URL || 'http://127.0.0.1:3002' },
      data: { ranges: [range] },
    });
    expect(duplicate.status()).toBe(202);
    expect((await duplicate.json()).jobs[0].id).toBe(first.jobs[0].id);
  }
  await expect(page.locator('.sales-lead dd')).toHaveText(/R\$/, { timeout: 110000 });
  await expect(page).toHaveURL(new RegExp('start=2025-10-01.*store=' + storeId));
  expect(await db.syncCoverage.count({ where })).toBe(31);
  info.annotations.push({
    type: 'extração',
    description: (cached < 31 ? 'Oracle' : 'cache') + ' · ' + (Date.now() - start) + ' ms',
  });
});
