# Référence — Backlog : Préparation, WSJF, Refinement, santé, changements, recherche

Lu à la demande (voir l'index de `CLAUDE.md`). Onglets du menu « Backlog » hors découpage INVEST (`releases-invest.md`), santé du backlog, suivi des changements Jira, recherche globale et éléments communs aux onglets.

## Contenu

Le détail ci-dessous vient de l'ancien `README.md` (issue #217) ; le mode d'emploi utilisateur reste `Lisez-moi.txt`. Quand ce comportement change, mettre à jour ce texte.

### Préparation (menu Backlog)

**Préparation** (menu « Backlog », première entrée, avant Priorisation WSJF ; libellé court « Préparation », `data-tab="prep"`, `preparation.js`) : « le backlog est-il prêt pour les prochains sprints ? ».
Les stories, bugs et tâches ouverts déjà lus dans Jira (ni sous-tâches, ni Epics / Features, ni tickets d’un sprint en cours ; ceux d’un sprint à venir restent, avec la pastille de leur sprint) sont rangés dans l’ordre du backlog en quatre colonnes, chaque colonne avec son nombre de tickets et ses points ; un ticket n’est que dans une colonne, la première dont le critère est vrai : **À cadrer** (sans parent dans Jira), **Trop gros** (au-dessus de 13 points par défaut, « strictement supérieur » au seuil réglable dans Réglages, ou reporté : encore ouvert après le nombre de sprints terminés de la santé du backlog), **À affiner** (sans story points, dernière séance de refinement « À affiner », « À revoir » ou « Reportée », séance passée sans critère d’acceptation dans l’Example Mapping, bloqué par un ticket ouvert, WSJF non noté dès qu’une Story / Tâche l’est) et **Prêt** (Definition of Ready remplie : mêmes règles que « Prochain sprint », règles désactivées dans Réglages ignorées ; « validée en séance » si la dernière séance l’a marquée prête).
Chaque carte porte la clé (ouvre le tiroir du ticket), le titre, la raison en une ligne, les points, le sprint à venir et la release, et les pastilles « bloqué » et « jamais présenté » (jamais à l’ordre du jour d’une séance, indicative, seulement quand des séances existent).
Au-delà de 15 cartes, « Voir les N suivantes ».
En tête, l’**autonomie du backlog** : points des tickets prêts ÷ vélocité moyenne de la prévision de release, en sprints (une décimale), avec une barre et une alerte sous l’autonomie minimale réglable (2 sprints par défaut) ; sans vélocité, les points prêts seuls et un message ; les tickets prêts non estimés sont comptés.
Sans backlog lu, invitation à connecter Jira ; champ « Sprint » non associé : bandeau d’invitation.
Réglages : `S.settings.prep = { maxSp, minAutonomy }` (forme contrôlée au chargement par `prepClean`, dans les sauvegardes).
Lecture seule : aucun calcul n’appelle ni n’écrit dans Jira.

### Prioriser (Priorisation WSJF)

**Prioriser** : tuiles « Tickets affichés » et « Notés » (barre « n sur N », même ossature que les tuiles de l’Accueil, aussi dans le Découpage INVEST) ; aide « Comment ça marche ? » (principe et formule, familles, Fibonacci, taille, ordre Jira / WSJF, envoi vers Jira, export CSV, exemple, erreurs courantes) et infobulle sur chaque en-tête du tableau (nom complet et question à se poser) ; notation WSJF en deux familles, chacune avec son classement : Epics / Features (taille en jours) et Stories / Tâches (taille en Fibonacci, classées à l'intérieur de leur parent).
Famille réglable par type de ticket (Configuration › Familles WSJF), comparaison rang Jira / rang WSJF, couleurs relatives à la famille, export CSV, envoi des notes et du score WSJF dans les champs Jira (après aperçu ; chaque taille dans le champ de sa famille, par exemple « Story point estimate » et « Effort ») ; avant l’aperçu, les tickets notés sont relus dans Jira (lecture seule, lots de 50) : l’« ancienne valeur » est celle de Jira à l’instant, un ticket modifié dans Jira depuis votre lecture est signalé, et si la relecture échoue rien n’est écrit (« Réessayer »).

### Affiner (Refinement)

**Affiner** (onglet Refinement, menu Backlog) : séances de refinement « Three Amigos » (date, titre) avec un ordre du jour de Stories Jira (ajout par clé ou titre, suggestions des Stories pas prêtes repérées par la santé du backlog, ordre modifiable, Story absente du backlog lu affichée avec sa clé).
Pour chaque Story : son Example Mapping (règles en bleu, exemples en vert sous chaque règle, questions en rouge avec réponse et case « Résolue », règle sans exemple signalée, compteur), rangé par clé Jira pour qu’une Story revue dans une autre séance garde ses règles ; un statut dans la séance (« Prête », « À revoir », « Reportée ») ; « Présenter la séance » en plein écran, Story par Story (Précédente / Suivante, flèches du clavier, Échap pour sortir) ; « Copier les critères d’acceptation » (règles, exemples et questions ouvertes) à coller à la main dans Jira : Prism n’écrit rien.

### Documenter (Documents)

**Documenter** : specs et maquettes rattachées à un ticket Jira.

### Suivre (lecture Jira et changements)

**Suivre** : « Synchroniser » (bandeau du haut), ou automatiquement à l'ouverture de Prism et à la fréquence choisie dans Configuration › Lecture automatique, relit Jira.
Le bandeau tient sur une ligne dès 1280 px de large : à droite, seulement ce qui demande d'agir (pastille de santé (icône de pouls), « ⇄ Conflit » entre postes), puis de petites icônes sans texte : « Synchroniser » (↻), l'indicateur d'état (heure de lecture), le thème clair / sombre, « À propos de Prism » (ⓘ : auteur, numéro de version, « Pourquoi Prism ? » et « Que fait Prism ? » dépliables) et l'arrêt de Prism (⏻ : confirmation, enregistrement, puis le serveur local se ferme ; relancer avec « Lancer-Prism.cmd »).
L'indicateur d'état montre l'état de Jira (l'heure de dernière lecture, « 11:25 », ou « Jira déconnecté » en orange) et le nombre de changements depuis la lecture précédente (« +3 ») ; il ouvre un panneau (clavier : Entrée, Échap) qui regroupe la connexion Jira, la dernière lecture et ses changements (« requête Jira modifiée » si la requête ou le projet a changé : pas de comparaison cette fois), la synchronisation entre postes et l'export d'une sauvegarde.
Les changements sont détaillés dans un panneau (tickets nouveaux, terminés, modifiés, sortis du backlog ; filtre sprint actif / backlog général si le champ Sprint est associé, avec un bilan du sprint actif : tickets du sprint, terminés, ajoutés ou retirés depuis la lecture précédente) et signalés par une pastille dans l'onglet Priorisation WSJF.
La page Configuration (engrenage du bandeau, `reglages.js`, sections Jira de `jiraBody()` dans `jira.js`) est réservée au paramétrage : menu latéral généré depuis les `section.panel h2` (groupe déduit de l’id : `jira-*`, `SET_KEEP` pour « Ce poste », le reste pour « Équipe »), une section affichée à la fois (`CFG.sec`, `cfgGo`), `cfgOpen(id)` pour y mener depuis un lien ; chaque section est proposée par Ctrl + K.

### Assainir (santé du backlog)

**Assainir** : la pastille de santé du bandeau (icône de pouls) compte les tickets à corriger (infobulle et libellé accessible : « 12 tickets à corriger (santé du backlog) ») ; son panneau les regroupe par règle (sans parent, sans estimation, WSJF non noté, bloqués par un ticket ouvert, statuts parent / enfants incohérents, fin d'une feature après celle de son epic, version dépassée, tickets anciens, tickets reportés de sprint en sprint d'après l'historique du champ Sprint, signalés aussi par une pastille « N sprints » (icône de reprise) dans l'onglet Priorisation WSJF et le détail du ticket).
Règles activables une à une, ancienneté et nombre de sprints d'un ticket reporté réglables dans Réglages ; contrôles faits sur les tickets déjà lus, sans écriture dans Jira.

### Recherche globale

**Recherche globale** (loupe du bandeau ou **Ctrl + K**, `js/recherche.js`) : une boîte de dialogue (`role="dialog"`, saisie en combobox, résultats en listbox groupée, nombre de résultats annoncé, focus piégé puis rendu à l'élément d'origine à la fermeture) qui retrouve en quelques frappes, sans tenir compte de la casse ni des accents, un onglet, un ticket Jira lu (clé ou titre), une fiche de cadrage, un entretien (pseudonyme et thèmes seulement, jamais les propos ni le segment), un problème, une idée ou un test du plan d'exploration, une release, un sprint connu, un indicateur (calculé ou saisi), une décision du journal de Pilotage, une tâche « À faire », un document, ou une action (thème, santé du backlog, changements, prochain sprint, À propos).
Flèches haut et bas pour choisir, Entrée pour ouvrir (l'élément s'ouvre par la fonction d'ouverture de son onglet : `discOpen`, `itwOpen`, `oppReveal`, `plOpen`, `rvOpen`, `homeMetGo`, `openDrawer`…), Échap pour fermer ; 8 résultats au plus par groupe, avec le total.
Sans saisie : les 6 derniers éléments ouverts (`localStorage` `opo-palette-recent`, jamais dans `S`) puis des raccourcis.
Ctrl + K est laissé aux champs de texte enrichi (`contenteditable`, `data-no-palette`) et ne s'ouvre pas par-dessus une autre boîte de dialogue.
L'index est calculé à l'ouverture à partir de l'état en mémoire : jamais stocké ni sauvegardé, aucun appel à Jira ni à l'IA.

### En-tête commun des onglets

Chaque onglet, sauf l'Accueil, s'ouvre sur le même en-tête (`pageHead`, `commun.js`) : titre, phrase d'explication, actions de la page et « Comment ça marche ? » toujours en haut à droite, qui ouvre l'aide à sommaire de l'onglet (story map, découpage INVEST, entretiens, refinement, documents, Jira et réglages compris).
