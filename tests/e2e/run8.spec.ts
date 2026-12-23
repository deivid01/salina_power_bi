import { test, expect } from '@playwright/test';
import { authenticate, capture } from './helpers';
import { localDay } from '../../src/domain/sync-jobs';
import { db } from '../../src/server/db';
import { brl, pct } from '../../src/components/api';

test.afterAll(async () => {
  await db.$disconnect();
});

test('Vendas de hoje, filtros aplicados sob demanda e comparação manual', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Vendas de hoje' })).toBeVisible();
  const clear = page.getByRole('button', { name: 'Limpar filtros', exact: true });
  await expect(clear).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Comparar períodos' })).toBeVisible();
  await expect(page.locator('.active-filters')).toContainText('Todas as lojas');
  await expect(page.getByText('Rede Salina', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Compromissos e compras', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Vendas acumuladas' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Filtrar resultados' }).click();
  const form = page.locator('.report-filter-form');
  await expect(form.getByLabel('Filtrar de')).toHaveValue(localDay());
  await form.getByLabel('Selecione a loja', { exact: true }).selectOption('5');
  await form.getByLabel('Filtrar de').fill('2026-11-01');
  await form.getByLabel('Até', { exact: true }).fill('2026-11-04');
  await form.getByLabel('Seção', { exact: true }).selectOption('5');
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Vendas de hoje' })).toBeVisible();
  await capture(page, 'filtros-vendas', info.project.name);
  await form.getByRole('button', { name: 'Realizar filtragem' }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Vendas no período' })).toBeVisible();
  await expect(page.locator('.active-filters')).toContainText('Loja 5');
  await expect(page.locator('.active-filters')).toContainText('HORTIFRUTI');
  await page.reload();
  await expect(page.locator('.active-filters')).toContainText('Loja 5');
  await page.getByRole('button', { name: 'Filtrar resultados' }).click();
  await expect(form.getByLabel('Selecione a loja', { exact: true })).toHaveValue('5');
  await form.getByLabel('Selecione a loja', { exact: true }).selectOption('4');
  await form.getByRole('button', { name: 'Realizar filtragem' }).click();
  await expect(page).toHaveURL(/store=4/);
  await page.goBack();
  await expect(page.locator('.active-filters')).toContainText('Loja 5');
  await page.getByRole('button', { name: 'Comparar lojas' }).click();
  for (const id of [1, 4]) await form.getByRole('checkbox', { name: 'Loja ' + id }).check();
  await form.getByRole('checkbox', { name: 'Loja 5' }).uncheck();
  await form.getByRole('button', { name: 'Aplicar comparação' }).click();
  const stores = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Comparação por loja', exact: true }) })
    .last();
  await expect(
    page.getByRole('region', { name: 'Comparação por loja', exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole('heading', { name: 'Comparação por loja', exact: true }),
  ).toBeInViewport();
  await expect(stores.getByRole('rowheader', { name: 'Loja 4' })).toBeVisible();
  await expect(stores.getByRole('rowheader', { name: 'Loja 1' })).toBeVisible();
  await expect(stores.getByRole('img', { name: 'Vendas diárias por loja' })).toBeVisible();
  await expect(stores.getByRole('button', { name: 'Vendas acumuladas' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Comparar lojas' }).click();
  await form.getByRole('button', { name: 'Aplicar comparação' }).click();
  await expect(
    page.getByRole('region', { name: 'Comparação por loja', exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole('heading', { name: 'Comparação por loja', exact: true }),
  ).toBeInViewport();
  await page.getByRole('button', { name: 'Comparar períodos' }).click();
  const second = form.getByRole('group', { name: 'Segundo período' });
  await second.getByLabel('Filtrar de').fill('2026-11-05');
  await second.getByLabel('Até', { exact: true }).fill('2026-11-06');
  await form.getByRole('button', { name: 'Aplicar comparação' }).click();
  await expect(page.getByText('Durações diferentes', { exact: false })).toBeVisible();
  const periods = page.getByRole('region', { name: 'Comparação por período', exact: true });
  await expect(periods.getByRole('img', { name: /valores em reais$/ })).toBeVisible();
  await periods.getByText('Ver dados em tabela').click();
  await expect(
    periods.getByRole('columnheader', { name: '05/11/2026 a 06/11/2026' }),
  ).toBeVisible();
  await expect(page.getByRole('img', { name: 'Valor das vendas em cada dia' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Vendas acumuladas' })).toHaveCount(0);
  await page.getByLabel('Como é calculado: Markup', { exact: true }).click();
  await expect(page.getByText(/66,67%/)).toBeVisible();
  await page.getByLabel('Como é calculado: Markdown', { exact: true }).click();
  await expect(
    page.getByText(/quanto de cada R\$ 100 vendidos fica como lucro bruto/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Filtrar resultados' }).click();
  await expect(form).toBeVisible();
  await clear.click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(form).toHaveCount(0);
  await expect(stores).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Comparação por período', exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('.active-filters')).toContainText('Todas as lojas');
  await expect(page.locator('.active-filters')).not.toContainText('HORTIFRUTI');
  await expect(page.getByRole('heading', { name: 'Vendas de hoje' })).toBeVisible();
});

test('Meta de 3% com destaque em reais, edição e exclusão no navegador', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  test.setTimeout(120000);
  const where = { month: '2026-12', storeId: 5, sectionId: 0 };
  const before = await db.salesTargetRevision.findFirst({ where, orderBy: { version: 'desc' } });
  const version = before?.version ?? 0;
  try {
    await page.goto('/metas?start=2026-12-01&end=2026-12-03&store=5');
    const savedRow = page.getByRole('row', { name: /^Todas as seções/ });
    if (before && !before.deleted) await savedRow.getByRole('button', { name: 'Editar' }).click();
    await page.getByLabel('Crescimento desejado').fill('3');
    const calculation = page.waitForResponse((response) => response.url().includes('growth=3'));
    await page.getByRole('button', { name: 'Calcular metas' }).click();
    const { references } = await (await calculation).json();
    const principal = brl(
      references.find((row: { start: string }) => row.start === '2025-12-01').target,
    );
    await expect(
      page.getByRole('rowheader', { name: 'Mesmo mês do ano anterior', exact: true }).first(),
    ).toBeVisible();
    await expect(page.getByRole('cell', { name: '01/12/2025 a 31/12/2025' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Salvar meta', exact: true }).first(),
    ).toBeEnabled({ timeout: 90000 });
    await page.getByRole('button', { name: 'Salvar meta', exact: true }).first().click();
    await expect(page.getByText('Meta de vendas registrada.', { exact: true })).toBeVisible();
    await expect(page.locator('.monthly-target-growth dt')).toHaveText(
      '% de meta de vendas do mês',
    );
    await expect(page.locator('.monthly-target-growth dd')).toHaveText('3,00%');
    await expect(page.locator('.monthly-target-value strong')).toHaveText(principal);
    await expect(savedRow.getByRole('cell', { name: principal, exact: true })).toBeVisible();
    await capture(page, 'meta-principal-3-por-cento', info.project.name);
    const reach = page.getByRole('progressbar', { name: 'Alcance da meta principal' });
    const progress = await context.request.get('/api/sales-targets?month=2026-12&store=5');
    expect(progress.ok()).toBe(true);
    const storeProgress = await progress.json();
    if (storeProgress.yearProgress.achievement === null) {
      await expect(reach).toHaveCount(0);
    } else {
      await expect(reach).toBeVisible();
      await expect(reach).toHaveAttribute('aria-valuetext', /^\d[\d.,]*%$/);
    }
    if (info.project.name === '1366x768') {
      await page.getByRole('button', { name: 'Ativar tema escuro' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await capture(page, 'meta-principal-escuro', info.project.name);
      await page.getByRole('button', { name: 'Ativar tema claro' }).click();
    }
    await page.getByText('Acompanhamento diário', { exact: true }).click();
    await expect(
      page.getByRole('columnheader', { name: 'Participação na meta mensal' }),
    ).toBeVisible();
    await page.goto('/dashboard?start=2026-12-01&end=2026-12-03&store=1,5');
    const panel = page.locator('.target-progress');
    await expect(panel.getByRole('heading', { name: 'Loja 5' })).toBeVisible();
    await expect(panel.locator('.monthly-target-growth dd')).toHaveText('3,00%');
    await expect(panel.locator('.monthly-target-value strong')).toHaveText(principal);
    await expect(panel.locator('.target-operations dd').nth(2)).toHaveText(
      brl(storeProgress.daily[0].daily),
    );
    await expect(page.getByText(/meta consolidada, cadastre as metas de Loja 1/)).toBeVisible();
    await expect(reach).toHaveCount(storeProgress.yearProgress.achievement === null ? 0 : 1);
    const targetHelp = page.getByLabel('Como é calculado: Meta principal do mês', { exact: true });
    await targetHelp.click();
    const explanation = page.getByText(/percentual cadastrado ÷ 100/);
    await expect(explanation).toBeVisible();
    const helpBox = (await explanation.boundingBox())!;
    const amountBox = (await panel.locator('.monthly-target-value strong').boundingBox())!;
    expect(helpBox.y).toBeGreaterThanOrEqual(amountBox.y + amountBox.height);
    await capture(page, 'meta-por-loja-dashboard', info.project.name);
    await targetHelp.click();
    await page.goBack();
    await savedRow.getByRole('button', { name: 'Editar' }).click();
    await expect(page.getByLabel('Crescimento desejado')).toHaveValue('3');
    await page.getByLabel('Crescimento desejado').fill('4');
    await page.getByRole('button', { name: 'Calcular metas' }).click();
    await page.getByRole('button', { name: 'Salvar meta', exact: true }).click();
    await expect(savedRow.getByRole('cell', { name: '4,00%', exact: true })).toBeVisible();
    await expect(page.locator('.monthly-target-growth dd')).toHaveText('4,00%');
    const remove = savedRow.getByRole('button', { name: 'Excluir' });
    page.once('dialog', (dialog) => dialog.dismiss());
    await remove.click();
    await expect(remove).toBeVisible();
    page.once('dialog', (dialog) => dialog.accept());
    await remove.click();
    await expect(page.getByText('Meta de vendas excluída.', { exact: true })).toBeVisible();
    await expect(savedRow).toHaveCount(0);
    await expect(page.locator('.monthly-target-growth dd')).toHaveText('Sem meta cadastrada');
    await expect(page.locator('.monthly-target-value strong')).toHaveText('Indisponível');
    await expect(reach).toHaveCount(0);
    const latest = await db.salesTargetRevision.findFirstOrThrow({
      where,
      orderBy: { version: 'desc' },
    });
    expect(latest.deleted).toBe(true);
    expect(latest.version).toBe(version + 3);
  } finally {
    await db.salesTargetRevision.deleteMany({ where: { ...where, version: { gt: version } } });
  }
});

test('Painel usa as vendas da loja com meta e só consolida com todas as metas', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  const scope = { month: '2026-11', sectionId: 0 };
  const fixture = {
    ...scope,
    version: 1,
    growth: '3',
    previousYearSales: '3000000',
    previousMonthSales: '2900000',
    createdBy: 'qa',
    sourceVersion: 'qa-meta-individual',
  };
  const url = '/dashboard?start=2026-11-01&end=2026-11-30';
  const report = await page.request.get('/api/sales?start=2026-11-01&end=2026-11-30&store=1,5');
  const sales = (await report.json()) as {
    sales: string;
    stores: { storeId: number; sales: string }[];
  };
  const [first, fifth] = [1, 5].map((id) =>
    Number(sales.stores.find((row) => row.storeId === id)!.sales),
  );
  const target = 3090000;
  const panel = page.locator('.target-progress');
  const metrics = panel.locator('.target-operations dd');
  const picker = panel.getByRole('combobox', { name: 'Loja da meta' });
  expect(await db.salesTargetRevision.count({ where: scope })).toBe(0);
  try {
    await db.salesTargetRevision.create({ data: { ...fixture, storeId: 5 } });
    await page.goto(url);
    await expect(panel.getByRole('heading', { name: 'Loja 5' })).toBeVisible();
    await expect(panel.locator('.monthly-target-value strong')).toHaveText(brl(target));
    await expect(metrics).toHaveText([
      brl(fifth),
      brl(target - fifth),
      brl(103000),
      /^[\d,]+%$/,
      'Abaixo ' + brl(target - fifth),
    ]);
    await expect(panel.getByRole('progressbar')).toHaveAttribute(
      'aria-valuetext',
      pct(String((fifth / target) * 100)),
    );
    await expect(panel).not.toContainText('Indisponível');
    await expect(picker).toHaveCount(0);
    await capture(page, 'meta-individual-completa', info.project.name);
    await db.salesTargetRevision.create({ data: { ...fixture, storeId: 1, growth: '5' } });
    await page.reload();
    for (const store of ['5', '1', '5']) {
      await picker.selectOption(store);
      await expect(metrics.first()).toHaveText(brl(store === '5' ? fifth : first));
      await expect(metrics.nth(2)).toHaveText(brl(store === '5' ? 103000 : 105000));
    }
    await page.goto(url + '&store=1,5');
    await expect(panel.locator('.monthly-target-value strong')).toHaveText(brl(6240000));
    await expect(metrics.first()).toHaveText(brl(sales.sales));
    await expect(picker).toHaveCount(0);
    await expect(panel).not.toContainText('cadastre as metas');
  } finally {
    await db.salesTargetRevision.deleteMany({
      where: { ...scope, sourceVersion: fixture.sourceVersion, createdBy: fixture.createdBy },
    });
  }
});

test('Quebras da Loja 5, ajuste 994, produto e exportação no navegador', async ({
  page,
  context,
}) => {
  await authenticate(context);
  const scope = 'start=2026-11-01&end=2026-11-30&store=5&section=5';
  const report = await page.request.get(`/api/losses?${scope}&code=994`);
  const { invisible } = (await report.json()) as { invisible: { amount: string } };
  expect(Number(invisible.amount)).toBeGreaterThan(0);
  await page.goto('/estoque?' + scope);
  await expect(page.getByRole('heading', { name: 'Gerenciamento de quebras' })).toBeVisible();
  await page.getByRole('button', { name: 'Filtrar resultados' }).click();
  await page.getByLabel('Tipo de quebra').selectOption('invisible');
  await page.getByLabel('Código de ajuste').fill('994');
  await page.getByRole('button', { name: 'Realizar filtragem' }).click();
  await expect(page.locator('.loss-metrics')).toContainText(brl(invisible.amount));
  const table = page
    .getByRole('table')
    .filter({ has: page.getByRole('columnheader', { name: 'Código', exact: true }) });
  await expect(table.locator('tbody tr').first()).toContainText('Invisível (994)');
  await expect(page.getByRole('button', { name: 'Quebras acumuladas' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Quebras diárias' })).toBeVisible();
  await expect(
    page.getByRole('img', { name: 'Custo de reposição diário das quebras' }),
  ).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Excel', exact: true }).click();
  expect((await downloaded).suggestedFilename()).toBe('quebras.xlsx');
  await table.locator('tbody tr').first().locator('td button').click();
  await expect(page).toHaveURL(/product=/);
  await expect(page.getByRole('button', { name: /Limpar produto/ })).toBeVisible();
});

test('Vendas e margens reunidas e cadastros de metas com navegação própria', async ({
  page,
  context,
}) => {
  await authenticate(context);
  await page.goto('/margens?store=5&section=5');
  await expect(page).toHaveURL(/\/dashboard\?store=5&section=5$/);
  await expect(
    page.getByRole('heading', { name: 'Vendas, margens e rentabilidades', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText('Apuração e critérios financeiros', { exact: true })).toBeVisible();
  await expect(page.locator('.kpi-form')).toHaveCount(0);

  await page.goto('/metas?start=2026-12-01&end=2026-12-03&store=5');
  const menu = page.getByRole('navigation', { name: 'Cadastros de metas' });
  await expect(menu.getByRole('link', { name: 'Metas de vendas' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const salesForm = page.locator('.sales-target-form');
  const fields = await salesForm.locator('.report-fields').boundingBox();
  const actions = await salesForm.locator('.report-actions').boundingBox();
  expect(actions!.y - fields!.y - fields!.height).toBeGreaterThanOrEqual(8);
  await expect(page.locator('.kpi-form')).toHaveCount(0);
  await menu.getByRole('link', { name: 'Metas operacionais' }).click();
  await expect(page).toHaveURL(
    /\/metas\?start=2026-12-01&end=2026-12-03&store=5&cadastro=operacionais$/,
  );
  await expect(page.locator('.kpi-form')).toBeVisible();
  await expect(salesForm).toHaveCount(0);
  await page.reload();
  await expect(menu.getByRole('link', { name: 'Metas operacionais' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.locator('.kpi-form')).toBeVisible();
  await menu.getByRole('link', { name: 'Metas de vendas' }).click();
  await expect(salesForm).toBeVisible();
  await expect(page.locator('.kpi-form')).toHaveCount(0);
});

test('Filtro de quebras alterna visível, invisível e ambas no resumo, gráfico e tabela', async ({
  page,
  context,
}) => {
  await authenticate(context);
  await page.goto('/estoque?start=2026-11-01&end=2026-11-30&store=5');
  await expect(page.getByRole('button', { name: 'Comparar períodos' })).toBeVisible();
  const metrics = page.locator('.loss-metrics dt');
  const visible = ['Quebra visível', 'Quebra visível sobre vendas'];
  const invisible = ['Quebra invisível', 'Quebra invisível sobre vendas'];
  await expect(metrics).toHaveText([...visible, ...invisible]);
  await page.getByRole('button', { name: 'Exibir seções' }).click();
  for (const value of ['visible', 'invisible', 'visible', '']) {
    await page.getByRole('button', { name: 'Filtrar resultados' }).click();
    await page.getByLabel('Tipo de quebra').selectOption(value);
    await page.getByRole('button', { name: 'Realizar filtragem' }).click();
    await expect(metrics).toHaveText(
      value === 'visible'
        ? visible
        : value === 'invisible'
          ? invisible
          : [...visible, ...invisible],
    );
    const chart = page.getByRole('img', { name: 'Custo de reposição diário das quebras' });
    const expectedVisible = value !== 'invisible' ? 1 : 0;
    const expectedInvisible = value !== 'visible' ? 1 : 0;
    await expect(chart.getByText('Quebra visível', { exact: true })).toHaveCount(expectedVisible);
    await expect(chart.getByText('Quebra invisível', { exact: true })).toHaveCount(
      expectedInvisible,
    );
    await expect(
      page.getByRole('columnheader', { name: 'Visível sobre vendas', exact: true }),
    ).toHaveCount(expectedVisible);
    await expect(
      page.getByRole('columnheader', { name: 'Invisível sobre vendas', exact: true }),
    ).toHaveCount(expectedInvisible);
  }
  await page.goto(
    '/estoque?start=2026-11-01&end=2026-11-30&store=5&type=invisible&compare=1,3' +
      '&periodStart=2026-11-01&periodEnd=2026-11-10&secondStart=2026-11-11&secondEnd=2026-11-20',
  );
  await expect(
    page.getByRole('img', { name: 'Quebra invisível por loja no período' }),
  ).toBeVisible();
  await expect(
    page.getByRole('columnheader', { name: 'Invisível sobre vendas', exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole('columnheader', { name: 'Visível sobre vendas', exact: true }),
  ).toHaveCount(0);
  const changes = page.locator('.comparison-changes');
  await expect(changes.getByText('Quebra invisível', { exact: true })).toBeVisible();
  await expect(changes.getByText('Quebra visível', { exact: true })).toHaveCount(0);
});

test('Redesign e navegação em todos os módulos e nos dois temas', async ({
  page,
  context,
}, info) => {
  test.setTimeout(120000);
  await page.goto('/login');
  await expect(page.getByLabel('Usuário', { exact: true })).toBeVisible();
  await capture(page, 'login-claro', info.project.name);
  await page.evaluate(() => localStorage.setItem('salina-theme', 'dark'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await capture(page, 'login-escuro', info.project.name);
  await authenticate(context);
  const modules = [
    'dashboard',
    'metas',
    'estoque',
    'compras',
    'despesas',
    'dre',
    'referencias',
    'integracao',
    'administracao',
    'auditoria',
  ];
  const titles = [
    'Vendas, margens e rentabilidades',
    'Metas da operação',
    'Gerenciamento de quebras',
    'Orçamento de compras',
    'Despesas operacionais',
    'DRE gerencial',
    'Referências do setor',
    'Integração',
    'Administração',
    'Auditoria',
  ];
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => localStorage.setItem('salina-theme', value), theme);
    for (const [i, module] of modules.entries()) {
      const filters =
        module === 'estoque' ? '?start=2026-11-01&end=2026-11-30&store=5&section=5' : '';
      await page.goto('/' + module + filters);
      await expect(
        page.getByRole('heading', { name: titles[i], exact: true, level: 1 }),
      ).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('.loading')).toHaveCount(0);
      if (module === 'dashboard') {
        if (info.project.name === '390x844')
          await page.getByRole('button', { name: 'Abrir navegação' }).click();
        await expect(
          page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link'),
        ).toHaveText(
          titles
            .slice(0, -1)
            .toSpliced(
              6,
              0,
              'Ciclo operacional e financeiro',
              'Giro de estoque',
              'Liquidez',
              'Análise horizontal',
              'Análise vertical',
            ),
        );
        if (info.project.name === '390x844') await page.keyboard.press('Escape');
      }
      await page.waitForLoadState('networkidle');
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        module,
      ).toBeLessThanOrEqual(1);
      await capture(page, module + '-' + theme, info.project.name);
    }
  }
});
