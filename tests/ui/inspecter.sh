#!/bin/bash
# Inspection de l'interface (développement uniquement) : lance le faux serveur, photographie les écrans de Prism
# avec des données de démonstration (tests/ui/captures/inspection/) et signale erreurs JavaScript et débordements.
# Usage : tests/ui/inspecter.sh [onglet…] [--portable] [--clair | --sombre] [--style=essai.css]
#   onglets : home wsjf roadmap releases storymap invest planning review discovery interviews opportunities experiences refinement docs jira settings
#   panneaux du tiroir : sante sprint changements
#   --style=essai.css : feuille ajoutée le temps des captures (montrer une proposition sans modifier le projet)
# Prérequis : ceux des tests d'interface (Node.js, Python 3, npm install && npx playwright install chromium).
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$DIR/../.." && pwd)"
# Bibliothèques de Chromium téléchargées par tests/run-all.sh, si elles manquent au système
deps="$DIR/.deps/root/usr/lib/$(uname -m)-linux-gnu"
[ -d "$deps" ] && export LD_LIBRARY_PATH="$deps${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1
port="${PRISM_TEST_PORT:-$(python3 -I -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')}"
python3 -I "$DIR/mock-server.py" "$ROOT" "$port" >/dev/null 2>&1 & pid=$!
sleep 1
PRISM_TEST_PORT="$port" node --require "$DIR/csp-compat.js" "$DIR/inspecter.js" "$@"; status=$?
kill $pid 2>/dev/null; wait $pid 2>/dev/null
exit $status
