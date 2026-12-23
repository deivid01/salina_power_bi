import Image from 'next/image';
import { redirect } from 'next/navigation';
import { FirstPassword } from '@/components/first-password';
import { ThemeToggle } from '@/components/ui/theme';
import { currentSession } from '@/server/auth';
import { ApiError } from '@/server/http';

export default async function ChangeDefaultPassword() {
  const session = await currentSession().catch((e) => {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  });
  if (!session) redirect('/login');
  if (!session.mustChangePassword) redirect('/');
  return (
    <main className="login-page">
      <ThemeToggle />
      <div className="login-content">
        <section className="login-panel" aria-labelledby="first-password-title">
          <Image
            src="/logo-salina.png"
            alt="Salina Supermercados"
            width={248}
            height={78}
            priority
          />
          <h1 id="first-password-title">Crie sua senha</h1>
          <p>
            {session.user.name}, troque a senha padrão por uma senha só sua para usar o Salina BI.
          </p>
          <FirstPassword />
        </section>
      </div>
    </main>
  );
}
