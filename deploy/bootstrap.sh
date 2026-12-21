#!/usr/bin/env bash
# Installateur public distribué avec chaque GitHub Release stable.
set -Eeuo pipefail

main() (
 repo=Gegarf/ValiDahDah
 export PATH="$PATH:/usr/local/sbin:/usr/sbin:/sbin"
 root() {
  if (( EUID == 0 )); then "$@"; else sudo "$@"; fi
 }
 if (( EUID != 0 )) && ! command -v sudo >/dev/null; then
  echo "Exécutez cette commande depuis un compte disposant de sudo ou depuis root." >&2
  exit 1
 fi
 if ! { : </dev/tty; } 2>/dev/null; then
  echo "Ouvrez un terminal interactif pour choisir les paramètres d'installation." >&2
  exit 1
 fi
 missing=()
 for cmd in curl jq flock sha256sum runuser systemctl useradd ss tar; do
  command -v "$cmd" >/dev/null || missing+=("$cmd")
 done
 if (( ${#missing[@]} )); then
  echo "Installation des prérequis : ${missing[*]}"
  if command -v apt-get >/dev/null; then
   root apt-get update </dev/tty
   root apt-get install -y curl jq ca-certificates iproute2 util-linux coreutils passwd tar </dev/tty
  elif command -v dnf >/dev/null; then
   root dnf install -y curl jq ca-certificates iproute util-linux coreutils shadow-utils tar </dev/tty
  else
   echo "Installez les commandes manquantes : ${missing[*]}" >&2
   exit 1
  fi
 fi
 for cmd in curl jq flock sha256sum runuser systemctl useradd ss tar; do
  command -v "$cmd" >/dev/null || { echo "Commande manquante : $cmd" >&2; exit 1; }
 done
 release=$(curl --proto '=https' --proto-redir '=https' -fsSL --max-time 40 "https://api.github.com/repos/$repo/releases/latest")
 tag=$(jq -er 'select(.draft==false and .prerelease==false) | .tag_name' <<< "$release")
 [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Version stable invalide." >&2; exit 1; }
 jq -e '([.assets[].name]|index("validahdah-install.tar.gz")) != null and ([.assets[].name]|index("SHA256SUMS")) != null' <<< "$release" >/dev/null || { echo "Les fichiers de la release ne sont pas encore disponibles." >&2; exit 1; }
 tmp=$(mktemp -d)
 trap 'rm -rf -- "$tmp"' EXIT
 echo "Téléchargement de ValiDahDah $tag."
 for asset in validahdah-install.tar.gz SHA256SUMS; do
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 --max-time 180 "https://github.com/$repo/releases/download/$tag/$asset" -o "$tmp/$asset"
 done
 expected=$(awk '$2=="validahdah-install.tar.gz" {print $1}' "$tmp/SHA256SUMS")
 [[ "$expected" =~ ^[a-f0-9]{64}$ ]] || { echo "Somme SHA-256 invalide." >&2; exit 1; }
 printf '%s  %s\n' "$expected" "$tmp/validahdah-install.tar.gz" | sha256sum -c -
 tar -xzf "$tmp/validahdah-install.tar.gz" -C "$tmp"
 root bash "$tmp/deploy/install.sh" "$repo" </dev/tty
)

main
