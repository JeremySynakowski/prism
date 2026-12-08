# Référence — synchronisation entre postes

Lu à la demande (voir l'index de `CLAUDE.md`). Routes `/api/sync/*` (`moteur/Synchro.ps1`), client `js/synchro.js`, suite `tests/ui/synchro.test.js`. Texte repris de l'ancien `README.md` (issue #217).

## Principe

Activée dans Réglages, sur chaque poste, avec le même dossier (par défaut `Prism` dans le dossier OneDrive détecté).
Aucun service ni appel réseau ajouté : c'est OneDrive (ou tout autre outil de synchronisation de fichiers) qui transporte le fichier.

## Détail

- Le dossier choisi est mémorisé par le serveur dans `%LOCALAPPDATA%\OutilPO\synchro.json`, propre au poste. Il doit être un chemin complet de ce poste, hors du dossier de Prism ; un dossier inexistant n'est créé que sous OneDrive.
- Fichier `prism-synchro.json` : en-tête (`app`, `kind: "synchro"`, `rev`, `parentRev`, poste, date) puis `state`, l'état de Prism **sans** les tickets Jira (`issues`, `order`, `lastSync`, `lastJql`, `changes`), relus dans Jira sur chaque poste. Le token Jira (serveur) et la clé IA (localStorage) n'y figurent jamais. Le contenu des documents reste sur le poste où ils ont été ajoutés : les autres postes les affichent « absent sur ce poste ».
- Écriture 3 s après la dernière modification, conditionnelle : `POST /api/sync/state` porte la version attendue (`X-Sync-Expect`) et le serveur répond 409 si le fichier a changé entre-temps. Écriture atomique (fichier temporaire puis remplacement), pour que OneDrive n'envoie jamais un fichier à moitié écrit.
- Chaque poste retient dans son localStorage la dernière version écrite ou reprise (`opo-sync-base` : `rev` et empreinte SHA-256 de ses données) et son identité (`opo-device`). À l'ouverture, toutes les 30 s et au retour sur l'onglet (`GET /api/sync/meta`) : version plus récente ailleurs et rien modifié ici → reprise automatique, signalée ; modifications des deux côtés (ou 409) → l'utilisateur choisit la version à garder, l'autre est copiée dans `conflits/` (`POST /api/sync/conflict`). Pas de fusion champ par champ.
- « Restaurer une sauvegarde » accepte aussi ce fichier et ses copies de `conflits/` : tickets Jira et documents du poste conservés.
- Au chargement (démarrage, restauration, reprise d’une synchronisation), les fiches Discovery et les entretiens sont remis en forme (`discLoadClean`, `itwClean`) : entrées inutilisables écartées avec un message qui en donne le nombre, identifiants en double rendus uniques (le premier garde le sien), données saines inchangées.
- Équipes : chaque équipe a son fichier (`prism-synchro.json` pour l'équipe d'origine, `prism-synchro-<id>.json` pour une autre : paramètre `team` des routes `/api/sync/meta`, `state`, `conflict`) et sa version connue (`opo-sync-base@<id>`). Le registre des équipes (`prism-equipes.json`, `GET` / `POST /api/sync/teams` : identifiant, nom, date de modification, date de suppression, aucune donnée d'équipe) est fusionné à chaque contrôle, l'entrée la plus récente l'emportant ; une équipe supprimée ailleurs est effacée de ce poste.
- Équipe supprimée (ici ou sur un autre poste) : copie de ce poste mise de côté 30 jours (`trash@<id>` dans IndexedDB, documents et saisie non enregistrée compris), message « supprimée depuis le poste … » avec Restaurer / Exporter, liste « Équipes supprimées (restaurables) » dans Réglages > Équipes ; restaurer la remet dans le registre (date plus récente que la suppression) et sur les autres postes.
