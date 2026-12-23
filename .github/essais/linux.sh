#!/bin/bash
# Installe le deb puis lance le programme installé et l'AppImage dans un affichage virtuel.
# Usage : linux.sh <version> <dossier des fichiers> <dossier des captures>
set -euo pipefail
version="$1"
dossier="$(realpath "$2")"
mkdir -p "$3"
captures="$(realpath "$3")"

export DISPLAY=:98
Xvfb "$DISPLAY" -screen 0 1366x900x24 -nolisten tcp >/dev/null 2>&1 &
affichage=$!
trap 'kill "$affichage" 2>/dev/null || true' EXIT
sleep 2

essayer() { # nom commande...
  local nom="$1" pid fenetre=""
  shift
  TTO_USER_DATA="$(mktemp -d)" setsid "$@" >"$captures/$nom.log" 2>&1 &
  pid=$!
  for _ in $(seq 60); do
    fenetre="$(xdotool search --onlyvisible --name '^Text to One$' 2>/dev/null | head -1 || true)"
    [ -n "$fenetre" ] && break
    kill -0 "$pid" 2>/dev/null || break
    sleep 1
  done
  sleep 8
  import -window root "$captures/$nom.png" || true
  if [ -z "$fenetre" ] || ! kill -0 "$pid" 2>/dev/null; then
    echo "ÉCHEC : $nom n'a pas ouvert sa fenêtre ou s'est arrêté"
    cat "$captures/$nom.log"
    exit 1
  fi
  echo "OK : $nom, fenêtre ouverte et programme toujours actif"
  kill -- "-$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  sleep 2
}

sudo apt-get install -y "$dossier/text-to-one_${version}_amd64.deb"
test "$(dpkg-query -W -f '${Version}' text-to-one)" = "$version"
essayer deb text-to-one
sudo apt-get remove -y text-to-one
if command -v text-to-one; then echo "ÉCHEC : le programme est encore là après la désinstallation"; exit 1; fi

chmod +x "$dossier/Text-to-One-$version.AppImage"
essayer appimage "$dossier/Text-to-One-$version.AppImage"
