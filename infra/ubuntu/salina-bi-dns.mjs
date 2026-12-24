// Cria e remove, no DNS do cPanel, o registro TXT que comprova ao Let's Encrypt a posse do endereço.
// O certbot chama "add" e "remove"; "check" só lê a zona, para conferir o usuário e o token.
// Instalado em /usr/local/lib/salina-bi/dns.mjs.
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { Resolver, resolve4, resolveNs } from 'node:dns/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const ZONE = 'salina.com.br';
const HOST = `bi.${ZONE}`;
const RECORD = `_acme-challenge.${HOST}.`;
const TTL = 60;
// Quem valida guarda a resposta pelo TTL, e os servidores do domínio ainda respondem o registro por
// cerca de 30 s depois de removido. O restante é folga.
const CACHE = (TTL + 60) * 1000;
const LAST_REMOVAL = '/run/salina-bi-dns.last';

export function parseConfig(text) {
  const read = (key) => text.match(new RegExp(`^${key}=(.*)$`, 'm'))?.[1].trim() ?? '';
  const config = {
    url: read('CPANEL_URL') || `https://cpanel.${ZONE}`,
    user: read('CPANEL_USER'),
    token: read('CPANEL_TOKEN'),
  };
  if (!/^[\w.-]+$/.test(config.user)) throw new Error('Usuário do cPanel ausente ou inválido.');
  if (!/^[\w-]+$/.test(config.token)) throw new Error('Token do cPanel ausente ou inválido.');
  const { protocol, hostname } = new URL(config.url);
  if (protocol !== 'https:' && hostname !== '127.0.0.1')
    throw new Error('O endereço do cPanel precisa usar HTTPS.');
  return config;
}

async function call(config, name, params) {
  const url = new URL(`/execute/DNS/${name}`, config.url);
  url.search = new URLSearchParams(params).toString();
  let response;
  try {
    response = await fetch(url, {
      headers: {
        authorization: `cpanel ${config.user}:${config.token}`,
        accept: 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new Error(`O cPanel não respondeu (${error.cause?.code ?? error.name}).`);
  }
  if (response.status === 401 || response.status === 403)
    throw new Error('O cPanel recusou o usuário ou o token.');
  if (!response.ok) throw new Error(`O cPanel respondeu ${response.status} em ${name}.`);
  const body = await response.json().catch(() => null);
  if (body?.status !== 1)
    throw new Error(`O cPanel recusou ${name}: ${body?.errors?.join(' ') || 'sem detalhe'}`);
  return body.data;
}

const decode = (value) => Buffer.from(value, 'base64').toString('latin1');

/** @returns {Promise<{ serial: string; records: { line: number; name: string; type: string; values: string[] }[] }>} */
export async function readZone(config) {
  const records = (await call(config, 'parse_zone', { zone: ZONE }))
    .filter((item) => item.type === 'record')
    .map((item) => {
      const name = decode(item.dname_b64).toLowerCase();
      return {
        line: item.line_index,
        name: name.endsWith('.') ? name : `${name}.${ZONE}.`,
        type: item.record_type,
        values: item.data_b64.map(decode),
      };
    });
  const serial = records.find((item) => item.type === 'SOA' && item.name === `${ZONE}.`)?.values[2];
  if (!/^\d+$/.test(serial ?? '')) throw new Error(`O cPanel não devolveu a zona ${ZONE}.`);
  return { serial, records };
}

const challenges = (zone, value) =>
  zone.records.filter(
    (item) => item.type === 'TXT' && item.name === RECORD && item.values.join('') === value,
  );

// O cPanel recusa a gravação se a zona mudou depois da leitura; só nesse caso vale ler e repetir.
async function edit(config, change) {
  let zone = await readZone(config);
  for (let attempt = 1; ; attempt++) {
    const params = change(zone);
    if (!params) return false;
    try {
      await call(config, 'mass_edit_zone', { zone: ZONE, serial: zone.serial, ...params });
      return true;
    } catch (error) {
      const current = await readZone(config);
      if (current.serial === zone.serial || attempt === 3) throw error;
      zone = current;
    }
  }
}

export const addRecord = (config, value) =>
  edit(config, (zone) =>
    challenges(zone, value).length
      ? null
      : {
          add: JSON.stringify({ dname: RECORD, ttl: TTL, record_type: 'TXT', data: [value] }),
        },
  );

export const removeRecord = (config, value) =>
  edit(config, (zone) => {
    const [found] = challenges(zone, value);
    return found ? { remove: String(found.line) } : null;
  });

// Sem essa espera, uma validação logo depois de outra recebe do cache o valor anterior e falha.
export const cacheWait = (lastRemoval, now) =>
  lastRemoval === null ? 0 : Math.min(CACHE, Math.max(0, lastRemoval + CACHE - now));

async function authoritativeServers() {
  const names = await resolveNs(ZONE);
  const addresses = (await Promise.all(names.map((name) => resolve4(name)))).flat();
  return addresses.map((address) => {
    const resolver = new Resolver({ timeout: 5000, tries: 1 });
    resolver.setServers([address]);
    return { address, resolver };
  });
}

/**
 * O Let's Encrypt consulta qualquer um dos servidores do domínio: todos precisam responder.
 * @param {string} value
 * @param {{
 *   servers?: { address: string; resolver: Pick<Resolver, 'resolveTxt'> }[];
 *   attempts?: number;
 *   interval?: number;
 * }} [options]
 */
export async function waitForRecord(value, { servers, attempts = 120, interval = 5000 } = {}) {
  let pending = servers ?? (await authoritativeServers());
  for (let attempt = 1; ; attempt++) {
    const answers = await Promise.all(
      pending.map(({ resolver }) =>
        resolver.resolveTxt(RECORD).then(
          (records) => records.some((parts) => parts.join('') === value),
          () => false,
        ),
      ),
    );
    pending = pending.filter((_, index) => !answers[index]);
    if (!pending.length) return;
    if (attempt === attempts)
      throw new Error(
        `O registro não apareceu em ${pending.map((item) => item.address).join(', ')}.`,
      );
    await sleep(interval);
  }
}

async function main(action) {
  const config = parseConfig(
    readFileSync(process.env.SALINA_BI_CPANEL_FILE || '/etc/salina-bi-cpanel.env', 'utf8'),
  );
  if (action === 'check') {
    const zone = await readZone(config);
    console.log(`cPanel: acesso confirmado, zona ${ZONE} com ${zone.records.length} registros.`);
    return;
  }
  const { CERTBOT_DOMAIN: domain, CERTBOT_VALIDATION: value } = process.env;
  if (domain !== HOST || !value) throw new Error(`Este script só valida ${HOST}, pelo certbot.`);
  if (action === 'add') {
    const last = statSync(LAST_REMOVAL, { throwIfNoEntry: false });
    await sleep(cacheWait(last ? last.mtimeMs : null, Date.now()));
    await addRecord(config, value);
    await waitForRecord(value);
  } else if (action === 'remove') {
    await removeRecord(config, value);
    writeFileSync(LAST_REMOVAL, '');
  } else throw new Error('Uso: dns.mjs check|add|remove');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv[2]).catch((error) => {
    console.error(`ERRO: ${error.message}`);
    process.exitCode = 1;
  });
