// Tableau des expériences (onglet « Expériences » du menu Discovery) et Learning Cards :
// Test Cards de toutes les fiches groupées en trois colonnes (à lancer, en cours, apprises), alertes
// (test lancé sans critère de réussite, date de fin passée sans verdict), « Nous avons appris… » /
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
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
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
          { id: 'h2', text: 'Nous pensons que le prestataire suit', name: 'Appel au prestataire', owner: 'Camille', metric: 'Le taux de réponse', type: 'faisa', importance: 'high', evidence: 'weak', method: 'Appel API', criterion: '', result: '', verdict: 'open', start: addDays(t, -3), end: addDays(t, 4) },
          { id: 'h3', text: 'Nous pensons que les impayés restent sous 1,5 %', type: 'viab', importance: 'high', evidence: 'weak', method: 'Données', criterion: 'Moins de 1,5 %', result: '', verdict: 'open', start: addDays(t, -20), end: addDays(t, -2) },
          { id: 'h4', text: 'Nous pensons que le bouton se voit', type: 'usab', importance: 'low', evidence: 'weak', method: '', criterion: '', result: '', verdict: 'open' },
          { id: 'h5', text: '<img src=x onerror="window.__exp=1">Nous pensons que 3 % cliqueront', type: 'desir', importance: 'high', evidence: 'weak', method: 'Smoke test', criterion: 'Au moins 3 %', result: '4,2 %', verdict: 'confirmed',
            start: addDays(t, -30), end: addDays(t, -16), learned: 'les gros paniers <b>cliquent</b> davantage', next: 'proposer le 3 fois dès 150 €' },
        ], created: 1, updated: 1, jiraKey: '', analysisKey: '' },
      { id: 'f2', title: 'Fiche abandonnée', status: 'drop', job: {}, decisions: [],
        hypotheses: [{ id: 'h9', text: 'Nous pensons que personne ne verra ceci', importance: 'high', evidence: 'weak', verdict: 'open', start: addDays(t, -9), end: addDays(t, -1) }], created: 1, updated: 1 },
      // Fiche abandonnée dont l'hypothèse a été infirmée (apprentissage gardé) et dont un autre test est resté ouvert (masqué)
      { id: 'f5', title: 'Programme fidélité', status: 'drop', job: {}, decisions: [],
        hypotheses: [
          { id: 'h10', text: 'Nous pensons que les points fidélité font revenir', name: 'Test des points', method: 'A/B', criterion: '+10 % de retours', result: '+1 %', verdict: 'refuted', start: addDays(t, -40), end: addDays(t, -20), learned: 'les clients ignorent les points', next: 'abandonner la piste' },
          { id: 'h11', text: 'Nous pensons que le parrainage marche', method: 'Sondage', criterion: '', verdict: 'open', start: addDays(t, -10), end: addDays(t, -3) },
        ], created: 1, updated: 1 },
      { id: 'f3', title: 'Fiche sans hypothèse', status: 'explore', job: {}, created: 1, updated: 1 },
      { id: 'f4', title: 'Fiche neuve', status: 'explore', job: {}, decisions: [], hypotheses: [{ id: 'h0', text: '', verdict: 'open' }], created: 1, updated: 1 },
    ];
    S.opp = { plans: [
      { id: 'p1', outcome: { text: 'Augmenter le panier moyen', metric: '' }, nodes: [
        { id: 'o1', kind: 'opp', parent: null, text: 'Paniers abandonnés', interviews: [], fiches: [], order: 0, created: 1 },
        { id: 'i1', kind: 'idea', parent: 'o1', text: 'Payer en plusieurs fois', interviews: [], fiches: ['f1'], order: 0, created: 1 }] },
      { id: 'p2', outcome: { text: 'Fidéliser les clients', metric: '' }, nodes: [
        { id: 'o2', kind: 'opp', parent: null, text: 'Clients qui ne reviennent pas', interviews: [], fiches: [], order: 0, created: 1 },
        { id: 'i2', kind: 'idea', parent: 'o2', text: 'Points fidélité', interviews: [], fiches: ['f5'], order: 0, created: 1 }] }] };
    save(); render();
  });

  // 1. Onglet dans le menu Discovery
  ok('Menu « Discovery » : entrée « Expériences »', (await p.textContent('nav.tabs .tab-group[data-group="discovery"] button[data-tab="experiences"]')).trim() === 'Expériences');
  await tab('experiences');
  ok('Onglet Expériences affiché', await p.locator('#exp-board').count() === 1 && (await p.textContent('#view h2')).includes('Expériences'));
  ok('Trois colonnes : à lancer, en cours, apprises', (await p.$$eval('#exp-board .exp-col', l => l.map(x => x.dataset.g).join(','))) === 'todo,run,done'
    && (await p.$$eval('#exp-board .exp-col h3', l => l.map(x => x.textContent.replace(/\s+\(\d+\)/, '').trim()).join('|'))) === 'À lancer|En cours|Apprises');
  ok('À lancer : Test Card pas commencée, ancienne forme tolérée, importante ou non', (await colTxt('todo')).includes('payer en 3 fois') && (await colTxt('todo')).includes('le bouton se voit') && !(await colTxt('todo')).includes('prestataire'), await colTxt('todo'));
  ok('En cours : tests lancés, avec leur période', (await colTxt('run')).includes('prestataire') && (await colTxt('run')).includes('impayés') && (await colTxt('run')).includes('Période'), await colTxt('run'));
  ok('Apprises : hypothèse confirmée et sa Learning Card', (await colTxt('done')).includes('3 % cliqueront') && (await colTxt('done')).includes('Confirmée')
    && (await colTxt('done')).includes('les gros paniers <b>cliquent</b> davantage') && (await colTxt('done')).includes('proposer le 3 fois dès 150 €') && (await colTxt('done')).includes('Appris') && (await colTxt('done')).includes('Donc'), await colTxt('done'));
  ok('Chaque carte cite sa fiche et son numéro d’hypothèse', (await card('prestataire').textContent()).includes('Paiement fractionné') && (await card('prestataire').textContent()).includes('H2'));
  ok('Nom du test, mesure, responsable : repris quand ils sont saisis', (await card('prestataire').textContent()).includes('Appel au prestataire') && (await card('prestataire').textContent()).includes('Responsable') && (await card('prestataire').textContent()).includes('Camille')
    && (await card('prestataire').textContent()).includes('Mesure'));
  ok('Fiche abandonnée : test non terminé non repris (ni à lancer ni en cours)', !(await p.textContent('#exp-board')).includes('personne ne verra') && !(await p.textContent('#exp-board')).includes('parrainage'));
  ok('Fiche abandonnée : test à verdict rendu repris dans « Apprises », avec son enseignement', (await colTxt('done')).includes('points fidélité font revenir') && (await colTxt('done')).includes('les clients ignorent les points') && (await colTxt('done')).includes('Infirmée'));
  ok('Fiche abandonnée : étiquette « Fiche abandonnée » sur sa carte seulement', (await card('points fidélité').locator('.exp-drop').textContent()).trim() === 'Fiche abandonnée'
    && await p.locator('#exp-board .exp-drop').count() === 1);
  ok('Fiche abandonnée : ni alerte ni bouton de suite sur sa carte', await card('points fidélité').locator('.exp-alert').count() === 0 && await card('points fidélité').locator('[data-act="exp-next"]').count() === 0);
  ok('Test Card vide d’une fiche neuve non reprise', !(await p.textContent('#exp-board')).includes('Fiche neuve') && (await p.$$eval('#exp-board .exp-card', l => l.length)) === 6);
  ok('Compteurs et alertes : fiches actives seulement (Accueil inchangé)', await p.evaluate(() => { const x = expStats(); return x.total === 5 && x.done === 1 && x.run === 2 && x.alerts === 2; }));
  ok('Bas d’onglet : la règle des fiches abandonnées est expliquée', (await p.textContent('#view')).includes('Les tests des fiches abandonnées sont repris dans « Apprises » quand leur verdict est rendu'));
  ok('Aucun contenu d’entretien dans le tableau', !(await p.textContent('#view')).includes('confidentielle'));
  ok('Texte échappé (aucune balise interprétée)', await p.evaluate(() => window.__exp === undefined) && await p.locator('#exp-board img').count() === 0);
  // Alertes
  ok('Alerte : test lancé sans critère de réussite', (await card('prestataire').locator('.exp-alert').textContent()).includes('sans critère de réussite'));
  ok('Alerte : date de fin passée sans verdict', (await card('impayés').locator('.exp-alert').textContent()).includes('Date de fin passée sans verdict'));
  ok('Pas d’alerte sur un test apprenti ou pas lancé', await card('3 % cliqueront').locator('.exp-alert').count() === 0 && await card('payer en 3 fois').locator('.exp-alert').count() === 0);
  ok('Résumé des alertes en haut du tableau', (await p.textContent('#exp-alerts')).replace(/\s+/g, ' ').includes('2 alertes'), await p.textContent('#exp-alerts'));
  ok('Tests en retard affichés en premier', (await col('run').locator('.exp-card').first().textContent()).includes('impayés'));
  await p.screenshot({ path: SHOT + '/01-tableau.png', fullPage: true });
  await p.emulateMedia({ colorScheme: 'dark' }); await p.screenshot({ path: SHOT + '/01-tableau-sombre.png', fullPage: true }); await p.emulateMedia({ colorScheme: 'light' });
  await p.setViewportSize({ width: 390, height: 800 });
  ok('Petit écran : pas de défilement horizontal du tableau', await p.evaluate(() => { const v = document.querySelector('#view'); return v.scrollWidth <= v.clientWidth + 1; }));
  await p.screenshot({ path: SHOT + '/01-tableau-mobile.png', fullPage: true });
  await p.setViewportSize({ width: 1500, height: 1000 });
  ok('Rien n’est enregistré par l’affichage', (await st()).discovery[0].hypotheses[0].start === undefined);

  // 1 bis. Carte cliquable, badge d'échéance dépassée, colonne vide réduite, bouton d'aide
  ok('Badge « Échéance dépassée » sur le test en retard, pas sur les autres', (await card('impayés').locator('.exp-late').textContent()).includes('Échéance dépassée') && await card('prestataire').locator('.exp-late').count() === 0
    && await p.locator('#exp-board .exp-card .exp-late').count() === (await p.evaluate(() => expAll().filter(x => discHypLate(x.h)).length)));
  ok('Carte présentée comme cliquable : curseur, invitation « Ouvrir … », bouton du titre conservé pour le clavier', await card('impayés').evaluate(e => getComputedStyle(e).cursor) === 'pointer'
    && (await card('impayés').locator('.exp-go').textContent()).startsWith('Ouvrir') && await card('impayés').locator('button[data-act="exp-open"]').count() === 1);
  await card('impayés').locator('.exp-n, .exp-t').first().click();
  await p.waitForSelector('.disc-edit');
  ok('Clic n’importe où sur la carte : ouvre la fiche sur la bonne hypothèse', await p.evaluate(() => tab === 'discovery' && DISC.hyp !== null && DISC.tab === 'test'));
  await tab('experiences');
  const widths = () => p.$$eval('#exp-board .exp-col', l => l.map(x => Math.round(x.getBoundingClientRect().width)));
  const w0 = await widths();
  const keep = await p.evaluate(() => JSON.stringify(S.discovery));
  await p.evaluate(() => { S.discovery.forEach(f => discHyps(f).forEach(h => { if (discHypOpen(h) && !isDate(h.start)) h.start = addDays(todayS(), -2); })); render(); });
  const w1 = await widths();
  ok('Colonne « À lancer » vide : réduite (titre et « Aucune »), les autres s’élargissent', w0[0] > 200 && w1[0] < w1[1] * 0.6 && w1[1] > w0[1] && (await colTxt('todo')).includes('Aucune'), w0.join(',') + ' → ' + w1.join(','));
  await p.evaluate(k => { S.discovery = JSON.parse(k); render(); }, keep);
  ok('Bouton d’aide : même taille que sur Discovery', await p.evaluate(() => { const b = $('#view .page-head-top > .disc-help-btn').getBoundingClientRect(); return b.height >= 30; })
    && await p.locator('#view .disc-help-btn.small').count() === 0);

  // 1 ter. Filtres : verdict, idée ou plan, texte ; compteurs après filtre ; effacer
  const cards = () => p.$$eval('#exp-board .exp-card .exp-t', l => l.map(x => x.textContent));
  ok('Filtres étiquetés (verdict, idée, recherche), sans bouton « Effacer » au départ', await p.locator('#exp-f-v').count() === 1 && await p.locator('label:has(#exp-f-v)').textContent().then(t => t.includes('Verdict'))
    && (await p.locator('label:has(#exp-f-idea)').textContent()).includes('Idée du plan') && (await p.locator('label:has(#exp-f-q)').textContent()).includes('Rechercher')
    && await p.locator('[data-act="exp-f-clear"]').isHidden() && (await p.textContent('#exp-fstat')).trim() === '' && await p.getAttribute('#exp-fstat', 'role') === 'status');
  await p.selectOption('#exp-f-v', 'refuted');
  ok('Filtre par verdict « Infirmée » : seule la carte infirmée', (await cards()).length === 1 && (await cards())[0].includes('points fidélité'), (await cards()).join(' | '));
  ok('Compteurs après filtre : « n sur total »', (await colTxt('done')).includes('(1 sur 2)') && (await colTxt('todo')).includes('(0 sur 2)'), await colTxt('done'));
  ok('État du filtre annoncé', (await p.textContent('#exp-fstat')).includes('1 expérience sur 6 correspond aux filtres'), await p.textContent('#exp-fstat'));
  ok('Bouton « Effacer les filtres » visible', await p.locator('[data-act="exp-f-clear"]').isVisible());
  await p.selectOption('#exp-f-v', 'confirmed');
  ok('Filtre par verdict « Confirmée »', (await cards()).length === 1 && (await cards())[0].includes('3 % cliqueront'));
  await p.selectOption('#exp-f-v', '');
  ok('Liste des idées : idées de tous les plans, préfixées du plan, et un choix par plan', (await p.$$eval('#exp-f-idea optgroup', l => l.map(x => x.label).join('|'))).includes('Fidéliser les clients ›')
    && await p.locator('#exp-f-idea option[value="plan:p2"]').count() === 1 && await p.locator('#exp-f-idea option[value="i1"]').count() === 1);
  await p.selectOption('#exp-f-idea', 'i2');
  ok('Filtre par idée : tests de la fiche rattachée', (await cards()).length === 1 && (await cards())[0].includes('points fidélité'));
  await p.selectOption('#exp-f-idea', 'plan:p1');
  ok('Filtre par plan d’exploration : tests des fiches de ses idées', (await cards()).length === 5 && !(await cards()).some(t => t.includes('fidélité')));
  await p.selectOption('#exp-f-idea', 'none');
  ok('Filtre « Sans idée rattachée »', (await cards()).length === 0 && (await p.textContent('#exp-fstat')).includes('Aucune expérience ne correspond'));
  await p.selectOption('#exp-f-idea', '');
  await p.locator('#exp-f-q').fill('IGNORENT les');
  ok('Recherche dans l’enseignement, sans tenir compte de la casse ; le focus reste dans le champ', (await cards()).length === 1 && (await cards())[0].includes('points fidélité')
    && await p.evaluate(() => document.activeElement && document.activeElement.id === 'exp-f-q'));
  await p.locator('#exp-f-q').fill('fidelite');
  ok('Recherche sans accents dans le titre de la fiche', (await cards()).length === 1);
  await p.locator('#exp-f-q').fill('confidentielle');
  ok('Recherche : jamais dans le contenu des entretiens', (await cards()).length === 0 && !(await p.textContent('#exp-board')).includes('confidentielle'));
  await p.locator('#exp-f-q').fill('nous pensons');
  await p.selectOption('#exp-f-v', 'refuted'); await p.selectOption('#exp-f-idea', 'plan:p2');
  ok('Filtres combinés : verdict, plan et texte', (await cards()).length === 1 && (await cards())[0].includes('points fidélité') && await p.inputValue('#exp-f-q') === 'nous pensons');
  await p.selectOption('#exp-f-idea', 'i1');
  ok('Combinaison sans résultat : message et colonnes « Aucune »', (await cards()).length === 0 && (await p.textContent('#exp-fstat')).includes('Aucune expérience ne correspond') && (await colTxt('done')).includes('Aucune'));
  ok('Alertes inchangées par le filtre', (await p.textContent('#exp-alerts')).replace(/\s+/g, ' ').includes('2 alertes'));
  ok('Filtre jamais enregistré dans les données', !JSON.stringify(await st()).includes('nous pensons') && await p.evaluate(() => !('expFilter' in S)));
  await p.screenshot({ path: SHOT + '/01-filtre.png', fullPage: true });
  await p.click('[data-act="exp-f-clear"]');
  ok('« Effacer les filtres » : vue complète, focus sur la recherche', (await cards()).length === 6 && await p.inputValue('#exp-f-q') === '' && await p.inputValue('#exp-f-v') === '' && await p.inputValue('#exp-f-idea') === ''
    && await p.evaluate(() => document.activeElement && document.activeElement.id === 'exp-f-q') && await p.locator('[data-act="exp-f-clear"]').isHidden());
  await p.evaluate(() => { EXP_F.idea = 'idee-d-une-autre-equipe'; render(); });
  ok('Idée inconnue (autre équipe) : filtre ignoré', (await cards()).length === 6 && await p.inputValue('#exp-f-idea') === '');
  await p.evaluate(() => { EXP_F.idea = ''; render(); });
  await card('points fidélité').locator('button[data-act="exp-open"]').click();
  await p.waitForSelector('.disc-edit');
  ok('Carte d’une fiche abandonnée : ouvre sa Learning Card', await p.evaluate(() => DISC.sel === 'f5' && DISC.hyp === 'h10' && DISC.tab === 'learn') && await p.locator('#disc-panel-learn').isVisible());
  await tab('experiences');
  ok('Kanban : aucun « sprint » dans l’onglet', await p.evaluate(() => { const k = S.jmode; S.jmode = Object.assign({}, k, { mode: 'kanban' }); render(); const t = isKanban() && $('#view').textContent; S.jmode = k; render(); return t && !/sprint/i.test(t); }));

  // 2. Aide : la même fenêtre que celle de la fiche
  ok('Aide : un bouton « Comment ça marche ? », celui de la fiche', await p.locator('#view [data-act="disc-guide"]', { hasText: 'Comment ça marche' }).count() === 1 && await p.locator('#view [data-act="exp-help"]').count() === 0);
  await p.locator('#view [data-act="disc-guide"]').click(); await p.waitForSelector('#disc-help');
  ok('Aide : « Test Card et Learning Card », ouverte sur la Test Card', (await p.textContent('.modal-back .modal')).includes('Test Card et Learning Card') && (await p.getAttribute('#disc-help [role="tab"][data-sec="test"]', 'aria-selected')) === 'true');
  await p.keyboard.press('Escape');

  // 3. Lien vers la fiche : Test Card (à lancer) ou Learning Card (apprise)
  await card('payer en 3 fois').locator('[data-act="exp-open"]').click();
  await p.waitForSelector('.disc-edit');
  ok('Lien de la carte « à lancer » : ouvre la fiche sur sa Test Card, bonne hypothèse', await p.evaluate(() => tab === 'discovery' && DISC.sel === 'f1' && DISC.hyp === 'h1' && DISC.tab === 'test') && await p.locator('#disc-panel-test').isVisible());
  await tab('experiences');
  await card('3 % cliqueront').locator('[data-act="exp-open"]').click();
  await p.waitForSelector('.disc-edit');
  ok('Lien d’une carte apprise : ouvre la Learning Card de la bonne hypothèse', await p.evaluate(() => DISC.hyp === 'h5' && DISC.tab === 'learn') && await p.locator('#disc-panel-learn').isVisible() && (await p.inputValue('[data-hyp="learned"]')).includes('cliquent'));
  await p.click('[data-act="disc-hyp-sel"][data-id="h1"]');

  // 4. Dates du test dans la fiche (Test Card)
  await p.click('#disc-tab-test');
  ok('Fiche : échéance et début du test', await p.locator('input[type="date"][data-hyp="start"]').count() === 1 && await p.locator('input[type="date"][data-hyp="end"]').count() === 1);
  await p.click('[data-act="disc-hyp-sel"][data-id="h2"]'); await p.click('#disc-tab-test');
  ok('Fiche : alerte sur la Test Card lancée sans critère', (await p.locator('#disc-panel-test .disc-hyp-alert').textContent()).includes('sans critère de réussite'));
  await p.click('[data-act="disc-hyp-sel"][data-id="h3"]'); await p.click('#disc-tab-test');
  ok('Fiche : alerte sur la Test Card dont la fin est passée', (await p.locator('#disc-panel-test .disc-hyp-alert').textContent()).includes('Date de fin passée sans verdict'));
  await p.click('[data-act="disc-hyp-sel"][data-id="h1"]'); await p.click('#disc-tab-test');
  ok('H1 : pas d’alerte tant qu’elle n’est pas lancée', await p.locator('#disc-panel-test .disc-hyp-alert').count() === 0);
  const today = await p.evaluate(() => todayS()), later = await p.evaluate(() => addDays(todayS(), 14));
  await p.fill('[data-hyp="start"]', today);
  await p.fill('[data-hyp="end"]', later);
  let s = await st();
  ok('Dates enregistrées sur l’hypothèse', s.discovery[0].hypotheses[0].start === today && s.discovery[0].hypotheses[0].end === later);
  ok('Lancée sans critère : alerte dans la fiche', (await p.locator('#disc-panel-test .disc-hyp-alert').textContent()).includes('sans critère de réussite'));
  await p.fill('[data-hyp="criterion"]', 'Au moins 5 entretiens sur 8'); await p.locator('[data-hyp="criterion"]').blur();
  ok('Critère saisi : l’alerte disparaît', await p.locator('#disc-panel-test .disc-hyp-alert').count() === 0);
  await p.fill('[data-hyp="end"]', await p.evaluate(() => addDays(todayS(), -1)));
  ok('Fin avant le début : refusée', (await st()).discovery[0].hypotheses[0].end === later && await p.locator('#toast .toast-msg', { hasText: 'avant' }).count() >= 1);

  // 5. Learning Card
  await p.click('#disc-tab-learn');
  await p.fill('[data-hyp="result"]', '6 sur 8');
  await p.click('[data-act="disc-seg"][data-k="verdict"][data-v="confirmed"]');
  await p.fill('[data-hyp="learned"]', 'que les clients veulent étaler au-delà de 300 €');
  await p.fill('[data-hyp="next"]', 'construire le paiement en 3 fois');
  await p.waitForTimeout(500);
  s = await st();
  ok('Learning Card enregistrée', s.discovery[0].hypotheses[0].learned === 'que les clients veulent étaler au-delà de 300 €' && s.discovery[0].hypotheses[0].next === 'construire le paiement en 3 fois' && s.discovery[0].hypotheses[0].verdict === 'confirmed');
  // Copier pour Jira : Learning Card des hypothèses confirmées
  await p.locator('[data-act="disc-copy"]').click();
  const c = await clip();
  ok('Copier pour Jira : appris et suite des hypothèses confirmées', c.includes('- Nous pensons que les clients veulent payer en 3 fois (6 sur 8) — Appris : que les clients veulent étaler au-delà de 300 € — Suite : construire le paiement en 3 fois'), c);
  ok('Copier pour Jira : Learning Card d’une hypothèse non confirmée absente', !c.includes('prestataire'));
  await p.screenshot({ path: SHOT + '/02-learning-card.png' });

  // 6. Export / import : les nouveaux champs voyagent, contrôlés
  const imp = await p.evaluate(() => discClean({ title: 'Importée', hypotheses: [
    { id: 'a', text: 'x', start: '2026-01-05', end: 'pas une date', learned: 'appris', next: 'suite', name: 'Test A', owner: 'Léa', metric: 'clics', learnedOn: '2026-02-01', cost: 'low', reliab: 'high', verdict: 'confirmed' }, { id: 'b', text: 'ancienne' }] }).hypotheses);
  ok('Import : dates contrôlées, Learning Card gardée, ancienne forme tolérée', imp[0].start === '2026-01-05' && imp[0].end === '' && imp[0].learned === 'appris' && imp[0].next === 'suite'
    && imp[0].name === 'Test A' && imp[0].owner === 'Léa' && imp[0].metric === 'clics' && imp[0].learnedOn === '2026-02-01' && imp[0].cost === 'low' && imp[0].reliab === 'high'
    && imp[1].start === '' && imp[1].learned === '' && imp[1].name === '' && imp[1].cost === '');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('[data-act="disc-export"]').click()]);
  const out = JSON.parse(fs.readFileSync(await dl.path(), 'utf8')).fiches[0].hypotheses[0];
  ok('Export : dates et Learning Card', out.start === today && out.end === later && out.learned.startsWith('que les clients') && out.next === 'construire le paiement en 3 fois');

  // 7. Accueil : ligne de résumé des expériences
  await tab('home');
  const home = (await p.textContent('#home-exp')).replace(/\s+/g, ' ');
  ok('Accueil : tests en cours, à lancer et alertes', home.includes('2 en cours') && home.includes('1 à lancer') && home.includes('2 alertes'), home);
  await p.locator('#home-discovery [data-act="goto"][data-tab="experiences"]').click();
  ok('Accueil : bouton vers le tableau des expériences', await p.locator('#exp-board').count() === 1);
  ok('Tableau à jour après la saisie dans la fiche', (await colTxt('done')).includes('payer en 3 fois') && (await colTxt('done')).includes('construire le paiement en 3 fois'));
  // Aucune Test Card : l'état vide dit quoi faire
  await p.evaluate(() => { S.discovery = []; save(); render(); });
  ok('Sans Test Card : l’état vide dit quoi faire', (await p.textContent('#view')).includes('Aucune Test Card') && (await p.textContent('#view .empty')).includes('écrivez sa Test Card') && await p.locator('#exp-board .exp-card').count() === 0);
  await tab('home');
  ok('Accueil sans Test Card : pas de ligne d’expériences', await p.locator('#home-exp').count() === 0);

  ok('Aucune écriture vers Jira, aucun appel à l’IA', !(await readLog()).some(l => l.p === '/api/jira/wsjf' || l.p.startsWith('/api/invest')) && (await readLog()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
