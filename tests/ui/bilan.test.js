// Bilan après livraison : étape ⑤ « Mesurer » d'une fiche de cadrage, quand son ticket Jira est terminé
// dans le backlog lu (lecture seule). Valeur mesurée, verdict et date par critère de succès, pastille
// « Bilan fait », ligne de l'Accueil, export / import de la fiche.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/bilan', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const mock = v => fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: v }), headers: { 'Content-Type': 'application/json' } });
(async () => {
  await mock('');
  const b = await chromium.launch();
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const st = () => p.evaluate(() => S);
  const cur = () => p.evaluate(() => discCur());
  const pathStates = () => p.$$eval('.disc-path li:not(.idle)', l => l.map(x => x.classList.contains('done') ? 'done' : x.classList.contains('todo') ? 'todo' : x.classList.contains('on') ? 'on' : '').join(','));
  // Fiche de la liste par son titre exact ; pastille « Bilan fait » de cette fiche
  const item = name => p.locator('.disc-item', { has: p.locator('.disc-t', { hasText: new RegExp('^' + name + '$') }) });
  const pill = name => item(name).locator('.disc-st.bilan');
  const row = i => p.locator('#disc-bilan .disc-bil').nth(i);
  const openCtx = () => p.evaluate(() => { ['#disc-ctx', '#disc-prep'].forEach(q => { const d = $(q); if (d) d.open = true; }); });
  const key = async k => { await openCtx(); await p.fill('[data-disc="jiraKey"]', k); await p.locator('[data-disc="jiraKey"]').blur(); };
  const sync = async () => {
    const at = await p.evaluate(() => S.lastSync);
    await tab('jira'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.locator('.panel [data-act="jira-sync"]').click();
    await p.waitForFunction(a => !jiraBusy && S.lastSync && S.lastSync !== a, at, { timeout: 15000 });
  };
  const today = process.env.PRISM_TEST_TODAY || new Date().toLocaleDateString('sv-SE');   // date figée par le faux serveur

  // 0. Connexion Jira et lecture du backlog (PAY-15 : Feature terminée, PAY-10 : Feature en cours)
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  ok('Backlog du faux serveur : PAY-15 terminée, PAY-10 en cours', await p.evaluate(() => iss('PAY-15').cat === 'done' && iss('PAY-10').cat !== 'done'));

  // 1. Fiche sans ticket lié : parcours en 4 étapes, aucun bilan
  await tab('discovery');
  await p.locator('[data-act="disc-new"]').first().click();
  await p.fill('[data-disc="title"]', 'Tableau de bord des ventes');
  await openCtx(); await p.fill('[data-disc=\"problem\"]', 'Les gestionnaires ne voient pas leurs ventes du jour.');
  await openCtx(); await p.fill('[data-disc=\"success\"]', 'Temps d’affichage < 2 s\nAdoption : 60 % des gestionnaires\n<img src=x onerror="window.__bil=1">Critère piégé');
  ok('Sans ticket lié : parcours en 4 étapes, pas de bilan', await p.locator('.disc-path li:not(.idle)').count() === 4 && await p.locator('#disc-bilan').count() === 0);
  // 2. Ticket lié mais en cours : rien de plus
  await key('PAY-10');
  ok('Ticket lié en cours : toujours 4 étapes, pas de bilan', await p.locator('.disc-path li:not(.idle)').count() === 4 && await p.locator('#disc-bilan').count() === 0
    && (await pathStates()) === 'done,todo,done,on', await pathStates());
  // Ticket lié absent du backlog lu : rien, sans erreur
  await key('ZZZ-9');
  ok('Ticket absent du backlog lu : pas de bilan, pas d’erreur', await p.locator('.disc-path li:not(.idle)').count() === 4 && await p.locator('#disc-bilan').count() === 0 && !errors.length);
  await tab('home');
  ok('Accueil : pas de ligne « livrés sans bilan » sans ticket terminé', await p.locator('#home-bilan').count() === 0);

  // 3. Ticket lié terminé : étape ⑤ « Mesurer », sans recharger
  await tab('discovery');
  await key('PAY-15');
  const steps = await p.locator('.disc-path li').allTextContents();
  const n5 = await p.locator('.disc-path li').nth(4).locator('.step-no').textContent().catch(() => '');
  ok('Ticket terminé : étape 5 « Mesurer » ajoutée à la frise (numéro dans un rond)', steps.length === 5 && steps[4].includes('Mesurer') && n5 === '5', steps.join(' | '));
  ok('Étape ⑤ pas en évidence tant qu’une étape précédente est à faire', (await pathStates()) === 'done,todo,done,on,', await pathStates());
  ok('Section du bilan : ticket nommé par son type Jira, une ligne par critère', await p.locator('#disc-bilan').count() === 1
    && (await p.textContent('#disc-bilan')).includes('Feature PAY-15') && await p.locator('#disc-bilan .disc-bil').count() === 3, (await p.textContent('#disc-bilan')).replace(/\s+/g, ' ').slice(0, 200));
  ok('Critère échappé', await p.locator('#disc-bilan img').count() === 0 && !(await p.evaluate(() => window.__bil)) && (await p.textContent('#disc-bilan')).includes('<img src=x'));
  ok('Le bilan s’affiche sous les cartes, sans barre de repères', await p.locator('.disc-nav').count() === 0 && await p.evaluate(() => !!$('#disc-bilan') && $('#disc-prep').compareDocumentPosition($('#disc-rev')) & Node.DOCUMENT_POSITION_FOLLOWING));
  ok('Le bilan est sous le bandeau « Copier pour Jira », pas au-dessus', await p.evaluate(() => !!($('.disc-prep-wrap .tc-cta').compareDocumentPosition($('#disc-rev')) & Node.DOCUMENT_POSITION_FOLLOWING)) && await p.locator('.tc-cta [data-act="disc-copy"]').count() === 1);
  // Partie des cartes repliable
  ok('Cartes : bloc « Test Card et Learning Card » déplié par défaut, avec son résumé', await p.evaluate(() => $('#disc-cards').open && $('#disc-cards-sum').textContent.length > 0));
  await p.click('#disc-cards > summary');
  ok('Cartes : repli au clic sur le titre, contenu masqué, état mémorisé', await p.evaluate(() => !$('#disc-cards').open && DISC.cards === false) && !(await p.locator('#disc-panel-test').isVisible()));
  await p.evaluate(() => render());
  ok('Cartes : le repli survit à un nouveau rendu', await p.evaluate(() => !$('#disc-cards').open));
  await p.evaluate(() => discGo('learn'));
  ok('Aller à une carte (frise, rappel) redéplie le bloc', await p.evaluate(() => $('#disc-cards').open && DISC.cards === true));

  await p.locator('.disc-path li').nth(4).locator('[data-act="disc-go"]').click();
  ok('Clic sur ⑤ Mesurer : défile jusqu’au bilan, visible', await p.evaluate(() => { const r = $('#disc-bilan').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; }));
  ok('Pas encore de puce « Bilan fait »', await pill('Tableau de bord des ventes').count() === 0);
  // Découpage et validation faits : ⑤ devient la prochaine étape
  await p.evaluate(() => { const f = discCur(); f.status = 'valid'; f.analysisKey = 'factice'; S.invClosed.push({ id: 'c1', featureKey: 'factice', title: '', at: new Date().toISOString(), reopenedAt: '', stories: [], rejectedByQuality: [], requirements: [], coverage: [] }); save(); render(); });
  ok('Discovery terminée : ⑤ « Mesurer » en évidence, Discovery toujours terminée', (await pathStates()) === 'done,done,done,done,on'
    && (await p.textContent('#disc-end')).startsWith('Discovery terminée') && await item('Tableau de bord des ventes').locator('.disc-st.done').count() === 1, await pathStates());
  ok('Discovery terminée : plus de bouton « Copier pour Jira », la description reste résumée', await p.locator('[data-act="disc-copy"]').count() === 0 && (await p.textContent('#disc-copyinfo')).includes('Description du ticket') && await p.locator('#disc-warn').count() === 0);
  await tab('home');
  const hb = (await p.textContent('#home-bilan')).replace(/\s+/g, ' ');
  ok('Accueil : ligne des tickets livrés sans bilan, avec lien vers la fiche', hb.includes('1 ticket Feature livré sans bilan') && hb.includes('Tableau de bord des ventes')
    && await p.locator('#home-bilan [data-act="disc-open"]').count() === 1, hb);
  await p.screenshot({ path: SHOT + '/01-accueil.png', fullPage: true });
  await p.click('#home-bilan [data-act="disc-open"]');
  ok('Le lien de l’Accueil ouvre la fiche', await p.locator('nav.tabs button.on[data-tab="discovery"]').count() === 1 && (await p.inputValue('[data-disc="title"]')) === 'Tableau de bord des ventes');

  // 4. Saisie du bilan : valeur, verdict (date du jour proposée), date
  await row(0).locator('[data-bil="value"]').fill('1,4 s');
  await row(0).locator('[data-bil="verdict"]').selectOption('met');
  let f = await cur();
  ok('Valeur et verdict enregistrés, date du jour proposée', f.review.length === 1 && f.review[0].crit === 'Temps d’affichage < 2 s' && f.review[0].value === '1,4 s'
    && f.review[0].verdict === 'met' && f.review[0].date === today && (await row(0).locator('[data-bil="date"]').inputValue()) === today, JSON.stringify(f.review));
  await row(1).locator('[data-bil="value"]').fill('45 %');
  await row(1).locator('[data-bil="date"]').fill('2026-10-01'); await row(1).locator('[data-bil="date"]').blur();
  await row(1).locator('[data-bil="verdict"]').selectOption('partial');
  f = await cur();
  ok('Date saisie gardée quand le verdict arrive ensuite', f.review.find(r => r.crit.startsWith('Adoption')).date === '2026-10-01');
  ok('Bilan incomplet : pas de pastille, ⑤ toujours à faire', await pill('Tableau de bord des ventes').count() === 0 && (await pathStates()) === 'done,done,done,done,on');
  await row(2).locator('[data-bil="verdict"]').selectOption('missed');
  ok('Chaque critère a un verdict : pastille « Bilan fait » et ⑤ faite', await pill('Tableau de bord des ventes').count() === 1 && (await pill('Tableau de bord des ventes').textContent()) === 'Bilan fait'
    && (await pathStates()) === 'done,done,done,done,done', await pathStates());
  const sum = await p.textContent('#disc-bilan-sum');
  ok('Résumé du bilan : 1 atteint, 1 partiel, 1 non atteint', sum.includes('1 atteint') && sum.includes('1 partiel') && sum.includes('1 non atteint'), sum);
  await p.screenshot({ path: SHOT + '/02-bilan.png', fullPage: true });
  await tab('home');
  ok('Accueil : plus de ligne une fois le bilan fait', await p.locator('#home-bilan').count() === 0);
  await tab('discovery');

  // 5. Critères modifiés après coup : le bilan suit le texte des critères
  await openCtx(); await p.fill('[data-disc=\"success\"]', 'Temps d’affichage < 2 s\nAdoption : 60 % des gestionnaires\n<img src=x onerror="window.__bil=1">Critère piégé\nMoins d’appels au support');
  await p.locator('[data-disc="success"]').blur();
  await tab('wsjf'); await tab('discovery');
  ok('Nouveau critère : bilan de nouveau incomplet', await pill('Tableau de bord des ventes').count() === 0 && await p.locator('#disc-bilan .disc-bil').count() === 4
    && (await row(0).locator('[data-bil="value"]').inputValue()) === '1,4 s');
  await openCtx(); await p.fill('[data-disc=\"success\"]', 'Temps d’affichage < 2 s\nAdoption : 60 % des gestionnaires\n<img src=x onerror="window.__bil=1">Critère piégé');
  await tab('wsjf'); await tab('discovery');
  ok('Critère retiré : bilan de nouveau fait, mesures gardées', await pill('Tableau de bord des ventes').count() === 1);

  // 6. Rechargement : bilan conservé
  await p.evaluate(() => flushSave());
  await p.reload(); await p.waitForFunction(() => typeof S !== 'undefined' && S.discovery.length === 1);
  await tab('discovery');
  ok('Après rechargement : bilan conservé', await pill('Tableau de bord des ventes').count() === 1 && (await row(1).locator('[data-bil="value"]').inputValue()) === '45 %');

  // 7. Export / import de la fiche avec son bilan
  const [ex] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="disc-export"]')]);
  const exF = JSON.parse(fs.readFileSync(await ex.path(), 'utf8')).fiches[0];
  ok('Export : bilan inclus', Array.isArray(exF.review) && exF.review.length === 3 && exF.review.some(r => r.verdict === 'partial' && r.value === '45 %' && r.date === '2026-10-01'), JSON.stringify(exF.review));
  await p.setInputFiles('#file-disc', await ex.path());
  await p.waitForFunction(() => S.discovery.length === 2);
  let s = await st();
  ok('Import : bilan repris, pastille « Bilan fait »', s.discovery[0].review.length === 3 && s.discovery[0].jiraKey === 'PAY-15'
    && await p.locator('.disc-item').first().locator('.disc-st.bilan').count() === 1);
  const tmp = SHOT;
  fs.writeFileSync(tmp + '/piege.json', JSON.stringify({ app: 'outil-po', type: 'fiche-cadrage', version: 1, fiches: [
    { title: 'Piège bilan', success: 'Critère A', jiraKey: 'PAY-15', review: [{ crit: 'Critère A', value: { x: 1 }, verdict: 'pirate', date: 'hier' }, 'texte', null, { value: 'sans critère' }] },
    { title: 'Bilan sans ticket lu', success: 'Critère B', jiraKey: 'ZZZ-1', review: [{ crit: 'Critère B', value: '<b>12</b>', verdict: 'met', date: '2026-09-01' }] },
    { title: 'Ancienne fiche exportée', success: 'Critère C', jiraKey: 'PAY-15', review: 'pas une liste' }] }));
  await p.setInputFiles('#file-disc', tmp + '/piege.json');
  await p.waitForFunction(() => S.discovery.length === 5);
  s = await st();
  const pg = s.discovery.find(x => x.title === 'Piège bilan'), ns = s.discovery.find(x => x.title === 'Bilan sans ticket lu'), old = s.discovery.find(x => x.title === 'Ancienne fiche exportée');
  ok('Import contrôlé du bilan : valeurs ramenées aux valeurs sûres', pg.review.length === 1 && pg.review[0].crit === 'Critère A' && pg.review[0].value === '' && pg.review[0].verdict === '' && pg.review[0].date === ''
    && Array.isArray(old.review) && old.review.length === 0, JSON.stringify([pg.review, old.review]));
  await item('Bilan sans ticket lu').click();
  ok('Bilan commencé mais ticket pas lu : bilan affiché (rien n’est caché), texte échappé', await p.locator('#disc-bilan').count() === 1 && await p.locator('#disc-bilan b').count() === 0
    && (await row(0).locator('[data-bil="value"]').inputValue()) === '<b>12</b>' && (await p.textContent('#disc-bilan')).includes('ZZZ-1'));

  // 8. Fiche ancienne, enregistrée avant le bilan (pas de champ review, ou champ abîmé) : affichée sans erreur
  await p.evaluate(() => { S.discovery.push({ id: 'ancienne', title: 'Ancienne fiche', success: 'Un critère', jiraKey: 'PAY-15' }, { id: 'abimee', title: 'Fiche abîmée', success: 'Un critère', jiraKey: 'PAY-15', review: [null, 3, { crit: 5, verdict: 'x' }] }); render(); });
  await item('Ancienne fiche').click();
  ok('Fiche ancienne sans bilan : étape ⑤ et bilan vide', await p.locator('.disc-path li').count() === 5 && await p.locator('#disc-bilan .disc-bil').count() === 1);
  await row(0).locator('[data-bil="verdict"]').selectOption('met');
  ok('Fiche ancienne : bilan saisi', await pill('Ancienne fiche').count() === 1);
  await item('Fiche abîmée').click();
  ok('Fiche au bilan abîmé : affichée, pas de pastille', await p.locator('#disc-bilan .disc-bil').count() === 1 && await pill('Fiche abîmée').count() === 0);
  await tab('home');
  const hb2 = (await p.textContent('#home-bilan')).replace(/\s+/g, ' ');
  ok('Accueil : tickets livrés sans bilan comptés par fiche', hb2.includes('3 tickets Feature livrés sans bilan') && await p.locator('#home-bilan [data-act="disc-open"]').count() === 3, hb2);

  // 9. Jira à deux niveaux (Epic → Story) : le ticket est nommé « Epic »
  await mock('scrum'); await sync();
  ok('Hiérarchie Scrum : PAY-3 est une Epic terminée de niveau 1', await p.evaluate(() => iss('PAY-3').cat === 'done' && iss('PAY-3').level === 1 && lvl1Label() === 'Epic'));
  await tab('discovery');
  await item('Fiche abîmée').click();
  await key('PAY-3');
  ok('Ticket Epic : libellé venu de Jira', (await p.textContent('#disc-bilan')).includes('Epic PAY-3') && !(await p.textContent('#disc-bilan')).includes('Feature'), (await p.textContent('#disc-bilan')).replace(/\s+/g, ' ').slice(0, 200));
  await tab('home');
  ok('Accueil : libellé du niveau venu de Jira', (await p.textContent('#home-bilan')).includes('Epic'), await p.textContent('#home-bilan'));
  await mock('');

  ok('Aucune écriture vers Jira', !(await readLog()).some(l => l.p === '/api/jira/wsjf') && (await readLog()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
