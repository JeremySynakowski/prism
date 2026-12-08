#!/bin/bash
# Vérifie le zip prêt à l'emploi de Prism (Prism-X.Y.Z.zip publié dans les Releases GitHub).
#   tests/paquet/verifier-zip.sh                 construit le zip depuis HEAD puis le vérifie
#   tests/paquet/verifier-zip.sh <Prism-X.Y.Z.zip>   vérifie un zip déjà construit (ou téléchargé)
# Contrôles : un seul dossier racine Prism-X.Y.Z (version de js/version.js), fichiers attendus présents,
# fichiers de développement absents, liste blanche des entrées de premier niveau, CRLF des .cmd/.ps1/.txt,
# BOM UTF-8 des .ps1. Sort en erreur au premier écart, en listant tous les écarts.
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$DIR/../.." && pwd)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
erreurs=0
ko() { echo "ÉCHEC : $*"; erreurs=$((erreurs+1)); }

if [ $# -ge 1 ]; then
  ZIP="$1"
  [ -f "$ZIP" ] || { echo "ÉCHEC : zip introuvable ($ZIP)"; exit 1; }
else
  ZIP="$(bash "$ROOT/.github/scripts/construire-zip.sh" HEAD "$TMP")" || { echo "ÉCHEC : construction du zip impossible"; exit 1; }
fi
nom="$(basename "$ZIP")"
[[ "$nom" =~ ^Prism-([0-9]+\.[0-9]+\.[0-9]+)\.zip$ ]] || { echo "ÉCHEC : nom du fichier inattendu ($nom)"; exit 1; }
v="${BASH_REMATCH[1]}"

mkdir -p "$TMP/x" && unzip -q "$ZIP" -d "$TMP/x" || { echo "ÉCHEC : zip illisible"; exit 1; }

# Un seul dossier racine, au nom de la version
racines="$(ls -A "$TMP/x")"
[ "$racines" = "Prism-$v" ] || { echo "ÉCHEC : racine attendue Prism-$v, trouvé : $(echo $racines)"; exit 1; }
P="$TMP/x/Prism-$v"

# La version du nom est celle affichée dans « À propos »
grep -q "PRISM_VERSION = '$v'" "$P/js/version.js" 2>/dev/null || ko "js/version.js ne porte pas la version $v"

# Fichiers attendus
for f in Lancer-Prism.cmd serveur-prism.ps1 prism.html css/prism.css js/app.js js/version.js \
         moteur/Moteur.ps1 moteur/PdfTextExtractor.cs Lisez-moi.txt README.md; do
  [ -f "$P/$f" ] || ko "fichier attendu absent : $f"
done
for d in lib exemples; do
  [ -d "$P/$d" ] && [ -n "$(ls -A "$P/$d")" ] || ko "dossier attendu absent ou vide : $d/"
done

# Fichiers de développement interdits
for f in tests .github .claude docs CLAUDE.md GLOSSARY.md skills-lock.json .gitattributes .gitignore; do
  [ -e "$P/$f" ] && ko "fichier de développement livré : $f"
done

# Liste blanche des entrées de premier niveau : un nouveau fichier ou dossier doit être ajouté ici
# (livré aux utilisateurs) ou exclu par « export-ignore » dans .gitattributes.
AUTORISES=" Lancer-Prism.cmd Lisez-moi.txt README.md css exemples js lib moteur prism.html serveur-prism.ps1 "
for e in $(ls -A "$P"); do
  case "$AUTORISES" in *" $e "*) ;; *) ko "entrée inattendue à la racine : $e (à livrer ? sinon export-ignore dans .gitattributes)" ;; esac
done

# Fins de ligne Windows et BOM UTF-8
while IFS= read -r -d '' f; do
  r="${f#$P/}"
  [ "$(grep -vc $'\r$' "$f")" = 0 ] || ko "fin de ligne non CRLF : $r"
  case "$f" in *.ps1) [ "$(head -c3 "$f" | od -An -tx1 | tr -d ' ')" = efbbbf ] || ko "BOM UTF-8 absent : $r" ;; esac
done < <(find "$P" -type f \( -name '*.cmd' -o -name '*.ps1' -o -name '*.txt' \) -print0)

n="$(find "$P" -type f | wc -l)"
if [ $erreurs -gt 0 ]; then echo "$erreurs écart(s) dans $nom"; exit 1; fi
echo "Zip $nom : $n fichiers, contenu conforme — 1/1 réussis"
