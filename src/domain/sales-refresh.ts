import { dayCount } from './sales-targets';
import { localDay } from './sync-jobs';

// Períodos maiores ocupariam a leitura do ERP por minutos; o histórico tem carga própria.
export const salesRefreshDays = 31;
export const canRefreshSales = (start: string, end: string) =>
  dayCount(start, end) <= salesRefreshDays;

export function readingNote({
  update,
  start,
  end,
  today,
  automatic,
  intervalMinutes = 0,
}: {
  update: string | null;
  start: string;
  end: string;
  today: string;
  automatic?: boolean;
  intervalMinutes?: number;
}) {
  if (!update) return '';
  const date = new Date(update);
  const current = end >= today;
  const format = { timeZone: 'America/Sao_Paulo' };
  const note =
    'Leitura do Solidus ' +
    (current && localDay(date) === today
      ? 'às ' + date.toLocaleTimeString('pt-BR', format)
      : 'em ' + date.toLocaleString('pt-BR', format));
  if (!current || automatic === undefined) return note;
  if (!automatic) return note + '. A atualização automática está desligada.';
  const every = intervalMinutes === 1 ? 'a cada minuto' : `a cada ${intervalMinutes} minutos`;
  return start === today ? `${note}, ${every}` : `${note}. O dia de hoje é relido ${every}.`;
}
