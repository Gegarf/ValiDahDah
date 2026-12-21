#!/usr/bin/env bash
# sudo bash deploy/install.sh [compte/depot]
set -Eeuo pipefail
[[ $EUID -eq 0 ]] || { echo "Exécutez avec sudo."; exit 1; }
repo=${1:-Gegarf/ValiDahDah}
[[ $# -le 1 && "$repo" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]] || { echo "Usage : sudo bash deploy/install.sh [compte/depot]"; exit 1; }
for cmd in curl jq flock sha256sum runuser systemctl useradd ss; do command -v "$cmd" >/dev/null || { echo "Installez $cmd."; exit 1; }; done
case "$(uname -m)" in x86_64) arch=amd64;; aarch64|arm64) arch=arm64;; *) echo "Architecture non prise en charge : $(uname -m)"; exit 1;; esac
dir=$(cd -- "$(dirname -- "$0")" && pwd)
source "$dir/read-config.sh"
ETC=/etc/validahdah-go
DATA=/var/lib/validahdah-go
CONTROL=/var/lib/validahdah-go-control
BASE=/opt/validahdah-go
BACKUPS=/var/backups/validahdah-go
LIB=/usr/local/lib/validahdah-go
UNITS=/etc/systemd/system

install -d -m 755 "$CONTROL"
exec 8>"$CONTROL/install.lock"
flock -n 8 || { echo "Une installation est déjà en cours."; exit 1; }

valid_port() { [[ "$1" =~ ^[0-9]{1,5}$ ]] && (( 10#$1 >= 1024 && 10#$1 <= 65535 )); }
valid_url() {
 local pattern='^https?://([A-Za-z0-9][A-Za-z0-9.-]*|\[[0-9A-Fa-f:]+\])(:([0-9]{1,5}))?$' url_port
 [[ "$1" =~ $pattern ]] || return 1
 url_port=${BASH_REMATCH[3]}
 [[ -z "$url_port" ]] || (( 10#$url_port >= 1 && 10#$url_port <= 65535 )) || return 1
 [[ "$1" == https://* || "$1" =~ ^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?$ ]]
}
prompt() {
 local answer
 printf '%s [%s] : ' "$1" "$2" >&2
 IFS= read -r answer || { echo "Installation annulée." >&2; exit 1; }
 printf '%s' "${answer:-$2}"
}

existing=0; installed=0; old_port=8088; old_url=""; retention=14
if [[ -s "$ETC/app.env" ]]; then
 configured_repo=$(config_value "$ETC/app.env" REPOSITORY)
 configured_arch=$(config_value "$ETC/app.env" ARCH)
 retention=$(config_value "$ETC/app.env" KEEP_BACKUP_DAYS)
 if [[ -z "$configured_repo" && -z "$configured_arch" && -z "$retention" && -s "$ETC/deploy.conf" ]]; then
  # Consolidate settings from installations created before the unified file.
  configured_repo=$(config_value "$ETC/deploy.conf" REPOSITORY)
  configured_arch=$(config_value "$ETC/deploy.conf" ARCH)
  retention=$(config_value "$ETC/deploy.conf" KEEP_BACKUP_DAYS)
 fi
 [[ "$configured_repo" == "$repo" && "$configured_arch" == "$arch" ]] || { echo "Le dépôt ou l'architecture configuré diffère. Vérifiez la configuration serveur."; exit 1; }
 old_port=$(config_value "$ETC/app.env" PORT); old_url=$(config_value "$ETC/app.env" PUBLIC_URL)
 valid_port "$old_port" || { echo "Le port configuré est invalide."; exit 1; }
 [[ "$retention" =~ ^[0-9]{1,4}$ ]] || { echo "La rétention configurée est invalide."; exit 1; }
 existing=1
 [[ ! -x "$BASE/current/validahdah" ]] || installed=1
 id validahdah-go >/dev/null 2>&1 || { echo "Compte système absent. Vérifiez l’installation existante."; exit 1; }
 echo "Installation existante détectée. Appuyez sur Entrée pour conserver une valeur."
elif [[ -e "$ETC/app.env" || -e "$ETC/deploy.conf" ]]; then
 echo "Installation incomplète : app.env est absent ou vide. Vérifiez la configuration avant de continuer."; exit 1
fi

while true; do
 port=$(prompt 'Port local (1024 à 65535)' "$old_port")
 if ! valid_port "$port"; then echo "Port invalide."; continue; fi
 port=$((10#$port))
 if [[ -n "$(ss -H -ltn "sport = :$port")" ]] && { [[ "$port" != "$old_port" ]] || (( ! installed )) || ! systemctl is-active --quiet validahdah-go.service; }; then
  echo "Le port $port est déjà utilisé. Choisissez un autre port."
  continue
 fi
 break
done
url_default=$old_url
if [[ -z "$url_default" || "$url_default" == "http://localhost:$old_port" ]]; then url_default="http://localhost:$port"; fi
while true; do
 url=$(prompt 'URL publique (HTTPS, ou HTTP en local)' "$url_default")
 url=${url%/}
 if valid_url "$url"; then break; fi
 echo "URL invalide. Indiquez une origine HTTPS comme https://validation.example.com ou une adresse HTTP locale."
done
secure=0; [[ "$url" != https://* ]] || secure=1
while true; do
 days=$(prompt 'Rétention des copies techniques (jours)' "$retention")
 if [[ "$days" =~ ^[0-9]{1,4}$ ]]; then days=$((10#$days)); break; fi
 echo "Indiquez un nombre de jours entre 0 et 9999."
done
update=1
if (( installed )); then
 while true; do
  answer=$(prompt 'Installer aussi la dernière version stable ? (o/N)' N)
  case "$answer" in
   o|O|oui|Oui) update=1; break;;
   n|N|non|Non) update=0; break;;
   *) echo "Répondez o ou n.";;
  esac
 done
fi
if (( update )); then
 release=$(curl --proto '=https' --proto-redir '=https' -fsSL --max-time 40 "https://api.github.com/repos/$repo/releases/latest") || { echo "Publiez une GitHub Release stable avant l’installation."; exit 1; }
 jq -e --arg asset "validahdah-linux-$arch" '(.tag_name|test("^v[0-9]+\\.[0-9]+\\.[0-9]+$")) and (.draft==false) and (.prerelease==false) and (([.assets[].name]|index($asset)) != null) and (([.assets[].name]|index("SHA256SUMS")) != null)' <<< "$release" >/dev/null || { echo "Publication stable ou fichiers d'installation manquants."; exit 1; }
fi

if (( ! existing )); then
 id validahdah-go >/dev/null 2>&1 || useradd --system --user-group --home-dir "$DATA" --shell /usr/sbin/nologin validahdah-go
 install -d -m 700 "$ETC"
 install -d -m 755 "$BASE" "$BASE/releases" "$LIB"
 install -d -o validahdah-go -g validahdah-go -m 700 "$DATA" "$BACKUPS"
fi
# Protect changes to the health-check port from concurrent maintenance.
exec 9>"$CONTROL/maintenance.lock"
flock 9
umask 077
stage=$(mktemp -d "$ETC/.install.XXXXXX")
rollback=0
cleanup() {
 local code=$?
 if (( rollback )); then
  echo "Échec de la reconfiguration : rétablissement des paramètres précédents." >&2
  if (( existing )); then
   mv -f -- "$stage/old-app.env" "$ETC/app.env"
   for script in maintenance.sh read-config.sh restore.sh; do
    if [[ -f "$stage/old-$script" ]]; then
     install -m 755 "$stage/old-$script" "$LIB/$script"
    else
     rm -f -- "$LIB/$script"
    fi
   done
   if (( installed )); then
    systemctl restart validahdah-go.service || echo "Redémarrage après restauration impossible. Consultez systemctl status validahdah-go." >&2
   fi
  else
   rm -f -- "$ETC/app.env"
  fi
 fi
 rm -rf -- "$stage"
 exit "$code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
if (( existing )); then
 cp -- "$ETC/app.env" "$stage/old-app.env"
 for script in maintenance.sh read-config.sh restore.sh; do
  if [[ -f "$LIB/$script" ]]; then cp -- "$LIB/$script" "$stage/old-$script"; fi
 done
 awk '!/^[[:space:]]*(PORT|PUBLIC_URL|SECURE_COOKIE|REPOSITORY|ARCH|KEEP_BACKUP_DAYS)[[:space:]]*=/' "$ETC/app.env" > "$stage/app.env"
else
 printf '# ValiDahDah — configuration serveur\nHOST=127.0.0.1\nDATA_DIR=%s\nUPDATE_ENABLED=1\nUPDATE_STATUS_PATH=%s/status.json\n' "$DATA" "$CONTROL" > "$stage/app.env"
fi
printf 'PORT=%s\nPUBLIC_URL=%s\nSECURE_COOKIE=%s\n' "$port" "$url" "$secure" >> "$stage/app.env"
printf 'REPOSITORY=%s\nARCH=%s\nKEEP_BACKUP_DAYS=%s\n' "$repo" "$arch" "$days" >> "$stage/app.env"
rollback=1
mv -f -- "$stage/app.env" "$ETC/app.env"
umask 022
install -d -m 755 "$LIB"
install -m 755 "$dir/read-config.sh" "$dir/maintenance.sh" "$dir/restore.sh" "$LIB/"
install -m 644 "$dir/validahdah-go.service" "$dir/validahdah-go-maintenance.service" "$dir/validahdah-go-maintenance.timer" "$UNITS/"
systemctl daemon-reload
systemctl enable validahdah-go.service
health() {
 local tag header
 tag=$(basename "$(readlink -f "$BASE/current")")
 [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || return 1
 header=$(curl -fsS --noproxy '*' --retry 5 --retry-connrefused --max-time 3 -D - -o /dev/null "http://127.0.0.1:$port/health" | tr -d '\r' | awk 'tolower($1)=="x-validahdah-version:" {print $2}') || return 1
 [[ "$header" == "${tag#v}" ]] && systemctl is-active --quiet validahdah-go.service
}
if (( installed )); then
 if ! systemctl restart validahdah-go.service || ! health; then
  echo "Service indisponible sur le port $port."; exit 1
 fi
fi
rollback=0
rm -f -- "$ETC/deploy.conf"
flock -u 9
if (( update )); then
 runuser -u validahdah-go -- touch "$DATA/update-request"
 if ! systemctl start validahdah-go-maintenance.service; then
  systemctl status validahdah-go-maintenance.service --no-pager || true
  echo "Échec de l’installation ; consultez journalctl -u validahdah-go-maintenance.service."; exit 1
 fi
fi
systemctl enable --now validahdah-go-maintenance.timer
if ! systemctl start validahdah-go.service || ! health; then
 systemctl status validahdah-go.service --no-pager || true
 echo "Service indisponible ; consultez journalctl -u validahdah-go.service."; exit 1
fi
echo "Installation opérationnelle : $url"
echo "Proxy inverse : http://127.0.0.1:$port"
echo "Configuration serveur : $ETC/app.env"
if (( ! installed )); then echo "Première visite : choisissez votre mot de passe administrateur dès la mise en ligne du portail."; fi
echo "Relancez la commande d'installation pour modifier ces paramètres."
