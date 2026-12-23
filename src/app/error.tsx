'use client';
import { Button } from '@/components/ui/button';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="fatal">
      <h1>Não foi possível carregar o Salina BI</h1>
      <p>Verifique a conexão e a disponibilidade do banco de dados.</p>
      <Button onClick={reset}>Tentar novamente</Button>
    </main>
  );
}
