export function assertLocalQaDatabase() {
  let url: URL;
  try {
    url = new URL(process.env.DATABASE_URL || '');
  } catch {
    throw new Error('QA exige DATABASE_URL local configurada.');
  }
  if (
    url.hostname !== '127.0.0.1' ||
    ![String(localPostgresPort()), '15433'].includes(url.port) ||
    url.username !== 'salina_local' ||
    !['/salina_bi', '/salina_bi_test'].includes(url.pathname) ||
    (url.port === '15433' && url.pathname !== '/salina_bi_test')
  )
    throw new Error(
      'QA recusado: permitido somente no PostgreSQL embarcado do projeto, em loopback, com usuário salina_local (porta local configurada ou banco salina_bi_test em 15433).',
    );
}
import { localPostgresPort } from './local-postgres-config.mjs';
