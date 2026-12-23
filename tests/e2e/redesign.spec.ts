import { expect, test, type Page } from '@playwright/test';
import { loginErrors } from '../../src/domain/credentials';
import { authenticate, visit } from './helpers';

const month = 'start=2026-11-01&end=2026-11-30';
const financial = [
  'dashboard',
  'metas',
  'estoque',
  'compras',
  'despesas',
  'dre',
  'ciclo',
  'giro',
  'liquidez',
  'horizontal',
  'vertical',
  'referencias',
];
const system = ['integracao', 'administracao', 'auditoria'];

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const unnamedFields = (page: Page) =>
  page.locator('input:not([type=hidden]), select, textarea').evaluateAll((fields) =>
    (fields as HTMLInputElement[])
      .filter((field) => field.checkVisibility())
      .filter((field) => !field.labels?.length && !field.getAttribute('aria-label'))
      .map((field) => field.outerHTML),
  );

const smallTargets = (page: Page) =>
  page
    .locator('button, select, .button, nav a, input:not([type=checkbox]):not([type=hidden])')
    .evaluateAll((items) =>
      items
        .filter((item) => item.checkVisibility())
        .map((item) => ({ box: item.getBoundingClientRect(), html: item.outerHTML.slice(0, 120) }))
        .filter(({ box }) => box.width > 1 && box.height < 40)
        .map(({ box, html }) => `${Math.round(box.height)}px ${html}`),
    );

for (const screen of [...financial, ...system])
  test(`redesign: ${screen} cabe na tela, com título, campos nomeados e toque confortável`, async ({
    page,
    context,
  }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await authenticate(context, system.includes(screen) ? 'administrador_ti' : 'financeiro');
    await visit(page, screen, month);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('.page-heading p')).not.toBeEmpty();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    expect(await unnamedFields(page)).toEqual([]);
    if (info.project.name === '390x844') {
      expect(await smallTargets(page)).toEqual([]);
      await page.setViewportSize({ width: 320, height: 640 });
      await expect.poll(() => overflow(page)).toBeLessThanOrEqual(0);
    }
    expect(errors).toEqual([]);
  });

test('redesign: o valor principal nunca quebra no meio do número', async ({ page, context }) => {
  await authenticate(context);
  const height = page.viewportSize()!.height;
  const current = page.viewportSize()!.width;
  await visit(page, 'dashboard', month);
  const value = page.locator('.sales-lead dd');
  await expect(value).toHaveText(/R\$/);
  for (const width of current > 900 ? [current, 1440, 1280, 1101, 1024] : [current, 360, 320]) {
    await page.setViewportSize({ width, height });
    const lines = await value.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const tile = node.closest('.sales-lead')!.getBoundingClientRect();
      return {
        count: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size,
        inside: range.getBoundingClientRect().right <= tile.right,
      };
    });
    expect(lines, `${width}px`).toEqual({ count: 1, inside: true });
    await expect.poll(() => overflow(page), `${width}px`).toBeLessThanOrEqual(0);
  }
});

test('redesign: período rápido aplica com um toque e o período em uso fica visível', async ({
  page,
  context,
}) => {
  await authenticate(context);
  await visit(page, 'dashboard');
  const periods = page.getByRole('group', { name: 'Período rápido' });
  const previous = periods.getByRole('button', { name: 'Mês anterior' });
  await expect(previous).toHaveAttribute('aria-pressed', 'false');
  await previous.click();
  await expect(previous).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/start=\d{4}-\d{2}-01/);
  await page.reload();
  await expect(previous).toHaveAttribute('aria-pressed', 'true');
  await expect(previous).toBeInViewport({ ratio: 1 });
  await periods.getByRole('button', { name: 'Ontem' }).click();
  await expect(previous).toHaveAttribute('aria-pressed', 'false');
});

test('redesign: atalhos do celular navegam e o menu devolve o foco ao fechar', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  await visit(page, 'dashboard');
  const shortcuts = page.getByRole('navigation', { name: 'Atalhos' });
  if (info.project.name !== '390x844') {
    await expect(shortcuts).toBeHidden();
    return;
  }
  await shortcuts.getByRole('link', { name: 'Quebras' }).click();
  await expect(page.locator('.page-heading h1')).toHaveText('Gerenciamento de quebras');
  await expect(shortcuts.getByRole('link', { name: 'Quebras' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const menu = shortcuts.getByRole('button', { name: 'Menu: abrir navegação' });
  const links = page.getByRole('navigation', { name: 'Navegação principal' });
  for (let i = 0; i < 2; i++) {
    await menu.click();
    await expect(links.getByRole('link', { name: 'Liquidez' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(links).toBeHidden();
    await expect(menu).toBeFocused();
  }
});

test('redesign: teclado alcança o conteúdo sem percorrer o menu', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name === '390x844', 'Navegação por teclado físico');
  await authenticate(context);
  await visit(page, 'dashboard');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Ir para o conteúdo' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  expect(
    await page.evaluate(() => document.querySelector('main')!.contains(document.activeElement)),
  ).toBe(true);
});

test('redesign: tema do sistema é aplicado antes da primeira pintura e a escolha permanece', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      (window as unknown as { early: string }).early = document.documentElement.dataset.theme ?? '';
    });
  });
  await page.goto('/login');
  const early = () => page.evaluate(() => (window as unknown as { early: string }).early);
  expect(await early()).toBe('dark');
  await page.getByRole('button', { name: 'Ativar tema claro' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  expect(await early()).toBe('light');
});

test('redesign: preferência por menos movimento desliga animações e transições', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await authenticate(context);
  await visit(page, 'dashboard');
  const moving = await page.evaluate(() =>
    [...document.querySelectorAll('*')]
      .filter((node) => {
        const style = getComputedStyle(node);
        const seconds = (value: string) => Math.max(...value.split(',').map(parseFloat));
        return (
          seconds(style.transitionDuration) > 0.01 ||
          (style.animationName !== 'none' && seconds(style.animationDuration) > 0.01)
        );
      })
      .map((node) => node.outerHTML.slice(0, 100)),
  );
  expect(moving).toEqual([]);
});

test('redesign: login avisa sobre Caps Lock e cabe em tela baixa', async ({ page }) => {
  const { width } = page.viewportSize()!;
  await page.setViewportSize({ width, height: 480 });
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const submit = page.getByRole('button', { name: 'Entrar', exact: true });
  await submit.scrollIntoViewIfNeeded();
  await expect(submit).toBeInViewport({ ratio: 1 });
  const password = page.getByLabel('Senha', { exact: true });
  const press = (caps: boolean) =>
    password.evaluate((field, on) => {
      field.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'a', bubbles: true, modifierCapsLock: on }),
      );
      field.dispatchEvent(
        new KeyboardEvent('keyup', { key: 'a', bubbles: true, modifierCapsLock: on }),
      );
    }, caps);
  await password.focus();
  await expect(page.getByText('Caps Lock')).toHaveCount(0);
  await press(true);
  await expect(page.getByText('Caps Lock')).toBeVisible();
  await press(false);
  await expect(page.getByText('Caps Lock')).toHaveCount(0);
});

test('redesign: nenhuma mensagem de login desloca o botão Entrar', async ({ page }) => {
  const { width, height } = page.viewportSize()!;
  for (const size of width < 500 ? [width, 320] : [width]) {
    await page.setViewportSize({ width: size, height });
    await page.goto('/login');
    await page.waitForLoadState('networkidle');
    const submit = page.getByRole('button', { name: 'Entrar', exact: true });
    const before = (await submit.boundingBox())!.y;
    for (const error of Object.values(loginErrors)) {
      await page.unroute('**/api/auth/login');
      await page.route('**/api/auth/login', (route) =>
        route.fulfill({ status: 401, json: { error } }),
      );
      await page.getByLabel('Usuário', { exact: true }).fill('qa');
      await page.getByLabel('Senha', { exact: true }).fill('exemplo');
      await submit.click();
      await expect(page.locator('#login-error')).toHaveText(error);
      expect((await submit.boundingBox())!.y, `${size}px ${error}`).toBe(before);
    }
  }
});

test('redesign: explicação do indicador não cobre o número nem impede abrir a próxima', async ({
  page,
  context,
}) => {
  await authenticate(context);
  await visit(page, 'dashboard', month);
  const tiles = page.locator('.report-metrics > div');
  for (let i = 0; i < (await tiles.count()); i++) {
    const tile = tiles.nth(i);
    await tile.locator('summary').click();
    const text = tile.locator('.metric-help > p');
    await expect(text).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator('.metric-help[open]')).toHaveCount(1);
    await expect
      .poll(async () => {
        const help = (await text.boundingBox())!;
        const value = (await tile.locator('dd').boundingBox())!;
        return help.y >= value.y + value.height - 1 || help.y + help.height <= value.y;
      })
      .toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('.metric-help[open]')).toHaveCount(0);
});

test('redesign: abrir o formulário não tira o foco de quem já começou a digitar', async ({
  page,
  context,
}) => {
  // Atrasa o quadro de animação para reproduzir um computador lento.
  await page.addInitScript(() => {
    window.requestAnimationFrame = (run) => window.setTimeout(() => run(performance.now()), 600);
  });
  await authenticate(context);
  await visit(page, 'despesas', month);
  const form = page.locator('form').filter({ hasText: 'Salvar despesa' });
  const amount = form.getByLabel('Valor (R$)', { exact: true });
  await page.getByRole('button', { name: 'Nova despesa' }).click();
  await amount.focus();
  await page.waitForTimeout(900);
  await expect(amount).toBeFocused();
  await page.keyboard.type('120.01');
  await expect(amount).toHaveValue('120.01');
  await expect(form.getByLabel('Descrição', { exact: true })).toHaveValue('');
});
