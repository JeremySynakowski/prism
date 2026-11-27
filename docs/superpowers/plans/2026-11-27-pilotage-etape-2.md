# Pilotage produit, étape 2 : indicateurs saisis — plan d'implémentation

> Exécution native, en continu (décision du PO : feu vert sur tout, décisions prises sans question).

**Objectif :** permettre au PO de créer ses propres indicateurs (adoption, satisfaction, incidents…), d'y saisir des relevés datés (à la main ou par CSV), de les rattacher à un produit, une Epic / Feature ou une release, de comparer deux Epics et de confronter le WSJF prévu à l'impact constaté des Epics livrées.

**Spec :** `docs/superpowers/specs/2026-11-27-pilotage-produit-design.md` (section « Étape 2 »). Étape 1 déjà fusionnée (registre `MET_CALC`, `metCards`, `metState`, onglet Pilotage).

## Contraintes
- Tout en français (typographie française), `esc()` sur tout texte inséré, jamais d'envoi à Jira ni à l'IA, aucune connexion externe (saisie manuelle ou CSV lu dans la page).
- `S.metrics.items` sous `main` : forme contrôlée par `metClean()`, déjà dans `pcEmpty` / `pcDiff` / sauvegardes / synchronisation ; ne pas toucher à `S.metrics.decisions` (étape 3).
- Mesures collectives : aucun champ « personne » dans un indicateur ou un relevé.
- Nouveau fichier `js/indicateurs.js` après `pilotage.js` ; nouvelle suite `pilotage-saisie` dans `UI_SUITES`. `README.md`, `Lisez-moi.txt`, `CLAUDE.md` à jour.

## Modèle
`S.metrics.items[]` : `{ id, name (≤ 80), persp ('value'|'tech'|'team'|'predict'), unit (≤ 20), dir ('up'|'down'), question (≤ 200), target, threshold (nombres ou null), scope: { type: 'product'|'epic'|'release', key }, impact (booléen, scope epic seulement : l'indicateur d'impact de cette Epic, un seul par Epic), readings: [{ date, value, note (≤ 300) }] (triés par date, une par jour, 1 000 au plus : au-delà, saisie et import sont refusés), archived (booléen), created (AAAA-MM-JJ) }`. 100 indicateurs au plus.

## Tâches (chacune : test rouge, code, test vert, commit)
1. **Modèle** — `metClean` contrôle les items (`metItemClean`) ; tests dans `tests/ui/pilotage-saisie.test.js`.
2. **Cartes et relevés** — `metCards` ajoute les indicateurs saisis à leur zone (carte « saisi » : valeur du dernier relevé, tendance, état d'après cible et seuil, date du relevé, portée) ; « Relever » (date, valeur, note ; un relevé par jour, remplacé si même date ; date future refusée), liste des relevés avec suppression ; carte sans relevé : « Aucun relevé ».
3. **Création et modification** — « + Indicateur » (catalogue de modèles : adoption, usage, satisfaction NPS et CSAT, rétention, valeur métier, incidents, disponibilité, couverture de tests, moral de l'équipe, absences ; ou indicateur libre), portée (produit, Epic / Feature du backlog lu, release), cible et seuil cohérents, modifier, archiver / rétablir, supprimer après confirmation.
4. **CSV** — `indicateur;date;valeur;note` (séparateur `;` ou `,` détecté, dates AAAA-MM-JJ ou JJ/MM/AAAA, virgule décimale) : aperçu (relevés ajoutés, remplacés, lignes ignorées avec la raison) puis confirmation ; indicateur inconnu ignoré (jamais créé) ; export des relevés au même format.
5. **Comparaison et impact** — panneau « Comparer deux Epics » (WSJF prévu, taille, avancement, lead et cycle time du périmètre, indicateurs rattachés) ; désigner l'indicateur d'impact d'une Epic ; tableau « Epics livrées : WSJF prévu et impact constaté » (dernier relevé de l'indicateur d'impact face à sa cible).
6. **Documentation et aide** — sections d'aide, `README.md`, `Lisez-moi.txt`, `CLAUDE.md` ; passe complète ; pull request, CI, fusion.

## Revue : cas à ne pas oublier
Relevé à date future ; deux relevés le même jour ; valeur non numérique ; cible meilleure que seuil ; indicateur dont l'Epic n'existe plus dans le backlog lu (affiché « Epic absente du backlog lu », jamais perdu) ; CSV avec BOM, guillemets, fins de ligne Windows ; HTML dans un nom ou une note ; export puis réimport identique ; deux Epics identiques choisies ; Epic sans indicateur ni WSJF.
