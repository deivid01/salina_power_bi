#!/usr/bin/env bash
# Emite o certificado de bi.salina.com.br e liga o HTTPS. Instalado em /usr/local/sbin.
# Uso: sudo salina-bi-https [--token]   (--token troca o token do cPanel e testa a renovação)
# Pode ser repetido: cada etapa já concluída é aproveitada.
set -Eeuo pipefail
umask 077

HOST=bi.salina.com.br
LIB=/usr/local/lib/salina-bi
CREDENTIALS=/etc/salina-bi-cpanel.env
ENV_FILE=/etc/salina-bi.env
SITE=/etc/nginx/sites-available/salina-bi
BACKUPS=/var/backups/salina-bi-proxy

((EUID == 0)) || { echo 'Execute com sudo.' >&2; exit 1; }
step() { printf '\n== %s\n' "$*"; }
trap 'echo "Interrompido. O painel continua como estava; corrija o erro acima e rode o comando de novo." >&2' ERR

step 'Acesso ao DNS pelo cPanel'
if [[ ${1:-} == --token || ! -f $CREDENTIALS ]]; then
  echo 'O token é criado no cPanel, em Segurança > Gerenciar tokens de API.'
  read -rp 'Usuário do cPanel: ' user
  read -rsp 'Token (não aparece ao colar): ' token
  echo
  candidate=$(mktemp "$CREDENTIALS.XXXXXX")
  trap 'rm -f "$candidate"' EXIT
  printf 'CPANEL_USER=%s\nCPANEL_TOKEN=%s\n' "${user//[[:space:]]/}" "${token//[[:space:]]/}" >"$candidate"
  unset token
  SALINA_BI_CPANEL_FILE=$candidate node "$LIB/dns.mjs" check
  mv "$candidate" "$CREDENTIALS"
elif ! node "$LIB/dns.mjs" check; then
  echo 'Para informar outro token: sudo salina-bi-https --token' >&2
  exit 1
fi

if [[ ! -f /etc/letsencrypt/live/$HOST/fullchain.pem ]]; then
  issue=(certbot certonly --non-interactive --agree-tos --register-unsafely-without-email
    --cert-name "$HOST" -d "$HOST" --manual --preferred-challenges dns
    --manual-auth-hook "/usr/bin/node $LIB/dns.mjs add"
    --manual-cleanup-hook "/usr/bin/node $LIB/dns.mjs remove")
  step 'Ensaio da emissão (pode levar alguns minutos)'
  "${issue[@]}" --dry-run
  step 'Emissão do certificado (espera o cache de DNS do ensaio vencer)'
  "${issue[@]}" --deploy-hook 'systemctl reload nginx'
fi

set_env() {
  sed -i "/^$1=/d" "$ENV_FILE"
  [[ -z $2 ]] || printf '%s=%s\n' "$1" "$2" >>"$ENV_FILE"
}
local_curl() { curl -fsS -m 5 -o /dev/null --resolve "$HOST:80:127.0.0.1" --resolve "$HOST:443:127.0.0.1" "$@"; }
online() {
  for _ in {1..45}; do
    local_curl "https://$HOST/api/ready" 2>/dev/null && return 0
    sleep 1
  done
  return 1
}

if ! cmp -s "$LIB/nginx-https.conf" "$SITE" || ! grep -qx "APP_URL=https://$HOST" "$ENV_FILE"; then
  step 'Troca do painel para HTTPS'
  # Mesma trava da publicação automática, para as duas não reiniciarem o painel ao mesmo tempo.
  exec 9>/run/salina-bi-deploy.lock
  flock -w 1200 9
  backup=$BACKUPS/$(date +%Y%m%d-%H%M%S)-https
  mkdir -p "$backup"
  cp -a "$SITE" "$backup/site"
  cp -a "$ENV_FILE" "$backup/env"
  undo() {
    trap - ERR INT TERM HUP
    echo 'A troca falhou. Voltando à configuração anterior.' >&2
    cp -a "$backup/site" "$SITE"
    cp -a "$backup/env" "$ENV_FILE"
    if nginx -t -q; then systemctl reload nginx; fi
    systemctl restart salina-bi-web
    exit 1
  }
  trap undo ERR INT TERM HUP
  install -m 644 "$LIB/nginx-https.conf" "$SITE"
  nginx -t -q
  systemctl reload nginx
  set_env APP_URL "https://$HOST"
  if grep -qx "APP_ALLOWED_ORIGINS=http://$HOST" "$ENV_FILE"; then set_env APP_ALLOWED_ORIGINS ''; fi
  set_env SESSION_SECURE true
  systemctl restart salina-bi-web
  online
  [[ $(local_curl -w '%{redirect_url}' "http://$HOST/login") == "https://$HOST/login" ]]
  trap - ERR INT TERM HUP
  exec 9>&-
  echo "Configuração anterior guardada em $backup"
fi

step 'Teste da renovação automática (até 3 minutos)'
if certbot renew --cert-name "$HOST" --dry-run --no-random-sleep-on-renew; then
  printf '\nPronto: https://%s\n' "$HOST"
  openssl x509 -in "/etc/letsencrypt/live/$HOST/cert.pem" -noout -enddate | sed 's/notAfter=/Certificado válido até /'
else
  echo "O painel já está em https://$HOST, mas a renovação automática falhou. Veja o erro acima." >&2
  exit 1
fi
