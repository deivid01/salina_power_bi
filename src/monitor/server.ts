import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ZodError } from 'zod';
import { themeScript } from '@/components/ui/theme-script';
import { allowedOrigins } from '@/server/config';
import { db } from '@/server/db';
import { ApiError } from '@/server/errors';
import {
  SESSION_COOKIE,
  actorOf,
  closeSession,
  findSession,
  openSession,
  sessionCookie,
  verifyLogin,
} from '@/server/session';
import { allow, createAccess } from './access';
import { logFailure } from './collect';
import { shareUsed } from './format';
import { History, Incidents, type Sample } from './history';
import { evaluate, overall } from './rules';
import type { Range, Reading, Snapshot } from './types';

export const root = '/resourcemonitor';
const ranges = new Set<string>(['1h', '24h', '7d'] satisfies Range[]);
const hash = (value: string | Buffer, algorithm = 'sha256') =>
  createHash(algorithm).update(value).digest('base64');
const headers = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': `default-src 'self'; script-src 'self' 'sha256-${hash(themeScript)}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
};

type Asset = { type: string; body: Buffer; compressed: Buffer | null };
async function loadAssets(folder: string) {
  const files = {
    'app.js': 'text/javascript; charset=utf-8',
    'app.css': 'text/css; charset=utf-8',
    'logo.png': 'image/png',
    'favicon.ico': 'image/x-icon',
  };
  const assets = new Map<string, Asset>();
  const digest = createHash('sha256');
  for (const [name, type] of Object.entries(files)) {
    const body = await readFile(join(folder, name));
    digest.update(body);
    assets.set(name, { type, body, compressed: type.startsWith('text/') ? gzipSync(body) : null });
  }
  return { assets, version: digest.digest('hex').slice(0, 12) };
}
const page = (version: string) => `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>Monitor de recursos</title>
<link rel="icon" href="${root}/assets/favicon.ico?v=${version}">
<link rel="stylesheet" href="${root}/assets/app.css?v=${version}">
<script>${themeScript}</script>
<script src="${root}/assets/app.js?v=${version}" defer></script>
</head>
<body><div id="root" data-version="${version}"></div></body>
</html>
`;

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16384) throw new ApiError(413, 'BODY_LIMIT', 'Solicitação muito grande.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'Formato inválido.');
  }
}
const tokenOf = (request: IncomingMessage) =>
  request.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(SESSION_COOKIE + '='))
    ?.slice(SESSION_COOKIE.length + 1);
function cookieHeader(token: string, expires: Date) {
  const { httpOnly, secure, path } = sessionCookie(expires);
  return [
    `${SESSION_COOKIE}=${token}`,
    `Path=${path}`,
    `Expires=${expires.toUTCString()}`,
    'SameSite=Strict',
    ...(httpOnly ? ['HttpOnly'] : []),
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

function send(response: ServerResponse, status: number, body: unknown, extra = {}) {
  response.writeHead(status, {
    ...headers,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extra,
  });
  response.end(JSON.stringify(body));
}
function fail(response: ServerResponse, error: unknown) {
  if (error instanceof ApiError)
    return send(
      response,
      error.status,
      { error: error.message, code: error.code },
      // O corpo recusado não foi lido até o fim: a conexão não pode ser reaproveitada.
      error.status === 413 ? { Connection: 'close' } : {},
    );
  if (error instanceof ZodError)
    return send(response, 400, { error: 'Revise os campos informados.', code: 'INVALID_INPUT' });
  logFailure('request', error);
  send(response, 503, {
    error: 'O banco do BI não respondeu, e sem ele não é possível confirmar a sua conta.',
    code: 'UNAVAILABLE',
  });
}

export function sampleOf({ machine, web, postgres, solidus }: Reading): Sample {
  return {
    cpu: machine?.cpu,
    memory: machine && shareUsed(machine.memory.total, machine.memory.available),
    disk: machine?.disks.find((disk) => disk.mount === '/')?.used,
    received: machine?.network && machine.network.received / 1024,
    sent: machine?.network && machine.network.sent / 1024,
    web: web?.latency,
    postgres: postgres?.latency,
    connections: postgres?.details?.used,
    solidus: solidus?.duration,
  };
}

export async function startMonitor({
  port,
  folder,
  collect,
  every = 15000,
  assets: assetFolder = '.next/standalone/monitor',
}: {
  port: number;
  folder: string;
  collect: () => Promise<Reading>;
  every?: number;
  assets?: string;
}) {
  const { assets, version } = await loadAssets(assetFolder);
  const [history, incidents] = await Promise.all([History.open(folder), Incidents.open(folder)]);
  const access = createAccess(findSession, (actorId) =>
    db.audit.create({
      data: { actorId, action: 'access', entity: 'Operation', entityId: 'monitor:read' },
    }),
  );
  let snapshot: Snapshot;
  const cycle = async () => {
    const reading = await collect();
    const now = new Date();
    const checks = evaluate(reading, now.getTime());
    // Com o disco cheio, a gravação falha e a tela precisa continuar mostrando o estado.
    for (const save of [
      incidents.update(checks, now),
      history.add(now.getTime(), sampleOf(reading)),
    ])
      await save.catch((error) => logFailure('save', error));
    snapshot = {
      ...reading,
      at: now.toISOString(),
      level: overall(checks),
      checks,
      incidents: incidents.list().slice(0, 50),
    };
  };

  const api: Record<
    string,
    [string, (request: IncomingMessage, response: ServerResponse, url: URL) => Promise<void>]
  > = {
    '/api/status': [
      'GET',
      async (request, response) => {
        const user = await access(tokenOf(request));
        const age = Math.round((Date.now() - Date.parse(snapshot.at)) / 1000);
        send(response, 200, { user: user.name, version, age, snapshot });
      },
    ],
    '/api/history': [
      'GET',
      async (request, response, url) => {
        await access(tokenOf(request));
        const range = url.searchParams.get('range') ?? '';
        if (!ranges.has(range)) throw new ApiError(400, 'INVALID_RANGE', 'Período inválido.');
        send(response, 200, history.series(range as Range));
      },
    ],
    '/api/login': [
      'POST',
      async (request, response) => {
        sameOrigin(request);
        const user = await verifyLogin(() => readBody(request));
        allow(actorOf(user), user.mustChangePassword);
        const { token, expiresAt } = await openSession(user.id);
        send(response, 200, { ok: true }, { 'Set-Cookie': cookieHeader(token, expiresAt) });
      },
    ],
    '/api/logout': [
      'POST',
      async (request, response) => {
        sameOrigin(request);
        const token = tokenOf(request);
        if (token) await closeSession(token);
        send(response, 200, { ok: true }, { 'Set-Cookie': cookieHeader('', new Date(0)) });
      },
    ],
  };

  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://monitor');
      const path = url.pathname.startsWith(root + '/')
        ? url.pathname.slice(root.length)
        : url.pathname === root
          ? '/'
          : '';
      const method = request.method === 'HEAD' ? 'GET' : request.method;
      const route = Object.hasOwn(api, path) ? api[path] : null;
      if (route) {
        if (route[0] !== method) throw new ApiError(405, 'METHOD', 'Método não permitido.');
        return route[1](request, response, url);
      }
      const asset = assets.get(path.replace('/assets/', ''));
      if (method === 'GET' && path === '/') {
        response.writeHead(200, {
          ...headers,
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        return void response.end(page(version));
      }
      if (method === 'GET' && asset && path.startsWith('/assets/')) {
        const compressed =
          asset.compressed && /\bgzip\b/.test(String(request.headers['accept-encoding']));
        response.writeHead(200, {
          ...headers,
          'Content-Type': asset.type,
          Vary: 'Accept-Encoding',
          'Cache-Control':
            url.searchParams.get('v') === version
              ? 'public, max-age=31536000, immutable'
              : 'no-cache',
          ...(compressed ? { 'Content-Encoding': 'gzip' } : {}),
        });
        return void response.end(compressed ? asset.compressed : asset.body);
      }
      throw new ApiError(404, 'NOT_FOUND', 'Página não encontrada.');
    })().catch((error) => fail(response, error));
  });

  await cycle();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    // Só o nginx desta máquina alcança o monitor.
    server.listen(port, '127.0.0.1', resolve);
  });
  let timer: ReturnType<typeof setTimeout>;
  let stopped = false;
  const schedule = () => {
    timer = setTimeout(async () => {
      await cycle().catch((error) => logFailure('cycle', error));
      if (!stopped) schedule();
    }, every);
  };
  schedule();
  return {
    server,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await history.close();
    },
  };
}

function sameOrigin(request: IncomingMessage) {
  if (!allowedOrigins().includes(request.headers.origin ?? ''))
    throw new ApiError(403, 'ORIGIN', 'Origem não autorizada.');
}
