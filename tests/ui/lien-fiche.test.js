// Lien entre une fiche Discovery et son ticket Jira (issue #195) : clé invalide signalée et non liée (frise, liste,
// Accueil, fil rouge), doublon de clé entre fiches signalé sans bloquer, bilan qui suit les critères de succès retouchés
// (mesure orpheline affichée « Critère retiré », effaçable). Issue #197 : lier la fiche à un ticket du backlog lu, « Prête pour le backlog »,
// fiches validées qui attendent leur ticket. Lecture seule : aucune écriture vers Jira.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/lien-fiche', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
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
  const txt = async q => ((await p.textContent(q)) || '').replace(/\s+/g, ' ');
  const fiche = id => p.evaluate(i => S.discovery.find(f => f.id === i), id);
  const item = name => p.locator('.disc-item', { has: p.locator('.disc-t', { hasText: new RegExp('^' + name + '$') }) });
  const open = async name => { await item(name).click(); await p.evaluate(() => { ['#disc-ctx', '#disc-prep'].forEach(q => { const d = $(q); if (d) d.open = true; }); }); };
  const key = async k => { await p.fill('#disc-jiraKey', k); await p.locator('#disc-jiraKey').blur(); };
  const pathStates = () => p.$$eval('.disc-path li:not(.idle)', l => l.map(x => x.classList.contains('done') ? 'done' : x.classList.contains('todo') ? 'todo' : x.classList.contains('on') ? 'on' : '').join(','));
  const row = i => p.locator('#disc-bilan .disc-bil:not(.disc-bil-orph)').nth(i);
  const pill = name => item(name).locator('.disc-st.bilan');

  // 0. Connexion Jira et lecture du backlog (PAY-15 : Feature terminée, PAY-10 : Feature en cours)
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });

  // Fiches de départ : A validée liée à PAY-10, B à cadrer, C abandonnée liée à PAY-20, D livrée (PAY-15) avec deux critères ;
  // A est le test d'une idée du plan d'exploration (fil rouge)
  await p.evaluate(() => {
    const base = (id, title, o) => Object.assign({ id, title, problem: 'Un problème', persona: '', job: { when: '', want: '', so: '' }, outcome: '', solution: '', behaviors: '', outOfScope: '', success: '',
      hypotheses: [], decisions: [], status: 'explore', jiraKey: '', analysisKey: '', created: Date.now(), updated: Date.now() }, o);
    S.discovery = [base('fa', 'Fiche A', { status: 'valid', jiraKey: 'PAY-10' }), base('fb', 'Fiche B'), base('fc', 'Fiche C', { status: 'drop', jiraKey: 'PAY-20' }),
      base('fd', 'Fiche D', { status: 'valid', jiraKey: 'PAY-15', success: 'Temps d’affichage < 2 s\nAdoption : 60 %' })];
    S.opp = { plans: [{ id: 'p1', outcome: { text: 'Plus de ventes', metric: '' }, nodes: [{ id: 'pb', kind: 'opp', parent: '', text: 'Panier abandonné', interviews: [], fiches: [], order: 0, created: 1 },
      { id: 'id1', kind: 'idea', parent: 'pb', text: 'Payer en trois fois', interviews: [], fiches: ['fa'], order: 0, created: 1 }] }] };
    save(); render();
  });
  await tab('discovery');

  // 1. Clé invalide : signalée, conservée dans le champ, non liée
  await open('Fiche B');
  await key(' pay 12 ');
  ok('Clé invalide : message sous le champ, saisie conservée et normalisée', (await txt('#disc-jira')).includes('« PAY12 » n’a pas la forme d’une clé Jira')
    && (await p.inputValue('#disc-jiraKey')) === 'PAY12' && (await fiche('fb')).jiraKey === 'PAY12', await txt('#disc-jira'));
  ok('Clé invalide : champ marqué invalide et décrit par le message', (await p.getAttribute('#disc-jiraKey', 'aria-invalid')) === 'true' && (await p.getAttribute('#disc-jiraKey', 'aria-describedby')) === 'disc-jira');
  ok('Clé invalide : « Créer dans Jira » pas faite, dit « à corriger »', (await pathStates()) === 'on,,,' && (await txt('.disc-path')).includes('Clé Jira à corriger'), await pathStates());
  ok('Clé invalide : pas de clé affichée dans la liste', await item('Fiche B').locator('.disc-key').count() === 0);
  await p.evaluate(() => render());
  ok('Clé invalide : toujours là après un nouveau rendu', (await p.inputValue('#disc-jiraKey')) === 'PAY12' && (await p.getAttribute('#disc-jiraKey', 'aria-invalid')) === 'true');
  await p.screenshot({ path: SHOT + '/01-cle-invalide.png', fullPage: true });

  // 2. Minuscules et espaces corrigés ; doublon avec une autre fiche signalé, sans bloquer
  await key(' pay-10 ');
  ok('Clé en minuscules corrigée, plus marquée invalide', (await p.inputValue('#disc-jiraKey')) === 'PAY-10' && (await p.getAttribute('#disc-jiraKey', 'aria-invalid')) === null);
  const dup = await txt('#disc-jira');
  ok('Doublon : signalé avec un lien vers l’autre fiche', dup.includes('PAY-10 est déjà liée à une autre fiche') && await p.locator('#disc-jira [data-act="disc-open"][data-id="fa"]').count() === 1, dup);
  ok('Doublon : non bloquant (clé gardée, ③ faite)', (await fiche('fb')).jiraKey === 'PAY-10' && (await pathStates()).split(',')[2] === 'done', await pathStates());
  await p.screenshot({ path: SHOT + '/02-doublon.png', fullPage: true });
  await p.click('#disc-jira [data-act="disc-open"][data-id="fa"]');
  ok('Le lien ouvre l’autre fiche, qui signale aussi le doublon', (await p.inputValue('[data-disc="title"]')) === 'Fiche A' && (await txt('#disc-jira')).includes('« Fiche B »'));
  await open('Fiche B');
  await key('PAY-20');
  ok('Fiche abandonnée sur la même clé : pas de doublon signalé', !(await txt('#disc-jira')).includes('déjà liée'), await txt('#disc-jira'));
  await key('PAY-11');

  // 3. Clé invalide sur une fiche validée : Accueil et fil rouge ne la comptent pas comme ticket
  await open('Fiche A');
  await key('pay x');
  await tab('home');
  ok('Accueil : fiche validée dont la clé est à corriger', (await txt('#view')).includes('validée, clé Jira à corriger'));
  await p.evaluate(() => { localStorage.setItem('opo-opp-view', 'thread'); OPP_UI.view = undefined; });
  await tab('opportunities');
  const fr = await txt('#view');
  ok('Fil rouge : clé invalide dite à corriger, pas de ticket', fr.includes('clé « PAYX » à corriger') && !fr.includes('absent du backlog lu'), fr.slice(0, 400));
  await tab('discovery'); await open('Fiche A'); await key('PAY-10');

  // 4. Bilan : la mesure suit le critère retouché
  await open('Fiche D');
  await row(0).locator('[data-bil="value"]').fill('1,4 s');
  await row(0).locator('[data-bil="verdict"]').selectOption('met');
  await row(1).locator('[data-bil="value"]').fill('45 %');
  await row(1).locator('[data-bil="verdict"]').selectOption('partial');
  ok('Bilan saisi : « Bilan fait »', await pill('Fiche D').count() === 1);
  await p.fill('#disc-success', 'Temps d’affichage < 2 secondes\nAdoption : 60 %'); await p.locator('#disc-success').blur();
  let d = await fiche('fd');
  ok('Critère reformulé : mesure et verdict suivent', (await row(0).locator('[data-bil="value"]').inputValue()) === '1,4 s' && (await row(0).locator('[data-bil="verdict"]').inputValue()) === 'met'
    && d.review.some(r => r.crit === 'Temps d’affichage < 2 secondes' && r.verdict === 'met'), JSON.stringify(d.review));
  ok('Critère reformulé : « Bilan fait » reste', await pill('Fiche D').count() === 1 && await p.locator('.disc-bil-orph').count() === 0);
  // Frappe au clavier, caractère par caractère
  await p.locator('#disc-success').focus(); await p.keyboard.press('Control+End'); await p.keyboard.type(' des gestionnaires'); await p.locator('#disc-success').blur();
  d = await fiche('fd');
  ok('Correction tapée au clavier : la mesure suit', (await row(1).locator('[data-bil="verdict"]').inputValue()) === 'partial' && d.review.some(r => r.crit === 'Adoption : 60 % des gestionnaires' && r.value === '45 %'), JSON.stringify(d.review));

  // 5. Critère retiré : mesure orpheline affichée, puis effacée
  await p.fill('#disc-success', 'Temps d’affichage < 2 secondes'); await p.locator('#disc-success').blur();
  const orph = await txt('#disc-bilan');
  ok('Critère retiré : ligne « Critère retiré » avec sa mesure', await p.locator('.disc-bil-orph').count() === 1 && orph.includes('Critère retiré · Adoption : 60 % des gestionnaires') && orph.includes('45 %') && orph.includes('Partiel'), orph);
  ok('Critère retiré : « Bilan fait » sur les critères restants', await pill('Fiche D').count() === 1);
  await p.screenshot({ path: SHOT + '/03-critere-retire.png', fullPage: true });
  // Plusieurs critères changés d'un coup : pas de rapprochement hasardeux, la mesure devient orpheline
  await p.fill('#disc-success', 'Nouveau critère 1\nNouveau critère 2'); await p.locator('#disc-success').blur();
  ok('Critères remplacés et nombre changé : mesures orphelines, bilan à faire', await p.locator('.disc-bil-orph').count() === 2 && await pill('Fiche D').count() === 0);
  // Rechargement : mesures orphelines conservées
  await p.evaluate(() => flushSave());
  await p.reload(); await p.waitForFunction(() => typeof S !== 'undefined' && S.discovery.length === 4);
  await tab('discovery'); await open('Fiche D');
  ok('Après rechargement : mesures orphelines toujours affichées', await p.locator('.disc-bil-orph').count() === 2);
  const [ex] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="disc-export"]')]);
  const exF = JSON.parse(fs.readFileSync(await ex.path(), 'utf8')).fiches[0];
  ok('Export : mesures orphelines incluses', exF.review.length === 2 && exF.review.some(r => r.value === '45 %'), JSON.stringify(exF.review));
  await p.locator('.disc-bil-orph [data-act="disc-rev-drop"]').first().click();
  d = await fiche('fd');
  ok('Effacer : la mesure orpheline disparaît, l’autre reste', await p.locator('.disc-bil-orph').count() === 1 && d.review.length === 1, JSON.stringify(d.review));

  // 6. Ancienne fiche (bilan rangé par texte) : reprise sans manipulation
  await p.evaluate(() => { S.discovery.push({ id: 'fe', title: 'Fiche E', success: 'Critère ancien', jiraKey: 'PAY-15', status: 'valid', review: [{ crit: 'Critère ancien', value: '12', verdict: 'met', date: '2026-09-01' }] }); save(); render(); });
  await open('Fiche E');
  ok('Ancienne fiche : bilan repris, « Bilan fait »', (await row(0).locator('[data-bil="value"]').inputValue()) === '12' && await pill('Fiche E').count() === 1 && await p.locator('.disc-bil-orph').count() === 0);

  // 7. Lier à un ticket du backlog lu (#197) : liste du niveau Feature, recherche, choix, délier ; aucune requête Jira
  const jiraReqs = async () => (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p.startsWith('/api/jira/')).length;
  const req0 = await jiraReqs();
  await open('Fiche B');
  await p.click('[data-act="disc-unlink"]');
  ok('Délier : clé retirée, ③ plus faite, bouton « Délier » disparu', (await fiche('fb')).jiraKey === '' && (await pathStates()).split(',')[2] !== 'done' && await p.locator('[data-act="disc-unlink"]').count() === 0, await pathStates());
  await p.click('[data-act="disc-pick"]');
  await p.waitForSelector('.disc-pick-modal');
  const want = await p.evaluate(() => Object.values(S.issues).filter(i => !i.subtask && i.level === 1 && i.type === lvl1Label()).map(i => i.key).sort());
  const got = (await p.$$eval('.disc-pick-i', l => l.map(x => x.dataset.key))).sort();
  ok('Liste : tous les tickets du niveau Feature lus, et eux seuls', want.length > 1 && JSON.stringify(want) === JSON.stringify(got), JSON.stringify([want, got]));
  const has = await p.$$eval('.disc-pick-i', l => l.map(x => !!x.querySelector('.disc-pick-has')));
  ok('Liste : tickets sans fiche d’abord, ticket déjà lié marqué avec sa fiche', has.indexOf(true) > 0 && has.slice(has.indexOf(true)).every(Boolean)
    && (await txt('.disc-pick-i[data-key="PAY-10"]')).includes('déjà liée à « Fiche A »') && (await txt('.disc-pick-i[data-key="PAY-15"]')).includes('« Fiche D »') && !(await txt('.disc-pick-i[data-key="PAY-15"]')).includes('Fiche C'));
  ok('Liste : la recherche a le focus', await p.evaluate(() => document.activeElement.id === 'disc-pick-q'));
  await p.fill('#disc-pick-q', 'pay-15');
  ok('Recherche par clé', JSON.stringify(await p.$$eval('.disc-pick-i', l => l.map(x => x.dataset.key))) === '["PAY-15"]' && (await txt('#disc-pick-n')).startsWith('1 ticket trouvé'));
  const title = await p.evaluate(() => iss('PAY-10').summary.split(' ').slice(-1)[0].toLowerCase());
  await p.fill('#disc-pick-q', title);
  ok('Recherche par titre', (await p.$$eval('.disc-pick-i', l => l.map(x => x.dataset.key))).includes('PAY-10'), title);
  await p.fill('#disc-pick-q', 'zzzz introuvable');
  ok('Recherche sans résultat : dit', await p.locator('.disc-pick-i').count() === 0 && (await txt('#disc-pick-n')).includes('Aucun ticket ne correspond'));
  await p.fill('#disc-pick-q', 'PAY-15');
  await p.click('.disc-pick-i[data-key="PAY-15"]');
  ok('Choix : même effet qu’une saisie (clé, ③ faite, doublon signalé)', await p.locator('.disc-pick-modal').count() === 0 && (await fiche('fb')).jiraKey === 'PAY-15' && (await p.inputValue('#disc-jiraKey')) === 'PAY-15'
    && (await pathStates()).split(',')[2] === 'done' && (await txt('#disc-jira')).includes('PAY-15 est déjà liée à'), [await p.locator('.disc-pick-modal').count(), (await fiche('fb')).jiraKey, await p.inputValue('#disc-jiraKey'), await txt('#disc-jira')].join(' | '));
  ok('Choix : lien vers le détail du ticket', await p.locator('#disc-jira [data-act="open"][data-key="PAY-15"]').count() === 1);
  ok('Lier, chercher, délier : aucune requête vers Jira', (await jiraReqs()) === req0);
  await p.click('[data-act="disc-unlink"]');

  // 8. « Prête pour le backlog » sur une fiche validée : ce qui manque, sans bloquer
  await open('Fiche A');
  await p.fill('#disc-behaviors', 'Le client doit pouvoir payer en trois fois');
  const rd = await txt('#disc-ready');
  ok('Fiche validée incomplète : ce qui manque est dit', rd.includes('Pas encore prête pour le backlog') && rd.includes('solution retenue') && rd.includes('critères de succès') && !rd.includes('comportements attendus'), rd);
  ok('Contrôle non bloquant : « Copier pour Jira » reste disponible', await p.locator('[data-act="disc-copy"]').count() === 1);
  await p.fill('#disc-solution', 'Paiement en trois fois sans frais'); await p.fill('#disc-outOfScope', 'Paiement en dix fois'); await p.fill('#disc-success', 'Conversion + 5 %');
  ok('Fiche complétée : « Prête pour le backlog », sans recharger', (await txt('#disc-ready')).includes('Prête pour le backlog : les quatre rubriques'));
  await open('Fiche B');
  ok('Fiche non validée : pas de contrôle', await p.locator('#disc-ready').count() === 0);

  // 9. Fiches validées qui attendent leur ticket : Accueil et Plan d'exploration, avec lien direct
  await open('Fiche A'); await p.click('[data-act="disc-unlink"]');
  await tab('home');
  const hw = await txt('#home-disc-wait');
  ok('Accueil : fiche validée sans ticket comptée, avec son lien', hw.includes('1 fiche validée attend son ticket') && hw.includes('« Fiche A »'), hw);
  await p.click('#home-disc-wait [data-act="disc-open"]');
  ok('Le lien ouvre la fiche', (await p.inputValue('[data-disc="title"]')) === 'Fiche A');
  await tab('opportunities');
  ok('Plan d’exploration : même indicateur', (await txt('#opp-disc-wait')).includes('1 fiche validée attend son ticket'));
  await tab('discovery'); await open('Fiche A'); await key('PAY-10');
  await tab('home');
  ok('Ticket lié : plus d’indicateur', await p.locator('#home-disc-wait').count() === 0);

  // 10. Backlog pas encore lu : le choix est refusé avec une explication, la saisie libre reste
  await p.evaluate(() => { S.issues = {}; S.order = []; invalidateModel(); render(); });
  await tab('discovery'); await open('Fiche B');
  ok('Backlog non lu : bouton marqué indisponible', (await p.getAttribute('[data-act="disc-pick"]', 'aria-disabled')) === 'true');
  await p.click('[data-act="disc-pick"]', { force: true });
  ok('Backlog non lu : explication, pas de liste', await p.locator('.disc-pick-modal').count() === 0 && (await txt('#toast')).includes('pas encore été lu'), await txt('#toast'));

  ok('Aucune écriture vers Jira', !(await readLog()).some(l => l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint') && (await readLog()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
