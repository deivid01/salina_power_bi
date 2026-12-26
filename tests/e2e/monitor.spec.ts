import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { startMonitor } from '../../src/monitor/server';
import type { Reading } from '../../src/monitor/types';
import { db } from '../../src/server/db';
import { freshReading } from '../monitor/sample';
import { authenticate, capture, qa } from './helpers';

let reading: Reading;
let folder = '';
let base = '';
let monitor: Awaited<ReturnType<typeof startMonitor>>;

test.beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'monitor-e2e-'));
  const now = Math.floor(Date.now() / 60000);
  // Uma semana com um intervalo sem medição, para conferir a falha na linha.
  const points = Array.from({ length: 7 * 1440 }, (_, i) => {
    const t = now - 7 * 1440 + i;
    const day = Math.sin((t / 1440) * 2 * Math.PI);
    return {
      t,
      cpu: 12 + 8 * day + (i % 7),
      memory: 44 + 3 * day,
      disk: 71 + i / 10080,
      received: 6 + 4 * day,
      sent: 3 + 2 * day,
      web: 9 + (i % 5),
      postgres: 4 + (i % 3),
      connections: 9,
      solidus: 0.5 + (i % 4) / 10,
    };
  }).filter(({ t }) => t < now - 300 || t > now - 180);
  await writeFile(
    join(folder, 'history.jsonl'),
    points.map((point) => JSON.stringify(point) + '\n').join(''),
  );
  reading = freshReading();
  monitor = await startMonitor({
    port: 0,
    folder,
    collect: async () => structuredClone(reading),
    every: 200,
  });
  base = `http://127.0.0.1:${(monitor.server.address() as AddressInfo).port}`;
  process.env.APP_URL = base;
});
test.beforeEach(() => {
  reading = freshReading();
});
test.afterAll(async () => {
  await monitor.stop();
  await rm(folder, { recursive: true, force: true });
  await db.$disconnect();
});

const url = () => base + '/resourcemonitor';
const headline = (page: Page) => page.locator('.monitor-headline h2');
// Adianta a consulta que a página faria em até 15 segundos.
async function show(page: Page, next: Partial<Reading>) {
  reading = { ...freshReading(), ...next };
  await page.waitForTimeout(700);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
}
async function fits(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

test('a TI entra pelo próprio monitor, vê tudo em ordem e sai', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    // A primeira consulta sem sessão responde 401, e o navegador a registra.
    if (message.type() === 'error' && !message.text().includes('401')) errors.push(message.text());
  });
  await page.goto(url());
  await expect(page.getByRole('heading', { name: 'Monitor de recursos' })).toBeVisible();
  await capture(page, 'monitor-entrada', info.project.name);
  const user = qa.users.find(({ role }) => role === 'administrador_ti')!;
  await page.getByLabel('Usuário').fill(user.email);
  await page.getByLabel('Senha', { exact: true }).fill(qa.password);
  await page.getByRole('button', { name: 'Entrar' }).click();

  await expect(headline(page)).toHaveText('Tudo em ordem');
  for (const name of [
    'Máquina virtual',
    'Serviços do BI',
    'PostgreSQL',
    'Solidus (Oracle)',
    'Histórico',
    'Ocorrências',
    'Erros nos registros',
  ])
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.getByRole('meter', { name: 'Memória', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '44',
  );
  await expect(
    page.getByRole('row', { name: /^Leitura do Solidus salina-bi-worker/ }),
  ).toContainText('Em execução');
  await expect(page.locator('.analytics-chart svg')).toHaveCount(6);
  await fits(page);
  await capture(page, 'monitor-normal', info.project.name);
  await page.getByRole('button', { name: 'Ativar tema escuro' }).click();
  await capture(page, 'monitor-escuro', info.project.name);

  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('quem não é da TI não entra e não recebe dado nenhum', async ({ page, context }, info) => {
  await page.goto(url());
  const user = qa.users.find(({ role }) => role === 'gerente_loja')!;
  await page.getByLabel('Usuário').fill(user.email);
  await page.getByLabel('Senha', { exact: true }).fill(qa.password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'O monitor é restrito ao perfil Administrador (TI).',
  );
  expect((await context.cookies()).filter(({ name }) => name === 'salina_session')).toEqual([]);

  // Já conectado no painel com outro perfil.
  await authenticate(context, 'diretoria');
  await page.reload();
  await expect(page.getByText('Sem permissão')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Máquina virtual' })).toHaveCount(0);
  await fits(page);
  await capture(page, 'monitor-sem-permissao', info.project.name);
});

test('uma queda aparece no topo e some quando o serviço volta', async ({ page, context }, info) => {
  await authenticate(context, 'administrador_ti');
  await page.goto(url());
  await expect(headline(page)).toHaveText('Tudo em ordem');
  const services = freshReading().services!.map((service) =>
    service.name === 'PostgreSQL' ? { ...service, state: 'failed' as const } : service,
  );
  await show(page, {
    services,
    postgres: { ok: false, latency: null, error: 'ECONNREFUSED', details: null },
    solidus: null,
    web: { ok: false, latency: null, error: 'HTTP 503' },
  });
  await expect(headline(page)).toHaveText('Há um problema crítico');
  const list = page.locator('.monitor-summary li');
  await expect(list.filter({ hasText: 'Conexão com o PostgreSQL' })).toContainText(
    'recusou a conexão',
  );
  await expect(list.filter({ hasText: 'Resposta do painel' })).toContainText('HTTP 503');
  await expect(
    page.getByRole('region', { name: 'PostgreSQL' }).getByText('Sem conexão'),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Ocorrências' })).toContainText('Em aberto');
  await fits(page);
  await capture(page, 'monitor-queda', info.project.name);

  await show(page, {});
  await expect(headline(page)).toHaveText('Tudo em ordem');
  await expect(page.getByRole('region', { name: 'Ocorrências' })).not.toContainText('Em aberto');
});

test('medição que falha fica sem valor, e nunca vira zero nem derruba a tela', async ({
  page,
  context,
}, info) => {
  await authenticate(context, 'administrador_ti');
  await page.goto(url());
  await expect(headline(page)).toHaveText('Tudo em ordem');
  await show(
    page,
    Object.fromEntries(Object.keys(reading).map((name) => [name, null])) as Partial<Reading>,
  );
  await expect(headline(page)).toHaveText('Há pontos de atenção');
  await expect(page.getByText('O monitor não conseguiu medir agora.').first()).toBeVisible();
  await expect(page.getByRole('meter')).toHaveCount(0);
  await fits(page);
  await capture(page, 'monitor-sem-medicao', info.project.name);
});

test('monitor mudo: a página avisa, mantém os últimos dados e volta sozinha', async ({
  page,
  context,
}) => {
  await authenticate(context, 'administrador_ti');
  await page.goto(url());
  await expect(headline(page)).toHaveText('Tudo em ordem');
  // O nginx responde com uma página própria quando o serviço está parado.
  await page.route('**/api/status', (route) =>
    route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>502 Bad Gateway</h1>' }),
  );
  await show(page, {});
  await expect(page.getByRole('alert')).toContainText('O monitor não respondeu.');
  await expect(page.getByRole('heading', { name: 'Máquina virtual' })).toBeVisible();
  await page.unroute('**/api/status');
  await show(page, {});
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('o histórico troca de período e mostra a falha de medição como intervalo vazio', async ({
  page,
  context,
}) => {
  await authenticate(context, 'administrador_ti');
  await page.goto(url());
  const region = page.getByRole('region', { name: 'Histórico' });
  const rows = region.locator('.chart-block').first().locator('tbody tr');
  for (const [name, count] of [
    ['24 horas', 96],
    ['1 hora', 60],
    ['7 dias', 84],
    ['24 horas', 96],
  ] as const) {
    await region.getByRole('button', { name, exact: true }).click();
    await expect(rows).toHaveCount(count);
    await expect(region).toHaveAttribute('aria-busy', 'false');
  }
  await expect(rows.filter({ hasText: 'Indisponível' }).first()).toBeAttached();
});

test('o BI não tem link nem menção ao monitor', async ({ page, context }) => {
  await authenticate(context, 'administrador_ti');
  for (const path of ['/dashboard', '/integracao', '/administracao']) {
    await page.goto((process.env.QA_BASE_URL || 'http://127.0.0.1:3002') + path);
    await expect(page.locator('.page-heading h1')).toBeVisible();
    const html = await page.content();
    expect(html).not.toContain('resourcemonitor');
    expect(html).not.toMatch(/monitor de recursos/i);
  }
});
