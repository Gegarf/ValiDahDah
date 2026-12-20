#!/usr/bin/env bash
# sudo bash deploy/install.sh compte/depot [port] [adresse-de-liaison]
set -Eeuo pipefail
[[ $EUID -eq 0 ]] || { echo "Exécutez avec sudo."; exit 1; }
repo=${1:-}; port=${2:-8088}; bind=${3:-127.0.0.1}
[[ "$repo" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ && "$port" =~ ^[0-9]{1,5}$ ]] || { echo "Usage : sudo bash deploy/install.sh compte/depot [8088] [127.0.0.1|0.0.0.0]"; exit 1; }
(( 10#$port >= 1024 && 10#$port <= 65535 ))
[[ "$bind" == 127.0.0.1 || "$bind" == 0.0.0.0 ]]
for cmd in curl jq flock sha256sum runuser systemctl useradd; do command -v "$cmd" >/dev/null || { echo "Installez $cmd."; exit 1; }; done
case "$(uname -m)" in x86_64) arch=amd64;; aarch64|arm64) arch=arm64;; *) echo "Architecture non prise en charge : $(uname -m)"; exit 1;; esac
dir=$(cd -- "$(dirname -- "$0")" && pwd)
ETC=/etc/validahdah-go; DATA=/var/lib/validahdah-go; CONTROL=/var/lib/validahdah-go-control; BASE=/opt/validahdah-go; BACKUPS=/var/backups/validahdah-go
if [[ -s "$ETC/deploy.conf" ]]; then
 echo "Installation déjà configurée. Consultez le README pour reprendre ou mettre à jour."; exit 1
fi
# Preflight stable release before modifying the host.
release=$(curl --proto '=https' --proto-redir '=https' -fsSL --max-time 40 "https://api.github.com/repos/$repo/releases/latest") || { echo "Publiez une GitHub Release stable avant l’installation."; exit 1; }
jq -e --arg asset "validahdah-linux-$arch" '(.tag_name|test("^v[0-9]+\\.[0-9]+\\.[0-9]+$")) and (.draft==false) and (.prerelease==false) and (([.assets[].name]|index($asset)) != null) and (([.assets[].name]|index("SHA256SUMS")) != null)' <<< "$release" >/dev/null || { echo "Publication stable ou fichiers d'installation manquants."; exit 1; }
read -rsp 'Mot de passe personnalisé (facultatif, Entrée pour le mot de passe par défaut) : ' pass; echo
[[ -z "$pass" || ( ${#pass} -ge 12 && ${#pass} -le 256 && "$pass" != *"'"* && "$pass" != *\\* ) ]] || { echo "Mot de passe invalide (évitez apostrophe et antislash dans le fichier)."; exit 1; }
if [[ -z "$pass" ]]; then
 echo "Le mot de passe intégré sera utilisé. Modifiez-le avant de rendre le portail public."
fi
read -rp "URL publique [http://localhost:$port] : " url
url=${url:-http://localhost:$port}
[[ "$url" =~ ^https?://[A-Za-z0-9.:_-]+/?$ ]] || { echo "URL invalide."; exit 1; }
secure=0; [[ "$url" == https://* ]] && secure=1
id validahdah-go >/dev/null 2>&1 || useradd --system --user-group --home-dir "$DATA" --shell /usr/sbin/nologin validahdah-go
install -d -m 700 "$ETC"
install -d -m 755 "$BASE" "$BASE/releases" "$CONTROL" /usr/local/lib/validahdah-go
install -d -o validahdah-go -g validahdah-go -m 700 "$DATA" "$BACKUPS"
umask 077
printf "ADMIN_PASSWORD='%s'\nHOST=%s\nPORT=%s\nPUBLIC_URL=%s\nSECURE_COOKIE=%s\nDATA_DIR=%s\nUPDATE_ENABLED=1\nUPDATE_STATUS_PATH=%s/status.json\nBACKUP_ENABLED=1\nBACKUP_DIR=%s\n" "$pass" "$bind" "$port" "$url" "$secure" "$DATA" "$CONTROL" "$BACKUPS" > "$ETC/app.env"
unset pass
printf "REPOSITORY=%s\nARCH=%s\nPORT=%s\nKEEP_BACKUP_DAYS=14\n" "$repo" "$arch" "$port" > "$ETC/deploy.conf"
umask 022
install -m 755 "$dir/maintenance.sh" /usr/local/lib/validahdah-go/maintenance.sh
install -m 644 "$dir/validahdah-go.service" "$dir/validahdah-go-maintenance.service" "$dir/validahdah-go-maintenance.timer" /etc/systemd/system/
touch "$DATA/update-request"; chown validahdah-go:validahdah-go "$DATA/update-request"
systemctl daemon-reload
systemctl enable validahdah-go.service
systemctl enable --now validahdah-go-maintenance.timer
systemctl start validahdah-go-maintenance.service
echo "Installation : $url"
echo "Configuration SMTP : $ETC/app.env"
echo "État : $CONTROL/status.json ; journaux : journalctl -u validahdah-go-maintenance.service"
