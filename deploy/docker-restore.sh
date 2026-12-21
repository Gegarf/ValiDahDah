#!/usr/bin/env bash
# Restore a verified technical copy while retaining the previous data directory.
set -Eeuo pipefail
cd -- "$(dirname -- "$0")/.."

archive=${1:-}
if [[ ! "$archive" =~ ^backup-[a-zA-Z0-9._-]+\.tar\.gz$ ]]; then
  echo "Usage : bash deploy/docker-restore.sh backup-<date>.tar.gz" >&2
  exit 1
fi
read -r -p 'Saisissez RESTAURER pour confirmer le remplacement des données : ' confirmation
if [[ "$confirmation" != RESTAURER ]]; then
  echo "Restauration annulée."
  exit 1
fi

previous="previous-$(date -u +%Y%m%dT%H%M%SZ)-$$"
docker compose stop validahdah
if ! docker compose run --rm --no-deps --entrypoint /bin/sh validahdah -ec '
  root=/var/lib/validahdah-go
  data="$root/data"
  previous="$root/$2"
  [ ! -e "$previous" ]
  stage=$(mktemp -d "$root/.restore.XXXXXX")
  cleanup() {
    if [ ! -e "$data" ] && [ -d "$previous" ]; then
      mv "$previous" "$data"
    fi
    rm -rf "$stage"
  }
  trap cleanup EXIT
  trap "exit 130" INT
  trap "exit 143" TERM
  validahdah restore-backup "/var/backups/validahdah-go/$1" "$stage"
  for secret in smtp.json share.key; do
    if [ -f "$data/$secret" ]; then
      cp "$data/$secret" "$stage/$secret"
      chmod 600 "$stage/$secret"
    fi
  done
  mv "$data" "$previous"
  mv "$stage" "$data"
' sh "$archive" "$previous"; then
  docker compose up -d --wait --no-build validahdah
  echo "Restauration échouée. Les données précédentes ont été conservées." >&2
  exit 1
fi

if ! docker compose up -d --wait --no-build validahdah; then
  docker compose stop validahdah
  docker compose run --rm --no-deps --entrypoint /bin/sh validahdah -ec '
    root=/var/lib/validahdah-go
    mv "$root/data" "$root/failed-$1"
    mv "$root/$1" "$root/data"
  ' sh "$previous"
  docker compose up -d --wait --no-build validahdah
  echo "Restauration échouée au démarrage. Les données précédentes ont été réactivées." >&2
  exit 1
fi

echo "Restauration vérifiée. Données précédentes conservées dans /var/lib/validahdah-go/$previous."
