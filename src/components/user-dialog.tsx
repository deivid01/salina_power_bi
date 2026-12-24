'use client';
import { useEffect, useRef, useState } from 'react';
import { passwordResetInput, passwordMinLength } from '@/domain/credentials';
import { api } from './api';
import type { Me } from './types';
import { Button } from './ui/button';

export type Account = Me['user'] & {
  active: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  lastLogin: string | null;
};

export function UserDialog({
  kind,
  user,
  onClose,
  onDone,
}: {
  kind: 'deactivate' | 'password';
  user: Account;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const reset = kind === 'password';
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  async function submit(form: HTMLFormElement) {
    setError('');
    let body: unknown = { active: false };
    if (reset) {
      const parsed = passwordResetInput.safeParse(Object.fromEntries(new FormData(form)));
      if (!parsed.success) {
        setError(parsed.error.issues[0].message);
        return;
      }
      body = parsed.data;
    }
    setBusy(true);
    try {
      await api(`/api/users/${user.id}${reset ? '/password' : ''}`, {
        method: reset ? 'POST' : 'PATCH',
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      dialog.current?.close();
      onDone(
        reset
          ? `Senha de ${user.name} redefinida. Informe a senha padrão à pessoa.`
          : `Conta de ${user.name} desativada.`,
      );
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="password-dialog"
      aria-labelledby="user-dialog-title"
      aria-describedby="user-dialog-text"
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      onClose={onClose}
    >
      <h2 id="user-dialog-title">
        {reset ? `Redefinir senha de ${user.name}` : `Desativar a conta de ${user.name}?`}
      </h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) void submit(event.currentTarget);
        }}
      >
        <p id="user-dialog-text">
          {reset
            ? 'A senha atual deixa de funcionar e a pessoa sai do sistema em todos os aparelhos. Ao entrar com esta senha padrão, ela precisa criar uma senha pessoal.'
            : 'A pessoa sai do sistema agora e não consegue mais entrar. O histórico continua guardado, e você pode ativar a conta de novo quando quiser.'}
        </p>
        {reset && (
          <>
            <label>
              Senha padrão
              <input
                name="newPassword"
                type={visible ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={passwordMinLength}
                maxLength={200}
                required
                aria-describedby="new-password-rule"
              />
            </label>
            <p id="new-password-rule" className="muted small">
              Use pelo menos {passwordMinLength} caracteres.
            </p>
            <label>
              Confirmar senha padrão
              <input
                name="confirmPassword"
                type={visible ? 'text' : 'password'}
                autoComplete="new-password"
                maxLength={200}
                required
              />
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={visible}
                onChange={(event) => setVisible(event.target.checked)}
              />
              Mostrar senha
            </label>
          </>
        )}
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            Cancelar
          </Button>
          <Button type="submit" variant={reset ? 'default' : 'danger'} loading={busy}>
            {reset ? 'Redefinir senha' : 'Desativar conta'}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
