import { cycleTimeline, type CycleSegment } from '@/domain/finance';
import { dayValue } from './analytics-format';
import { PanelTitle } from './ui/panel-title';

const segmentNames: Record<CycleSegment['key'], string> = {
  stock: 'Mercadoria no estoque',
  receipt: 'Venda a receber do cliente',
  slack: 'Dinheiro já recebido, antes de pagar',
  payment: 'Prazo dado pelo fornecedor',
  own: 'Dinheiro da empresa',
};
const eventNames = {
  purchase: 'Compra da mercadoria',
  sale: 'Venda ao cliente',
  receipt: 'Recebimento da venda',
  payment: 'Pagamento ao fornecedor',
} as const;
const days = (value: number) => dayValue(String(value));

export function CycleTimeline({
  values,
}: {
  values: {
    stockDays: string | null;
    operating: string | null;
    paymentDays: string | null;
    financial: string | null;
  };
}) {
  const timeline = cycleTimeline(values);
  if (!timeline || values.financial === null) return null;
  const gap = Number(values.financial);
  return (
    <section className="panel cycle-timeline">
      <PanelTitle title="Linha do tempo média de uma compra">
        Acompanha uma compra desde o dia 0 até o fim do ciclo. As duas faixas cobrem os mesmos dias:
        a primeira mostra onde o dinheiro está e a segunda, de quem é o dinheiro em cada momento.
        Ciclo financeiro = estocagem + recebimento − pagamento.
      </PanelTitle>
      <p className="cycle-summary">
        {gap > 0 ? (
          <>
            A empresa paga o fornecedor <strong>{days(gap)} antes</strong> de receber do cliente e
            cobre esse intervalo com dinheiro próprio ou de terceiros.
          </>
        ) : gap < 0 ? (
          <>
            A empresa recebe do cliente <strong>{days(-gap)} antes</strong> de pagar o fornecedor. O
            prazo do fornecedor cobre o ciclo inteiro.
          </>
        ) : (
          'O pagamento ao fornecedor e o recebimento do cliente acontecem no mesmo dia.'
        )}
      </p>
      <ol className="cycle-events">
        {timeline.events.map((event) => (
          <li key={event.key}>
            <span>Dia {Math.round(event.day)}</span>
            {eventNames[event.key]}
          </li>
        ))}
      </ol>
      <Track title="Onde está o dinheiro da compra" rows={timeline.path} end={timeline.end} />
      <Track title="Quem paga por esse tempo" rows={timeline.funding} end={timeline.end} />
    </section>
  );
}

function Track({ title, rows, end }: { title: string; rows: CycleSegment[]; end: number }) {
  return (
    <div className="cycle-track">
      <h3>{title}</h3>
      <div className="cycle-bar" aria-hidden>
        {rows.map((row) => (
          <span
            key={row.key}
            className={`cycle-${row.key}`}
            style={{ flexGrow: (row.to - row.from) / end }}
          />
        ))}
      </div>
      <ul>
        {rows.map((row) => (
          <li key={row.key}>
            <span className={`cycle-mark cycle-${row.key}`} aria-hidden />
            <strong>{days(row.to - row.from)}</strong>
            <span>{segmentNames[row.key]}</span>
            <small>
              dia {Math.round(row.from)} ao {Math.round(row.to)}
            </small>
          </li>
        ))}
      </ul>
    </div>
  );
}
