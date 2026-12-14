#!/bin/sh
set -eu
umask 077
mkdir -p data secrets
if [ -e secrets/key ] || [ -e secrets/admin ] || [ -e data/cases.sqlite ]; then
 echo "Existing installation. Refusing to replace secrets." >&2
 exit 1
fi
openssl rand -hex 32 > secrets/key
openssl rand -hex 32 > secrets/admin
printf 'APP_UID=%s\nAPP_GID=%s\n' "$(id -u)" "$(id -g)" > .env.local
echo "Ready. Use docker compose --env-file .env.local up -d --build"
