# Pilotage produit : mesures et indicateurs (onglet « Pilotage »)

## Intention
Prism sait déjà mesurer la **production** (vélocité, burndown, burnup, santé et préparation du backlog, bilan post-livraison des fiches Discovery). Il ne mesure ni le **flux réel** (lead time, cycle time), ni la **valeur** (effet d'une livraison), ni la **vie d'ensemble du produit** (technique, fonctionnel, équipe). Le PO ne peut donc pas, avec des faits, arbitrer entre deux Epics, savoir si une livraison a eu l'effet voulu, annoncer des dates fiables, ni justifier l'arrêt d'une fonctionnalité.

Référentiel : Evidence-Based Management (Scrum.org, PSPO) : valeur actuelle, valeur non réalisée, time to market, capacité à innover. **Chaque indicateur sert une décision** ; sans question de décision ni seuil, il n'a pas sa place.

## Objectifs
- Un onglet **Pilotage** qui donne une vue d'ensemble par perspective : Fonctionnel / valeur, Technique / qualité, Équipe / flux, Prévisibilité.
- Un **catalogue d'indicateurs unique** mêlant indicateurs calculés (fournis) et indicateurs saisis (créés par le PO), avec cible, seuil, relevés datés, tendance, question de décision.
- Le **cycle time** (début du travail → fin) dès l'étape 1, en plus du lead time et du débit.
- Rattacher un indicateur à une Epic, une Feature ou une release ; **comparer deux Epics** sur les mêmes critères.
- Un **journal des décisions** (persévérer, pivoter, arrêter) rattaché aux indicateurs.

## Hors périmètre
- Aucune connexion à une source externe (analytics, support, finance) : saisie manuelle ou import CSV seulement.
- Aucune écriture vers Jira, aucun envoi à l'IA.
- Aucune gestion d'OKR, aucune cible fixée automatiquement, aucune « analyse » générée par l'IA.

## Contre-objectifs (échec même si ça marche)
- Un tableau de bord que personne ne regarde : chiffres bruts sans seuil ni décision.
- **Aucune mesure par personne** : ne jamais lire ni stocker l'assigné ni l'auteur des transitions ; mesures d'équipe collectives uniquement, et l'aide de l'onglet le dit.
- Vélocité ou débit présentés comme des objectifs à atteindre.
- Indicateurs de vanité, avancement chiffré trompeur.

## Contraintes (CLAUDE.md, à respecter telles quelles)
- Jira reste en **lecture seule** : le relais accepte GET sur `/rest/api/3/` et `/rest/agile/1.0/`. L'historique se lit par `expand=changelog` (paramètre de requête d'une route déjà autorisée) ; ne pas élargir les listes autorisées. Aucune nouvelle écriture.
- Scripts classiques, un fichier `js/pilotage.js` ajouté dans l'ordre de `prism.html`, `esc()` pour tout texte inséré, français et typographie française, `.ps1` en UTF-8 avec BOM, PowerShell 5.1.
- Nouvel état `S.metrics` enregistré sous `main` : `pcEmpty()` / `pcDiff()`, sauvegardes, synchronisation entre postes, forme contrôlée au chargement par un `metClean()` dans `stockage.js`. Les tickets Jira restent sous la clé `jira` : toute modification de `S.issues` pose `jiraDirty = true`.
- **Jours ouvrés** (`workDays` de `commun.js`) pour lead time, cycle time et durées ; âges de tickets restent calendaires comme `sante.js`.
- Une nouvelle route ou un nouveau type de fichier doit aussi être ajouté au faux serveur `tests/ui/mock-server.py`. Nouvelle suite `pilotage` ajoutée à `UI_SUITES` de `run-all.sh`. `README.md` et `Lisez-moi.txt` mis à jour. Ne pas toucher à `js/version.js`.
- Identifiants internes conservés (`opo-*`, `outil-po`, etc.). Un nouveau réglage local (ex. repli d'une perspective) va dans le localStorage `opo-…`, jamais dans `S`.

## Approches envisagées
- **A. Tableau de bord entièrement calculé** : rapide, mais ne répond ni à « effet d'une livraison » ni à « arrêter une fonctionnalité ». Écartée.
- **B. Catalogue d'indicateurs unique, calculés et saisis** : une seule structure, comparaison d'Epics, journal des décisions. **Choisie par le PO**, avec cycle time dès l'étape 1.
- **C. Touches dans les onglets existants** : pas de vue d'ensemble. Écartée.

## Conception (approche B)

### Modèle de données
`S.metrics = { items: [...], decisions: [...], calc: { calcId: { target, threshold, hidden } } }`
- `items` : indicateurs **saisis** `{ id, name, persp, unit, dir ('up' | 'down'), question, target, threshold, scope: { type: 'product' | 'epic' | 'release', key }, readings: [{ date, value, note }], archived, created }`. `persp` ∈ `value | tech | team | predict`.
- `calc` : réglages des indicateurs **calculés** (jamais leurs valeurs, recalculées à chaque `render()` comme `TD_RULES`) ; seuls cible, seuil et masquage sont enregistrés.
- `decisions` : `{ id, metricId (ou calcId), scope, date, verdict ('persist' | 'pivot' | 'stop'), note }`, toutes conservées.
- Registre `MET_CALC` dans `pilotage.js` : `{ id, persp, label, unit, dir, question, compute(ctx) → { value, series, sub } | null }`. Un indicateur sans donnée suffisante renvoie `null` et affiche « données insuffisantes », jamais un zéro trompeur.

### Cycle time : lecture de l'historique Jira
- Le ticket gagne `hist` : suite compacte `[[date, cat]]` des changements de **catégorie de statut** (`new` / `indeterminate` / `done`), dates seulement, sans auteur. Stockée avec les tickets sous la clé `jira`.
- **Début du travail** = première entrée dans la catégorie `indeterminate` ; **fin** = `resolved` (résolution finale). Cycle time = jours ouvrés entre les deux. Un ticket jamais passé en cours est exclu du cycle time (il compte dans le lead time). Un ticket rouvert garde son début d'origine.
- Lecture **séparée et incrémentale** après la synchronisation habituelle : seuls les tickets sans `hist`, ou dont le statut a changé depuis, et limités aux tickets terminés depuis 12 mois ou en cours. Avancement visible dans le bandeau, échec isolé sans bloquer la synchronisation, comptage des tickets non lus.
- Le choix entre `expand=changelog` sur la recherche (limite de lignes d'historique par ticket) et l'appel `/issue/{clé}/changelog` en secours est laissé à l'exécutant ; il doit gérer la pagination et les limites de Jira Cloud.

### Étape 1 : socle et indicateurs calculés
Onglet **Pilotage** (bouton direct du bandeau, avec `data-short`), page en quatre zones par perspective ; chaque carte : valeur, tendance (mini-graphique SVG en ligne, sans bibliothèque), seuil, question de décision, repère « données insuffisantes ». Indicateurs calculés :
- **Équipe / flux** : débit par sprint (tickets et points), lead time et **cycle time** (médiane et 85e percentile, fenêtre glissante, nuage de points), travail en cours (nombre et âge), stabilité de la vélocité (coefficient de variation), engagé contre livré (données `S.scrum.plans`).
- **Technique / qualité** : répartition du travail par type (Story, Bug, Task…), bugs ouverts et leur âge, bugs créés et résolus par sprint, indicateurs de santé du backlog (`sante.js`).
- **Prévisibilité** : écart entre date prévue et livraison réelle des releases clôturées (`S.slices`, jours ouvrés), fiabilité de la prévision de release.
- **Fonctionnel / valeur** : hypothèses Discovery validées, invalidées, abandonnées et délai de l'idée à la décision ; bilans post-livraison (`f.review`) agrégés.

### Étape 2 : indicateurs saisis, rattachement, comparaison
Création d'indicateurs (catalogue de modèles : adoption, usage, satisfaction, rétention, valeur métier, incidents, disponibilité, couverture de tests, moral de l'équipe, absences…), relevés datés à la main ou par import CSV, rattachement à une Epic / Feature / release (`scope`), comparaison côte à côte de deux Epics (WSJF prévu, valeur mesurée, cycle time, points, indicateurs rattachés), confrontation WSJF prévu / impact constaté pour les Epics livrées.

### Étape 3 : rituel de décision
Journal des décisions, rappels dans « À faire » (nouvelle règle de `TD_RULES`, relevé attendu non fait ; clé d'occurrence = indicateur + échéance), encart « Qu'avons-nous appris ? Quelle décision ? » dans la Sprint review.

### Découpage en livraisons
Chaque étape = une branche et une pull request, jamais de push sur `main` (agent `backlog-po` pour la réalisation, après validation du plan). L'étape 1 se découpe encore : (1a) lecture de l'historique et modèle, (1b) onglet et indicateurs de flux, (1c) indicateurs technique, prévisibilité et Discovery.

## Tests
- Fonctions de calcul (percentiles, jours ouvrés, fenêtres) testées en suite UI avec dates figées (`PRISM_TEST_TODAY`).
- Faux Jira de l'E2E : réponses avec historique, pagination, ticket sans transition, ticket rouvert ; faux serveur UI mis à jour.
- Contrôle de forme de `S.metrics` à la restauration, sauvegardes, synchronisation entre postes ; vérifier qu'aucun auteur ni assigné n'est stocké.
- Passe complète `tests/run-all.sh` avant de déclarer terminé.

## Précisions après relecture
Déjà tranché par le projet :
- **Périmètre de lecture** : le backlog lu est celui de la requête de l'onglet Jira, qui doit inclure les tickets terminés (l'aide le dit déjà). L'historique ne se lit que pour les tickets déjà dans `S.issues` ; la requête de synchronisation ne change pas. Sans tickets terminés dans la fenêtre, les indicateurs de flux affichent « données insuffisantes » et l'aide renvoie à la requête de l'onglet Jira.
- **Postes** : `issues` est déjà propre à chaque poste (`SYNC_SKIP`, hors sauvegardes). `hist` suit : cycle time et débit sont recalculés sur chaque poste depuis son propre backlog ; `S.metrics` (relevés, décisions, réglages) est synchronisé comme le reste de `main`. Les valeurs calculées peuvent donc différer légèrement d'un poste à l'autre selon la dernière lecture.

Décisions de conception (appels du rédacteur, modifiables) :
- `hist` stocke `[date, cat, nomDuStatut]` (dates et noms de statut, jamais d'auteur), pour éviter de refaire le modèle si le PO veut un statut de départ précis. Par défaut le début est la première entrée en catégorie `indeterminate` ; un réglage facultatif (onglet Réglages) permet de choisir les statuts de départ.
- Relecture incrémentale : le ticket garde `histStatus` (statut au moment de la lecture) ; l'historique est relu si le statut ou la date de résolution a changé.
- Un indicateur de flux a besoin d'au moins 5 tickets dans sa fenêtre, sinon « données insuffisantes ». Un historique tronqué ou illisible exclut le ticket et il est compté dans un message visible.
- Identifiants d'indicateurs calculés stables, jamais réutilisés. `metClean()` conserve les décisions d'un identifiant inconnu (affichées « indicateur disparu ») et abandonne seulement les réglages `calc` inconnus.
- `compute(ctx, scope)` accepte dès l'étape 1 un périmètre optionnel (Epic ou release, via `children()` / `relModel()`), minimum 3 tickets, pour la comparaison d'Epics de l'étape 2.
- Type « Bug » : réglage dans Réglages, motif de noms de types (défaut : bug, anomalie, défaut, incident), pour les Jira en français.
- « Impact constaté » (étape 2) : le PO désigne par Epic un indicateur d'impact ; on compare son dernier relevé à sa cible, à côté du WSJF prévu.

## Laissé à l'exécutant
Disposition précise des cartes et du nuage de points (inspection par `tests/ui/inspecter.sh`), seuils par défaut, libellés d'aide, fenêtre glissante par défaut (proposition : 90 jours), format exact du CSV, choix de l'emplacement du bouton dans le bandeau.
