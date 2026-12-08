# Prism — consignes pour Claude Code

Prism est le compagnon du Product Owner pour **Jira Cloud, en lecture seule sauf l’envoi des notes WSJF et la mise à jour du sprint au sprint planning** : priorisation WSJF, roadmap, story map, découpage INVEST de Features en User Stories (IA ou moteur local), documents. Utilisateurs francophones, sous Windows, sans installation : un serveur PowerShell local sert une page HTML.

## Lire la bonne référence avant de travailler
Le détail de chaque module est dans `.claude/reference/` (non chargé automatiquement). Avant de modifier ou d'expliquer une partie de Prism, lire le fichier qui la décrit ; le mettre à jour, et non ce fichier, quand cette partie change.

| Travail sur… | Lire |
|---|---|
| Plusieurs équipes, équipe Kanban (mode, vocabulaire, suivi du flux, revue de période) | `.claude/reference/architecture.md` |
| Accueil : liste « À faire », rappels automatiques, Accueil personnalisable | `.claude/reference/accueil.md` |
| Discovery : fiches (Test Card, Learning Card), Expériences, Entretiens, Plan d'exploration, Fil rouge | `.claude/reference/discovery.md` |
| Sprint : planning, review, reliquat, séance de présentation (équivalents Kanban dans `architecture.md`) | `.claude/reference/sprint.md` |
| Pilotage : indicateurs calculés et saisis, journal des décisions, flux, jours ouvrés | `.claude/reference/pilotage.md` |
| Releases, prévision, découpage INVEST, découpages terminés | `.claude/reference/releases-invest.md` |
| Backlog : Préparation, Priorisation WSJF, Refinement, santé du backlog, changements Jira, recherche globale | `.claude/reference/backlog.md` |
| Synchronisation entre postes (dossier partagé, conflits) | `.claude/reference/synchro.md` |
| Lancement des tests, ports, inspection de l'interface, contrôle de la documentation | `.claude/reference/tests.md` |

Un travail qui touche plusieurs parties lit chacun des fichiers concernés.

## Règles à ne jamais enfreindre
- **Deux écritures vers Jira seulement, chacune après aperçu et confirmation.**
  1. Les notes et le score WSJF : la route `POST /api/jira/wsjf` (`Invoke-JiraWsjfRequest`), déclenchée par « Envoyer vers Jira », écrit uniquement des nombres dans des champs `customfield_*` (5 au plus par ticket), par PUT sur `/rest/api/3/issue/{clé}`.
  2. Le sprint des tickets : la route `POST /api/jira/sprint` (`Invoke-JiraSprintRequest`, contrôles dans `Test-SprintMove`), déclenchée par « Valider la séance » (Sprint planning, ou « Mettre à jour Jira… » dans le bandeau de la séance validée) quand le sprint Jira diffère, n'appelle que `POST /rest/agile/1.0/sprint/{sprintId}/issue` et `POST /rest/agile/1.0/backlog/issue`, avec le corps `{ "issues": [clés] }`. Corps reçu strict `{ sprintId, add, remove }` (rien d'autre) : `sprintId` entier positif, clés au format `^[A-Z][A-Z0-9_]*-\d+$`, 50 au plus par liste, au moins une en tout, sans doublon ; demande entière vérifiée avant le premier appel. Jamais de création de sprint.
  Aucune autre écriture : jamais l'ordre du backlog (rang), ni aucun autre champ ou appel. Le relais `/jira/` reste en lecture seule : GET uniquement sur `/rest/api/3/` et `/rest/agile/1.0/`, vers `https://*.atlassian.net`. Ne pas élargir ces listes.
- **Le token Jira reste dans le serveur** (`$script:JiraSession`, chiffré DPAPI s'il est mémorisé) : jamais renvoyé au navigateur, jamais dans `S`, les sauvegardes ou le localStorage. La clé IA reste dans le localStorage (`opo-ai-key`), hors sauvegardes.
- **Clé de session** : toute route `/api/` et `/jira/` exige l'en-tête `X-Outil-Key` (valeur injectée dans la page à la place de `__OUTIL_PO_KEY__`).
- **Échapper tout texte inséré dans le HTML** avec `esc()` (contenu Jira, documents, réponses IA).
- **Politique de sécurité du contenu** (`Get-ContentSecurityPolicy`, même en-tête dans `tests/ui/mock-server.py`) : ni gestionnaire `on…=` dans le HTML, ni `eval` / `new Function`, ni ressource externe ; les scripts en ligne de `prism.html` sont autorisés par empreinte calculée au service de la page. Une page ouverte en `blob:` hérite de la politique (voir `printDoc()`). Le relais construit l'adresse Jira depuis le chemin vérifié (`Get-JiraRelayTarget`) ; le token ne part que vers le site Jira de la session (`Test-AttachmentUrl`).
- **Identifiants internes conservés** depuis l'ancien nom « Outil PO », ne pas les renommer : base IndexedDB et marque des sauvegardes `outil-po`, clés localStorage `opo-*`, dossier `%LOCALAPPDATA%\OutilPO`, en-tête `X-Outil-Key`, `__OUTIL_PO_KEY__`. Les changer fait perdre les données ou les tokens des utilisateurs.

## Architecture
- `Lancer-Prism.cmd` → `serveur-prism.ps1` (HttpListener sur `localhost:47815`). Ne sert que `prism.html`, `css/`, `js/`, `lib/` (`outil-PO.html` = ancienne adresse, même page). Fichiers statiques en mémoire avec ETag. `POST /api/quit` (bouton ⏻ du bandeau, `quitPrism()` dans `app.js` : confirmation, enregistrement, puis `$listener.Stop()`) arrête le serveur ; comme toute route `/api/`, elle exige la clé de session, et le faux serveur de l'interface la simule sans s'arrêter. Les requêtes longues (relais Jira, IA) passent par un pool de runspaces : `Start-BackgroundRequest`.
- `moteur/` : moteur INVEST, chargé par `Moteur.ps1` (l'ordre des modules y est déclaré). Toute fonction d'un fichier de `moteur/` est automatiquement exportée vers les runspaces ; les variables partagées sont listées dans le serveur (`Root`, `Utf8NoBom`, `AnalysisCache`…). Une nouvelle variable globale utilisée par le moteur doit y être ajoutée.
  - `Commun` (encodages, réponses HTTP), `Jira`, `Documents` (+ `PdfTextExtractor.cs`), `Template`, `MoteurLocal`, `IA`, `Qualite`, `Requetes` (gestionnaires des routes `/api/invest/*` et du relais), `Synchro` (routes `/api/sync/*` : synchronisation entre postes par un dossier).
- `prism.html` + `css/prism.css` + `js/` : **scripts classiques** (pas de modules ES, pas de build), qui partagent la portée globale et se chargent dans l'ordre de `prism.html` : `commun` → `stockage` → `modele` → un fichier par onglet (`wsjf`, `roadmap`, `prevision` (releases et prévision de release, onglet Releases : `viewReleases()` enveloppe `forecastHTML()`), `storymap`, `discovery`, `experiences`, `refinement`, `entretiens`, `opportunites`, `filrouge` (segment « Fil rouge » du Plan d’exploration, lecture seule), `tiroir`, `documents`, `jira`, `sante` (santé du backlog, panneau du tiroir), `sprint` (prochain sprint : charge et Definition of Ready, panneau du tiroir résumé sur l'Accueil), `planning` (onglet Sprint planning), `suivi` (onglet Suivi du sprint, lecture seule ; `suiviModel()` est le modèle réutilisable ; les chiffres communs avec la review viennent de `sprFigures()` dans `sprint.js`), `review` (onglet Sprint review), `kanban` (équipe Kanban, voir plus bas), `seance` (présentation plein écran des séances de planning et de review), `invest-template`, `invest`, `invest-termine`, `reglages`, `afaire` (liste « À faire » de l'Accueil), `accueil`) → `synchro` (synchronisation entre postes) → `equipes` (plusieurs équipes) → `app.js` en dernier (actions `ACT`, événements, `VIEWS`, démarrage). Dans le bandeau, les onglets sont regroupés en menus (`.tab-group` dans `prism.html`, rangés par moment du travail du PO : « Discovery » (`discovery`, `interviews`, `opportunities`, `experiences`), « Backlog » (`wsjf`, `invest`, `refinement`), « Roadmap & releases » (`roadmap`, `releases`, `storymap`), « Sprint » (`planning`, `suivi`, `review`), « Configuration » (`jira`, `settings` ; `data-group="config"`) ; Accueil et Documents restent des boutons directs) ouverts au survol ou au clic ; un nouvel onglet s'ajoute comme bouton `data-tab` (avec `data-short`, libellé court affiché dans le titre du menu) dans le bon menu.
- État : `S` (voir `stockage.js`). Après une modification : `save()` puis `render()` (ou `renderDrawer()` pour le tiroir) ; `saveSoon()` pendant la frappe. Les tickets Jira sont enregistrés sous la clé IndexedDB `jira`, le reste sous `main` : après avoir modifié `S.issues` ou `S.order`, mettre `jiraDirty = true`. À la fermeture ou au rechargement de la page, `flushSave()` écrit aussi l'état en attente dans le localStorage (`opo-pending`, synchrone), car l'écriture IndexedDB est abandonnée avec la page ; `readState()` le reprend s'il est plus récent que la base (`S.savedAt`).
- Modules détaillés dans `.claude/reference/` (voir l'index plus haut) : équipes et Kanban (`architecture.md`), « À faire » et Accueil personnalisable (`accueil.md`), Releases, découpage INVEST et découpages terminés (`releases-invest.md`), Discovery, Expériences, Plan d'exploration, Fil rouge et Entretiens (`discovery.md`), événements de sprint et séance de présentation (`sprint.md`), Pilotage et jours ouvrés (`pilotage.md`).
- Rappels transverses (détail dans ces fichiers) : **aucun « sprint » à l'écran pour une équipe Kanban** (tout nouveau texte qui parle de sprint a sa variante `voc` / `isKanban()`) ; une action qui modifie un découpage figé, une séance validée ou une review validée appelle d'abord `ivLocked()`, `plLocked` ou `rvLocked` ; Pilotage : jamais de mesure par personne ; une durée ou une échéance se compte en jours ouvrés (`commun.js`) sauf exceptions listées ; Discovery, entretiens, Plan d'exploration et Pilotage ne sont jamais envoyés à Jira ni à l'IA.
- `children()` et `progress()` sont mis en cache jusqu'au prochain `render()` (`invalidateModel()`).
- À propos (icône ⓘ du bandeau, `aboutPrism()` dans `app.js`) : le numéro de version vient de `js/version.js` (`PRISM_VERSION`, départ 2.0.0), incrémenté seul par `.github/workflows/version.yml` à chaque fusion sur `main` (correctif si le titre commence par « Correctif », « Correction » ou « Fix », sinon ajout) : ne pas le modifier à la main ; le même workflow publie la release `vX.Y.Z` (Latest) avec le zip prêt à l'emploi `Prism-X.Y.Z.zip` (exclusions : `export-ignore` de `.gitattributes`, vérifiées par `tests/run-all.sh paquet`).
- `lib/` : SheetJS et mammoth, chargés à la demande par `loadLib()` (`documents.js`). Ne pas les remettre dans `prism.html`.

## Conventions
- Tout en **français** : interface, messages, commentaires, commits. Typographie française dans l'interface (« », ’, espaces avant ; : ! ?).
- Fichiers `.ps1` : **UTF-8 avec BOM** (sinon Windows PowerShell 5.1 abîme les accents), compatibles PowerShell 5.1. Attention dans `New-Object Type(a, b + c)` : la virgule prime sur `+`, calculer l'argument avant.
- JavaScript sans dépendance, dans le style existant : fonctions courtes, gabarits HTML en template strings, `$`/`$$` pour le DOM, délégation d'événements via `data-act` et l'objet `ACT`.
- Documentation : un comportement visible qui change met à jour `Lisez-moi.txt` (mode d'emploi utilisateur). Un changement technique met à jour le fichier de `.claude/reference/` concerné. `README.md` ne change que si une fonction majeure apparaît ou disparaît (une ligne), si le démarrage, la sécurité ou les fichiers de premier niveau changent ; jamais de détail d'implémentation (moins de 12 Ko, lignes de 300 caractères au plus, liens vérifiés : `tests/run-all.sh docs`). La sécurité, pour un lecteur non développeur, est dans `docs/securite.md`.

## Agents spécialisés
- `.claude/agents/backlog-po.md` (gestion de backlog : tickets déjà dans Jira), `.claude/agents/discovery-po.md` (Discovery : avant Jira) et `.claude/agents/ui-ux-prism.md` (ergonomie, design et accessibilité de toute l'interface ; inspecte l'application par `tests/ui/inspecter.sh`). Deux temps : « proposition » (aucune modification), puis « réalisation » de l'évolution choisie par l'utilisateur.
- En réalisation, chacun travaille sur sa branche (`backlog/…`, `discovery/…`, `ux/…`) partie d'`origin/main`, pousse cette branche et ouvre une pull request : **jamais de push ni de fusion sur `main`**, l'utilisateur valide et fusionne.

## Tests
- Tout lancer : `tests/run-all.sh` (ou `serveur` / `ui` / `paquet` / `docs`) ; lancement ciblé `tests/run-all.sh ui <suite>` ou `@discovery`, `tests/run-all.sh liste`. Une nouvelle suite s'ajoute à `UI_SUITES` de `run-all.sh`. Détail (exécution en parallèle, WSL, ports, `inspecter.sh`) : `.claude/reference/tests.md`.
- `tests/server/Template.Tests.ps1` : fonctions du moteur. `tests/server/E2E.Tests.ps1` : vrai serveur + faux Jira + fausse IA (Windows uniquement).
- `tests/ui/*.test.js` : Playwright contre `tests/ui/mock-server.py`, faux serveur qui imite `serveur-prism.ps1` ; les tests lisent son journal des requêtes par la route de test `GET /__test/log` (pas de fichier : sur le disque Windows vu depuis WSL, un fichier lu pendant sa réécriture échoue ou bloque). **Toute route ou tout type de fichier ajouté au serveur doit aussi l'être dans le faux serveur.**
- Ajouter un test pour chaque comportement nouveau. Lancer `tests/run-all.sh` avant de déclarer une tâche terminée.
- La CI (`.github/workflows/tests.yml`) lance les mêmes suites à chaque push sur `main` et à chaque pull request.

## Agent skills
Skills de Matt Pocock dans `.claude/skills/` (source et version : `skills-lock.json`).

### Issue tracker
Les tickets et spécifications vivent dans GitHub Issues (`JeremySynakowski/prism`, via `gh`) : `to-spec` y publie chaque spécification. Voir `docs/agents/issue-tracker.md`.

### Domain docs
Un seul contexte : `GLOSSARY.md` et `docs/adr/` à la racine, créés au fil de l'eau. Voir `docs/agents/domain.md`.
