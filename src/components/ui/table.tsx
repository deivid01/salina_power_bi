import type { Unit } from '../analytics-format';

/* A unidade aparece uma vez, no cabeçalho ou no nome da linha. Na célula ela continua no texto, para
   leitores de tela e para quem copia a tabela, mas não ocupa espaço na leitura. */
const marks: Partial<Record<Unit, string>> = { currency: 'R$', days: 'dias' };
export function UnitMark({ unit }: { unit?: Unit }) {
  const mark = unit && marks[unit];
  return mark ? <small className="unit-mark"> {mark}</small> : null;
}

const empty = new Set(['Indisponível', 'Indefinido', '—']);
export function Value({ children }: { children: string }) {
  if (empty.has(children)) return <span className="no-value">{children}</span>;
  const money = /^([-+]?)(R\$\u00a0)(.+)$/.exec(children);
  if (money)
    return (
      <>
        {money[1]}
        <span className="sr-only">{money[2]}</span>
        {money[3]}
      </>
    );
  const days = /^([-+]?[\d.,]+)( dias?)$/.exec(children);
  return days ? (
    <>
      {days[1]}
      <span className="sr-only">{days[2]}</span>
    </>
  ) : (
    children
  );
}

export function Num({ children, className }: { children: string; className?: string }) {
  return (
    <td className={className}>
      <Value>{children}</Value>
    </td>
  );
}

export function Col({
  children,
  unit,
  text = false,
}: {
  children: React.ReactNode;
  unit?: Unit;
  text?: boolean;
}) {
  return (
    <th scope="col" className={text ? 'text-cell' : undefined}>
      {children}
      <UnitMark unit={unit} />
    </th>
  );
}

export function ShareCell({ children, share }: { children: string; share: string | null }) {
  const width = Math.max(0, Math.min(100, Number(share ?? 0)));
  return (
    <td>
      <span className="share-cell">
        <span className="share-track" aria-hidden>
          <span style={{ width: `${width}%` }} />
        </span>
        <span>{children}</span>
      </span>
    </td>
  );
}
