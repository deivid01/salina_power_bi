import { expect, test, type Page } from '@playwright/test';
import { brl, pct } from '../../src/components/api';
import { authenticate, capture, visit } from './helpers';

const november = 'start=2026-11-01&end=2026-11-30';
const periods =
  'periodStart=2026-11-01&periodEnd=2026-11-10&secondStart=2026-11-11&secondEnd=2026-11-30';
const types = (page: Page, chart: string) =>
  page.getByRole('group', { name: `Tipo de gráfico: ${chart}`, exact: true });
const topOf = (page: Page, title: string) =>
  page
    .getByRole('heading', { name: title, exact: true })
    .evaluate((element) => element.getBoundingClientRect().top);

test.beforeEach(async ({ context }) => authenticate(context));

test('alterna os tipos de gráfico, explica os inadequados e mantém a escolha', async ({
  page,
}, info) => {
  await visit(page, 'dashboard', `${november}&compare=1,3,4,5`);
  const name = 'Vendas diárias por loja';
  const chart = page.getByRole('img', { name, exact: true });
  const group = types(page, name);
  const option = (label: string) => group.getByRole('button', { name: label, exact: true });
  await expect(chart).toHaveAttribute('data-chart', 'line');
  for (const [label, kind] of [
    ['Barras verticais', 'column'],
    ['Pizza', 'pie'],
    ['Linha', 'line'],
    ['Pizza', 'pie'],
  ]) {
    await option(label).click();
    await expect(chart).toHaveAttribute('data-chart', kind);
    await expect(option(label)).toHaveAttribute('aria-pressed', 'true');
    await expect(group.locator('[aria-pressed=true]')).toHaveCount(1);
    await expect(chart.locator('svg path').first()).toBeAttached();
  }
  // Participação real de cada loja no total das quatro.
  await expect(chart).toContainText('Loja 4 40,48%');
  await capture(page, 'grafico-pizza-lojas', info.project.name);

  await expect(option('Barras horizontais')).toHaveAttribute('aria-disabled', 'true');
  // O Playwright não clica em aria-disabled por conta própria; a pessoa consegue.
  await option('Barras horizontais').click({ force: true });
  await expect(chart).toHaveAttribute('data-chart', 'pie');
  await expect(
    page.getByText(/^Barras horizontais indisponível\. São muitos pontos/),
  ).toBeVisible();

  // Atualizar o recorte não desfaz a escolha.
  await page.getByRole('button', { name: 'Exibir seções' }).click();
  await expect(chart).toHaveAttribute('data-chart', 'pie');
});

test('todo gráfico das telas tem o seletor e troca para um tipo permitido', async ({ page }) => {
  test.setTimeout(120000);
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  for (const screen of [
    'dashboard',
    'estoque',
    'ciclo',
    'giro',
    'liquidez',
    'horizontal',
    'vertical',
  ]) {
    await visit(page, screen, ['dashboard', 'estoque'].includes(screen) ? november : '');
    const charts = page.locator('.chart-block');
    await expect(charts.first().locator('[data-chart] svg')).toBeVisible();
    for (const block of await charts.all()) {
      const buttons = block.locator('.chart-types button');
      await expect(buttons).toHaveCount(4);
      const allowed = block.locator('.chart-types button[aria-disabled=false]');
      expect(await allowed.count(), screen).toBeGreaterThan(1);
      for (const button of await allowed.all()) {
        await button.click();
        await expect(button).toHaveAttribute('aria-pressed', 'true');
        await expect(block.locator('[data-chart] svg path').first()).toBeAttached();
      }
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      screen,
    ).toBeLessThanOrEqual(1);
  }
  expect(failures).toEqual([]);
});

test('comparação de períodos aparece em gráficos, com a tabela recolhida', async ({
  page,
}, info) => {
  await visit(page, 'dashboard', `${november}&${periods}`);
  const panel = page.getByRole('region', { name: 'Comparação por período', exact: true });
  await expect(panel.getByRole('img', { name: /valores em reais$/ })).toBeVisible();
  await expect(panel.getByRole('img', { name: /percentuais$/ })).toBeVisible();
  await expect(panel.getByRole('table')).toHaveCount(0);
  const sales = panel.locator('.comparison-changes > div').filter({ hasText: 'Vendas' });
  const [first, second] = await Promise.all(
    ['start=2026-11-01&end=2026-11-10', 'start=2026-11-11&end=2026-11-30'].map(async (range) => {
      const response = await page.request.get('/api/sales?' + range);
      return Number(((await response.json()) as { sales: string }).sales);
    }),
  );
  const relative = '+' + pct(String((second / first - 1) * 100));
  await expect(sales).toContainText('+' + brl(second - first));
  await expect(sales).toContainText(relative);
  await panel.getByText('Ver dados em tabela').click();
  await expect(panel.getByRole('row', { name: /^Vendas/ })).toContainText(relative);
  await capture(page, 'comparacao-periodos', info.project.name);
});

for (const reduced of [false, true])
  test(`comparar lojas e períodos rola até o resultado${reduced ? ' sem animação quando pedido' : ''}`, async ({
    page,
  }) => {
    if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      const original = Element.prototype.scrollIntoView;
      const calls: unknown[] = ((window as unknown as { calls: unknown[] }).calls = []);
      Element.prototype.scrollIntoView = function (options) {
        if ((options as ScrollIntoViewOptions)?.block === 'start')
          calls.push((options as ScrollIntoViewOptions).behavior);
        original.call(this, options);
      };
    });
    for (const screen of ['dashboard', 'estoque', 'ciclo', 'giro', 'vertical']) {
      await visit(page, screen, november);
      const form = page.locator('.report-filter-form');
      await page.getByRole('button', { name: 'Comparar lojas' }).click();
      for (const id of [1, 4]) await form.getByRole('checkbox', { name: `Loja ${id}` }).check();
      await form.getByRole('button', { name: 'Aplicar comparação' }).click();
      const stores = page.getByRole('region', { name: 'Comparação por loja', exact: true });
      await expect(stores).toBeFocused();
      await expect(stores.getByRole('heading', { name: 'Comparação por loja' })).toBeInViewport();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.getByRole('button', { name: 'Comparar períodos' }).click();
      const second = form.getByRole('group', { name: 'Segundo período' });
      await second.getByLabel('Filtrar de').fill('2026-10-01');
      await second.getByLabel('Até', { exact: true }).fill('2026-10-31');
      await form.getByRole('button', { name: 'Aplicar comparação' }).click();
      const compared = page.getByRole('region', { name: 'Comparação por período', exact: true });
      await expect(compared).toBeFocused();
      await expect(compared.locator('.comparison-charts')).toBeVisible({ timeout: 20000 });
      await expect(
        compared.getByRole('heading', { name: 'Comparação por período' }),
      ).toBeInViewport();
      const calls = await page.evaluate(() => (window as unknown as { calls: string[] }).calls);
      expect(calls, screen).toEqual(Array(2).fill(reduced ? 'auto' : 'smooth'));
    }
  });

test('exibir seções mantém a posição da tela e oferece barras horizontais', async ({
  page,
}, info) => {
  await visit(page, 'dashboard', november);
  // O painel de metas fica acima e chega depois.
  await page.waitForLoadState('networkidle');
  // Resposta lenta expõe a troca da página pelo aviso de carregamento.
  await page.route(/\/api\/sales\?.*sections=show/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  const title = 'Desempenho por seção';
  const toggle = page.getByRole('button', { name: 'Exibir seções' });
  // No centro, longe da barra fixa do celular, o clique do teste não rola a página.
  await toggle.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  const before = await topOf(page, title);
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(200);
  await toggle.click();
  await expect(page.getByText('Consultando seções…')).toBeVisible();
  expect(Math.abs((await topOf(page, title)) - before)).toBeLessThanOrEqual(2);
  const section = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: title }) });
  await expect(section.getByRole('rowheader', { name: 'MERCEARIA' })).toBeVisible();
  expect(Math.abs((await topOf(page, title)) - before)).toBeLessThanOrEqual(2);

  await section.getByRole('button', { name: 'Gráfico', exact: true }).click();
  const chart = section.getByRole('img', { name: 'Vendas por seção' });
  await expect(chart).toHaveAttribute('data-chart', 'bar');
  await expect(section.getByRole('table')).toHaveCount(0);
  await expect(chart).toContainText('MERCEARIA');
  await section.getByLabel('Medida').selectOption({ label: 'Margem bruta' });
  await expect(section.getByRole('img', { name: 'Margem bruta por seção' })).toContainText('%');
  await section.getByLabel('Medida').selectOption({ label: 'Vendas' });
  await capture(page, 'secoes-barras', info.project.name);
  await section.getByRole('button', { name: 'Tabela', exact: true }).click();
  await expect(section.getByRole('rowheader', { name: 'MERCEARIA' })).toBeVisible();
  await page.getByRole('button', { name: 'Ocultar seções' }).click();
  await expect(section.getByRole('table')).toHaveCount(0);
  await expect(page.locator('.loading')).toHaveCount(0);
});

test('paginar produtos de quebra não volta ao topo nem apaga a página', async ({ page }) => {
  await visit(page, 'estoque', november);
  const next = page.getByRole('button', { name: 'Próxima' });
  await next.scrollIntoViewIfNeeded();
  const first = page.locator('.product-cell').first();
  const product = await first.innerText();
  await next.click();
  await expect(page).toHaveURL(/page=2/);
  await expect(first).not.toHaveText(product);
  await expect(page.locator('.reports')).toHaveAttribute('aria-busy', 'false');
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(200);
});

test('duas pizzas não sobrepõem os rótulos em nenhuma largura', async ({ page }) => {
  await visit(page, 'liquidez');
  const name = 'Títulos a pagar e a receber por faixa de vencimento';
  await types(page, name).getByRole('button', { name: 'Pizza', exact: true }).click();
  const chart = page.getByRole('img', { name, exact: true });
  await expect(chart).toHaveAttribute('data-pies', '2');
  const read = () =>
    chart.evaluate((element) => {
      const frame = element.getBoundingClientRect();
      const labels = [...element.querySelectorAll('text')]
        .map((text) => ({ text: text.textContent ?? '', box: text.getBoundingClientRect() }))
        .filter(({ text }) => text.trim());
      return {
        cut: labels
          .filter(
            ({ text, box }) =>
              /(\.\.\.|…)$/.test(text) ||
              box.left < frame.left - 1 ||
              box.right > frame.right + 1 ||
              box.top < frame.top - 1 ||
              box.bottom > frame.bottom + 1,
          )
          .map(({ text }) => text),
        crossed: labels.flatMap((a, i) =>
          labels
            .slice(i + 1)
            .filter(
              (b) =>
                a.box.left < b.box.right - 1 &&
                b.box.left < a.box.right - 1 &&
                a.box.top < b.box.bottom - 1 &&
                b.box.top < a.box.bottom - 1,
            )
            .map((b) => `${a.text} × ${b.text}`),
        ),
        shares: labels.filter(({ text }) => /%$/.test(text)).length,
      };
    });
  await expect.poll(async () => (await read()).shares).toBeGreaterThan(2);
  await expect.poll(read).toMatchObject({ cut: [], crossed: [] });
});

test('comparação de períodos distingue as lojas marcadas', async ({ page }, info) => {
  await visit(page, 'dashboard', `${november}&${periods}&periodStores=1,4`);
  const panel = page.getByRole('region', { name: 'Comparação por período', exact: true });
  const view = panel.getByRole('group', { name: 'Exibição da comparação' });
  await expect(view.getByRole('button', { name: 'Por loja' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const money = panel.locator('.comparison-charts > div').first();
  const names = money.locator('.comparison-changes dt');
  const report = async (start: string, end: string, store: string) => {
    const response = await page.request.get(`/api/sales?start=${start}&end=${end}&store=${store}`);
    return (await response.json()) as { sales: string; replacementCost: string };
  };
  const format = (value: number) =>
    Math.abs(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Cada loja precisa mostrar a própria diferença, conferida com a consulta só daquela loja.
  for (const [label, key] of [
    ['Vendas', 'sales'],
    ['Custo de reposição', 'replacementCost'],
  ] as const) {
    await money.getByLabel('Medida').selectOption({ label });
    await expect(names).toHaveText(['Loja 1', 'Loja 4']);
    for (const store of ['1', '4']) {
      const [first, second] = await Promise.all([
        report('2026-11-01', '2026-11-10', store),
        report('2026-11-11', '2026-11-30', store),
      ]);
      await expect(
        money.locator('.comparison-changes > div').filter({ hasText: `Loja ${store}` }),
      ).toContainText(format(Number(second[key]) - Number(first[key])));
    }
  }
  await panel.getByText('Ver dados em tabela').click();
  await expect(panel.getByRole('row', { name: /^Vendas R\$ (Loja 1|Loja 4|Total) / })).toHaveCount(
    3,
  );
  await capture(page, 'comparacao-periodos-lojas', info.project.name);
  for (let turn = 0; turn < 2; turn++) {
    await view.getByRole('button', { name: 'Total' }).click();
    await expect(names).toHaveText(['Vendas', 'Custo de reposição', 'Lucro bruto']);
    await view.getByRole('button', { name: 'Por loja' }).click();
    await expect(names).toHaveText(['Loja 1', 'Loja 4']);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);

  await visit(page, 'dashboard', `${november}&${periods}&periodStores=4`);
  await expect(panel.locator('.comparison-charts')).toBeVisible();
  await expect(view).toHaveCount(0);
});

test('todas as telas distinguem as lojas na comparação de períodos', async ({ page }) => {
  const months =
    'periodStart=2026-10-01&periodEnd=2026-10-31&secondStart=2026-11-01&secondEnd=2026-11-30';
  for (const screen of ['estoque', 'ciclo', 'giro', 'vertical']) {
    await visit(page, screen, `${november}&${months}&periodStores=1,3,5`);
    const panel = page.getByRole('region', { name: 'Comparação por período', exact: true });
    const changes = panel.locator('.comparison-charts > div').first().locator('dl');
    await expect(changes.locator('dt'), screen).toHaveText(['Loja 1', 'Loja 3', 'Loja 5'], {
      timeout: 20000,
    });
    expect(new Set(await changes.locator('dd').allTextContents()).size, screen).toBeGreaterThan(1);
  }
});
