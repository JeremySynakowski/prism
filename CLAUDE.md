# Prism — consignes pour Claude Code

Prism est le compagnon du Product Owner pour **Jira Cloud, en lecture seule sauf l’envoi des notes WSJF** : priorisation WSJF, roadmap, story map, découpage INVEST de Features en User Stories (IA ou moteur local), documents. Utilisateurs francophones, sous Windows, sans installation : un serveur PowerShell local sert une page HTML.

## Règles à ne jamais enfreindre
- **Une seule écriture vers Jira : les notes et le score WSJF.** La route `POST /api/jira/wsjf` (`Invoke-JiraWsjfRequest`), déclenchée par « Envoyer vers Jira » après aperçu et confirmation, écrit uniquement des nombres dans des champs `customfield_*` (5 au plus par ticket), par PUT sur `/rest/api/3/issue/{clé}`. Aucune autre écriture : jamais l'ordre du backlog (rang), ni aucun autre champ ou appel. Le relais `/jira/` reste en lecture seule : GET uniquement sur `/rest/api/3/` et `/rest/agile/1.0/`, vers `https://*.atlassian.net`. Ne pas élargir ces listes.
- **Le token Jira reste dans le serveur** (`$script:JiraSession`, chiffré DPAPI s'il est mémorisé) : jamais renvoyé au navigateur, jamais dans `S`, les sauvegardes ou le localStorage. La clé IA reste dans le localStorage (`opo-ai-key`), hors sauvegardes.
- **Clé de session** : toute route `/api/` et `/jira/` exige l'en-tête `X-Outil-Key` (valeur injectée dans la page à la place de `__OUTIL_PO_KEY__`).
- **Échapper tout texte inséré dans le HTML** avec `esc()` (contenu Jira, documents, réponses IA).
- **Identifiants internes conservés** depuis l'ancien nom « Outil PO », ne pas les renommer : base IndexedDB et marque des sauvegardes `outil-po`, clés localStorage `opo-*`, dossier `%LOCALAPPDATA%\OutilPO`, en-tête `X-Outil-Key`, `__OUTIL_PO_KEY__`. Les changer fait perdre les données ou les tokens des utilisateurs.

## Architecture
- `Lancer-Prism.cmd` → `serveur-prism.ps1` (HttpListener sur `localhost:47815`). Ne sert que `prism.html`, `css/`, `js/`, `lib/` (`outil-PO.html` = ancienne adresse, même page). Fichiers statiques en mémoire avec ETag. Les requêtes longues (relais Jira, IA) passent par un pool de runspaces : `Start-BackgroundRequest`.
- `moteur/` : moteur INVEST, chargé par `Moteur.ps1` (l'ordre des modules y est déclaré). Toute fonction d'un fichier de `moteur/` est automatiquement exportée vers les runspaces ; les variables partagées sont listées dans le serveur (`Root`, `Utf8NoBom`, `AnalysisCache`…). Une nouvelle variable globale utilisée par le moteur doit y être ajoutée.
  - `Commun` (encodages, réponses HTTP), `Jira`, `Documents` (+ `PdfTextExtractor.cs`), `Template`, `MoteurLocal`, `IA`, `Qualite`, `Requetes` (gestionnaires des routes `/api/invest/*` et du relais), `Synchro` (routes `/api/sync/*` : synchronisation entre postes par un dossier).
- `prism.html` + `css/prism.css` + `js/` : **scripts classiques** (pas de modules ES, pas de build), qui partagent la portée globale et se chargent dans l'ordre de `prism.html` : `commun` → `stockage` → `modele` → un fichier par onglet (`wsjf`, `roadmap`, `storymap`, `discovery`, `refinement`, `tiroir`, `documents`, `jira`, `sante` (santé du backlog, panneau du tiroir), `invest-template`, `invest`, `reglages`) → `synchro` (synchronisation entre postes) → `app.js` en dernier (actions `ACT`, événements, `VIEWS`, démarrage). Dans le bandeau, les onglets sont regroupés en menus (`.tab-group` dans `prism.html` : « Gestion du backlog », « Discovery ») ouverts au survol ou au clic ; un nouvel onglet s'ajoute comme bouton `data-tab` (avec `data-short`, libellé court affiché dans le titre du menu) dans le bon menu.
- État : `S` (voir `stockage.js`). Après une modification : `save()` puis `render()` (ou `renderDrawer()` pour le tiroir) ; `saveSoon()` pendant la frappe. Les tickets Jira sont enregistrés sous la clé IndexedDB `jira`, le reste sous `main` : après avoir modifié `S.issues` ou `S.order`, mettre `jiraDirty = true`. À la fermeture ou au rechargement de la page, `flushSave()` écrit aussi l'état en attente dans le localStorage (`opo-pending`, synchrone), car l'écriture IndexedDB est abandonnée avec la page ; `readState()` le reprend s'il est plus récent que la base (`S.savedAt`).
- Discovery : fiches de cadrage dans `S.discovery` (enregistrées sous `main`, donc dans les sauvegardes). Le découpage INVEST appelle `discLinkAnalysis()` à la fin d'une analyse pour mémoriser sa clé sur la fiche qui l'a lancée. Les champs `rules` / `questions` d'une fiche (ancien atelier d'affinage) sont ignorés.
- Refinement (`refinement.js`, menu Discovery) : `S.refinement = { sessions, maps }` ; une séance référence ses Stories par clé Jira (`items: [{ key, status }]`), l'Example Mapping est rangé par clé dans `maps` (une Story garde ses règles d'une séance à l'autre). Le composant d'Example Mapping (`mapHTML`, actions `map-*`, `data-map`) est générique : son conteneur porte `data-mk`, traduit en objet par `mapOwner()`. Forme contrôlée au chargement par `refClean()` (`stockage.js`).
- `children()` et `progress()` sont mis en cache jusqu'au prochain `render()` (`invalidateModel()`).
- `lib/` : SheetJS et mammoth, chargés à la demande par `loadLib()` (`documents.js`). Ne pas les remettre dans `prism.html`.

## Conventions
- Tout en **français** : interface, messages, commentaires, commits. Typographie française dans l'interface (« », ’, espaces avant ; : ! ?).
- Fichiers `.ps1` : **UTF-8 avec BOM** (sinon Windows PowerShell 5.1 abîme les accents), compatibles PowerShell 5.1. Attention dans `New-Object Type(a, b + c)` : la virgule prime sur `+`, calculer l'argument avant.
- JavaScript sans dépendance, dans le style existant : fonctions courtes, gabarits HTML en template strings, `$`/`$$` pour le DOM, délégation d'événements via `data-act` et l'objet `ACT`.
- Mettre à jour `README.md` et `Lisez-moi.txt` (mode d'emploi utilisateur) quand un comportement visible ou un fichier change.

## Agents spécialisés
- `.claude/agents/backlog-po.md` (gestion de backlog : tickets déjà dans Jira) et `.claude/agents/discovery-po.md` (Discovery : avant Jira). Deux temps : « proposition » (aucune modification), puis « réalisation » de l'évolution choisie par l'utilisateur.
- En réalisation, chacun travaille sur sa branche (`backlog/…`, `discovery/…`) partie d'`origin/main`, pousse cette branche et ouvre une pull request : **jamais de push ni de fusion sur `main`**, l'utilisateur valide et fusionne.

## Tests
- Tout lancer : `tests/run-all.sh` (ou `tests/run-all.sh serveur` / `tests/run-all.sh ui`). Sous WSL, les suites PowerShell passent par `powershell.exe` ; les bibliothèques manquantes de Chromium sont téléchargées dans `tests/ui/.deps` si besoin.
- `tests/server/Template.Tests.ps1` : fonctions du moteur. `tests/server/E2E.Tests.ps1` : vrai serveur + faux Jira + fausse IA (Windows uniquement).
- Chaque passage choisit des ports libres (faux serveur de l'interface : `PRISM_TEST_PORT` pour l'imposer ; serveur, faux Jira et fausse IA du test de bout en bout) : deux suites peuvent tourner en même temps, dans deux copies du projet.
- `tests/ui/*.test.js` : Playwright contre `tests/ui/mock-server.py`, faux serveur qui imite `serveur-prism.ps1` ; les tests lisent son journal des requêtes par la route de test `GET /__test/log` (pas de fichier : sur le disque Windows vu depuis WSL, un fichier lu pendant sa réécriture échoue ou bloque). **Toute route ou tout type de fichier ajouté au serveur doit aussi l'être dans le faux serveur.**
- Ajouter un test pour chaque comportement nouveau. Lancer `tests/run-all.sh` avant de déclarer une tâche terminée.
- La CI (`.github/workflows/tests.yml`) lance les mêmes suites à chaque push sur `main` et à chaque pull request.
