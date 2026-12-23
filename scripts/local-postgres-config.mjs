import net from 'node:net';

/** @param {Record<string, string | undefined>} [env] */
export function localPostgresPort(env = process.env) {
  const value = env.LOCAL_POSTGRES_PORT || '55432';
  if (!/^\d+$/.test(value) || Number(value) < 1024 || Number(value) > 65535)
    throw new Error('LOCAL_POSTGRES_PORT deve ser uma porta inteira entre 1024 e 65535.');
  return Number(value);
}

/** @param {URL} url @param {Record<string, string | undefined>} [env] */
export function isLocalPostgresTarget(url, env = process.env) {
  return (
    ['postgres:', 'postgresql:'].includes(url.protocol) &&
    url.hostname === '127.0.0.1' &&
    url.port === String(localPostgresPort(env)) &&
    url.username === 'salina_local' &&
    url.pathname === '/salina_bi'
  );
}

export async function assertLocalPortAvailable(port) {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', (error) => {
      const detail =
        error.code === 'EACCES'
          ? 'O sistema operacional bloqueou a porta; confira as reservas de portas do Windows.'
          : error.code === 'EADDRINUSE'
            ? 'A porta já está ocupada por outro processo.'
            : `Falha de socket (${error.code}).`;
      reject(new Error(`PostgreSQL local: não é possível escutar em 127.0.0.1:${port}. ${detail}`));
    });
    server.listen(port, '127.0.0.1', () => server.close(resolve));
  });
}
