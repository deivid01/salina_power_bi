import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { hash, argon2id } from 'argon2';
import { qa, capture } from './helpers';
import { db } from '../../src/server/db';
import { loginErrors } from '../../src/domain/credentials';

test.afterAll(async () => {
  await db.$disconnect();
});

test.describe('envio nativo do login', () => {
  test.use({ javaScriptEnabled: false });

  test('login sem JavaScript usa POST e mostra aviso de credenciais inválidas', async ({
    page,
    context,
  }) => {
    await page.goto('/login?username=exemplo');
    await expect(page).toHaveURL(/\/login$/);
    const form = page.getByRole('form', { name: 'Entrar no Salina BI' });
    await expect(form).toHaveAttribute('method', 'post');
    await page.getByLabel('Usuário', { exact: true }).fill('qa-' + randomBytes(8).toString('hex'));
    await page.getByLabel('Senha', { exact: true }).fill(randomBytes(24).toString('hex'));
    const submitted = page.waitForResponse((response) =>
      response.url().endsWith('/api/auth/login'),
    );
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    const response = await submitted;
    expect(response.request().method()).toBe('POST');
    expect(response.status()).toBe(303);
    await expect(page).toHaveURL(/\/login\?erro=INVALID_LOGIN$/);
    await expect(page.getByRole('alert')).toHaveText(loginErrors.INVALID_LOGIN);
    const qaAccount = qa.users.find((entry) => entry.role === 'financeiro')!;
    await page.getByLabel('Usuário', { exact: true }).fill(qaAccount.email);
    await page.getByLabel('Senha', { exact: true }).fill(qa.password);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    expect((await context.request.get('/api/me')).ok()).toBe(true);
  });
});

test('login: composição, CSP e hidratação em Chromium limpo', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const response = await page.goto('/login');
  await page.waitForLoadState('networkidle');
  const csp = response!.headers()['content-security-policy'];
  expect(csp.includes("'unsafe-eval'")).toBe(process.env.QA_RUN5_MODE === 'development');
  expect(csp).toContain("frame-ancestors 'none'");
  await expect(page.getByRole('heading', { name: 'Salina BI', exact: true })).toBeVisible();
  await expect(page.getByLabel('Usuário', { exact: true })).toHaveAttribute(
    'autocomplete',
    'username',
  );
  await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute(
    'autocomplete',
    'current-password',
  );
  await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute('type', 'password');
  expect(await page.locator('body').getAttribute('cz-shortcut-listen')).toBeNull();
  const logo = page.getByRole('img', { name: 'Salina Supermercados' });
  expect(
    await logo.evaluate((img: HTMLImageElement) => {
      const style = getComputedStyle(img);
      const width =
        img.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const height =
        img.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      return Math.abs(width / height - img.naturalWidth / img.naturalHeight);
    }),
  ).toBeLessThan(0.03);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('body')).not.toContainText('Bem-vindo');
  await expect(page.locator('.login-brand')).toHaveCount(0);
  await capture(page, 'login-normal', info.project.name);
  await page.getByLabel('Usuário', { exact: true }).focus();
  await capture(page, 'login-foco', info.project.name);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setViewportSize(info.project.use.viewport!);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('usuário: digitação, colagem, seleção, cursor, espaços e IME', async ({ page }) => {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  const input = page.getByLabel('Usuário', { exact: true });
  await input.pressSequentially('ti');
  await expect(input).toHaveValue('TI');
  await input.fill('Ti');
  await expect(input).toHaveValue('TI');
  await input.fill('TI');
  await expect(input).toHaveValue('TI');
  await input.fill('');
  // insertText follows the browser input path used by clipboard insertion.
  await input.focus();
  await page.keyboard.insertText('ti');
  await expect(input).toHaveValue('TI');
  await input.fill('abcd');
  await input.evaluate((element: HTMLInputElement) => element.setSelectionRange(1, 3));
  await page.keyboard.insertText('xy');
  await expect(input).toHaveValue('AXYD');
  expect(await input.evaluate((element: HTMLInputElement) => element.selectionStart)).toBe(3);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.insertText('z');
  await expect(input).toHaveValue('AXZYD');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Delete');
  await expect(input).toHaveValue('AXD');
  await input.fill(' joão silva ');
  await expect(input).toHaveValue(' JOÃO SILVA ');
  await input.evaluate((element: HTMLInputElement) => {
    element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    element.value = 'ti';
    element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'ti' }));
  });
  await expect(input).toHaveValue('TI');
});

test('senha: alternância preserva valor, seleção, foco e ordem do teclado', async ({
  page,
}, info) => {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  const input = page.getByLabel('Senha', { exact: true });
  const sample = 'Exemplo de visualização';
  await input.fill(sample);
  await input.evaluate((element: HTMLInputElement) => element.setSelectionRange(2, 7));
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Mostrar senha' }).click();
    await expect(input).toHaveAttribute('type', 'text');
    await expect(input).toHaveValue(sample);
    await expect(input).toBeFocused();
    expect(
      await input.evaluate((element: HTMLInputElement) => [
        element.selectionStart,
        element.selectionEnd,
      ]),
    ).toEqual([2, 7]);
    if (i === 0) await capture(page, 'login-senha-exemplo-visivel', info.project.name);
    await page.getByRole('button', { name: 'Ocultar senha' }).click();
    await expect(input).toHaveAttribute('type', 'password');
    await expect(input).toHaveValue(sample);
  }
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Mostrar senha' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(input).toHaveAttribute('type', 'text');
  await expect(page.getByRole('button', { name: 'Ocultar senha' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(input).toHaveAttribute('type', 'password');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeFocused();
});

test('autenticação real QA: inválida, Enter, sessão, navegação e logout', async ({
  page,
  context,
}, info) => {
  const user = await db.user.create({
    data: {
      username: 'run5-' + randomBytes(6).toString('hex'),
      name: 'QA login',
      role: 'gerente_loja',
      storeIds: [1],
      passwordHash: await hash(qa.password, { type: argon2id }),
    },
  });
  try {
    await page.goto('/login');
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Usuário', { exact: true }).fill(user.username);
    const invalid = randomBytes(24).toString('hex');
    await page.getByLabel('Senha', { exact: true }).fill(invalid);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.locator('#login-error[role=alert]')).toHaveText(loginErrors.INVALID_LOGIN);
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel('Senha', { exact: true })).toHaveValue(invalid);
    await capture(page, 'login-erro', info.project.name);
    await page.getByLabel('Senha', { exact: true }).fill(qa.password);
    await page.getByLabel('Senha', { exact: true }).press('Enter');
    await expect(page).toHaveURL(/dashboard/);
    await page.reload();
    await expect(page.getByLabel('Filtros e comparações')).toBeVisible();
    expect((await context.request.get('/api/me')).status()).toBe(200);
    await page.goto('/despesas');
    await expect(page.getByLabel('Filtros globais')).toBeVisible();
    await page.getByRole('button', { name: 'Sair da conta' }).click();
    await expect(page).toHaveURL(/login/);
    expect((await context.request.get('/api/me')).status()).toBe(401);
  } finally {
    await db.user.delete({ where: { id: user.id } });
  }
});

test('conta desativada: mensagem só com senha correta, sem revelar usuário a desconhecidos', async ({
  page,
  context,
}) => {
  const username = 'qa-inactive-' + randomBytes(12).toString('hex');
  const inactive = await db.user.create({
    data: {
      username,
      email: username + '@qa.salina.invalid',
      name: 'QA inativo',
      role: 'gerente_loja',
      storeIds: [1, 3, 4, 5],
      active: false,
      passwordHash: await hash(qa.password, {
        type: argon2id,
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 1,
      }),
    },
  });
  try {
    await page.goto('/login');
    await page.getByLabel('Usuário', { exact: true }).fill(inactive.username);
    await page.getByLabel('Senha', { exact: true }).fill(qa.password);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.locator('#login-error[role=alert]')).toHaveText(
      'Esta conta está desativada. Entre em contato com a TI.',
    );
    expect((await context.request.get('/api/me')).status()).toBe(401);
    const response = await context.request.post('/api/auth/login', {
      headers: { Origin: process.env.QA_BASE_URL || 'http://127.0.0.1:3002' },
      data: { username: inactive.username, password: randomBytes(24).toString('hex') },
    });
    expect((await response.json()).code).toBe('INVALID_LOGIN');
  } finally {
    await db.user.delete({ where: { id: inactive.id } });
  }
});

test('loading, requisição única, indisponibilidade e recuperação sem perder campos', async ({
  page,
}, info) => {
  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Usuário', { exact: true }).fill('qa');
  await page.getByLabel('Senha', { exact: true }).fill('exemplo');
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requests = 0;
  await page.route('**/api/auth/login', async (route) => {
    requests++;
    await gate;
    await route.fulfill({
      status: 503,
      json: { error: loginErrors.UNAVAILABLE },
    });
  });
  const before = await page.getByRole('button', { name: 'Entrar', exact: true }).boundingBox();
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Entrando...' })).toBeDisabled();
  await capture(page, 'login-loading', info.project.name);
  await page.locator('form').evaluate((form: HTMLFormElement) => {
    form.requestSubmit();
    form.requestSubmit();
  });
  expect(requests).toBe(1);
  await expect(page.getByRole('button', { name: 'Entrando...' })).toBeDisabled();
  release();
  await expect(page.locator('#login-error[role=alert]')).toHaveText(loginErrors.UNAVAILABLE);
  await expect(page.getByLabel('Usuário', { exact: true })).toHaveValue('QA');
  await expect(page.getByLabel('Senha', { exact: true })).toHaveValue('exemplo');
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeEnabled();
  const after = await page.getByRole('button', { name: 'Entrar', exact: true }).boundingBox();
  expect(after?.y).toBe(before?.y);
  await page.unroute('**/api/auth/login');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.locator('#login-error[role=alert]')).toHaveText(loginErrors.INVALID_LOGIN);
});

test('usuário logado altera a própria senha, cancela sem rascunho e autentica com a nova', async ({
  page,
  context,
}, info) => {
  const username = 'run5-' + randomBytes(6).toString('hex');
  const currentPassword = randomBytes(24).toString('base64url');
  const newPassword = randomBytes(24).toString('base64url');
  const account = await db.user.create({
    data: {
      username,
      name: 'QA senha',
      role: 'gerente_loja',
      storeIds: [1],
      passwordHash: await hash(currentPassword, { type: argon2id }),
    },
  });
  try {
    await page.goto('/login');
    await page.getByLabel('Usuário', { exact: true }).fill(username);
    await page.getByLabel('Senha', { exact: true }).fill(currentPassword);
    await page.getByLabel('Senha', { exact: true }).press('Enter');
    await expect(page).toHaveURL(/dashboard/);
    await page.getByRole('button', { name: 'Alterar senha' }).click();
    const dialog = page.getByRole('dialog', { name: 'Alterar senha' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Senha atual', { exact: true })).toBeFocused();
    expect(
      await dialog.evaluate((element) => element.getBoundingClientRect().right <= innerWidth),
    ).toBe(true);
    await capture(page, 'alterar-senha-vazio', info.project.name);
    await dialog.getByLabel('Senha atual', { exact: true }).fill('descartar');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await page.getByRole('button', { name: 'Alterar senha' }).click();
    await expect(dialog.getByLabel('Senha atual', { exact: true })).toHaveValue('');
    await dialog.getByLabel('Senha atual', { exact: true }).fill('incorreta');
    await dialog.getByLabel('Nova senha', { exact: true }).fill(newPassword);
    await dialog.getByLabel('Confirmar nova senha', { exact: true }).fill(newPassword);
    await dialog.getByRole('button', { name: 'Salvar senha' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('A senha atual está incorreta.');
    await dialog.getByLabel('Senha atual', { exact: true }).fill(currentPassword);
    await dialog.getByLabel('Confirmar nova senha', { exact: true }).fill('divergente');
    await dialog.getByRole('button', { name: 'Salvar senha' }).click();
    await expect(dialog.getByRole('alert')).toHaveText(
      'A confirmação não corresponde à nova senha.',
    );
    await dialog.getByLabel('Confirmar nova senha', { exact: true }).fill(newPassword);
    await dialog.getByRole('button', { name: 'Salvar senha' }).click();
    await expect(dialog.getByRole('status')).toHaveText('Senha alterada.');
    await capture(page, 'alterar-senha-concluido', info.project.name);
    await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Alterar senha' })).toBeFocused();
    await page.reload();
    await expect(page.getByLabel('Filtros e comparações')).toBeVisible();
    await page.getByRole('button', { name: 'Sair da conta' }).click();
    await page.waitForURL(/login/);
    await page.getByLabel('Usuário', { exact: true }).fill(username);
    await page.getByLabel('Senha', { exact: true }).fill(newPassword);
    await page.getByLabel('Senha', { exact: true }).press('Enter');
    await expect(page).toHaveURL(/dashboard/);
    expect((await context.request.get('/api/me')).status()).toBe(200);
  } finally {
    await db.user.delete({ where: { id: account.id } });
  }
});
