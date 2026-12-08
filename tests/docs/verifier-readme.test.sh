#!/bin/bash
# Tests du contrôle de documentation (tests/docs/verifier-readme.py) sur des README fabriqués,
# puis contrôle du vrai README. Lancé par « tests/run-all.sh docs ».
set -u
DIR="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$DIR/../.." && pwd)"
CHECK="$DIR/verifier-readme.py"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
ok=0; ko=0
cas() {   # cas <nom> <code attendu> <texte attendu ou ""> : contrôle $tmp/README.md
  local out code; out="$(python3 "$CHECK" "$tmp/README.md" 2>&1)"; code=$?
  if [ "$code" -eq "$2" ] && { [ -z "$3" ] || grep -qF -- "$3" <<<"$out"; }; then ok=$((ok + 1)); echo "ok $1"
  else ko=$((ko + 1)); echo "ÉCHEC $1 (code $code, attendu $2 ; « $3 »)"; echo "$out" | sed 's/^/    /'; fi
}
mkdir -p "$tmp/docs"; printf '# Sécurité\n\n## Le token Jira\n' > "$tmp/docs/securite.md"; : > "$tmp/Lisez-moi.txt"
BON='# Prism

## Sommaire

- [Démarrer (Windows)](#démarrer-windows)
- [Roadmap & releases](#roadmap--releases)

## Démarrer (Windows)

Voir [le mode d’emploi](Lisez-moi.txt) et [le token](docs/securite.md#le-token-jira).

## Roadmap & releases

| Fichier | Rôle |
|---|---|
'
printf '%s' "$BON" > "$tmp/README.md"; cas "README conforme" 0 "README conforme"
{ printf '%s' "$BON"; printf '| %s |\n' "$(head -c 400 /dev/zero | tr '\0' x)"; } > "$tmp/README.md"; cas "ligne de tableau longue tolérée" 0 ""
{ printf '%s' "$BON"; head -c 301 /dev/zero | tr '\0' a; echo; } > "$tmp/README.md"; cas "ligne trop longue" 1 "ligne 16 : 301 caractères"
{ printf '%s' "$BON"; for i in $(seq 1 60); do head -c 250 /dev/zero | tr '\0' a; echo; done; } > "$tmp/README.md"; cas "README trop gros" 1 "limite 12 Ko"
printf "%s" "$BON" | sed "s/^## Sommaire$/## Contenu/" > "$tmp/README.md"; cas "sommaire absent" 1 "sommaire absent"
{ printf '%s' "$BON"; echo '[x](docs/absent.md)'; } > "$tmp/README.md"; cas "fichier lié absent" 1 "lien cassé : docs/absent.md"
{ printf '%s' "$BON"; echo '[x](#inconnue)'; } > "$tmp/README.md"; cas "ancre du sommaire absente" 1 "lien cassé : #inconnue"
{ printf '%s' "$BON"; echo '[x](docs/securite.md#token)'; } > "$tmp/README.md"; cas "ancre d’un autre fichier absente" 1 "lien cassé : docs/securite.md#token"
{ printf '%s' "$BON"; echo '[x](https://example.com/absent.md) `[y](absent.md)`'; } > "$tmp/README.md"; cas "liens externes et code ignorés" 0 ""
out="$(python3 "$CHECK" "$ROOT/README.md" 2>&1)"; code=$?; echo "$out"
if [ "$code" -eq 0 ]; then ok=$((ok + 1)); else ko=$((ko + 1)); fi
echo "Contrôle de la documentation : $ok réussis, $ko en échec"
[ "$ko" -eq 0 ]
