import { expect, test, type Page } from '@playwright/test';
import { authenticate, capture } from './helpers';

test.use({ hasTouch: false });
const pages = [
  ['ciclo', 'Ciclo operacional e financeiro'],
  ['giro', 'Giro de estoque'],
  ['liquidez', 'Liquidez'],
  ['horizontal', 'Análise horizontal'],
  ['vertical', 'Análise vertical'],
] as const;
async function ready(page: Page) {
  await expect(page.locator('.loading')).toHaveCount(0, { timeout: 20000 });
  await expect(page.locator('main .error-message')).toHaveCount(0);
}

test('páginas analíticas mostram dados reais sem rolagem horizontal nos dois temas', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') failures.push(message.text());
  });
  await page.goto('/dashboard');
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => localStorage.setItem('salina-theme', value), theme);
    for (const [module, title] of pages) {
      await page.goto('/' + module);
      await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await ready(page);
      await expect(page.locator('.analytics-chart svg').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        module,
      ).toBeLessThanOrEqual(1);
      await capture(page, `run9-${module}-${theme}`, info.project.name);
    }
  }
  expect(failures).toEqual([]);
});

test.describe('uso das páginas analíticas', () => {
  test.beforeEach(async ({ page, context }, info) => {
    test.skip(!['1366x768', '390x844'].includes(info.project.name));
    await authenticate(context);
    await page.goto('/dashboard');
  });

  test('filtro só é aplicado ao confirmar e volta ao consolidado', async ({ page }) => {
    await page.goto('/ciclo');
    await ready(page);
    const network = await page.locator('.report-metrics dd').first().innerText();
    await page.getByRole('button', { name: 'Filtrar resultados' }).click();
    await page.getByLabel('Filtrar de').fill('2026-10-01');
    await page.getByLabel('Até').fill('2026-10-31');
    expect(new URL(page.url()).search).toBe('');
    await page.getByRole('button', { name: 'Realizar filtragem' }).click();
    await expect(page).toHaveURL(/start=2026-10-01&end=2026-10-31/);
    await ready(page);
    await expect(page.locator('.report-metrics dd').first()).not.toHaveText(network);
    await page.getByRole('button', { name: 'Limpar filtros' }).click();
    await expect(page.locator('.report-metrics dd').first()).toHaveText(network);
    await expect(page.locator('.active-filters')).toContainText('Todas as lojas');
  });

  test('comparações de lojas e de períodos coexistem com o período principal', async ({ page }) => {
    await page.goto(
      '/ciclo?compare=1,4&periodStart=2026-09-01&periodEnd=2026-09-30&secondStart=2026-10-01&secondEnd=2026-10-31',
    );
    await ready(page);
    const stores = page.locator('section').filter({
      has: page.getByRole('heading', { name: 'Comparação por loja' }),
    });
    await expect(stores.getByRole('columnheader', { name: 'Loja 4' })).toBeVisible();
    const periods = page.locator('section').filter({
      has: page.getByRole('heading', { name: 'Comparação por período' }),
    });
    await expect(periods.getByRole('img', { name: /prazos em dias$/ })).toBeVisible();
    await periods.getByText('Ver dados em tabela').click();
    await expect(
      periods.getByRole('columnheader').filter({ hasText: /^(set|out)\/26$/ }),
    ).toHaveText(['set/26', 'out/26']);
  });

  test('giro navega de seção a produto e encontra item sem venda', async ({ page }) => {
    await page.goto('/giro');
    await ready(page);
    await page.getByRole('button', { name: 'FRIOS', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Giro por grupo' })).toBeVisible();
    await ready(page);
    await page.getByLabel('Situação').selectOption('idle');
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(page).toHaveURL(/situation=idle/);
    await ready(page);
    await expect(page.locator('.product-table tbody tr').first()).toBeVisible();
    await page.getByRole('button', { name: 'Voltar às seções' }).click();
    await expect(page.getByRole('heading', { name: 'Giro por seção' })).toBeVisible();
  });

  test('liquidez compara dois meses contábeis e recusa meses iguais', async ({ page }) => {
    await page.goto('/liquidez');
    await ready(page);
    await page.getByRole('button', { name: 'Filtrar resultados' }).click();
    await page.getByRole('textbox', { name: 'Mês contábil' }).fill('2026-09');
    await page.getByLabel('Comparar com').fill('2026-09');
    await page.getByRole('button', { name: 'Realizar filtragem' }).click();
    await expect(page.locator('.report-filter-form [role=alert]')).toHaveText(
      'Escolha meses diferentes para comparar.',
    );
    await page.getByLabel('Comparar com').fill('2025-12');
    await page.getByRole('button', { name: 'Realizar filtragem' }).click();
    await expect(
      page.getByRole('heading', { name: 'Posição em set/26 · Provisório' }),
    ).toBeVisible();
    const comparison = page.locator('section').filter({
      has: page.getByRole('heading', { name: 'Comparação entre datas contábeis' }),
    });
    await comparison.locator('summary', { hasText: 'Ver dados em tabela' }).click();
    await expect(
      comparison.getByRole('columnheader', { name: 'dez/25 · Exercício encerrado' }),
    ).toBeVisible();
  });

  test('horizontal troca o indicador e avisa sobre durações diferentes', async ({ page }) => {
    await page.goto('/horizontal');
    await ready(page);
    await expect(page.locator('.period-warning').first()).toContainText('31 e 30 dias');
    await page.getByRole('combobox', { name: 'Indicador' }).selectOption('visibleLoss');
    await expect(page.getByRole('img', { name: 'Quebras visíveis em 12 meses' })).toBeVisible();
    await page.getByRole('button', { name: 'Filtrar resultados' }).click();
    for (const id of [1, 4, 5]) await page.getByRole('checkbox', { name: `Loja ${id}` }).uncheck();
    await page.getByRole('button', { name: 'Realizar filtragem' }).click();
    await expect(page).toHaveURL(/store=3/);
    await expect(
      page.getByText('Contabilidade confiável somente para a rede').first(),
    ).toBeVisible();
  });

  test('vertical desce de seção a produto e retorna pelo caminho', async ({ page }) => {
    await page.goto('/vertical');
    await ready(page);
    const table = page.locator('section').filter({
      has: page.getByRole('heading', { name: /^Curva ABC/ }),
    });
    for (const level of ['grupo', 'subgrupo', 'produto']) {
      await table.locator('tbody .text-button').first().click();
      await expect(page.getByRole('heading', { name: `Curva ABC por ${level}` })).toBeVisible();
      await ready(page);
    }
    await page.getByRole('button', { name: 'Todas as seções' }).click();
    await expect(page.getByRole('heading', { name: 'Curva ABC por seção' })).toBeVisible();
  });
});
