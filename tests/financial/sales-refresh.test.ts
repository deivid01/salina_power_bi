import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canRefreshSales, readingNote } from '../../src/domain/sales-refresh';

const today = '2026-12-24';
const reading = {
  update: '2026-12-24T12:34:49.000Z',
  start: today,
  end: today,
  today,
  automatic: true,
  intervalMinutes: 2,
};

test('o aviso de hoje informa a hora da leitura e o intervalo configurado', () => {
  assert.equal(readingNote(reading), 'Leitura do Solidus às 09:34:49, a cada 2 minutos');
  assert.equal(
    readingNote({ ...reading, intervalMinutes: 1 }),
    'Leitura do Solidus às 09:34:49, a cada minuto',
  );
});

test('em período maior, o intervalo vale somente para o dia de hoje', () => {
  assert.equal(
    readingNote({ ...reading, start: '2026-12-01' }),
    'Leitura do Solidus às 09:34:49. O dia de hoje é relido a cada 2 minutos.',
  );
});

test('o aviso não promete intervalo com a atualização automática desligada ou desconhecida', () => {
  assert.equal(
    readingNote({ ...reading, automatic: false }),
    'Leitura do Solidus às 09:34:49. A atualização automática está desligada.',
  );
  assert.equal(readingNote({ ...reading, automatic: undefined }), 'Leitura do Solidus às 09:34:49');
});

test('período encerrado mostra só a data da leitura', () => {
  assert.equal(
    readingNote({ ...reading, start: '2026-12-01', end: '2026-12-23' }),
    'Leitura do Solidus em 24/12/2026, 09:34:49',
  );
});

test('leitura de outro dia mostra a data, mesmo com o período em hoje', () => {
  // 23h de São Paulo já é o dia seguinte em UTC.
  assert.equal(
    readingNote({ ...reading, update: '2026-12-24T02:00:00.000Z' }),
    'Leitura do Solidus em 23/12/2026, 23:00:00, a cada 2 minutos',
  );
});

test('sem leitura não há aviso', () => {
  assert.equal(readingNote({ ...reading, update: null }), '');
});

test('a atualização manual atende até 31 dias', () => {
  assert.equal(canRefreshSales(today, today), true);
  assert.equal(canRefreshSales('2026-10-01', '2026-10-31'), true);
  assert.equal(canRefreshSales('2026-10-01', '2026-11-01'), false);
});
