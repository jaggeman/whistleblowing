#!/bin/sh
set -eu
umask 077
mkdir -p data secrets retention
if [ -e secrets/key ] || [ -e secrets/admin ] || [ -e retention/deletions.sqlite ] || [ -e data/cases.sqlite ]; then
 echo "Existing installation. Refusing to replace secrets." >&2
 exit 1
fi
openssl rand -hex 32 > secrets/key
printf 'APP_UID=%s\nAPP_GID=%s\n' "$(id -u)" "$(id -g)" > .env.local
echo "Ready. Build the image, initialize the deletion register, then start the portal. See README.md."
