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
