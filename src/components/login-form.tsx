'use client';
import { useRouter } from 'next/navigation';
import { LoginFields } from './login-fields';

export function LoginForm({ initialError }: { initialError: string }) {
  const router = useRouter();
  return (
    <LoginFields
      endpoint="/api/auth/login"
      label="Entrar no Salina BI"
      initialError={initialError}
      onEntered={() => {
        router.replace('/');
        router.refresh();
      }}
    />
  );
}
