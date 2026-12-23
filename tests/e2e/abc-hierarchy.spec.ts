import { expect, test, type Page } from '@playwright/test';
import { authenticate } from './helpers';

const week = 'start=2026-11-10&end=2026-11-16';
async function ready(page: Page) {
  await expect(page.locator('.loading')).toHaveCount(0, { timeout: 20000 });
  await expect(page.locator('.reports')).not.toHaveAttribute('aria-busy', 'true', {
    timeout: 20000,
  });
  await expect(page.locator('main .error-message')).toHaveCount(0);
}
const table = (page: Page) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: /^Curva ABC/ }) });
const visibleText = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((cells) => cells.map((cell) => cell.textContent));

test.beforeEach(async ({ page, context }, info) => {
  test.skip(!['1366x768', '390x844'].includes(info.project.name));
  await authenticate(context);
  await page.goto('/dashboard');
});

test('localizar leva direto ao subgrupo, mesmo sem saber o grupo', async ({ page }) => {
  await page.goto('/vertical?' + week);
  await ready(page);
  const filter = page.getByRole('region', { name: 'Filtro por seção, grupo e subgrupo' });
  await expect(filter.getByRole('combobox', { name: 'Grupo', exact: true })).toBeDisabled();
  const search = filter.getByRole('combobox', { name: 'Localizar' });
  await search.fill('zzzz');
  await expect(filter.getByText('Nenhum grupo ou subgrupo com esse nome.')).toBeVisible();
  await search.fill('arroz 5kg');
  await expect(filter.getByRole('option').first()).toContainText('ARROZ 5KG');
  await expect(filter.getByRole('option').first()).toContainText('MERCEARIA › CEREAIS');
  await search.press('Enter');
  await expect(page).toHaveURL(/section=1&group=1&subgroup=10/);
  await ready(page);
  await expect(page.getByRole('heading', { name: 'Curva ABC por produto' })).toBeVisible();
  await expect(filter.getByRole('combobox', { name: 'Seção', exact: true })).toHaveValue('1');
  await expect(filter.getByRole('combobox', { name: 'Grupo', exact: true })).toHaveValue('1');
  await expect(filter.getByRole('combobox', { name: 'Subgrupo', exact: true })).toHaveValue('10');
  for (const name of await visibleText(page, '.report-table tbody th'))
    if (name?.includes('ARROZ')) expect(name).toMatch(/ARROZ/);
  await expect(table(page).locator('tbody tr').first()).toContainText('ARROZ');
  // Trocar a seção desfaz grupo e subgrupo, que não existem na outra.
  await filter.getByRole('combobox', { name: 'Seção', exact: true }).selectOption('2');
  await ready(page);
  await expect(page).not.toHaveURL(/group=/);
  await expect(page.getByRole('heading', { name: 'Curva ABC por grupo' })).toBeVisible();
});

test('mostrar por muda o nível sem sair do filtro', async ({ page }) => {
  await page.goto('/vertical?' + week);
  await ready(page);
  const levels = page.getByRole('group', { name: 'Mostrar por' });
  for (const [label, title] of [
    ['Subgrupos', 'subgrupo'],
    ['Produtos', 'produto'],
    ['Grupos', 'grupo'],
    ['Seções', 'seção'],
  ]) {
    await levels.getByRole('button', { name: label, exact: true }).click();
    await expect(page.getByRole('heading', { name: `Curva ABC por ${title}` })).toBeVisible();
    await ready(page);
    await expect(levels.getByRole('button', { name: label, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }
  // Um subgrupo aberto na lista geral filtra também a seção e o grupo dele.
  await levels.getByRole('button', { name: 'Subgrupos' }).click();
  await expect(page.getByRole('heading', { name: 'Curva ABC por subgrupo' })).toBeVisible();
  await ready(page);
  await table(page).locator('tbody .text-button').first().click();
  await expect(page).toHaveURL(/section=\d+&group=\d+&subgroup=\d+/);
  await expect(page.getByRole('heading', { name: 'Curva ABC por produto' })).toBeVisible();
  await ready(page);
  await expect(levels).toHaveCount(0);
  await page.getByRole('button', { name: 'Todas as seções' }).click();
  await expect(page.getByRole('heading', { name: 'Curva ABC por seção' })).toBeVisible();
});

test('linha do tempo do ciclo é clara com ciclo positivo, negativo e zero', async ({ page }) => {
  const values = { stockDays: '30', operating: '50', receiptDays: '20', turnover: '1' };
  let scenario = { paymentDays: '25', financial: '25' };
  await page.route('**/api/cycle?*', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    Object.assign(body.network, values, scenario);
    await route.fulfill({ response, json: body });
  });
  const panel = page.locator('.cycle-timeline');
  for (const [next, text, labels] of [
    [
      { paymentDays: '25', financial: '25' },
      'paga o fornecedor 25,0 dias antes',
      ['Mercadoria no estoque', 'Dinheiro da empresa'],
    ],
    [
      { paymentDays: '60', financial: '-10' },
      'recebe do cliente 10,0 dias antes',
      ['Dinheiro já recebido, antes de pagar', 'Prazo dado pelo fornecedor'],
    ],
    [
      { paymentDays: '50', financial: '0' },
      'acontecem no mesmo dia',
      ['Venda a receber do cliente'],
    ],
  ] as const) {
    scenario = next;
    await page.goto('/ciclo?start=2026-11-01&end=2026-11-30');
    await expect(panel.locator('.cycle-summary')).toContainText(text);
    for (const label of labels) await expect(panel.getByText(label)).toBeVisible();
    // As duas faixas ocupam toda a largura: nenhuma parte deslocada para um dos lados.
    const boxes = await panel.locator('.cycle-bar').evaluateAll((bars) =>
      bars.map((bar) => {
        const parts = [...bar.children].map((part) => part.getBoundingClientRect());
        return [parts[0].left, parts.at(-1)!.right].map(Math.round);
      }),
    );
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).toEqual(boxes[1]);
  }
});

test('painéis analíticos explicam o que mostram', async ({ page }) => {
  for (const [module, titles] of [
    [
      'ciclo',
      [
        'Linha do tempo média de uma compra',
        'Prazo contratado e prazo efetivo',
        'Vendas a prazo por forma de recebimento',
        'Prazos por fornecedor',
      ],
    ],
    ['vertical', ['Curva ABC por seção', 'Pareto', 'Distribuição das classes']],
    ['giro', ['Giro por loja', 'Giro por seção', 'Produtos']],
    ['dashboard', ['Vendas diárias', 'Desempenho por seção']],
    ['estoque', ['Quebras por seção', 'Produtos com ajuste']],
  ] as const) {
    await page.goto(`/${module}?start=2026-11-01&end=2026-11-30`);
    await ready(page);
    for (const title of titles) {
      const help = page.locator('.panel-title', {
        has: page.getByRole('heading', { name: title, exact: true }),
      });
      await help.locator('summary').click();
      const text = help.locator('.metric-help > p');
      await text.scrollIntoViewIfNeeded();
      await expect(text, title).toBeInViewport({ ratio: 0.99 });
      expect((await text.innerText()).length, title).toBeGreaterThan(60);
      await page.keyboard.press('Escape');
      await expect(page.locator('.metric-help[open]')).toHaveCount(0);
    }
  }
});

test('tabelas mostram a unidade uma vez, no cabeçalho ou no nome da linha', async ({ page }) => {
  for (const route of ['ciclo', 'vertical', 'giro', 'horizontal', 'liquidez', 'estoque']) {
    await page.goto('/' + route);
    await ready(page);
    const problems = await page.locator('main table').evaluateAll((tables) =>
      tables.flatMap((item) => {
        const heads = [...item.querySelectorAll('thead th')];
        return [...item.querySelectorAll('tbody tr, tfoot tr')].flatMap((row) =>
          [...row.children].flatMap((cell, i) => {
            const hidden = cell.querySelector('.sr-only')?.textContent?.trim();
            if (!hidden) return [];
            const unit = hidden.startsWith('dia') ? 'dias' : hidden;
            const labels = [heads[i], row.children[0]].map((head) => head?.textContent ?? '');
            return labels.some((label) => label.includes(unit))
              ? []
              : [`${labels.join(' | ')}: ${cell.textContent}`];
          }),
        );
      }),
    );
    expect(problems, route).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  }
});
