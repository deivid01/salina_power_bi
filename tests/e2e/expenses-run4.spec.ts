import { test, expect } from '@playwright/test';
import { authenticate, capture, visit, selectStores } from './helpers';
import { db } from '../../src/server/db';
const period = 'start=2096-01-01&end=2096-01-31';
async function clear(expenses: string[], models: string[] = []) {
  await db.$transaction(async (tx) => {
    const rows = await tx.expense.findMany({
      where: { OR: [{ id: { in: expenses } }, { recurrenceId: { in: models } }] },
      select: { id: true },
    });
    await tx.expenseAllocation.deleteMany({ where: { expenseId: { in: rows.map((r) => r.id) } } });
    await tx.expense.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    await tx.recurringExpenseRevision.deleteMany({ where: { recurrenceId: { in: models } } });
    await tx.recurringExpense.deleteMany({ where: { id: { in: models } } });
  });
}
test.afterAll(async () => {
  await db.$disconnect();
});
test('run4: rateio igualitário, percentual e manual mantêm total e edição', async ({
  page,
  context,
}, info) => {
  await authenticate(context, 'visualizador');
  await visit(page, 'despesas', period);
  const form = page.locator('form.form-grid').first(),
    ids: string[] = [];
  try {
    await form.getByLabel('Descrição', { exact: true }).fill('QA RUN4 rateio navegador');
    await form.getByLabel('Centro de custo', { exact: true }).fill('QA RUN4');
    await form.getByLabel('Valor (R$)', { exact: true }).fill('100.01');
    await form.getByLabel(/^Distribuição/).selectOption('equal');
    await expect(form.locator('.allocation-preview tbody tr')).toHaveCount(4);
    await expect(form.locator('.allocation-preview')).toContainText('25,01');
    await form.getByLabel(/^Distribuição/).selectOption('percentage');
    for (const [i, v] of ['40', '30', '20', '10'].entries())
      await form.getByLabel(`Percentual da parcela ${i + 1} (%)`, { exact: true }).fill(v);
    await expect(form.locator('.allocation-preview')).toContainText('40,01');
    await form.getByLabel('Percentual da parcela 4 (%)', { exact: true }).fill('9');
    await expect(form.locator('.allocation-preview')).toContainText('100%');
    await form.getByLabel('Percentual da parcela 4 (%)', { exact: true }).fill('10');
    await capture(page, 'rateio-percentual', info.project.name);
    const created = page.waitForResponse(
      (r) => r.url().endsWith('/api/expenses') && r.request().method() === 'POST',
    );
    await form.getByRole('button', { name: 'Salvar despesa' }).click();
    ids.push((await (await created).json()).id);
    const row = page
      .locator('.expense-list tbody tr')
      .filter({ hasText: 'QA RUN4 rateio navegador' });
    await expect(row).toContainText('100,01');
    await row.getByRole('button', { name: 'Editar', exact: true }).click();
    await form.getByLabel(/^Distribuição/).selectOption('manual');
    for (const [i, v] of ['10.01', '20', '30', '40'].entries())
      await form.getByLabel(`Valor da parcela ${i + 1} (R$)`, { exact: true }).fill(v);
    await expect(form.locator('.allocation-preview')).toContainText('10,01');
    await form.getByRole('button', { name: 'Salvar despesa' }).click();
    await expect(form.getByLabel('Descrição', { exact: true })).toHaveValue('');
    await selectStores(page, [1]);
    await expect(row).toContainText('10,01');
    await capture(page, 'rateio-loja', info.project.name);
    expect(
      (
        await db.expense.findUniqueOrThrow({
          where: { id: ids[0] },
          include: { allocations: true },
        })
      ).allocations.map((p) => p.amount.toFixed(2)),
    ).toEqual(['10.01', '20.00', '30.00', '40.00']);
    await visit(page, 'auditoria');
    await page.getByText('Ver alterações', { exact: true }).first().click();
    await expect(page.locator('.audit-details pre').first()).toBeVisible();
    await capture(page, 'auditoria-despesas', info.project.name);
  } finally {
    await clear(ids);
  }
});
test('run4: corporativa sensível tem acesso completo e aparece uma vez no consolidado', async ({
  page,
  context,
}, info) => {
  await authenticate(context, 'gerente_loja');
  await visit(page, 'despesas', period);
  const form = page.locator('form.form-grid').first(),
    ids: string[] = [];
  try {
    await form.getByLabel('Descrição', { exact: true }).fill('QA RUN4 corporativa navegador');
    await form.getByLabel('Centro de custo', { exact: true }).fill('QA RUN4');
    await form.getByLabel('Valor (R$)', { exact: true }).fill('123.45');
    await form.getByLabel(/^Distribuição/).selectOption('corporate');
    await form.getByLabel('Classificar como sensível').check();
    const created = page.waitForResponse(
      (r) => r.url().endsWith('/api/expenses') && r.request().method() === 'POST',
    );
    await form.getByRole('button', { name: 'Salvar despesa' }).click();
    ids.push((await (await created).json()).id);
    await expect(page.locator('.expense-list tbody')).toContainText('Corporativa');
    await expect(page.locator('.expense-totals')).toContainText('123,45');
    await capture(page, 'despesa-corporativa', info.project.name);
    await selectStores(page, [3]);
    await expect(page.locator('.expense-list')).not.toContainText('QA RUN4 corporativa navegador');
  } finally {
    await clear(ids);
  }
});
test('run4: recorrência mensal gera sem duplicar, preserva histórico e permite pausa e encerramento', async ({
  page,
  context,
}, info) => {
  await authenticate(context);
  await visit(page, 'despesas', period);
  const form = page.locator('form.recurrence-form'),
    models: string[] = [];
  try {
    await form.getByLabel('Descrição', { exact: true }).fill('QA RUN4 recorrência navegador');
    await form.getByLabel('Centro de custo', { exact: true }).fill('QA RUN4');
    await form.getByLabel('Valor (R$)', { exact: true }).fill('100.01');
    await form.getByLabel(/^Distribuição/).selectOption('equal');
    await form.getByLabel('Dia do vencimento').fill('31');
    await form.getByLabel('Competência inicial').fill('2096-01');
    await form.getByLabel('Competência final (opcional)').fill('2096-12');
    const created = page.waitForResponse(
      (r) => r.url().endsWith('/api/recurrences') && r.request().method() === 'POST',
    );
    await form.getByRole('button', { name: 'Salvar modelo' }).click();
    models.push((await (await created).json()).id);
    const row = page
      .locator('.recurrence-list tbody tr')
      .filter({ hasText: 'QA RUN4 recorrência navegador' });
    await row.getByRole('button', { name: 'Prévia e geração' }).click();
    await page.getByLabel('Gerar de').fill('2096-01');
    await page.getByLabel('Gerar até').fill('2096-03');
    await page.getByRole('button', { name: 'Conferir competências' }).click();
    await expect(page.locator('.recurrence-generation tbody')).toContainText('29/02/2096');
    await capture(page, 'recorrencia-previa', info.project.name);
    await page.getByRole('button', { name: 'Gerar despesas', exact: true }).click();
    await expect(page.locator('.recurrence-list .notice')).toContainText('3 lançamento(s)');
    await page.getByRole('button', { name: 'Gerar despesas', exact: true }).click();
    await expect(page.locator('.recurrence-list .notice')).toContainText('0 lançamento(s)');
    expect(await db.expense.count({ where: { recurrenceId: models[0] } })).toBe(3);
    await row.getByRole('button', { name: 'Editar modelo' }).click();
    await form.getByLabel('Valor (R$)', { exact: true }).fill('120.01');
    await form.getByLabel('Vigência da alteração').fill('2096-04');
    await form.getByRole('button', { name: 'Salvar modelo' }).click();
    await expect(row).toContainText('120,01');
    expect(
      (await db.expense.findMany({ where: { recurrenceId: models[0] } })).every(
        (r) => r.amount.toFixed(2) === '100.01',
      ),
    ).toBe(true);
    await row.getByRole('button', { name: 'Pausar', exact: true }).click();
    await expect(row).toContainText('Pausada');
    await row.getByRole('button', { name: 'Reativar', exact: true }).click();
    await expect(row).toContainText('Ativa');
    await page.getByRole('button', { name: 'Ativar tema escuro' }).click();
    await capture(page, 'recorrencia-escura', info.project.name);
    await page.getByRole('button', { name: 'Ativar tema claro' }).click();
    page.once('dialog', (d) => d.accept());
    await row.getByRole('button', { name: 'Encerrar', exact: true }).click();
    await expect(row).toContainText('Encerrada');
    await expect(page.locator('.expense-list')).toContainText('Recorrente');
  } finally {
    await clear([], models);
  }
});
