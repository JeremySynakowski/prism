## Installer

1. Téléchargez **Prism-{{VERSION}}.zip** ci-dessous (rubrique « Assets »).
2. Clic droit sur le zip → **Propriétés** : si une case **Débloquer** apparaît en bas, cochez-la puis **OK**.
3. Clic droit sur le zip → **Extraire tout…** Ne lancez pas Prism depuis l’aperçu du zip : il ne démarrerait pas.
4. Ouvrez le dossier **Prism-{{VERSION}}** et double-cliquez sur **Lancer-Prism.cmd**.
5. Laissez la fenêtre noire ouverte : Prism s’ouvre dans votre navigateur sur http://localhost:47815.

Si Windows affiche « Windows a protégé votre ordinateur » : **Informations complémentaires**, puis **Exécuter quand même**.

## Mettre à jour

1. Dans Prism, onglet Réglages, cliquez sur « Exporter une sauvegarde » : c’est votre filet de sécurité.
2. Fermez Prism par le bouton ⏻ du bandeau.
3. Remplacez l’ancien dossier Prism par le nouveau (étapes 1 à 3 ci-dessus), puis relancez **Lancer-Prism.cmd**.

Vos données, votre token Jira mémorisé et la synchronisation entre postes sont conservés : ils sont rangés dans le navigateur et dans `%LOCALAPPDATA%\OutilPO`, pas dans le dossier de Prism.

Le numéro affiché dans « À propos de Prism » (icône ⓘ du bandeau) est {{VERSION}}.
