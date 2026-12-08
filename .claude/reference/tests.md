# Référence — tests et CI

Lu à la demande (voir l'index de `CLAUDE.md`). Les règles essentielles (faux serveur à tenir à jour, un test par comportement, passe complète avant de déclarer terminé, CI) restent dans `CLAUDE.md`.

## Lancer les suites

- Tout lancer : `tests/run-all.sh` (ou `tests/run-all.sh serveur` / `tests/run-all.sh ui`). Les suites de l'interface y tournent en même temps, autant que de cœurs (`PRISM_TESTS_EN_MEME_TEMPS` pour choisir ; une après l'autre avec `PRISM_TESTS_UN_PAR_UN=1` ou si `PRISM_TEST_PORT` est imposé) ; une nouvelle suite s'ajoute à la liste `UI_SUITES` de `run-all.sh` (et au groupe `GROUPE_DISCOVERY` si elle relève de la Discovery). Lancement ciblé : `tests/run-all.sh ui discovery experiences` (nom = `tests/ui/<nom>.test.js`, nom inconnu = erreur qui liste les suites valides), `tests/run-all.sh ui @discovery` pour le groupe Discovery, `tests/run-all.sh liste` pour tout voir ; pendant le développement d'un onglet, préférer le lancement ciblé, et la passe complète avant de déclarer terminé. Le résumé donne la durée de chaque suite entre parenthèses, les 5 plus lentes et la durée totale. Sous WSL, `run-all.sh` garde une copie de `tests/ui/node_modules` dans `~/.cache/prism-tests` (recopiée si `package.json` change) et précharge `tests/ui/playwright-local.js` (`NODE_OPTIONS`) pour y rediriger `require('playwright')` : le charger depuis `/mnt/c` coûtait 20 à 30 s par suite (`PRISM_PW_LOCAL=0` pour désactiver). Le faux serveur est attendu par sondage du port, non par une pause fixe. Sous WSL, les suites PowerShell passent par `powershell.exe` ; les bibliothèques manquantes de Chromium sont téléchargées dans `tests/ui/.deps` si besoin.
- Documentation : `tests/run-all.sh docs` (compris dans `tout`, job « Documentation » de la CI) lance `tests/docs/verifier-readme.test.sh` : il teste le contrôle `tests/docs/verifier-readme.py` sur des README fabriqués, puis l'applique au vrai `README.md` (moins de 12 Ko, lignes de 300 caractères au plus hors tableaux et badges, titre « ## Sommaire », fichiers liés et ancres `#…` existants, aussi dans un `.md` lié). Python 3 seul, ni Playwright ni PowerShell. `python3 tests/docs/verifier-readme.py <fichier>` contrôle un autre Markdown (par exemple `docs/securite.md`).
- Zip prêt à l'emploi : `tests/run-all.sh paquet` (compris dans `tout`, job « Zip prêt à l'emploi » de la CI) lance `tests/paquet/verifier-zip.sh`, qui construit `Prism-X.Y.Z.zip` depuis `HEAD` par `.github/scripts/construire-zip.sh` (`git archive` : seul ce qui est commité compte, `.gitattributes` compris) puis vérifie dossier racine unique, fichiers attendus, fichiers de dev absents, liste blanche des entrées de premier niveau, CRLF des `.cmd`/`.ps1`/`.txt` et BOM des `.ps1`. Un nouveau fichier de premier niveau s'ajoute à cette liste blanche (livré) ou en `export-ignore` dans `.gitattributes` (exclu). `verifier-zip.sh <zip>` vérifie un zip téléchargé d'une release ; le workflow « Version » le lance avant de pousser la version et de publier la release.

## Ports

- Chaque passage choisit des ports libres (faux serveur de l'interface : `PRISM_TEST_PORT` pour l'imposer ; serveur, faux Jira et fausse IA du test de bout en bout) : deux suites peuvent tourner en même temps, dans deux copies du projet.

## Inspection de l'interface

- `tests/ui/inspecter.sh` (hors des suites, rien n'échoue) : captures de chaque onglet et panneau avec des données de démonstration, en clair et en sombre (`--portable` : largeur d'un portable, 1366 px ; Prism ne vise ni le téléphone ni la tablette ; `--style=essai.css` : feuille ajoutée le temps des captures), dans `tests/ui/captures/inspection/` ; signale erreurs JavaScript et débordements horizontaux.

## Politique de sécurité du contenu dans les tests

- Le faux serveur envoie la même `Content-Security-Policy` que `serveur-prism.ps1` (sans `'unsafe-eval'`) : toute violation apparaît en erreur de console et fait échouer les suites qui les relèvent. Playwright 1.48 évaluant le prédicat de `waitForFunction()` par `eval()` dans la page, `tests/ui/csp-compat.js` (préchargé par `run-tests.sh` et `inspecter.sh`) le remplace par une attente fondée sur `evaluate()`. Une suite lancée à la main se lance donc avec `node --require tests/ui/csp-compat.js …`.

## Détail repris du README (#217)

Texte repris de l'ancien `README.md` (issue #217).

Tout lancer depuis WSL (ou Linux pour l'interface seule) : `tests/run-all.sh`, ou `tests/run-all.sh serveur` / `tests/run-all.sh ui`.
Le script installe Playwright au besoin, lance les suites de l'interface en même temps, autant que de cœurs du processeur (`PRISM_TESTS_EN_MEME_TEMPS=n` pour choisir) et affiche un résumé ; il sort en erreur si un test échoue.
`PRISM_TESTS_UN_PAR_UN=1 tests/run-all.sh ui` les lance une après l'autre.
Le résumé indique la durée de chaque suite, les plus lentes et le total.
Pour ne lancer que certaines suites de l'interface : `tests/run-all.sh ui discovery experiences` (nom du fichier `tests/ui/<nom>.test.js` sans son suffixe), `tests/run-all.sh ui @discovery` pour le groupe Discovery, `tests/run-all.sh liste` pour voir les noms valides.
Sous WSL, une copie de `node_modules` est gardée sur le disque Linux (`~/.cache/prism-tests`) : charger Playwright depuis le disque Windows coûtait 20 à 30 s par suite (`PRISM_PW_LOCAL=0` pour désactiver).

- Moteur INVEST : `powershell -NoProfile -ExecutionPolicy Bypass -File tests\server\Template.Tests.ps1`
- Serveur de bout en bout (faux Jira, fausse IA, Windows) : `powershell -NoProfile -ExecutionPolicy Bypass -File tests\server\E2E.Tests.ps1`
- Interface (Playwright, Linux / WSL), dont la synchronisation entre postes (`synchro.test.js`) : `cd tests/ui && npm install && npx playwright install chromium && ./run-tests.sh`. Si Chromium signale des bibliothèques système manquantes : `sudo npx playwright install-deps` (le script `run-all.sh` sait s'en passer).

Accessibilité (`tests/ui/a11y.test.js`) : les fenêtres de `modal()` (`commun.js`) portent leur titre comme nom accessible, prennent le focus (premier champ, sinon « Annuler » ou « Fermer »), le gardent (Tab boucle, la page dessous est `inert`) et le rendent au déclencheur ; les séances plein écran (refinement, présentation) gardent aussi Tab.
Chaque champ a un nom accessible : un `<label class="f">` sans `for` est relié automatiquement au champ qui le suit (`linkLabels()`, `commun.js`, par un observateur du DOM) ; un champ sans libellé visible porte un `aria-label`.
Le test balaie tous les onglets et le tiroir.

Bandeau (`app.js`) : l’onglet affiché porte `aria-current="page"` ; les menus (`role="menu"`) se parcourent aux flèches (haut / bas, Début / Fin, gauche / droite vers le menu voisin, Échap rend le focus au titre) ; au survol, un menu reste ouvert 150 ms après la sortie du curseur (classe `linger`).

Trois agents Claude Code (`.claude/agents/`) aident à faire évoluer Prism : `backlog-po` (gestion de backlog), `discovery-po` (Discovery produit) et `ui-ux-prism` (ergonomie, design et accessibilité de l'interface, qu'il inspecte en photographiant chaque écran avec `tests/ui/inspecter.sh`).
Ils proposent des évolutions, puis implémentent celle choisie sur une branche et ouvrent une pull request, sans jamais toucher à `main`.

La CI GitHub (`.github/workflows/tests.yml`) lance ces suites à chaque push sur `main` et à chaque pull request : moteur et serveur sous Windows PowerShell 5.1, interface sous Ubuntu.
