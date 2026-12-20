#!/usr/bin/env bash
# Installé sous /usr/local/lib, détenu par root. Aucun contenu fourni par le portail n'est exécuté.
set -Eeuo pipefail
ETC=/etc/validahdah-go
DATA=/var/lib/validahdah-go
CONTROL=/var/lib/validahdah-go-control
BASE=/opt/validahdah-go
BACKUPS=/var/backups/validahdah-go
[[ -r "$ETC/deploy.conf" ]] || exit 0
source "$ETC/deploy.conf"
[[ "$REPOSITORY" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ && "$PORT" =~ ^[0-9]{1,5}$ ]]
[[ "$ARCH" == amd64 || "$ARCH" == arm64 ]]
[[ "$KEEP_BACKUP_DAYS" =~ ^[0-9]{1,4}$ ]]
repo="https://github.com/$REPOSITORY"
exec 9>"$CONTROL/maintenance.lock"
flock -n 9 || exit 0
valid_tag(){ [[ "$1" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; }
current_tag(){
 local target
 target=$(readlink "$BASE/current" 2>/dev/null || true)
 if [[ "$target" == "$BASE/releases/"* ]] && valid_tag "${target##*/}"; then printf '%s' "${target##*/}"; fi
}
installed=$(current_tag)
remote=""; notes=""; checked_at=$(date -u +%FT%TZ)
status(){
 jq -n --arg status "$1" --arg message "$2" --arg current "$installed" --arg remote "$remote" --arg repo "$repo" --arg checked "$checked_at" --arg notes "$notes" \
   '{status:$status,message:$message,current_version:$current,remote_version:$remote,repo:$repo,branch:"Versions stables",checked_at:$checked,release_notes:$notes}' > "$CONTROL/status.tmp"
 chmod 644 "$CONTROL/status.tmp"; mv -f "$CONTROL/status.tmp" "$CONTROL/status.json"
}
backup_status(){
 jq -n --arg status "$1" --arg message "$2" --arg date "$(date -u +%FT%TZ)" '{status:$status,message:$message,checked_at:$date}' > "$CONTROL/backup-status.tmp"
 chmod 644 "$CONTROL/backup-status.tmp"; mv -f "$CONTROL/backup-status.tmp" "$CONTROL/backup-status.json"
}
backup(){
 local suffix file
 suffix=$(od -An -N4 -tx1 /dev/urandom | tr -d ' \n')
 file="$BACKUPS/backup-$(date -u +%Y%m%dT%H%M%SZ)-$suffix.tar.gz"
 backup_status running "Sauvegarde complète (base et PDF)."
 if runuser -u validahdah-go -- env DATA_DIR="$DATA" "$BASE/current/validahdah" backup "$file"; then
   printf '%s\n' "$(date +%s)" > "$CONTROL/last-backup"
   # Never follow symbolic links; only the dedicated unprivileged user can delete its old archives.
   runuser -u validahdah-go -- find "$BACKUPS" -maxdepth 1 -type f -name 'backup-*.tar.gz' -mtime "+$KEEP_BACKUP_DAYS" -delete
   backup_status success "Sauvegarde complète disponible."
   return 0
 fi
 backup_status failed "Échec de la sauvegarde. Consultez le journal systemd."
 return 1
}
switch_release(){
 local tag="$1"
 valid_tag "$tag"; [[ -x "$BASE/releases/$tag/validahdah" ]]
 ln -sfn "$BASE/releases/$tag" "$BASE/current.next"
 mv -Tf "$BASE/current.next" "$BASE/current"
}
health(){
 local tag="$1" pid actual header i
 for i in {1..30}; do
  pid=$(systemctl show -p MainPID --value validahdah-go.service 2>/dev/null || true)
  if [[ "$pid" =~ ^[1-9][0-9]*$ ]]; then
   actual=$(readlink -f "/proc/$pid/exe" 2>/dev/null || true)
   if [[ "$actual" == "$BASE/releases/$tag/validahdah" ]] && systemctl is-active --quiet validahdah-go.service; then
    header=$(curl -fsS --noproxy '*' --max-time 2 -D - -o /dev/null "http://127.0.0.1:$PORT/health" 2>/dev/null | tr -d '\r' | awk 'tolower($1)=="x-validahdah-version:" {print $2}' || true)
    [[ "$header" == "${tag#v}" ]] && return 0
   fi
  fi
  sleep 1
 done
 return 1
}
# Recover an interrupted deployment. Both files and symlink targets are root-owned.
if [[ -f "$CONTROL/installing" ]]; then
 pending=$(cat "$CONTROL/installing")
 previous=$(cat "$CONTROL/previous" 2>/dev/null || true)
 valid_tag "$pending"
 if [[ "$installed" == "$pending" ]] && health "$pending"; then
  rm -f "$CONTROL/installing"
  status success "Version installée et contrôlée après une interruption."
 elif valid_tag "$previous"; then
  switch_release "$previous"
  systemctl restart validahdah-go.service
  if health "$previous"; then
   installed="$previous"; rm -f "$CONTROL/installing"; status failed "Installation interrompue : version précédente rétablie."
  else
   status failed "Installation interrompue : retour automatique indisponible."; exit 1
  fi
 else
  rm -f "$CONTROL/installing"
  status failed "Première installation interrompue. Relancez l'installation."; exit 1
 fi
fi
# Signals are empty files in the application-owned data directory.
install_requested=0; check_requested=0; backup_requested=0
[[ -f "$DATA/update-request" ]] && install_requested=1
[[ -f "$DATA/update-check-request" ]] && check_requested=1
[[ -f "$DATA/backup-request" ]] && backup_requested=1
rm -f -- "$DATA/update-request" "$DATA/update-check-request" "$DATA/backup-request"
now=$(date +%s)
last_backup=$(cat "$CONTROL/last-backup" 2>/dev/null || echo 0)
[[ "$last_backup" =~ ^[0-9]+$ ]] || last_backup=0
did_backup=0
if [[ -n "$installed" ]] && (( backup_requested || now-last_backup >= 86400 )); then
 if backup; then did_backup=1; elif (( install_requested )); then status failed "Installation annulée : échec de la sauvegarde."; exit 1; fi
fi
last_check=$(cat "$CONTROL/last-check" 2>/dev/null || echo 0)
[[ "$last_check" =~ ^[0-9]+$ ]] || last_check=0
if (( ! install_requested && ! check_requested && now-last_check < 600 )); then exit 0; fi
trap 'status failed "Échec de la vérification ou de l’installation. Consultez journalctl."' ERR
printf '%s\n' "$now" > "$CONTROL/last-check"
status checking "Recherche de la dernière GitHub Release stable."
payload=$(mktemp "$CONTROL/release.XXXXXX")
stage=""
cleanup(){ rm -f "$payload"; [[ -z "$stage" ]] || rm -rf -- "$stage"; }
trap cleanup EXIT
http_code=$(curl --proto '=https' --proto-redir '=https' -sS -L --max-time 40 --retry 2 -H 'Accept: application/vnd.github+json' -o "$payload" -w '%{http_code}' "https://api.github.com/repos/$REPOSITORY/releases/latest")
if [[ "$http_code" == 404 ]]; then status waiting "Aucune version stable publique trouvée."; exit 0; fi
[[ "$http_code" == 200 ]]
remote=$(jq -er 'select(.draft==false and .prerelease==false) | .tag_name' "$payload")
valid_tag "$remote"
notes=$(jq -r '(.body // "")[:5000]' "$payload")
if [[ "$installed" == "$remote" ]]; then status up-to-date "Le serveur possède la dernière version stable."; exit 0; fi
if [[ -n "$installed" && "$(printf '%s\n%s\n' "$installed" "$remote" | sort -V | tail -1)" != "$remote" ]]; then
 status refused "La dernière publication est antérieure à la version installée."; exit 0
fi
asset="validahdah-linux-$ARCH"
if ! jq -e --arg asset "$asset" '([.assets[].name]|index($asset)) != null and ([.assets[].name]|index("SHA256SUMS")) != null' "$payload" >/dev/null; then
 status waiting "Les fichiers de cette version ne sont pas encore disponibles."; exit 0
fi
if (( ! install_requested )); then status available "Une version stable est disponible."; exit 0; fi
status running "Téléchargement de l’exécutable et vérification SHA-256."
stage=$(mktemp -d "$BASE/releases/.stage.XXXXXX")
download(){ curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 --max-time 180 "$repo/releases/download/$remote/$1" -o "$stage/$2"; }
download "$asset" validahdah
download SHA256SUMS SHA256SUMS
expected=$(awk -v asset="$asset" '$2==asset {print $1}' "$stage/SHA256SUMS")
[[ "$expected" =~ ^[a-f0-9]{64}$ ]]
actual=$(sha256sum "$stage/validahdah" | awk '{print $1}')
[[ "$actual" == "$expected" ]]
rm -f "$stage/SHA256SUMS"
chmod 755 "$stage" "$stage/validahdah"
# Never execute the downloaded application as root.
[[ "$(runuser -u validahdah-go -- "$stage/validahdah" --version)" == "${remote#v}" ]]
if [[ -e "$BASE/releases/$remote" ]]; then
 [[ "$(sha256sum "$BASE/releases/$remote/validahdah" | awk '{print $1}')" == "$expected" ]] || { status refused "Le contenu d'une version déjà téléchargée a changé."; exit 1; }
else
 mv -T "$stage" "$BASE/releases/$remote"; stage=""
fi
# The previous application continues serving while its SQLite/PDF backup is created.
if [[ -n "$installed" ]] && (( ! did_backup )); then
 status deploying "Sauvegarde des données avant installation."
 if ! backup; then status failed "Installation annulée : sauvegarde impossible."; exit 1; fi
fi
previous="$installed"
printf '%s\n' "$previous" > "$CONTROL/previous"
printf '%s\n' "$remote" > "$CONTROL/installing"
status deploying "Redémarrage et vérification de la nouvelle version."
switch_release "$remote"
if systemctl restart validahdah-go.service && health "$remote"; then
 installed="$remote"; rm -f "$CONTROL/installing"
 status success "Mise à jour installée et vérifiée."
else
 if valid_tag "$previous"; then
  switch_release "$previous"
  if systemctl restart validahdah-go.service && health "$previous"; then
   installed="$previous"; rm -f "$CONTROL/installing"
   status failed "Nouvelle version indisponible : version précédente rétablie. Sauvegarde conservée."
  else
   status failed "Installation et retour automatique en échec : intervention requise."
  fi
 else
  rm -f "$CONTROL/installing"
  status failed "Première installation en échec : consultez les journaux."
 fi
 exit 1
fi
