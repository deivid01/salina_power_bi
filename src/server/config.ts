export function databaseUrl(required = false) {
  const value = process.env.DATABASE_URL;
  if (!value) {
    if (required)
      throw new Error('DATABASE_URL ausente. Configure um banco dedicado ao Salina BI.');
    return 'postgresql://unconfigured:unconfigured@127.0.0.1:1/salina_bi';
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('DATABASE_URL inválida.');
  }
  if (
    !['postgresql:', 'postgres:'].includes(parsed.protocol) ||
    !['/salina_bi', '/salina_bi_test'].includes(parsed.pathname)
  )
    throw new Error(
      'O banco deve ser salina_bi ou salina_bi_test. Operação recusada para proteger outros bancos.',
    );
  return value;
}

function webOrigin(name: string, value: string) {
  const parsed = URL.canParse(value) ? new URL(value) : null;
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol))
    throw new Error(
      `${name} inválida. Informe endereços completos, como http://painel.exemplo.com.`,
    );
  return parsed.origin;
}
/* APP_URL é o endereço principal. APP_ALLOWED_ORIGINS lista, separados por vírgula, os outros
   endereços que abrem o mesmo painel, como o nome atendido pelo proxy. */
export function allowedOrigins() {
  const others = (process.env.APP_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return [
    webOrigin('APP_URL', process.env.APP_URL || 'http://127.0.0.1:3001'),
    ...others.map((value) => webOrigin('APP_ALLOWED_ORIGINS', value)),
  ];
}
