'use client';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { passwordChangeInput, passwordMinLength } from '@/domain/credentials';
import { api } from './api';
import { Button } from './ui/button';

export function PasswordForm({
  currentLabel = 'Senha atual',
  onDone,
  onBusy,
  cancel,
}: {
  currentLabel?: string;
  onDone: () => void;
  onBusy?: (busy: boolean) => void;
  cancel: (busy: boolean) => React.ReactNode;
}) {
  const [error, setError] = useState('');
  const {
    register,
    handleSubmit,
    reset,
    formState: { isSubmitting },
  } = useForm<{ currentPassword: string; newPassword: string; confirmPassword: string }>();
  return (
    <form
      method="post"
      onSubmit={handleSubmit(async (values) => {
        setError('');
        const parsed = passwordChangeInput.safeParse(values);
        if (!parsed.success) {
          setError(parsed.error.issues[0].message);
          return;
        }
        onBusy?.(true);
        try {
          await api('/api/auth/password', {
            method: 'POST',
            body: JSON.stringify(parsed.data),
            signal: AbortSignal.timeout(15000),
          });
          reset();
          onDone();
        } catch (failure) {
          setError((failure as Error).message);
        } finally {
          onBusy?.(false);
        }
      })}
    >
      <label>
        {currentLabel}
        <input
          type="password"
          autoComplete="current-password"
          required
          {...register('currentPassword')}
        />
      </label>
      <label>
        Nova senha
        <input
          type="password"
          autoComplete="new-password"
          minLength={passwordMinLength}
          maxLength={200}
          required
          aria-describedby="new-password-rule"
          {...register('newPassword')}
        />
      </label>
      <p id="new-password-rule" className="muted small">
        Use pelo menos {passwordMinLength} caracteres.
      </p>
      <label>
        Confirmar nova senha
        <input
          type="password"
          autoComplete="new-password"
          required
          maxLength={200}
          {...register('confirmPassword')}
        />
      </label>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        {cancel(isSubmitting)}
        <Button type="submit" loading={isSubmitting}>
          {isSubmitting ? 'Salvando...' : 'Salvar senha'}
        </Button>
      </div>
    </form>
  );
}
