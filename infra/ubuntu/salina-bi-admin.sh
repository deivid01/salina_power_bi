#!/usr/bin/env bash
# Cria a primeira conta (Administrador TI) em um banco sem usuários. Uso: sudo salina-bi-admin
set -euo pipefail
read -rp 'Nome: ' ADMIN_NAME
read -rp 'Usuário: ' ADMIN_USERNAME
read -rsp 'Senha (mínimo de 14 caracteres): ' ADMIN_PASSWORD
echo
read -rsp 'Repita a senha: ' again
echo
[[ $ADMIN_PASSWORD == "$again" ]] || { echo 'As senhas não são iguais.' >&2; exit 1; }
export ADMIN_NAME ADMIN_USERNAME ADMIN_PASSWORD
# --setenv sem valor lê do ambiente: a senha não aparece na lista de processos.
exec systemd-run --quiet --wait --pipe --collect --uid=salina-bi --gid=salina-bi \
  -p WorkingDirectory=/opt/salina-bi/repo -p EnvironmentFile=/etc/salina-bi.env \
  --setenv=ADMIN_NAME --setenv=ADMIN_USERNAME --setenv=ADMIN_PASSWORD \
  /usr/bin/npm run --silent admin:create
