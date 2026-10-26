# Prism

**Prism, le compagnon du Product Owner pour Jira.** Un même backlog, vu sous tous les angles : priorités, roadmap, story map et découpage en User Stories.

Un outil de **Product Owner** qui fonctionne dans le navigateur, sans installation, en compagnon de **Jira Cloud** (lecture seule, sauf l’envoi des notes WSJF à votre demande).

Il lit le backlog Jira pour vous aider à :

- **Démarrer** (onglet Accueil, ouvert au lancement dès que le backlog a été lu) : changements depuis la lecture précédente, tickets à corriger par règle de santé, top 5 WSJF des epics / features ouverts, prochains jalons de la roadmap, fiches de cadrage par statut et fiches en attente d’une étape (Feature à créer dans Jira, à découper, à compléter), raccourcis (nouvelle fiche, découpage INVEST, synchronisation). Chaque bloc mène à l’onglet ou au ticket concerné ; rien n’est lu en plus dans Jira.
- **Prioriser** : notation WSJF en deux familles, chacune avec son classement : Epics / Features (taille en jours) et Stories / Tâches (taille en Fibonacci, classées à l'intérieur de leur parent). Famille réglable par type de ticket (onglet Jira), comparaison rang Jira / rang WSJF, couleurs relatives à la famille, export CSV, envoi des notes et du score WSJF dans les champs Jira (après aperçu ; chaque taille dans le champ de sa famille, par exemple « Story point estimate » et « Effort »).
- **Planifier** : roadmap chronologique (mois, trimestres, PI), barres déplaçables, avancement calculé, jalons (dont versions Jira), dépendances « bloque », regroupements par release, epic, équipe, composant…, vue parties prenantes, vue *Maintenant / Ensuite / Plus tard*, export HTML et impression PDF. Un panneau « Classement », à côté de la frise, range les epics, features ou stories (dans leur parent) dans l’ordre Jira ou WSJF sans quitter l’onglet. **Releases** : le PO rattache ses Epics / Features à une release (les tranches MVP, Release 2… de « Gérer les releases », une release par ticket), depuis le tableau de prévision, le détail du ticket (champ « Release ») ou la frise (menu « Release » au bout de chaque ligne) ; une Epic rattachée emmène ses Features, sauf celles rattachées ailleurs (le rattachement le plus précis l’emporte), et une story compte dans la release de son Epic / Feature rattachée la plus proche, en SAFe (Epic → Feature → Story) comme dans un Jira à deux niveaux (Epic → Story). Chaque release a une date prévue (saisie, sinon celle de la version Jira du même nom), affichée en jalon sur la frise, qui est regroupée par release (un bandeau par release, lignes rangées par date de début, puis « Sans release ») ; une Epic / Feature sans dates Jira mais rattachée à une release y reçoit une barre estimée (hachurée), placée d’après la vélocité et les points restants, release après release, dès qu’une de ses stories est en cours ou terminée (sinon, sa ligne garde la mention « Travaux non démarrés »). Le panneau « Prévision de release » répond à « tient-on la release ? » : une ligne par release (toutes, même vides), qui n’affiche que sa date probable (fin de ses Epics / Features), sa date prévue et son voyant, et une sous-ligne par Epic / Feature rattachée, rangées par date prévue, qui porte les chiffres : US ouvertes / total, points terminés et restants, part des tickets non estimés, sprints restants et date probable en fourchette (vélocité haute / basse, à partir d’aujourd’hui), comparée à sa date prévue (saisie sur la sous-ligne et gardée dans Prism, sinon celle de sa release), avec un voyant « En avance » / vert / orange / rouge (légende dans le panneau). La date probable n’apparaît qu’une fois les travaux démarrés (au moins une story de sa ligne en cours ou terminée), sinon « Travaux non démarrés » ; une release n’en a pas tant qu’une de ses Epics / Features n’a pas démarré. La ligne de la release est sur fond coloré. Les releases s’enchaînent dans l’ordre : chacune attend le travail restant de celles qui la précèdent, même non démarré ; dans une release, les Epics / Features sont indépendantes (chacune part du début de sa release avec son seul travail), la release finissant avec tout son travail ; un seul calcul sert au tableau et aux barres estimées. Les versions Jira (fixVersion) suivent, à part, pour information. La vélocité vient de l’historique des sprints lu dans Jira (points des tickets terminés sur les N derniers sprints terminés, durée des sprints d’après leurs dates) ou, à défaut ou au choix, d’une vélocité saisie dans Réglages ; sa source est toujours indiquée. Aucune requête Jira de plus.
- **Visualiser** : story map à 2 ou 3 niveaux (*Epics → Features → stories*, ou *Epics → stories* ; sans niveau Feature dans Jira, étapes propres à Prism) avec tranches de release (MVP, R2… : les mêmes que les releases de la roadmap), export HTML.
- **Cadrer** (onglet Discovery) : fiches de cadrage d’une opportunité, avant qu’elle n’existe dans Jira (problème, persona, job à accomplir « Quand…, je veux…, afin de… », résultat visé, solution retenue, comportements attendus — un par ligne, avec un acteur et une action, transformés en User Stories par le découpage INVEST, y compris par le moteur local sans IA —, hors périmètre, critères de succès, statut). Des hypothèses « Nous pensons que… » (désirabilité, viabilité, faisabilité, utilisabilité) portent chacune leur expérience (méthode, critère de succès fixé avant, résultat, verdict) et se rangent dans une matrice importance × preuve (« À tester d’abord » : importantes et peu prouvées). Passer une fiche à « Validée » ou « Abandonnée » ouvre une décision à noter (raison obligatoire, date, hypothèses justificatives), avec un avertissement non bloquant si des hypothèses importantes ne sont pas confirmées ; les décisions forment un journal sur la fiche, et le filtre « Abandonnées : ce qu’on a appris » rassemble les abandons et leur raison. Un parcours en 4 étapes (① Cadrer → ② Valider → ③ Créer dans Jira → ④ Découper en User Stories) montre où en est la fiche (étapes faites en vert, étape sautée en orange « à compléter », non bloquante) : sa sortie est une Feature dans Jira, créée à la main. Le nom de ce ticket suit la hiérarchie lue dans Jira, dans la Discovery comme dans le découpage INVEST : le type juste au-dessus des Stories (niveau 1), soit « Feature » en SAFe (Epic → Feature → Story) et « Epic » dans un Jira à deux niveaux (Epic → Story) ; le plus fréquent s’il y en a plusieurs, « Feature » tant que le backlog n’est pas lu. Une fiche « Validée », avec sa clé Jira et un découpage rattaché (analyse menée à son terme), est marquée « Discovery terminée » : frise entièrement verte et pastille dans la liste ; sinon, la ligne sous la frise et le message de fin du découpage disent ce qui manque. « Copier pour Jira » copie le titre de la fiche puis une description de Feature (avec les hypothèses confirmées) à coller dans Jira (Prism ne crée rien dans Jira), avec un avertissement non bloquant si la fiche n’est pas « Validée » ; « Découper en User Stories » envoie la fiche au découpage INVEST et retrouve ce découpage ; la clé Jira de la Feature, saisie à la main, ajoute un lien « Cadrage Discovery » dans son détail. « Exporter la fiche » / « Importer une fiche » échangent des fiches en fichier JSON, hypothèses et décisions comprises (import contrôlé, sans écrasement) ; un exemple prêt à importer est fourni : `exemples/fiche-cadrage-paiement-fractionne.json`.
- **Affiner** (onglet Refinement, menu Discovery) : séances de refinement « Three Amigos » (date, titre) avec un ordre du jour de Stories Jira (ajout par clé ou titre, suggestions des Stories pas prêtes repérées par la santé du backlog, ordre modifiable, Story absente du backlog lu affichée avec sa clé). Pour chaque Story : son Example Mapping (règles en bleu, exemples en vert sous chaque règle, questions en rouge avec réponse et case « Résolue », règle sans exemple signalée, compteur), rangé par clé Jira pour qu’une Story revue dans une autre séance garde ses règles ; un statut dans la séance (« Prête », « À revoir », « Reportée ») ; « Présenter la séance » en plein écran, Story par Story (Précédente / Suivante, flèches du clavier, Échap pour sortir) ; « Copier les critères d’acceptation » (règles, exemples et questions ouvertes) à coller à la main dans Jira : Prism n’écrit rien.
- **Écouter** (onglet Entretiens, menu Discovery) : une synthèse d’une page par entretien utilisateur (participant sous pseudonyme « P7 », date, segment, citations marquantes, douleurs, besoins, opportunités repérées), rattachée à une ou plusieurs fiches de cadrage ; la fiche affiche son nombre d’entretiens et leur liste, et chaque hypothèse peut citer des entretiens en preuve (« Étayée par P3, P7 » ; citer un entretien le rattache à la fiche). Un avertissement rappelle d’utiliser un pseudonyme, sans données personnelles : les entretiens partent dans les sauvegardes et la synchronisation entre postes, mais jamais vers Jira ni vers l’IA.
- **Découper** : une Feature Jira en User Stories INVEST au format du template de l'équipe (ex-Jira INVEST Splitter, intégré) : IA (OpenRouter, OpenAI, Anthropic Claude) ou moteur local, documents métier, contrôle qualité, revue (accepter, modifier, régénérer, découper), copier-coller vers Jira, ou « Exporter pour Jira (CSV) » : fichier pour l'importeur CSV natif de Jira (une Story par US acceptée ou à valider, description en wiki markup sans l'analyse INVEST, label `prism`), avec aperçu, pour toutes les US ou une seule (« Exporter (CSV) » sur sa carte, pratique pour un premier essai) ; colonne `Issue ID` (exigée par l'importeur pour rattacher un parent) et `Parent` = identifiant numérique de la Feature (lu avec le backlog), seulement si elle est juste au-dessus des Stories (niveau 1), sinon label `feature-<clé>`. Prism n'écrit rien : c'est le PO qui importe le fichier dans Jira.
- **Documenter** : specs et maquettes rattachées à un ticket Jira.
- **Suivre** : « ↻ Synchroniser » (bandeau du haut), ou automatiquement à l'ouverture de Prism et à la fréquence choisie dans Réglages, relit Jira ; le bandeau indique l'heure de lecture et le nombre de changements depuis la lecture précédente, détaillés dans un panneau (tickets nouveaux, terminés, modifiés, sortis du backlog ; filtre sprint actif / backlog général si le champ Sprint est associé, avec un bilan du sprint actif : tickets du sprint, terminés, ajoutés ou retirés depuis la lecture précédente) et signalés par une pastille dans l'onglet WSJF. L'onglet Jira est réservé au paramétrage.
- **Assainir** : la pastille « ⚕ » du bandeau compte les tickets à corriger ; son panneau les regroupe par règle (sans parent, sans estimation, WSJF non noté, bloqués par un ticket ouvert, statuts parent / enfants incohérents, fin d'une feature après celle de son epic, version dépassée, tickets anciens, tickets reportés de sprint en sprint d'après l'historique du champ Sprint, signalés aussi par une pastille « ↻ N sprints » dans l'onglet WSJF et le détail du ticket). Règles activables une à une, ancienneté et nombre de sprints d'un ticket reporté réglables dans Réglages ; contrôles faits sur les tickets déjà lus, sans écriture dans Jira.

L'outil ne crée rien dans Jira et n'y modifie qu'une chose, à votre demande : « Envoyer vers Jira » (onglet WSJF) écrit vos notes et le score WSJF dans les champs associés, après aperçu et confirmation. L'ordre du backlog n'est jamais modifié ; toutes les autres requêtes vers Jira sont des lectures (GET).

## Démarrage (Windows)

1. Double-cliquez sur `Lancer-Prism.cmd`.
2. Prism s'ouvre sur <http://localhost:47815>. Laissez la fenêtre du serveur ouverte pendant l'utilisation.
3. Onglet **Jira** : adresse `https://votre-entreprise.atlassian.net`, e-mail Atlassian, [token API](https://id.atlassian.com/manage-profile/security/api-tokens) (option : le mémoriser, chiffré par Windows), puis clé du projet et **Enregistrer et lire le backlog**. Ensuite, **↻ Synchroniser** en haut de l'écran relit Jira depuis n'importe quel onglet.

Le mode d'emploi complet est dans [`Lisez-moi.txt`](Lisez-moi.txt).

## Architecture

| Fichier | Rôle |
|---|---|
| `Lancer-Prism.cmd` | Lanceur (double-clic) |
| `serveur-prism.ps1` | Serveur PowerShell sur `localhost` : sert l'application (en mémoire, revalidation ETag), tient la session Jira, relaie les appels de **lecture** vers `*.atlassian.net` (contourne le blocage CORS) et expose l'API du découpage INVEST. Les requêtes longues (relais Jira, IA) s'exécutent dans un pool de runspaces |
| `moteur/` | Moteur de découpage issu de Jira INVEST Splitter, chargé par `Moteur.ps1` (voir ci-dessous) |
| `moteur/PdfTextExtractor.cs` | Extraction locale du texte des PDF, compilée à la volée par le compilateur C# de Windows |
| `prism.html` | Page de l'application (HTML / CSS / JavaScript, sans framework ni étape de build) |
| `css/prism.css` | Styles (thèmes clair et sombre), repris tels quels dans les exports HTML |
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

`commun.js` (utilitaires, modales, export) → `stockage.js` (IndexedDB, sauvegardes) → `modele.js` (WSJF, hiérarchie, avancement) → un fichier par onglet (`accueil.js`, `wsjf.js`, `roadmap.js` + `prevision.js` (releases : rattachement des Epics / Features, dates estimées ; prévision de release, panneau de la roadmap), `storymap.js`, `discovery.js`, `refinement.js` (séances de refinement et composant d’Example Mapping), `entretiens.js` (synthèses d’entretien, preuves des hypothèses), `documents.js`, `jira.js`, `invest-template.js` + `invest.js`, `reglages.js`), `tiroir.js` (détail d'un ticket) et `sante.js` (santé du backlog) → `synchro.js` (synchronisation entre postes) → `app.js` (navigation, actions, démarrage), chargé en dernier.

Les tickets Jira sont enregistrés à part de vos données (clé `jira` d'IndexedDB) : une note ou une date ne réécrit pas tout le backlog. Les bibliothèques d'aperçu (`lib/`, 1,6 Mo) ne sont chargées qu'au premier aperçu Word ou Excel.

## Sécurité et données

- Le serveur n'écoute que sur la machine locale. Une clé de session aléatoire empêche d'autres sites web d'utiliser le relais.
- Seules les adresses `https://*.atlassian.net` et les chemins `/rest/api/3/` et `/rest/agile/1.0/` sont autorisés, en GET uniquement.
- Seule écriture : la route `/api/jira/wsjf` écrit des nombres dans des champs personnalisés (`customfield_*`, 5 au plus par ticket) ; le serveur vérifie toute la demande avant la première écriture. Jira notifie les observateurs des tickets modifiés comme pour une modification à la main.
- Le token API est tenu par le serveur local, jamais par le navigateur ; s'il est mémorisé, il est chiffré par Windows DPAPI (compte Windows courant) dans `%LOCALAPPDATA%\OutilPO` (nom de dossier conservé depuis l'ancien nom de l'outil, pour garder les tokens déjà mémorisés).
- La clé de l'IA reste dans le navigateur (localStorage) et n'est pas incluse dans les sauvegardes. Le contenu de la Feature et des documents est envoyé au fournisseur d'IA choisi.
- Les données de l'outil (notes WSJF, dates, jalons, releases et rattachements, documents) sont stockées localement dans le navigateur (IndexedDB ; à la fermeture de la page juste après une saisie, l'état en attente passe aussi par le localStorage le temps d'être repris). Des sauvegardes JSON peuvent être exportées et restaurées.

### Synchronisation entre postes

Activée dans Réglages, sur chaque poste, avec le même dossier (par défaut `Prism` dans le dossier OneDrive détecté). Aucun service ni appel réseau ajouté : c'est OneDrive (ou tout autre outil de synchronisation de fichiers) qui transporte le fichier.

- Le dossier choisi est mémorisé par le serveur dans `%LOCALAPPDATA%\OutilPO\synchro.json`, propre au poste. Il doit être un chemin complet de ce poste, hors du dossier de Prism ; un dossier inexistant n'est créé que sous OneDrive.
- Fichier `prism-synchro.json` : en-tête (`app`, `kind: "synchro"`, `rev`, `parentRev`, poste, date) puis `state`, l'état de Prism **sans** les tickets Jira (`issues`, `order`, `lastSync`, `lastJql`, `changes`), relus dans Jira sur chaque poste. Le token Jira (serveur) et la clé IA (localStorage) n'y figurent jamais. Le contenu des documents reste sur le poste où ils ont été ajoutés : les autres postes les affichent « absent sur ce poste ».
- Écriture 3 s après la dernière modification, conditionnelle : `POST /api/sync/state` porte la version attendue (`X-Sync-Expect`) et le serveur répond 409 si le fichier a changé entre-temps. Écriture atomique (fichier temporaire puis remplacement), pour que OneDrive n'envoie jamais un fichier à moitié écrit.
- Chaque poste retient dans son localStorage la dernière version écrite ou reprise (`opo-sync-base` : `rev` et empreinte SHA-256 de ses données) et son identité (`opo-device`). À l'ouverture, toutes les 30 s et au retour sur l'onglet (`GET /api/sync/meta`) : version plus récente ailleurs et rien modifié ici → reprise automatique, signalée ; modifications des deux côtés (ou 409) → l'utilisateur choisit la version à garder, l'autre est copiée dans `conflits/` (`POST /api/sync/conflict`). Pas de fusion champ par champ.
- « Restaurer une sauvegarde » accepte aussi ce fichier et ses copies de `conflits/` : tickets Jira et documents du poste conservés.

Vérifiez auprès de votre DSI que l'usage d'un token API et de scripts PowerShell est autorisé dans votre entreprise.

## Bibliothèques tierces

- [SheetJS](https://sheetjs.com) 0.20.3 (Apache 2.0) : aperçu des fichiers Excel / CSV.
- [mammoth.js](https://github.com/mwilliamson/mammoth.js) 1.8.0 (BSD-2-Clause) : aperçu des fichiers Word.

## Tests (développement)

[![Tests](https://github.com/JeremySynakowski/prism/actions/workflows/tests.yml/badge.svg)](https://github.com/JeremySynakowski/prism/actions/workflows/tests.yml)

Tout lancer depuis WSL (ou Linux pour l'interface seule) : `tests/run-all.sh`, ou `tests/run-all.sh serveur` / `tests/run-all.sh ui`. Le script installe Playwright au besoin, lance les suites de l'interface en même temps, autant que de cœurs du processeur (`PRISM_TESTS_EN_MEME_TEMPS=n` pour choisir) et affiche un résumé ; il sort en erreur si un test échoue. `PRISM_TESTS_UN_PAR_UN=1 tests/run-all.sh ui` les lance une après l'autre.

- Moteur INVEST : `powershell -NoProfile -ExecutionPolicy Bypass -File tests\server\Template.Tests.ps1`
- Serveur de bout en bout (faux Jira, fausse IA, Windows) : `powershell -NoProfile -ExecutionPolicy Bypass -File tests\server\E2E.Tests.ps1`
- Interface (Playwright, Linux / WSL), dont la synchronisation entre postes (`synchro.test.js`) : `cd tests/ui && npm install && npx playwright install chromium && ./run-tests.sh`. Si Chromium signale des bibliothèques système manquantes : `sudo npx playwright install-deps` (le script `run-all.sh` sait s'en passer).

Deux agents Claude Code (`.claude/agents/`) aident à faire évoluer Prism : `backlog-po` (gestion de backlog) et `discovery-po` (Discovery produit). Ils proposent des évolutions, puis implémentent celle choisie sur une branche et ouvrent une pull request, sans jamais toucher à `main`.

La CI GitHub (`.github/workflows/tests.yml`) lance ces suites à chaque push sur `main` et à chaque pull request : moteur et serveur sous Windows PowerShell 5.1, interface sous Ubuntu.
