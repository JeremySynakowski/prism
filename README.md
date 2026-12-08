# Prism

**Prism, le compagnon du Product Owner pour Jira.** Un même backlog, vu sous tous les angles : priorités, roadmap, story map, sprints et découpage en User Stories.

Prism fonctionne dans le navigateur, sous Windows, sans installation. Il **lit** votre Jira Cloud et n’y écrit que deux choses, à votre demande, après aperçu et confirmation : les notes WSJF et le sprint des tickets au sprint planning.

[![Tests](https://github.com/JeremySynakowski/prism/actions/workflows/tests.yml/badge.svg)](https://github.com/JeremySynakowski/prism/actions/workflows/tests.yml)

## Sommaire

- [Ce que fait Prism](#ce-que-fait-prism)
- [Démarrer (Windows)](#démarrer-windows)
- [Ce que Prism écrit dans Jira](#ce-que-prism-écrit-dans-jira)
- [Mode d’emploi](#mode-demploi)
- [Développer](#développer)
- [Bibliothèques tierces](#bibliothèques-tierces)

## Ce que fait Prism

Les fonctions sont rangées comme les menus du bandeau. Le détail de chacune est dans [`Lisez-moi.txt`](Lisez-moi.txt), à la section indiquée entre parenthèses.

**Accueil**

- **Démarrer la journée** : la liste « À faire » (rappels automatiques et vos tâches), le sprint en cours, les échéances et les changements Jira, sur une page que vous composez à votre goût (ACCUEIL).

**Discovery**

- **Cadrer** une hypothèse sur une fiche (Test Card, Learning Card), jusqu’à la Feature prête pour le backlog (DISCOVERY).
- **Écouter** : une synthèse d’une page par entretien utilisateur, participant sous pseudonyme (ENTRETIENS).
- **Orienter** : relier résultat visé, problèmes, idées et tests dans le plan d’exploration (PLAN D'EXPLORATION).
- **Expérimenter** : suivre toutes les expériences en cours et à lancer (EXPÉRIENCES).

**Backlog**

- **Préparer** les prochains sprints : ce qui est prêt, trop gros ou à affiner, et l’autonomie du backlog (PRÉPARATION).
- **Prioriser** avec le WSJF, comparer au rang Jira et envoyer les notes dans Jira (WSJF).
- **Découper** une Feature en User Stories INVEST, par l’IA ou un moteur local sans IA (DÉCOUPAGE INVEST).
- **Affiner** : préparer et tenir les séances de refinement « Three Amigos » (REFINEMENT).

**Roadmap & releases**

- **Planifier** la roadmap dans le temps, avec jalons et dates de release (ROADMAP).
- **Prévoir** la date probable d’une release d’après la vélocité, avec son burnup (RELEASES).
- **Visualiser** le backlog en story map, tranche par tranche (STORY MAP).

**Sprint**

- **Préparer le sprint planning** : charge, capacité, Definition of Ready, puis mise à jour du sprint Jira (SPRINT PLANNING).
- **Suivre le sprint** en cours avec son burndown, en lecture seule (SUIVI DU SPRINT).
- **Tenir la sprint review** : objectif, démonstration, retours, reliquat (SPRINT REVIEW).
- **Présenter** le planning ou la review en plein écran (PRÉSENTER LA SÉANCE).

**Pilotage et documents**

- **Piloter** : indicateurs de flux, de prévisibilité, de qualité et de valeur, et journal des décisions, jamais par personne (PREMIÈRE CONNEXION À JIRA CLOUD, paragraphe « Pilotage »).
- **Documenter** : specs et maquettes rattachées à un ticket Jira (DOCUMENTS).

**Partout**

- **Rechercher** n’importe quel ticket, fiche ou onglet avec Ctrl + K (RECHERCHE GLOBALE).
- **Suivre les changements** Jira depuis la lecture précédente et **assainir** le backlog avec la pastille de santé (PREMIÈRE CONNEXION À JIRA CLOUD).
- **Travailler pour plusieurs équipes**, chacune avec son espace de données (PLUSIEURS ÉQUIPES).
- **Équipe Kanban** : détectée depuis le board Jira, avec suivi du flux et revue de période au lieu des sprints (ÉQUIPE KANBAN).
- **Synchroniser** vos données entre deux postes par un dossier OneDrive (PLUSIEURS POSTES).

## Démarrer (Windows)

1. Sur la [dernière release](https://github.com/JeremySynakowski/prism/releases/latest), téléchargez `Prism-X.Y.Z.zip` (l’outil et son mode d’emploi, sans fichiers de développement).
2. Clic droit sur le zip → **Propriétés** → cochez **Débloquer** si la case apparaît, puis **Extraire tout…**.
3. Double-cliquez sur `Lancer-Prism.cmd` : Prism s’ouvre sur <http://localhost:47815>. Laissez la fenêtre du serveur ouverte. Si Windows affiche « Windows a protégé votre ordinateur » : **Informations complémentaires** → **Exécuter quand même**.
4. Onglet **Jira** : adresse `https://votre-entreprise.atlassian.net`, e-mail Atlassian, [token API](https://id.atlassian.com/manage-profile/security/api-tokens), clé du projet, puis **Enregistrer et lire le backlog**.

**Mettre à jour** : exportez une sauvegarde (Réglages), fermez Prism par ⏻, remplacez l’ancien dossier par le nouveau, relancez. Vos données restent : elles sont dans le navigateur et dans `%LOCALAPPDATA%\OutilPO`, pas dans le dossier.

Vérifiez auprès de votre DSI que l’usage d’un token API et de scripts PowerShell est autorisé dans votre entreprise.

## Ce que Prism écrit dans Jira

Prism ne crée rien dans Jira et n’y modifie que deux choses, à votre demande, après aperçu et confirmation :

- « Envoyer vers Jira » (Priorisation WSJF) écrit vos notes et le score WSJF dans les champs choisis ;
- « Valider la séance » (Sprint planning) place les tickets retenus dans le sprint Jira et renvoie au backlog ceux qui ne le sont plus.

L’ordre du backlog n’est jamais modifié ; toutes les autres requêtes vers Jira sont des lectures. Le token reste dans le serveur local, chiffré par Windows s’il est mémorisé. Pour une évaluation par votre DSI : [Sécurité et données](docs/securite.md).

## Mode d’emploi

Le mode d’emploi complet, onglet par onglet, est [`Lisez-moi.txt`](Lisez-moi.txt) ; il est aussi dans le zip. Chaque onglet de Prism a en outre son aide « Comment ça marche ? ».

## Développer

| Fichier | Rôle |
|---|---|
| `Lancer-Prism.cmd` | Lanceur (double-clic) |
| `serveur-prism.ps1` | Serveur PowerShell sur `localhost` : sert la page, tient la session Jira, relais Jira en lecture seule |
| `moteur/` | Moteur du découpage INVEST et routes de l’API (chargé par `Moteur.ps1`) |
| `prism.html`, `css/`, `js/` | Application (scripts classiques, sans framework ni build) |
| `lib/` | Bibliothèques open source pour l’aperçu des documents |
| `exemples/` | Exemple de fiche de cadrage à importer |
| `tests/` | Tests automatisés (moteur, serveur, interface, zip, documentation) |
| `docs/` | Sécurité et données, notes des agents |
| `CLAUDE.md`, `.claude/` | Règles du projet, référence technique par module, agents |

- **Architecture et règles** : [`CLAUDE.md`](CLAUDE.md), puis le fichier de [`.claude/reference/`](.claude/reference/) qui décrit le module concerné.
- **Tests** : `tests/run-all.sh` lance tout (`serveur`, `ui`, `paquet`, `docs`, ou `ui <suite>`) ; détail dans [`.claude/reference/tests.md`](.claude/reference/tests.md). La CI les lance à chaque pull request.
- **Agents Claude Code** (`.claude/agents/`) : `backlog-po`, `discovery-po` et `ui-ux-prism` proposent des évolutions, puis les réalisent sur une branche avec une pull request.
- **Versions** : chaque fusion sur `main` incrémente la version et publie la release avec son zip.
- **Ce README reste court** (moins de 12 Ko, contrôlé par `tests/run-all.sh docs`). Un comportement visible qui change met à jour `Lisez-moi.txt`, un changement technique la référence de `.claude/reference/` ; voir la règle dans [`CLAUDE.md`](CLAUDE.md).

## Bibliothèques tierces

- [SheetJS](https://sheetjs.com) 0.20.3 (Apache 2.0) : aperçu des fichiers Excel / CSV.
- [mammoth.js](https://github.com/mwilliamson/mammoth.js) 1.8.0 (BSD-2-Clause) : aperçu des fichiers Word.
