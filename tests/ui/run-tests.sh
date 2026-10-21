#!/bin/bash
# Tests d'interface (développement uniquement) : lance le faux serveur puis les scénarios.
# Prérequis : Node.js, Python 3 ; une fois : npm install && npx playwright install chromium
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$DIR/../.." && pwd)"
status=0
for t in "${@:-po.test.js invest.test.js discovery.test.js}"; do
  for f in $t; do
    rm -f "$DIR/mock-log.json"
    python3 -I "$DIR/mock-server.py" "$ROOT" 47818 & pid=$!
    sleep 1
    node "$DIR/$f" || status=1
    kill $pid 2>/dev/null; wait $pid 2>/dev/null
  done
done
exit $status
