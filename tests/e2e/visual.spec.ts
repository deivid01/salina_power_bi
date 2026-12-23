import { test, expect } from '@playwright/test';
import { writeFile, mkdir } from 'node:fs/promises';
import { authenticate, capture, visit } from './helpers';

test('páginas reais, gráfico, temas e limites da viewport', async ({ page, context }, info) => {
  const errors: string[] = [];
  const http: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) http.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  await page.goto('/login');
  await expect(page.getByLabel('Usuário', { exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await capture(page, 'login', info.project.name);
  const widths: Record<string, number> = {};
  for (const [role, modules] of [
    ['financeiro', ['dashboard', 'margens', 'compras', 'despesas', 'dre', 'estoque', 'metas']],
    ['administrador_ti', ['administracao', 'integracao', 'auditoria', 'referencias']],
  ] as const) {
    await authenticate(context, role);
    for (const pageModule of modules) {
      await visit(page, pageModule);
      if (pageModule === 'dashboard') await expect(page.locator('.sales-chart svg')).toBeVisible();
      if (pageModule === 'administracao')
        await expect(page.getByRole('cell', { name: 'QA financeiro', exact: true })).toBeVisible();
      await page.waitForLoadState('networkidle');
      widths[pageModule] = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      if (pageModule === 'despesas') {
        const metrics = (await page.locator('.form-panels .metric-row').boundingBox())!;
        const panel = (await page.locator('.form-panels .panel').first().boundingBox())!;
        expect(panel.y - metrics.y - metrics.height).toBeGreaterThanOrEqual(16);
      }
      await capture(page, pageModule, info.project.name);
    }
  }
  await authenticate(context, 'financeiro');
  await visit(page, 'dashboard');
  await page.getByRole('button', { name: 'Ativar tema escuro' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const contrast = await page.locator('.metric.featured strong').evaluate((element) => {
    const color = getComputedStyle(element).color;
    const background = getComputedStyle(element.closest('.metric')!).backgroundColor;
    const luminance = (rgb: string) => {
      const values = rgb
        .match(/\d+/g)!
        .slice(0, 3)
        .map(Number)
        .map((v) => {
          const c = v / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
      return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
    };
    const a = luminance(color),
      b = luminance(background);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  await expect(page.locator('.sales-chart svg path[stroke="#91b8ff"]').first()).toBeAttached();
  await capture(page, 'dashboard-dark', info.project.name);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Ativar tema claro' })).toBeVisible();
  await page.getByRole('button', { name: 'Ativar tema claro' }).click();
  const chartTop = (await page.locator('.chart-panel').boundingBox())!.y;
  const storesTop = (await page.locator('.stores-panel').boundingBox())!.y;
  if (info.project.name !== '390x844')
    expect(Math.abs(chartTop - storesTop)).toBeLessThanOrEqual(1);
  const folder = process.env.QA_ARTIFACTS_DIR || 'artifacts/qa-visual-run3';
  await mkdir(folder, { recursive: true });
  await writeFile(
    `${folder}/browser-${info.project.name}.json`,
    JSON.stringify({ errors, http, widths }, null, 2),
  );
  expect(errors).toEqual([]);
  expect(http).toEqual([]);
  for (const width of Object.values(widths)) expect(width).toBeLessThanOrEqual(1);
  await authenticate(context, 'diretoria');
  await visit(page, 'dashboard');
  await expect(page.locator('.store-item')).toHaveCount(4);
  await expect(page.locator('.sales-chart svg')).toBeVisible();
  await capture(page, 'dashboard-rede', info.project.name);
});
