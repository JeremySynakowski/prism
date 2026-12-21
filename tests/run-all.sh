#!/bin/bash
# Lance toutes les suites de tests de Prism et affiche un résumé.
#   tests/run-all.sh            toutes les suites
#   tests/run-all.sh serveur    moteur INVEST + serveur de bout en bout (PowerShell, Windows)
#   tests/run-all.sh ui         interface (Playwright, Linux / WSL)
#   tests/run-all.sh paquet     zip prêt à l'emploi des Releases (contenu, CRLF, BOM)
#   tests/run-all.sh docs       contrôle de la documentation (taille du README, lignes, sommaire, liens)
#   tests/run-all.sh ui discovery experiences   seulement ces suites d'interface (nom de tests/ui/<nom>.test.js)
#   tests/run-all.sh ui @discovery              le groupe Discovery (voir GROUPE_DISCOVERY)
#   tests/run-all.sh liste      affiche les suites d'interface et les groupes
# Le résumé donne la durée de chaque suite, le total et les suites les plus lentes.
# Sous WSL, les suites PowerShell passent par le PowerShell de Windows (powershell.exe).
# Si Chromium manque de bibliothèques système et que sudo n'est pas possible, elles sont
# téléchargées une fois dans tests/ui/.deps (sans droits administrateur).
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$DIR/.." && pwd)"
WHAT="${1:-tout}"
[ $# -gt 0 ] && shift
declare -a SUMMARY=() TIMES=()
status=0
T0=$SECONDS

# Suites d'interface (tests/ui/<nom>.test.js) et groupes de suites
UI_SUITES=(po a11y equipes invest discovery refinement preparation entretiens libelle synchro prevision releases onglet-releases releases-livrees bilan sprint planning review ergonomie experiences cloture smlivree smplier smterminee theme frise doublons afaire rappels rappels-discovery suivi jours-ouvres burndown burnup velocite-jira decoupage-termine decoupage-fiche apropos pilotage-historique pilotage pilotage-saisie pilotage-synthese pilotage-decisions pilotage-rituel accueil-perso opportunites recherche filrouge apprentissage seance kanban ecritures-jira onglets lien-fiche sprint-vide etiquette tableau configuration)
GROUPE_DISCOVERY=(discovery bilan experiences entretiens opportunites filrouge rappels-discovery decoupage-fiche frise ergonomie apprentissage lien-fiche)

secs() { awk -v s="$1" 'BEGIN { printf "%.1f", s }' | tr . ,; }   # durée en secondes, virgule décimale

record() {   # record <nom> <code> <dernière ligne utile> [durée en secondes]
  local d=""; if [ -n "${4:-}" ]; then d=" ($(secs "$4") s)"; TIMES+=("$4	$1"); fi
  if [ "$2" -eq 0 ]; then SUMMARY+=("OK     $1 : $3$d"); else SUMMARY+=("ÉCHEC  $1 : $3$d"); status=1; fi
}

now() { date +%s.%N; }
elapsed() { awk -v a="$1" -v b="$(now)" 'BEGIN { printf "%.2f", b - a }'; }

winpath() {
  if command -v wslpath >/dev/null; then wslpath -w "$1"; elif command -v cygpath >/dev/null; then cygpath -w "$1"; else echo "$1"; fi
}

run_ps() {   # run_ps <nom> <script relatif à tests/server>
  local log t; log="$(mktemp)"; t="$(now)"
  # Sortie console en UTF-8 pour garder les accents ; le code de sortie du script est transmis.
  powershell.exe -NoProfile -ExecutionPolicy Bypass -Command \
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8; & '$(winpath "$DIR/server/$2")'; exit \$LASTEXITCODE" 2>&1 | tr -d '\r' | tee "$log" | grep -v '^ok '
  local code=${PIPESTATUS[0]}
  record "$1" "$code" "$(grep 'réussis' "$log" | tail -1)" "$(elapsed "$t")"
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

# Sous WSL, le dossier du projet est sur le disque Windows (/mnt/c), où charger Playwright prend 20 à 30 s PAR SUITE.
# Une copie de node_modules est donc gardée sur le disque Linux (~/.cache/prism-tests), recopiée si package.json change ;
# tests/ui/playwright-local.js y redirige require('playwright'). PRISM_PW_LOCAL=0 pour désactiver.
playwright_local() {
  case "$DIR" in /mnt/*) ;; *) return 0 ;; esac
  [ "${PRISM_PW_LOCAL:-1}" = 0 ] && return 0
  local cache="${XDG_CACHE_HOME:-$HOME/.cache}/prism-tests"
  if ! cmp -s "$DIR/ui/package.json" "$cache/package.json" 2>/dev/null || [ ! -d "$cache/node_modules/playwright" ]; then
    echo "Copie de node_modules sur le disque Linux ($cache), une seule fois…"
    rm -rf "$cache"; mkdir -p "$cache" && cp -r "$DIR/ui/node_modules" "$DIR/ui/package.json" "$cache/" || { rm -rf "$cache"; return 0; }
  fi
  cp "$DIR/ui/playwright-local.js" "$cache/" || return 0   # copié aussi : le chemin du projet peut contenir des espaces, NODE_OPTIONS les sépare
  export PRISM_PW_DIR="$cache" NODE_OPTIONS="--require $cache/playwright-local.js${NODE_OPTIONS:+ $NODE_OPTIONS}"
}

run_ui() {   # run_ui [suite|@groupe]… (aucune : toutes)
  local -a suites=(); local a g ok
  if [ $# -eq 0 ]; then suites=("${UI_SUITES[@]}"); fi
  for a in "$@"; do
    a="${a%.test.js}"
    if [ "$a" = @discovery ]; then suites+=("${GROUPE_DISCOVERY[@]}"); continue; fi
    ok=0; for g in "${UI_SUITES[@]}"; do [ "$g" = "$a" ] && ok=1; done
    if [ $ok -eq 0 ]; then
      echo "Suite d'interface inconnue : « $a »." >&2
      echo "Suites valides : ${UI_SUITES[*]}" >&2
      echo "Groupes : @discovery (${GROUPE_DISCOVERY[*]})" >&2
      status=1; return
    fi
    suites+=("$a")
  done
  # Doublons retirés (un groupe et une suite nommés ensemble), ordre conservé
  mapfile -t suites < <(printf '%s\n' "${suites[@]}" | awk '!vu[$0]++')
  chromium_deps || { record "Interface" 1 "bibliothèques système de Chromium manquantes"; return; }
  ( cd "$DIR/ui" && { [ -d node_modules ] || npm install --silent; } ) || { record "Interface" 1 "installation de Playwright impossible"; return; }
  playwright_local
  ( cd "$DIR/ui" && { node -e "process.exit(require('fs').existsSync(require('playwright').chromium.executablePath()) ? 0 : 1)" 2>/dev/null \
      || npx playwright install chromium >/dev/null; } ) \
    || { record "Interface" 1 "installation de Playwright impossible"; return; }
  local t tmp; tmp="$(mktemp -d)"
  # Suites lancées en même temps, PRISM_TESTS_EN_MEME_TEMPS au plus (par défaut, le nombre de cœurs : au-delà, sur un
  # poste chargé, les délais d'attente de Playwright sont dépassés), chacune avec son faux serveur sur un port libre ; la plus longue
  # (synchro) part en premier. Résultats affichés ensuite dans l'ordre de la liste. Une après l'autre si
  # PRISM_TEST_PORT impose un port, ou avec PRISM_TESTS_UN_PAR_UN=1.
  local max="${PRISM_TESTS_EN_MEME_TEMPS:-$(nproc 2>/dev/null || echo 4)}"
  [[ "$max" =~ ^[1-9][0-9]*$ ]] || max=4
  { [ -n "${PRISM_TEST_PORT:-}" ] || [ -n "${PRISM_TESTS_UN_PAR_UN:-}" ]; } && max=1
  local -a order=(); for t in "${suites[@]}"; do [ "$t" = synchro ] && order+=(synchro); done
  for t in "${suites[@]}"; do [ "$t" = synchro ] || order+=("$t"); done
  for t in "${order[@]}"; do
    while [ "$(jobs -rp | wc -l)" -ge "$max" ]; do wait -n; done
    { d="$(now)"; bash "$DIR/ui/run-tests.sh" "$t.test.js" > "$tmp/$t.log" 2>&1; echo $? > "$tmp/$t.code"; elapsed "$d" > "$tmp/$t.time"; } &
  done
  wait
  for t in "${suites[@]}"; do
    grep -v -e '^Skipping host' -e '^PASS' "$tmp/$t.log"
    record "Interface ($t)" "$(cat "$tmp/$t.code" 2>/dev/null || echo 1)" "$(grep -E 'réussis|CRASH' "$tmp/$t.log" | tail -1)" "$(cat "$tmp/$t.time" 2>/dev/null)"
  done
  rm -rf "$tmp"
}

case "$WHAT" in
  tout|serveur|ui|paquet|docs|liste) ;;
  *) echo "Argument inconnu : « $WHAT » (attendu : serveur, ui [suites…], paquet, docs, liste)." >&2; exit 2 ;;
esac
if [ "$WHAT" = liste ]; then
  echo "Suites d'interface : ${UI_SUITES[*]}"; echo "Groupe @discovery : ${GROUPE_DISCOVERY[*]}"; exit 0
fi
if [ $# -gt 0 ] && [ "$WHAT" != ui ]; then echo "Des noms de suites ne s'utilisent qu'avec « ui »." >&2; exit 2; fi
if [ "$WHAT" = tout ] || [ "$WHAT" = serveur ]; then
  if command -v powershell.exe >/dev/null; then
    echo "== Moteur INVEST =="; run_ps "Moteur INVEST" Template.Tests.ps1
    echo "== Serveur de bout en bout =="; run_ps "Serveur (bout en bout)" E2E.Tests.ps1
  else
    SUMMARY+=("IGNORÉ Suites PowerShell : Windows requis (powershell.exe introuvable)")
  fi
fi
if [ "$WHAT" = tout ] || [ "$WHAT" = paquet ]; then
  echo "== Zip prêt à l'emploi =="; t="$(now)"; log="$(bash "$DIR/paquet/verifier-zip.sh" 2>&1)"; code=$?
  echo "$log"; record "Zip prêt à l'emploi" "$code" "$(echo "$log" | tail -1)" "$(elapsed "$t")"
fi
if [ "$WHAT" = tout ] || [ "$WHAT" = docs ]; then
  echo "== Documentation =="; t="$(now)"; log="$(bash "$DIR/docs/verifier-readme.test.sh" 2>&1)"; code=$?
  echo "$log" | grep -v '^ok '; record "Documentation" "$code" "$(echo "$log" | tail -1)" "$(elapsed "$t")"
fi
if [ "$WHAT" = tout ] || [ "$WHAT" = ui ]; then echo "== Interface =="; run_ui "$@"; fi

echo; echo "== Résumé =="; printf '%s\n' "${SUMMARY[@]}"
if [ ${#TIMES[@]} -gt 1 ]; then
  echo; echo "== Suites les plus lentes =="
  printf '%s\n' "${TIMES[@]}" | sort -rn | head -5 | while IFS=$'\t' read -r d n; do echo "$(secs "$d") s  $n"; done
fi
echo; echo "Durée totale : $(secs $((SECONDS - T0))) s"
exit $status
