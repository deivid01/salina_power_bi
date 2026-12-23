import { test, expect } from '@playwright/test';
import { authenticate, visit } from './helpers';
import { db } from '../../src/server/db';
import { createHash } from 'node:crypto';

test.afterAll(async () => {
  await db.$disconnect();
});
test('detalhar loja preserva a seção selecionada', async ({ page, context }) => {
  await authenticate(context, 'diretoria');
  await visit(page, 'dashboard', 'start=2026-11-01&end=2026-11-04&section=1');
  await page.locator('.store-item').first().click();
  await expect(page).toHaveURL(/section=1/);
});
test('nova meta respeita a loja filtrada', async ({ page, context }) => {
  await authenticate(context, 'diretoria');
  await visit(page, 'metas', 'start=2098-03-01&end=2098-03-31&store=3');
  await expect(page.locator('form select[name="storeId"]')).toHaveValue('3');
  await page.getByRole('button', { name: 'Limpar formulário' }).click();
  await expect(page.locator('form select[name="storeId"]')).toHaveValue('3');
  await visit(page, 'compras', 'start=2098-03-01&end=2098-03-31&store=4');
  await expect(
    page.locator('.purchasing-calculator').getByRole('combobox', { name: 'Loja', exact: true }),
  ).toHaveValue('4');
  await visit(page, 'estoque', 'start=2098-03-01&end=2098-03-31&store=5');
  await expect(page.locator('form select')).toHaveValue('5');
});
test('expiração no servidor redireciona ao login durante uso', async ({ page, context }) => {
  await authenticate(context, 'visualizador');
  await visit(page, 'dashboard');
  const cookie = (await context.cookies()).find((c) => c.name === 'salina_session')!;
  const id = createHash('sha256').update(cookie.value).digest('hex');
  await db.session.update({ where: { id }, data: { expiresAt: new Date(0) } });
  await page.getByRole('button', { name: 'Recarregar painel' }).click();
  await expect(page).toHaveURL(/\/login/);
});
test('erro de estoque remove resultado da consulta anterior', async ({ page, context }) => {
  await authenticate(context, 'gerente_loja');
  await visit(page, 'estoque');
  await page.getByLabel('Código do produto').fill('00010528');
  await page.getByRole('button', { name: 'Consultar estoque', exact: true }).click();
  await expect(page.getByRole('cell', { name: '00010528', exact: true })).toBeVisible();
  await page.route('**/api/stock?**', (route) =>
    route.fulfill({ status: 503, json: { error: 'Fonte indisponível para o teste controlado.' } }),
  );
  await page.getByLabel('Código do produto').fill('00010529');
  await page.getByRole('button', { name: 'Consultar estoque', exact: true }).click();
  await expect(page.locator('.error-message[role="alert"]')).toContainText('Fonte indisponível');
  await expect(page.getByRole('cell', { name: '00010528', exact: true })).toHaveCount(0);
});
test('navegação móvel fecha com Escape e devolve foco ao botão', async ({
  page,
  context,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await authenticate(context, 'financeiro');
  await visit(page, 'dashboard');
  await page.getByRole('button', { name: 'Abrir navegação' }).click();
  await expect(page.locator('.sidebar')).toHaveClass(/is-open/);
  await page.keyboard.press('Escape');
  await expect(page.locator('.sidebar-scrim')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Abrir navegação' })).toBeFocused();
  await page.getByRole('button', { name: 'Abrir navegação' }).click();
  const links = page.locator('.sidebar a');
  await links.last().focus();
  await page.keyboard.press('Tab');
  await expect(links.first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(links.last()).toBeFocused();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.locator('.sidebar-scrim')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.sidebar')).toHaveAttribute('inert', '');
  await page.setViewportSize(info.project.use.viewport!);
});
