// Tableau des expériences (onglet « Expériences » du menu Discovery) et learning cards :
// hypothèses de toutes les fiches groupées (à tester d'abord, en cours, plus tard, tranchées), alertes
// (expérience lancée sans critère de succès, date de fin passée sans verdict), « Nous avons appris… » /
// « Donc nous allons… » repris dans « Copier pour Jira », ligne de l'Accueil. Rien vers Jira ni l'IA.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/experiences', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 1000 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const st = () => p.evaluate(() => S);
  const col = g => p.locator(`#exp-board .exp-col[data-g="${g}"]`);
  const colTxt = async g => (await col(g).textContent()).replace(/\s+/g, ' ');
  const card = txt => p.locator('#exp-board .exp-card', { hasText: txt });
  const clip = async () => { await p.waitForTimeout(300); return p.evaluate(() => navigator.clipboard.readText()); };

  await p.goto(URL0); await p.waitForSelector('nav.tabs');
  // Fiches de départ : une fiche ancienne (hypothèses sans dates ni learning card), une fiche abandonnée,
  // un entretien cité en preuve (son contenu ne doit jamais apparaître dans le tableau)
  await p.evaluate(() => {
    const t = todayS();
    const itw = { id: 'itw1', who: 'P1', segment: '', date: t, quotes: 'Citation très confidentielle de Mme Durand', pains: '', needs: '', opps: '', fiches: ['f1'] };
    S.interviews = [itw];
    S.discovery = [
      { id: 'f1', title: 'Paiement fractionné', status: 'test', problem: 'Abandons de panier', success: '', job: {}, decisions: [],
        hypotheses: [
          // ancienne forme : ni start, ni end, ni learned, ni next
          { id: 'h1', text: 'Nous pensons que les clients veulent payer en 3 fois', type: 'desir', importance: 'high', evidence: 'weak', method: '', criterion: '', result: '', verdict: 'open', interviews: ['itw1'] },
          { id: 'h2', text: 'Nous pensons que le prestataire suit', type: 'faisa', importance: 'high', evidence: 'weak', method: 'Appel API', criterion: '', result: '', verdict: 'open', start: addDays(t, -3), end: addDays(t, 4) },
          { id: 'h3', text: 'Nous pensons que les impayés restent sous 1,5 %', type: 'viab', importance: 'high', evidence: 'weak', method: 'Données', criterion: 'Moins de 1,5 %', result: '', verdict: 'open', start: addDays(t, -20), end: addDays(t, -2) },
          { id: 'h4', text: 'Nous pensons que le bouton se voit', type: 'usab', importance: 'low', evidence: 'weak', method: '', criterion: '', result: '', verdict: 'open' },
          { id: 'h5', text: '<img src=x onerror="window.__exp=1">Nous pensons que 3 % cliqueront', type: 'desir', importance: 'high', evidence: 'weak', method: 'Smoke test', criterion: 'Au moins 3 %', result: '4,2 %', verdict: 'confirmed',
            start: addDays(t, -30), end: addDays(t, -16), learned: 'les gros paniers <b>cliquent</b> davantage', next: 'proposer le 3 fois dès 150 €' },
        ], created: 1, updated: 1, jiraKey: '', analysisKey: '' },
      { id: 'f2', title: 'Fiche abandonnée', status: 'drop', job: {}, decisions: [],
        hypotheses: [{ id: 'h9', text: 'Nous pensons que personne ne verra ceci', importance: 'high', evidence: 'weak', verdict: 'open', start: addDays(t, -9), end: addDays(t, -1) }], created: 1, updated: 1 },
      { id: 'f3', title: 'Fiche sans hypothèse', status: 'explore', job: {}, created: 1, updated: 1 },
    ];
    save(); render();
  });

  // 1. Onglet dans le menu Discovery
  ok('Menu « Discovery » : entrée « Expériences »', (await p.textContent('nav.tabs .tab-group[data-group="discovery"] button[data-tab="experiences"]')).trim() === 'Expériences');
  await tab('experiences');
  ok('Onglet Expériences affiché', await p.locator('#exp-board').count() === 1 && (await p.textContent('#view h2')).includes('Expériences'));
  ok('Quatre groupes : à tester d’abord, en cours, plus tard, tranchées', (await p.$$eval('#exp-board .exp-col', l => l.map(x => x.dataset.g).join(','))) === 'first,run,later,done');
  ok('À tester d’abord : hypothèse importante, peu prouvée, pas lancée (ancienne forme tolérée)', (await colTxt('first')).includes('payer en 3 fois') && !(await colTxt('first')).includes('prestataire'), await colTxt('first'));
  ok('En cours : expériences lancées, avec leur fin prévue', (await colTxt('run')).includes('prestataire') && (await colTxt('run')).includes('impayés'), await colTxt('run'));
  ok('Plus tard : hypothèse secondaire pas lancée', (await colTxt('later')).includes('le bouton se voit'), await colTxt('later'));
  ok('Tranchées : hypothèse confirmée et sa learning card', (await colTxt('done')).includes('3 % cliqueront') && (await colTxt('done')).includes('Confirmée')
    && (await colTxt('done')).includes('les gros paniers <b>cliquent</b> davantage') && (await colTxt('done')).includes('proposer le 3 fois dès 150 €'), await colTxt('done'));
  ok('Chaque carte cite sa fiche et son numéro d’hypothèse', (await card('prestataire').textContent()).includes('Paiement fractionné') && (await card('prestataire').textContent()).includes('H2'));
  ok('Fiches abandonnées non reprises', !(await p.textContent('#exp-board')).includes('personne ne verra'));
  ok('Aucun contenu d’entretien dans le tableau', !(await p.textContent('#view')).includes('confidentielle'));
  ok('Texte échappé (aucune balise interprétée)', await p.evaluate(() => window.__exp === undefined) && await p.locator('#exp-board img').count() === 0);
  // Alertes
  ok('Alerte : expérience lancée sans critère de succès', (await card('prestataire').locator('.exp-alert').textContent()).includes('sans critère de succès'));
  ok('Alerte : date de fin passée sans verdict', (await card('impayés').locator('.exp-alert').textContent()).includes('Date de fin passée sans verdict'));
  ok('Pas d’alerte sur une expérience tranchée ou pas lancée', await card('3 % cliqueront').locator('.exp-alert').count() === 0 && await card('payer en 3 fois').locator('.exp-alert').count() === 0);
  ok('Résumé des alertes en haut du tableau', (await p.textContent('#exp-alerts')).replace(/\s+/g, ' ').includes('2 alertes'), await p.textContent('#exp-alerts'));
  ok('Expériences en retard affichées en premier', (await col('run').locator('.exp-card').first().textContent()).includes('impayés'));
  await p.screenshot({ path: SHOT + '/01-tableau.png', fullPage: true });
  await p.emulateMedia({ colorScheme: 'dark' }); await p.screenshot({ path: SHOT + '/01-tableau-sombre.png', fullPage: true }); await p.emulateMedia({ colorScheme: 'light' });
  await p.setViewportSize({ width: 390, height: 800 });
  ok('Petit écran : pas de défilement horizontal du tableau', await p.evaluate(() => { const v = document.querySelector('#view'); return v.scrollWidth <= v.clientWidth + 1; }));
  await p.screenshot({ path: SHOT + '/01-tableau-mobile.png', fullPage: true });
  await p.setViewportSize({ width: 1500, height: 1000 });
  ok('Rien n’est enregistré par l’affichage', (await st()).discovery[0].hypotheses[0].start === undefined);

  // 2. Aide
  ok('Aide : bouton « Comment ça marche ? » propre à l’onglet (pas l’aide des hypothèses)', await p.locator('#view [data-act="exp-help"]', { hasText: 'Comment ça marche' }).count() === 1
    && await p.locator('#view [data-act="disc-hyp-help"]').count() === 0);
  await p.locator('#view [data-act="exp-help"]').click(); await p.waitForSelector('#exp-help');
  const eTabs = (await p.locator('#exp-help [role="tab"]').allTextContents()).map(t => t.trim());
  const eWant = ['À quoi ça sert', 'Les colonnes', 'Lancer', 'Alertes', 'Verdict', 'Où saisir', 'Exemple'];
  ok('Aide de l’onglet : fenêtre à sommaire, ses 7 sections', await p.locator('.modal-back #exp-help').count() === 1 && eWant.every((t, i) => eTabs[i] === t)
    && await p.locator('#exp-help [role="tabpanel"]').count() === 7, eTabs.join(' | '));
  const eSec = async k => (await p.textContent(`#exp-help [data-sec="${k}"][role="tabpanel"]`)).replace(/\s+/g, ' ');
  const cols = await eSec('cols');
  ok('Aide : section « Les colonnes »', ['À tester d’abord', 'En cours', 'Plus tard', 'Tranchées', 'Début de l’expérience', 'verdict'].every(t => cols.includes(t)), cols);
  const launch = await eSec('launch');
  ok('Aide : lancer une expérience (début, fin prévue, critère fixé avant)', ['Début de l’expérience', 'Fin prévue', 'Critère de succès', 'avant'].every(t => launch.includes(t)), launch);
  const al = await eSec('alerts');
  ok('Aide : les deux alertes', al.includes('sans critère de succès') && al.includes('Date de fin passée sans verdict'), al);
  const vd = await eSec('verdict');
  ok('Aide : verdict et learning card', ['Confirmée', 'Infirmée', 'Non concluante', 'Nous avons appris…', 'Donc nous allons…'].every(t => vd.includes(t)), vd);
  ok('Aide : tout se saisit dans la fiche, tableau en lecture seule', (await eSec('where')).includes('lecture seule'), await eSec('where'));
  ok('Aide : un exemple concret', (await eSec('example')).includes('Paiement fractionné'));
  await p.locator('#exp-help [role="tab"]', { hasText: 'Les colonnes' }).click();
  await p.screenshot({ path: SHOT + '/02-aide.png' });
  await p.locator('.modal-back footer button', { hasText: 'Aide des hypothèses' }).click(); await p.waitForSelector('#disc-help');
  ok('Aide : lien vers l’aide des hypothèses (une seule fenêtre)', await p.locator('#exp-help').count() === 0 && await p.locator('.modal-back').count() === 1);
  await p.keyboard.press('Escape');
  ok('Aide : rien n’est enregistré', (await st()).discovery[0].hypotheses[0].start === undefined);

  // 3. Lien vers la fiche
  await card('payer en 3 fois').locator('[data-act="exp-open"]').click();
  await p.waitForSelector('.disc-edit');
  ok('Lien de la carte : ouvre la fiche dans l’onglet Fiches de cadrage', await p.evaluate(() => tab === 'discovery' && DISC.sel === 'f1'));

  // 4. Dates de l'expérience dans la fiche
  const h1 = p.locator('.disc-hyp').nth(0), h2 = p.locator('.disc-hyp').nth(1), h3 = p.locator('.disc-hyp').nth(2);
  ok('Fiche : début et fin prévue de l’expérience', await h1.locator('input[type="date"][data-hyp="start"]').count() === 1 && await h1.locator('input[type="date"][data-hyp="end"]').count() === 1);
  ok('Fiche : alertes sur les cartes d’hypothèse', (await h2.locator('.disc-hyp-alert').textContent()).includes('sans critère de succès') && (await h3.locator('.disc-hyp-alert').textContent()).includes('Date de fin passée sans verdict')
    && await h1.locator('.disc-hyp-alert').count() === 0);
  const today = await p.evaluate(() => todayS()), later = await p.evaluate(() => addDays(todayS(), 14));
  await h1.locator('[data-hyp="start"]').fill(today);
  await p.locator('.disc-hyp').nth(0).locator('[data-hyp="end"]').fill(later);
  let s = await st();
  ok('Dates enregistrées sur l’hypothèse', s.discovery[0].hypotheses[0].start === today && s.discovery[0].hypotheses[0].end === later);
  ok('Lancée sans critère : alerte dans la fiche', (await p.locator('.disc-hyp').nth(0).locator('.disc-hyp-alert').textContent()).includes('sans critère de succès'));
  await p.locator('.disc-hyp').nth(0).locator('[data-hyp="criterion"]').fill('Au moins 5 entretiens sur 8');
  await p.locator('.disc-hyp').nth(0).locator('[data-hyp="criterion"]').blur();
  ok('Critère saisi : l’alerte disparaît', await p.locator('.disc-hyp').nth(0).locator('.disc-hyp-alert').count() === 0);
  // Date de fin avant le début : refusée
  await p.locator('.disc-hyp').nth(0).locator('[data-hyp="end"]').fill(await p.evaluate(() => addDays(todayS(), -1)));
  ok('Fin avant le début : refusée', (await st()).discovery[0].hypotheses[0].end === later && await p.locator('#toast .toast-msg', { hasText: 'avant' }).count() >= 1);

  // 5. Learning card : visible une fois l'hypothèse tranchée
  ok('Learning card masquée tant que l’hypothèse est à tester', await p.locator('.disc-hyp').nth(0).locator('[data-hyp="learned"]').count() === 0);
  await p.locator('.disc-hyp').nth(0).locator('[data-hyp="result"]').fill('6 sur 8');
  await p.locator('.disc-hyp').nth(0).locator('[data-hyp="verdict"]').selectOption('confirmed');
  const L = p.locator('.disc-hyp').nth(0);
  ok('Hypothèse tranchée : « Nous avons appris… » et « Donc nous allons… »', await L.locator('[data-hyp="learned"]').count() === 1 && await L.locator('[data-hyp="next"]').count() === 1
    && (await L.textContent()).includes('Nous avons appris') && (await L.textContent()).includes('Donc nous allons'));
  await L.locator('[data-hyp="learned"]').fill('que les clients veulent étaler au-delà de 300 €');
  await L.locator('[data-hyp="next"]').fill('construire le paiement en 3 fois');
  await p.waitForTimeout(500);
  s = await st();
  ok('Learning card enregistrée', s.discovery[0].hypotheses[0].learned === 'que les clients veulent étaler au-delà de 300 €' && s.discovery[0].hypotheses[0].next === 'construire le paiement en 3 fois');
  // Copier pour Jira : learning card des hypothèses confirmées
  await p.locator('[data-act="disc-copy"]').click();
  const c = await clip();
  ok('Copier pour Jira : appris et suite des hypothèses confirmées', c.includes('- Nous pensons que les clients veulent payer en 3 fois (6 sur 8) — Appris : que les clients veulent étaler au-delà de 300 € — Suite : construire le paiement en 3 fois'), c);
  ok('Copier pour Jira : learning card d’une hypothèse non confirmée absente', !c.includes('prestataire'));
  await p.screenshot({ path: SHOT + '/02-learning-card.png' });

  // 6. Export / import : les nouveaux champs voyagent, contrôlés
  const imp = await p.evaluate(() => discClean({ title: 'Importée', hypotheses: [
    { id: 'a', text: 'x', start: '2026-01-05', end: 'pas une date', learned: 'appris', next: 'suite', verdict: 'confirmed' }, { id: 'b', text: 'ancienne' }] }).hypotheses);
  ok('Import : dates contrôlées, learning card gardée, ancienne forme tolérée', imp[0].start === '2026-01-05' && imp[0].end === '' && imp[0].learned === 'appris' && imp[0].next === 'suite'
    && imp[1].start === '' && imp[1].learned === '');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('[data-act="disc-export"]').click()]);
  const out = JSON.parse(fs.readFileSync(await dl.path(), 'utf8')).fiches[0].hypotheses[0];
  ok('Export : dates et learning card', out.start === today && out.end === later && out.learned.startsWith('que les clients') && out.next === 'construire le paiement en 3 fois');

  // 7. Accueil : ligne de résumé des expériences
  await tab('home');
  const home = (await p.textContent('#home-exp')).replace(/\s+/g, ' ');
  ok('Accueil : expériences en cours et alertes', home.includes('2 en cours') && home.includes('2 alertes'), home);
  await p.locator('#home-discovery [data-act="goto"][data-tab="experiences"]').click();
  ok('Accueil : bouton vers le tableau des expériences', await p.locator('#exp-board').count() === 1);
  // Tableau à jour : H1 tranchée
  ok('Tableau à jour après la saisie dans la fiche', (await colTxt('done')).includes('payer en 3 fois') && (await colTxt('done')).includes('construire le paiement en 3 fois'));
  // Aucune hypothèse : message d'invitation
  await p.evaluate(() => { S.discovery = []; save(); render(); });
  ok('Sans hypothèse : invitation à en formuler', (await p.textContent('#view')).includes('Aucune hypothèse') && await p.locator('#exp-board .exp-card').count() === 0);
  await tab('home');
  ok('Accueil sans hypothèse : pas de ligne d’expériences', await p.locator('#home-exp').count() === 0);

  ok('Aucune écriture vers Jira, aucun appel à l’IA', !(await readLog()).some(l => l.p === '/api/jira/wsjf' || l.p.startsWith('/api/invest')) && (await readLog()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
