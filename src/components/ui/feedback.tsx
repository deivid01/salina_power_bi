'use client';
import { useEffect, useState } from 'react';
import { CircleCheck, X, type LucideIcon } from 'lucide-react';

export function Loading({ children }: { children: React.ReactNode }) {
  return (
    <div className="loading" role="status">
      <p>
        <span className="spinner" aria-hidden />
        {children}
      </p>
      <div className="skeleton" aria-hidden>
        <span />
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

export function LoadingInline({ children }: { children: React.ReactNode }) {
  return (
    <p className="loading-inline" role="status">
      <span className="spinner" aria-hidden />
      {children}
    </p>
  );
}

// Primeira leitura de um relatório: mostra a falha, quando houver, no lugar do carregamento.
export function ReportFallback({ error, children }: { error: string; children: React.ReactNode }) {
  return error ? (
    <p className="error-message" role="alert">
      {error}
    </p>
  ) : (
    <Loading>{children}</Loading>
  );
}

export function ReportFallbackInline({
  error,
  children,
}: {
  error: string;
  children: React.ReactNode;
}) {
  return error ? (
    <p className="error-message" role="alert">
      {error}
    </p>
  ) : (
    <LoadingInline>{children}</LoadingInline>
  );
}

// A confirmação flutua para ser vista mesmo quando o formulário está longe do topo.
export function Notice({ children, onClose }: { children: string; onClose: () => void }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(onClose, 9000);
    return () => clearTimeout(timer);
  }, [children, held, onClose]);
  return (
    <div
      className="notice"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <CircleCheck size={20} aria-hidden />
      <span role="status">{children}</span>
      <button type="button" className="icon-button" aria-label="Dispensar aviso" onClick={onClose}>
        <X size={17} />
      </button>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <Icon size={28} aria-hidden />
      <strong>{title}</strong>
      {children}
    </div>
  );
}
