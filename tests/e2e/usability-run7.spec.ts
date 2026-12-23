import { test, expect } from '@playwright/test';
import { authenticate, visit, capture, selectStores } from './helpers';
import { db } from '../../src/server/db';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
test.afterAll(async () => {
  await db.$disconnect();
});
test('run7: filtros múltiplos, remoção, histórico, recarga e retorno pelo ranking', async ({
  page,
  context,
}, info) => {
  await authenticate(context, 'diretoria');
  await visit(page, 'dashboard', 'start=2026-11-01&end=2026-11-04&section=1');
  for (const id of [1, 3]) {
    await selectStores(page, [id]);
    await expect(page.locator('.store-item')).toHaveCount(1);
    await expect(page).toHaveURL(new RegExp('store=' + id));
  }
  await selectStores(page, [1, 4]);
  await expect(page.locator('.store-item')).toHaveCount(2);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Lojas', exact: true })).toContainText(
    'Loja 1, Loja 4',
  );
  await page
    .locator('.store-item')
    .filter({ has: page.getByText('Loja 1', { exact: true }) })
    .click();
  await expect(page.locator('.store-item')).toHaveCount(1);
  await page.locator('.store-item').click();
  await expect(page.locator('.store-item')).toHaveCount(2);
  await page.getByRole('button', { name: 'Lojas', exact: true }).click();
  await page
    .locator('.store-filter-options')
    .getByRole('checkbox', { name: /^Loja 4 ·/ })
    .uncheck();
  await expect(page).toHaveURL(/store=1(?:&|$)/);
  await page.goBack();
  await expect(page).toHaveURL(/store=1%2C4/);
  await page.goForward();
  await expect(page).toHaveURL(/store=1(?:&|$)/);
  await page.getByRole('button', { name: 'Limpar seleção de lojas' }).click();
  await expect(page.locator('.store-item')).toHaveCount(4);
  await page.getByRole('button', { name: 'Lojas', exact: true }).click();
  await expect(page.locator('.store-filter-options input:checked')).toHaveCount(4);
  await page
    .locator('.store-filter-options')
    .getByRole('checkbox', { name: /^Loja 3 ·/ })
    .uncheck();
  await expect(page.locator('.store-item')).toHaveCount(3);
  await expect(page).toHaveURL(/store=1%2C4%2C5/);
  await page.getByRole('button', { name: 'Limpar seleção de lojas' }).click();
  await expect(page.locator('.store-item')).toHaveCount(4);
  await expect(page.getByLabel('Data inicial')).toHaveValue('2026-11-01');
  await expect(page.getByLabel('Data final')).toHaveValue('2026-11-04');
  await expect(
    page.getByLabel('Filtros globais').getByRole('combobox', { name: 'Seção', exact: true }),
  ).toHaveValue('1');
  await selectStores(page, [1, 4]);
  if (info.project.name === '390x844')
    await page.getByRole('button', { name: 'Abrir navegação' }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'Metas da operação' }).click();
  await expect(page).toHaveURL(/store=1%2C4/);
  await expect(page).toHaveURL(/section=1/);
  await capture(page, 'run7-filtros', info.project.name);
  if (info.project.name === '390x844')
    await page.getByRole('button', { name: 'Abrir navegação' }).click();
  await page.getByRole('link', { name: 'Salina Supermercados', exact: true }).click();
  await expect(page).toHaveURL(/dashboard\?.*store=1%2C4/);
  await expect(page).toHaveURL(/section=1/);
});
test('run7: metas operacionais têm combobox vazio, teclado e unidade independente persistida', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  const name = 'Índice run7 ' + randomUUID();
  let targetId: string | undefined;
  await visit(page, 'metas', 'start=2095-09-01&end=2095-09-30&store=3');
  const form = page.locator('.kpi-form'),
    input = form.getByRole('combobox', { name: 'Indicador', exact: true });
  try {
    await expect(input).toHaveValue('');
    await expect(form.getByLabel('Unidade da meta')).toHaveValue('');
    await form.getByRole('button', { name: 'Abrir sugestões de indicadores' }).click();
    await expect(form.getByRole('listbox')).toBeVisible();
    await input.fill('eficiencia');
    await expect(form.getByRole('option', { name: 'Eficiência operacional' })).toBeVisible();
    await input.press('ArrowDown');
    await input.press('Enter');
    await expect(input).toHaveValue('Eficiência operacional');
    for (const unit of ['currency', 'quantity', 'percentage']) {
      await form.getByLabel('Unidade da meta').selectOption(unit);
      await expect(form.getByLabel('Unidade da meta')).toHaveValue(unit);
    }
    await input.fill(name);
    await input.press('Escape');
    await expect(form.getByRole('listbox')).toHaveCount(0);
    await form.getByLabel('Valor da meta').fill('31,5');
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/api/targets') && r.request().method() === 'POST',
    );
    await form.getByRole('button', { name: 'Salvar meta', exact: true }).click();
    const target = await (await response).json();
    targetId = target.id;
    expect(target.unit).toBe('percentage');
    await expect(page.getByRole('row').filter({ hasText: name })).toContainText('31,5 %');
    await page
      .getByRole('row')
      .filter({ hasText: name })
      .getByRole('button', { name: 'Editar', exact: true })
      .click();
    await expect(form.getByLabel('Valor da meta')).toHaveValue('31.5');
    await form.getByLabel('Unidade da meta').selectOption('quantity');
    await form.getByRole('button', { name: 'Salvar meta', exact: true }).click();
    await expect(page.getByRole('row').filter({ hasText: name })).toContainText('unidades');
    await page.reload();
    await expect(page.getByRole('row').filter({ hasText: name })).toContainText('unidades');
    await capture(page, 'run7-metas-operacionais', info.project.name);
  } finally {
    if (targetId) await db.target.deleteMany({ where: { id: targetId } });
    await db.indicator.deleteMany({ where: { name } });
  }
});
test('run7: sugestões contextuais preservam valor próprio e distinguem FLVO', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  await visit(page, 'metas');
  const form = page.locator('.kpi-form'),
    input = form.getByRole('combobox', { name: 'Indicador', exact: true });
  await input.fill('lucro liquido');
  await form.getByLabel('Unidade da meta').selectOption('percentage');
  await form.getByLabel('Valor da meta').fill('5');
  await expect(page.locator('.contextual-references')).toContainText('2,9');
  await expect(page.locator('.contextual-references')).toContainText('Média histórica');
  await expect(form.getByLabel('Valor da meta')).toHaveValue('5');
  await page.locator('.contextual-references summary').click();
  await expect(page.locator('.contextual-references')).toContainText('413');
  await capture(page, 'run7-sugestao-liquida', info.project.name);
  page.once('dialog', (dialog) => dialog.accept());
  await page
    .locator('.contextual-references')
    .getByRole('button', { name: 'Usar valor como sugestão' })
    .click();
  await expect(form.getByLabel('Valor da meta')).toHaveValue('2,9');
  await input.fill('quebras hortifruti');
  await expect(page.locator('.contextual-references')).toContainText('5,04');
  await expect(page.locator('.contextual-references')).toContainText('Referência contextual');
  await expect(page.locator('.contextual-references').getByRole('button')).toHaveCount(0);
  await form.getByRole('button', { name: 'Limpar formulário' }).click();
  await expect(page.locator('.contextual-references')).toHaveCount(0);
});
test('run7: catálogo pesquisável por tema, organização, ano e metodologia', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  await visit(page, 'referencias');
  const search = page.getByLabel('Pesquisar indicador ou assunto');
  for (const [q, expected] of [
    ['lucro liquido', '2,9'],
    ['hortifruti', 'FLVO'],
    ['perdas', 'Perdas'],
    ['APAS', 'APAS'],
  ]) {
    await search.fill(q);
    await expect(page.locator('.reference-entry').first()).toContainText(expected);
  }
  await search.fill('lucro liquido');
  await expect(page.locator('.reference-entry')).toHaveCount(1);
  await page.locator('.reference-entry summary').click();
  await expect(page.locator('.reference-entry')).toContainText('413');
  await expect(page.locator('.reference-entry a')).toHaveAttribute(
    'href',
    'https://superhiper.abras.com.br/pdf/313.pdf',
  );
  await capture(page, 'run7-biblioteca', info.project.name);
  await page.getByLabel('Ano de referência', { exact: true }).fill('2025');
  await expect(page.getByText('Nenhuma referência encontrada para esta pesquisa.')).toBeVisible();
  await page.getByLabel('Ano de referência', { exact: true }).fill('');
  await search.fill('XYZinexistente999');
  await expect(page.getByText('Nenhuma referência encontrada para esta pesquisa.')).toBeVisible();
});
test('run7: cálculo manual exato e alterações independentes sem formulário antigo', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  await visit(page, 'compras');
  await expect(page.getByLabel('Reserva mínima R$')).toHaveCount(0);
  await expect(page.getByText('Orçamento de estoque por competência', { exact: true })).toHaveCount(
    0,
  );
  await page.getByLabel('Produto', { exact: true }).fill('Produto X');
  await page.getByLabel('Custo unitário (R$)', { exact: true }).fill('7');
  await page.getByLabel('Preço de venda (R$)', { exact: true }).fill('9,49');
  await page.getByLabel('Quantidade vendida', { exact: true }).fill('1000');
  const result = (label: string) =>
    page
      .locator('.calculator-results > div')
      .filter({ has: page.getByText(label, { exact: true }) });
  for (const [label, value] of [
    ['Receita de vendas', '9.490,00'],
    ['Custo estimado dos itens vendidos', '7.000,00'],
    ['Lucro bruto estimado', '2.490,00'],
    ['Margem bruta estimada', '26,24%'],
    ['Custo de reposição', '7.000,00'],
  ])
    await expect(result(label)).toContainText(value);
  await capture(page, 'run7-exemplo-compras', info.project.name);
  await page.getByLabel('Quantidade para repor', { exact: true }).fill('200');
  await expect(result('Custo de reposição')).toContainText('1.400,00');
  await expect(result('Lucro bruto estimado')).toContainText('2.490,00');
  await page.getByLabel('Custo unitário (R$)', { exact: true }).fill('8');
  await expect(result('Lucro bruto estimado')).toContainText('1.490,00');
  await page.getByLabel('Preço de venda (R$)', { exact: true }).fill('10');
  await expect(result('Receita de vendas')).toContainText('10.000,00');
  await capture(page, 'run7-compras', info.project.name);
  await page.getByLabel('Quantidade vendida', { exact: true }).fill('0');
  await expect(result('Margem bruta estimada')).toContainText('Sem receita');
  await page.getByRole('button', { name: 'Limpar cálculo' }).click();
  await expect(page.getByLabel('Custo unitário (R$)', { exact: true })).toHaveValue('');
});
test('run7: produto Oracle é pesquisável e troca de loja invalida custo anterior', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  await visit(page, 'compras', 'start=2026-11-01&end=2026-11-04&store=1');
  await page.getByLabel('Produto', { exact: true }).fill('00010528');
  await page.locator('.product-results button').first().click();
  await expect(page.locator('.product-source')).toContainText('Loja 1');
  await expect(page.getByLabel('Custo unitário (R$)', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: /Usar reposição estimada/ })).toBeDisabled();
  await page.getByRole('checkbox', { name: /Conferi que o custo de reposição/ }).check();
  await page.getByRole('button', { name: /Usar reposição estimada/ }).click();
  await expect(page.getByLabel('Custo unitário (R$)', { exact: true })).not.toHaveValue('');
  const response = page.waitForResponse(
    (r) =>
      r.url().includes('/api/products?product=') &&
      new URL(r.url()).searchParams.get('store') === '3',
  );
  await page
    .locator('.purchasing-calculator')
    .getByRole('combobox', { name: 'Loja', exact: true })
    .selectOption('3');
  expect((await response).status()).toBe(200);
  await expect(page.locator('.product-source')).toContainText('Loja 3');
  await expect(page.getByLabel('Custo unitário (R$)', { exact: true })).toHaveValue('');
  await capture(page, 'run7-produto-oracle', info.project.name);
});
test('run7: completar 1–9/11 enfileira 7/11, lê Oracle e retorna com filtros', async ({
  page,
  context,
}, info) => {
  await authenticate(context, 'diretoria');
  // Reproduz a lacuna real exclusivamente na cópia QA, para cada viewport.
  await db.$transaction([
    db.salesDaily.deleteMany({ where: { date: '2026-11-07' } }),
    db.syncCoverage.deleteMany({ where: { date: '2026-11-07' } }),
  ]);
  await visit(page, 'dashboard', 'start=2026-11-01&end=2026-11-09&store=1,4&section=1');
  await expect(page.locator('.callout')).toContainText('2 combinações');
  await page.getByRole('link', { name: 'Completar período', exact: true }).click();
  await expect(page).toHaveURL(/store=1%2C4|store=1,4/);
  await expect(page.locator('.sync-overview h2')).toHaveText('Cobertura incompleta');
  await page.getByText('Ver datas e lojas pendentes (2)', { exact: true }).click();
  await expect(page.locator('.sync-overview tbody')).toContainText('2026-11-07');
  const response = page.waitForResponse(
    (r) => r.url().endsWith('/api/integration') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Completar período', exact: true }).click();
  const job = await (await response).json();
  expect(job.batches).toHaveLength(1);
  expect(job.batches[0].storeIds).toEqual([1, 4]);
  expect(job.batches[0].startDate).toBe('2026-11-07');
  const worker = spawn(process.execPath, ['.next/standalone/worker.mjs', '--once'], {
    env: process.env,
    stdio: 'ignore',
  });
  const code = await new Promise((resolve) => worker.once('exit', resolve));
  expect(code).toBe(0);
  await expect(page.locator('.sync-overview h2')).toHaveText('Cobertura completa', {
    timeout: 30000,
  });
  expect(
    await db.syncCoverage.count({ where: { date: '2026-11-07', storeId: { in: [1, 4] } } }),
  ).toBe(2);
  await capture(page, 'run7-periodo-completo', info.project.name);
  await page.getByRole('link', { name: 'Voltar ao painel com estes filtros' }).click();
  await expect(
    page.getByLabel('Filtros globais').getByRole('combobox', { name: 'Seção', exact: true }),
  ).toHaveValue('1');
  await expect(page.locator('.metric.featured strong')).toContainText('R$');
});
