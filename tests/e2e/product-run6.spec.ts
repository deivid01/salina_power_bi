import { test, expect } from '@playwright/test';
import { authenticate, visit, capture } from './helpers';
import { db } from '../../src/server/db';
import { randomUUID } from 'node:crypto';
test.afterAll(async () => {
  await db.$disconnect();
});
test('meta operacional aceita 31,5%, troca dezembro por novembro e permite excluir', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  await visit(page, 'metas', 'month=2096-12&store=5');
  const name = 'Taxa QA ' + randomUUID();
  const form = page.locator('form.form-grid').first();
  let id: string | undefined;
  try {
    await form.getByLabel('Indicador', { exact: true }).fill(name);
    await form.getByLabel('Unidade da meta').selectOption('percentage');
    await form.getByLabel('Valor da meta').fill('31,5');
    await expect(form.getByLabel('Realizado manual')).toHaveCount(0);
    await expect(form.getByLabel('Fonte da medição')).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: 'Apuração' })).toHaveCount(0);
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/api/targets') && r.request().method() === 'POST',
    );
    await form.getByRole('button', { name: 'Salvar meta' }).click();
    const target = await (await response).json();
    expect(target.value).toBe('31.5');
    id = target.id;
    expect(target.storeId).toBe(5);
    expect(target.month).toBe('2096-12');
    await db.target.update({
      where: { id },
      data: { manualValue: '30.2', evidenceNote: 'Registro de medição legado de QA' },
    });
    await expect(page.getByRole('cell', { name: '31,5 %', exact: true })).toBeVisible();
    await page
      .getByRole('row')
      .filter({ hasText: name })
      .getByRole('button', { name: 'Editar', exact: true })
      .click();
    await form.getByLabel('Valor da meta').fill('32,5');
    await form.getByLabel('Competência').fill('2096-11');
    await form.getByRole('button', { name: 'Salvar meta' }).click();
    await expect(page).toHaveURL(/month=2096-11/);
    await expect(page.getByRole('cell', { name: '32,5 %', exact: true })).toBeVisible();
    const moved = await db.target.findUniqueOrThrow({ where: { id } });
    expect(moved.month).toBe('2096-11');
    expect(moved.version).toBe(target.version + 1);
    expect(moved.manualValue?.toString()).toBe('30.2');
    await expect(page.getByLabel('Filtros de metas')).toHaveCount(1);
    await page.getByRole('button', { name: 'Voltar ao mês atual' }).click();
    await expect(page.getByRole('cell', { name, exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Pesquisar metas' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await page.getByRole('button', { name: 'Pesquisar metas' }).click();
    await page.getByLabel('Mês da pesquisa').fill('2096-12');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(page).toHaveURL(/month=2096-12/);
    await expect(page.getByRole('cell', { name, exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Pesquisar metas' }).click();
    await page.getByLabel('Mês da pesquisa').fill('2096-11');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(page.getByRole('cell', { name, exact: true })).toBeVisible();
    const store = page.getByLabel('Filtros de metas').getByLabel('Loja');
    await store.selectOption('3');
    await expect(page).toHaveURL(/store=3/);
    await expect(page.getByRole('cell', { name, exact: true })).toHaveCount(0);
    await store.selectOption('5');
    await expect(page.getByRole('cell', { name, exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('cell', { name: '32,5 %', exact: true })).toBeVisible();
    await capture(page, 'run6-meta-percentual', info.project.name);
    const remove = page
      .getByRole('row')
      .filter({ hasText: name })
      .getByRole('button', { name: 'Excluir' });
    page.once('dialog', (dialog) => dialog.dismiss());
    await remove.click();
    await expect(remove).toBeVisible();
    page.once('dialog', (dialog) => dialog.accept());
    await remove.click();
    await expect(page.getByText('Meta excluída.', { exact: true })).toBeVisible();
    await expect(remove).toHaveCount(0);
    expect(await db.target.findUnique({ where: { id } })).toBeNull();
    const audits = await db.audit.findMany({
      where: { entity: 'Target', entityId: id },
      orderBy: { createdAt: 'asc' },
    });
    expect(audits.map((entry) => entry.action)).toEqual(['create', 'update', 'delete']);
  } finally {
    if (id) await db.target.deleteMany({ where: { id } });
    await db.indicator.deleteMany({ where: { name } });
  }
});
test('referência oficial vira sugestão mediante confirmação e preserva meta', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  await visit(page, 'referencias');
  // As revisões se acumulam no banco de QA e podem tirar a original da primeira página.
  await page.getByLabel('Pesquisar indicador ou assunto').fill('perdas operacionais médias');
  const article = page.locator('.reference-entry').filter({
    has: page.getByRole('heading', { name: 'ABRAS · Perdas operacionais médias', exact: true }),
  });
  await expect(article).toContainText('2025');
  await expect(article.getByRole('link')).toHaveAttribute('href', /abras.com.br/);
  await article.getByRole('button', { name: 'Usar como sugestão de meta' }).click();
  const form = page.locator('form').filter({ has: page.getByLabel('Meta %') });
  await form.getByLabel('Competência').fill('2096-06');
  try {
    await form.locator('input[type=checkbox]').check();
    await form.getByRole('button', { name: /Adotar/ }).click();
    await expect(page.getByRole('status')).toContainText('Sugestão adotada');
    const row = await db.target.findFirstOrThrow({
      where: { month: '2096-06', kind: 'loss', storeId: 1 },
    });
    expect(row.value.toString()).toBe('1.82');
    expect(row.referenceId).not.toBeNull();
    await capture(page, 'run6-referencias', info.project.name);
    await visit(page, 'metas', 'start=2096-06-01&end=2096-06-30&store=1');
    await page
      .getByRole('row')
      .filter({ hasText: 'Perdas operacionais' })
      .getByRole('button', { name: 'Editar', exact: true })
      .click();
    await page.locator('.kpi-form').getByLabel('Valor da meta').fill('2');
    await page
      .locator('.kpi-form')
      .getByRole('button', { name: 'Salvar meta', exact: true })
      .click();
    await expect(page.getByRole('cell', { name: '2 %', exact: true })).toBeVisible();
    expect((await db.target.findUniqueOrThrow({ where: { id: row.id } })).referenceId).toBe(
      row.referenceId,
    );
  } finally {
    await db.target.deleteMany({ where: { month: '2096-06', kind: 'loss', storeId: 1 } });
  }
});
test('compras mantém cálculo simples e resultados decimais', async ({ page, context }, info) => {
  await authenticate(context);
  await visit(page, 'compras', 'start=2026-11-01&end=2026-11-04&store=1');
  await page.getByLabel('Custo unitário (R$)', { exact: true }).fill('7');
  await page.getByLabel('Preço de venda (R$)', { exact: true }).fill('9,49');
  await page.getByLabel('Quantidade vendida', { exact: true }).fill('1000');
  await expect(page.locator('.calculator-results')).toContainText('2.490,00');
  await capture(page, 'run7-compras-regressao', info.project.name);
});
test('sincronização mostra ação principal e configuração avançada progressiva', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  await visit(page, 'integracao');
  await expect(page.getByRole('heading', { name: 'Sincronização com Solidus' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Completar período', exact: true })).toBeHidden();
  await expect(page.getByText('Configurações avançadas', { exact: true })).toBeVisible();
  await capture(page, 'run6-sync-simples', info.project.name);
  await page.getByText('Configurações avançadas', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Completar período', exact: true })).toBeVisible();
  await expect(page.getByLabel('Data inicial do histórico', { exact: true })).toBeVisible();
  await capture(page, 'run6-sync-avancado', info.project.name);
});
