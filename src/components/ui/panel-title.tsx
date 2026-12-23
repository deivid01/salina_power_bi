import { Info } from 'lucide-react';

export function Help({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="metric-help" name="explicacao">
      <summary aria-label={label}>
        <Info size={15} />
      </summary>
      <p>{children}</p>
    </details>
  );
}

export function PanelTitle({
  title,
  level: Heading = 'h2',
  children,
}: {
  title: string;
  level?: 'h2' | 'h3';
  children: React.ReactNode;
}) {
  return (
    <div className="panel-title">
      <Heading>{title}</Heading>
      <Help label={'O que mostra: ' + title}>{children}</Help>
    </div>
  );
}
