# Prism — sécurité et données

Cette page s'adresse à qui doit évaluer Prism avant de l'autoriser (DSI, sécurité, responsable du poste de travail). Elle se lit sans le code ; le détail technique est en fin de page.

## Sommaire

- [En bref](#en-bref)
- [Le serveur local](#le-serveur-local)
- [Ce que Prism lit dans Jira](#ce-que-prism-lit-dans-jira)
- [Ce que Prism écrit dans Jira](#ce-que-prism-écrit-dans-jira)
- [Le token Jira](#le-token-jira)
- [L'IA (facultative)](#lia-facultative)
- [Les données sur le poste](#les-données-sur-le-poste)
- [La synchronisation entre postes](#la-synchronisation-entre-postes)
- [À vérifier avec votre DSI](#à-vérifier-avec-votre-dsi)
- [Détail technique](#détail-technique)

## En bref

- Prism tourne sur le poste de l'utilisateur, sans installation : un petit serveur PowerShell sert une page dans le navigateur, sur `localhost` uniquement.
- Il **lit** Jira Cloud et n'y **écrit** que deux choses, à la demande de l'utilisateur, après aperçu et confirmation : les notes et le score WSJF, et le sprint des tickets à la validation du sprint planning. Il ne crée jamais rien dans Jira et ne change jamais l'ordre du backlog.
- Le token Jira reste dans le serveur local (chiffré par Windows s'il est mémorisé) : il n'est jamais donné au navigateur ni écrit dans les sauvegardes.
- Les données de travail restent dans le navigateur du poste. Rien n'est envoyé ailleurs, sauf à l'IA si l'utilisateur la configure et la sollicite.

## Le serveur local

Le serveur n'écoute que sur la machine locale (`localhost`, port 47815). Une clé de session aléatoire, injectée dans la page à son ouverture, est exigée à chaque requête : un autre site web ouvert dans le navigateur ne peut pas se servir de Prism pour joindre Jira. La page est servie avec une politique de sécurité du contenu stricte : seuls les fichiers de Prism s'exécutent ; un script glissé dans un ticket Jira, un document ou une réponse de l'IA ne s'exécute pas, et la page n'appelle aucune ressource externe.

## Ce que Prism lit dans Jira

Toutes les lectures passent par le serveur local, qui ne laisse passer que des requêtes de lecture (GET) vers le site Jira Cloud de l'entreprise (`https://*.atlassian.net`), sur les seules API Jira (`/rest/api/3/`) et Jira Software (`/rest/agile/1.0/`). Une adresse ambiguë est refusée sans appel à Jira. Les pièces jointes ne sont téléchargées que depuis le site Jira de la session.

## Ce que Prism écrit dans Jira

Deux écritures seulement, chacune déclenchée par l'utilisateur, après un aperçu et une confirmation, et vérifiée en entier par le serveur avant le premier appel :

1. **Notes et score WSJF** (bouton « Envoyer vers Jira » de l'onglet Priorisation WSJF) : des nombres dans des champs personnalisés choisis par l'utilisateur, 5 champs au plus par ticket.
2. **Sprint des tickets** (bouton « Valider la séance » du Sprint planning, quand le sprint Jira diffère) : les tickets retenus sont placés dans le sprint, ceux qui ne le sont plus sont renvoyés au backlog ; 50 tickets au plus par liste. Prism ne crée jamais de sprint.

Aucune autre modification : ni l'ordre du backlog, ni aucun autre champ. Jira notifie les observateurs des tickets modifiés, comme pour une modification faite à la main.

## Le token Jira

L'utilisateur saisit son adresse e-mail Atlassian et un token API personnel. Le token est tenu par le serveur local, jamais par le navigateur ; il n'apparaît ni dans la page, ni dans les sauvegardes, ni dans la synchronisation. S'il est mémorisé, il est chiffré par Windows (DPAPI, lié au compte Windows de l'utilisateur) dans `%LOCALAPPDATA%\OutilPO`. Il n'est envoyé qu'au site Jira de la session.

## L'IA (facultative)

Le découpage INVEST peut s'appuyer sur un fournisseur d'IA (OpenAI, OpenRouter ou Anthropic Claude), avec la clé de l'utilisateur, ou sur un moteur local sans IA. Si l'IA est utilisée, le contenu de la Feature et des documents choisis est envoyé à ce fournisseur. La clé de l'IA reste dans le navigateur et n'est pas incluse dans les sauvegardes. La Discovery, les entretiens, le plan d'exploration et le pilotage ne sont jamais envoyés à l'IA ni à Jira.

## Les données sur le poste

Les données de travail (notes WSJF, dates, jalons, releases, fiches, documents…) sont stockées dans le navigateur du poste (IndexedDB) et enregistrées automatiquement. L'utilisateur peut exporter et restaurer des sauvegardes (fichier JSON) ; un rappel l'y invite s'il n'en a pas fait depuis longtemps. Un seul onglet par équipe peut modifier les données ; un deuxième onglet s'ouvre en lecture seule.

## La synchronisation entre postes

Facultative, activée dans les Réglages de chaque poste. Prism écrit un fichier dans un dossier choisi par l'utilisateur (par défaut dans son OneDrive) ; c'est l'outil de synchronisation de fichiers déjà en place (OneDrive ou autre) qui le transporte. Prism n'ajoute ni service ni appel réseau. Le fichier ne contient ni le token Jira ni la clé de l'IA. Détail : [`.claude/reference/synchro.md`](../.claude/reference/synchro.md).

## À vérifier avec votre DSI

Vérifiez auprès de votre DSI que l'usage d'un token API et de scripts PowerShell est autorisé dans votre entreprise.

## Détail technique

Repris de l'ancien `README.md` (issue #217). Les règles que le code ne doit jamais enfreindre sont dans [`CLAUDE.md`](../CLAUDE.md).

- Le serveur n'écoute que sur la machine locale. Une clé de session aléatoire empêche d'autres sites web d'utiliser le relais.
- Seules les adresses `https://*.atlassian.net` et les chemins `/rest/api/3/` et `/rest/agile/1.0/` sont autorisés, en GET uniquement. L'adresse envoyée à Jira est reconstruite par le serveur à partir du chemin vérifié et des paramètres réencodés (`Get-JiraRelayTarget`), jamais recopiée de l'adresse reçue : un chemin ambigu (segment `.` ou `..`, séparateur encodé `%2e`, `%2f`, `%5c`, barre oblique inverse) est refusé (400) sans appel à Jira.
- Le token n'est envoyé qu'au site Jira de la session : une pièce jointe dont l'adresse est ailleurs (autre hôte, autre port, http) n'est pas téléchargée (« non téléchargée : adresse hors du site Jira ») ; les redirections (service de fichiers d'Atlassian) sont suivies sans l'en-tête `Authorization`, en https.
- La page est servie avec une politique de sécurité du contenu stricte (`Content-Security-Policy`, calculée par le serveur : seuls les fichiers de Prism et les scripts en ligne de `prism.html`, par empreinte, s'exécutent ; ni `eval` ni gestionnaire `on…=`) et `Referrer-Policy: no-referrer`. Un script glissé dans un contenu Jira, un document ou une réponse IA ne s'exécute pas. L'impression des exports (roadmap, story map, séances) ajuste et imprime la page depuis Prism, sans script dans la page ouverte.
- La connexion à Jira est vérifiée en arrière-plan (pool de runspaces) : l'outil reste utilisable pendant ce temps ; la session n'est ouverte que par la boucle principale du serveur, au retour.
- Deux écritures seulement, chacune vérifiée en entier par le serveur avant le premier appel : la route `/api/jira/wsjf` écrit des nombres dans des champs personnalisés (`customfield_*`, 5 au plus par ticket) ; la route `/api/jira/sprint` (corps strict `{ sprintId, add, remove }` : identifiant de sprint entier, au plus 50 clés de ticket par liste, sans doublon) n’appelle que `POST /rest/agile/1.0/sprint/{id}/issue` (tickets placés dans le sprint) et `POST /rest/agile/1.0/backlog/issue` (tickets renvoyés dans le backlog). Jira notifie les observateurs des tickets modifiés comme pour une modification à la main.
- Le token API est tenu par le serveur local, jamais par le navigateur ; s'il est mémorisé, il est chiffré par Windows DPAPI (compte Windows courant) dans `%LOCALAPPDATA%\OutilPO` (nom de dossier conservé depuis l'ancien nom de l'outil, pour garder les tokens déjà mémorisés).
- La clé de l'IA reste dans le navigateur (localStorage) et n'est pas incluse dans les sauvegardes. Le contenu de la Feature et des documents est envoyé au fournisseur d'IA choisi.
- Les données de l'outil (notes WSJF, dates, jalons, releases et rattachements, documents) sont stockées localement dans le navigateur (IndexedDB ; à la fermeture de la page juste après une saisie, l'état en attente passe aussi par le localStorage le temps d'être repris). Tout s’enregistre automatiquement ; des sauvegardes JSON peuvent être exportées (bouton « ⤓ » du bandeau ou Réglages) et restaurées.
- Protection des données locales (`stockage.js`) : **un seul onglet actif par équipe** (`TAB`, canal `BroadcastChannel` « outil-po-onglets[@<id>] », repli sur l'événement `storage` de la clé `opo-onglets[@<id>]`) : un onglet ouvert ensuite sur la même équipe passe en lecture seule (bandeau `#tab-ro`, `persist()` / `save()` / `saveSoon()` sans effet, actions refusées hors de la liste `TAB_RO_OK`, saisies refusées, ni lecture Jira, ni écriture WSJF ou sprint, ni synchronisation) jusqu'à « Utiliser cet onglet » (l'onglet actif enregistre puis cède la main ; sans réponse en 1,5 s, il est considéré fermé ; le nouvel onglet actif relit la base). Stockage persistant demandé au démarrage (`navigator.storage.persist()`, état et place utilisée dans Réglages > Données). Date de la dernière sauvegarde exportée propre au poste et à l'équipe (`opo-backup-at[@<id>]`, jamais dans `S`), rappel « À faire » `backup-old` sans synchronisation (10 jours ouvrés). Échec d'enregistrement : bandeau persistant `#save-err` (`role="alert"`) avec « Exporter une sauvegarde », retiré au prochain enregistrement réussi.
