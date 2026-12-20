// Onglet « Releases » (menu « Roadmap & releases », juste après « Roadmap ») : la prévision de release, autrefois
// panneau de l'onglet Roadmap ouvert par le bouton « Prévision de release », a son propre onglet. Même contenu
// (section #forecast), même fonctionnement ; liens croisés « Voir sur la frise » / « Releases » ; aide propre à
// l'onglet, avec renvoi depuis l'aide de la Roadmap ; invitation à connecter Jira tant que le backlog n'est pas lu.
// Le réglage ancien S.settings.forecast.show est conservé dans les données mais n'a plus d'effet. Aucune écriture vers Jira.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/onglet-releases', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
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
  const on = t => p.locator(`nav.tabs button.on[data-tab="${t}"]`).count();
  const text = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ');

  // 1. Menu « Roadmap & releases » : « Releases » juste après « Roadmap »
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  const menu = await p.$$eval('nav.tabs .tab-group', gs => gs.map(g => [...g.querySelectorAll('button[data-tab]')].map(x => `${x.dataset.tab}:${x.dataset.short}:${x.textContent.trim()}`)));
  const backlog = menu.find(l => l.some(x => x.startsWith('roadmap:'))) || [];
  const iR = backlog.findIndex(x => x.startsWith('roadmap:'));
  ok('Menu : « Releases » juste après « Roadmap »', backlog[iR + 1] === 'releases:Releases:Releases', backlog.join(' | '));

  // 2. Sans backlog lu : en-tête de l'onglet et invitation à connecter Jira
  await tab('releases');
  ok('Sans backlog : titre « Releases », aide et invitation à connecter Jira', await on('releases') === 1 && await p.locator('#view .page-head h2', { hasText: 'Releases' }).count() === 1
    && await p.locator('#view [data-act="rel-help"]').count() === 1 && await p.locator('#view [data-act="goto"][data-tab="jira"]').count() === 1 && await p.locator('#forecast').count() === 0, await text('#view'));

  // 3. Lecture du backlog
  await tab('jira');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const mvp = await p.evaluate(() => S.slices[0].id);

  // 4. Roadmap : plus de panneau de prévision ni de bouton « Prévision de release », même avec l'ancien réglage
  await p.evaluate(() => { S.settings.forecast.show = true; save(); });
  await tab('roadmap');
  ok('Roadmap : ni bouton « Prévision de release » ni panneau, même avec l’ancien réglage affiché', await p.locator('[data-act="fc-toggle"]').count() === 0 && await p.locator('#forecast').count() === 0
    && !(await text('#view .page-head')).includes('Prévision de release'));
  ok('Ancien réglage conservé dans les données', await p.evaluate(() => S.settings.forecast.show) === true);
  ok('Roadmap : bouton « Releases » dans l’en-tête', await p.locator('#view .page-head [data-act="goto"][data-tab="releases"]', { hasText: 'Releases' }).count() === 1);
  await p.click('#view .page-head [data-act="goto"][data-tab="releases"]');

  // 5. Onglet Releases : même tableau (#forecast), en-tête propre
  ok('« Releases » ouvre l’onglet Releases', await on('releases') === 1 && await p.locator('#forecast').count() === 1 && await p.locator('#forecast tr[data-fc]').count() > 0);
  ok('Onglet Releases : titre, « Voir sur la frise » et aide', await p.locator('#view .page-head h2', { hasText: 'Releases' }).count() === 1
    && await p.locator('#view .page-head [data-act="goto"][data-tab="roadmap"]', { hasText: 'Voir sur la frise' }).count() === 1 && await p.locator('#view .page-head [data-act="rel-help"]').count() === 1);
  const h2 = await p.$$eval('#view h2', l => l.map(x => x.textContent.trim()));
  ok('Onglet Releases : un seul titre (pas de « Prévision de release » en double sous « Releases »)', h2.length === 1 && h2[0] === 'Releases' && await p.locator('#forecast h2').count() === 0, h2.join(' | '));
  ok('Onglet Releases : pas de frise', await p.locator('#tl-scroll, .bar').count() === 0);
  // Fonctionnement inchangé : rattacher une Epic depuis le tableau, puis la retrouver sur la frise
  await p.locator(`#forecast select[data-fcadd="${mvp}"]`).selectOption('PAY-1');
  ok('Rattacher depuis l’onglet Releases (même tableau)', await p.locator('#forecast tr[data-fcitem="PAY-1"]').count() === 1 && await p.evaluate(() => S.local['PAY-1'].release) === mvp);
  // Règle métier : la ligne d'une release ne porte aucun chiffre d'avancement ni de reste, seulement une barre qui fait la
  // moyenne de l'avancement de ses Epics / Features (PAY-1 : 3 tickets terminés sur 15, soit 20 %)
  const relRow = p.locator(`#forecast tr[data-fc="s:${mvp}"]`);
  const relTxt = await relRow.evaluate(tr => ['prog', 'rest'].map(c => tr.querySelector(`td[data-c="${c}"]`).textContent.trim()));
  const bar = relRow.locator('td[data-c="prog"] .fc-bar');
  ok('Ligne de release : ni « tickets terminés », ni points, ni reste', relTxt.every(t => t === '') && !/\d+\s*(pts?|tickets?)\b/.test(await relRow.textContent()), JSON.stringify(relTxt));
  ok('Ligne de release : une barre, moyenne de ses Epics / Features (20 %), libellé accessible', await bar.count() === 1 && await bar.getAttribute('data-pct') === '20'
    && await bar.evaluate(e => e.querySelector('i').style.width) === '20%' && (await bar.getAttribute('aria-label')) === 'Avancement des Epics / Features : 20 %', await bar.getAttribute('aria-label'));
  // Deux Epics / Features : moyenne simple, non pondérée (PAY-12 rattachée à part : PAY-1 garde 3 / 10 = 30 %, PAY-12 0 / 5 = 0 %)
  await p.locator(`#forecast select[data-fcadd="${mvp}"]`).selectOption('PAY-12');
  ok('Release à deux Epics / Features : moyenne de leur avancement, (30 + 0) / 2 = 15 %', await bar.getAttribute('data-pct') === '15', await bar.getAttribute('data-pct'));
  // Une Epic / Feature terminée compte pour 100 % : (30 + 100) / 2 = 65 %
  await p.evaluate(() => { S.issues['PAY-12'].cat = 'done'; jiraDirty = true; save(); render(); });
  ok('Epic / Feature terminée comptée pour 100 % : (30 + 100) / 2 = 65 %', await bar.getAttribute('data-pct') === '65', await bar.getAttribute('data-pct'));
  ok('Epic / Feature terminée : sa colonne « Reste » est vide', (await p.textContent('#forecast tr[data-fcitem="PAY-12"] td[data-c="rest"]')).trim() === '');
  await p.evaluate(() => { S.issues['PAY-12'].cat = 'new'; delete L('PAY-12').release; jiraDirty = true; save(); render(); });
  // Release clôturée : barre pleine
  await p.evaluate(id => { relById(id).delivered = todayS(); save(); render(); }, mvp);
  ok('Release clôturée : barre pleine', await bar.getAttribute('data-pct') === '100');
  await p.evaluate(id => { relById(id).delivered = ''; save(); render(); }, mvp);
  await p.screenshot({ path: SHOT + '/onglet.png', fullPage: true });

  // 6. Aide propre à l'onglet
  await p.click('#view .page-head [data-act="rel-help"]');
  await p.waitForSelector('#rel-help');
  const helpTitle = await text('#modal-root .modal-back:last-child h3, #modal-root .modal-back:last-child .modal h2');
  const helpTabs = await p.$$eval('#rel-help [role="tab"]', l => l.map(x => x.textContent.trim()));
  ok('Aide de l’onglet Releases : sommaire', helpTabs.length >= 4 && ['Tient-on la release ?', 'Rattacher', 'Clôturer une release', 'Vélocité et calcul'].every(t => helpTabs.includes(t)), helpTabs.join(' | ') + ' / ' + helpTitle);
  await p.keyboard.press('Escape');

  // 7. « Voir sur la frise » ramène à la Roadmap, où l'Epic rattachée est dans son bandeau de release
  await p.click('#view .page-head [data-act="goto"][data-tab="roadmap"]');
  ok('« Voir sur la frise » ouvre la Roadmap', await on('roadmap') === 1 && await p.locator('#tl-scroll').count() === 1 && await p.locator('#forecast').count() === 0);

  // 8. Aide de la Roadmap : renvoi vers l'aide de l'onglet Releases
  await p.click('#view .page-head [data-act="rm-help"]');
  await p.click('#rm-help [role="tab"][data-sec="forecast"]');
  const fc = await text('#rm-help [role="tabpanel"][data-sec="forecast"]');
  ok('Aide de la Roadmap : la prévision renvoie à l’onglet Releases', fc.includes('onglet « Releases »') && await p.locator('#rm-help [data-act="rel-help"]').count() === 1, fc);
  await p.click('#rm-help [data-act="rel-help"]');
  ok('Renvoi : l’aide de l’onglet Releases s’ouvre à la place', await p.locator('#rel-help').count() === 1 && await p.locator('#rm-help').count() === 0);
  await p.keyboard.press('Escape');

  // 9. Liens vers l'onglet : Sprint review, Réglages
  ok('Sprint review : lien vers l’onglet Releases', await p.evaluate(() => rvRelHTML().includes('data-tab="releases"') && !rvRelHTML().includes('data-tab="roadmap"')));
  await tab('settings');
  ok('Réglages : la vélocité renvoie à l’onglet Releases', (await text('#view')).includes('onglet Releases'));

  // 10. Légende des voyants repliable : dépliée à la première visite (et le reste pendant la visite, malgré les rendus),
  // repliée aux visites suivantes ; l'état choisi pendant la visite survit aux rendus
  await tab('releases');
  const leg = p.locator('#forecast details.fc-legend-box');
  ok('Légende : dans un bloc repliable « Légende des voyants », dépliée à la première visite (après plusieurs rendus)', await leg.count() === 1
    && (await leg.locator('summary').textContent()).trim() === 'Légende des voyants' && await leg.evaluate(d => d.open) && await p.locator('#forecast .fc-legend li').count() === 7);
  ok('Légende : première visite notée dans ce navigateur (opo-fc-legend)', await p.evaluate(() => localStorage.getItem('opo-fc-legend')) === 'vue');
  await leg.locator('summary').click();
  await p.evaluate(() => render());
  ok('Légende repliée par l’utilisateur : reste repliée après un rendu', !(await leg.evaluate(d => d.open)));
  await leg.locator('summary').click();
  await p.evaluate(() => render());
  ok('Légende rouverte : reste dépliée après un rendu', await leg.evaluate(d => d.open));
  await p.reload(); await p.waitForSelector('nav.tabs');
  await tab('releases'); await p.waitForSelector('#forecast');
  ok('Visite suivante : légende repliée, toujours lisible en la dépliant', await leg.count() === 1 && !(await leg.evaluate(d => d.open))
    && (await p.textContent('#forecast .fc-legend')).includes('En avance'));
  await leg.locator('summary').click();
  ok('Visite suivante : la légende se déplie au clic', await leg.evaluate(d => d.open) && await p.locator('#forecast .fc-legend li').first().isVisible());

  // 11. Lecture seule
  const log = (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint');
  ok('Aucune écriture vers Jira', log.length > 0 && log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
