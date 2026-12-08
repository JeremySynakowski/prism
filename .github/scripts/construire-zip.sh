#!/bin/bash
# Construit le zip prêt à l'emploi de Prism : Prism-X.Y.Z.zip, un seul dossier Prism-X.Y.Z/.
#   .github/scripts/construire-zip.sh [commit (HEAD)] [dossier de sortie (.)]
# Utilisé par le workflow « Version » (release à chaque fusion sur main) et par tests/paquet/verifier-zip.sh ;
# utilisable en local (Linux / WSL). Le contenu vient de « git archive » sur le commit : les fichiers exclus
# sont marqués « export-ignore » dans .gitattributes, les .cmd/.ps1/.txt y reçoivent leurs fins de ligne CRLF.
# Affiche le chemin du zip produit ; sort en erreur si la version est introuvable ou si le zip est vide.
set -euo pipefail
commit="${1:-HEAD}"; sortie="${2:-.}"
v="$(git show "$commit:js/version.js" | grep -oE "PRISM_VERSION = '[0-9]+\.[0-9]+\.[0-9]+'" | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' || true)"
[ -n "$v" ] || { echo "Version introuvable dans js/version.js ($commit)" >&2; exit 1; }
mkdir -p "$sortie"
zip="$(cd "$sortie" && pwd)/Prism-$v.zip"
rm -f "$zip"
git archive --format=zip --prefix="Prism-$v/" -o "$zip" "$commit"
n="$(unzip -Z1 "$zip" | grep -vc '/$' || true)"
[ "$n" -gt 0 ] || { echo "Zip vide : $zip" >&2; rm -f "$zip"; exit 1; }
echo "$zip"
