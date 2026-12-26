import { useState } from 'react';
import { LogOut, ShieldAlert, Unplug } from 'lucide-react';
import { LoginFields } from '@/components/login-fields';
import { Button } from '@/components/ui/button';
import { EmptyState, Loading } from '@/components/ui/feedback';
import { ThemeToggle } from '@/components/ui/theme';
import { Dashboard } from './dashboard';
import { base, request, type RequestError } from './request';
import { useStatus } from './use-status';

const Logo = ({ width }: { width: number }) => (
  // eslint-disable-next-line @next/next/no-img-element -- esta página não é servida pelo Next.
  <img
    src={base + '/assets/logo.png'}
    alt="Salina Supermercados"
    width={width}
    height={Math.round((width * 78) / 248)}
  />
);

function Entrance({ children }: { children: React.ReactNode }) {
  return (
    <main className="login-page">
      <ThemeToggle />
      <div className="login-content">
        <section className="login-panel" aria-labelledby="login-title">
          <Logo width={248} />
          <h1 id="login-title">Monitor de recursos</h1>
          {children}
        </section>
      </div>
    </main>
  );
}

function SignOut({ onDone }: { onDone: () => Promise<void> }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  return (
    <Button
      variant="ghost"
      loading={state === 'busy'}
      title={state === 'failed' ? 'Não foi possível sair. Tente novamente.' : undefined}
      onClick={async () => {
        setState('busy');
        try {
          await request('/api/logout', { method: 'POST' });
          await onDone();
        } catch {
          setState('failed');
        }
      }}
    >
      {state !== 'busy' && <LogOut size={17} aria-hidden />}
      {state === 'failed' ? 'Tentar sair de novo' : 'Sair'}
    </Button>
  );
}

function Refused({ error, onDone }: { error: RequestError; onDone: () => Promise<void> }) {
  const password = error.code === 'PASSWORD_CHANGE_REQUIRED';
  return (
    <Entrance>
      <EmptyState icon={ShieldAlert} title={password ? 'Troca de senha pendente' : 'Sem permissão'}>
        <p>{error.message}</p>
        {password && (
          <Button asChild>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- fora do Next não há Link. */}
            <a href="/trocar-senha">Trocar a senha</a>
          </Button>
        )}
        <SignOut onDone={onDone} />
      </EmptyState>
    </Entrance>
  );
}

export function App() {
  const { status, error, refresh } = useStatus();

  if (error?.status === 401)
    return (
      <Entrance>
        <p>Entre com o seu usuário e a sua senha do BI.</p>
        <LoginFields
          endpoint={base + '/api/login'}
          label="Entrar no monitor de recursos"
          onEntered={() => void refresh()}
        />
        <p className="login-help">Acesso restrito ao perfil Administrador (TI).</p>
      </Entrance>
    );
  if (error?.status === 403) return <Refused error={error} onDone={refresh} />;

  return (
    <>
      <header className="topbar monitor-bar">
        <div className="monitor-brand">
          <span className="logo-block">
            <Logo width={116} />
          </span>
          <h1>Monitor de recursos</h1>
        </div>
        <div className="topbar-actions">
          <ThemeToggle />
          {status && (
            <>
              <span className="monitor-user">{status.user}</span>
              <SignOut onDone={refresh} />
            </>
          )}
        </div>
      </header>
      <main className="workspace monitor">
        {status ? (
          <Dashboard status={status} offline={error?.message ?? null} />
        ) : error ? (
          <EmptyState icon={Unplug} title="Sem resposta">
            <p>{error.message} A página tenta de novo a cada 15 segundos.</p>
          </EmptyState>
        ) : (
          <Loading>Lendo o estado dos serviços...</Loading>
        )}
      </main>
    </>
  );
}
