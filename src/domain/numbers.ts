export function decimalInput(value: string) {
  const input = value.trim();
  if (input.includes(',')) {
    if (!/^-?(\d+|\d{1,3}(\.\d{3})+),\d{1,6}$/.test(input))
      throw new Error('Use um número válido, por exemplo 1.234,56.');
    return input.replaceAll('.', '').replace(',', '.');
  }
  if (!/^-?\d+(\.\d{1,6})?$/.test(input)) throw new Error('Informe um número válido.');
  return input;
}
