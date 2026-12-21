#!/usr/bin/env bash
# Restauration interactive hors ligne, depuis une copie technique vérifiée.
set -Eeuo pipefail
[[ $EUID -eq 0 ]] || { echo "Exécutez avec sudo."; exit 1; }
ETC=/etc/validahdah-go
DATA=/var/lib/validahdah-go
CONTROL=/var/lib/validahdah-go-control
BASE=/opt/validahdah-go
BACKUPS=/var/backups/validahdah-go
source "$(dirname -- "$0")/read-config.sh"
port=$(config_value "$ETC/app.env" PORT)
[[ "$port" =~ ^[0-9]{1,5}$ ]]
exec 8>"$CONTROL/install.lock"
flock -n 8 || { echo "Une installation est en cours."; exit 1; }
exec 9>"$CONTROL/maintenance.lock"
flock -n 9 || { echo "Une maintenance est en cours. Réessayez après sa fin."; exit 1; }
[[ -d "$DATA" && -x "$BASE/current/validahdah" ]]
mapfile -t archives < <(find "$BACKUPS" -maxdepth 1 -type f -name 'backup-*.tar.gz' -printf '%f\n' | sort -r)
(( ${#archives[@]} )) || { echo "Aucune copie technique disponible."; exit 1; }
for i in "${!archives[@]}"; do printf '%d) %s\n' "$((i+1))" "${archives[i]}"; done
read -r -p 'Numéro de la copie à restaurer : ' choice
[[ "$choice" =~ ^[1-9][0-9]{0,5}$ ]] && (( choice <= ${#archives[@]} )) || { echo "Choix invalide."; exit 1; }
archive="$BACKUPS/${archives[choice-1]}"
echo "La restauration remplacera les données actives par cette copie. L'état actuel sera conservé dans un dossier privé."
read -r -p 'Saisissez RESTAURER pour confirmer : ' confirmation
[[ "$confirmation" == RESTAURER ]] || { echo "Restauration annulée."; exit 1; }
stage=$(mktemp -d "${DATA}.restore.XXXXXX")
previous=$(mktemp -d "${DATA}.previous.XXXXXX")
stopped=0; switched=0; success=0
cleanup() {
 local code=$?
 if (( ! success )); then
  if (( switched )); then
   if ! systemctl stop validahdah-go.service; then
    echo "Arrêt du service impossible. Les données précédentes restent dans $previous/data." >&2
    exit 1
   fi
   mv -- "$DATA" "$stage"
  fi
  if [[ -d "$previous/data" ]]; then mv -- "$previous/data" "$DATA"; fi
  if (( stopped )); then systemctl start validahdah-go.service || echo "Redémarrage impossible : consultez les journaux." >&2; fi
  echo "La restauration a échoué. Les données précédentes ont été conservées." >&2
  rmdir -- "$previous" 2>/dev/null || true
 fi
 rm -rf -- "$stage"
 exit "$code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
chown validahdah-go:validahdah-go "$stage"
runuser -u validahdah-go -- env DATA_DIR="$stage" "$BASE/current/validahdah" restore-backup "$archive" "$stage"
stopped=1
systemctl stop validahdah-go.service
for secret in smtp.json share.key; do
 if [[ -f "$DATA/$secret" ]]; then
  runuser -u validahdah-go -- cp -- "$DATA/$secret" "$stage/$secret"
  runuser -u validahdah-go -- chmod 600 "$stage/$secret"
 fi
done
mv -- "$DATA" "$previous/data"
mv -- "$stage" "$DATA"
switched=1
systemctl start validahdah-go.service
tag=$(basename "$(readlink -f "$BASE/current")")
header=$(curl -fsS --noproxy '*' --retry 5 --retry-connrefused --max-time 3 -D - -o /dev/null "http://127.0.0.1:$port/health" | tr -d '\r' | awk 'tolower($1)=="x-validahdah-version:" {print $2}')
if [[ "$header" != "${tag#v}" ]] || ! systemctl is-active --quiet validahdah-go.service; then
 echo "Le portail restauré ne répond pas correctement." >&2
 exit 1
fi
success=1
echo "Restauration vérifiée. Anciennes données conservées dans $previous/data."
