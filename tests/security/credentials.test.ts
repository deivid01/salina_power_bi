import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  displayUsername,
  loginInput,
  usernameInput,
  passwordChangeInput,
  passwordResetInput,
} from '../../src/domain/credentials';
test('nome de usuário aceita TI, ignora caixa e espaços externos somente na submissão', () => {
  assert.equal(usernameInput.parse(' TI '), 'ti');
  assert.equal(usernameInput.parse('João Silva'), 'joão silva');
});

test('troca de senha exige confirmação, nova senha diferente e 6 caracteres, sem remover espaços', () => {
  const value = {
    currentPassword: 'anterior',
    newPassword: '  senha com espaços  ',
    confirmPassword: '  senha com espaços  ',
  };
  assert.equal(passwordChangeInput.parse(value).newPassword, value.newPassword);
  assert.equal(
    passwordChangeInput.safeParse({ ...value, confirmPassword: 'diferente' }).success,
    false,
  );
  assert.equal(
    passwordChangeInput.safeParse({ ...value, newPassword: 'curta', confirmPassword: 'curta' })
      .success,
    false,
  );
  assert.equal(
    passwordChangeInput.safeParse({ ...value, currentPassword: value.newPassword }).success,
    false,
  );
  assert.equal(passwordChangeInput.safeParse({ ...value, userId: 'outra-conta' }).success, false);
});

test('senha nova exige somente 6 caracteres, sem maiúscula, número ou símbolo', () => {
  for (const value of ['qwerty', '123456', 'senha simples']) {
    const fields = { newPassword: value, confirmPassword: value };
    assert.equal(passwordResetInput.safeParse(fields).success, true, value);
    assert.equal(
      passwordChangeInput.safeParse({ currentPassword: 'anterior', ...fields }).success,
      true,
      value,
    );
  }
  const short = passwordResetInput.safeParse({ newPassword: '12345', confirmPassword: '12345' });
  assert.equal(short.error?.issues[0].message, 'Use pelo menos 6 caracteres na nova senha.');
});

test('exibição em maiúsculas e criação/login compartilham a mesma chave canônica', () => {
  for (const name of ['ti', 'Ti', 'TI', 'João Silva', 'straße']) {
    assert.equal(displayUsername(name), name.toUpperCase());
    assert.equal(usernameInput.parse(name), usernameInput.parse(displayUsername(name)));
  }
});
test('login não exige e-mail e preserva exatamente a senha informada', () => {
  const value = loginInput.parse({ username: 'TI', password: ' senha com espaço ' });
  assert.equal(value.password, ' senha com espaço ');
  assert.equal(value.username, 'ti');
  assert.equal(
    loginInput.safeParse({ email: 'user@example.invalid', password: 'fixture' }).success,
    false,
  );
  assert.equal(loginInput.safeParse({ username: ' ', password: 'fixture' }).success, false);
});
