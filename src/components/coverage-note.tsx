import { timestamp } from './api';

export function CoverageNote({
  missing,
  update,
  error,
  message,
  note = update && `Atualizado em ${timestamp(update)}`,
}: {
  missing: number;
  update?: string | null;
  error?: string;
  message?: string;
  note?: string | null;
}) {
  return (
    <div className="report-status" role="status">
      {error ? (
        <span className="report-error">{error}</span>
      ) : message ? (
        <span>{message}</span>
      ) : missing > 0 ? (
        <span>Atualizando os dados do ERP. Faltam {missing} leituras de dia e loja.</span>
      ) : null}
      {note && <small>{note}</small>}
    </div>
  );
}
