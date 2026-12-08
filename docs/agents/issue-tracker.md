# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues. Use the `gh` CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Make an issue a sub-issue of a parent**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>` afterwards (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>` (database id, as in **Blocking** below). Without sub-issues, put `Part of #<parent>` at the top of the child body.
- **Blocking**: GitHub's **native issue dependencies**, the canonical, UI-visible representation. Add an edge with `gh issue create --blocked-by <n>,<n> ...` or `gh issue edit <child> --add-blocked-by <blocker>` (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, where `<blocker-db-id>` is the blocker's numeric **database id** (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`, _not_ the `#number` or `node_id`). Where dependencies aren't available, fall back to a `Blocked by: #<n>, #<n>` line at the top of the child body. A ticket is unblocked when every blocker is closed.
- **Count open blockers**: `gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by` (open blockers only; 0 means startable). `gh issue view <n> --json blockedBy` also lists closed blockers, so filter it: `--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Missing label**: `gh issue create --label` fails if the label does not exist in the repo. Create it once first, e.g. `gh label create ready-for-agent --color 0E8A16 --description "Prêt pour un agent"` (ignore the error if it already exists).
- **Close**: post the explanation with `gh issue comment <number> --body "..."`, then `gh issue close <number>`. On an already-closed issue, `gh issue close --comment` drops the comment and still exits 0.

Infer the repo from `git remote -v`; `gh` does this automatically when run inside a clone.

File issues only into the user's own repo. Never file into `mattpocock/skills` (the repo these skills come from) unless the user owns it. In a fork, `gh` can default to the upstream parent, so before the first `gh issue create` of a session, check the target with `gh repo view --json nameWithOwner` and confirm it with the user if it is not their repo.

## Dans le cloud : équivalents `gh api`

Dans les fils cloud, seul `gh api` (REST) passe : `gh issue`, `gh pr` et `gh repo` y sont refusés. Dans un clone, `gh api` remplace `{owner}/{repo}` par le dépôt. Ne pas compter sur `--paginate`, qui peut s'arrêter après la première page : paginer avec `per_page=100&page=N`.

- **Vérifier le dépôt cible** : `gh api repos/{owner}/{repo} --jq .full_name`.
- **Créer une issue** : `gh api repos/{owner}/{repo}/issues -f title="..." -f body="..." -f 'labels[]=ready-for-agent'` (corps long : `-F body=@fichier.md`).
- **Lire une issue** : `gh api repos/{owner}/{repo}/issues/<n>`, et ses commentaires `gh api repos/{owner}/{repo}/issues/<n>/comments`.
- **Lister les issues** : `gh api 'repos/{owner}/{repo}/issues?state=open&labels=ready-for-agent&per_page=100&page=1' --jq '.[] | select(.pull_request | not) | {number, title}'` (l'API mêle issues et PR).
- **Commenter** : `gh api repos/{owner}/{repo}/issues/<n>/comments -f body="..."`.
- **Ajouter / retirer un label** : `gh api repos/{owner}/{repo}/issues/<n>/labels -f 'labels[]=...'` / `gh api -X DELETE repos/{owner}/{repo}/issues/<n>/labels/<label>`. Créer un label absent : `gh api repos/{owner}/{repo}/labels -f name=ready-for-agent -f color=0E8A16 -f description="Prêt pour un agent"`.
- **Assigner** : `gh api repos/{owner}/{repo}/issues/<n>/assignees -f 'assignees[]=<login>'`.
- **Fermer** : commenter d'abord, puis `gh api -X PATCH repos/{owner}/{repo}/issues/<n> -f state=closed -f state_reason=completed`.
- **Sous-issue** : `gh api repos/{owner}/{repo}/issues/<parent>/sub_issues -F sub_issue_id=<id-base-enfant>` ; lister : `gh api repos/{owner}/{repo}/issues/<parent>/sub_issues`. L'identifiant de base est `gh api repos/{owner}/{repo}/issues/<n> --jq .id` (ni le `#numéro`, ni `node_id`).
- **Dépendance (bloqué par)** : `gh api repos/{owner}/{repo}/issues/<enfant>/dependencies/blocked_by -F issue_id=<id-base-bloquant>` ; lire : `gh api repos/{owner}/{repo}/issues/<n>/dependencies/blocked_by` ; bloquants ouverts : `gh api repos/{owner}/{repo}/issues/<n> --jq .issue_dependencies_summary.blocked_by`.
- **Ouvrir une PR** : `gh api repos/{owner}/{repo}/pulls -f title="..." -f head=<branche> -f base=main -F body=@corps.md`. Lire : `gh api repos/{owner}/{repo}/pulls/<n>`, ses fichiers `.../pulls/<n>/files`, ses revues `.../pulls/<n>/reviews`, ses commentaires `.../issues/<n>/comments`. Modifier la description : `gh api -X PATCH repos/{owner}/{repo}/pulls/<n> -F body=@corps.md`.
- **Lire les contrôles de CI d'une PR** : dernier commit `gh api repos/{owner}/{repo}/pulls/<n> --jq .head.sha`, puis `gh api 'repos/{owner}/{repo}/commits/<sha>/check-runs?per_page=100' --jq '.check_runs[] | {name, status, conclusion}'`. Les quatre jobs « Moteur et serveur (Windows PowerShell 5.1) », « Interface (Playwright) », « Zip prêt à l'emploi » et « Documentation » doivent exister, avec `status` à `completed` et `conclusion` à `success`.
- **Fusionner une PR** : seulement après la confirmation explicite de l'utilisateur sur la carte du fil et une CI verte sur le dernier commit (règles de `CLAUDE.md`) : `gh api -X PUT repos/{owner}/{repo}/pulls/<n>/merge -f merge_method=squash -f sha=<sha>`. Ensuite, workflow « Version » sur `main` : `gh api 'repos/{owner}/{repo}/actions/workflows/version.yml/runs?branch=main&per_page=1' --jq '.workflow_runs[0] | {status, conclusion, head_sha}'`.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

When set to `yes`, PRs run through the same labels and states as issues, using the `gh pr` equivalents:

- **Read a PR**: `gh pr view <number>`, then `gh pr view <number> --comments` (off a TTY, `--comments` prints only the comments, not the body), and `gh pr diff <number>` for the diff.
- **List external PRs for triage**: `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`.
- **Comment / label / close**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either: resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `gh issue create --label wayfinder:map`.
- **Child ticket**: an issue linked to the map as a GitHub sub-issue (see **Make an issue a sub-issue of a parent**). Where sub-issues aren't enabled, add the child to a task list in the map body and put `Part of #<map>` at the top of the child body. Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: see **Blocking** under Conventions.
- **Frontier query**: list the map's open sub-issues with no assignee and no open blocker, in map order; the first wins. `gh api --paginate repos/{owner}/{repo}/issues/<map>/sub_issues --jq '.[] | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0) | "#\(.number) \(.title)"'`. Without sub-issues, read the children from the map's task list instead, and drop any with an assignee or an open issue in its `Blocked by` line.
- **Claim**: `gh issue edit <n> --add-assignee @me`, the session's first write.
- **Resolve**: `gh issue comment <n> --body "<answer>"`, then `gh issue close <n>`, then append a context pointer (gist + link) to the map's Decisions-so-far.
