const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, FX = S + '/fixtures', SHOT = S + '/captures/po', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
// Journal des requêtes reçues par le faux serveur (route de test /__test/log)
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 950 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  const confirm = () => p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  // Onglet : directement, ou via son menu (ouvert au survol)
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const st = () => p.evaluate(() => S);
  // Attend la fin d'une lecture du backlog (bandeau du haut ou onglet Jira)
  const synced = async go => { const t0 = await p.evaluate(() => S.lastSync || 0); await go(); await p.waitForFunction(t => !jiraBusy && (S.lastSync || 0) > t, t0, { timeout: 15000 }); };
  const syncTop = () => synced(() => p.click('header [data-act="jira-sync"]'));

  // 0. Migration d'un état v1
  await p.goto(URL0); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on');
  await p.evaluate(async () => {
    const v1 = { version: 1, items: [{ id: 'a', key: 'PAY-100', bv: 13, tc: 8, rr: 1, js: 2, objective: 'Conversion', horizon: 0 }, { id: 'b', key: '', title: 'local' },
      { id: 'c', key: 'PAY-2', bv: 8, tc: 5, rr: 3, js: 5 }],   // epic notée en Fibonacci avant les deux familles
      docs: [], settings: { jira: { site: 'https://monentreprise.atlassian.net', email: 'po@entreprise.com', project: 'PAY', fields: { bv: 'customfield_10050' } } } };
    await DB.put('state', 'main', v1);
  });
  await p.reload(); await p.waitForSelector('text=Connexion à Jira Cloud');
  let s = await st();
  ok('Migration v1 → v2 (scores et réglages repris)', s.version === 2 && s.local['PAY-100'].bv === 13 && s.settings.jira.project === 'PAY' && s.settings.jira.fields.bv === 'customfield_10050');
  ok('Démarre sur la Configuration, section Connexion, quand rien n’est synchronisé', await p.locator('#cfg-btn[aria-current="page"]').count() === 1 && await p.locator('#jira-cnx').isVisible());

  // 1. Connexion + champs + synchro
  await p.fill('#jira-token', 'bon-token');
  await p.click('[data-act="jira-login"]'); await p.waitForSelector('.okbox:has-text("Connecté à")');
  ok('Connexion Jira (session serveur)', (await p.getAttribute('#sync-info', 'title')).includes('Connecté à Jira'));
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  const F = (await st()).settings.jira.fields;
  ok('Champs reconnus : équipe, story points, WSJF (plus de date de début Jira)', !F.start && F.team === 'customfield_10001' && F.sp === 'customfield_10016' && F.ws === 'customfield_10060' && F.sprint === 'customfield_10020', JSON.stringify(F));
  ok('Tailles reconnues : « Story point estimate » (stories / tâches), « Effort » (epics / features)', F.js === 'customfield_10016' && F.jd === 'customfield_10070', JSON.stringify(F));
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="jql"]', 'project = PAY AND type != Epic ORDER BY rank');
  ok('Onglet Jira réservé au paramétrage', (await p.textContent('.panel [data-act="jira-sync"]')).includes('Enregistrer et lire le backlog') && await p.locator('#jira-result').count() === 0);
  await synced(() => p.locator('.panel [data-act="jira-sync"]').click());
  s = await st();
  ok('Parents absents de la JQL récupérés (epics)', !!s.issues['PAY-1'] && s.issues['PAY-1'].level === 2 && s.order.length === 49, String(s.order.length));
  ok('Bandeau : heure de la dernière lecture', /^Lu à \d\d:\d\d$/.test((await p.textContent('#sync-status')).trim()), await p.textContent('#sync-status'));
  ok('Première lecture : pas de comparaison', s.changes === null && await p.locator('header [data-act="changes"]').count() === 0);
  const stored = await p.evaluate(async () => { await persist(); const m = await DB.get('state', 'main'), j = await DB.get('state', 'jira'); return { mainIssues: 'issues' in m, jira: j && j.order.length }; });
  ok('Backlog Jira enregistré à part des données de l’outil', !stored.mainIssues && stored.jira === 49, JSON.stringify(stored));
  await p.fill('[data-j="jql"]', ''); await syncTop();
  s = await st();
  ok('Requête modifiée : pas de comparaison avec la lecture précédente', s.changes.queryChanged === true && (await p.textContent('#sync-status')).includes('requête Jira modifiée'));
  const i10 = s.issues['PAY-10'];
  ok('Ticket lu : échéance (pas de date de début Jira), équipe, liens, hiérarchie', !i10.start && i10.due === '2026-11-30' && i10.team === 'Alpha' && i10.blocks.includes('PAY-12') && s.issues['PAY-11'].blocks.includes('PAY-13') && s.issues['PAY-100'].parent === 'PAY-10' && s.issues['PAY-100'].sp === 1);
  ok('WSJF pré-rempli depuis Jira sans écraser vos notes', s.local['PAY-100'].bv === 13 && s.local['PAY-100'].js === 2 && s.local['PAY-101'].bv === 5 && s.local['PAY-101'].js === 2);
  ok('Taille en jours reprise d’« Effort » pour les epics / features, sans taille Fibonacci', s.local['PAY-10'].jd === 45 && s.local['PAY-12'].jd === 12.5 && s.local['PAY-1'].jd === 120 && s.local['PAY-10'].js === undefined && s.local['PAY-1'].js === undefined, JSON.stringify([s.local['PAY-10'], s.local['PAY-1']]));
  const old2 = await p.evaluate(() => ({ l: S.local['PAY-2'], s: wsjf('PAY-2'), h: (healthReport().groups.find(g => g.r.id === 'wsjf') || { items: [] }).items.find(x => x.i.key === 'PAY-2') }));
  ok('Ancienne taille Fibonacci d’une epic non convertie : epic à noter', old2.l.js === 5 && old2.l.jd === undefined && old2.s === null && old2.h && old2.h.detail === 'à noter : Taille (j)', JSON.stringify(old2));
  const log = (await readLog()).filter(l => l.p.startsWith('/jira/'));
  ok('Aucun appel en écriture vers Jira, ni token envoyé par le navigateur', log.length > 0 && log.every(l => l.m === 'GET' && !l.auth));
  await p.screenshot({ path: SHOT + '/01-jira.png', fullPage: true });

  // 2. WSJF
  await tab('wsjf');
  // Tuiles de l'onglet : tickets affichés, et notation avec sa barre
  const wTiles = await p.evaluate(() => { const g = wsjfList().flatMap(x => x.list); return { n: g.length, sc: g.filter(i => wsjf(i.key) !== null).length }; });
  const nTile = (await p.textContent('.tiles .tile:nth-child(2)')).replace(/\s+/g, ' ');
  ok('WSJF : deux tuiles, tickets affichés puis notation « n sur N » avec barre et reste à noter', await p.locator('.tiles .tile').count() === 2
    && (await p.textContent('.tiles .tile:nth-child(1) .tile-v')) === String(wTiles.n) && nTile.includes(`${wTiles.sc} sur ${wTiles.n}`) && nTile.includes(`${wTiles.n - wTiles.sc} à noter`)
    && await p.locator('.tiles .tile:nth-child(2) .home-bar').count() === 1 && await p.locator('.stats, .stat').count() === 0, nTile);
  // États vides du tableau : la raison, et le geste qui le remplit
  await p.fill('[data-filter="q"]', 'zzzqq');
  ok('WSJF : recherche sans résultat, la phrase cite la recherche et propose de l’effacer', (await p.textContent('.empty-state')).includes('« zzzqq »') && await p.locator('.empty-state [data-act="filters-clear"]').count() === 1);
  await p.click('.empty-state [data-act="filters-clear"]');
  ok('WSJF : « Effacer la recherche » rend les tickets', await p.locator('.empty-state').count() === 0 && await p.locator('#view table.grid tbody tr').count() > 1 && await p.inputValue('[data-filter="q"]') === '');
  const showDone0 = await p.evaluate(() => S.settings.wsjf.showDone);
  await p.evaluate(() => { S.settings.wsjf.showDone = false; filters.q = ordered().find(i => i.level >= 1 && i.cat === 'done').summary; render(); });
  ok('WSJF : seuls des tickets terminés correspondent, l’état vide propose de les inclure', (await p.textContent('.empty-state')).includes('terminés masqués') && await p.locator('.empty-state [data-act="wsjf-showdone"]').count() === 1);
  await p.click('.empty-state [data-act="wsjf-showdone"]');
  ok('WSJF : « Inclure les tickets terminés » les affiche', await p.evaluate(() => S.settings.wsjf.showDone === true) && await p.locator('.empty-state').count() === 0);
  await p.evaluate(v => { S.settings.wsjf.showDone = v; filters.q = ''; save(); render(); }, showDone0);
  // Couleur par type de ticket : Epics / Features violet, Stories vert, Bugs rouge, Tâches bleu
  const typeCls = await p.evaluate(() => [['Epic', 2], ['Feature', 1], ['Story', 0], ['User Story', 0], ['Bug', 0], ['Tâche', 0], ['Task', 0], ['Sous-tâche', -1], ['Enabler', 0]]
    .map(([type, level]) => typeClass({ type, level, subtask: level < 0 })).join());
  ok('Classe de couleur selon le type', typeCls === 't-big,t-big,t-story,t-story,t-bug,t-task,t-task,t-task,', typeCls);
  const badgeColors = await p.evaluate(() => ['t-big', 't-story', 't-bug', 't-task', ''].map(c => { const el = document.createElement('span'); el.className = 'type ' + c; document.body.appendChild(el); const v = getComputedStyle(el).color; el.remove(); return v; }));
  ok('Cinq couleurs de badge distinctes (dont le neutre)', new Set(badgeColors).size === 5, badgeColors.join(' | '));
  const nBadges = await p.locator('tbody .type').count();
  ok('Badges colorés dans la liste WSJF', nBadges > 0 && await p.locator('tbody .type[class*="t-"]').count() === nBadges, String(nBadges));
  const barH = await p.evaluate(() => $$('#view .toolbar').map(t => Math.round(t.getBoundingClientRect().height)));
  ok('Barres d’outils WSJF sur une seule ligne (1 500 px)', barH.every(h => h < 50), barH.join(' / ') + ' px');
  const famBtn = v => p.locator(`[data-act="wsjf-family"][data-v="${v}"]`);
  const rowsOf = () => p.locator('tbody tr:not(.grp)');
  ok('Deux familles : Epics / Features par défaut', await famBtn('big').evaluate(b => b.classList.contains('on')) && (await p.textContent('thead')).includes('Taille (j)'));
  const bigKeys = (await p.locator('tbody button.key').allTextContents()).map(x => x.trim());
  ok('Epics / Features : epics et features non terminés, sans groupes', JSON.stringify(bigKeys) === '["PAY-1","PAY-2","PAY-10","PAY-11","PAY-12","PAY-13","PAY-14"]' && await p.locator('tbody tr.grp').count() === 0, JSON.stringify(bigKeys));
  const days = k => p.locator(`[data-wsjfd][data-key="${k}"]`);
  ok('Taille en jours affichée « 45 j »', await days('PAY-10').inputValue() === '45' && (await p.locator('tr', { has: days('PAY-10') }).locator('.days').textContent()).includes('j') && await days('PAY-12').inputValue() === '12,5', await days('PAY-12').inputValue());
  ok('Valeur, urgence, risque restent en Fibonacci', await p.locator('tr', { has: days('PAY-10') }).locator('select[data-wsjf="bv"]').count() === 1 && await p.locator('tr', { has: days('PAY-10') }).locator('select[data-wsjf="js"]').count() === 0);
  ok('Epic notée en Fibonacci : à noter', (await p.locator('[data-score="PAY-2"]').textContent()).trim() === '–' && await days('PAY-2').inputValue() === '');
  await days('PAY-2').fill('45'); await days('PAY-2').press('Enter');
  ok('Taille en jours saisie : score de l’epic', (await st()).local['PAY-2'].jd === 45 && (await p.locator('[data-score="PAY-2"]').textContent()).trim() === '0,36', (await p.locator('[data-score="PAY-2"]').textContent()).trim());
  await days('PAY-11').fill('7,5'); await days('PAY-11').press('Enter');
  ok('Demi-journées acceptées (virgule)', (await st()).local['PAY-11'].jd === 7.5 && await days('PAY-11').inputValue() === '7,5');
  await days('PAY-11').fill('-3'); await days('PAY-11').press('Enter');
  ok('Taille en jours négative refusée', (await st()).local['PAY-11'].jd === 7.5 && await days('PAY-11').inputValue() === '7,5' && (await p.textContent('#toast')).includes('nombre positif'));
  await p.locator('tr', { has: days('PAY-13') }).locator('select[data-wsjf="bv"]').selectOption('20');
  await days('PAY-13').fill('1'); await days('PAY-13').press('Enter');
  ok('Couleurs relatives à la famille (0,36 n’est pas « faible » parmi les epics)', await p.locator('[data-score="PAY-13"] .sc-high').count() === 1 && await p.locator('[data-score="PAY-2"] .sc-mid').count() === 1);
  await p.screenshot({ path: SHOT + '/02-wsjf-epics.png' });
  await famBtn('work').click();
  const nRows = await rowsOf().count();
  ok('Stories / Tâches : tickets non terminés, sans sous-tâches', nRows === 25 && (await st()).settings.wsjf.family === 'work', nRows + ' lignes');
  const grps = await p.locator('tbody tr.grp').evaluateAll(l => l.map(x => x.dataset.grp));
  ok('Stories groupées par parent, dans l’ordre Jira des parents, « Sans parent » en dernier', JSON.stringify(grps) === '["PAY-10","PAY-11","PAY-12","PAY-13","PAY-14",""]' && (await p.locator('tbody tr.grp').last().textContent()).includes('Sans parent'), JSON.stringify(grps));
  await p.locator('tr', { has: p.locator('button.key', { hasText: /^PAY-104$/ }) }).locator('select[data-wsjf="tc"]').selectOption('20');
  await p.locator('tr', { has: p.locator('button.key', { hasText: /^PAY-104$/ }) }).locator('select[data-wsjf="rr"]').selectOption('8');
  // Story point estimate de Jira : 8 ; ramené à 1 dans Prism
  await p.locator('tr', { has: p.locator('button.key', { hasText: /^PAY-104$/ }) }).locator('select[data-wsjf="js"]').selectOption('1');
  const sc104 = (await p.locator('[data-score="PAY-104"]').first().textContent()).trim();
  ok('Score calculé (13+20+8)/1 = 41', sc104 === '41,0', sc104);
  const wr = (await p.locator('[data-wrank="PAY-104"]').textContent()).trim();
  ok('Rang WSJF et écart avec Jira, dans le groupe du parent', wr.startsWith('1') && /^1\s*1$/.test(wr) && await p.locator('[data-wrank="PAY-104"] .delta.up svg.ico').count() === 1 && (await p.locator('tr', { has: p.locator('[data-wrank="PAY-104"]') }).locator('td').first().textContent()).trim() === '2', wr);
  await p.click('[data-act="wsjf-sort"][data-v="wsjf"]');
  const grpW = await p.locator('tbody tr.grp').evaluateAll(l => l.map(x => x.dataset.grp));
  ok('Ordre WSJF : groupes selon le WSJF du parent, puis dans le groupe', grpW[0] === 'PAY-13' && grpW[grpW.length - 1] === '' && (await p.locator('tbody tr[data-grp="PAY-10"]:not(.grp)').first().locator('button.key').textContent()).trim() === 'PAY-104', JSON.stringify(grpW));
  await p.screenshot({ path: SHOT + '/02-wsjf.png' });
  const [csv] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="wsjf-csv"]')]);
  const csvTxt = fs.readFileSync(await csv.path(), 'utf8');
  ok('Export CSV (BOM, ;, rang WSJF, parent)', csvTxt.charCodeAt(0) === 0xfeff && csvTxt.split('\r\n')[0].endsWith(';Parent') && csvTxt.split('\r\n')[1].startsWith('1;') && csvTxt.includes('PAY-104;Bug') && csvTxt.includes('41,0'), csvTxt.split('\r\n')[1]);
  await p.uncheck('[data-wtype="Bug"]');
  ok('Filtre par type', !(await p.locator('tbody').textContent()).includes('PAY-104'));
  await p.check('[data-wtype="Bug"]');

  // 2 bis. Envoi des notes WSJF vers Jira : aperçu, confirmation, bilan (l'ordre du backlog n'est jamais touché)
  const wsjfLog = async () => (await readLog()).filter(l => l.p === '/api/jira/wsjf');
  // Serveur lancé avant la mise à jour : la route n'existe pas encore (404 « Route inconnue »)
  let calls404 = 0;
  await p.route('**/api/jira/wsjf', r => { calls404++; return r.fulfill({ status: 404, contentType: 'application/json', body: '{"ok":false,"error":"Route inconnue"}' }); });
  await p.click('[data-act="wsjf-push"]');
  await p.locator('.modal-back button', { hasText: 'Écrire dans Jira' }).click();
  await p.waitForSelector('.modal header:has-text("Envoi vers Jira terminé")', { timeout: 15000 });
  const bilan404 = await p.locator('.modal').last().textContent();
  ok('Serveur à redémarrer : un seul essai et consigne claire', calls404 === 1 && bilan404.includes('relancez « Lancer-Prism.cmd »') && !bilan404.includes('Route inconnue'), `${calls404} appel(s) — ${bilan404}`);
  await p.locator('.modal-back button', { hasText: 'Fermer' }).click();
  await p.unroute('**/api/jira/wsjf');
  await p.click('[data-act="wsjf-push"]');
  await p.waitForSelector('#wsjf-reread');   // aperçu après la relecture des tickets dans Jira
  const preview = await p.locator('.modal').last().textContent();
  const nPreview = await p.locator('.modal').last().locator('tbody tr').count();
  ok('Aperçu avant envoi : seulement ce qui diffère de Jira', preview.includes('Score WSJF : — → 41') && preview.includes('Valeur métier : 8 → 13') && preview.includes('l’ordre du backlog n’est pas modifié'), preview.slice(0, 300));
  ok('Aperçu : chaque taille nommée par son champ Jira', preview.includes('Story point estimate : 1 → 2') && preview.includes('Story point estimate : 8 → 1') && preview.includes('Effort : — → 45') && preview.includes('Effort : — → 7,5') && preview.includes('estimation de l’équipe') && !preview.includes('Taille :'), preview.slice(0, 400));
  ok('Rien n’est écrit avant confirmation', (await wsjfLog()).length === 0);
  await p.locator('.modal-back button', { hasText: 'Écrire dans Jira' }).click();
  await p.waitForSelector('.modal header:has-text("Envoi vers Jira terminé")', { timeout: 15000 });
  const sent = (await wsjfLog()).flatMap(l => l.body.updates), u104 = sent.find(u => u.key === 'PAY-104'), u100 = sent.find(u => u.key === 'PAY-100');
  ok('Envoi par lots : un ticket par ligne de l’aperçu', (await wsjfLog()).length === Math.ceil(nPreview / 10) && sent.length === nPreview, `${(await wsjfLog()).length} lot(s), ${sent.length}/${nPreview}`);
  const u2 = sent.find(u => u.key === 'PAY-2');
  ok('Valeurs envoyées : champs associés et score calculé', JSON.stringify(u104 && u104.fields) === '{"customfield_10016":1,"customfield_10060":41}' && JSON.stringify(u100 && u100.fields) === '{"customfield_10050":13,"customfield_10016":2,"customfield_10060":11}', JSON.stringify([u104, u100]));
  ok('Epic : taille dans « Effort », jamais dans les story points', JSON.stringify(u2 && u2.fields) === '{"customfield_10050":8,"customfield_10070":45,"customfield_10060":0.36}', JSON.stringify(u2));
  const bilan = await p.locator('.modal').last().textContent();
  ok('Bilan : tickets mis à jour et refus de Jira expliqué', bilan.includes(`${nPreview - 1} tickets mis à jour`) && bilan.includes('PAY-101') && bilan.includes('écran approprié'), bilan);
  await p.locator('.modal-back button', { hasText: 'Fermer' }).click();
  await p.click('[data-act="wsjf-push"]'); await p.waitForSelector('#wsjf-reread');
  const again = p.locator('.modal').last().locator('tbody tr');
  ok('Après l’envoi, seul le ticket refusé reste à envoyer', await again.count() === 1 && (await again.textContent()).includes('PAY-101'));
  await p.locator('.modal-back button', { hasText: 'Annuler' }).click();

  // 2 ter. Famille d'un type de ticket réglable dans l'onglet Jira (par défaut : selon le niveau)
  await tab('jira'); await p.click('#cfg-nav [data-to="jira-fam"]');
  const famSel = p.locator('select[data-famtype="Bug"]');
  ok('Famille par type : défaut selon le niveau', await famSel.inputValue() === '' && (await famSel.locator('option[value=""]').textContent()).includes('Stories / Tâches'));
  await famSel.selectOption('big');
  ok('Type déplacé vers Epics / Features', (await st()).settings.wsjf.famTypes.Bug === 'big');
  await p.locator('#jira-fam').screenshot({ path: SHOT + '/02-familles.png' });
  await tab('wsjf');
  ok('Les bugs passent dans la famille Epics / Features', await rowsOf().filter({ has: p.locator('button.key', { hasText: /^PAY-104$/ }) }).count() === 0);
  await famBtn('big').click();
  ok('Bug noté en jours parmi les epics / features', await days('PAY-104').count() === 1 && (await p.locator('[data-score="PAY-104"]').textContent()).trim() === '–');
  await tab('jira'); await p.click('#cfg-nav [data-to="jira-fam"]'); await p.locator('select[data-famtype="Bug"]').selectOption('');
  ok('Retour à la famille par défaut', !(await st()).settings.wsjf.famTypes.Bug);
  await tab('wsjf'); await famBtn('work').click();

  // 3. Roadmap chronologique. Le début d'une barre n'est jamais lu dans Jira : il se place sur la roadmap. Ici, le PO a
  // déjà placé le début de PAY-10, PAY-11 et PAY-12 ; leur fin vient de l'échéance Jira (PAY-12 n'en a pas : repère)
  await p.evaluate(() => { [['PAY-10', '2026-09-01'], ['PAY-11', '2026-11-01'], ['PAY-12', '2026-10-15']].forEach(([k, d]) => { L(k).start = d; }); save(); });
  await tab('roadmap');
  await p.waitForSelector('#tl-scroll');
  const bars = await p.locator('.bar[data-bar]').count();
  s = await st();
  ok('Frise : epics (dates déduites des features) + features datés', bars === 8, bars + ' barres');
  ok('Repère « Aujourd’hui »', await p.locator('.today').count() === 1);
  const und = await p.locator('[data-act="tl-place"]').count();
  ok('Éléments sans dates listés', und === 2, und + ' (PAY-14, PAY-16)');
  const deps = await p.locator('svg.deps > path').count();
  ok('Dépendances Jira dessinées', deps === 2, deps + ' flèches');
  const red = await p.locator('svg.deps path[stroke="var(--danger)"]').count();
  ok('Conflit de dates en rouge (PAY-12 démarre avant la fin de PAY-10)', red >= 1);
  // Échéance Jira sans début placé (PAY-13 : échéance 28/02/2027) : repère ◆ à l'échéance, sans barre ni durée inventée
  let d13 = await p.evaluate(() => itemDates(iss('PAY-13')));
  const pt13 = p.locator('.bar.pt[data-bar="PAY-13"]');
  ok('Échéance sans début : repère à la date d’échéance, pas de barre de 4 semaines', d13.pt && d13.ptAt === 'e' && d13.s === '2027-02-28' && d13.e === '2027-02-28'
    && await pt13.count() === 1 && (await pt13.getAttribute('title')).includes('tirez vers la gauche'), JSON.stringify(d13));
  const d3 = await p.evaluate(() => itemDates(iss('PAY-3')));
  ok('Epic dont la seule Feature datée n’a qu’une échéance : repère aussi (pas de barre d’un jour)', d3.rollup && d3.pt && d3.e === '2026-08-31' && await p.locator('.bar.pt[data-bar="PAY-3"]').count() === 1, JSON.stringify(d3));
  await p.evaluate(() => openDrawer('PAY-13'));
  ok('Détail : début vide, fin = échéance Jira, explication', await p.inputValue('.drawer [data-ld="start"]') === '' && await p.inputValue('.drawer [data-ld="end"]') === '2027-02-28'
    && (await p.textContent('.drawer')).includes('Pas de début : saisissez-le ici') && !(await p.textContent('.drawer')).includes('Dates issues de Jira'));
  await p.click('.drawer header [data-act="close-drawer"]');
  // Tirer le repère vers la gauche : le début est placé, la fin reste l'échéance Jira (non figée dans Prism)
  const bp = await pt13.boundingBox(), ppd = await p.evaluate(() => lastModel.ppd);
  await p.mouse.move(bp.x + bp.width / 2, bp.y + bp.height / 2); await p.mouse.down();
  await p.mouse.move(bp.x + bp.width / 2 - 30 * ppd, bp.y + bp.height / 2, { steps: 6 }); await p.mouse.up();
  s = await st(); d13 = await p.evaluate(() => itemDates(iss('PAY-13')));
  ok('Repère tiré vers la gauche : début placé, fin = échéance Jira non figée', !!s.local['PAY-13'].start && s.local['PAY-13'].start < '2027-02-28' && !s.local['PAY-13'].end
    && !d13.pt && d13.e === '2027-02-28' && await p.locator('.bar[data-bar="PAY-13"]:not(.pt)').count() === 1, JSON.stringify([s.local['PAY-13'], d13]));
  await p.evaluate(() => { delete L('PAY-13').start; save(); render(); });
  const pct = await p.locator('.tl-left .r', { hasText: 'PAY-10' }).locator('.pct').textContent();
  ok('Avancement calculé (3/5 = 60 %)', pct.trim() === '60 %', pct);
  await p.screenshot({ path: SHOT + '/03-roadmap.png' });
  // Barre d'outils : vue, affichage, actions ; menus « Affichage ▾ », « Exporter ▾ » et jalons (▾ à côté de « + Jalon »)
  const rmM = n => p.locator(`details.rm-menu[data-menu="${n}"]`);
  const isOpen = n => rmM(n).evaluate(d => d.open);
  const rmMenu = async n => { if (!await isOpen(n)) await rmM(n).locator('summary').click(); };
  const rows = await p.evaluate(() => $$('#view .rm-tb').map(tb => [...tb.children].filter(c => c.offsetParent && !c.classList.contains('grow')).map(c => Math.round(c.getBoundingClientRect().top + c.offsetHeight / 2))));
  ok('Barre de la roadmap : deux rangées, aucune ne passe à la ligne à 1 500 px', rows.length === 2 && rows.every(r => r.length > 2 && Math.max(...r) - Math.min(...r) <= 4), JSON.stringify(rows));
  const tb1 = await p.locator('.rm-tb').first().textContent();
  ok('Rangée du haut (en-tête) : actions (+ Jalon, Releases, Classement, Exporter) et aide', await p.locator('.page-head .rm-tb [data-rm="title"]').count() === 1 && ['+ Jalon', 'Releases', 'Classement', 'Exporter', 'Comment ça marche ?'].every(t => tb1.includes(t)), tb1.replace(/\s+/g, ' '));
  const tb2 = await p.locator('.rm-tb').nth(1).textContent();
  ok('Rangée d’affichage : vue (Chronologie, Maintenant / Ensuite / Plus tard)', ['Chronologie', 'Maintenant / Ensuite / Plus tard'].every(t => tb2.includes(t)), tb2.replace(/\s+/g, ' '));
  ok('Rangée d’affichage : échelle, regroupement, menu « Affichage »', await p.locator('.rm-tb').nth(1).locator('[data-act="rm-set"][data-k="scale"]').count() === 3
    && await p.locator('.rm-tb').nth(1).locator('[data-rmsel="group"]').isVisible() && await rmM('display').locator('summary').isVisible());
  ok('Menus fermés au départ : export, impression, versions, période, options et types repliés', !await p.locator('[data-act="rm-export"]').isVisible() && !await p.locator('[data-act="rm-print"]').isVisible()
    && !await p.locator('[data-act="ms-versions"]').isVisible() && !await p.locator('[data-rmsel="from"]').isVisible() && !await p.locator('[data-rmopt="simple"]').isVisible() && !await p.locator('[data-rmtype="Epic"]').isVisible());
  await rmMenu('export');
  ok('« Exporter ▾ » : export HTML et impression', await p.locator('[data-act="rm-export"]').isVisible() && await p.locator('[data-act="rm-print"]').isVisible()
    && (await rmM('export').locator('.rm-pop').textContent()).includes('Exporter en HTML') && (await rmM('export').locator('.rm-pop').textContent()).includes('Imprimer / PDF'));
  await p.keyboard.press('Escape');
  ok('Échap ferme le menu', !await isOpen('export') && await p.locator('.drawer').count() === 0);
  await rmMenu('display');
  ok('« Affichage ▾ » : période, dépendances, terminés, vue parties prenantes, types', await p.locator('[data-rmsel="from"]').isVisible() && await p.locator('[data-rmsel="to"]').isVisible()
    && await p.locator('[data-rmopt="deps"]').isVisible() && await p.locator('[data-rmopt="showDone"]').isVisible() && await p.locator('[data-rmopt="simple"]').isVisible() && await p.locator('[data-rmtype="Story"]').isVisible());
  await rmMenu('export');
  ok('Un seul menu ouvert à la fois', await isOpen('export') && !await isOpen('display'));
  await rmMenu('display');
  await p.check('[data-rmtype="Story"]');
  ok('Menu « Affichage » ouvert après un réglage (la page est redessinée)', await isOpen('display') && (await st()).settings.roadmap.types.includes('Story'));
  ok('« Affichage » : nombre de réglages modifiés sur le bouton', (await rmM('display').locator('summary .rm-n').textContent()) === '1');
  await p.uncheck('[data-rmtype="Story"]');
  ok('Réglages revenus à ceux par défaut : plus de nombre', await rmM('display').locator('summary .rm-n').count() === 0);
  await p.mouse.click(700, 900);
  ok('Clic à côté : menu fermé', !await isOpen('display'));
  await rmMenu('ms');
  ok('Menu des jalons : « Versions Jira → jalons »', await p.locator('[data-act="ms-versions"]').isVisible() && await p.locator('[data-act="ms-new"]').isVisible());
  await p.keyboard.press('Escape');
  // Aide : phrase d'accroche courte et « Comment ça marche ? »
  const und0 = (await p.locator('#rm-undated .sub').textContent()).replace(/\s+/g, ' ').trim();
  ok('« Sans dates » : une phrase d’accroche courte', und0.length <= 110 && !(await p.textContent('#view')).includes('Ni date de début ni échéance'), und0);
  ok('En-tête : accroche courte sur les barres', (await p.locator('.page-head-sub').textContent()).includes('Glissez ou étirez une barre'));
  await p.click('.rm-tb [data-act="rm-help"]');
  await p.waitForSelector('#rm-help');
  const helpTabs = (await p.locator('#rm-help [role="tab"]').allTextContents()).map(x => x.trim());
  ok('Aide de la roadmap : sommaire complet', ['Les deux vues', 'Déplacer et étirer', 'Dates Jira et dates Prism', 'Barres estimées', 'Sans dates', 'Releases et jalons', 'Dépendances', 'Regroupements', 'Vue parties prenantes', 'Prévision de release', 'Export et impression', 'Erreurs courantes'].every(t => helpTabs.includes(t)), helpTabs.join(' | '));
  ok('Aide de la roadmap : titre et première section', (await p.textContent('.modal header')).includes('Roadmap') && await p.locator('#rm-help [role="tab"][aria-selected="true"]').textContent() === helpTabs[0]);
  await p.click('#rm-help [role="tab"]:has-text("Barres estimées")');
  ok('Aide : section « Barres estimées »', (await p.locator('#rm-help [role="tabpanel"]:not([hidden])').textContent()).includes('hachur'));
  await p.click('.modal-back button:has-text("Fermer")');
  await p.click('#rm-undated [data-act="rm-help"]');
  ok('« ? » de « Sans dates » : aide ouverte sur sa section', (await p.locator('#rm-help [role="tab"][aria-selected="true"]').textContent()).trim() === 'Sans dates');
  await p.click('.modal-back button:has-text("Fermer")');
  // Titres de la colonne de gauche : infobulle avec le titre complet, clé jamais coupée
  const left = await p.evaluate(() => $$('.tl-left .r button.link').map(b => { const k = b.querySelector('.key'), l = b.querySelector('.lbl'); return { title: b.title, key: k.textContent, keyCut: k.scrollWidth > k.clientWidth + 1 || k.getBoundingClientRect().width + 0.5 < k.scrollWidth, lbl: l.textContent, lblTitle: l.title }; }));
  ok('Frise : titre complet en infobulle sur chaque ligne', left.length >= 8 && left.every(r => r.title.includes(r.lbl) && r.title.includes(r.key) && r.lblTitle === r.lbl), JSON.stringify(left.slice(0, 2)));
  ok('Frise : clé lisible en entier', left.every(r => !r.keyCut), JSON.stringify(left.filter(r => r.keyCut)));
  const cut = left.find(r => r.lbl === 'Paiement QR code');
  ok('Titre coupé (« Paiement QR co… ») : complet au survol', !!cut && cut.title === 'PAY-10 · Paiement QR code', JSON.stringify(cut));
  await p.screenshot({ path: SHOT + '/03d-roadmap-barre.png', clip: { x: 0, y: 60, width: 1500, height: 180 } });
  await rmMenu('display'); await p.screenshot({ path: SHOT + '/03e-roadmap-affichage.png', clip: { x: 0, y: 60, width: 1500, height: 520 } }); await p.keyboard.press('Escape');
  await rmMenu('export'); await p.screenshot({ path: SHOT + '/03f-roadmap-exporter.png', clip: { x: 0, y: 60, width: 1500, height: 260 } }); await p.keyboard.press('Escape');
  await p.click('.rm-tb [data-act="rm-help"]'); await p.waitForSelector('#rm-help'); await p.screenshot({ path: SHOT + '/03g-roadmap-aide.png' }); await p.click('.modal-back button:has-text("Fermer")');
  for (const w of [1000, 700]) {
    await p.setViewportSize({ width: w, height: 950 });
    const ov = await p.evaluate(() => { const r = $$('#view .rm-tb > *').map(c => c.getBoundingClientRect()); const sec = $('#view .panel').getBoundingClientRect(); return { out: r.filter(x => x.right > sec.right + 1 || x.left < sec.left - 1).length, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }; });
    ok(`Barre de la roadmap à ${w} px : passage à la ligne propre, rien ne déborde`, ov.out === 0 && ov.sw <= ov.cw, JSON.stringify(ov));
    if (w === 700) await p.screenshot({ path: SHOT + '/03h-roadmap-barre-etroite.png', clip: { x: 0, y: 60, width: 700, height: 300 } });
  }
  // La frise est redessinée 150 ms après un redimensionnement (app.js) : attendre qu'elle ait sa nouvelle largeur avant de
  // mesurer ou de glisser, sinon ce rendu remplace l'élément (boundingBox() nul, barre perdue en plein glisser)
  const tlResize = async w => { await p.setViewportSize({ width: w, height: 950 }); await p.waitForFunction(() => { const sc = $('#tl-scroll'); return sc && Math.abs(sc.clientWidth - tlAvail) <= 1; }); };
  await tlResize(1500);
  // déplacement d'une barre (la frise s'étire pour remplir son cadre : pixels par jour lus dans le modèle)
  const ppdW = await p.evaluate(() => lastModel.ppd);
  const bar = p.locator('.bar[data-bar="PAY-11"]');
  const bb = await bar.boundingBox();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.mouse.down();
  await p.mouse.move(bb.x + bb.width / 2 + 30 * ppdW, bb.y + bb.height / 2, { steps: 6 }); await p.mouse.up();
  s = await st();
  ok('Déplacer une barre (≈ +30 jours)', s.local['PAY-11'] && s.local['PAY-11'].start === '2026-12-01' && s.local['PAY-11'].end === '2027-03-02', JSON.stringify(s.local['PAY-11']));
  const bar2 = p.locator('.bar[data-bar="PAY-11"] .h.r'); const bb2 = await bar2.boundingBox();
  await p.mouse.move(bb2.x + 3, bb2.y + 5); await p.mouse.down(); await p.mouse.move(bb2.x + 3 - 10 * ppdW, bb2.y + 5, { steps: 4 }); await p.mouse.up();
  s = await st();
  ok('Étirer la fin d’une barre (−10 jours)', s.local['PAY-11'].start === '2026-12-01' && s.local['PAY-11'].end === '2027-02-20', JSON.stringify(s.local['PAY-11']));
  // clic sur barre = tiroir
  await p.locator('.bar[data-bar="PAY-15"]').click({ force: true });
  await p.waitForSelector('.drawer');
  ok('Clic sur une barre ouvre le détail', (await p.textContent('.drawer header')).includes('PAY-15'));
  ok('Détail d’une feature : taille en jours', await p.locator('.drawer [data-wsjfd]').count() === 1 && await p.locator('.drawer select[data-wsjf="js"]').count() === 0 && await p.locator('.drawer select[data-wsjf="bv"]').count() === 1);
  await p.click('.drawer header [data-act="close-drawer"]');
  // placer les non datés
  await p.locator('[data-act="tl-place"]').first().click();
  ok('Placer un élément sans dates', await p.locator('[data-act="tl-place"]').count() === 1);
  // jalons
  await rmMenu('ms'); await p.click('[data-act="ms-versions"]');
  ok('Versions Jira → jalons', (await st()).milestones.length === 2);
  await p.click('[data-act="ms-new"]');
  await p.fill('#ms-date', '2027-01-12'); await p.fill('#ms-label', 'PI Planning PI 7'); await p.selectOption('#ms-kind', 'PI Planning');
  await p.click('.modal button:has-text("Enregistrer")');
  ok('Jalon ajouté et affiché', await p.locator('.ms', { hasText: 'PI Planning PI 7' }).count() === 1);
  // Jalons rapprochés et proches d'aujourd'hui : étiquettes sur plusieurs lignes, sans chevauchement
  await p.evaluate(() => { const t = todayS(); [0, 2, 4].forEach((d, n) => S.milestones.push({ id: 'proche' + n, date: addDays(t, d), label: ['Démo sprint 12', 'Release 2.3 candidate', 'Comité de pilotage'][n], kind: 'Autre' })); render(); });
  const boxes = await p.evaluate(() => [...$$('.tl-canvas .ms'), $('.tl-canvas .today span')].filter(Boolean).map(e => { const r = e.getBoundingClientRect(); return { t: e.textContent, l: r.left, r: r.right, top: r.top, b: r.bottom }; }));
  const overlaps = [];
  boxes.forEach((a, n) => boxes.slice(n + 1).forEach(b => { if (a.l < b.r && b.l < a.r && a.top < b.b && b.top < a.b) overlaps.push(a.t + ' / ' + b.t); }));
  ok('Jalons rapprochés et « Aujourd’hui » : aucune étiquette ne se chevauche', boxes.length >= 5 && overlaps.length === 0, overlaps.join(' ; ') || String(boxes.length));
  const lanes = await p.evaluate(() => { const ms = $$('.tl-canvas .ms').map(e => e.getBoundingClientRect().bottom), bar = $('.tl-canvas .bar'); return { msBottom: Math.max(...ms), barTop: bar ? bar.getBoundingClientRect().top : 9999, left: $$('.tl-left .r')[1].getBoundingClientRect().bottom, firstRow: $$('.tl-left .r')[2].getBoundingClientRect().top }; });
  ok('Les barres restent sous les jalons, colonne de gauche alignée', lanes.msBottom <= lanes.barTop && Math.abs(lanes.left - lanes.firstRow) < 1.5, JSON.stringify(lanes));
  await p.screenshot({ path: SHOT + '/03c-jalons-proches.png', clip: { x: 0, y: 230, width: 1500, height: 300 } });
  await p.evaluate(() => { S.milestones = S.milestones.filter(m => !m.id.startsWith('proche')); render(); });
  // regroupements et échelles
  await p.selectOption('[data-rmsel="group"]', 'team');
  const groups = await p.locator('.tl-left .r.g').allTextContents();
  ok('Regroupement par équipe', groups.join('|').includes('Alpha') && groups.join('|').includes('Gamma'), groups.join(' | '));
  await p.click('[data-act="rm-set"][data-k="scale"][data-v="quarter"]');
  ok('Échelle trimestres', (await p.locator('.seg2').first().textContent()).startsWith('T'));
  await p.goto(URL0); await tab('settings');
  await p.fill('[data-pi="start"]', '2026-09-07'); await p.locator('[data-pi="start"]').blur();
  await p.fill('[data-pi="first"]', '5'); await p.locator('[data-pi="first"]').blur();
  await tab('roadmap'); await p.click('[data-act="rm-set"][data-k="scale"][data-v="pi"]');
  const pis = await p.locator('.seg1').allTextContents();
  ok('Échelle PI (cadence réglée : PI 5 au 07/09/2026)', pis.includes('PI 5') && pis.includes('PI 6'), pis.join(' '));
  await p.click('[data-act="rm-set"][data-k="scale"][data-v="month"]');
  await p.selectOption('[data-rmsel="group"]', 'parent');
  await rmMenu('display'); await p.check('[data-rmopt="simple"]'); await p.keyboard.press('Escape');
  ok('Vue parties prenantes : clés masquées', !(await p.locator('.tl-left').textContent()).includes('PAY-10'));
  await p.screenshot({ path: SHOT + '/04-roadmap-pp.png' });
  await rmMenu('export');
  const [ex] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="rm-export"]')]);
  ok('Exporter en HTML : menu refermé', !await isOpen('export'));
  const html = fs.readFileSync(await ex.path(), 'utf8'); fs.writeFileSync(SHOT + '/roadmap.html', html);
  ok('Export HTML de la frise (autonome, sans interaction)', html.includes('class="bar') && html.includes('Paiement QR code') && !html.includes('data-bar=') && !html.includes('lib/'));
  await rmMenu('export');
  const [pop] = await Promise.all([ctx.waitForEvent('page'), p.click('[data-act="rm-print"]')]);
  const popCsp = []; pop.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) popCsp.push(m.text()); });
  await pop.waitForLoadState(); await pop.waitForFunction(() => document.documentElement.style.getPropertyValue('--fit') !== '', null, { timeout: 5000 }).catch(() => {});
  ok('Imprimer / PDF', (await pop.title()) === 'Roadmap produit');
  ok('Imprimer / PDF : page ajustée à la largeur, sans script bloqué par la CSP', await pop.evaluate(() => document.documentElement.style.getPropertyValue('--fit') !== '' && !document.querySelector('script')) && !popCsp.length, popCsp.join(' | '));
  await pop.close();
  await rmMenu('display'); await p.uncheck('[data-rmopt="simple"]'); await p.keyboard.press('Escape');
  // vue colonnes
  await p.click('[data-act="rm-set"][data-k="view"][data-v="board"]');
  ok('Vue Maintenant / Ensuite : ni échelle ni période, menu « Affichage » et aide présents', await p.locator('[data-act="rm-set"][data-k="scale"]').count() === 0 && await p.locator('[data-rmsel="from"]').count() === 0
    && await rmM('display').count() === 1 && await p.locator('[data-rmopt="simple"]').count() === 1 && (await p.locator('.page-head-sub').textContent()).includes('Glissez les cartes entre les colonnes'));
  await p.click('.rm-tb [data-act="rm-help"]');
  ok('Aide depuis la vue en colonnes : ouverte sur « Les deux vues »', (await p.locator('#rm-help [role="tab"][aria-selected="true"]').textContent()).trim() === 'Les deux vues');
  await p.click('.modal-back button:has-text("Fermer")');
  await p.locator('[data-col="pool"] [data-card="PAY-13"]').dragTo(p.locator('.board [data-col="1"]'));
  ok('Vue Maintenant / Ensuite : glisser une carte', (await st()).local['PAY-13'].horizon === 1);
  // Défilement pendant le glisser : la carte la plus basse, déposée en haut d'une autre colonne, cachée sous le bandeau
  await p.setViewportSize({ width: 1500, height: 450 });
  const lowC = await p.evaluate(() => {
    const cs = [...document.querySelectorAll('.board [data-card]')].sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top);
    const col = cs[0].closest('[data-col]').dataset.col;
    return { key: cs[0].dataset.card, to: col === 'pool' ? '0' : 'pool' };
  });
  const destC = `.board [data-col="${lowC.to}"] h3`;
  await p.evaluate(k => { window.scrollTo(0, document.documentElement.scrollHeight); document.querySelector(`[data-card="${k}"]`).scrollIntoView({ block: 'nearest' }); }, lowC.key);
  const headC = await p.evaluate(() => document.querySelector('header.top').getBoundingClientRect().bottom);
  const yB = await p.evaluate(() => scrollY), hidC = await p.locator(destC).evaluate((h, top) => h.getBoundingClientRect().bottom < top, headC);
  const ccb = await p.locator(`[data-card="${lowC.key}"]`).boundingBox();
  await p.mouse.move(ccb.x + 20, ccb.y + 10); await p.mouse.down();
  await p.mouse.move(ccb.x + 25, ccb.y + 15);
  for (let i = 0; i < 60 && await p.evaluate(() => scrollY) > 0; i++) { await p.mouse.move(ccb.x + 20 + i % 2, headC + 8); await p.waitForTimeout(40); }
  const yT = await p.evaluate(() => scrollY);
  ok('Maintenant / Ensuite : glisser près du bord haut fait défiler la page', yB > 150 && hidC && yT < yB - 150, `${yB} → ${yT}, cible cachée : ${hidC}`);
  const dcb = await p.locator(destC).boundingBox();
  await p.mouse.move(dcb.x + dcb.width / 2, dcb.y + dcb.height / 2); await p.waitForTimeout(40);
  await p.mouse.move(dcb.x + dcb.width / 2 + 1, dcb.y + dcb.height / 2); await p.mouse.up();
  const hz = (await st()).local[lowC.key]?.horizon;
  ok('Maintenant / Ensuite : dépôt en haut après défilement', lowC.to === 'pool' ? hz === null || hz === undefined : hz === 0, lowC.key + ' → ' + lowC.to + ' : ' + hz);
  await p.screenshot({ path: SHOT + '/04d-roadmap-colonnes-defilement.png' });
  await p.setViewportSize({ width: 1500, height: 950 });
  await p.click('[data-act="rm-set"][data-k="view"][data-v="timeline"]');

  // 3 bis. Classement à côté de la frise : epics ou stories, ordre Jira ou WSJF, sans quitter l'onglet
  const rank = '#rm-rank', rankRows = () => p.locator(`${rank} tbody tr`);
  const rankKeys = async () => (await p.locator(`${rank} tbody button.key`).allTextContents()).map(x => x.trim());
  ok('Classement masqué par défaut', await p.locator(rank).count() === 0 && await p.locator('[data-act="rm-rank"]').count() === 1);
  const order0 = JSON.stringify((await st()).order);
  await p.click('[data-act="rm-rank"]');
  await p.waitForSelector(rank);
  const lvls = (await p.locator(`${rank} [data-act="rm-rank-set"][data-k="level"]`).allTextContents()).map(x => x.trim());
  ok('Niveaux proposés d’après la hiérarchie détectée', lvls.join('|') === 'Epic|Feature|Story / Bug', lvls.join(' | '));
  ok('Niveau par défaut : le plus haut (epics non terminés, ordre Jira)', JSON.stringify(await rankKeys()) === '["PAY-1","PAY-2"]', JSON.stringify(await rankKeys()));
  const pay1 = (await rankRows().filter({ hasText: 'PAY-1' }).first().textContent()).replace(/\s+/g, ' ');
  ok('Classement : statut, dates de la roadmap et avancement', pay1.includes('En cours') && pay1.includes('01/09/26') && pay1.includes('20 %'), pay1);
  const tlBox = await p.locator('.tl-wrap').boundingBox(), rkBox = await p.locator(rank).boundingBox();
  ok('À 1 500 px : panneau à côté de la frise', rkBox.x >= tlBox.x + tlBox.width - 1 && rkBox.y < tlBox.y + tlBox.height && rkBox.x + rkBox.width <= 1500, JSON.stringify([tlBox, rkBox]));
  await p.check(`${rank} [data-rmrank="showDone"]`);
  ok('Inclure les tickets terminés', JSON.stringify(await rankKeys()) === '["PAY-1","PAY-2","PAY-3"]', JSON.stringify(await rankKeys()));
  await p.uncheck(`${rank} [data-rmrank="showDone"]`);
  await p.click(`${rank} [data-act="rm-rank-set"][data-k="level"][data-v="0"]`);
  ok('Niveau Stories : stories et bugs non terminés, groupés par parent', await p.locator(`${rank} tbody tr:not(.grp)`).count() === 25 && await p.locator(`${rank} tbody tr.grp`).count() === 6, await rankRows().count() + ' lignes');
  const rkRow = k => p.locator(`${rank} tbody tr:not(.grp)`, { has: p.locator('button.key', { hasText: new RegExp(`^${k}$`) }) });
  ok('Classement : badge et liseré de la couleur du type', await rkRow('PAY-104').locator('.type.t-bug').count() === 1 && await rkRow('PAY-103').locator('.type.t-story').count() === 1
    && await rkRow('PAY-104').getAttribute('data-tc') === 't-bug' && await rkRow('PAY-103').getAttribute('data-tc') === 't-story'
    && await rkRow('PAY-104').locator('td').first().evaluate(td => getComputedStyle(td).boxShadow) !== 'none');
  await p.click(`${rank} [data-act="rm-rank-set"][data-k="sort"][data-v="wsjf"]`);
  const grpKeys = async g => (await p.locator(`${rank} tbody tr[data-grp="${g}"]:not(.grp) button.key`).allTextContents()).map(x => x.trim());
  const first = (await p.locator(`${rank} tbody tr[data-grp="PAY-10"]:not(.grp)`).first().textContent()).replace(/\s+/g, ' ');
  ok('Ordre WSJF : même classement que l’onglet WSJF (groupe du parent, score et écart avec Jira)', (await grpKeys('PAY-10'))[0] === 'PAY-104' && first.includes('41,0') && await p.locator(`${rank} tbody tr[data-grp="PAY-10"]:not(.grp)`).first().locator('.delta.up svg.ico').count() === 1 && await p.locator(`${rank} tbody tr.grp`).first().getAttribute('data-grp') === 'PAY-13', first);
  await p.locator(`${rank} button.key`, { hasText: /^PAY-200$/ }).click();
  await p.waitForSelector('.drawer');
  ok('Clic sur une clé du classement : détail du ticket', (await p.textContent('.drawer header')).includes('PAY-200'));
  await p.selectOption('.drawer select[data-wsjf="bv"]', '20'); await p.selectOption('.drawer select[data-wsjf="js"]', '1');
  ok('Note WSJF modifiée dans le détail : classement mis à jour', (await grpKeys(''))[0] === 'PAY-200' && (await p.locator(`${rank} [data-score="PAY-200"]`).textContent()).trim() === '20,0', JSON.stringify(await grpKeys('')));
  await p.selectOption('.drawer select[data-wsjf="bv"]', ''); await p.selectOption('.drawer select[data-wsjf="js"]', '');
  await p.click('.drawer header [data-act="close-drawer"]');
  ok('Ordre du backlog Jira inchangé', JSON.stringify((await st()).order) === order0);
  await p.evaluate(() => window.scrollTo(0, 0)); await p.screenshot({ path: SHOT + '/03b-roadmap-classement.png' });
  await p.reload(); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on'); await p.evaluate(() => go('roadmap')); await p.waitForSelector(rank);
  const rk = (await st()).settings.roadmap.rank;
  ok('Panneau et choix mémorisés', rk.show === true && rk.level === 0 && rk.sort === 'wsjf' && (await grpKeys('PAY-10'))[0] === 'PAY-104', JSON.stringify(rk));
  await rmMenu('export');
  const [ex2] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="rm-export"]')]);
  const html2 = fs.readFileSync(await ex2.path(), 'utf8');
  ok('Export HTML de la roadmap sans le classement', html2.includes('class="bar') && !html2.includes('id="rm-rank"') && !html2.includes('data-act="rm-rank'));
  await p.click('[data-act="rm-set"][data-k="view"][data-v="board"]');
  ok('Classement aussi à côté de la vue Maintenant / Ensuite', await p.locator(`.rm-split ${rank}`).count() === 1 && await p.locator('.rm-split .board').count() === 1);
  await p.click('[data-act="rm-set"][data-k="view"][data-v="timeline"]');
  await tlResize(1000);
  const tlN = await p.locator('.tl-wrap').boundingBox(), rkN = await p.locator(rank).boundingBox();
  ok('Écran étroit : classement sous la frise', rkN.y >= tlN.y + tlN.height - 1 && rkN.x + rkN.width <= 1000, JSON.stringify([tlN, rkN]));
  await tlResize(1500);
  await p.click('[data-act="rm-rank"]');
  ok('Masquer le classement', await p.locator(rank).count() === 0 && (await st()).settings.roadmap.rank.show === false);

  // 4. Story map
  await tab('storymap');
  await p.waitForSelector('table.sm');
  const acts = await p.locator('.sm-act').count(), steps = await p.locator('.sm-step:not(.none)').count();
  // PAY-3 et ses Features PAY-15, PAY-16 sont terminées : hors de la grille, dans le bandeau « Sans release » (smterminee)
  ok('Story map 3 niveaux : 2 epics en cours + orphelines, 5 features (terminées à part)', acts === 3 && steps === 5
    && await p.locator('.sm-fin-rel [data-smitem="PAY-15"]').count() === 1, `${acts} activités, ${steps} étapes`);
  ok('Sous-tâches exclues', !(await p.textContent('table.sm')).includes('Sous-tâche technique'));
  await p.click('[data-act="sm-versions"]');
  s = await st();
  ok('Releases depuis versions R1 / R2', s.slices.some(x => x.name === 'R1') && s.slices.some(x => x.name === 'R2') && s.local['PAY-100'].slice === s.slices.find(x => x.name === 'R1').id);
  const mvp = s.slices.find(x => x.name === 'MVP').id;
  await p.setViewportSize({ width: 1500, height: 2200 });
  const mvpLane = p.locator('tbody.sm-lane', { has: p.locator(`[data-lane="${mvp}"]`) });
  ok('Story map : release sans story, bande basse et invitation à glisser', await mvpLane.evaluate(t => t.classList.contains('sm-lane-empty'))
    && (await mvpLane.locator('.lane-meta').textContent()).includes('glissez des stories ici') && (await mvpLane.locator('td.cell').first().boundingBox()).height < 40);
  const card = p.locator('[data-story="PAY-104"]'); const ci = await card.getAttribute('data-ci');
  await card.dragTo(p.locator(`[data-cell="${ci}"][data-lane="${mvp}"]`));
  ok('Story map : la release qui reçoit une story n’est plus une bande vide', !(await mvpLane.evaluate(t => t.classList.contains('sm-lane-empty'))));
  ok('Glisser une story dans la release MVP', (await st()).local['PAY-104'].slice === mvp, JSON.stringify((await st()).local['PAY-104']) + ' ci=' + ci + ' mvp=' + mvp);
  const other = await p.locator('[data-story="PAY-110"]').getAttribute('data-ci');
  await p.locator('[data-story="PAY-110"]').dragTo(p.locator(`[data-cell="${ci}"][data-lane="${mvp}"]`));
  ok('Changement de feature refusé (géré dans Jira)', ci !== other && (await st()).local['PAY-110'].slice !== mvp);
  await p.screenshot({ path: SHOT + '/05-storymap.png' });
  await p.setViewportSize({ width: 1500, height: 950 });
  await p.click('[data-act="sm-slices"]');
  await p.click('#sl-add');
  ok('Gérer les releases : ajout', (await p.locator('#sl-list .slice-row').count()) === (await st()).slices.length);
  await p.locator('.modal footer button', { hasText: 'Fermer' }).click();
  await p.selectOption('[data-smsel="filter"]', 'PAY-2');
  ok('Filtre par activité', await p.locator('.sm-act').count() === 1);
  await p.selectOption('[data-smsel="filter"]', '');
  const [smx] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="sm-export"]')]);
  const smHtml = fs.readFileSync(await smx.path(), 'utf8'); fs.writeFileSync(SHOT + '/storymap.html', smHtml);
  ok('Export HTML de la story map', smHtml.includes('table class="sm"') && smHtml.includes('Déclarer un litige') && !smHtml.includes('data-story='));
  // Story map : 2 ou 3 niveaux, étapes propres à Prism quand Jira n'a pas de niveau intermédiaire
  await p.click('[data-act="sm-levels"][data-v="2"]');
  ok('Story map 2 niveaux : epics → stories, sans étapes', (await st()).settings.storymap.levels === 2 && await p.locator('.sm-step:not(.none)').count() === 0
    && await p.locator('.sm-act').count() === 3 && await p.locator('[data-cell][data-akey="PAY-1"] [data-story="PAY-104"]').count() === 1);
  await p.click('[data-act="sm-levels"][data-v="3"]');
  ok('Retour à 3 niveaux : features en étapes', await p.locator('.sm-step:not(.none)').count() === 5 && await p.locator('[data-act="sm-steps"]').count() === 0);
  await p.click('.panel details summary');
  await p.selectOption('[data-smtypes="step"]', []);
  ok('3 niveaux sans niveau Jira intermédiaire : étapes Prism', await p.locator('.hint', { hasText: 'étapes sont propres à Prism' }).count() === 1
    && await p.locator('[data-act="sm-steps"]').count() === 2 && await p.locator('.sm-step.none', { hasText: 'Sans étape' }).count() === 2);
  await p.click('[data-act="sm-steps"][data-key="PAY-1"]');
  await p.click('#st-add'); await p.click('#st-add');
  await p.locator('#st-list input').first().fill('Choisir');
  await p.locator('.modal footer button', { hasText: 'Fermer' }).click();
  s = await st();
  const [st1, st2] = s.smSteps['PAY-1'] || [];
  ok('Étapes Prism créées et nommées', s.smSteps['PAY-1'].length === 2 && st1.name === 'Choisir' && st2.name === 'Étape 2'
    && await p.locator('.sm-step:not(.none)', { hasText: 'Choisir' }).count() === 1);
  const lane104 = await p.locator('[data-story="PAY-104"]').evaluate(c => c.closest('[data-cell]').dataset.lane);
  await p.locator('[data-story="PAY-104"]').dragTo(p.locator(`[data-cell][data-akey="PAY-1"][data-lstep="${st1.id}"][data-lane="${lane104}"]`));
  s = await st();
  ok('Glisser une story dans une étape Prism', s.local['PAY-104'].step === st1.id && await p.locator(`[data-cell][data-lstep="${st1.id}"] [data-story="PAY-104"]`).count() === 1, JSON.stringify(s.local['PAY-104']));
  await p.screenshot({ path: SHOT + '/05b-storymap-etapes.png' });
  const pay2 = p.locator('[data-cell][data-akey="PAY-2"] [data-story]').first(), k2 = await pay2.getAttribute('data-story');
  await pay2.dragTo(p.locator(`[data-cell][data-akey="PAY-1"][data-lstep="${st1.id}"][data-lane="${lane104}"]`));
  ok('Changement d’activité refusé (géré dans Jira)', !(await st()).local[k2] || (await st()).local[k2].step === undefined);
  const [smx2] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="sm-export"]')]);
  const smHtml2 = fs.readFileSync(await smx2.path(), 'utf8');
  ok('Export HTML avec les étapes Prism', smHtml2.includes('Choisir') && !smHtml2.includes('data-act="sm-steps"'));
  await p.click('[data-act="sm-steps"][data-key="PAY-1"]');
  await p.locator('#st-list .slice-row').first().locator('[data-st="del"]').click();
  await p.locator('.modal footer button', { hasText: 'Fermer' }).click();
  s = await st();
  ok('Étape supprimée : ses stories retournent dans « Sans étape »', s.smSteps['PAY-1'].length === 1 && s.local['PAY-104'].step === undefined);
  await p.click('.panel details summary'); await p.click('[data-act="sm-auto"]');
  ok('Détection automatique : 3 niveaux Jira', (await st()).settings.storymap.levels === null && await p.locator('.sm-step:not(.none)').count() === 5);
  // Défilement automatique pendant le glisser : une carte tout en bas de la page, déposée dans la première tranche, hors de la vue.
  // Vrai glisser-déposer HTML5 de Chromium (souris de Playwright) ; le pointeur reste près du bord haut, sous le bandeau collant.
  await p.setViewportSize({ width: 1500, height: 600 });
  await p.evaluate(() => { $('#toast').innerHTML = ''; });   // toast d'erreur précédent : il couvrirait la cellule cible
  const lane1 = (await st()).slices[0].id;
  const low = await p.evaluate(lane => {
    const cs = [...document.querySelectorAll('[data-story]')].filter(c => c.closest('[data-cell]').dataset.lane !== lane);
    cs.sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top);
    return { key: cs[0].dataset.story, ci: cs[0].dataset.ci };
  }, lane1);
  const dest = `[data-cell="${low.ci}"][data-lane="${lane1}"]`;
  await p.evaluate(k => { window.scrollTo(0, document.documentElement.scrollHeight); document.querySelector(`[data-story="${k}"]`).scrollIntoView({ block: 'nearest', inline: 'center' }); }, low.key);
  const headB = await p.evaluate(() => document.querySelector('header.top').getBoundingClientRect().bottom);
  const yBottom = await p.evaluate(() => scrollY), hidden = await p.locator(dest).evaluate((td, h) => td.getBoundingClientRect().bottom < h, headB);
  const cb = await p.locator(`[data-story="${low.key}"]`).boundingBox();
  await p.mouse.move(cb.x + 20, cb.y + 10); await p.mouse.down();
  await p.mouse.move(cb.x + 25, cb.y + 15);
  // Chromium envoie dragover en continu pendant un vrai glisser ; ici, à chaque déplacement de la souris de Playwright
  for (let i = 0; i < 60 && await p.evaluate(() => scrollY) > 0; i++) { await p.mouse.move(cb.x + 20 + i % 2, headB + 8); await p.waitForTimeout(40); }
  const yTop = await p.evaluate(() => scrollY);
  ok('Glisser près du bord haut : la page défile vers le haut', yBottom > 300 && hidden && yTop < yBottom - 300, `${yBottom} → ${yTop}, cible cachée : ${hidden}`);
  const db = await p.locator(dest).boundingBox();
  await p.mouse.move(db.x + db.width / 2, db.y + Math.min(db.height / 2, 20)); await p.waitForTimeout(40);
  await p.mouse.move(db.x + db.width / 2 + 1, db.y + Math.min(db.height / 2, 20)); await p.mouse.up();
  ok('Dépôt tout en haut après défilement', (await st()).local[low.key]?.slice === lane1, low.key + ' ' + JSON.stringify((await st()).local[low.key]));
  const yAfter = await p.evaluate(() => scrollY); await p.waitForTimeout(200);
  ok('Défilement arrêté après le dépôt', await p.evaluate(() => scrollY) === yAfter);
  await p.screenshot({ path: SHOT + '/05c-storymap-defilement.png' });
  // Bord gauche de la story map, qui défile horizontalement : elle revient vers les premières activités (fenêtre étroite :
  // sans les Epics / Features terminées, la story map tient en largeur dans 1500 px)
  await p.setViewportSize({ width: 1000, height: 600 });
  const sl0 = await p.evaluate(k => { const c = document.querySelector(`[data-story="${k}"]`); c.scrollIntoView({ block: 'center', inline: 'center' }); return document.querySelector('.sm-scroll').scrollLeft; }, low.key);
  const cb2 = await p.locator(`[data-story="${low.key}"]`).boundingBox(), smb = await p.locator('.sm-scroll').boundingBox();
  await p.mouse.move(cb2.x + 20, cb2.y + 10); await p.mouse.down(); await p.mouse.move(cb2.x + 25, cb2.y + 15);
  for (let i = 0; i < 30 && await p.evaluate(() => document.querySelector('.sm-scroll').scrollLeft) > 0; i++) { await p.mouse.move(smb.x + 6 + i % 2, cb2.y + 10); await p.waitForTimeout(40); }
  const sl1 = await p.evaluate(() => document.querySelector('.sm-scroll').scrollLeft);
  await p.keyboard.press('Escape'); await p.mouse.up();
  ok('Glisser près du bord gauche : la story map défile horizontalement', sl0 > 100 && sl1 < sl0 - 100, `${sl0} → ${sl1}`);
  await p.setViewportSize({ width: 1500, height: 950 });

  // 5. Tiroir : dépendance locale, notes, dates
  await tab('roadmap');
  await p.locator('.tl-left button', { hasText: 'Déclarer un litige' }).click();
  await p.selectOption('#dep-add', 'PAY-12'); await p.click('[data-act="dep-add"]');
  ok('Dépendance ajoutée dans l’outil', (await st()).local['PAY-13'].deps.includes('PAY-12'));
  await p.fill('[data-lf="notes"]', 'À valider avec le métier');
  await p.fill('[data-ld="start"]', '2026-12-01'); await p.locator('[data-ld="start"]').dispatchEvent('change');
  s = await st();
  ok('Notes et dates modifiables dans le détail', s.local['PAY-13'].notes === 'À valider avec le métier' && s.local['PAY-13'].start === '2026-12-01');
  ok('Début saisi dans le détail : la fin reste l’échéance Jira (non figée)', !s.local['PAY-13'].end && await p.inputValue('.drawer [data-ld="end"]') === '2027-02-28');
  await p.screenshot({ path: SHOT + '/06-drawer.png' });
  await p.click('.drawer header [data-act="close-drawer"]');
  ok('Flèche pointillée pour la dépendance de l’outil', await p.locator('svg.deps path[stroke-dasharray]').count() >= 1);
  // Rechargement aussitôt après une frappe : l'enregistrement IndexedDB est abandonné avec la page
  await p.locator('.tl-left button', { hasText: 'Déclarer un litige' }).click();
  await p.fill('[data-lf="notes"]', 'Dernière frappe gardée');
  await p.reload(); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on');
  ok('Frappe gardée malgré un rechargement immédiat', (await st()).local['PAY-13'].notes === 'Dernière frappe gardée', (await st()).local['PAY-13'].notes);
  // Un état en attente plus ancien que la base (autre onglet fermé avant) ne l'écrase pas ; l'état repris ci-dessus est
  // enregistré une fois connu l'onglet qui a la main (300 ms au plus, stockage.js : tabLockInit)
  await p.waitForFunction(() => !TAB.starting && localStorage.getItem('opo-pending') === null, null, { timeout: 5000 });
  await p.evaluate(() => localStorage.setItem('opo-pending', JSON.stringify({ at: 1, user: Object.assign({}, S, { local: {} }) })));
  await p.reload(); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on');
  ok('État en attente périmé ignoré', (await st()).local['PAY-13'].notes === 'Dernière frappe gardée' && await p.evaluate(() => localStorage.getItem('opo-pending')) === null);

  // 6. Documents
  await tab('docs');
  await p.setInputFiles('#file-docs', [FX + '/specs.docx', FX + '/maquette.png']);
  await p.waitForFunction(() => S.docs.length === 2);
  await p.locator('tr', { hasText: 'specs.docx' }).locator('[data-doclink]').fill('pay-10');
  await p.locator('tr', { hasText: 'specs.docx' }).locator('[data-doclink]').dispatchEvent('change');
  ok('Document rattaché à un ticket Jira', (await st()).docs.find(d => d.name === 'specs.docx').key === 'PAY-10');
  const libsBefore = await p.evaluate(() => typeof mammoth === 'undefined' && typeof XLSX === 'undefined');
  await p.locator('[data-act="doc-preview"]', { hasText: 'specs.docx' }).click();
  await p.waitForSelector('.modal p');
  ok('Bibliothèques d’aperçu chargées à la demande', libsBefore && await p.evaluate(() => typeof mammoth === 'object' && typeof XLSX === 'undefined'));
  ok('Aperçu Word', (await p.textContent('.modal')).includes('En tant que client connecté'));
  await p.locator('.modal footer button').click();
  await tab('roadmap'); await p.locator('.tl-left button', { hasText: 'Paiement QR code' }).click();
  ok('Document visible dans le détail du ticket', (await p.textContent('.drawer')).includes('specs.docx'));
  await p.click('.drawer header [data-act="close-drawer"]');

  // 7. Re-synchro conserve les données locales
  await tab('wsjf'); await syncTop();
  s = await st();
  // Jalons R1 et R2 (versions Jira) repris par les releases R1 et R2 créées depuis les versions : reste « PI Planning PI 7 »
  ok('Re-synchronisation : vos données locales sont conservées', s.local['PAY-104'].tc === 20 && s.local['PAY-11'].start === '2026-12-01' && s.milestones.map(m => m.label).join() === 'PI Planning PI 7'
    && s.slices.some(x => x.name === 'R1'), JSON.stringify([s.local['PAY-104'], s.local['PAY-11'], s.milestones]));
  ok('Re-synchronisation sans changement dans Jira', (await p.textContent('#sync-status')).includes('aucun changement'));

  // 7 bis. Changements depuis la lecture précédente
  const mock = v => fetch(URL0 + '__test/jira', { method: 'POST', body: JSON.stringify({ variant: v }) });
  await mock('modifie');
  await syncTop();
  const c = (await st()).changes;
  ok('Changements détectés : nouveaux, terminés, modifiés, sortis', JSON.stringify(c.added) === '["PAY-400"]' && JSON.stringify(c.done) === '["PAY-106"]'
    && c.changed.map(x => x.key).join() === 'PAY-103,PAY-107,PAY-108' && c.removed.map(x => x.key).join() === 'PAY-202', JSON.stringify(c));
  const w107 = (c.changed.find(x => x.key === 'PAY-107') || { what: [] }).what.map(x => `${x.f}:${x.from}>${x.to}`).join();
  ok('Détail d’un changement (statut, estimation, entrée dans le sprint)', w107 === 'status:À faire>En cours,sp:3>13,sprint:>Sprint 12', w107);
  ok('Champ Sprint nouvellement associé : pas de faux changements', await p.evaluate(() => {
    const a = { key: 'X-1', summary: 's', status: 'À faire', cat: 'new', parent: '', fixVersions: [], sp: null };
    return diffBacklog({ 'X-1': a }, { 'X-1': { ...a, sprint: 'Sprint 12' } }).changed.length === 0; }));
  ok('Bandeau : nombre de changements', (await p.textContent('header [data-act="changes"]')).includes('6 changements'));
  const topH = await p.evaluate(() => $('header.top').getBoundingClientRect().height);
  ok('Bandeau sur une seule ligne (1 500 px)', topH < 70, topH + ' px');
  // Menus du bandeau : survol, choix, fermeture ; clic et Échap pour le clavier ou le tactile
  const menu = g => p.locator(`nav.tabs .tab-group[data-group="${g}"] .tab-menu`);
  ok('Menus fermés par défaut', !(await menu('backlog').isVisible()) && !(await menu('discovery').isVisible()));
  await p.hover('nav.tabs .tab-group[data-group="backlog"]');
  ok('Survol : le menu « Backlog » s’ouvre', await menu('backlog').isVisible()
    && (await menu('backlog').textContent()).replace(/\s+/g, ' ').includes('Priorisation WSJF Découpage INVEST Refinement'));
  await p.screenshot({ path: SHOT + '/00-menu.png', clip: { x: 0, y: 0, width: 1500, height: 260 } });
  await p.click('nav.tabs button[data-tab="wsjf"]');
  ok('Choix dans le menu : onglet affiché et menu refermé', await p.locator('nav.tabs button.on[data-tab="wsjf"]').count() === 1 && !(await menu('backlog').isVisible())
    && (await p.textContent('nav.tabs .tab-group.on .tab-group-btn')).includes('WSJF'));
  await p.mouse.move(5, 600);
  await p.click('nav.tabs .tab-group[data-group="discovery"] .tab-group-btn');
  ok('Clic : le menu « Discovery » s’ouvre', await menu('discovery').isVisible());
  await p.mouse.move(5, 600); await p.keyboard.press('Escape');
  ok('Échap referme le menu', !(await menu('discovery').isVisible()));
  await tab('wsjf');
  await p.locator('header.top').screenshot({ path: SHOT + '/00-bandeau.png' });
  const rowOf = k => p.locator('tbody tr', { has: p.locator('button.key', { hasText: new RegExp(`^${k}$`) }) });
  ok('Repères dans la liste WSJF : nouveau, modifié', (await rowOf('PAY-400').textContent()).includes('nouveau') && (await rowOf('PAY-107').textContent()).includes('modifié') && !(await rowOf('PAY-104').textContent()).includes('modifié'));
  await p.click('#sync-info'); await p.click('header [data-act="changes"]');   // dans le panneau de l'indicateur d'état
  const panel = await p.textContent('#changes');
  ok('Panneau des changements', ['Nouveaux (1)', 'Terminés (1)', 'Modifiés (3)', 'Sortis du backlog (1)', 'Payer en plusieurs fois', 'Story orpheline 3', 'Parent : PAY-11 → PAY-12', 'Version : R2 → R1'].every(t => panel.includes(t)), panel.replace(/\s+/g, ' ').slice(0, 400));
  await p.screenshot({ path: SHOT + '/10-changements.png', fullPage: true });
  const scope = async v => { await p.click(`#changes [data-act="chg-scope"][data-v="${v}"]`); return p.textContent('#changes'); };
  const inSprint = await scope('sprint'), inBacklog = await scope('backlog');
  const keys = t => ['PAY-103', 'PAY-106', 'PAY-107', 'PAY-108', 'PAY-202', 'PAY-400'].filter(k => t.includes(k)).join();
  ok('Changements du sprint actif', keys(inSprint) === 'PAY-103,PAY-107,PAY-400' && inSprint.includes('Sprint actif (3)'), keys(inSprint));
  await scope('sprint');
  const sum = (await p.textContent('#changes .sprint-sum') || '').replace(/\s+/g, ' ');
  await p.locator('#changes').screenshot({ path: SHOT + '/16-changements-bilan-sprint.png' });
  await scope('backlog');
  ok('Bilan du sprint réservé au périmètre « Sprint actif »', await p.locator('#changes .sprint-sum').count() === 0);
  ok('Sprint actif : tickets du sprint, terminés, ajoutés en cours de sprint', sum.includes('Sprint 12 : 7 tickets dans le sprint, dont 3 terminés')
    && sum.includes('Ajoutés en cours de sprint (depuis la lecture précédente) : PAY-107, PAY-400') && !sum.includes('Retirés'), sum);
  ok('Changements du backlog général (sprints clos ou futurs compris)', keys(inBacklog) === 'PAY-106,PAY-108,PAY-202' && inBacklog.includes('Backlog général (3)'), keys(inBacklog));
  ok('Périmètre choisi mémorisé', (await st()).settings.changes.scope === 'backlog');
  const all = await scope('all');
  await p.locator('#changes').screenshot({ path: SHOT + '/11-changements-sprint.png' });
  ok('Tous : nom du sprint à côté du ticket', keys(all) === 'PAY-103,PAY-106,PAY-107,PAY-108,PAY-202,PAY-400' && all.includes('Sprint 12'));
  await p.locator('#changes [data-act="open"][data-key="PAY-107"]').click();
  ok('Un ticket modifié s’ouvre dans le tiroir, avec retour aux changements', (await p.textContent('.drawer')).includes('PAY-107') && await p.locator('.drawer [data-act="changes"]').count() === 1);
  await p.click('.drawer [data-act="changes"]');
  ok('Retour à la liste des changements', await p.locator('#changes').count() === 1);
  await p.click('.drawer header [data-act="close-drawer"]');
  await mock('base'); await syncTop();

  // 7 bis bis. Santé du backlog : tickets à corriger, regroupés par règle (aucune écriture vers Jira)
  await mock('sante'); await syncTop();
  s = await st();
  ok('Date de création lue dans Jira', /^\d{4}-\d{2}-\d{2}$/.test(s.issues['PAY-201'].created || '') && s.issues['PAY-201'].created < s.issues['PAY-200'].created, s.issues['PAY-201'].created);
  const badge = () => p.textContent('#health-badge').then(t => +(t.match(/\d+/) || [-1])[0]);
  const nBadge = await badge();
  ok('Bandeau : pastille de santé avec un compteur', nBadge > 0 && (await p.getAttribute('#health-badge', 'title')).includes('Santé du backlog'), String(nBadge));
  await p.click('#health-badge');
  await p.waitForSelector('#health');
  const hGroup = async r => (await p.locator(`#health [data-rule="${r}"] [data-act="open"]`).evaluateAll(l => l.map(x => x.dataset.key))).sort().join();
  ok('Sans parent : stories orphelines (epics exclus)', await hGroup('orphan') === 'PAY-200,PAY-201,PAY-202', await hGroup('orphan'));
  ok('Sans estimation (story points)', await hGroup('estimate') === 'PAY-200,PAY-201,PAY-202', await hGroup('estimate'));
  const hW = await hGroup('wsjf');
  ok('WSJF non noté (tickets terminés exclus)', hW.includes('PAY-107') && !hW.includes('PAY-104') && !hW.includes('PAY-100'), hW);
  ok('Bloqué par un ticket encore ouvert', await hGroup('blocked') === 'PAY-12,PAY-13' && (await p.textContent('#health [data-rule="blocked"]')).includes('PAY-10'), await hGroup('blocked'));
  ok('Parent terminé avec des enfants ouverts', await hGroup('parentDone') === 'PAY-15', await hGroup('parentDone'));
  ok('Enfants tous terminés, parent ouvert', await hGroup('kidsDone') === 'PAY-14', await hGroup('kidsDone'));
  ok('Fin d’une Feature après celle de son epic', await hGroup('dates') === 'PAY-11' && (await p.textContent('#health [data-rule="dates"]')).includes('31/12/2026'), await hGroup('dates'));
  ok('Version dont la date est passée, ticket non terminé', (await hGroup('version')).split(',').includes('PAY-105') && (await p.textContent('#health [data-rule="version"]')).includes('R0'), await hGroup('version'));
  ok('Ticket ancien (plus de 90 jours)', await hGroup('old') === 'PAY-201', await hGroup('old'));
  // Ancien format texte : date de début reprise (startDate) ; ni fin ni date de clôture dans la chaîne
  ok('Historique des sprints lu, avec leur identifiant (objets et ancien format texte)', JSON.stringify(s.issues['PAY-106'].sprints) === JSON.stringify([{ name: 'Sprint 10', state: 'closed', start: '2026-01-01', id: 10 }, { name: 'Sprint 11', state: 'closed', start: '2026-01-01', id: 11 }, { name: 'Sprint 12', state: 'active', start: '2026-01-01', id: 12 }])
    && s.issues['PAY-106'].sprint === 'Sprint 12', JSON.stringify(s.issues['PAY-106'].sprints));
  ok('Reportés de sprint en sprint (2 sprints clos ou plus, terminés exclus)', await hGroup('carried') === 'PAY-105,PAY-106'
    && (await p.textContent('#health [data-rule="carried"] summary')).includes('Reportés (2 sprints ou plus)')
    && (await p.textContent('#health [data-rule="carried"]')).includes('3 sprints terminés sans être fini : Sprint 9, Sprint 10, Sprint 11'), await hGroup('carried'));
  const hKeys = await p.locator('#health [data-act="open"]').evaluateAll(l => new Set(l.map(x => x.dataset.key)).size);
  ok('Compteur du bandeau = tickets distincts à corriger', hKeys === nBadge, `${hKeys} / ${nBadge}`);
  await p.screenshot({ path: SHOT + '/12-sante.png' });
  await p.locator('#health [data-rule="old"] [data-act="open"][data-key="PAY-201"]').click();
  ok('Un ticket s’ouvre dans le tiroir, avec retour à la santé du backlog', (await p.textContent('.drawer header')).includes('PAY-201') && await p.locator('.drawer header [data-act="health"]').count() === 1);
  await p.click('.drawer header [data-act="health"]');
  ok('Retour au panneau de santé', await p.locator('#health').count() === 1);
  await p.locator('#health [data-rule="carried"] [data-act="open"][data-key="PAY-105"]').click();
  const dr105 = (await p.textContent('.drawer')).replace(/\s+/g, ' ');
  ok('Tiroir : historique des sprints et pastille « reporté »', dr105.includes('Sprint 9 (terminé), Sprint 10 (terminé), Sprint 11 (terminé), Sprint 12 (en cours)') && dr105.includes('3 sprints')
    && (await p.textContent('.drawer .chip.carried')).trim() === '3 sprints' && await p.locator('.drawer .chip.carried svg.ico[aria-hidden="true"]').count() === 1, dr105.slice(0, 600));
  await p.locator('.drawer .body').screenshot({ path: SHOT + '/14-tiroir-sprints.png' });
  await p.click('.drawer header [data-act="health"]');
  await p.click('.drawer header [data-act="close-drawer"]');
  // Réglages : règles activées une à une, ancienneté réglable
  await tab('settings');
  await p.click('#cfg-nav [data-to="set-sante-du-backlog"]'); await p.uncheck('[data-hrule="wsjf"]');
  s = await st();
  ok('Règle désactivée dans Réglages', s.settings.health.off.includes('wsjf') && await badge() < nBadge, `${await badge()} / ${nBadge}`);
  await p.fill('[data-hdays]', '365'); await p.locator('[data-hdays]').blur();
  ok('Ancienneté réglable', (await st()).settings.health.oldDays === 365);
  await p.fill('[data-hsprints]', '3'); await p.locator('[data-hsprints]').blur();
  ok('Seuil des reportés réglable', (await st()).settings.health.sprints === 3 && await p.evaluate(() => healthReport().groups.find(g => g.r.id === 'carried').items.map(x => x.i.key).join()) === 'PAY-105');
  await p.locator('.panel', { has: p.locator('h2', { hasText: 'Santé du backlog' }) }).screenshot({ path: SHOT + '/13-sante-reglages.png' });
  await p.click('#health-badge'); await p.waitForSelector('#health');
  ok('Règles désactivées ou sans ticket absentes du panneau', await p.locator('#health [data-rule="wsjf"]').count() === 0 && await p.locator('#health [data-rule="old"]').count() === 0);
  await p.click('.drawer header [data-act="close-drawer"]');
  await p.check('[data-hrule="wsjf"]'); await p.fill('[data-hdays]', '90'); await p.locator('[data-hdays]').blur();
  await p.fill('[data-hsprints]', '2'); await p.locator('[data-hsprints]').blur();
  // Pastille « N sprints » (icône de reprise) dans la liste WSJF (seulement à partir du seuil)
  const fam0 = (await st()).settings.wsjf.family;
  await tab('wsjf'); await p.click('[data-act="wsjf-family"][data-v="work"]');
  const carried = async k => (await rowOf(k).locator('.chip.carried').count()) ? (await rowOf(k).locator('.chip.carried').textContent()).trim() : '';
  ok('Liste WSJF : pastille des tickets reportés', await carried('PAY-105') === '3 sprints' && await carried('PAY-106') === '2 sprints'
    && await carried('PAY-107') === '' && await rowOf('PAY-105').locator('.chip.carried svg.ico').count() === 1, (await rowOf('PAY-105').textContent()).replace(/\s+/g, ' '));
  await rowOf('PAY-105').screenshot({ path: SHOT + '/15-wsjf-reporte.png' });
  // Tickets enregistrés avant cette version : pas d'historique des sprints, pas d'erreur
  const oldData = await p.evaluate(() => { Object.values(S.issues).forEach(i => { delete i.sprints; }); invalidateModel(); render(); openDrawer('PAY-105');
    const h = healthReport(); return { carried: h.groups.some(g => g.r.id === 'carried'), note: h.notes.some(n => n.includes('historique des sprints')), chip: !!$('.drawer .chip.carried') }; });
  ok('Données anciennes sans historique des sprints : règle en attente de relecture, sans erreur', !oldData.carried && oldData.note && !oldData.chip, JSON.stringify(oldData));
  await p.click('.drawer header [data-act="close-drawer"]');
  await p.click(`[data-act="wsjf-family"][data-v="${fam0}"]`);
  ok('Santé du backlog : aucune écriture vers Jira', (await readLog()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  await mock('base'); await syncTop();

  // 7 ter. Synchronisation automatique (onglet Jira) : à l'ouverture et à intervalle régulier
  await tab('jira'); await p.click('#cfg-nav [data-to="jira-auto"]'); await p.check('[data-jopt="autoSync"]');
  await p.selectOption('[data-syncevery]', '15');
  ok('Fréquence de rafraîchissement enregistrée', (await st()).settings.sync.every === 15 && await p.locator('#jira-auto').isVisible());
  const tAuto = (await st()).lastSync;
  await p.reload(); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on');
  const auto = await p.waitForFunction(t => !jiraBusy && S.lastSync > t, tAuto, { timeout: 15000 }).then(() => true, () => false);
  ok('Lecture automatique du backlog à l’ouverture', auto);
  ok('Bandeau : heure de la prochaine lecture automatique', /Prochaine lecture automatique vers \d\d:\d\d/.test(await p.getAttribute('#sync-status', 'title')), await p.getAttribute('#sync-status', 'title'));
  // Échéance dépassée : relu au prochain contrôle, sauf pendant une saisie
  const due = () => p.evaluate(() => { S.lastSync = Date.now() - 16 * 60000; return S.lastSync; });
  let tDue = await due();
  await tab('wsjf'); await p.focus('[data-filter="q"]'); await p.evaluate(() => autoSyncTick());
  ok('Pas de lecture automatique pendant une saisie', await p.evaluate(t => !jiraBusy && S.lastSync === t, tDue));
  await p.evaluate(() => document.activeElement.blur());
  tDue = await due(); await p.evaluate(() => autoSyncTick());
  const ran = await p.waitForFunction(t => !jiraBusy && S.lastSync > t, tDue, { timeout: 15000 }).then(() => true, () => false);
  ok('Lecture automatique à l’échéance', ran);
  tDue = await p.evaluate(() => S.lastSync); await p.evaluate(() => autoSyncTick());
  ok('Pas de lecture avant l’échéance', await p.evaluate(t => !jiraBusy && S.lastSync === t, tDue));
  await tab('jira'); await p.click('#cfg-nav [data-to="jira-auto"]'); await p.uncheck('[data-jopt="autoSync"]'); await p.selectOption('[data-syncevery]', '0');

  // 8. Sauvegarde / restauration / rechargement
  const [bk] = await Promise.all([p.waitForEvent('download'), p.click('#sync-info').then(() => p.click('#status-pop [data-act="backup"]'))]);
  const bkPath = SHOT + '/' + bk.suggestedFilename(); await bk.saveAs(bkPath);
  await tab('settings'); await p.click('#cfg-nav [data-to="set-donnees"]'); await p.click('[data-act="wipe"]'); await confirm();
  await p.waitForFunction(() => S.order.length === 0);
  await p.setInputFiles('#file-backup', bkPath); await confirm();
  await p.waitForFunction(() => S.order.length === 49);
  await p.reload(); await p.waitForSelector('nav.tabs');
  s = await st();
  ok('Sauvegarde / restauration / rechargement', s.order.length === 49 && s.docs.length === 2 && s.local['PAY-13'].deps.includes('PAY-12'));
  await p.evaluate(async () => { await DB.del('state', 'jira'); await DB.put('state', 'main', S); });
  await p.reload(); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on');
  ok('Ancien format d’enregistrement (tickets dans « main ») relu', (await st()).order.length === 49);

  // 9. Accueil : page d'arrivée quand le backlog a été lu
  ok('Accueil : page d’arrivée, premier onglet du bandeau', await p.locator('nav.tabs button.on[data-tab="home"]').count() === 1
    && (await p.locator('nav.tabs button[data-tab]').first().getAttribute('data-tab')) === 'home');
  ok('Accueil : les cinq blocs', await p.locator('#home-changes, #home-health, #home-wsjf, #home-milestones, #home-discovery').count() === 5);
  await p.evaluate(() => {
    const t = todayS();
    S.milestones.push({ id: 'ms-a', date: addDays(t, 12), label: 'PI Planning <b>4</b>', kind: 'PI Planning' }, { id: 'ms-b', date: addDays(t, -3), label: 'Jalon passé', kind: 'Démo' },
      { id: 'ms-c', date: t, label: 'MEP v2.3', kind: 'Release' });
    S.discovery = [
      { id: 'f1', title: '<img src=x onerror=alert(1)>', status: 'valid', jiraKey: '', analysisKey: '' },
      { id: 'f2', title: 'Paiement fractionné', status: 'test', jiraKey: 'PAY-10', analysisKey: '' },
      { id: 'f3', title: 'Abandonnée', status: 'drop', jiraKey: 'PAY-12', analysisKey: '' }];
    S.changes = { at: Date.now(), since: Date.now() - 3600000, added: ['PAY-100'], done: [], changed: [{ key: 'PAY-101', what: [{ f: 'status', from: 'À faire', to: 'En cours' }] }], removed: [] };
    save(); go('home');
  });
  const home = async id => (await p.textContent('#home-' + id)).replace(/\s+/g, ' ');
  const hello = (await p.textContent('#home-hello')).trim(), dayLine = (await p.textContent('#home-day')).replace(/\s+/g, ' ');
  ok('Accueil : salutation au nom du compte Jira', /^Bon(jour|soir) Jérémy Test$/.test(hello), hello);
  ok('Accueil : date du jour et numéro de semaine', /^Nous sommes le \S+ \d{1,2} \S+ \d{4} · semaine \d{1,2}/.test(dayLine), dayLine);
  ok('Accueil : ni raccourcis ni état de Jira dans l’en-tête (déjà dans le bandeau)', await p.locator('.home-head button:not(.home-todo button)').count() === 0 && !dayLine.includes('Jira'));
  ok('Accueil : pas d’alerte quand le backlog vient d’être lu', await p.locator('#home-stale').count() === 0);
  await p.evaluate(() => { S.lastSync = Date.now() - 3 * DAY - 60000; render(); });
  ok('Accueil : alerte quand le backlog n’a pas été lu depuis des jours', (await p.textContent('#home-stale')).includes('Backlog lu il y a 3 jours'), await p.textContent('#home-stale'));
  await p.evaluate(() => { S.lastSync = Date.now(); render(); });
  ok('Accueil : changements depuis la lecture précédente', (await home('changes')).includes('2 changements') && (await home('changes')).includes('Nouveaux : 1')
    && (await home('changes')).includes('Modifiés : 1') && await p.locator('#home-changes [data-act="open"][data-key="PAY-100"]').count() === 1, await home('changes'));
  await p.click('#home-changes [data-act="changes"]');
  ok('Accueil : « Voir les changements » ouvre le panneau', (await p.textContent('#drawer-root')).includes('Modifiés (1)'));
  await p.locator('.drawer [data-act="close-drawer"]').click();
  const hn = await p.evaluate(() => [healthReport().keys.size, healthReport().groups.length]);
  ok('Accueil : tickets à corriger, comme la pastille santé', (await home('health')).includes(`${hn[0]} ticket`) && await p.locator('#home-health li').count() === hn[1], await home('health'));
  const top = await p.evaluate(() => ordered().filter(i => !i.subtask && i.cat !== 'done' && famOf(i) === 'big' && wsjfTypes().includes(i.type) && wsjf(i.key) !== null)
    .sort((a, b) => wsjf(b.key) - wsjf(a.key)).slice(0, 5).map(i => i.key));
  const shownTop = await p.$$eval('#home-wsjf li [data-act="open"]', l => l.map(x => x.dataset.key));
  ok('Accueil : top WSJF des epics / features ouverts, du meilleur score au moins bon', top.length > 0 && JSON.stringify(top) === JSON.stringify(shownTop), shownTop.join(','));
  await p.click(`#home-wsjf [data-key="${shownTop[0]}"]`);
  ok('Accueil : une clé ouvre le détail du ticket', await p.evaluate(k => drawerKey === k, shownTop[0]));
  await p.locator('.drawer [data-act="close-drawer"]').click();
  const ms = await p.$$eval('#home-milestones li', l => l.map(x => x.textContent));
  ok('Accueil : prochains jalons, dans l’ordre, sans les jalons passés', ms.length === 4 && !ms.join().includes('Jalon passé') && ms[0].includes('MEP v2.3') && ms[0].includes('aujourd’hui') && ms[1].includes('PI Planning <b>4</b>') && ms[1].includes('dans 8 j'), ms.join(' | '));
  // Tableau de bord : rangée d'indicateurs cliquables
  const kpi = async id => (await p.textContent('#kpi-' + id)).replace(/\s+/g, ' ');
  ok('Accueil : cinq indicateurs en tête', await p.locator('.home-board .home-kpi').count() === 5);
  ok('Accueil : tuile Préparation (ex-Backlog), autonomie et tickets à affiner / à cadrer, ouvre l’onglet', (await kpi('backlog')).includes('Préparation') && /(sprints? prêts?|pts prêts)/.test(await kpi('backlog')) && /\d+ à affiner · \d+ à cadrer/.test(await kpi('backlog'))
    && await p.getAttribute('#kpi-backlog', 'data-tab') === 'prep' && (await p.getAttribute('#kpi-backlog', 'title')) === 'Ouvrir la préparation du backlog', await kpi('backlog'));
  ok('Accueil : indicateur Santé, même nombre que la carte, anneau en %', (await kpi('health')).includes(`${hn[0]} à corriger`) && /\d+ ?%/.test(await p.textContent('#kpi-health .home-ring')), await kpi('health'));
  ok('Accueil : indicateur Prochaine échéance (jalon du jour)', (await kpi('next')).includes('Aujourd’hui') && (await kpi('next')).includes('MEP v2.3'), await kpi('next'));
  ok('Accueil : indicateur Discovery, fiches hors abandonnées', (await kpi('discovery')).includes('2 fiches'), await kpi('discovery'));
  // Tuiles : même ossature, destination visible
  ok('Accueil : chaque tuile montre une flèche et annonce sa destination', await p.locator('.home-board .home-kpi .home-kpi-go svg').count() === 5
    && (await p.getAttribute('#kpi-health', 'title')) === 'Ouvrir la santé du backlog' && (await p.textContent('#kpi-next .sr-only')).includes('Ouvrir la roadmap'));
  const vTops = await p.$$eval('.home-board .home-kpi-v', l => l.map(x => Math.round(x.getBoundingClientRect().top)));
  ok('Accueil : les cinq chiffres clés sont alignés (libellé sur une ligne)', new Set(vTops).size === 1, vTops.join(','));
  ok('Accueil : Prochaine échéance a sa barre et le mot « Bientôt » (échéance du jour)', await p.locator('#kpi-next .home-bar').count() === 1 && (await kpi('next')).includes('Bientôt'), await kpi('next'));
  ok('Accueil : barres du top WSJF, la première pleine', await p.locator('#home-wsjf .home-bar').count() === shownTop.length
    && (await p.getAttribute('#home-wsjf .home-bar i >> nth=0', 'style')).includes('width:100%'));
  await p.click('#kpi-health');
  ok('Accueil : l’indicateur Santé ouvre le panneau de santé', await p.evaluate(() => drawerKey === HEALTH));
  await p.locator('.drawer [data-act="close-drawer"]').click();
  await p.click('#kpi-next');
  ok('Accueil : l’indicateur Prochaine échéance ouvre la Roadmap', await p.locator('nav.tabs button.on[data-tab="roadmap"]').count() === 1);
  await tab('home');
  const disc = await home('discovery');
  ok('Accueil : Discovery par statut et fiches en attente', disc.includes('3 fiches') && disc.includes('Validée : 1') && disc.includes('En test : 1') && disc.includes('Abandonnée : 1')
    && disc.includes('validée, ticket Feature à créer dans Jira') && disc.includes('Paiement fractionné · à découper') && !disc.includes('Abandonnée · '), disc);
  ok('Accueil : textes échappés', await p.locator('#view img').count() === 0 && disc.includes('<img src=x onerror=alert(1)>'));
  await p.click('#home-discovery [data-act="disc-open"][data-id="f2"]');
  ok('Accueil : une fiche s’ouvre dans l’onglet Discovery', await p.locator('nav.tabs button.on[data-tab="discovery"]').count() === 1 && await p.inputValue('[data-disc="title"]') === 'Paiement fractionné');
  await tab('home');
  await p.screenshot({ path: SHOT + '/accueil.png', fullPage: true });
  await p.locator('#home-discovery [data-act="home-disc-new"]').click();
  ok('Accueil : « + Nouvelle fiche » crée une fiche dans l’onglet Discovery', await p.locator('nav.tabs button.on[data-tab="discovery"]').count() === 1 && (await st()).discovery.length === 4);
  const homeH = await p.evaluate(() => $('header.top').getBoundingClientRect().height);
  ok('Bandeau sur une seule ligne avec l’onglet Accueil', homeH < 70, homeH + ' px');
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 600)); process.exit(1); });
