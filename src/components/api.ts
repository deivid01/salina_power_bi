import Decimal from 'decimal.js';
export async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options?.headers },
    cache: 'no-store',
  }).catch((error: Error) => {
    if (error.name === 'AbortError') throw error;
    throw new Error(
      error.name === 'TimeoutError'
        ? 'O sistema demorou para responder. Tente novamente.'
        : 'Sem conexão com o sistema. Verifique a internet e tente novamente.',
    );
  });
  if (response.status === 401) {
    window.location.replace('/login');
    throw new Error('Sua sessão expirou. Entre novamente.');
  }
  const data = await response.json().catch(() => null);
  if (data?.code === 'PASSWORD_CHANGE_REQUIRED') window.location.replace('/trocar-senha');
  if (!response.ok || data === null)
    throw new Error(
      (data?.error || 'Não foi possível concluir a operação. Tente novamente em instantes.') +
        // O código localiza a falha nos registros do servidor.
        (data?.requestId ? ` Código: ${data.requestId.slice(0, 8)}.` : ''),
    );
  return data;
}
export const unavailable = 'Indisponível';
export const brl = (v: string | number | null | undefined) => {
  if (v == null) return unavailable;
  const value = new Decimal(v),
    [integer, cents] = value.abs().toFixed(2).split('.');
  return `${value.isNegative() ? '-' : ''}R$\u00a0${integer.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${cents}`;
};
export const timestamp = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : 'Nunca atualizado';
export const pct = (v: string | null | undefined) =>
  v == null
    ? 'Indisponível'
    : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
      '%';
