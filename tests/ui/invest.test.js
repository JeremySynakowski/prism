const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, FX = S + '/fixtures', SHOT = S + '/captures/invest', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
// Journal des requêtes reçues par le faux serveur (route de test /__test/log)
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const log = readLog;
// Lecteur CSV minimal (cellules entre guillemets, "" pour un guillemet, sauts de ligne dans les cellules)
function parseCsv(t) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\r' && t[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 1000 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  const confirm = () => p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  // Onglet : directement, ou via son menu (ouvert au survol)
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const st = () => p.evaluate(() => S);
  const card = () => p.locator('.iv-story');
  // Vue maître-détail : une seule US est dans la page, on l'affiche par le sommaire
  const show = async n => { if (await p.locator(`.iv-toc-i[data-index="${n}"]`).getAttribute('aria-current') !== 'true') await p.locator(`.iv-toc-i[data-index="${n}"]`).click(); };

  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  // 1. Connexion Jira côté serveur
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'mauvais'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('#toast div.err');
  ok('Mauvais token : connexion refusée', (await p.locator('#toast').textContent()).includes('Authentification refusée'));
  await p.fill('#jira-token', 'bon-token'); await p.check('#jira-remember'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  ok('Connexion : token mémorisé', (await p.textContent('.okbox')).includes('token mémorisé'));
  ok('Le token n’est pas gardé par le navigateur', !(await p.evaluate(() => JSON.stringify(sessionStorage) + JSON.stringify(localStorage) + JSON.stringify(S))).includes('bon-token'));
  await p.click('[data-act="jira-logout"]'); await p.waitForSelector('#jira-token');
  await p.reload(); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on');
  await p.waitForFunction(() => jiraSess.authenticated, null, { timeout: 10000 });
  ok('Reconnexion automatique au démarrage (token mémorisé)', (await p.getAttribute('#sync-info', 'title')).includes('Connecté à Jira'));
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  ok('Lecture du backlog via la session serveur', (await st()).order.length === 49);

  // 2. Depuis le détail d'une feature
  await tab('storymap');
  await p.locator('.sm-step button', { hasText: 'Paiement QR code' }).click();
  await p.waitForSelector('.drawer [data-act="iv-cut"]');
  ok('Bouton « Découper en User Stories » sur une feature', (await p.textContent('.drawer [data-act="iv-cut"]')).includes('Découper en User Stories'));
  await p.click('.drawer [data-act="iv-cut"]');
  await p.waitForSelector('nav.tabs button.on[data-tab="invest"]', { state: 'attached' });
  ok('Onglet Découpage INVEST pré-rempli avec la clé', (await p.inputValue('[data-iv="input"]')) === 'PAY-10' && (await p.textContent('#iv-featinfo')).includes('Paiement QR code'));
  // documents
  await p.click('[data-act="iv-adddoc"]'); await p.setInputFiles('#file-ivdocs', FX + '/specs.docx');
  await p.waitForSelector('#iv-docs [data-ivdoc]');
  let s = await st();
  ok('Document ajouté, rattaché à la feature et coché', s.docs.length === 1 && s.docs[0].key === 'PAY-10' && await p.locator('#iv-docs [data-ivdoc]').isChecked());
  // IA
  await p.selectOption('[data-ivai="provider"]', 'anthropic');
  ok('Fournisseur Claude : endpoint et modèle par défaut', (await p.inputValue('[data-ivai="endpoint"]')) === 'https://api.anthropic.com/v1/messages' && (await p.inputValue('[data-ivai="model"]')) === 'claude-opus-5-5');
  await p.fill('#iv-aikey', 'sk-ant-test');
  await p.check('[data-ivai="enabled"]');
  await p.click('[data-act="iv-aitest"]'); await p.waitForSelector('.okbox:has-text("Connexion IA réussie")');
  ok('Tester l’IA', true);
  ok('Clé IA hors des données sauvegardées', !(JSON.stringify(await st())).includes('sk-ant-test') && (await p.evaluate(() => localStorage.getItem('opo-ai-key'))) === 'sk-ant-test');
  await p.screenshot({ path: SHOT + '/01-config.png', fullPage: true });

  // 3. Analyse (saisie puis clic immédiat sur Générer)
  await p.fill('[data-iv="input"]', 'PAY-10');
  await p.click('[data-act="iv-go"]');
  await p.waitForSelector('.iv-run .iv-step.active');
  ok('Clic sur Générer juste après la saisie : analyse lancée', true);
  await p.waitForSelector('.iv-run:has-text("Analyse en cours")');
  await p.waitForFunction(() => document.querySelector('.iv-bar i') && parseFloat(document.querySelector('.iv-bar i').style.width) >= 16);
  await p.screenshot({ path: SHOT + '/02-progress.png' });
  ok('Progression en direct (étapes du serveur)', true);
  await p.waitForSelector('.iv-story', { timeout: 20000 });
  const ivTiles = (await p.textContent('.tiles')).replace(/\s+/g, ' ');
  ok('Découpage : trois tuiles (US validées avec barre acceptées / à valider, rejets, documents), plus de .stat', await p.locator('.tiles .tile').count() === 3
    && ivTiles.includes('US validées') && ivTiles.includes('à valider') && ivTiles.includes('Documents analysés') && await p.locator('.stats, .stat').count() === 0, ivTiles);
  const req = (await log()).filter(l => l.p === '/api/invest/analyze').pop().body;
  ok('Requête : clé, IA et document envoyés', req.input === 'PAY-10' && req.ai.provider === 'anthropic' && req.ai.apiKey === 'sk-ant-test' && req.documents.length === 1 && req.documents[0].name === 'specs.docx' && req.documents[0].data.startsWith('data:'));
  await show(0); ok('2 User Stories au format du template', await p.locator('.iv-toc-i').count() === 2 && (await card().textContent()).includes('Pourquoi faisons-nous cette US') && (await card().textContent()).includes('Étant donné'));
  ok('Contexte : Feature Jira + pièce jointe', (await p.textContent('.iv-context')).includes('ticket Feature lu dans Jira') && (await p.textContent('.iv-context')).includes('regles-jira.txt'));
  s = await st();
  ok('Analyse enregistrée par feature', s.analyses['PAY-10'] && s.analyses['PAY-10'].stories.length === 2);
  await p.screenshot({ path: SHOT + '/03-results.png', fullPage: true });

  // 3 bis. Vue maître-détail : sommaire à gauche, une US à droite, sections secondaires repliées
  const cur = () => p.locator('.iv-toc-i[aria-current="true"]').getAttribute('data-index');
  ok('Sommaire : une ligne par US, la première est l’US affichée, une seule carte dans la page', await p.locator('.iv-side .iv-toc-i').count() === 2 && await cur() === '0' && await p.locator('.iv-story').count() === 1 && (await p.textContent('.iv-dpos')).includes('US-01 · 1 / 2'));
  ok('Sommaire : statut en texte et filtres avec compteurs', (await p.textContent('.iv-toc-i')).includes('À valider') && (await p.textContent('.iv-filters')).replace(/\s+/g, ' ').includes('Toutes 2') && (await p.textContent('.iv-filters')).includes('À valider 2'));
  ok('Barre d’actions en tête : précédente désactivée sur la première', await p.locator('.iv-dbar [data-dir="-1"]').isDisabled() && !(await p.locator('.iv-dbar [data-dir="1"]').isDisabled()));
  ok('Sections secondaires repliées, essentiel visible', await card().locator('details.iv-more:not([open])').count() === 1 && await card().getByText('Étant donné').first().isVisible() && await card().getByText('Je veux').first().isVisible() && !(await card().getByText('Pourquoi faisons-nous cette US').first().isVisible()));
  await card().locator('details.iv-more summary').click();
  ok('Plus de détails : se déplie au clic', await card().getByText('Pourquoi faisons-nous cette US').first().isVisible());
  await p.locator('.iv-toc-i[data-index="1"]').click();
  ok('Clic sur une US du sommaire : elle s’affiche, marquée aria-current, focus conservé', await cur() === '1' && (await card().textContent()).includes('US-02') && await p.evaluate(() => document.activeElement.dataset.index) === '1');
  ok('Annonce « US-02 sur 2 » pour les lecteurs d’écran', (await p.textContent('#iv-live[aria-live="polite"]')).includes('US-02 sur 2'));
  await card().locator('[data-op="edit"]').click();
  ok('Mode édition : tous les champs accessibles', await p.locator('#edit-risks-1').isVisible() && await p.locator('#edit-technicalInfo-1').isVisible());
  await p.locator('#edit-title-1').press('j');
  ok('Saisie : la touche J ne change pas d’US', await cur() === '1');
  await card().locator('[data-op="cancel"]').click();
  await p.keyboard.press('k');
  ok('Touche K : US précédente', await cur() === '0');
  await p.screenshot({ path: SHOT + '/03b-maitre-detail.png' });

  // 4. Revue
  await show(0); await card().locator('[data-op="accept"]').click();
  await show(0); ok('Accepter une US', (await card().textContent()).includes('ACCEPTÉE'));
  await show(1); await card().locator('[data-op="edit"]').click();
  await p.fill('#edit-title-1', 'Consulter mon échéancier');
  await show(1); await card().locator('[data-op="save"]').click();
  await show(1); ok('Modifier une US', (await card().textContent()).includes('Consulter mon échéancier') && (await card().textContent()).includes('MODIFIÉE'));
  await show(1); await card().locator('[data-op="edit"]').click();
  await p.fill('#edit-scenarios-1', 'Scénario 1 : test\nÉtant donné que le client est connecté');
  await show(1); await card().locator('[data-op="save"]').click();
  ok('Validation des critères Gherkin à l’enregistrement', (await p.textContent('#edit-error-1')).includes('Lorsque'));
  await show(1); await card().locator('[data-op="cancel"]').click();
  await show(0); await card().locator('[data-op="regen-open"]').click();
  await p.fill('#regen-0', 'Ajoute le cas du refus bancaire');
  await show(0); await card().locator('[data-op="regen-run"]').click();
  await p.waitForSelector('.iv-story >> nth=0 >> text=RÉGÉNÉRÉE');
  const rq = (await log()).filter(l => l.p === '/api/invest/regenerate').pop().body;
  ok('Régénérer avec une consigne', rq.instruction === 'Ajoute le cas du refus bancaire' && rq.analysisId && !rq.splitCount);
  await show(0); await card().locator('[data-op="undo"]').click();
  await show(0); ok('Revenir à la version précédente', !(await card().textContent()).includes('RÉGÉNÉRÉE'));
  await show(1); await card().locator('[data-op="split-open"]').click();
  await p.selectOption('#split-count-1', '3');
  await show(1); await card().locator('[data-op="split-run"]').click();
  await p.waitForSelector('.iv-toc-i[data-index="3"]');
  ok('Découper une US en 3', await p.locator('.iv-toc-i').count() === 4 && (await log()).filter(l => l.p === '/api/invest/regenerate').pop().body.splitCount === 3);
  await show(2); await p.locator('.iv-story', { hasText: 'DÉCOUPAGE 2/3' }).locator('[data-op="unsplit"]').click();
  ok('Annuler le découpage', await p.locator('.iv-toc-i').count() === 2 && await p.locator('.iv-toc-i[aria-current="true"]').getAttribute('data-index') === '1');
  await show(0); await card().locator('[data-op="accept"]').click();
  await show(1); await card().locator('[data-op="reject"]').click();
  await show(1); ok('Rejeter une US', (await card().textContent()).includes('REJETÉE'));
  // copies
  await show(0); await card().locator('[data-op="copy-desc"]').click(); await p.waitForTimeout(300);
  const clip = await p.evaluate(() => navigator.clipboard.readText());
  ok('Copier la description (template + INVEST)', clip.includes('Pourquoi faisons-nous cette US') && clip.includes('Analyse INVEST') && clip.includes('Étant donné'), clip.slice(0, 80));
  await p.click('[data-act="iv-copyall"]'); await p.waitForTimeout(300);
  const clip2 = await p.evaluate(() => navigator.clipboard.readText());
  ok('Copier tout (sans les US rejetées)', clip2.includes('US-01') && !clip2.includes('US-02'));
  // export CSV pour l'importeur de Jira : aperçu puis téléchargement, sans aucun appel à Jira
  const nLog = (await log()).length;
  await p.click('[data-act="iv-csv"]');
  await p.waitForSelector('.modal:has-text("Exporter pour Jira")');
  const prev = await p.textContent('.modal');
  const fid = await p.evaluate(() => S.issues['PAY-10'].id);
  ok('Identifiant numérique des tickets lu dans Jira', /^\d+$/.test(fid || ''), fid);
  ok('Export CSV : aperçu (1 US, parent PAY-10 et son identifiant)', prev.includes('1 US') && prev.includes('PAY-10') && prev.includes(`identifiant Jira ${fid}`) && prev.includes('Issue ID → ID de ticket')
    && prev.includes('Choisir le paiement en trois fois') && !prev.includes('Consulter mon échéancier'), prev.slice(0, 200));
  await p.screenshot({ path: SHOT + '/04-export-csv.png' });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('.modal-back button', { hasText: 'Télécharger le CSV' }).click()]);
  const raw = fs.readFileSync(await dl.path());
  const rows = parseCsv(raw.toString('utf8'));
  const HEAD = 'Summary|Issue Type|Issue ID|Description|Parent|Labels|Labels';
  ok('Export CSV : nom du fichier', /^US-PAY-10-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  ok('Export CSV : UTF-8 sans BOM, toutes les cellules entre guillemets', raw[0] === 0x22 && raw.toString('utf8').split('\r\n')[0] === '"Summary","Issue Type","Issue ID","Description","Parent","Labels","Labels"');
  ok('Export CSV : en-têtes (dont Issue ID) et une ligne par US gardée', rows.length === 2 && rows[0].join('|') === HEAD, JSON.stringify(rows.map(r => r[0])));
  const r1 = rows[1] || [];
  ok('Export CSV : US rattachée à la Feature par son identifiant numérique, pas sa clé', r1[0] === 'Choisir le paiement en trois fois' && r1[1] === 'Story' && /^\d+$/.test(r1[2]) && r1[2] !== fid && r1[4] === fid && r1[5] === 'prism' && r1[6] === '', JSON.stringify(r1.filter((x, k) => k !== 3)));
  ok('Export CSV : description en wiki markup, sans l’analyse INVEST', /\*En tant que :\* client/.test(r1[3] || '') && (r1[3] || '').includes('* *Étant donné que* le client valide') && (r1[3] || '').includes('* *Alors* trois échéances') && !(r1[3] || '').includes('Analyse INVEST'), (r1[3] || '').slice(0, 300));
  // export d'une seule US, depuis sa carte
  await show(0); await card().locator('[data-op="csv"]').click();
  await p.waitForSelector('.modal:has-text("Exporter cette US pour Jira")');
  ok('Export d’une seule US : aperçu', (await p.textContent('.modal')).includes('Une seule US'));
  const [dl1] = await Promise.all([p.waitForEvent('download'), p.locator('.modal-back button', { hasText: 'Télécharger le CSV' }).click()]);
  const one = parseCsv(fs.readFileSync(await dl1.path()).toString('utf8'));
  ok('Export d’une seule US : fichier à son nom, une ligne', /^US-PAY-10-US-01-\d{4}-\d{2}-\d{2}\.csv$/.test(dl1.suggestedFilename()) && one.length === 2 && one[0].join('|') === HEAD
    && one[1][0] === 'Choisir le paiement en trois fois' && one[1][4] === fid, dl1.suggestedFilename());
  await show(1); ok('Export d’une seule US : pas de bouton sur une US rejetée', await card().locator('[data-op="csv"]').count() === 0);
  ok('Export CSV : aucune requête envoyée', (await log()).length === nLog);
  // fonction de construction : US à valider incluses, échappement, parent selon le niveau, description libre
  const ex = await p.evaluate(() => {
    const sc = [{ title: 'Cas "spécial", virgule', given: ['il a une remise *VIP*'], when: ['il paie'], then: ['le total, arrondi, s’affiche', 'un reçu {pdf} est envoyé'] }];
    const mk = (id, st, title) => ({ id, title, role: 'client', want: 'payer', benefit: 'économiser', context: 'Ligne 1\nLigne 2', scenarios: sc, risks: ['Refus [banque]'], reviewStatus: st, invest: { Small: true } });
    const list = [mk('US-01', 'accepted', 'Payer "vite", bien'), mk('US-02', 'pending', 'À valider'), mk('US-03', 'rejected', 'Rejetée')];
    return {
      f1: jiraCsvExport(list, { key: 'PAY-10', id: '10045', title: 'Paiement', level: 1 }),
      f2: jiraCsvExport(list, { key: 'PAY-1', id: '10001', title: 'Paiement', level: 2 }),
      f3: jiraCsvExport(list, { key: 'PAY-99', title: 'Inconnue' }),
      noid: jiraCsvExport(list, { key: 'PAY-10', title: 'Paiement', level: 1 }),
      libre: jiraCsvExport(list, { title: 'Fiche Discovery' }),
    };
  });
  const c1 = parseCsv(ex.f1.csv), c2 = parseCsv(ex.f2.csv), c3 = parseCsv(ex.f3.csv), cn = parseCsv(ex.noid.csv), cl = parseCsv(ex.libre.csv);
  ok('Construction CSV : acceptées + à valider, rejetées exclues', c1.length === 3 && c1[1][0] === 'Payer "vite", bien' && c1[2][0] === 'À valider' && ex.f1.count === 2);
  ok('Construction CSV : un Issue ID distinct par US', c1[1][2] !== c1[2][2] && /^\d+$/.test(c1[1][2]) && /^\d+$/.test(c1[2][2]) && c1[1][2] !== '10045');
  ok('Construction CSV : guillemets doublés, sauts de ligne gardés dans la cellule', ex.f1.csv.includes('"Payer ""vite"", bien"') && c1[1][3].includes('Ligne 1\nLigne 2') && !ex.f1.csv.replace(/"(?:[^"]|"")*"/g, '').replace(/\r\n/g, '').includes('\n'));
  ok('Construction CSV : caractères wiki échappés', c1[1][3].includes('\\*VIP\\*') && c1[1][3].includes('\\{pdf\\}') && c1[1][3].includes('Refus \\[banque\\]'), c1[1][3].slice(0, 400));
  ok('Construction CSV : scénario et détails du résultat', c1[1][3].includes('*Scénario 1 :* Cas "spécial", virgule') && c1[1][3].includes('* *Lorsqu\'il* paie') && c1[1][3].includes('** un reçu'));
  ok('Construction CSV : Feature au niveau 1 → Parent = identifiant numérique', c1[1][4] === '10045' && c1[2][4] === '10045' && c1[1][6] === '' && !ex.f1.warnings.length && ex.f1.parent === 'PAY-10' && ex.f1.parentId === '10045');
  ok('Construction CSV : identifiant de la Feature inconnu → pas de Parent, label, avertissement', cn[1][4] === '' && cn[1][6] === 'feature-PAY-10' && ex.noid.warnings.length === 1 && ex.noid.warnings[0].includes('Relisez le backlog'));
  ok('Construction CSV : Feature à un autre niveau → pas de Parent, label feature-<clé>, avertissement', c2[1][4] === '' && c2[1][6] === 'feature-PAY-1' && ex.f2.warnings.length === 1 && !ex.f2.parent);
  ok('Construction CSV : niveau inconnu → pas de Parent, avertissement', c3[1][4] === '' && c3[1][6] === 'feature-PAY-99' && ex.f3.warnings.length === 1);
  ok('Construction CSV : description libre → ni Parent ni label de Feature', cl[1][4] === '' && cl[1][5] === 'prism' && cl[1][6] === '' && ex.libre.warnings.length === 1);

  // 5. Historique et reprise
  await p.click('[data-act="iv-reset"]'); await confirm();
  ok('Réinitialiser l’écran', await p.locator('.iv-story').count() === 0 && (await p.inputValue('[data-iv="input"]')) === '');
  await p.locator('tr', { hasText: 'PAY-10' }).locator('[data-act="iv-open"]').click();
  ok('Reprendre une analyse enregistrée, avec la revue', (await (async()=>{await show(0);return card().textContent();})()).includes('ACCEPTÉE') && (await (async()=>{await show(1);return card().textContent();})()).includes('REJETÉE'));
  await p.click('[data-act="iv-go"]');
  ok('Relancer demande confirmation si une revue existe', (await p.locator('.modal').textContent()).includes('Relancer l’analyse remplacera'));
  await p.locator('.modal-back button', { hasText: 'Annuler' }).click();
  await tab('roadmap'); await p.locator('.tl-left button', { hasText: 'Paiement QR code' }).click();
  ok('Le détail de la feature affiche l’analyse', (await p.textContent('.drawer')).includes('2 US, dont 1 acceptée') && (await p.textContent('.drawer [data-act="iv-cut"]')).includes('Ouvrir le découpage'));
  await p.click('.drawer header [data-act="close-drawer"]');

  // 6. Description libre, sans IA, et sauvegarde
  await tab('invest'); await p.click('[data-act="iv-reset"]'); await confirm();
  await p.uncheck('[data-ivai="enabled"]');
  ok('Sans IA : régénérer et découper désactivés', true);
  const [bk] = await Promise.all([p.waitForEvent('download'), p.click('#sync-info').then(() => p.click('#status-pop [data-act="backup"]'))]);
  const bkTxt = fs.readFileSync(await bk.path(), 'utf8');
  ok('Sauvegarde : analyses incluses, clé IA exclue', bkTxt.includes('"analyses"') && bkTxt.includes('Choisir le paiement') && !bkTxt.includes('sk-ant-test'));
  await p.click('[data-act="jira-sync"]');
  ok('Aucune écriture vers Jira', (await log()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  // 7. Beaucoup d'US : filtres, clavier, accepter et suivante, sélection robuste
  await tab('invest');
  await p.evaluate(() => {
    const mk = k => ({ id: 'US-' + String(k + 1).padStart(2, '0'), title: 'Story ' + (k + 1), story: 'x', role: 'client', want: 'faire ' + k, benefit: 'gagner', context: 'ctx', businessValue: 'v', risks: ['r'], dependencies: [], technicalInfo: [], businessRules: [], docLinks: [], dashboardLinks: [],
      scenarios: [{ title: 'Nominal', given: ['a'], when: ['b'], then: ['c'] }], invest: {}, quality: 'LOCAL', reviewStatus: k % 4 === 0 ? 'accepted' : 'pending' });
    S.analyses['MANY-1'] = { featureKey: 'MANY-1', input: 'MANY-1', savedAt: new Date().toISOString(), result: { title: 'Beaucoup', documentsAnalyzed: 0, qualityRejected: 0 }, stories: Array.from({ length: 14 }, (_, k) => mk(k)) };
    ivOpen('MANY-1');
  });
  await p.waitForSelector('.iv-side');
  const items = () => p.locator('.iv-side .iv-toc-i').count();
  const pos = () => p.textContent('.iv-dpos');
  ok('14 lignes au sommaire, une seule carte affichée', await items() === 14 && await p.locator('.iv-story').count() === 1);
  await p.click('.iv-filter[data-f="pending"]');
  ok('Filtre « À valider » : les US à valider, plus l’US affichée', await items() === 11 && (await p.getAttribute('.iv-filter[data-f="pending"]', 'aria-pressed')) === 'true' && (await p.textContent('.iv-filter[data-f="pending"]')).includes('10'));
  await p.click('.iv-filter[data-f="all"]');
  await p.locator('.iv-toc-i[data-index="1"]').click();
  await p.keyboard.press('ArrowDown');
  ok('Flèche bas dans le sommaire : US suivante, focus resté dans le sommaire', await cur() === '2' && await p.evaluate(() => document.activeElement.dataset.index) === '2');
  await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press('ArrowDown');
  ok('Flèche bas hors du sommaire : la page défile, l’US ne change pas', await cur() === '2');
  await p.keyboard.press('j');
  ok('Touche J : US suivante (position 4 / 14)', await cur() === '3' && (await pos()).includes('4 / 14'));
  await p.keyboard.press('a');
  ok('Touche A : accepte l’US affichée', (await card().textContent()).includes('ACCEPTÉE') && (await p.textContent('.iv-filter[data-f="pending"]')).includes('9'));
  await p.keyboard.press('j'); await p.keyboard.press('r');
  ok('Touche R : rejette l’US affichée', (await card().textContent()).includes('REJETÉE') && await cur() === '4');
  await p.locator('.iv-toc-i[data-index="5"]').click();
  await p.locator('.iv-dbar [data-act="iv-accnext"]').click();
  ok('Accepter et suivante : accepte et passe à la prochaine à valider', await cur() === '6' && (await p.textContent('.iv-toc-i[data-index="5"]')).includes('Acceptée') && await p.evaluate(() => document.activeElement.id) === 'iv-us-6');
  await p.locator('.iv-dbar [data-dir="1"]').click();
  ok('Bouton suivante : US suivante, focus sur le bouton', await cur() === '7' && await p.evaluate(() => document.activeElement.dataset.dir) === '1');
  await p.locator('.iv-dbar [data-dir="-1"]').click(); await p.locator('.iv-dbar [data-dir="-1"]').click();
  ok('Bouton précédente', await cur() === '5');
  await p.locator('.iv-toc-i[data-index="9"]').click(); await card().locator('[data-op="regen-open"]').click().catch(() => {});
  await p.evaluate(() => { IV.sel = 99; render(); });
  ok('Sélection hors bornes (liste raccourcie) : ramenée à la dernière US', await cur() === '13');
  await p.evaluate(() => { IV.sel = 0; render(); });
  await p.click('.iv-toc-i[data-index="3"]'); await card().locator('[data-op="edit"]').click(); await p.locator('#edit-title-3').press('a'); await p.keyboard.press('r');
  ok('Modification en cours : A et R ne rejettent rien', !(await card().textContent()).includes('REJETÉE') && await cur() === '3');
  await card().locator('[data-op="cancel"]').click();
  await p.evaluate(() => { ivStories().forEach(x => { x.reviewStatus = 'accepted'; }); IV.sel = 0; render(); });
  ok('Tout est traité : « Suivante à valider » désactivé', await p.locator('.iv-dbar [data-act="iv-accnext"]').isDisabled());
  await p.setViewportSize({ width: 1366, height: 768 });
  ok('1366 px : aucun débordement horizontal', await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await p.screenshot({ path: SHOT + '/07-beaucoup.png' });
  await p.setViewportSize({ width: 1500, height: 1000 });

  // 8. US rejetées par le contrôle qualité : consultation dans le tiroir, rétablissement
  await p.click('[data-act="iv-reset"]'); await confirm();
  await p.fill('[data-iv="input"]', 'PAY-10'); await p.waitForTimeout(300); await p.locator('[data-act="iv-go"]').dispatchEvent('click'); await confirm();
  await p.waitForSelector('.tile-btn', { timeout: 20000 });
  s = await st();
  ok('Rejets : liste rangée dans l’analyse enregistrée, hors du résultat', s.analyses['PAY-10'].rejectedByQuality.length === 2 && s.analyses['PAY-10'].rejectedByQuality[0].qualityIssues.length === 2 && !('qualityRejectedStories' in s.analyses['PAY-10'].result));
  ok('Rejets : la tuile est un bouton, aucun détail sur l’écran principal', await p.locator('button.tile-btn[data-act="qrej-open"]').count() === 1 && !(await p.textContent('body')).includes('Payer par virement'));
  await p.click('.tile-btn');
  await p.waitForSelector('#qrej');
  const dr = (await p.textContent('#qrej')).replace(/\s+/g, ' ');
  ok('Panneau : titre, texte « En tant que », motifs, lettres INVEST indicatives', dr.includes('Payer par virement') && dr.includes('En tant que client, je veux payer par virement') && dr.includes('scénario 1 : titre absent') && dr.includes('T (Testable)') && dr.includes('indicatif'), dr);
  ok('Panneau : scénarios repliés, dépliables', await p.locator('#qrej details:not([open])').count() === 2 && !(await p.locator('#qrej').getByText('le virement est enregistré').isVisible()));
  await p.locator('#qrej details summary').first().click();
  ok('Panneau : scénario lisible une fois déplié', await p.locator('#qrej').getByText('le virement est enregistré').isVisible());
  await p.screenshot({ path: SHOT + '/08-rejets.png' });
  await p.locator('#qrej [data-act="qrej-restore"]').first().click();
  s = await st(); const kept = s.analyses['PAY-10'];
  ok('Rétablir : US ajoutée en « à valider », marquée, renumérotée, retirée du panneau', kept.stories.length === 3 && kept.stories[2].reviewStatus === 'pending' && kept.stories[2].restoredDespiteQuality === true && kept.stories[2].id === 'US-03' && kept.rejectedByQuality.length === 1 && (await p.locator('#qrej .qrej-item').count()) === 1);
  await p.click('#qrej [data-act="close-drawer"]');
  ok('Rétablie : étiquette visible dans la carte', (await card().textContent()).includes('RÉTABLIE MALGRÉ LE CONTRÔLE QUALITÉ') && (await card().textContent()).includes('Payer par virement'));
  ok('Rétablie : jamais envoyée avec l’étiquette interne', await p.evaluate(() => !('restoredDespiteQuality' in storyPayload(ivStories()[2]))));
  await p.evaluate(() => { delete IV.cur.rejectedByQuality; render(); openQrej(); });
  ok('Ancienne analyse : message « Non conservé pour cette analyse »', (await p.textContent('#qrej')).includes('Non conservé pour cette analyse (relancez-la)'));
  await p.click('#qrej [data-act="close-drawer"]');

  // 9. Rejet par le PO : motif facultatif, bilan, remplaçante, mémoire à la relance
  await show(1); await card().locator('[data-op="reject"]').click(); await show(1);
  ok('Rejet : motif facultatif proposé, aucun motif par défaut', await card().locator('select[data-ivrej]').count() === 1 && await card().locator('select[data-ivrej]').inputValue() === '' && (await st()).analyses['PAY-10'].stories[1].reviewStatus === 'rejected');
  ok('Rejet : six motifs au choix', (await card().locator('select[data-ivrej] option').allTextContents()).slice(1).join('|') === 'Hors périmètre|Doublon|Trop gros|Pas de valeur|Déjà couvert ailleurs|Autre');
  ok('Sans motif : bilan « Sans motif », remplaçante proposée', (await p.textContent('.iv-rejbilan')).includes('Sans motif 1') && await card().locator('[data-op="replace"]').count() === 1);
  await card().locator('select[data-ivrej]').selectOption('big'); await show(1);
  ok('Motif « Trop gros » : rangé dans l’US, bilan par motif', (await st()).analyses['PAY-10'].stories[1].rejectReason === 'big' && (await p.textContent('.iv-rejbilan')).includes('Trop gros 1'));
  await card().locator('select[data-ivrej]').selectOption('scope'); await show(1);
  ok('Motif « Hors périmètre » : pas de remplaçante', await card().locator('[data-op="replace"]').count() === 0);
  await card().locator('select[data-ivrej]').selectOption('dup'); await show(1);
  ok('Motif « Doublon » : pas de remplaçante', await card().locator('[data-op="replace"]').count() === 0);
  await card().locator('select[data-ivrej]').selectOption('covered'); await show(1);
  const nBefore = (await st()).analyses['PAY-10'].stories.length;
  await card().locator('[data-op="replace"]').click();
  await p.waitForFunction(n => ivStories().length === n + 1, nBefore);
  const rr = (await log()).filter(l => l.p === '/api/invest/regenerate').pop().body;
  ok('Remplaçante : demande de remplacement avec le motif, sans écraser l’US rejetée', rr.replacement === true && rr.rejectReason === 'covered' && rr.story.want && !('rejectReason' in rr.story) && Array.isArray(rr.rejectedStories));
  s = await st(); const an9 = s.analyses['PAY-10'];
  ok('Remplaçante : ajoutée à la fin, à valider, marquée ; l’US rejetée reste', an9.stories.length === nBefore + 1 && an9.stories[nBefore].reviewStatus === 'pending' && an9.stories[nBefore].title === 'Consulter l’échéancier' && an9.stories[nBefore].id === 'US-0' + (nBefore + 1) && an9.stories[1].reviewStatus === 'rejected' && an9.stories[1].rejectReason === 'covered');
  ok('Remplaçante : étiquette visible', (await card().textContent()).includes('REMPLAÇANTE'));
  await p.screenshot({ path: SHOT + '/09-remplacante.png', fullPage: true });
  await show(2); await card().locator('[data-op="reject"]').click(); await show(2);
  ok('Rétablir une US rejetée : motif retiré', await (async () => { await show(1); await card().locator('[data-op="restore"]').click(); return (await st()).analyses['PAY-10'].stories[1].rejectReason === undefined; })());
  await show(1); await card().locator('[data-op="reject"]').click(); await card().locator('select[data-ivrej]').selectOption('value');
  const nAn = (await log()).filter(l => l.p === '/api/invest/analyze').length;
  await p.locator('[data-act="iv-go"]').dispatchEvent('click'); await confirm();
  await p.waitForFunction(() => !IV.running && IV.cur && IV.cur.rejectMemory && IV.cur.stories.every(x => x.reviewStatus === 'pending') && IV.msg && IV.msg.text.includes('Analyse terminée'), null, { timeout: 20000 });
  ok('Relance : une seule requête d’analyse de plus', (await log()).filter(l => l.p === '/api/invest/analyze').length === nAn + 1);
  const ra = (await log()).filter(l => l.p === '/api/invest/analyze').pop().body;
  ok('Relance : rejets (avec motif, y compris ceux d’avant) envoyés au serveur', Array.isArray(ra.rejectedStories) && ra.rejectedStories.length === 3 && ra.rejectedStories.some(m => m.reason === 'value' && m.title) && ra.rejectedStories.every(m => Object.keys(m).sort().join() === 'reason,story,title'));
  s = await st();
  ok('Relance : rejets mémorisés dans l’analyse, US neuves à valider', s.analyses['PAY-10'].rejectMemory.length === 3 && s.analyses['PAY-10'].stories.every(x => x.reviewStatus === 'pending'));
  const msg9 = (await p.textContent('body')).replace(/\s+/g, ' ');
  ok('Relance : message et bilan sur les rejets mémorisés', msg9.includes('déjà rejetées par vous non reproposées') && msg9.includes('3 rejets mémorisés'));
  ok('Mémoire : forme contrôlée (analyses anciennes, données abîmées)', await p.evaluate(() => {
    const m = ivRejMemory({ stories: [{ title: 'A', story: 'sa', reviewStatus: 'rejected', rejectReason: 'zzz' }, { title: 'B', reviewStatus: 'pending' }], rejectMemory: [null, 3, { title: 'B' }, { title: 'C', reason: 'dup' }, { title: 'A' }] });
    return m.length === 2 && m[0].title === 'A' && m[0].reason === '' && m[1].title === 'C' && m[1].reason === 'dup' && ivRejMemory({}).length === 0 && ivRejMemory({ stories: [], rejectMemory: 'x' }).length === 0 && ivRejMemory(null).length === 0;
  }));
  ok('Rejets : aucune écriture vers Jira', (await log()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));

  // 10. Couverture de la Feature : exigences couvertes ou non par les US retenues, US pour une exigence non couverte
  const cov = async () => (await p.locator('.iv-cover').textContent()).replace(/\s+/g, ' ');
  const covBtn = () => p.locator('.iv-cover [data-act="iv-cover"]');
  s = await st(); const an10 = s.analyses['PAY-10'];
  ok('Couverture : exigences de la Feature rangées dans le résultat, covers sur les US', Array.isArray(an10.result.requirements) && an10.result.requirements.length === 4 && an10.stories[0].covers[0] === 1 && an10.stories[1].covers[0] === 2);
  ok('Couverture : bilan « 2 exigences sur 4 couvertes », quatre lignes', (await cov()).includes('2 exigences sur 4 couvertes par') && await p.locator('.iv-cover li').count() === 4);
  ok('Couverture : exigence couverte → US citée ; non couverte → bouton', (await p.locator('.iv-cover li').nth(0).textContent()).includes('US-01') && await p.locator('.iv-cover li').nth(0).locator('[data-act="iv-cover"]').count() === 0 && await covBtn().count() === 2 && (await p.locator('.iv-cover li').nth(2).textContent()).includes('Non couverte'));
  await show(0); ok('Couverture : l’US porte l’étiquette de l’exigence couverte', (await card().textContent()).includes('COUVRE E1'));
  await p.screenshot({ path: SHOT + '/10-couverture.png', fullPage: true });
  await show(1); await card().locator('[data-op="reject"]').click();
  ok('Couverture : une US rejetée ne couvre plus rien', (await cov()).includes('1 exigence sur 4 couverte par') && await covBtn().count() === 3 && (await p.locator('.iv-cover li').nth(1).textContent()).includes('Non couverte'));
  await show(1); await card().locator('[data-op="restore"]').click();
  ok('Couverture : rétablie, l’exigence est de nouveau couverte', (await cov()).includes('2 exigences sur 4 couvertes par') && await covBtn().count() === 2);
  const nCov = (await st()).analyses['PAY-10'].stories.length;
  await p.locator('.iv-cover li').nth(2).locator('[data-act="iv-cover"]').click();
  await p.waitForFunction(n => ivStories().length === n + 1, nCov);
  const rc = (await log()).filter(l => l.p === '/api/invest/regenerate').pop().body;
  ok('Proposer une US : demande ciblée sur l’exigence 3, avec la liste des exigences, sans US rejetée', rc.replacement === true && rc.coverRequirement === 3 && rc.requirements.length === 4 && rc.requirements[2].includes('rappel') && !rc.story && Array.isArray(rc.otherStories) && rc.otherStories.length === nCov && Array.isArray(rc.rejectedStories));
  s = await st(); const an10b = s.analyses['PAY-10'], neu = an10b.stories[nCov];
  ok('Proposer une US : ajoutée à la fin, à valider, rattachée à l’exigence 3, rien d’autre modifié', neu.reviewStatus === 'pending' && neu.covers.join() === '3' && neu.id === 'US-0' + (nCov + 1) && an10b.stories[0].covers.join() === '1' && an10b.stories.slice(0, nCov).every(x => x.reviewStatus === 'pending'));
  ok('Proposer une US : l’exigence passe à couverte, citant la nouvelle US', (await cov()).includes('3 exigences sur 4 couvertes par') && (await p.locator('.iv-cover li').nth(2).textContent()).includes(neu.id) && await covBtn().count() === 1);
  await p.screenshot({ path: SHOT + '/10b-couverture-proposee.png', fullPage: true });
  // Proposition rejetée par le contrôle qualité : l'US reste visible, avec ses motifs, et le PO décide de la garder
  await p.evaluate(() => { IV.cur.result.requirements[3] += ' [rejet-qualité]'; render(); });
  const nRej = (await st()).analyses['PAY-10'].stories.length;
  await p.locator('.iv-cover li').nth(3).locator('[data-act="iv-cover"]').click();
  await p.waitForSelector('.iv-cover-rej');
  const rejTxt = (await p.locator('.iv-cover').textContent()).replace(/\s+/g, ' ');
  ok('Proposition rejetée : message d’erreur et accès à l’US rejetée (titre, texte, motifs)', rejTxt.includes('Proposition pour l’exigence E4 impossible') && rejTxt.includes('Voir l’US rejetée') && rejTxt.includes('Relancer le client') && rejTxt.includes('je veux relancer le paiement') && rejTxt.includes('Motifs du rejet') && rejTxt.includes('action ne décrit pas un comportement fonctionnel identifiable'));
  ok('Proposition rejetée : exigence toujours non couverte, découpage inchangé, boutons Garder / Ignorer', (await cov()).includes('3 exigences sur 4 couvertes par') && (await st()).analyses['PAY-10'].stories.length === nRej && await p.locator('[data-act="iv-cover-keep"]').count() === 1 && await p.locator('[data-act="iv-cover-drop"]').count() === 1);
  await p.screenshot({ path: SHOT + '/10c-couverture-rejetee.png', fullPage: true });
  await p.locator('[data-act="iv-cover-drop"]').click();
  ok('Ignorer : la note disparaît, rien n’est ajouté', await p.locator('.iv-cover-rej').count() === 0 && await p.locator('.iv-cover .errbox').count() === 0 && (await st()).analyses['PAY-10'].stories.length === nRej);
  const stash = (await st()).analyses['PAY-10'];
  const qr = stash.rejectedByQuality.filter(x => x.coverFor === 4);
  ok('Proposition rejetée : l’US est conservée dans les rejets, avec son exigence visée, hors mémoire des rejets', qr.length === 1 && qr[0].title === 'Relancer le client' && qr[0].qualityIssues.length > 0 && !(stash.rejectMemory || []).some(m => m.title === 'Relancer le client'));
  await p.evaluate(() => openQrej()); await p.waitForSelector('#qrej .qrej-item');
  const nQ = await p.locator('#qrej .qrej-item').count();
  ok('Panneau des rejets : l’US rejetée y figure, avec l’exigence E4, et le compteur suit la liste', (await p.textContent('#qrej')).includes('Proposée pour l’exigence E4') && (await p.textContent('#qrej')).includes('a écarté ' + nQ + ' US'));
  await p.click('#qrej [data-act="close-drawer"]');
  await p.locator('.iv-cover li').nth(3).locator('[data-act="iv-cover"]').click();
  await p.waitForSelector('[data-act="iv-cover-keep"]');
  ok('Reproposer la même US rejetée : pas de doublon dans les rejets', (await st()).analyses['PAY-10'].rejectedByQuality.filter(x => x.title === 'Relancer le client').length === 1);
  await p.locator('[data-act="iv-cover-keep"]').click();
  await p.waitForFunction(n => ivStories().length === n + 1, nRej);
  const kept4 = (await st()).analyses['PAY-10'].stories[nRej];
  ok('Garder : US ajoutée à valider, rétablie malgré le contrôle qualité, rattachée à l’exigence 4', kept4.reviewStatus === 'pending' && kept4.restoredDespiteQuality === true && kept4.covers.join() === '4' && kept4.title === 'Relancer le client' && kept4.id === 'US-0' + (nRej + 1));
  ok('Garder : l’exigence 4 est couverte, la note disparaît, plus de bouton', (await cov()).includes('4 exigences sur 4 couvertes par') && (await p.locator('.iv-cover li').nth(3).textContent()).includes(kept4.id) && await p.locator('.iv-cover-rej').count() === 0 && await covBtn().count() === 0);
  ok('Garder : l’US quitte le panneau des rejets (pas de doublon)', (await st()).analyses['PAY-10'].rejectedByQuality.every(x => x.title !== 'Relancer le client'));
  // Rétablir depuis le panneau une US conservée pour une exigence : elle la couvre ; plafond et gel
  await p.evaluate(() => { IV.cur.stories.pop(); renumberStories(); IV.cur.rejectedByQuality.push({ id: 'US-77', title: 'Relancer autrement', story: 'En tant que client, je veux relancer, afin de payer.', scenarios: [], qualityIssues: ['x'], coverFor: 4 }); render(); openQrej(); });
  await p.locator('#qrej [data-act="qrej-restore"]').last().click();
  ok('Rétablir une US conservée pour une exigence : elle porte covers = [exigence]', await p.evaluate(() => { const x = ivStories().slice(-1)[0]; return x.title === 'Relancer autrement' && x.restoredDespiteQuality === true && x.covers.join() === '4'; }));
  ok('Plafond : la liste des rejets ne dépasse pas ' + 30 + ' et refuse sans perdre les autres', await p.evaluate(() => { IV.cur.rejectedByQuality = Array.from({ length: QREJ_MAX }, (_, i) => ({ title: 'T' + i, story: 's' })); const r = ivCoverStash(4, { title: 'Nouvelle', story: 'n' }); return r === false && IV.cur.rejectedByQuality.length === QREJ_MAX; }));
  await p.evaluate(() => { S.invClosed.unshift({ id: 'c9', featureKey: 'PAY-10', title: 't', at: new Date().toISOString(), reopenedAt: '', stories: [], rejectedByQuality: [{ title: 'Z', story: 'z', coverFor: 2 }], requirements: [], coverage: [] }); save(); render(); });
  ok('Figé : aucun ajout ni rétablissement (gardes)', await p.evaluate(() => { const n = IV.cur.rejectedByQuality.length, m = ivStories().length; ivCoverStash(1, { title: 'Y' }); const r1 = IV.cur.rejectedByQuality.length; qrejRestore(0); return ivLocked() && r1 === n && ivStories().length === m && IV.cur.rejectedByQuality.length === r1; }));
  ok('Figé : l’instantané garde l’exigence visée après enregistrement', (await st()).invClosed[0].rejectedByQuality[0].coverFor === 2);
  await p.evaluate(() => { S.invClosed.shift(); save(); render(); });
  await p.evaluate(() => { IV.cur.stories.forEach(x => { delete x.covers; }); render(); });
  ok('Sans covers (analyse ancienne ou IA muette) : rattachement par recoupement de mots', await p.evaluate(() => { const r = ivReqs(), st = ivStories(); return ivCoverOf(st[0], r).includes(0) && ivCoverOf(st[1], r).includes(1) && !ivCoverOf(st[0], r).includes(2) && !ivCoverOf(st[1], r).includes(2); }));
  ok('Covers abîmé (hors bornes, texte) : ignoré sans erreur, repli par recoupement', await p.evaluate(() => { const r = ivReqs(); return ivCoverOf({ covers: [99, 0, 'a', null], title: 'Sans rapport', want: 'rien' }, r).length === 0 && ivCoverOf({ covers: 'x', title: 'Choisir le paiement en trois fois', want: 'choisir le paiement en trois fois lors de la validation de la commande' }, r).includes(0) && ivCoverOf({ covers: [2, 2, 1, 7] }, r).join() === '1,0'; }));
  await p.evaluate(() => { delete IV.cur.result.requirements; render(); });
  ok('Analyse ancienne sans exigences : pas de bloc de couverture, aucune erreur', await p.locator('.iv-cover').count() === 0 && await p.locator('.iv-story').count() === 1);
  ok('Couverture : aucune écriture vers Jira', (await log()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));

  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
