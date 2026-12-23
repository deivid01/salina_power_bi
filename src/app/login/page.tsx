import Image from 'next/image';
import { redirect } from 'next/navigation';
import { isLoginError, loginErrors } from '@/domain/credentials';
import { LoginForm } from '@/components/login-form';
import { ThemeToggle } from '@/components/ui/theme';
export default async function Login({ searchParams }: PageProps<'/login'>) {
  const { username, password, erro } = await searchParams;
  if (username !== undefined || password !== undefined) redirect('/login');
  return (
    <main className="login-page">
      <ThemeToggle />
      <div className="login-content">
        <section className="login-panel" aria-labelledby="login-title">
          <Image
            src="/logo-salina.png"
            alt="Salina Supermercados"
            width={248}
            height={78}
            priority
          />
          <h1 id="login-title">Salina BI</h1>
          <p>Entre com o seu usuário e a sua senha.</p>
          <LoginForm initialError={isLoginError(erro) ? loginErrors[erro] : ''} />
          <p className="login-help">
            Não consegue entrar ou esqueceu a senha? Peça ajuda à equipe de TI.
          </p>
        </section>
      </div>
      <svg className="login-waves" viewBox="0 0 1440 420" preserveAspectRatio="none" aria-hidden>
        <path className="wave-back" d="M0 170C240 60 470 70 720 170s480 110 720-10v260H0Z" />
        <path className="wave-front" d="M0 280c260-110 500-90 740 0s470 80 700-40v180H0Z" />
        <path className="wave-line" d="M0 262c260-110 500-90 740 0s470 80 700-40" />
      </svg>
    </main>
  );
}
