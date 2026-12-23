'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from './api';
import { PasswordForm } from './password-form';
import { Button } from './ui/button';

export function FirstPassword() {
  const router = useRouter();
  const [error, setError] = useState('');
  const leave = (path: string) => {
    router.replace(path);
    router.refresh();
  };
  return (
    <div className="first-password">
      <PasswordForm
        currentLabel="Senha padrão"
        onDone={() => leave('/')}
        cancel={(disabled) => (
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={async () => {
              try {
                await api('/api/auth/logout', { method: 'POST' });
                leave('/login');
              } catch (failure) {
                setError((failure as Error).message);
              }
            }}
          >
            Sair
          </Button>
        )}
      />
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
