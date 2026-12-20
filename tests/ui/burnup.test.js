// Burnup d'une release (onglet Releases) : périmètre et terminé en nombre d'Epics / Features seulement (jamais de tickets
// ni de points), périmètre qui monte à la date de rattachement (S.local[clé].releaseAt), données anciennes sans date,
// terminé à sa vraie date même avant le rattachement, cas vides, dépli au clic et au clavier, tableau de valeurs. Lecture seule côté Jira.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/burnup', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const mock = v => fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: v }), headers: { 'Content-Type': 'application/json' } });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await mock('prevision');
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await tab('jira');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const mvp = await p.evaluate(() => S.slices[0].id);
  const day = k => p.evaluate(k => addDays(todayS(), k), k);
  const at = (m, d) => m.points.filter(x => x.d <= d).pop();
  // Données maîtrisées : deux Epics / Features, dates de rattachement et de clôture choisies
  await p.evaluate(id => {
    ['PAY-1', 'PAY-12'].forEach(k => { delete L(k).release; delete L(k).releaseAt; S.issues[k].cat = 'new'; S.issues[k].resolved = ''; });
    relById(id).delivered = ''; relById(id).date = ''; invalidateModel(); save(); render();
  }, mvp);

  // 1. Rattacher depuis le tableau pose la date du jour ; détacher l'efface
  await tab('releases');
  await p.locator(`#forecast select[data-fcadd="${mvp}"]`).selectOption('PAY-1');
  const today = await day(0);
  ok('Rattacher : la date du jour est enregistrée (releaseAt)', await p.evaluate(() => S.local['PAY-1'].releaseAt) === today);
  await p.locator('#forecast tr[data-fcitem="PAY-1"] [data-act="rel-del"]').click();
  ok('Détacher : la date de rattachement est effacée', await p.evaluate(() => 'releaseAt' in (S.local['PAY-1'] || {})) === false);
  await p.locator(`#forecast select[data-fcadd="${mvp}"]`).selectOption('PAY-1');
  await p.evaluate(() => { L('PAY-1').releaseAt = addDays(todayS(), -10); save(); });
  await p.locator(`#forecast select[data-fcadd="${mvp}"]`).selectOption('PAY-12');
  await p.evaluate(() => { L('PAY-12').releaseAt = addDays(todayS(), -4); save(); });
  const same = await p.evaluate(id => { const d = L('PAY-1').releaseAt; relSet('PAY-1', id); return d === L('PAY-1').releaseAt; }, mvp);
  ok('Reprendre la même release garde la date de rattachement', same);

  // 2. Modèle : le périmètre monte au rattachement
  const m1 = await p.evaluate(id => relBurnModel(id), mvp);
  ok('Périmètre : 1 il y a 10 jours, 2 il y a 4 jours (il monte à l’ajout)', at(m1, await day(-10)).scope === 1 && at(m1, await day(-5)).scope === 1 && at(m1, await day(-4)).scope === 2 && at(m1, today).scope === 2, JSON.stringify(m1.points));
  ok('Avant le premier rattachement : périmètre 0', m1.points[0].scope === 0 && m1.points[0].d < await day(-10), JSON.stringify(m1.points[0]));
  ok('Aucune terminée : terminé à 0 partout, total 2', m1.total === 2 && m1.finished === 0 && m1.points.every(x => x.done === 0));

  // 2 bis. Début du graphique : début des travaux de la première Epic / Feature (date placée sur la roadmap)
  await p.evaluate(() => { L('PAY-12').start = addDays(todayS(), -30); L('PAY-1').start = addDays(todayS(), -20); invalidateModel(); });
  const ms = await p.evaluate(id => relBurnModel(id), mvp);
  ok('Début du graphique : début le plus ancien des travaux (-30 j)', ms.start === await day(-30) && ms.workStart === await day(-30) && ms.points[0].d === await day(-30) && ms.points[0].scope === 0, JSON.stringify(ms.points[0]));
  ok('Avec une date de début : pas de note « aucune date de début »', !(await p.evaluate(id => relBurnHTML(id), mvp)).includes('Aucune date de début'));
  await p.evaluate(() => { delete L('PAY-12').start; delete L('PAY-1').start; invalidateModel(); });
  const mn = await p.evaluate(id => relBurnModel(id), mvp);
  ok('Sans date de début : retour à 14 jours avant la fin, note affichée', mn.workStart === '' && mn.start === await day(-14) && (await p.evaluate(id => relBurnHTML(id), mvp)).includes('Aucune date de début'), mn.start);

  // 3. Terminé : date de clôture Jira ; même avant le rattachement
  await p.evaluate(() => { Object.assign(S.issues['PAY-1'], { cat: 'done', resolved: addDays(todayS(), -3) }); Object.assign(S.issues['PAY-12'], { cat: 'done', resolved: addDays(todayS(), -8) }); invalidateModel(); });
  const m2 = await p.evaluate(id => relBurnModel(id), mvp);
  ok('Terminé : PAY-1 à sa clôture Jira (-3 j)', at(m2, await day(-4)).done === 1 && at(m2, await day(-3)).done === 2, JSON.stringify(m2.points));
  ok('Terminé avant rattachement : monte à sa clôture (-8 j), le périmètre aussi', at(m2, await day(-9)).done === 0 && at(m2, await day(-8)).done === 1 && at(m2, await day(-8)).scope === 2 && at(m2, await day(-9)).scope === 1, JSON.stringify(m2.points));
  ok('Terminé jamais au-dessus du périmètre', m2.points.every(x => x.done <= x.scope));

  // 4. Données anciennes : rattachement sans date, compté dès le début
  await p.evaluate(() => { delete L('PAY-1').releaseAt; invalidateModel(); });
  const m3 = await p.evaluate(id => relBurnModel(id), mvp);
  ok('Rattachement sans date : compté dès le début du graphique', m3.points[0].scope === 1 && m3.points[0].d === m3.start, JSON.stringify(m3.points));
  await p.evaluate(() => { S.local['PAY-12'].releaseAt = 'pas une date'; L('PAY-1').releaseAt = addDays(todayS(), -2); S.local['PAY-X'] = { releaseAt: addDays(todayS(), -1) }; relLoad(); });
  ok('Chargement : date invalide ou sans rattachement supprimée, date valide gardée', await p.evaluate(() => !('releaseAt' in S.local['PAY-12']) && !('releaseAt' in S.local['PAY-X']) && L('PAY-1').releaseAt === addDays(todayS(), -2)));
  await p.evaluate(() => { delete S.local['PAY-X']; L('PAY-12').releaseAt = addDays(todayS(), -4); });

  // 5. Cas vide : release sans Epic / Feature, release inconnue
  const empty = await p.evaluate(() => { S.slices.push({ id: 'vide', name: 'Vide', date: '', delivered: '' }); const m = relBurnModel('vide'); const r = { total: m.total, html: relBurnHTML('vide'), none: relBurnModel('nope') }; S.slices.pop(); return r; });
  ok('Release vide : modèle à zéro et message clair, sans erreur', empty.total === 0 && empty.html.includes('Aucune Epic / Feature rattachée') && !empty.html.includes('<svg') && empty.none === null, empty.html);

  // 6. Interface : replié par défaut, dépliable au clic et au clavier
  await p.evaluate(() => { Object.assign(S.issues['PAY-1'], { cat: 'new', resolved: '' }); Object.assign(S.issues['PAY-12'], { cat: 'new', resolved: '' }); invalidateModel(); save(); render(); });
  const toggle = p.locator(`#forecast tr[data-fc="s:${mvp}"] .fc-burntoggle`), burn = p.locator(`#forecast tr.fc-burn[data-burn="${mvp}"]`);
  ok('Burnup replié par défaut, caret avec aria-expanded=false', await burn.count() === 0 && await toggle.getAttribute('aria-expanded') === 'false');
  await toggle.click();
  ok('Un clic déplie le burnup sous la ligne', await burn.count() === 1 && await toggle.getAttribute('aria-expanded') === 'true' && await burn.locator('svg.bu-svg').count() === 1);
  ok('Graphique : deux courbes, repère aujourd’hui, libellé accessible', await burn.locator('.bu-scope').count() === 1 && await burn.locator('.bu-done').count() === 1 && await burn.locator('.bu-today').count() > 0
    && (await burn.locator('svg').getAttribute('aria-label')).includes('0 sur 2'), await burn.locator('svg').getAttribute('aria-label'));
  ok('Aucune date prévue : la note le dit', (await burn.textContent()).includes('Pas de date prévue'));
  ok('Aucun chiffre de tickets ni de points dans le burnup', !/\b\d+\s*(pts?|points?|tickets?|stories|story)\b/i.test(await burn.textContent()), (await burn.textContent()).replace(/\s+/g, ' '));
  await burn.locator('summary', { hasText: 'Valeurs en tableau' }).click();
  ok('Tableau de valeurs en texte dans un details', await burn.locator('details.bu-tab table tbody tr').count() === m1.points.length && await burn.locator('details.bu-tab').evaluate(d => d.open));
  await p.evaluate(id => { relById(id).date = addDays(todayS(), 20); save(); render(); }, mvp);
  ok('Date prévue renseignée : repère sur le graphique', await burn.locator('line.bu-target').count() === 1 && (await burn.locator('text.bu-target').textContent()).startsWith('Prévue'));
  await p.screenshot({ path: SHOT + '/clair.png', fullPage: true });
  await p.emulateMedia({ colorScheme: 'dark' }); await p.screenshot({ path: SHOT + '/sombre.png', fullPage: true }); await p.emulateMedia({ colorScheme: 'light' });
  await toggle.focus(); await p.keyboard.press('Enter');
  ok('Clavier : Entrée replie le burnup', await burn.count() === 0 && await toggle.getAttribute('aria-expanded') === 'false');
  await p.locator(`#forecast tr[data-fc="s:${mvp}"] .fc-burnbtn`).click();
  ok('La barre agrégée déplie aussi le burnup', await burn.count() === 1);

  // 7. Release clôturée : burnup consultable ; ajout d'une Epic / Feature : le périmètre monte aujourd'hui
  await p.evaluate(id => { ['PAY-1', 'PAY-12'].forEach(k => S.issues[k].cat = 'done'); relById(id).delivered = todayS(); invalidateModel(); save(); render(); }, mvp);
  ok('Release clôturée : burnup toujours affiché, repère « Livrée »', await burn.count() === 1 && (await burn.locator('text.bu-target').textContent()).startsWith('Livrée'));
  await p.evaluate(([id, d]) => { relById(id).delivered = d; invalidateModel(); render(); }, [mvp, await day(-4)]);
  const ys = async () => burn.locator('text.bu-mk').evaluateAll(t => t.map(x => +x.getAttribute('y')));
  ok('Repère livré 4 jours avant aujourd’hui : les deux étiquettes ne sont pas à la même hauteur', new Set(await ys()).size === 2, JSON.stringify(await ys()));
  await p.evaluate(id => { relById(id).delivered = ''; ['PAY-1', 'PAY-12'].forEach(k => S.issues[k].cat = 'new'); invalidateModel(); save(); render(); }, mvp);
  await p.locator(`#forecast select[data-fcadd="${mvp}"]`).selectOption({ index: 1 });
  const m4 = await p.evaluate(id => relBurnModel(id), mvp);
  ok('Ajouter une Epic / Feature : le périmètre passe à 3 aujourd’hui', m4.total === 3 && m4.points[m4.points.length - 1].scope === 3 && at(m4, await day(-1)).scope === 2, JSON.stringify(m4.points));

  // 8. Lecture seule
  const log = (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint');
  ok('Aucune écriture vers Jira', log.length > 0 && log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
