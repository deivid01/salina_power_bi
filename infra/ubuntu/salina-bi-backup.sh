#!/usr/bin/env bash
# Backup diário de todos os bancos do PostgreSQL deste servidor. Instalado em /usr/local/sbin e
# executado pelo salina-bi-backup.timer. Uso manual: sudo systemctl start salina-bi-backup
set -Eeuo pipefail
umask 077

ROOT=/var/backups/salina-bi/diario
KEEP_DAYS=14
KEEP_MONTHS=6

((EUID == 0)) || { echo 'Execute com sudo.' >&2; exit 1; }
exec 9>/run/salina-bi-backup.lock
flock -n 9 || { echo 'ERRO: já há um backup em andamento.' >&2; exit 1; }
as_postgres() { runuser -u postgres -- "$@"; }

mkdir -p "$ROOT"
# Sobra de uma execução interrompida por queda de energia ou reinício.
find "$ROOT" -mindepth 1 -maxdepth 1 -name '.andamento.*' -exec rm -rf {} +

# O arquivo comprimido é menor que o banco; exigir o tamanho inteiro mais 1 GB protege o disco.
needed=$(as_postgres psql -Atc 'SELECT (sum(pg_database_size(oid)) / 1048576)::int + 1024 FROM pg_database')
free=$(df -Pm "$ROOT" | awk 'NR == 2 {print $4}')
((free > needed)) || { echo "ERRO: há $free MB livres e o backup exige $needed MB." >&2; exit 1; }

stamp=$(TZ=America/Sao_Paulo date +%Y-%m-%d_%H%M)
work=$(mktemp -d "$ROOT/.andamento.XXXXXX")
trap 'rm -rf "$work"' EXIT

databases=$(as_postgres psql -Atc \
  "SELECT datname FROM pg_database WHERE datallowconn AND NOT datistemplate AND datname <> 'postgres' ORDER BY 1")
for database in $databases; do
  as_postgres pg_dump -Fc "$database" >"$work/$database.dump"
  # Lê e descomprime o arquivo inteiro: um backup cortado ou corrompido falha aqui.
  pg_restore -f /dev/null "$work/$database.dump"
done
# Usuários e permissões, que não fazem parte de nenhum banco.
as_postgres pg_dumpall --globals-only | gzip >"$work/usuarios.sql.gz"
gzip -t "$work/usuarios.sql.gz"
(cd "$work" && sha256sum -- * >SHA256SUMS)
sync
rm -rf "${ROOT:?}/$stamp"
mv -T "$work" "$ROOT/$stamp"

# Só depois de um backup novo e válido: ficam os 14 mais recentes e o primeiro de cada mês, por 6 meses.
mapfile -t all < <(find "$ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' | sort)
keep=$(
  printf '%s\n' "${all[@]}" | tail -n "$KEEP_DAYS"
  printf '%s\n' "${all[@]}" | awk '!seen[substr($0, 1, 7)]++' | tail -n "$KEEP_MONTHS"
)
for name in "${all[@]}"; do
  grep -qxF "$name" <<<"$keep" || rm -rf "${ROOT:?}/$name"
done

echo "Backup $stamp concluído: $(tr '\n' ' ' <<<"$databases")- $(du -sh "$ROOT/$stamp" | cut -f1)."
