export const shareUsed = (total: number, free: number) => ((total - free) / total) * 100;

const number = (value: number, digits: number) =>
  value.toLocaleString('pt-BR', { maximumFractionDigits: digits });
export function bytes(value: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  return `${number(size, unit > 2 ? 1 : 0)} ${units[unit]}`;
}
export const percent = (value: number) => `${number(value, 1)}%`;

// Mostra as duas maiores partes: "3 dias e 4 h", "12 min", "40 s".
export function elapsed(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days) return `${days} ${days === 1 ? 'dia' : 'dias'}${hours ? ` e ${hours} h` : ''}`;
  if (hours) return `${hours} h${minutes ? ` e ${minutes} min` : ''}`;
  return minutes ? `${minutes} min` : `${total} s`;
}
