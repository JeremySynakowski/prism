#!/bin/bash
# Lance toutes les suites de tests de Prism et affiche un résumé.
#   tests/run-all.sh            toutes les suites
#   tests/run-all.sh serveur    moteur INVEST + serveur de bout en bout (PowerShell, Windows)
#   tests/run-all.sh ui         interface (Playwright, Linux / WSL)
# Sous WSL, les suites PowerShell passent par le PowerShell de Windows (powershell.exe).
# Si Chromium manque de bibliothèques système et que sudo n'est pas possible, elles sont
# téléchargées une fois dans tests/ui/.deps (sans droits administrateur).
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$DIR/.." && pwd)"
WHAT="${1:-tout}"
declare -a SUMMARY=()
status=0

record() {   # record <nom> <code> <dernière ligne utile>
  if [ "$2" -eq 0 ]; then SUMMARY+=("OK     $1 : $3"); else SUMMARY+=("ÉCHEC  $1 : $3"); status=1; fi
}

winpath() {
  if command -v wslpath >/dev/null; then wslpath -w "$1"; elif command -v cygpath >/dev/null; then cygpath -w "$1"; else echo "$1"; fi
}

run_ps() {   # run_ps <nom> <script relatif à tests/server>
  local log; log="$(mktemp)"
  # Sortie console en UTF-8 pour garder les accents ; le code de sortie du script est transmis.
  powershell.exe -NoProfile -ExecutionPolicy Bypass -Command \
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8; & '$(winpath "$DIR/server/$2")'; exit \$LASTEXITCODE" 2>&1 | tr -d '\r' | tee "$log" | grep -v '^ok '
  local code=${PIPESTATUS[0]}
  record "$1" "$code" "$(grep 'réussis' "$log" | tail -1)"
  rm -f "$log"
}

chromium_deps() {
  local missing=() lib
  for lib in libnss3.so libnspr4.so libasound.so.2; do ldconfig -p 2>/dev/null | grep -q "$lib" || missing+=("$lib"); done
  [ ${#missing[@]} -eq 0 ] && return 0
  local deps="$DIR/ui/.deps"
  if [ ! -d "$deps/root" ]; then
    echo "Bibliothèques manquantes pour Chromium (${missing[*]}) : téléchargement dans tests/ui/.deps…"
    mkdir -p "$deps/debs"
    (cd "$deps/debs" && apt-get download libnss3 libnspr4 >/dev/null && { apt-get download libasound2t64 >/dev/null 2>&1 || apt-get download libasound2 >/dev/null; }) \
      || { echo "Téléchargement impossible : lancez « sudo npx playwright install-deps »."; return 1; }
    for f in "$deps"/debs/*.deb; do dpkg-deb -x "$f" "$deps/root"; done
  fi
  # Dossier des bibliothèques selon le processeur (x86_64-linux-gnu, aarch64-linux-gnu…), comme les paquets téléchargés
  export LD_LIBRARY_PATH="$deps/root/usr/lib/$(uname -m)-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  export PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1
}

run_ui() {
  chromium_deps || { record "Interface" 1 "bibliothèques système de Chromium manquantes"; return; }
  ( cd "$DIR/ui" && { [ -d node_modules ] || npm install --silent; } && npx playwright install chromium >/dev/null ) \
    || { record "Interface" 1 "installation de Playwright impossible"; return; }
  local t tmp; tmp="$(mktemp -d)"
  local -a suites=(po invest discovery refinement preparation entretiens libelle synchro prevision releases onglet-releases releases-livrees bilan sprint planning review ergonomie experiences cloture smlivree smplier smterminee theme frise doublons afaire rappels rappels-discovery suivi jours-ouvres burndown burnup velocite-jira decoupage-termine decoupage-fiche apropos)
  # Suites lancées en même temps, PRISM_TESTS_EN_MEME_TEMPS au plus (par défaut, le nombre de cœurs : au-delà, sur un
  # poste chargé, les délais d'attente de Playwright sont dépassés), chacune avec son faux serveur sur un port libre ; la plus longue
  # (synchro) part en premier. Résultats affichés ensuite dans l'ordre de la liste. Une après l'autre si
  # PRISM_TEST_PORT impose un port, ou avec PRISM_TESTS_UN_PAR_UN=1.
  local max="${PRISM_TESTS_EN_MEME_TEMPS:-$(nproc 2>/dev/null || echo 4)}"
  [[ "$max" =~ ^[1-9][0-9]*$ ]] || max=4
  { [ -n "${PRISM_TEST_PORT:-}" ] || [ -n "${PRISM_TESTS_UN_PAR_UN:-}" ]; } && max=1
  local -a order=(synchro); for t in "${suites[@]}"; do [ "$t" = synchro ] || order+=("$t"); done
  for t in "${order[@]}"; do
    while [ "$(jobs -rp | wc -l)" -ge "$max" ]; do wait -n; done
    { bash "$DIR/ui/run-tests.sh" "$t.test.js" > "$tmp/$t.log" 2>&1; echo $? > "$tmp/$t.code"; } &
  done
  wait
  for t in "${suites[@]}"; do
    grep -v -e '^Skipping host' -e '^PASS' "$tmp/$t.log"
    record "Interface ($t)" "$(cat "$tmp/$t.code" 2>/dev/null || echo 1)" "$(grep -E 'réussis|CRASH' "$tmp/$t.log" | tail -1)"
  done
  rm -rf "$tmp"
}

if [ "$WHAT" = tout ] || [ "$WHAT" = serveur ]; then
  if command -v powershell.exe >/dev/null; then
    echo "== Moteur INVEST =="; run_ps "Moteur INVEST" Template.Tests.ps1
    echo "== Serveur de bout en bout =="; run_ps "Serveur (bout en bout)" E2E.Tests.ps1
  else
    SUMMARY+=("IGNORÉ Suites PowerShell : Windows requis (powershell.exe introuvable)")
  fi
fi
if [ "$WHAT" = tout ] || [ "$WHAT" = ui ]; then echo "== Interface =="; run_ui; fi

echo; echo "== Résumé =="; printf '%s\n' "${SUMMARY[@]}"
exit $status
