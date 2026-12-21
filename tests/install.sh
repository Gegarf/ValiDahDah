#!/usr/bin/env bash
# Installation et reconfiguration dans des répertoires isolés, sans sudo ni réseau.
set -Eeuo pipefail
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export MOCK_INSTALL="$tmp" PATH="$tmp/bin:$PATH"
mkdir -p "$tmp"/{bin,deploy,units}
cp deploy/maintenance.sh deploy/read-config.sh deploy/restore.sh deploy/*.service deploy/*.timer "$tmp/deploy/"
sed -e '/^\[\[ \$EUID -eq 0 \]\]/d' \
 -e "s|^ETC=.*|ETC=$tmp/etc|" -e "s|^DATA=.*|DATA=$tmp/data|" \
 -e "s|^CONTROL=.*|CONTROL=$tmp/control|" -e "s|^BASE=.*|BASE=$tmp/base|" \
 -e "s|^BACKUPS=.*|BACKUPS=$tmp/backups|" -e "s|^LIB=.*|LIB=$tmp/lib|" \
 -e "s|^UNITS=.*|UNITS=$tmp/units|" deploy/install.sh > "$tmp/deploy/install.sh"
cat > "$tmp/bin/id" <<'MOCK'
#!/usr/bin/env bash
[[ "$*" == validahdah-go ]]
MOCK
cat > "$tmp/bin/install" <<'MOCK'
#!/usr/bin/env bash
args=()
while (($#)); do
 case "$1" in -o|-g) shift 2;; *) args+=("$1"); shift;; esac
done
exec /usr/bin/install "${args[@]}"
MOCK
cat > "$tmp/bin/runuser" <<'MOCK'
#!/usr/bin/env bash
if [[ "$1 $2 $3 $4" == '-u validahdah-go -- touch' ]]; then
 shift 4
 exec touch "$@"
elif [[ "$1 $2 $3 $4" == '-u validahdah-go -- cp' || "$1 $2 $3 $4" == '-u validahdah-go -- chmod' ]]; then
 shift 3
 exec "$@"
elif [[ "$*" == *" restore-backup "* ]]; then
 target=${*: -1}
 archive=${*: -2:1}
 mkdir -p "$target/pdf"
 printf 'restored' > "$target/pdf/restored.pdf"
 [[ "$archive" != *badhealth* ]] || touch "$target/restore-fail"
else
 exit 1
fi
MOCK
cat > "$tmp/bin/chown" <<'MOCK'
#!/usr/bin/env bash
[[ "$1" == validahdah-go:validahdah-go && "$2" == "$MOCK_INSTALL/data.restore."* ]]
MOCK
cat > "$tmp/bin/ss" <<'MOCK'
#!/usr/bin/env bash
port=${*: -1}; port=${port##*:}
if [[ "$port" == 9999 || "$port" == "$(cat "$MOCK_INSTALL/active-port" 2>/dev/null || true)" ]]; then echo "LISTEN"; fi
MOCK
cat > "$tmp/bin/systemctl" <<'MOCK'
#!/usr/bin/env bash
set -e
root=$MOCK_INSTALL
printf '%s\n' "$*" >> "$root/systemctl.log"
case "$*" in
 'is-active --quiet validahdah-go.service') [[ -f "$root/active-port" ]];;
 'start validahdah-go-maintenance.service')
   [[ -f "$root/data/update-request" ]]
   rm "$root/data/update-request"
   mkdir -p "$root/base/releases/v0.7.0"
   printf '#!/bin/sh\nexit 0\n' > "$root/base/releases/v0.7.0/validahdah"
   chmod +x "$root/base/releases/v0.7.0/validahdah"
   ln -sfn "$root/base/releases/v0.7.0" "$root/base/current"
   sed -n 's/^PORT=//p' "$root/etc/app.env" > "$root/active-port";;
 'restart validahdah-go.service'|'start validahdah-go.service')
   port=$(sed -n 's/^PORT=//p' "$root/etc/app.env")
   [[ "$port" != "$(cat "$root/fail-port" 2>/dev/null || true)" ]] || exit 1
   printf '%s\n' "$port" > "$root/active-port";;
 'stop validahdah-go.service') rm -f "$root/active-port";;
 *) exit 0;;
esac
MOCK
cat > "$tmp/bin/curl" <<'MOCK'
#!/usr/bin/env bash
set -e
if [[ "$*" == *api.github.com* ]]; then
 echo '{"tag_name":"v0.7.0","draft":false,"prerelease":false,"assets":[{"name":"validahdah-linux-amd64"},{"name":"validahdah-linux-arm64"},{"name":"SHA256SUMS"},{"name":"validahdah-install.tar.gz"}]}'
elif [[ "$*" == *github.com/*/releases/download/v0.7.0/* ]]; then
 url=""; output=""
 while (($#)); do
  case "$1" in
    -o) output=$2; shift;;
    https://github.com/*) url=$1;;
  esac
  shift
 done
 cp -- "$MOCK_INSTALL/assets/${url##*/}" "$output"
else
 url=${*: -1}; port=${url#http://127.0.0.1:}; port=${port%/health}
 [[ "$port" == "$(cat "$MOCK_INSTALL/active-port")" ]]
 [[ ! -e "$MOCK_INSTALL/data/restore-fail" ]]
 printf 'HTTP/1.1 200 OK\r\nX-ValiDahDah-Version: 0.7.0\r\n'
fi
MOCK
chmod +x "$tmp/bin/"*
installer="$tmp/deploy/install.sh"
# Refus des entrées invalides et d'un port occupé, puis installation HTTPS.
printf '80\n9999\n\nhttp://public.example\nhttps://portal.example/\n-1\n\n' | bash "$installer"
[[ ! -e "$tmp/etc/deploy.conf" ]]
grep -Fxq 'PORT=8088' "$tmp/etc/app.env"
grep -Fxq 'PUBLIC_URL=https://portal.example' "$tmp/etc/app.env"
grep -Fxq 'SECURE_COOKIE=1' "$tmp/etc/app.env"
grep -Fxq 'KEEP_BACKUP_DAYS=14' "$tmp/etc/app.env"
grep -Fxq 'REPOSITORY=Gegarf/ValiDahDah' "$tmp/etc/app.env"
[[ "$(stat -c '%a' "$tmp/etc/app.env")" == 600 ]]
printf 'ADMIN_PASSWORD=fixture\n# configuration privée\n' >> "$tmp/etc/app.env"
mkdir -p "$tmp/data/pdf"
printf 'données de test' > "$tmp/data/pdf/document.pdf"
# Modifier les valeurs, conserver les autres réglages et les PDF, sans mise à jour.
printf '8090\nhttps://new.example\n30\n\n' | bash "$installer"
grep -Fxq 'PORT=8090' "$tmp/etc/app.env"
[[ ! -e "$tmp/etc/deploy.conf" ]]
grep -Fxq 'PUBLIC_URL=https://new.example' "$tmp/etc/app.env"
grep -Fxq 'KEEP_BACKUP_DAYS=30' "$tmp/etc/app.env"
grep -Fxq 'ADMIN_PASSWORD=fixture' "$tmp/etc/app.env"
[[ "$(cat "$tmp/data/pdf/document.pdf")" == 'données de test' ]]
[[ "$(grep -c '^start validahdah-go-maintenance.service$' "$tmp/systemctl.log")" == 1 ]]
# Entrée conserve les valeurs et le port actuellement utilisé par le service.
printf '\n\n\n\n' | bash "$installer"
grep -Fxq 'PUBLIC_URL=https://new.example' "$tmp/etc/app.env"
# Simuler une installation qui utilise encore deux fichiers, avec un secret
# conservé dans app.env et les paramètres du superviseur dans deploy.conf.
grep -E '^(REPOSITORY|ARCH|PORT|KEEP_BACKUP_DAYS)=' "$tmp/etc/app.env" > "$tmp/etc/deploy.conf"
sed -i -E '/^(REPOSITORY|ARCH|KEEP_BACKUP_DAYS)=/d' "$tmp/etc/app.env"
printf '#!/bin/sh\n# Ancien superviseur\n' > "$tmp/lib/maintenance.sh"
cp "$tmp/lib/maintenance.sh" "$tmp/maintenance.previous"
# Reconfiguration échouée : restauration de la configuration et de l'ancien superviseur.
cp "$tmp/etc/app.env" "$tmp/app.previous"
cp "$tmp/etc/deploy.conf" "$tmp/deploy.previous"
printf '9898\n' > "$tmp/fail-port"
if printf '9898\nhttps://failed.example\n5\nn\n' | bash "$installer"; then echo "Le redémarrage simulé devait échouer"; exit 1; fi
cmp "$tmp/etc/app.env" "$tmp/app.previous"
cmp "$tmp/etc/deploy.conf" "$tmp/deploy.previous"
cmp "$tmp/lib/maintenance.sh" "$tmp/maintenance.previous"
[[ "$(cat "$tmp/active-port")" == 8090 ]]
rm "$tmp/fail-port"
# Migration réussie : fusion, suppression du fichier devenu inutile et conservation du secret.
printf '\n\n\n\n' | bash "$installer"
[[ ! -e "$tmp/etc/deploy.conf" ]]
grep -Fxq 'KEEP_BACKUP_DAYS=30' "$tmp/etc/app.env"
grep -Fxq 'REPOSITORY=Gegarf/ValiDahDah' "$tmp/etc/app.env"
grep -Fxq 'ADMIN_PASSWORD=fixture' "$tmp/etc/app.env"
[[ "$(grep -c '^PORT=' "$tmp/etc/app.env")" == 1 ]]
[[ "$(stat -c '%a' "$tmp/etc/app.env")" == 600 ]]
cmp deploy/maintenance.sh "$tmp/lib/maintenance.sh"
# Mise à jour explicitement demandée et URL locale : le cookie sécurisé est désactivé.
printf '8100\nhttp://localhost:8100\n\no\n' | bash "$installer"
grep -Fxq 'SECURE_COOKIE=0' "$tmp/etc/app.env"
[[ "$(grep -c '^start validahdah-go-maintenance.service$' "$tmp/systemctl.log")" == 2 ]]
# Adapter automatiquement l'adresse locale par défaut au nouveau port.
printf '8101\n\n\nn\n' | bash "$installer"
grep -Fxq 'PUBLIC_URL=http://localhost:8101' "$tmp/etc/app.env"
if printf '8102\n' | bash "$installer"; then echo "L'annulation devait échouer"; exit 1; fi
grep -Fxq 'PORT=8101' "$tmp/etc/app.env"
echo "Installateur : OK (configuration unique, migration, conservation des données, rollback et mise à jour sur demande)"

# Restaurer dans un espace isolé, conserver SMTP et les données précédentes.
sed -e '/^\[\[ \$EUID -eq 0 \]\]/d' \
 -e "s|^ETC=.*|ETC=$tmp/etc|" -e "s|^DATA=.*|DATA=$tmp/data|" \
 -e "s|^CONTROL=.*|CONTROL=$tmp/control|" -e "s|^BASE=.*|BASE=$tmp/base|" \
 -e "s|^BACKUPS=.*|BACKUPS=$tmp/backups|" deploy/restore.sh > "$tmp/deploy/restore.sh"
printf 'SMTP privé' > "$tmp/data/smtp.json"
printf 'Clé privée' > "$tmp/data/share.key"
touch "$tmp/backups/backup-20260101.tar.gz"
printf '1\nRESTAURER\n' | bash "$tmp/deploy/restore.sh"
[[ "$(cat "$tmp/data/pdf/restored.pdf")" == restored ]]
[[ "$(cat "$tmp/data/smtp.json")" == 'SMTP privé' ]]
[[ "$(cat "$tmp/data/share.key")" == 'Clé privée' ]]
[[ -f "$(find "$tmp" -path '*/data.previous.*/data/pdf/document.pdf' -type f -print -quit)" ]]
touch "$tmp/backups/backup-20260102-badhealth.tar.gz"
if printf '1\nRESTAURER\n' | bash "$tmp/deploy/restore.sh"; then
 echo "La restauration simulée devait échouer"; exit 1
fi
[[ ! -e "$tmp/data/restore-fail" && "$(cat "$tmp/active-port")" == 8101 ]]
[[ "$(cat "$tmp/data/pdf/restored.pdf")" == restored ]]
echo "Restauration : OK (préparation, conservation des données et retour arrière)"

# Le lanceur contrôle l'archive avant de confier l'installation à sudo.
# Les tests automatisés substituent une entrée standard au terminal interactif.
mkdir -p "$tmp/assets" "$tmp/archive/deploy"
cat > "$tmp/archive/deploy/install.sh" <<'MOCK'
#!/usr/bin/env bash
[[ "$1" == Gegarf/ValiDahDah ]]
touch "$MOCK_INSTALL/bootstrap-started"
MOCK
cat > "$tmp/bin/sudo" <<'MOCK'
#!/usr/bin/env bash
[[ "$1" == bash && "$2" == */deploy/install.sh ]] || exit 1
exec "$@"
MOCK
chmod +x "$tmp/bin/sudo"
tar -czf "$tmp/assets/validahdah-install.tar.gz" -C "$tmp/archive" deploy
(cd "$tmp/assets" && sha256sum validahdah-install.tar.gz > SHA256SUMS)
sed 's|/dev/tty|/dev/null|g' deploy/bootstrap.sh > "$tmp/bootstrap.sh"
bash "$tmp/bootstrap.sh"
[[ -f "$tmp/bootstrap-started" ]]
rm "$tmp/bootstrap-started"
printf 'Archive modifiée' >> "$tmp/assets/validahdah-install.tar.gz"
if bash "$tmp/bootstrap.sh"; then
 echo "Le lanceur devait refuser l'archive modifiée"; exit 1
fi
[[ ! -e "$tmp/bootstrap-started" ]]
echo "Lanceur : OK (GitHub Release stable et vérification SHA-256 avant exécution)"
