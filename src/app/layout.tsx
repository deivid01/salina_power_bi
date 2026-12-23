import type { Metadata, Viewport } from 'next';
import { ThemeScript } from '@/components/ui/theme';
import './globals.css';
export const metadata: Metadata = {
  title: 'Salina BI',
  description: 'Inteligência comercial e gestão da rede Salina Supermercados',
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#eef2f8' },
    { media: '(prefers-color-scheme: dark)', color: '#0c1220' },
  ],
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      {/* A ColorZilla pode adicionar cz-shortcut-listen ao body antes da hidratação. */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
