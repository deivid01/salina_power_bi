'use client';
import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';

const key = 'salina-theme';
const changed = 'salina-theme-change';

// Aplica o tema antes da primeira pintura, sem piscar a tela clara.
const early = `try{document.documentElement.dataset.theme=localStorage.getItem('${key}')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch{document.documentElement.dataset.theme='light'}`;
export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: early }} />;
}

function subscribe(notify: () => void) {
  window.addEventListener(changed, notify);
  return () => window.removeEventListener(changed, notify);
}
export const useDark = () =>
  useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.theme === 'dark',
    () => false,
  );

export function ThemeToggle() {
  const dark = useDark();
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={dark ? 'Ativar tema claro' : 'Ativar tema escuro'}
      title={dark ? 'Ativar tema claro' : 'Ativar tema escuro'}
      onClick={() => {
        const next = dark ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        localStorage.setItem(key, next);
        window.dispatchEvent(new Event(changed));
      }}
    >
      {dark ? <Sun size={20} aria-hidden /> : <Moon size={20} aria-hidden />}
    </button>
  );
}
