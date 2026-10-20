# PO Companion pour Jira

Un outil de **Product Owner** qui fonctionne dans le navigateur, sans installation, en compagnon de **Jira Cloud** (lecture seule).

Il lit le backlog Jira pour vous aider à :

- **Prioriser** : notation WSJF (Fibonacci) des tickets, comparaison rang Jira / rang WSJF, export CSV.
- **Planifier** : roadmap chronologique (mois, trimestres, PI), barres déplaçables, avancement calculé, jalons (dont versions Jira), dépendances « bloque », regroupements par epic, équipe, composant…, vue parties prenantes, vue *Maintenant / Ensuite / Plus tard*, export HTML et impression PDF.
- **Visualiser** : story map *Epics → Features → stories* avec tranches de release (MVP, R2…), export HTML.
- **Documenter** : specs et maquettes rattachées à un ticket Jira.

L'outil ne crée ni ne modifie jamais rien dans Jira : le relais local n'accepte que des requêtes de lecture (GET).

## Démarrage (Windows)

1. Double-cliquez sur `Lancer-outil-PO.cmd`.
2. L'outil s'ouvre sur <http://localhost:47815>. Laissez la fenêtre du serveur ouverte pendant l'utilisation.
3. Onglet **Jira** : adresse `https://votre-entreprise.atlassian.net`, e-mail Atlassian, [token API](https://id.atlassian.com/manage-profile/security/api-tokens), clé du projet, puis **Lire le backlog Jira**.

Le mode d'emploi complet est dans [`Lisez-moi.txt`](Lisez-moi.txt).

## Architecture

| Fichier | Rôle |
|---|---|
| `Lancer-outil-PO.cmd` | Lanceur (double-clic) |
| `serveur-outil-PO.ps1` | Mini-serveur PowerShell sur `localhost` : sert l'application et relaie les appels de **lecture** vers `*.atlassian.net`, ce qui contourne le blocage CORS du navigateur |
| `outil-PO.html` | L'application (HTML / CSS / JavaScript, sans framework) |
| `lib/` | Bibliothèques open source pour l'aperçu des documents |

## Sécurité et données

- Le serveur n'écoute que sur la machine locale. Une clé de session aléatoire empêche d'autres sites web d'utiliser le relais.
- Seules les adresses `https://*.atlassian.net` et les chemins `/rest/api/3/` et `/rest/agile/1.0/` sont autorisés, en GET uniquement.
- Le token API reste dans l'onglet du navigateur (sessionStorage) et n'est jamais écrit sur le disque.
- Les données de l'outil (notes WSJF, dates, jalons, tranches, documents) sont stockées localement dans le navigateur (IndexedDB). Des sauvegardes JSON peuvent être exportées et restaurées.

Vérifiez auprès de votre DSI que l'usage d'un token API et de scripts PowerShell est autorisé dans votre entreprise.

## Bibliothèques tierces

- [SheetJS](https://sheetjs.com) 0.20.3 (Apache 2.0) : aperçu des fichiers Excel / CSV.
- [mammoth.js](https://github.com/mwilliamson/mammoth.js) 1.8.0 (BSD-2-Clause) : aperçu des fichiers Word.
