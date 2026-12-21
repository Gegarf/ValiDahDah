#!/usr/bin/env bash
# Exercices du superviseur en environnement isolé, sans réseau ni systemd réels.
set -Eeuo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{etc,data,control,base/releases,backups,bin}
sed -e "s|^ETC=.*|ETC=$tmp/etc|" -e "s|^DATA=.*|DATA=$tmp/data|" -e "s|^CONTROL=.*|CONTROL=$tmp/control|" -e "s|^BASE=.*|BASE=$tmp/base|" -e "s|^BACKUPS=.*|BACKUPS=$tmp/backups|" deploy/maintenance.sh > "$tmp/maintenance.sh"
cp deploy/read-config.sh "$tmp/"
cat > "$tmp/etc/app.env" <<'EOT'
REPOSITORY=studio/validahdah
PORT=8088
ARCH=amd64
KEEP_BACKUP_DAYS=14
ADMIN_PASSWORD=$(touch "$MOCK_DIR/config-executed")
EOT
export MOCK_DIR="$tmp" PATH="$tmp/bin:$PATH"
mkdir -p "$tmp/base/releases/v0.5.0"
echo 0.5.0 > "$tmp/base/releases/v0.5.0/validahdah"; chmod +x "$tmp/base/releases/v0.5.0/validahdah"
ln -s "$tmp/base/releases/v0.5.0" "$tmp/base/current"
echo v0.5.1 > "$tmp/remote"
cat > "$tmp/bin/curl" <<'EOT'
#!/bin/bash
set -e
out="" url="" header=0
while (($#)); do case "$1" in
 -o) out="$2"; shift;; -D) header=1; shift;; -w|-H|--proto|--proto-redir|--max-time|--retry|--noproxy) shift;; https://*|http://*) url="$1";;
esac; shift; done
tag=$(cat "$MOCK_DIR/remote")
if [[ "$url" == *api.github.com* ]]; then
 jq -n --arg tag "$tag" '{tag_name:$tag,draft:false,prerelease:false,body:"Notes de test",assets:[{name:"validahdah-linux-amd64"},{name:"SHA256SUMS"}]}' > "$out"; printf 200
elif [[ "$url" == */validahdah-linux-amd64 ]]; then
 printf '%s\n' "${tag#v}" > "$out"
elif [[ "$url" == */SHA256SUMS ]]; then
 sha=$(printf '%s\n' "${tag#v}"|sha256sum|awk '{print $1}')
 [[ ! -e "$MOCK_DIR/bad-hash" ]] || sha=$(printf "%064d" 0)
 printf '%s  validahdah-linux-amd64\n' "$sha" > "$out"
else
 current=$(/usr/bin/readlink "$MOCK_DIR/base/current")
 printf 'HTTP/1.1 200 OK\r\nX-ValiDahDah-Version: %s\r\n\r\n' "${current##*/v}"
fi
EOT
cat > "$tmp/bin/runuser" <<'EOT'
#!/bin/bash
set -e
if [[ "$*" == *" backup "* ]]; then
  printf 'backup\n' > "${@: -1}"
elif [[ "$*" == *" verify-backup "* ]]; then
  [[ ! -e "$MOCK_DIR/bad-backup" ]]
elif [[ "${@: -1}" == "--version" ]]; then
  cat "${@: -2:1}"
elif [[ "$*" == *" find "* ]]; then
  exit 0
elif [[ "${4:-}" =~ ^(mktemp|cp|sha256sum|mv|rm)$ ]]; then
  shift 3
  exec "$@"
else
  exit 1
fi
EOT
cat > "$tmp/bin/systemctl" <<'EOT'
#!/bin/bash
case "$1" in
 show) echo 12345;;
 is-active) exit 0;;
 restart)
   target=$(/usr/bin/readlink "$MOCK_DIR/base/current")
   if [[ -f "$MOCK_DIR/fail-tag" && "${target##*/}" == "$(cat "$MOCK_DIR/fail-tag")" ]]; then exit 1; fi
   exit 0;;
 *) exit 0;;
esac
EOT
cat > "$tmp/bin/readlink" <<'EOT'
#!/bin/bash
if [[ "$*" == *"/proc/12345/exe"* ]]; then echo "$(/usr/bin/readlink "$MOCK_DIR/base/current")/validahdah"; else exec /usr/bin/readlink "$@"; fi
EOT
printf '#!/bin/sh\nexit 0\n' > "$tmp/bin/sleep"
chmod +x "$tmp/bin/"*
bash "$tmp/maintenance.sh"
[[ ! -e "$tmp/control/status.json" ]]
[[ ! -e "$tmp/config-executed" ]]
touch "$tmp/data/update-check-request"; bash "$tmp/maintenance.sh"
grep -q '"status": "available"' "$tmp/control/status.json"
[[ "$(/usr/bin/readlink "$tmp/base/current")" == */v0.5.0 ]]
[[ -z "$(find "$tmp/backups" -type f)" ]]
touch "$tmp/data/update-request"; bash "$tmp/maintenance.sh"
grep -q '"status": "success"' "$tmp/control/status.json"
[[ "$(/usr/bin/readlink "$tmp/base/current")" == */v0.5.1 ]]
echo v0.5.2 > "$tmp/remote"; echo v0.5.2 > "$tmp/fail-tag"
touch "$tmp/data/update-request"
if bash "$tmp/maintenance.sh"; then echo "L'installation simulée devait échouer"; exit 1; fi
grep -q '"status": "failed"' "$tmp/control/status.json"
[[ "$(/usr/bin/readlink "$tmp/base/current")" == */v0.5.1 ]]
rm "$tmp/fail-tag"
echo v0.5.3 > "$tmp/remote"; touch "$tmp/bad-hash" "$tmp/data/update-request"
if bash "$tmp/maintenance.sh"; then echo "La vérification SHA devait échouer"; exit 1; fi
[[ "$(/usr/bin/readlink "$tmp/base/current")" == */v0.5.1 ]]
grep -q '"status": "failed"' "$tmp/control/status.json"
rm "$tmp/bad-hash"
touch "$tmp/bad-backup" "$tmp/data/update-request"
if bash "$tmp/maintenance.sh"; then exit 1; fi
[[ -n "$(find "$tmp/backups" -name '*.failed')" ]]
echo "Superviseur : OK (copie avant mise à jour, SHA-256 et retour arrière)"
