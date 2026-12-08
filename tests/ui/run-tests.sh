#!/bin/bash
# Tests d'interface (développement uniquement) : lance le faux serveur puis les scénarios.
# Prérequis : Node.js, Python 3 ; une fois : npm install && npx playwright install chromium
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$DIR/../.." && pwd)"
status=0
# Date du jour figée pour les tests (un mercredi) : les durées en jours ouvrés ne dépendent plus du jour de la semaine où ils tournent
export PRISM_TEST_TODAY="${PRISM_TEST_TODAY:-2026-11-04}"
# Port libre choisi à chaque passage (ou imposé par PRISM_TEST_PORT) : deux suites peuvent tourner en même temps
free_port() { python3 -I -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()'; }
for t in "${@:-po.test.js invest.test.js discovery.test.js refinement.test.js preparation.test.js entretiens.test.js libelle.test.js synchro.test.js prevision.test.js releases.test.js onglet-releases.test.js releases-livrees.test.js bilan.test.js sprint.test.js planning.test.js review.test.js ergonomie.test.js experiences.test.js cloture.test.js smlivree.test.js smplier.test.js smterminee.test.js theme.test.js frise.test.js doublons.test.js afaire.test.js rappels.test.js rappels-discovery.test.js suivi.test.js jours-ouvres.test.js burndown.test.js burnup.test.js velocite-jira.test.js decoupage-termine.test.js decoupage-fiche.test.js apropos.test.js opportunites.test.js filrouge.test.js apprentissage.test.js seance.test.js}"; do
  for f in $t; do
    port="${PRISM_TEST_PORT:-$(free_port)}"
    python3 -I "$DIR/mock-server.py" "$ROOT" "$port" & pid=$!
    # Attend que le faux serveur écoute (10 s au plus) au lieu d'une pause fixe d'une seconde
    for _ in $(seq 100); do (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null && break; sleep 0.1; done
    PRISM_TEST_PORT="$port" node --require "$DIR/csp-compat.js" "$DIR/$f" || status=1
    kill $pid 2>/dev/null; wait $pid 2>/dev/null
  done
done
exit $status
