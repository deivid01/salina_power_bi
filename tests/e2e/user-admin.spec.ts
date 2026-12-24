import { randomBytes } from 'node:crypto';
import { argon2id, hash } from 'argon2';
import { expect, test, type Page } from '@playwright/test';
import { db } from '../../src/server/db';
import { authenticate, capture, visit } from './helpers';

const secret = () => randomBytes(24).toString('base64url');
let account: { id: string; username: string; name: string };

test.beforeEach(async () => {
  const code = randomBytes(5).toString('hex');
  account = await db.user.create({
    data: {
      username: `aa-${code}`,
      // A lista é paginada por nome: o prefixo mantém a conta na primeira página.
      name: `AA QA ${code}`,
      role: 'gerente_loja',
      storeIds: [1],
      passwordHash: await hash(secret(), { type: argon2id }),
    },
  });
});
test.afterEach(async () => {
  await db.user.delete({ where: { id: account.id } });
});
test.afterAll(async () => {
  await db.$disconnect();
});

const rowOf = (page: Page) => page.getByRole('row').filter({ hasText: account.username });

test('desativar pede confirmação, cancelar não altera e confirmar desativa', async ({
  page,
  context,
}, info) => {
  await authenticate(context, 'administrador_ti');
  await visit(page, 'administracao');
  let writes = 0;
  page.on('request', (request) => {
    if (request.method() === 'PATCH') writes++;
  });
  const row = rowOf(page);
  const open = row.getByRole('button', { name: 'Desativar' });
  const dialog = page.getByRole('dialog', { name: `Desativar a conta de ${account.name}?` });
  for (const leave of ['Cancelar', 'Escape']) {
    await open.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    if (leave === 'Escape') await page.keyboard.press('Escape');
    else await dialog.getByRole('button', { name: leave }).click();
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
  }
  expect(writes).toBe(0);
  await open.click();
  await capture(page, 'desativar-confirmacao', info.project.name);
  await dialog.getByRole('button', { name: 'Desativar conta' }).click();
  await expect(row.getByText('Inativo', { exact: true })).toBeVisible();
  await expect(page.locator('.notice')).toContainText(`Conta de ${account.name} desativada.`);
  expect((await db.user.findUniqueOrThrow({ where: { id: account.id } })).active).toBe(false);
  await row.getByRole('button', { name: 'Ativar', exact: true }).click();
  await expect(row.getByText('Ativo', { exact: true })).toBeVisible();
  expect(writes).toBe(2);
});

test('senha redefinida obriga a troca antes de qualquer tela', async ({
  page,
  context,
  browser,
}, info) => {
  await authenticate(context, 'administrador_ti');
  await visit(page, 'administracao');
  await rowOf(page).getByRole('button', { name: 'Redefinir senha' }).click();
  const dialog = page.getByRole('dialog', { name: `Redefinir senha de ${account.name}` });
  const password = dialog.getByLabel('Senha padrão', { exact: true });
  const confirmation = dialog.getByLabel('Confirmar senha padrão');
  const submit = dialog.getByRole('button', { name: 'Redefinir senha' });
  const next = secret();
  await expect(password).toBeFocused();
  await password.fill(next);
  await confirmation.fill(next + 'x');
  await submit.click();
  await expect(dialog.getByRole('alert')).toHaveText('A confirmação não corresponde à nova senha.');
  await dialog.getByLabel('Mostrar senha').check();
  await expect(password).toHaveAttribute('type', 'text');
  await dialog.getByLabel('Mostrar senha').uncheck();
  await expect(password).toHaveAttribute('type', 'password');
  await expect(password).toHaveValue(next);
  await capture(page, 'redefinir-senha', info.project.name);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  await confirmation.fill(next);
  await submit.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.notice')).toContainText(`Senha de ${account.name} redefinida.`);

  const other = await browser.newContext();
  const login = await other.newPage();
  await login.goto('/login');
  await login.waitForLoadState('networkidle');
  await login.getByLabel('Usuário', { exact: true }).fill(account.username);
  await login.getByLabel('Senha', { exact: true }).fill(next);
  await login.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(login.getByRole('heading', { name: 'Crie sua senha' })).toBeVisible();
  // Digitar outro endereço ou chamar a API não contorna a troca.
  for (const path of ['/dashboard', '/administracao', '/']) {
    await login.goto(path);
    await expect(login).toHaveURL(/\/trocar-senha$/);
  }
  expect((await other.request.get('/api/users')).status()).toBe(403);
  await capture(login, 'primeiro-acesso', info.project.name);
  const save = login.getByRole('button', { name: 'Salvar senha' });
  const fill = async (current: string, value: string, repeat = value) => {
    await login.getByLabel('Senha padrão').fill(current);
    await login.getByLabel('Nova senha', { exact: true }).fill(value);
    await login.getByLabel('Confirmar nova senha').fill(repeat);
    await save.click();
  };
  await fill(next, next);
  await expect(login.locator('.first-password [role=alert]')).toHaveText(
    'Escolha uma senha diferente da atual.',
  );
  await fill('senha-incorreta-qualquer', secret());
  await expect(login.locator('.first-password [role=alert]')).toHaveText(
    'A senha atual está incorreta.',
  );
  const personal = 'qwerty';
  await fill(next, personal, personal + 'x');
  await expect(login.locator('.first-password [role=alert]')).toHaveText(
    'A confirmação não corresponde à nova senha.',
  );
  await fill(next, personal);
  await expect(login.locator('.page-heading h1')).toBeVisible();
  await login.goto('/trocar-senha');
  await expect(login).toHaveURL(/\/dashboard$/);
  expect((await db.user.findUniqueOrThrow({ where: { id: account.id } })).mustChangePassword).toBe(
    false,
  );
  await other.close();
  await visit(page, 'auditoria');
  await expect(page.getByText(/^Página 1 de/)).toBeVisible();
  // Outras leituras também são auditadas e podem levar o registro para as páginas seguintes.
  const record = page
    .getByRole('row')
    .filter({ hasText: account.id })
    .filter({ hasText: 'Redefinição de senha' });
  const following = page.getByRole('button', { name: 'Próxima' });
  while (!(await record.count()) && (await following.isEnabled())) await following.click();
  await expect(record).toBeVisible();
});

test('conta comum edita, mas não vê ativar, desativar nem redefinir senha', async ({
  page,
  context,
}, info) => {
  await authenticate(context, 'diretoria');
  await visit(page, 'administracao');
  await expect(rowOf(page).getByRole('button', { name: 'Editar' })).toBeVisible();
  for (const name of ['Ativar', 'Desativar', 'Redefinir senha'])
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  await db.user.update({ where: { id: account.id }, data: { active: false } });
  await page.reload();
  await expect(rowOf(page).getByText('Inativo', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ativar', exact: true })).toHaveCount(0);
  const options = page.locator('form.form-grid').first().getByLabel('Perfil').locator('option');
  await expect(options).toHaveText(['Selecione', 'Diretoria', 'Gerente de loja']);
  await capture(page, 'usuarios-conta-comum', info.project.name);
});

test('cadastra, consulta, edita e encontra uma conta', async ({ page, context }, info) => {
  await authenticate(context, 'administrador_ti');
  await visit(page, 'administracao');
  const code = randomBytes(5).toString('hex');
  const username = `zz-${code}`;
  try {
    await page.getByRole('button', { name: 'Novo usuário' }).click();
    const form = page.locator('form.form-grid').first();
    await expect(form.getByLabel('Nome', { exact: true })).toBeFocused();
    await form.getByRole('button', { name: 'Cadastrar usuário' }).click();
    await expect(form.locator('.field-error')).toHaveCount(4);
    await expect(form.getByLabel('Perfil').locator('option')).toHaveText([
      'Selecione',
      'Administrador (TI)',
      'Diretoria',
      'Gerente de loja',
    ]);
    await form.getByLabel('Nome', { exact: true }).fill(`ZZ Pessoa ${code}`);
    await form.getByLabel('Nome de usuário').fill(username);
    await form.getByLabel('E-mail (opcional)').fill('sem-arroba');
    await form.getByLabel('Perfil').selectOption('gerente_loja');
    await form.getByLabel('Senha padrão').fill(secret());
    await form.getByRole('button', { name: 'Cadastrar usuário' }).click();
    await expect(form.locator('.field-error')).toHaveText('Informe um e-mail válido.');
    await form.getByLabel('E-mail (opcional)').fill(`${username}@qa.invalid`);
    await form.getByRole('button', { name: 'Cadastrar usuário' }).click();
    await expect(page.locator('.notice')).toContainText('troca a senha padrão por uma pessoal');
    await expect(form.getByLabel('Nome', { exact: true })).toHaveValue('');
    await expect(form.locator(':user-invalid')).toHaveCount(0);
    const created = await db.user.findUniqueOrThrow({ where: { username } });
    expect(created.mustChangePassword).toBe(true);

    await page.getByLabel('Pesquisar usuário').fill(`pessoa ${code}`);
    await page.getByLabel('Situação').selectOption('pending');
    const row = page.getByRole('row').filter({ hasText: username });
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(row.getByText('Senha padrão', { exact: true })).toBeVisible();
    await expect(row.getByText('Nunca acessou')).toBeVisible();
    await row.getByRole('button', { name: 'Ver', exact: true }).click();
    const details = page.getByRole('dialog', { name: 'Dados do usuário' });
    await expect(details).toContainText(`${username}@qa.invalid`);
    await expect(details).toContainText('Padrão, com troca pendente');
    await capture(page, 'usuario-dados', info.project.name);
    await details.getByRole('button', { name: 'Editar' }).click();
    const edit = page.getByRole('dialog', { name: `Editar ZZ Pessoa ${code}` });
    await expect(edit.getByLabel('Nome', { exact: true })).toBeFocused();
    await edit.getByLabel('Perfil').selectOption('diretoria');
    await edit.getByLabel('Nome de usuário').fill(account.username);
    await edit.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(edit.getByRole('alert')).toHaveText('Este nome de usuário já está em uso.');
    await capture(page, 'usuario-edicao', info.project.name);
    await edit.getByLabel('Nome de usuário').fill(username);
    await edit.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(edit).toHaveCount(0);
    await expect(row.getByText('Diretoria', { exact: true })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Ver', exact: true })).toBeFocused();
    await page.getByLabel('Situação').selectOption('off');
    await expect(row).toHaveCount(0);
  } finally {
    await db.user.deleteMany({ where: { username } });
  }
});
