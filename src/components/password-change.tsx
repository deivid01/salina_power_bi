'use client';
import { useRef, useState } from 'react';
import { CircleCheck } from 'lucide-react';
import { PasswordForm } from './password-form';
import { Button } from './ui/button';

export function PasswordChange({ name }: { name: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  // Fechar descarta o que foi digitado.
  const [attempt, setAttempt] = useState(0);
  return (
    <>
      <button
        type="button"
        className="user-info account-button"
        aria-label="Alterar senha"
        title="Alterar senha"
        onClick={() => dialog.current?.showModal()}
      >
        <span className="avatar" aria-hidden="true">
          {name.slice(0, 1)}
        </span>
        <span>
          {name}
          <small>Alterar senha</small>
        </span>
      </button>
      <dialog
        ref={dialog}
        className="password-dialog"
        aria-labelledby="password-change-title"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => {
          setAttempt((value) => value + 1);
          setDone(false);
        }}
      >
        <h2 id="password-change-title">Alterar senha</h2>
        {done ? (
          <>
            <p className="password-done">
              <CircleCheck size={22} aria-hidden />
              <span role="status">Senha alterada.</span>
            </p>
            <Button onClick={() => dialog.current?.close()}>Fechar</Button>
          </>
        ) : (
          <PasswordForm
            key={attempt}
            onBusy={setBusy}
            onDone={() => setDone(true)}
            cancel={(disabled) => (
              <Button
                type="button"
                variant="outline"
                disabled={disabled}
                onClick={() => dialog.current?.close()}
              >
                Cancelar
              </Button>
            )}
          />
        )}
      </dialog>
    </>
  );
}
