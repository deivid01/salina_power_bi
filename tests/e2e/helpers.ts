import { expect, type BrowserContext, type Page } from '@playwright/test';
import { readFile, mkdir } from 'node:fs/promises';
import { assertLocalQaDatabase } from '../../scripts/qa-environment';

assertLocalQaDatabase();
if (new URL(process.env.DATABASE_URL!).port !== '15433')
  throw new Error('E2E exige cluster exclusivo da run 3.');
export const qa = JSON.parse(await readFile('.local/qa.json', 'utf8')) as {
  password: string;
  users: { id: string; email: string; role: string }[];
};
export async function authenticate(context: BrowserContext, role = 'financeiro') {
  const path = `.local/qa-run3-auth-${role}.json`;
  try {
    const state = JSON.parse(await readFile(path, 'utf8'));
    await context.addCookies(state.cookies);
    if ((await context.request.get('/api/me')).status() === 200) return;
  } catch {}
  const user = qa.users.find((u) => u.role === role)!;
  const response = await context.request.post('/api/auth/login', {
    headers: { Origin: process.env.QA_BASE_URL || 'http://127.0.0.1:3002' },
    data: { username: user.email, password: qa.password },
  });
  expect(response.status()).toBe(200);
  await context.storageState({ path });
}
export async function visit(
  page: Page,
  module: string,
  params = 'start=2026-11-01&end=2026-11-04',
) {
  await page.goto(`/${module}?${params}`);
  if (
    ['dashboard', 'estoque', 'ciclo', 'giro', 'liquidez', 'horizontal', 'vertical'].includes(module)
  )
    await expect(page.getByLabel('Filtros e comparações')).toBeVisible();
  else if (module === 'metas') await expect(page.getByLabel('Filtros de metas')).toBeVisible();
  else if (!['integracao', 'administracao', 'auditoria', 'referencias'].includes(module))
    await expect(page.getByLabel('Filtros globais')).toBeVisible();
  else await expect(page.locator('.page-heading h1')).toBeVisible();
  await expect(page.locator('.loading')).toHaveCount(0);
  if (module === 'metas')
    await page.getByRole('link', { name: 'Metas operacionais', exact: true }).click();
}
export async function capture(page: Page, name: string, size: string) {
  const folder = process.env.QA_BASELINE
    ? '.local/qa-run3-before'
    : process.env.QA_ARTIFACTS_DIR || 'artifacts/qa-visual-run3';
  await mkdir(folder, { recursive: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${folder}/${name}-${size}.png`,
    fullPage: true,
    animations: 'disabled',
  });
}
export async function selectStores(page: Page, ids: number[]) {
  const trigger = page.getByRole('button', { name: 'Lojas', exact: true });
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
  const options = page.locator('.store-filter-options');
  if (!ids.length)
    await options.getByRole('button', { name: 'Todas as lojas', exact: true }).click();
  else await options.getByRole('button', { name: `Somente Loja ${ids[0]}`, exact: true }).click();
  for (const id of ids.slice(1))
    await options.getByRole('checkbox', { name: new RegExp(`^Loja ${id} ·`) }).check();
  await options.getByRole('button', { name: 'Concluir seleção' }).click();
}
