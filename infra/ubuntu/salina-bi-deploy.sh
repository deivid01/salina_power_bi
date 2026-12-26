#!/usr/bin/env bash
# Publica o último commit de main. Instalado em /usr/local/sbin e executado pelo salina-bi-deploy.timer.
# Uso manual: salina-bi-deploy [--retry]
set -Eeuo pipefail

BASE=/opt/salina-bi
REPO=$BASE/repo
RELEASES=$BASE/releases
STATE=/var/lib/salina-bi
BACKUPS=/var/backups/salina-bi
ENV_FILE=/etc/salina-bi.env
MAX_ATTEMPTS=3

exec 9>/run/salina-bi-deploy.lock
flock -n 9 || exit 0
[[ ${1:-} == --retry ]] && rm -f "$STATE/failed"

log() { echo "$*"; }
# Compilação sem acesso aos segredos do serviço.
as_app() {
  runuser -u salina-bi -- env -i HOME="$STATE" PATH=/usr/bin:/bin LANG=C.UTF-8 TZ=America/Sao_Paulo \
    CI=1 NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=1536 "$@"
}
with_env() {
  systemd-run --quiet --wait --pipe --collect --uid=salina-bi --gid=salina-bi \
    -p WorkingDirectory="$REPO" -p EnvironmentFile="$ENV_FILE" "$@"
}
port=$(sed -n 's/^PORT=//p' "$ENV_FILE")
ready() {
  for _ in {1..45}; do
    curl -fsS -m 5 -o /dev/null "http://127.0.0.1:$port/api/ready" 2>/dev/null && return 0
    sleep 1
  done
  return 1
}
activate() {
  ln -sfn "$RELEASES/$1" "$BASE/current.new"
  mv -T "$BASE/current.new" "$BASE/current"
  systemctl restart salina-bi-web
  # O monitor acompanha a versão no ar, mas uma falha dele não desfaz a publicação.
  if systemctl is-enabled --quiet salina-bi-monitor 2>/dev/null; then
    systemctl restart salina-bi-monitor || log 'O monitor de recursos não reiniciou.'
  fi
}
worker_enabled() { systemctl is-enabled --quiet salina-bi-worker; }

cd "$REPO"
as_app git fetch --quiet origin main
target=$(as_app git rev-parse FETCH_HEAD)
current=
[[ -L $BASE/current ]] && current=$(basename "$(readlink "$BASE/current")")
[[ $target == "$current" ]] && exit 0

read -r failed_sha attempts _ <<<"$(cat "$STATE/failed" 2>/dev/null || true) 0 0"
[[ $failed_sha == "$target" ]] || attempts=0
# Depois das tentativas seguidas, repete uma vez por hora: a causa pode ser a rede.
if ((attempts >= MAX_ATTEMPTS)) && [[ -n $(find "$STATE/failed" -mmin -60) ]]; then exit 0; fi

switched=
on_error() {
  local line="${BASH_LINENO[*]}"
  trap - ERR
  echo "$target $((attempts + 1))" >"$STATE/failed"
  log "ERRO nas linhas $line ao publicar ${target:0:7} (tentativa $((attempts + 1)))."
  if [[ -n $switched && -n $current ]]; then
    log "Voltando para ${current:0:7}."
    activate "$current"
    ready && log 'Versão anterior no ar.' || log 'A versão anterior também não respondeu.'
  fi
  if worker_enabled; then systemctl restart salina-bi-worker; fi
  exit 1
}
trap on_error ERR

log "Publicando ${target:0:7} (atual: ${current:0:7})."
as_app git reset --quiet --hard "$target"
as_app git clean -fdq
for try in 1 2 3; do
  if as_app npm ci --no-audit --no-fund --maxsockets=5; then break; fi
  ((try < 3))
  log "Download das dependências interrompido; nova tentativa em 20 s."
  sleep 20
done
as_app npm test
as_app npm run build

rm -rf "${RELEASES:?}/$target"
as_app cp -a .next/standalone "$RELEASES/$target"

applied=$(runuser -u postgres -- psql -At salina_bi -c \
  "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL" 2>/dev/null || true)
pending=$(comm -23 <(find prisma/migrations -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort) <(sort <<<"$applied"))
if [[ -n $pending ]]; then
  log "Migrations pendentes: $(tr '\n' ' ' <<<"$pending")"
  if worker_enabled; then systemctl stop salina-bi-worker; fi
  backup="$BACKUPS/antes-${target:0:7}-$(date +%Y%m%d-%H%M%S).dump"
  runuser -u postgres -- pg_dump -Fc salina_bi >"$backup"
  pg_restore --list "$backup" >/dev/null
  log "Backup: $backup"
  with_env /usr/bin/npm run db:migrate
  find "$BACKUPS" -name 'antes-*.dump' -printf '%T@ %p\n' | sort -rn | tail -n +6 | cut -d' ' -f2- | xargs -r rm --
fi

switched=1
activate "$target"
ready
if worker_enabled; then
  # Zera o contador de reinícios, que sobrevive ao restart, para medir só esta versão.
  systemctl reset-failed salina-bi-worker
  systemctl restart salina-bi-worker
  sleep 8
  systemctl is-active --quiet salina-bi-worker
  [[ $(systemctl show -p NRestarts --value salina-bi-worker) == 0 ]]
fi

rm -f "$STATE/failed"
find "$RELEASES" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %f\n' | sort -rn | cut -d' ' -f2 |
  { grep -vx "$target" || true; } | tail -n +3 | while read -r old; do rm -rf "${RELEASES:?}/$old"; done
log "Versão ${target:0:7} no ar."
