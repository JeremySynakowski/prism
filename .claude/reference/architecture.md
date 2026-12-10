# Référence — architecture détaillée : plusieurs équipes et équipe Kanban

Lu à la demande (voir l'index de `CLAUDE.md`). L'architecture générale (serveur, moteur, ordre de chargement des scripts, état `S` et enregistrement) reste dans `CLAUDE.md` ; ce fichier détaille l'espace de données de chaque équipe et le mode Kanban. Les équivalents Kanban des écrans de sprint sont ici.

## Plusieurs équipes

- Équipes (`equipes.js`, chargé après `synchro.js` ; registre dans `stockage.js`) : **un espace de données complet par équipe** (périmètre Jira, backlog, roadmap, releases, Discovery, séances, liste « À faire », réglages), rien de partagé. Registre IndexedDB `teams` = `{ teams: [{ id, name, at, deleted }] }` (`TEAMS`, `teamsClean`, `teamsMerge` : par identifiant, l'entrée au `at` le plus récent l'emporte ; une suppression reste comme entrée `deleted`) ; l'équipe d'origine a l'id `''` et garde `main` / `jira`, `opo-pending`, `opo-sync-base`, `prism-synchro.json` ; une autre équipe (id `^[a-z0-9]{1,24}$`) a `main@<id>` / `jira@<id>`, `opo-pending@<id>`, `opo-sync-base@<id>`, `prism-synchro-<id>.json` (`teamKey(k, id)`, `pcBaseKey`, `pcQ` ajoute `?team=`). Ces noms, comme les autres identifiants internes, ne se renomment pas. Équipe affichée `TEAM`, propre au poste (localStorage `opo-team-cur`, jamais dans `S`) ; changer d'équipe (`teamGo`, liste `#team-sel` du bandeau à partir de deux équipes) enregistre puis **recharge la page** : aucun état d'interface ne passe d'une équipe à l'autre. Synchronisation : registre `prism-equipes.json` (`GET` / `POST /api/sync/teams`, `pcTeams` au début de chaque `pcCheck`, `teamPurge` des équipes supprimées ailleurs, rechargement si l'équipe affichée l'a été). Sauvegarde (`exportBackup(id)`), restauration et effacement (`clearTeamFiles`) ne portent que sur une équipe. Une nouvelle équipe reprend le site et l'adresse Jira (un seul token). Sélecteur `#team-sel` : dernière entrée « ＋ Ajouter une équipe… » (valeur `TEAM_ADD`, qui rouvre `teamAddModal` et laisse le sélecteur sur `TEAM`) ; palette (`recherche.js`, groupe Actions) : « Changer d’équipe : <nom> » par autre équipe. Page interne « Équipes » (onglet `teams`, `viewTeams`, hors bandeau) : une carte par équipe vivante (affichée d’abord, avec la pastille « Affichée », puis par nom), lecture seule. « Ouvrir » sur une carte (`data-home`) bascule par `teamGo(id, true)` et arrive sur l’Accueil même sans backlog lu (`sessionStorage` `opo-team-home`, lu une fois au démarrage par `teamArrivalHome`). L’état d’une autre équipe est lu par `teamStateRead` (`main@id` / `jira@id`, saisie en attente comprise), puis `teamWith(st, fn)` le charge le temps du calcul (`loadState(st, true)`, sans message) et rétablit `S`, `jiraDirty` et les caches (`invalidateModel`) : les calculs existants (`sprintReport`, `kbWip`, `tdAutos`, `healthReport`…) s’appliquent tels quels, synchrones, sans rendu entre les deux ; l’équipe affichée utilise `S`. Aucune requête Jira, aucune écriture ; une équipe sans état lisible n’a pas de carte ; vocabulaire de l’équipe calculée (`voc`, `isKanban()`). Suite `tests/ui/equipes.test.js`.

## Équipe Kanban

- Équipe Kanban (`kanban.js`, chargé après `review.js`) : mode **détecté** à chaque lecture du backlog par `jiraMode` (`jira.js`) : `GET /rest/agile/1.0/board?projectKeyOrId=` (lecture seule ; board Scrum l'emporte, sinon Kanban ; sans board lisible et champ Sprint associé : un ticket dans un sprint = Scrum, aucun = Kanban ; sinon le mode connu reste), jamais réglé à la main. `S.jmode = { mode: 'scrum' | 'kanban', from: 'board' | 'sprints' | '', at }` (sous `main`, dans `SYNC_SKIP` : propre au poste, contrôlé par `jmodeClean`). `isKanban()` et le vocabulaire `VOC` / `voc(k)` dans `commun.js` ; `vocPaint()` renomme le menu `data-group="sprint"` (« Flux ») et ses onglets, masque `data-tab="planning"` (`render()` redirige vers `suivi`) ; les identifiants internes (`data-tab`, `sprint.js`, `S.scrum`, ids `MET_CALC`, action `sprint`) ne changent pas. Périodes de revue : `S.settings.kanban = { weeks (1, 2, 3, 4, 6), start ('' = lundi 2024-01-01), wip (0 = aucune) }` (`kbClean`), `kbPeriods()` : `{ name: 'Période du … au …', id, state, start, end (dernier jour ouvré), last, kanban: true }`, le nom sert de clé dans `S.scrum.reviews` ; la revue garde aussi ses dates `from` / `to` (posées par `rvEnsure`, déduites du nom au chargement par `kbNameDates` dans `scrumClean` pour les anciennes revues, absentes pour une sprint review). `kbSet` : premier jour futur refusé (aussi dans `kbClean` ; au chargement, `kbLoad` rattache les revues d'un premier jour futur déjà enregistré) ; changement de durée ou de premier jour → `kbRelinkPlan(k)` (pur : `{ names, moved, orphans }`, une revue par période, celle de la période d'origine la plus récente ; `moved`, `orphans`, `locked` comptés pour la confirmation ; les autres gardent un nom unique hors des périodes affichées), confirmation chiffrée (`confirmBox`), puis seul `sprint` est réécrit (notes, retours, validation intacts). `kbOldReviews()` / bloc replié « Revues d’anciennes périodes » (`#kb-rv-old`, lecture seule) dans `kbReviewView`. Débit : `kbThroughput()` (tickets de travail terminés par semaine complète, 8 semaines au plus : `kbHistWeeks` part du plus ancien ticket créé ou terminé, 1 semaine au moins, pour un espace Jira récent) ; prévision en tickets (`kbVelocity`, `fcW`, `fcCount`) ; Pilotage : `throughput` et `vel-stab` par semaine, `bugs-flow` par période, `commit-done` (`scrumOnly`) retiré par `metCalcOn()`. Écrans : `viewFlux` (Suivi du flux), `kbReviewView` (Revue de période, sans verdict, `rvValidate` sans verdict obligatoire, pas de séance de présentation), `kbReadyHTML` (« Prêt à tirer », débit × 2 tickets du haut du backlog, `sprintRules` sans la règle `carried` : `healthRules()`), cartes de l'Accueil. **Aucun « sprint » à l'écran pour une équipe Kanban** (texte, `title`, `aria-label`, `placeholder`, aides) : tout nouveau texte qui parle de sprint doit avoir sa variante (`voc`, `isKanban()`) ; la suite `tests/ui/kanban.test.js` parcourt chaque onglet, aide et panneau (variante `kanban` du faux serveur, route `/rest/agile/1.0/board`).
- Anciens sprints d'une équipe passée de Scrum à Kanban : gardés dans `i.sprints` / `i.sprint`, jamais montrés : `closedSprints` (`sante.js`) rend une liste vide en Kanban (ni pastille « reporté », ni raison « reporté » de la Préparation), le tiroir n'a pas de ligne « Sprints », « Changements » ignore les changements de sprint (`chgChanged`, aussi pour `chgCount` et `chgMark`), le champ Sprint n'est proposé dans aucune liste de champs. `jiraSync` détecte le mode avant `sprintVelocities`, qui n'est pas appelé en Kanban (`S.sprintVel` gardé). Garde : balayage « aucun sprint » de `tests/ui/kanban.test.js` avec la variante `kanban-historique` du faux serveur (tiroirs, confirmation d'effacement, `pcDiff`, options des champs Jira).
- Un seul onglet actif par équipe (`stockage.js`, `TAB`, `tabLockInit` / `tabYield` / `tabTake`) : un onglet ouvert ensuite sur la même équipe est en lecture seule (canal propre à l'équipe, donc deux équipes = deux onglets actifs). Une nouvelle action `ACT` qui ne modifie rien et doit rester permise en lecture seule s'ajoute à `TAB_RO_OK` (les actions `*-help` le sont d'office) ; toute écriture passe par `persist()`, sans effet en lecture seule. Les bandeaux persistants (lecture seule, échec d'enregistrement) vivent dans `#app-alerts` (`alertSet`).
- Corbeille des équipes (`equipes.js`, `teamPurge(id, { by, at, state })`) : toute suppression d'équipe sur ce poste, locale ou propagée par `pcTeams()`, met d'abord la copie de ce poste sous la clé IndexedDB `trash@<id>` (magasin `state` : `{ id, name, deletedAt, by, main, jira, files: { id: Blob } }` ; pour l'équipe affichée, l'état en mémoire `S`, saisie en attente comprise), purgée après 30 jours au démarrage (`trashPurgeOld`). Le registre garde `by` (nom du poste qui a supprimé) sur une entrée supprimée. Message propre au poste `opo-team-trash-msg` (`trashPaint`, zone `#app-alerts`), liste dans Réglages > Équipes ; `trashRestore` réécrit l'état, les documents et une entrée du registre plus récente que la suppression, et force la version de ce poste au prochain contrôle de synchronisation ; `trashExport` passe par `backupDownload` (`stockage.js`). Jamais synchronisée, ni envoyée à Jira ou à l'IA.

## Détail repris du README (#217)

Texte repris tel quel de l'ancien `README.md` quand il a été allégé (issue #217), pour ne rien perdre. Le tableau court des fichiers de premier niveau reste dans le README.

### Fichiers de premier niveau (rôle détaillé)

| Fichier | Rôle |
|---|---|
| `Lancer-Prism.cmd` | Lanceur (double-clic) |
| `serveur-prism.ps1` | Serveur PowerShell sur `localhost` : sert l'application (en mémoire, revalidation ETag), tient la session Jira, relaie les appels de **lecture** vers `*.atlassian.net` (contourne le blocage CORS) et expose l'API du découpage INVEST. Les requêtes longues (relais Jira, IA) s'exécutent dans un pool de runspaces |
| `moteur/` | Moteur de découpage issu de Jira INVEST Splitter, chargé par `Moteur.ps1` (voir ci-dessous) |
| `moteur/PdfTextExtractor.cs` | Extraction locale du texte des PDF, compilée à la volée par le compilateur C# de Windows |
| `prism.html` | Page de l'application (HTML / CSS / JavaScript, sans framework ni étape de build) |
| `css/prism.css` | Styles (thèmes clair et sombre, au choix par la petite icône du bandeau — mémorisé sur ce poste, sinon thème du système ; contrôles natifs du navigateur compris ; transitions coupées si le système demande de réduire les animations), repris tels quels dans les exports HTML |
| `js/` | Code de l'application, en scripts classiques chargés dans l'ordre (voir ci-dessous) |
| `lib/` | Bibliothèques open source pour l'aperçu des documents |

### Moteur (`moteur/`)

| Module | Rôle |
|---|---|
| `Commun.ps1` | Encodages UTF-8, réparation du texte mal décodé, réponses HTTP (JSON, flux NDJSON) |
| `Jira.ps1` | Lecture seule de Jira Cloud : token mémorisé (DPAPI), lecture de la Feature, texte ADF, pièces jointes |
| `Documents.ps1` | Extraction du texte : PDF, Word, Excel, PowerPoint, RTF, texte |
| `Template.ps1` | Template US de l'équipe : formulation, élisions, scénarios Gherkin |
| `MoteurLocal.ps1` | Découpage sans IA : exigences extraites des documents |
| `IA.ps1` | Appels OpenAI, OpenRouter, Anthropic Claude : contexte, schéma, consignes |
| `Qualite.ps1` | Normalisation des stories et contrôle qualité INVEST / Gherkin |
| `Requetes.ps1` | Traitement des requêtes de l'API (relais Jira, envoi des notes WSJF, test IA, analyse, régénération) |
| `Synchro.ps1` | Synchronisation entre postes : choix du dossier, écriture conditionnelle et atomique du fichier de synchronisation, copies des conflits (routes `/api/sync/*`) |

### Application (`js/`)

`commun.js` (utilitaires, modales, export) → `stockage.js` (IndexedDB, sauvegardes) → `modele.js` (WSJF, hiérarchie, avancement) → un fichier par onglet (`afaire.js` (liste « À faire » de l’Accueil) + `accueil.js`, `wsjf.js`, `roadmap.js` + `prevision.js` (releases : rattachement des Epics / Features, dates estimées ; prévision de release, onglet Releases : `viewReleases()`), `storymap.js`, `discovery.js`, `experiences.js` (tableau des expériences), `refinement.js` (séances de refinement et composant d’Example Mapping), `entretiens.js` (synthèses d’entretien, preuves des hypothèses), `documents.js`, `jira.js`, `invest-template.js` + `invest.js`, `reglages.js`), `tiroir.js` (détail d'un ticket), `sante.js` (santé du backlog), `sprint.js` (prochain sprint : est-il prêt ?), `preparation.js` (onglet Préparation), `planning.js` (onglet Sprint planning), `seance.js` (présentation des séances de planning et de review), `suivi.js` (onglet Suivi du sprint) et `review.js` (onglet Sprint review) → `synchro.js` (synchronisation entre postes) → `equipes.js` (plusieurs équipes) → `recherche.js` (recherche globale, Ctrl + K) → `app.js` (navigation, actions, démarrage), chargé en dernier.

Les tickets Jira sont enregistrés à part de vos données (clé `jira` d'IndexedDB) : une note ou une date ne réécrit pas tout le backlog. Les bibliothèques d'aperçu (`lib/`, 1,6 Mo) ne sont chargées qu'au premier aperçu Word ou Excel.

### Construire le zip des Releases en local

À chaque fusion sur `main`, une release `vX.Y.Z` est publiée avec le zip prêt à l'emploi `Prism-X.Y.Z.zip` : seulement l'outil et son mode d'emploi, sans tests ni fichiers de développement. Le dépôt étant privé, seules les personnes qui y ont accès voient les releases.

Le zip se construit aussi en local (Linux / WSL), comme en CI : `.github/scripts/construire-zip.sh [commit] [dossier]` ; `tests/run-all.sh paquet` le vérifie. Les fichiers exclus du zip sont marqués `export-ignore` dans `.gitattributes`.

### Équipe Kanban (résumé de l’ancien README)

`kanban.js` (chargé après `review.js`).
Le mode est **détecté** à chaque lecture du backlog (`jiraMode`, `jira.js`) : `GET /rest/agile/1.0/board?projectKeyOrId=<projet>` (lecture seule, déjà permise par le relais) ; un board Scrum l'emporte, sinon un board Kanban ; sans board lisible et avec le champ Sprint associé, un ticket dans un sprint = Scrum, aucun = Kanban ; sinon le mode connu reste.
`S.jmode = { mode, from: 'board' | 'sprints' | '', at }` (propre au poste : dans `SYNC_SKIP`).
`isKanban()` et la table de vocabulaire `VOC` / `voc(k)` sont dans `commun.js`.

En Kanban : menu « Flux » (`vocPaint`), sprint planning masqué (`render()` redirige vers le suivi), « Suivi du flux » (`viewFlux` : travail en cours et limite, âge face au 85e percentile du cycle time, débit par semaine sur 8 semaines, ou depuis le premier ticket pour un espace récent, flux cumulé), « Revue de période » (`kbReviewView`, sans verdict, même enregistrement `S.scrum.reviews` par nom de période), « Prêt à tirer » (`kbReady` : débit × 2 tickets, Definition of Ready), Accueil, prévision des releases en tickets au débit hebdomadaire (`kbVelocity`, `fcW`, `fcCount`), Pilotage (« Débit par semaine », « Stabilité du débit », bugs par période ; « Engagé contre livré » retiré par `metCalcOn`), rappel de revue de période.
Périodes : `S.settings.kanban = { weeks, start, wip }` (`kbPeriods`, nom « Période du … au … » ; premier jour : un lundi qui n’est pas dans le futur).
Chaque revue de période garde ses dates (`from`, `to`) : changer la durée ou le premier jour la rattache, après confirmation chiffrée, à la nouvelle période qui contient son premier jour (`kbRelinkPlan`, une revue par période : celle de la période la plus récente ; une revue validée le reste) ; les autres restent consultables en lecture seule dans « Revues d’anciennes périodes » (`kbOldReviewsHTML`), jamais supprimées.
Aucun « sprint » à l'écran : la suite `tests/ui/kanban.test.js` parcourt chaque onglet, aide et panneau (variante « kanban » du faux serveur).

### Plusieurs équipes (résumé de l’ancien README)

Réglages > « Équipes » (`equipes.js`).
Chaque équipe a un espace de données complet, comme si elle avait son Prism : périmètre Jira, backlog, roadmap, releases, Discovery, séances, liste « À faire » et réglages.
L'équipe d'origine garde les clés IndexedDB `main` / `jira` (aucune migration) ; une autre équipe range son état sous `main@<id>` / `jira@<id>`, et son état en attente sous `opo-pending@<id>`.
Registre sous la clé `teams` (`TEAMS`, `teamsClean`, `teamsMerge` dans `stockage.js`).
À partir de deux équipes, une liste du bandeau change d'équipe : l'état est enregistré, puis la page est rechargée sur l'autre équipe (`opo-team-cur`, propre au poste).
Une nouvelle équipe reprend le site et l'adresse Jira de l'équipe affichée (le token reste dans le serveur, un seul site).
Sauvegarde, restauration et effacement ne portent que sur l'équipe affichée ; « Supprimer… » (une autre équipe, après confirmation, sauvegarde proposée) efface ses données de ce poste.

### Onglet Réglages (sommaire)

Onglet **Réglages** (`reglages.js`) : sommaire en tête (`setAnchors()` le tire des `<section class="panel">` et de leur `<h2>`, une seule source : une nouvelle section y apparaît d’elle-même ; ids existants gardés, sinon `set-<titre>`), groupe « Équipes et données » (Équipes, Synchronisation entre postes, Données) en premier, puis « Réglages de travail » ; un lien fait défiler la section sous le bandeau (`scroll-margin-top` sur `--top-h`) et place le focus sur son titre (`tabindex="-1"`), le lien « Sommaire » (flèche vers le haut) de chaque section y ramène (action `set-go`, permise en lecture seule).
Une seule équipe : lien « Équipes : ajouter une équipe » ; plusieurs : titre « Réglages de l’équipe … ».
Contenu des réglages inchangé.
