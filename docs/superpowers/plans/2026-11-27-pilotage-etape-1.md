# Pilotage produit, étape 1 : plan d'implémentation

> **Pour les exécutants :** sous-compétence obligatoire : `superpowers:subagent-driven-development` (recommandée) ou `superpowers:executing-plans`. Les étapes utilisent des cases `- [ ]`.

**Objectif :** livrer le socle de l'onglet « Pilotage » : modèle `S.metrics`, lecture de l'historique Jira (cycle time), indicateurs calculés de flux, de technique, de prévisibilité et de Discovery.

**Architecture :** `js/flux.js` (lecture de l'historique et calculs purs, sans DOM) puis `js/pilotage.js` (registre `MET_CALC`, vue, aide), chargés avant `accueil.js`. Les indicateurs calculés ne sont jamais stockés ; `S.metrics` ne garde que leurs réglages (cible, seuil, masquage). La lecture de l'historique suit la synchronisation Jira, par GET seulement.

**Pile :** JavaScript classique sans dépendance (pas de module, pas de build), PowerShell 5.1 (route de relais inchangée), tests Playwright contre `tests/ui/mock-server.py`.

**Conception :** `docs/superpowers/specs/2026-11-27-pilotage-produit-design.md` (à lire avant ce plan : elle fixe le modèle, les seuils et les règles).

## Contraintes globales
- Jira en **lecture seule** : GET uniquement sur `/rest/api/3/` et `/rest/agile/1.0/`. Aucune écriture, aucun élargissement du relais.
- **Jamais d'auteur ni d'assigné** lus ou stockés ; mesures collectives seulement.
- `esc()` sur tout texte inséré dans le HTML (noms de statut, résumés de tickets, noms d'indicateurs).
- Tout en français, typographie française (« », ’, espaces avant ; : ! ?). Commentaires et commits en français.
- Jours ouvrés (`workDays`, `addWorkDays` de `commun.js`) pour lead time, cycle time et écarts de dates ; âge d'un ticket calendaire (comme `sante.js`).
- Après modification de `S.issues` : `jiraDirty = true`. `S.metrics` sous la clé `main` : `pcEmpty()` / `pcDiff()`, sauvegardes, synchronisation entre postes, contrôle de forme par `metClean()`.
- Une nouvelle route ou un nouveau type de fichier est aussi ajouté à `tests/ui/mock-server.py`. Nouvelles suites ajoutées à `UI_SUITES` de `tests/run-all.sh`.
- `README.md` et `Lisez-moi.txt` mis à jour ; `js/version.js` jamais modifié à la main ; identifiants internes (`opo-*`, `outil-po`…) inchangés ; pas de push ni de fusion sur `main`.
- Seuil minimal d'échantillon : 5 tickets (3 pour un périmètre Epic ou release), sinon « Données insuffisantes », jamais un zéro trompeur.

## Revue : cas à ne pas oublier
1. Ticket jamais passé « en cours » : exclu du cycle time, compté dans le lead time.
2. Ticket rouvert : début d'origine, fin = résolution finale.
3. Historique tronqué, illisible ou lecture en échec : ticket exclu, nombre affiché, synchronisation non bloquée.
4. Dates incohérentes (début après la résolution, résolution manquante) : exclues, jamais un nombre négatif.
5. Aucun ticket dans la fenêtre, week-ends, sprint vide : « Données insuffisantes ».
6. Aucun nom d'auteur ni d'assigné dans `S` après une lecture dont le faux Jira les renvoie.
7. Noms de statut ou de ticket contenant du HTML : affichés échappés.

## Organisation des livraisons
Trois branches successives, chacune partie d'`origin/main` à jour, avec sa pull request (agent `backlog-po` : `backlog/pilotage-historique`, `backlog/pilotage-onglet`, `backlog/pilotage-indicateurs`). La conception et ce plan sont commités dans la première. Chaque livraison finit par `tests/run-all.sh` complet.

## Structure des fichiers
- Créer `js/flux.js` : historique et calculs de flux.
- Créer `js/pilotage.js` : registre `MET_CALC`, vue `viewPilotage()`, aide, actions.
- Modifier `js/commun.js` (`DEFAULT_SETTINGS.pilotage`), `js/stockage.js` (`metClean`, `pilotClean`, `pcEmpty`, `pcDiff`), `js/jira.js` (appel de `histSync`), `js/reglages.js`, `js/app.js` (`VIEWS`, `ACT`), `prism.html` (scripts, bouton `data-tab="pilot"`), `css/prism.css`, `tests/ui/mock-server.py`, `tests/server/E2E.Tests.ps1`, `tests/run-all.sh`, `README.md`, `Lisez-moi.txt`.
- Créer les suites `tests/ui/pilotage-historique.test.js` (livraison 1) et `tests/ui/pilotage.test.js` (livraisons 2 et 3).

---

# Livraison 1 : modèle et lecture de l'historique

### Task 1: `S.metrics` et réglages

**Fichiers :** modifier `js/stockage.js`, `js/commun.js` ; test `tests/ui/pilotage-historique.test.js` (créer) ; ajouter `pilotage-historique` à `UI_SUITES`.

**Interfaces :**
- Produit : `S.metrics = { items: [], decisions: [], calc: {} }` ; `metClean(v) → { items, decisions, calc }` (forme contrôlée) ; `S.settings.pilotage = { win: 90, startStatuses: [], bugRe: 'bug|anomalie|défaut|incident' }` ; `pilotClean(v)`.

- [ ] **Étape 1 : écrire le test.** Dans le test : un état ancien sans `metrics` se charge avec `S.metrics` vide ; `metClean` rejette les entrées mal formées (`items` non tableau, `calc` avec valeur non numérique, `verdict` hors `persist|pivot|stop`) et **garde** une décision dont l'identifiant d'indicateur est inconnu ; une sauvegarde puis restauration conserve `S.metrics` et `settings.pilotage` ; `win` est borné à 30–365, `startStatuses` limité à 20 chaînes de 80 caractères, `bugRe` invalide (regex fausse) remplacée par la valeur par défaut. Vérifier aussi que `pcEmpty()` est vrai pour un état sans `metrics` rempli et faux sinon.
- [ ] **Étape 2 : lancer** `tests/run-all.sh ui pilotage-historique` : échec attendu.
- [ ] **Étape 3 : implémenter** `metClean` et `pilotClean` dans `stockage.js` (même style que `scrumClean` : tolère tout, borne les chaînes), appelés par `loadState` ; ajouter `metrics` à `pcEmpty()` / `pcDiff()` et à l'état initial ; ajouter `pilotage` à `DEFAULT_SETTINGS`.
- [ ] **Étape 4 : lancer** la suite : réussite ; lancer aussi `tests/run-all.sh ui synchro po`.
- [ ] **Étape 5 : commit** `Pilotage : modèle S.metrics et réglages`.

### Task 2: extraction de l'historique d'un ticket (fonctions pures)

**Fichiers :** créer `js/flux.js` ; ajouter la balise dans `prism.html` (après `jira.js`) ; test dans `pilotage-historique.test.js`.

**Interfaces :**
- Produit : `histFromChangelog(histories: object[], catOf: (statut: string) => string) → [[date, cat, statut]]` ; `histNeeds(i) → boolean` ; `cycleStart(i) → string` (`''` si aucun) ; `cycleDays(i) → number | null` ; `leadDays(i) → number | null`.

- [ ] **Étape 1 : écrire le test** (en `p.evaluate`, sans réseau). Cas, avec des historiques Jira réalistes contenant `author` et `items: [{ field: 'status', fromString, toString }]` : trié par date croissante ; ne garde que `field === 'status'` ; **aucun auteur** dans le résultat (`JSON.stringify` sans le nom) ; dates en `AAAA-MM-JJ` ; 20 entrées au plus ; `catOf` inconnu → `'new'`. `cycleStart` : première entrée `indeterminate` ; avec `S.settings.pilotage.startStatuses = ['En revue']`, première entrée dont le statut est dans la liste ; ticket rouvert (`indeterminate` → `done` → `indeterminate`) garde le premier début ; jamais en cours → `''`. `cycleDays` : jours ouvrés (vendredi → lundi = 1) ; `null` si début après résolution ou résolution absente. `leadDays` : de `created` à `resolved`, `null` si absent ou négatif. `histNeeds` : vrai pour un ticket ouvert sans `hist` ou dont `histStatus` ≠ `status` ou `histRes` ≠ `resolved` ; vrai pour un ticket terminé depuis moins de 365 jours ; faux pour un terminé plus ancien, une sous-tâche ou un niveau supérieur à 0 (Epic, Feature).
- [ ] **Étape 2 : lancer** : échec attendu (fonctions absentes).
- [ ] **Étape 3 : implémenter** ces cinq fonctions dans `flux.js`, bloc d'en-tête commenté en français comme les autres fichiers.
- [ ] **Étape 4 : lancer** : réussite.
- [ ] **Étape 5 : commit** `Pilotage : fonctions d'historique et de cycle time`.

### Task 3: lecture de l'historique par le relais et faux serveurs

**Fichiers :** modifier `js/flux.js`, `js/jira.js` (après la boucle de lecture dans `jiraSync`, avant `save()`), `tests/ui/mock-server.py`, `tests/server/E2E.Tests.ps1` (faux Jira) ; tests dans `pilotage-historique.test.js`.

**Interfaces :**
- Consomme : tâche 2 ; `jira(path)` et `searchAll` de `jira.js`.
- Produit : `async histSync(onProgress?: (n: number) => void) → { read: number, failed: number }` ; champs de ticket `hist`, `histStatus`, `histRes` ; `histBusy: { n, total } | null` (globale) ; la bannière de `syncLabel()` ajoute « Lecture de l'historique… n / total ».

- [ ] **Étape 1 : étendre le faux serveur** (`mock-server.py`) : `GET /rest/api/3/status` renvoie des statuts avec `statusCategory.key` (`new`, `indeterminate`, `done`) ; la recherche honore `expand=changelog` pour des tickets de test choisis en renvoyant `changelog: { total, histories: [{ created, author: { displayName }, items: [...] }] }` (avec auteur, pour vérifier qu'on ne le garde pas) ; un ticket au `changelog.total` supérieur au nombre de `histories` provoque l'appel de repli `GET /rest/api/3/issue/{clé}/changelog` (paginé) ; un ticket dont l'appel échoue (500) existe. Ajouter les mêmes réponses au faux Jira de `E2E.Tests.ps1` (Windows seulement, non exécutable sous WSL : le dire dans la PR).
- [ ] **Étape 2 : écrire les tests** : après `jiraSync`, les tickets concernés portent `hist` correct ; **aucune** occurrence du nom d'auteur dans `JSON.stringify(S)` ; ticket au changelog tronqué relu via le repli ; ticket en échec : `failed` = 1, synchronisation menée à terme, message visible « 1 ticket sans historique lisible » ; relecture suivante : aucun appel `changelog` pour un ticket inchangé (journal `/__test/log`) mais un appel si son statut a changé ; requêtes toutes en GET.
- [ ] **Étape 3 : lancer** : échec attendu.
- [ ] **Étape 4 : implémenter `histSync`** : une lecture de `/rest/api/3/status` pour fabriquer `catOf` ; tickets à lire = `histNeeds` ; par lots de 50 clés avec `expand=changelog` (`fields=status` seulement, jamais `assignee`) ; repli par ticket si `changelog.total` dépasse ce qui est renvoyé ; renseigner `hist`, `histStatus`, `histRes` ; échec d'un ticket isolé (pas d'exception remontée) ; `jiraDirty = true`. Brancher dans `jiraSync` après `S.sprintVel` ; une erreur de `histSync` produit un toast d'erreur sans annuler la synchronisation.
- [ ] **Étape 4 bis : conserver `hist`** quand `jiraSync` remplace `S.issues` (recopier `hist`, `histStatus`, `histRes` depuis `prev` si le ticket est toujours là et que son statut et sa résolution n'ont pas changé).
- [ ] **Étape 5 : lancer** `tests/run-all.sh ui pilotage-historique jira po` : réussite.
- [ ] **Étape 6 : documentation** : `README.md` et `Lisez-moi.txt` (nouvelle lecture de l'historique, lecture seule, pas d'auteur) ; **commit** `Pilotage : lecture de l'historique Jira (cycle time)`.
- [ ] **Étape 7 : passe complète** `tests/run-all.sh`, puis pull request de la livraison 1.

---

# Livraison 2 : onglet et indicateurs de flux

### Task 4: calculs de flux

**Fichiers :** modifier `js/flux.js` ; créer `tests/ui/pilotage.test.js` ; ajouter `pilotage` à `UI_SUITES`.

**Interfaces :**
- Produit : `percentile(values: number[], p: number) → number | null` (rang le plus proche, `null` si vide) ; `flowIssues(win: number, scope?: { type: 'epic' | 'release', key: string }) → object[]` (stories, bugs et tâches terminés dans les `win` derniers jours, hors sous-tâches et niveaux supérieurs ; `scope` via `children()` / `relModel()`) ; `flowStats(win, scope?) → { n, lead: { p50, p85, pts }, cycle: { p50, p85, pts, excluded } } | null` (`pts: [{ key, day, days }]` ; `null` sous le seuil de 5, ou 3 avec `scope`) ; `wipStats() → { n, ages: number[], p85: number | null }` ; `velocityStability() → { cv: number, n } | null` (coefficient de variation des vélocités de `S.sprintVel`, 3 sprints au moins).

- [ ] **Étape 1 : écrire les tests** avec `PRISM_TEST_TODAY` (lire la valeur dans `tests/run-all.sh`) et un jeu de 8 tickets terminés aux dates connues : `percentile([1,2,3,4,5], 50) = 3`, `percentile([], 50) = null`, p85 de 7 valeurs ; `flowStats(90)` renvoie les médianes attendues, exclut un ticket jamais passé en cours du cycle time (mais pas du lead time), exclut un ticket terminé hors fenêtre, renvoie `null` avec 4 tickets ; un périmètre Epic avec 3 tickets suffit ; `wipStats` ne compte que les tickets en cours (`cat === 'indeterminate'`) ; `velocityStability()` est `null` avec 2 sprints.
- [ ] **Étape 2 : lancer** : échec attendu.
- [ ] **Étape 3 : implémenter** ces fonctions ; les durées en jours ouvrés via `cycleDays` / `leadDays`.
- [ ] **Étape 4 : lancer** : réussite. **Étape 5 : commit** `Pilotage : calculs de flux`.

### Task 5: registre d'indicateurs et réglages d'une carte

**Fichiers :** créer `js/pilotage.js` ; modifier `prism.html` (balise avant `accueil.js`), `js/app.js` (`VIEWS.pilot = viewPilotage`) ; test `pilotage.test.js`.

**Interfaces :**
- Consomme : tâche 4 ; `S.metrics.calc`.
- Produit : `MET_CALC: [{ id, persp: 'value' | 'tech' | 'team' | 'predict', label, unit, dir: 'up' | 'down', question, compute(ctx, scope?) → { value: string, series: number[] | null, sub: string, num: number | null } | null }]` ; `metCtx() → { today, win, issues }` ; `metSetting(id) → { target, threshold, hidden }` ; `metState(card, setting) → 'ok' | 'warn' | 'bad' | ''` (selon `dir`, `target`, `threshold` ; `''` sans seuil) ; `metCards(persp) → carte[]`. Identifiants stables à garder : `throughput`, `lead`, `cycle`, `wip`, `wip-age`, `vel-stab`, `commit-done`.

- [ ] **Étape 1 : écrire les tests** : `metState` pour `dir: 'down'` avec cible 5 et seuil 8 donne `ok` à 4, `warn` à 6, `bad` à 9 ; `''` sans seuil ; une carte dont `compute` renvoie `null` s'affiche « Données insuffisantes » ; `S.metrics.calc[id].hidden` masque la carte ; un identifiant inconnu dans `calc` ne casse rien.
- [ ] **Étape 2 : lancer** : échec attendu.
- [ ] **Étape 3 : implémenter** le registre pour l'équipe / flux : `throughput` (tickets et points par sprint terminé, d'après `sprintIndex()`), `lead` et `cycle` (médiane et p85 via `flowStats`, `series` = valeur par semaine), `wip` et `wip-age` (`wipStats`), `vel-stab`, `commit-done` (engagé contre livré d'après `S.scrum.plans[].committed` et les tickets terminés, via `sprFigures()` quand il existe).
- [ ] **Étape 4 : lancer** : réussite. **Étape 5 : commit** `Pilotage : registre d'indicateurs de flux`.

### Task 6: l'onglet Pilotage

**Fichiers :** modifier `prism.html` (bouton direct `data-tab="pilot"`, `data-short="Pilotage"`, après Documents ou avant, au choix de l'exécutant), `js/pilotage.js`, `js/app.js` (actions `met-set`, `met-help`, `met-persp`), `css/prism.css` ; test `pilotage.test.js`.

**Interfaces :**
- Consomme : tâche 5.
- Produit : `viewPilotage() → string` ; état d'affichage `opo-pilot-open` dans le localStorage (jamais dans `S`) ; aide (même dispositif que `discHelp`) avec sections « À quoi ça sert », « Lire un indicateur », « Équipe : mesures collectives ».

- [ ] **Étape 1 : écrire les tests** : l'onglet s'ouvre (aucune erreur JavaScript, aucun dialogue) sur quatre zones ; chaque carte montre valeur, mini-graphique SVG, état, question de décision ; régler cible et seuil d'une carte les enregistre dans `S.metrics.calc` (puis `save()`) ; masquer une carte la retire ; le nuage de points du cycle time montre un point par ticket ; un nom de statut ou de ticket contenant `<img onerror>` est affiché échappé ; l'aide contient la mention que les mesures d'équipe sont collectives et ne servent jamais à comparer des personnes.
- [ ] **Étape 2 : lancer** : échec attendu.
- [ ] **Étape 3 : implémenter** la vue : mini-graphiques et nuage en SVG en ligne dans le style de `review.js` (burndown) ; thème clair et sombre via les variables CSS existantes ; disposition largeur 1366 px sans débordement horizontal.
- [ ] **Étape 4 : vérifier à l'écran** : `tests/ui/inspecter.sh --portable` ; examiner les captures de l'onglet en clair et en sombre.
- [ ] **Étape 5 : lancer** `tests/run-all.sh ui pilotage ergonomie theme` : réussite.
- [ ] **Étape 6 : commit** `Pilotage : onglet et cartes d'indicateurs`.

### Task 7: réglages (statuts de départ, noms de bug, fenêtre)

**Fichiers :** modifier `js/reglages.js`, `js/pilotage.js` ; test `pilotage.test.js`.

**Interfaces :**
- Consomme : `S.settings.pilotage` (tâche 1) ; `cycleStart` (tâche 2).
- Produit : section « Pilotage » de l'onglet Réglages : fenêtre (30 / 60 / 90 / 180 / 365 jours), statuts de départ (liste proposée d'après les statuts lus des tickets, facultatif), motif des types « Bug ».

- [ ] **Étape 1 : écrire les tests** : choisir un statut de départ modifie `cycleStart` et la médiane du cycle time ; changer la fenêtre change `flowStats(win).n` ; un motif de bug invalide est refusé avec un message ; les réglages passent par `save()`.
- [ ] **Étape 2 : lancer** : échec attendu. **Étape 3 : implémenter.** **Étape 4 : lancer** : réussite.
- [ ] **Étape 5 : documentation** (`README.md`, `Lisez-moi.txt`), **commit** `Pilotage : réglages`.
- [ ] **Étape 6 : passe complète** `tests/run-all.sh`, pull request de la livraison 2.

---

# Livraison 3 : technique, prévisibilité, Discovery

### Task 8: indicateurs techniques

**Fichiers :** modifier `js/pilotage.js`, `js/flux.js` ; test `pilotage.test.js`.

**Interfaces :**
- Produit : `isBug(i) → boolean` (type reconnu par `S.settings.pilotage.bugRe`, insensible à la casse) ; indicateurs `mix` (part par type sur la fenêtre), `bugs-open` (nombre et âge médian calendaire), `bugs-flow` (bugs créés et résolus par sprint), `health` (nombre de tickets signalés, réutilise les règles de `sante.js` sans les dupliquer).

- [ ] **Étape 1 : écrire les tests** : `isBug` reconnaît « Bug », « Anomalie », « Défaut » ; `mix` totalise 100 % ; `bugs-open` ignore les bugs terminés ; `bugs-flow` donne créés et résolus par sprint ; `health` égale le total affiché par le panneau Santé. **Étape 2 : lancer** : échec. **Étape 3 : implémenter.** **Étape 4 : lancer** : réussite. **Étape 5 : commit** `Pilotage : indicateurs techniques`.

### Task 9: indicateurs de prévisibilité

**Fichiers :** modifier `js/pilotage.js` ; test `pilotage.test.js`.

**Interfaces :**
- Consomme : `S.slices`, `relClosed`, `relDate`, `relGapTxt` (`prevision.js`).
- Produit : indicateurs `date-gap` (écart médian en jours ouvrés entre la date prévue saisie et la livraison réelle des releases clôturées, série par release) et `on-time` (part des releases livrées à la date prévue ou avant).

- [ ] **Étape 1 : écrire les tests** : trois releases clôturées avec écarts +2, 0 et −1 jour ouvré donnent la médiane attendue et `on-time` = 2/3 ; une release sans date prévue est ignorée ; moins de 3 releases clôturées : « Données insuffisantes ». **Étape 2 : lancer** : échec. **Étape 3 : implémenter.** **Étape 4 : lancer** : réussite. **Étape 5 : commit** `Pilotage : prévisibilité des releases`.

### Task 10: indicateurs Discovery et valeur

**Fichiers :** modifier `js/pilotage.js` ; test `pilotage.test.js`.

**Interfaces :**
- Consomme : `S.discovery` (fiches non abandonnées sauf pour le décompte des abandons), `discHyps(f)`, `h.verdict` (`confirmed` / `refuted` / `inconclusive` / `open`), `f.decisions` (`status`, `date`), `f.created` (ms), `discRev(f)` (bilans).
- Produit : indicateurs `hyp-verdicts` (hypothèses confirmées, infirmées, non concluantes, ouvertes), `idea-delay` (médiane en jours ouvrés entre la création d'une fiche et sa décision `valid` ou `drop`), `reviews` (bilans post-livraison : critères atteints sur critères mesurés). Jamais de contenu d'entretien.

- [ ] **Étape 1 : écrire les tests** : un jeu de fiches avec verdicts variés donne les décomptes ; `idea-delay` ignore une fiche sans décision ; une fiche abandonnée compte dans `hyp-verdicts` mais pas dans les ouvertes ; les bilans sans `review` ne comptent pas ; aucune citation d'entretien dans la page. **Étape 2 : lancer** : échec. **Étape 3 : implémenter.** **Étape 4 : lancer** : réussite.
- [ ] **Étape 5 : documentation** complète (`README.md`, `Lisez-moi.txt` : liste des indicateurs et règle « mesures collectives »), **commit** `Pilotage : indicateurs Discovery et valeur`.
- [ ] **Étape 6 : passe complète** `tests/run-all.sh`, pull request de la livraison 3.

---

## Relecture du plan
- **Couverture de la conception** : modèle (T1), historique et cycle time (T2, T3), indicateurs de flux (T4, T5), onglet et aide (T6), réglages statut de départ / bug / fenêtre (T7), technique (T8), prévisibilité (T9), Discovery et valeur (T10). Les étapes 2 et 3 de la conception (saisie, comparaison d'Epics, journal des décisions) sont hors de ce plan, comme prévu.
- **Écart relevé en préparant le plan** : l'historique Jira ne donne que des **noms** de statut, pas leur catégorie. T3 lit donc `GET /rest/api/3/status` (route déjà autorisée) pour fabriquer `catOf`.
- **Point ouvert** (laissé à l'exécutant, signalé dans la conception) : emplacement exact du bouton dans le bandeau, disposition des cartes, libellés d'aide.
