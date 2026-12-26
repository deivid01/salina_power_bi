'use client';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useForm } from 'react-hook-form';
import { Eye, EyeOff, LockKeyhole, UserRound } from 'lucide-react';
import { loginErrors } from '@/domain/credentials';
import { Button } from './ui/button';
import { UsernameInput } from './ui/username-input';

// Serve ao BI e ao monitor de recursos, que não usa o roteador do Next.
export function LoginFields({
  endpoint,
  label,
  initialError = '',
  onEntered,
}: {
  endpoint: string;
  label: string;
  initialError?: string;
  onEntered: () => void;
}) {
  const [error, setError] = useState(initialError);
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [entering, setEntering] = useState(false);
  const pending = useRef(false);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm<{ username: string; password: string }>();
  const password = register('password');
  const busy = isSubmitting || entering;
  const rejected = error === loginErrors.INVALID_LOGIN || undefined;

  function togglePassword() {
    const input = passwordRef.current;
    const focused = document.activeElement === input;
    const start = input?.selectionStart;
    const end = input?.selectionEnd;
    const direction = input?.selectionDirection;
    flushSync(() => setVisible((value) => !value));
    if (focused) input?.focus({ preventScroll: true });
    if (start != null && end != null) input?.setSelectionRange(start, end, direction ?? undefined);
  }

  return (
    <form
      className="login-form"
      method="post"
      action={endpoint}
      aria-label={label}
      aria-busy={busy}
      onSubmit={(event) => {
        if (pending.current) {
          event.preventDefault();
          return;
        }
        void handleSubmit(async (data) => {
          if (pending.current) return;
          pending.current = true;
          setError('');
          try {
            const response = await fetch(endpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(data),
              signal: AbortSignal.timeout(15000),
            });
            const body = await response.json();
            if (!response.ok) {
              setError(body.error || loginErrors.UNAVAILABLE);
              return;
            }
            setEntering(true);
            onEntered();
          } catch {
            setError(loginErrors.UNAVAILABLE);
          } finally {
            pending.current = false;
          }
        })(event);
      }}
    >
      <div className="login-label">
        <label htmlFor="login-username">Usuário</label>
      </div>
      <div className="login-field">
        <UsernameInput
          id="login-username"
          autoComplete="username"
          required
          maxLength={254}
          aria-invalid={rejected}
          aria-describedby={error ? 'login-error' : undefined}
          {...register('username')}
        />
        <UserRound size={19} aria-hidden="true" />
      </div>
      <div className="login-label">
        <label htmlFor="login-password">Senha</label>
        {capsLock && <span role="status">Caps Lock ativado</span>}
      </div>
      <div className="login-field login-password">
        <input
          id="login-password"
          type={visible ? 'text' : 'password'}
          autoComplete="current-password"
          required
          maxLength={200}
          aria-invalid={rejected}
          aria-describedby={error ? 'login-error' : undefined}
          onKeyDown={(event) => setCapsLock(event.getModifierState('CapsLock'))}
          onKeyUp={(event) => setCapsLock(event.getModifierState('CapsLock'))}
          {...password}
          onBlur={(event) => {
            setCapsLock(false);
            void password.onBlur(event);
          }}
          ref={(element) => {
            password.ref(element);
            passwordRef.current = element;
          }}
        />
        <LockKeyhole size={19} aria-hidden="true" />
        <button
          type="button"
          className="password-toggle"
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          aria-controls="login-password"
          aria-pressed={visible}
          onMouseDown={(event) => event.preventDefault()}
          onClick={togglePassword}
        >
          {visible ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
        </button>
      </div>
      <div className="login-feedback" aria-live="polite">
        {error && (
          <p id="login-error" role="alert" className="error-message">
            {error}
          </p>
        )}
      </div>
      <Button loading={busy} type="submit">
        {busy ? 'Entrando...' : 'Entrar'}
      </Button>
    </form>
  );
}
