import { test } from 'node:test';
import assert from 'node:assert/strict';
import { userCreateInput, userUpdateInput } from '../../src/domain/users';
import { passwordChangeInput } from '../../src/domain/credentials';

const valid = {
  name: ' Maria Souza ',
  username: 'MARIA',
  email: ' Maria@Exemplo.com ',
  role: 'gerente_loja',
  password: 'senha-padrao-2026',
};
test('cadastro normaliza usuário e e-mail, e trata e-mail vazio como não informado', () => {
  const parsed = userCreateInput.parse(valid);
  assert.deepEqual(
    [parsed.name, parsed.username, parsed.email],
    ['Maria Souza', 'maria', 'maria@exemplo.com'],
  );
  assert.equal(userCreateInput.parse({ ...valid, email: '' }).email, null);
});
test('cadastro recusa e-mail inválido, perfil desconhecido, senha curta e campo extra', () => {
  for (const change of [
    { email: 'maria' },
    { role: '' },
    { role: 'root' },
    { role: 'comprador' },
    { role: 'financeiro' },
    { role: 'visualizador' },
    { password: '12345' },
    { mustChangePassword: false },
  ])
    assert.equal(
      userCreateInput.safeParse({ ...valid, ...change }).success,
      false,
      JSON.stringify(change),
    );
});
test('edição exige ao menos um campo e não aceita senha nem a marca de troca', () => {
  assert.equal(userUpdateInput.safeParse({}).success, false);
  assert.equal(userUpdateInput.safeParse({ active: false }).success, true);
  assert.equal(userUpdateInput.safeParse({ password: 'x'.repeat(20) }).success, false);
  assert.equal(userUpdateInput.safeParse({ mustChangePassword: false }).success, false);
});
test('a senha pessoal precisa ser diferente da padrão', () => {
  const same = 'senha-padrao-2026';
  const result = passwordChangeInput.safeParse({
    currentPassword: same,
    newPassword: same,
    confirmPassword: same,
  });
  assert.equal(result.success, false);
  assert.match(result.error!.issues[0].message, /diferente/);
});
