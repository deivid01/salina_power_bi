import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { authenticate, capture } from './helpers';
import { db } from '../../src/server/db';

// Cada largura usa uma loja, para que os testes em paralelo não enxerguem a leitura do outro.
const storeOf = (info: TestInfo) =>
  ({ '1920x1080': 1, '1366x768': 3, '820x1180': 4, '390x844': 5 })[info.project.name]!;
const day = '2026-11-03';
const heartbeat = 'worker-heartbeat';
const started = new Date();
const coverage = (storeId: number, date = day) => ({ date_storeId: { date, storeId } });

const refreshButton = (page: Page) =>
  page.getByRole('button', { name: /^Atualiz(ar|ando) vendas/ });
const reading = (page: Page) => page.locator('.sales-primary .report-status');
const url = (store: number, start = day, end = day) =>
  `/dashboard?start=${start}&end=${end}&store=${store}`;

// O processamento não roda nestes testes: o sinal de vida e o resultado são gravados no banco de QA.
async function beat() {
  const value = { at: new Date().toISOString(), connection: 'connected' };
  await db.setting.upsert({
    where: { key: heartbeat },
    create: { key: heartbeat, value },
    update: { value },
  });
}
const jobsOf = (storeId: number) =>
  db.syncJob.findMany({
    where: { type: 'refresh', storeIds: { has: storeId }, createdAt: { gte: started } },
    orderBy: { createdAt: 'desc' },
  });
const finish = (id: string, status: string) =>
  db.syncJob.update({
    where: { id },
    data: { status, activeKey: null, finishedAt: new Date() },
  });

test.beforeEach(async ({ context }) => {
  await authenticate(context);
  await beat();
});
test.afterEach(async ({}, info) => {
  const where = {
    type: 'refresh',
    storeIds: { has: storeOf(info) },
    createdAt: { gte: started },
  };
  await db.syncBatch.deleteMany({ where: { job: where } });
  await db.syncJob.deleteMany({ where });
});
test.afterAll(async () => {
  await db.$disconnect();
});

test('Atualizar vendas faz uma leitura por vez e só libera quando a tela mostra a venda nova', async ({
  page,
  context,
}, info) => {
  const storeId = storeOf(info);
  const before = await db.syncCoverage.findUniqueOrThrow({ where: coverage(storeId) });
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/sales/refresh') && request.method() === 'POST')
      posts.push(request.postData()!);
  });
  await page.goto(url(storeId));
  const button = refreshButton(page);
  await expect(button).toBeEnabled();
  await expect(button).toHaveText('Atualizar vendas');
  await capture(page, 'atualizar-vendas', info.project.name);

  await button.evaluate((element: HTMLButtonElement) => {
    element.click();
    element.click();
    element.click();
  });
  await expect(button).toBeDisabled();
  await expect(button).toHaveText('Atualizando vendas…');
  await expect(button).toHaveAttribute('aria-busy', 'true');
  await button.click({ force: true, timeout: 1000 }).catch(() => {});
  await expect.poll(async () => (await jobsOf(storeId)).length).toBe(1);
  expect(posts).toHaveLength(1);
  expect(JSON.parse(posts[0])).toEqual({ start: day, end: day, storeIds: [storeId] });
  await capture(page, 'atualizando-vendas', info.project.name);

  // Recarregar ou abrir outra aba com o mesmo dia não devolve o botão.
  await page.reload();
  await expect(button).toHaveText('Atualizando vendas…');
  await expect(button).toBeDisabled();
  const other = await context.newPage();
  await other.goto(url(storeId, '2026-11-01', '2026-11-04'));
  await expect(refreshButton(other)).toHaveText('Atualizando vendas…');
  await expect(refreshButton(other)).toBeDisabled();
  await other.close();

  // A leitura termina, mas a consulta da tela demora: o botão continua preso até os valores chegarem.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let asked = false;
  await page.route('**/api/sales?*', async (route) => {
    asked = true;
    await held;
    await route.continue();
  });
  const completedAt = new Date('2026-12-24T12:36:49.000Z');
  try {
    await db.syncCoverage.update({ where: coverage(storeId), data: { completedAt } });
    await finish((await jobsOf(storeId))[0].id, 'success');
    await expect.poll(() => asked).toBe(true);
    await page.waitForTimeout(500);
    await expect(button).toBeDisabled();
    await expect(reading(page)).not.toContainText('09:36:49');
    release();
    await expect(button).toBeEnabled();
    expect(await reading(page).innerText()).toContain('Leitura do Solidus em 24/12/2026, 09:36:49');
    await expect(button).toHaveText('Atualizar vendas');
    expect(posts).toHaveLength(1);
  } finally {
    release();
    await db.syncCoverage.update({
      where: coverage(storeId),
      data: { completedAt: before.completedAt },
    });
  }
});

test('falha na leitura avisa, mantém os valores e devolve o botão', async ({ page }, info) => {
  const storeId = storeOf(info);
  await page.goto(url(storeId));
  const button = refreshButton(page);
  const sales = page.locator('.sales-lead dd');
  const value = await sales.innerText();
  await button.click();
  await expect.poll(async () => (await jobsOf(storeId)).length).toBe(1);
  const [job] = await jobsOf(storeId);
  await db.syncBatch.updateMany({
    where: { jobId: job.id },
    data: { errorCode: 'ORA-12541', nextAttemptAt: new Date(Date.now() + 30000) },
  });
  await expect(reading(page)).toContainText(
    'O Solidus não respondeu. Nova tentativa em instantes.',
  );
  await expect(button).toBeDisabled();
  await finish(job.id, 'failed');
  await expect(reading(page)).toContainText('Não foi possível ler o Solidus agora.');
  await expect(button).toBeEnabled();
  await expect(sales).toHaveText(value);
  await capture(page, 'atualizar-vendas-falha', info.project.name);
  await button.click();
  await expect(reading(page)).not.toContainText('Não foi possível ler o Solidus agora.');
  await expect.poll(async () => (await jobsOf(storeId)).length).toBe(2);
});

test('aviso de falha sai com uma leitura mais nova do dia, mas fica quando faltam outros dias', async ({
  page,
}, info) => {
  const storeId = storeOf(info);
  const before = await db.syncCoverage.findUniqueOrThrow({ where: coverage(storeId) });
  const failure = page.locator('.sales-primary .report-error');
  try {
    for (const [start, minute, remains] of [
      [day, '40', false],
      ['2026-11-02', '41', true],
    ] as const) {
      await page.goto(url(storeId, start, day));
      await refreshButton(page).click();
      await expect
        .poll(async () => (await jobsOf(storeId)).filter((job) => job.activeKey).length)
        .toBe(1);
      await finish((await jobsOf(storeId))[0].id, 'failed');
      await expect(failure).toBeVisible();
      await db.syncCoverage.update({
        where: coverage(storeId),
        data: { completedAt: new Date(`2026-12-24T12:${minute}:00.000Z`) },
      });
      // Exibir seções consulta as vendas de novo, sem esperar a próxima atualização da tela.
      await page.getByRole('button', { name: 'Exibir seções' }).click();
      await expect(reading(page)).toContainText(`09:${minute}:00`);
      await expect(failure).toHaveCount(remains ? 1 : 0);
    }
    await expect(failure).toHaveText(
      'Não foi possível reler todo o período no Solidus. Tente novamente.',
    );
  } finally {
    await db.syncCoverage.update({
      where: coverage(storeId),
      data: { completedAt: before.completedAt },
    });
  }
});

test('pedido recusado mostra o motivo e devolve o botão', async ({ page }, info) => {
  const message = 'A leitura do Solidus está parada. Avise a TI para reiniciar o processamento.';
  await page.route('**/api/sales/refresh', (route) =>
    route.fulfill({ status: 409, json: { code: 'WORKER_OFFLINE', error: message } }),
  );
  await page.goto(url(storeOf(info)));
  await refreshButton(page).click();
  await expect(reading(page)).toContainText(message);
  await expect(refreshButton(page)).toBeEnabled();
  await expect(refreshButton(page)).toHaveText('Atualizar vendas');
});

test('período acima de 31 dias explica por que o botão está apagado', async ({ page }, info) => {
  await page.goto(url(storeOf(info), '2026-10-01', '2026-11-04'));
  await expect(refreshButton(page)).toBeDisabled();
  await expect(refreshButton(page)).toHaveText('Atualizar vendas');
  await expect(reading(page)).toContainText('A atualização manual atende períodos de até 31 dias.');

  // Leituras em falta são mais importantes que o limite do botão.
  await page.route('**/api/sales?*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), missingCount: 3 } });
  });
  await page.route('**/api/coverage', (route) => route.fulfill({ json: { jobs: [] } }));
  await page.reload();
  await expect(reading(page)).toContainText('Faltam 3 leituras de dia e loja.');
  await expect(refreshButton(page)).toBeDisabled();
});

test('o aviso de hoje mostra a hora da leitura e o intervalo configurado', async ({
  page,
}, info) => {
  const storeId = storeOf(info);
  const today = '2026-11-04';
  const before = await db.syncCoverage.findUniqueOrThrow({ where: coverage(storeId, today) });
  await page.clock.setFixedTime(new Date('2026-11-04T12:36:00.000Z'));
  await page.route('**/api/sales/refresh?*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), automatic: true, intervalMinutes: 2 },
    });
  });
  try {
    await db.syncCoverage.update({
      where: coverage(storeId, today),
      data: { completedAt: new Date('2026-11-04T12:34:49.000Z') },
    });
    await page.goto(url(storeId, today, today));
    await expect(reading(page)).toHaveText('Leitura do Solidus às 09:34:49, a cada 2 minutos');
    await expect(page.getByRole('heading', { name: 'Vendas de hoje' })).toBeVisible();
    await capture(page, 'aviso-de-hoje', info.project.name);
    const width = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      document.documentElement.clientWidth,
    ]);
    expect(width[0]).toBeLessThanOrEqual(width[1]);
  } finally {
    await db.syncCoverage.update({
      where: coverage(storeId, today),
      data: { completedAt: before.completedAt },
    });
  }
});
