import { test } from 'node:test';
import assert from 'node:assert/strict';
import { can, allowedStores, roles, type Actor } from '../../src/domain/access';
import { targetInput, periodInput } from '../../src/domain/validation';
import { expenseWrite as expenseInput } from '../../src/domain/expenses';
const user: Actor = {
  id: 'u',
  name: 'Teste',
  username: 'teste',
  email: 'qa@example.test',
  role: 'administrador_ti',
  storeIds: [1],
  sensitive: false,
};
test('contas ativas têm acesso financeiro e administrativo sem níveis por perfil', () => {
  assert.equal(can(user, 'users:write'), true);
  assert.equal(can(user, 'expenses:read'), true);
  assert.equal(can(user, 'sales:read'), true);
});
test('todas as contas acessam as quatro lojas; códigos fora da rede são rejeitados', () => {
  assert.deepEqual(allowedStores(user), [1, 3, 4, 5]);
  assert.deepEqual(allowedStores(user, [3]), [3]);
  assert.throws(() => allowedStores(user, [999]));
});
test('perfil legado visualizador também pode gravar despesas e metas', () => {
  const viewer = { ...user, role: 'visualizador' };
  assert.equal(can(viewer, 'sales:read'), true);
  assert.equal(can(viewer, 'expenses:write'), true);
  assert.equal(can(viewer, 'targets:write'), true);
});
test('perfil não altera acesso a dados; operações desconhecidas e ator sem conta são recusados', () => {
  assert.equal(can({ ...user, role: 'unknown' }, 'sales:read'), true);
  assert.equal(can(user, 'operacao:inventada'), false);
  assert.equal(can({ ...user, id: '' }, 'sales:read'), false);
});
test('pagamento exige data, e pendente não aceita data de pagamento', () => {
  const value = {
    description: 'Energia loja',
    category: 'Energia',
    costCenter: 'Operação',
    storeId: 1,
    competence: '2026-10',
    dueDate: '2026-10-20',
    amount: '100.00',
    status: 'paid',
  };
  assert.equal(expenseInput.safeParse(value).success, false);
  assert.equal(expenseInput.safeParse({ ...value, paymentDate: '2026-10-20' }).success, true);
  assert.equal(
    expenseInput.safeParse({ ...value, status: 'pending', paymentDate: '2026-10-20' }).success,
    false,
  );
});
test('servidor valida datas reais, percentuais e valores monetários', () => {
  assert.equal(
    targetInput.safeParse({ storeId: 1, month: '2026-10', kind: 'margin', value: '101' }).success,
    false,
  );
  assert.equal(periodInput.safeParse({ start: '2026-02-30', end: '2026-03-01' }).success, false);
  assert.equal(
    expenseInput.safeParse({
      description: 'Despesa',
      category: 'Energia',
      costCenter: 'Op',
      storeId: 1,
      competence: '2026-10',
      dueDate: '2026-10-10',
      amount: '0',
      status: 'pending',
    }).success,
    false,
  );
});
test('somente o administrador redefine a senha de outra pessoa', () => {
  assert.equal(can(user, 'users:reset_password'), true);
  assert.equal(can({ ...user, id: '' }, 'users:reset_password'), false);
  for (const role of ['diretoria', 'financeiro', 'visualizador', 'unknown'])
    assert.equal(can({ ...user, role }, 'users:reset_password'), false);
});
test('somente o administrador ativa e desativa contas', () => {
  assert.equal(can(user, 'users:activate'), true);
  assert.equal(can({ ...user, id: '' }, 'users:activate'), false);
  for (const role of ['diretoria', 'gerente_loja', 'visualizador', 'unknown'])
    assert.equal(can({ ...user, role }, 'users:activate'), false);
});
test('os perfis são administrador, diretoria e gerente de loja', () => {
  assert.deepEqual([...roles], ['administrador_ti', 'diretoria', 'gerente_loja']);
});
