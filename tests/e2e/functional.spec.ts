import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { authenticate, capture, qa, visit, selectStores } from './helpers';
import { db } from '../../src/server/db';
import { loginErrors } from '../../src/domain/credentials';

const period = 'start=2098-03-01&end=2098-03-31&store=1';
test.afterAll(async () => {
  await db.$disconnect();
});

test('login inválido, login válido por teclado e logout', async ({ page, context }) => {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  const user = qa.users.find((u) => u.role === 'comprador')!;
  await page.getByLabel('Usuário', { exact: true }).fill(user.email);
  await page.getByLabel('Senha', { exact: true }).fill(randomBytes(20).toString('hex'));
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.locator('.error-message')).toHaveText(loginErrors.INVALID_LOGIN);
  await page.getByLabel('Senha', { exact: true }).fill(qa.password);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Mostrar senha' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByLabel('Filtros globais')).toBeVisible();
  const cookie = (await context.cookies()).find((c) => c.name === 'salina_session');
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe('Strict');
  await page.getByRole('button', { name: 'Sair da conta' }).click();
  await expect(page).toHaveURL(/\/login/);
  expect((await context.request.get('/api/me')).status()).toBe(401);
});

test('filtros das quatro lojas, seção, ordenação, busca e período sem dados', async ({
  page,
  context,
}, info) => {
  await authenticate(context, 'diretoria');
  await visit(page, 'dashboard');
  const filters = page.getByLabel('Filtros globais');
  for (const store of ['1', '3', '4', '5']) {
    const response = page.waitForResponse(
      (r) =>
        r.url().includes('/api/executive?') && new URL(r.url()).searchParams.get('store') === store,
    );
    await selectStores(page, [Number(store)]);
    const data = await (await response).json();
    expect(data.stores.map((s: { id: number }) => s.id)).toEqual([Number(store)]);
    await expect(page.locator('.metric.featured strong')).toContainText('R$');
  }
  await filters.getByLabel(/^Seção/).selectOption('1');
  await expect(page).toHaveURL(/section=1/);
  await expect(page.getByRole('cell', { name: 'MERCEARIA', exact: true })).toBeVisible();
  await page.getByLabel('Pesquisar seção').fill('mérc');
  await expect(page.getByRole('cell', { name: 'MERCEARIA', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Vendas PDV', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: /Vendas PDV/ })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await capture(page, 'dashboard-filtrado', info.project.name);
  if (info.project.name === '390x844')
    await page.getByRole('button', { name: 'Abrir navegação' }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'Metas da operação' }).click();
  await expect(page).toHaveURL(/store=5.*section=1/);
  await visit(page, 'dashboard', 'start=2026-09-01&end=2026-09-02');
  await expect(page.locator('.metric.featured strong')).toHaveText('Cobertura incompleta');
  await expect(page.locator('.callout')).toContainText('sem leitura concluída');
  await expect(page.locator('.chart-empty')).toBeVisible();
  await expect(page.locator('.data-status')).toBeVisible();
  await capture(page, 'dashboard-sem-dados', info.project.name);
  await filters.getByLabel(/^Período/).selectOption('previous');
  await expect(filters.getByLabel('Data inicial')).toHaveValue('2026-10-01');
  await expect(filters.getByLabel('Data final')).toHaveValue('2026-10-31');
  await filters.getByLabel(/^Período/).selectOption('today');
  const now = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(
    new Date(),
  );
  await expect(filters.getByLabel('Data inicial')).toHaveValue(now);
});

test('meta criada, editada, persistida e descarte de formulário', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  await visit(page, 'metas', period);
  const form = page.locator('form.form-grid').first();
  const created: string[] = [];
  try {
    await form.getByLabel('Indicador', { exact: true }).fill('Vendas PDV');
    await form.getByLabel('Unidade da meta').selectOption('currency');
    await form.getByLabel('Indicador', { exact: true }).press('Escape');
    await form.getByLabel('Valor da meta').fill('1000.25');
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/api/targets') && r.request().method() === 'POST',
    );
    await form.getByRole('button', { name: 'Salvar meta' }).click();
    created.push((await (await response).json()).id);
    await expect(page.getByRole('cell', { name: /1\.000,25/ })).toBeVisible();
    await page.getByRole('button', { name: 'Editar', exact: true }).click();
    await form.getByLabel('Valor da meta').fill('1100.50');
    await form.getByRole('button', { name: 'Salvar meta' }).click();
    await expect(page.getByRole('cell', { name: /1\.100,50/ })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('cell', { name: /1\.100,50/ })).toBeVisible();
    await form.getByLabel('Valor da meta').fill('999');
    await form.getByRole('button', { name: 'Limpar formulário' }).click();
    await expect(form.getByLabel('Valor da meta')).toHaveValue('');
    await capture(page, 'meta-salva', info.project.name);
  } finally {
    await db.target.deleteMany({ where: { id: { in: created } } });
  }
});

test('despesa: edição natural, pagamento alternado, persistência e exclusão lógica', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  await visit(page, 'despesas', period);
  const form = page.locator('form.form-grid').first();
  const ids: string[] = [];
  try {
    const description = form.getByLabel('Descrição', { exact: true });
    await description.pressSequentially('QA operação com espaço');
    await description.press('Home');
    await description.pressSequentially('Texto ');
    await description.press('End');
    await description.press('Backspace');
    await description.pressSequentially('o');
    await expect(description).toHaveValue('Texto QA operação com espaço');
    await description.selectText();
    await description.fill('QA EQUIPAMENTO TESTE com acentuação');
    await form.getByLabel('Centro de custo').fill('QA RUN3');
    await form.getByLabel(/^Categoria/).selectOption('Outras despesas');
    await form.getByLabel('Valor (R$)', { exact: true }).fill('500.25');
    const status = form.getByLabel(/^Pagamento/);
    for (let i = 0; i < 2; i++) {
      await status.selectOption('paid');
      await expect(form.getByLabel('Data do pagamento')).toBeVisible();
      await form.getByLabel('Data do pagamento').fill('2098-03-02');
      await status.selectOption('pending');
      await expect(form.getByLabel('Data do pagamento')).toHaveCount(0);
    }
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/api/expenses') && r.request().method() === 'POST',
    );
    await form.getByRole('button', { name: 'Salvar despesa' }).click();
    const row = await (await response).json();
    ids.push(row.id);
    expect(row.paymentDate).toBeNull();
    await expect(
      page.locator('.expense-list').getByRole('cell', { name: 'Pendente', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Editar', exact: true }).click();
    await status.selectOption('paid');
    await form.getByLabel('Data do pagamento').fill('2098-03-02');
    await form.getByLabel('Valor (R$)', { exact: true }).fill('600.50');
    await form.getByRole('button', { name: 'Salvar despesa' }).click();
    await expect(
      page.locator('.expense-list').getByRole('cell', { name: 'Pago', exact: true }),
    ).toBeVisible();
    await page.getByLabel('Pesquisar descrição').fill('teste');
    await expect(
      page
        .locator('.expense-list')
        .getByRole('cell', { name: 'QA EQUIPAMENTO TESTE com acentuação' }),
    ).toBeVisible();
    await page.reload();
    await expect(page.locator('.expense-list').getByRole('cell', { name: /600,50/ })).toBeVisible();
    await capture(page, 'despesa-paga', info.project.name);
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Excluir', exact: true }).click();
    await expect(
      page
        .locator('.expense-list')
        .getByRole('cell', { name: 'QA EQUIPAMENTO TESTE com acentuação' }),
    ).toHaveCount(0);
    expect(
      (await db.expense.findUniqueOrThrow({ where: { id: row.id } })).deletedAt,
    ).not.toBeNull();
    await description.fill('Rascunho com espaço');
    page.once('dialog', (d) => d.dismiss());
    await page.getByLabel('Filtros globais').getByLabel('Data inicial').fill('2098-04-01');
    await expect(description).toHaveValue('Rascunho com espaço');
    await form.getByRole('button', { name: 'Descartar alterações' }).click();
    await expect(description).toHaveValue('');
  } finally {
    await db.expense.deleteMany({ where: { id: { in: ids } } });
  }
});

test('calculadora altera reposição independentemente do lucro estimado', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  await visit(page, 'compras', period);
  await page.getByLabel('Custo unitário (R$)', { exact: true }).fill('7');
  await page.getByLabel('Preço de venda (R$)', { exact: true }).fill('9,49');
  await page.getByLabel('Quantidade vendida', { exact: true }).fill('1000');
  await page.getByLabel('Quantidade para repor', { exact: true }).fill('200');
  await expect(page.locator('.calculator-results')).toContainText('2.490,00');
  await expect(page.locator('.calculator-results')).toContainText('1.400,00');
  await capture(page, 'run7-reposicao-independente', info.project.name);
});

test('estoque real e exportações baixadas pelo navegador', async ({ page, context }, info) => {
  await authenticate(context, 'gerente_loja');
  await visit(page, 'estoque');
  await page.getByLabel('Código do produto').fill('00010528');
  await page.getByRole('button', { name: 'Consultar estoque', exact: true }).click();
  await expect(page.getByRole('cell', { name: '00010528', exact: true })).toBeVisible();
  await expect(page.locator('.source-note').first()).toContainText('Consultado em');
  await capture(page, 'estoque-real', info.project.name);
  await page.getByLabel('Código do produto').fill('99999999999999999999');
  await page.getByRole('button', { name: 'Consultar estoque', exact: true }).click();
  await expect(page.getByText('Produto não encontrado nesta loja.')).toBeVisible();
  await visit(page, 'dashboard', 'start=2026-11-01&end=2026-11-04&store=1');
  for (const name of ['CSV', 'Excel']) {
    const downloadEvent = page.waitForEvent('download');
    await page.getByRole('link', { name, exact: true }).click();
    const download = await downloadEvent;
    expect(await download.failure()).toBeNull();
    const file = await readFile((await download.path())!);
    if (name === 'CSV') {
      expect(file.toString('utf8')).toContain('Provisório');
      expect(file.toString('utf8')).toContain('INTERSOLID');
    } else {
      expect(file.subarray(0, 2).toString()).toBe('PK');
      // O diretório central contém os tamanhos mesmo quando o ZIP usa data descriptors.
      const xml: string[] = [];
      for (let i = 0; i < file.length - 46; i++) {
        if (file.readUInt32LE(i) !== 0x02014b50) continue;
        const method = file.readUInt16LE(i + 10),
          length = file.readUInt32LE(i + 20);
        const local = file.readUInt32LE(i + 42);
        const start = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28);
        const entry = file.subarray(start, start + length);
        if (length && [0, 8].includes(method))
          xml.push((method === 8 ? inflateRawSync(entry) : entry).toString('utf8'));
      }
      expect(xml.join('')).toContain('Provisório');
      expect(xml.join('')).toContain('INTERSOLID');
    }
  }
});

test('contas ativas de todos os perfis legados têm acesso completo às quatro lojas', async ({
  page,
  context,
}) => {
  for (const role of [
    'gerente_loja',
    'comprador',
    'visualizador',
    'diretoria',
    'financeiro',
    'administrador_ti',
  ]) {
    await authenticate(context, role);
    await visit(page, 'metas');
    await expect(page.getByRole('button', { name: 'Salvar meta' })).toBeVisible();
    expect((await context.request.get('/api/expenses?month=2098-03')).status()).toBe(200);
    expect((await context.request.get('/api/users')).status()).toBe(200);
    expect(
      (
        await context.request.get('/api/analytics?start=2026-11-01&end=2026-11-04&store=3')
      ).status(),
    ).toBe(200);
    await page.getByRole('button', { name: 'Lojas', exact: true }).click();
    await expect(page.locator('.store-filter-options input[type=checkbox]')).toHaveCount(4);
    await page.getByRole('button', { name: 'Concluir seleção' }).click();
  }
});
test('paginação de despesas exibe 25 registros por página sem paginação duplicada', async ({
  page,
  context,
}) => {
  await authenticate(context);
  const ids: string[] = [];
  try {
    for (let n = 0; n < 26; n++) {
      const row = await db.expense.create({
        data: {
          description: `QA paginação ${n}`,
          category: 'Outras despesas',
          costCenter: 'QA RUN3',
          storeId: 1,
          competence: '2098-04',
          dueDate: '2098-04-01',
          amount: '1.00',
          status: 'pending',
        },
      });
      ids.push(row.id);
    }
    await visit(page, 'despesas', 'start=2098-04-01&end=2098-04-30');
    await expect(page.locator('.expense-list tbody tr')).toHaveCount(25);
    await expect(page.getByRole('button', { name: 'Próxima', exact: true })).toHaveCount(1);
    await page.getByRole('button', { name: 'Próxima', exact: true }).click();
    await expect(page.locator('.expense-list tbody tr')).toHaveCount(1);
    await page.getByRole('button', { name: 'Anterior', exact: true }).click();
    await expect(page.locator('.expense-list tbody tr')).toHaveCount(25);
  } finally {
    await db.expense.deleteMany({ where: { id: { in: ids } } });
  }
});

test('administração: lojas, criação, desativação e reativação', async ({ page, context }, info) => {
  await authenticate(context, 'administrador_ti');
  await visit(page, 'administracao');
  const form = page.locator('form.form-grid').first();
  const email = `qa-${info.project.name}-${randomBytes(4).toString('hex')}`;
  let id: string | undefined;
  try {
    await form.getByLabel('Nome', { exact: true }).fill('QA Usuário temporário');
    await form.getByLabel('Nome de usuário', { exact: true }).fill(email);
    await form.getByLabel('Perfil').selectOption('comprador');
    await form.getByLabel('Senha padrão').fill(randomBytes(24).toString('base64url'));
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/api/users') && r.request().method() === 'POST',
    );
    await form.getByRole('button', { name: 'Cadastrar usuário' }).click();
    const user = await (await response).json();
    id = user.id;
    expect(user.storeIds).toEqual([1, 3, 4, 5]);
    expect(user.passwordHash).toBeUndefined();
    const row = page.getByRole('row').filter({ hasText: email });
    await row.getByRole('button', { name: 'Desativar' }).click();
    await page.getByRole('button', { name: 'Desativar conta' }).click();
    await expect(row.getByText('Inativo', { exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Ativar', exact: true }).click();
    await expect(row.getByText('Ativo', { exact: true })).toBeVisible();
    await capture(page, 'usuario-temporario', info.project.name);
  } finally {
    if (id) await db.user.delete({ where: { id } });
  }
});

test('carregamento, erro controlado, recuperação e indicadores pendentes', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/executive?**', async (route) => {
    await held;
    await route.fulfill({
      status: 503,
      json: { error: 'Dados indisponíveis no ensaio controlado.' },
    });
  });
  await page.goto('/dashboard?start=2026-11-01&end=2026-11-04');
  await expect(page.getByRole('status')).toContainText('Consultando resultados');
  await capture(page, 'carregamento-controlado', info.project.name);
  release();
  await expect(page.locator('.error-message')).toContainText('Dados indisponíveis');
  await capture(page, 'erro-controlado', info.project.name);
  await page.unroute('**/api/executive?**');
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.locator('.metric.featured strong')).toContainText('R$');
  await expect(page.getByText('Margem bruta', { exact: true })).toHaveCount(0);
  await visit(page, 'dre');
  await page.getByText('Componentes pendentes do resultado', { exact: true }).click();
  for (const name of ['Receita líquida', 'CMV', 'Lucro bruto', 'Resultado líquido gerencial'])
    await expect(
      page.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) }),
    ).toContainText('Indisponível');
});
