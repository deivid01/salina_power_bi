export const normalizeName = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .trim()
    .replace(/\s+/g, ' ');
export const unitLabels: Record<string, string> = {
  percentage: '%',
  currency: 'R$',
  quantity: 'unidades',
  ratio: 'Razão',
  days: 'dias',
};
