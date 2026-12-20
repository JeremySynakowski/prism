// Onglet Suivi du sprint (menu Sprint, entre Sprint planning et Sprint review) : sprint en cours, objectif, jours
// restants, avancement (points, tickets) face à l'engagement figé au sprint planning (engagés terminés / en cours / à faire,
// ajoutés, retirés), rythme, tickets à surveiller, état vide sans sprint actif, lien vers la Sprint review. Variante « sprint » du
// faux serveur (Sprint 12 actif : début il y a 12 jours, fin dans 2 jours, soit 10 jours ouvrés de sprint, le 23/10 au 06/11 avec la date du jour figée). Lecture seule : aucune requête Jira de plus.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/suivi', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: 'sprint' }), headers: { 'Content-Type': 'application/json' } });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ');
  const items = sel => p.$$eval(sel + ' [data-item]', l => l.map(x => x.dataset.item));
  const jiraCalls = async () => (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint');

  // 1. Connexion, champs (story points, sprint) et lecture du backlog
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const calls0 = (await jiraCalls()).length;

  // 2. Place dans le menu : entre Sprint planning et Sprint review
  const order = await p.$$eval('nav.tabs .tab-group[data-group="sprint"] button[data-tab]', l => l.map(x => x.dataset.tab));
  ok('Menu « Sprint » : suivi entre planning et review', order.indexOf('suivi') === order.indexOf('planning') + 1 && order.indexOf('review') === order.indexOf('suivi') + 1, order.join(','));
  ok('Onglet « Suivi du sprint », libellé court « Suivi »', await p.getAttribute('nav.tabs button[data-tab="suivi"]', 'data-short') === 'Suivi'
    && (await p.textContent('nav.tabs button[data-tab="suivi"]')).trim() === 'Suivi du sprint');
  await tab('suivi'); await p.waitForSelector('#suivi');
  ok('Titre du menu : « Sprint · Suivi »', (await txt('nav.tabs .tab-group[data-group="sprint"] .tab-group-btn')).includes('Suivi'));

  // 3. Sans engagement figé
  ok('Sprint en cours : Sprint 12, dates', (await txt('#suivi')).includes('Sprint 12') && (await txt('#su-dates')).includes('Du '), await txt('#su-dates'));
  ok('Pas d’objectif : invitation à le saisir au planning', (await txt('#su-goal')).includes('Aucun objectif'));
  const tiles = await txt('#su-tiles');
  ok('Tuiles : 3 pts sur 16, 2 jours restants, 2 à surveiller', tiles.includes('3 pts') && tiles.includes('sur 16') && tiles.includes('2 jours') && tiles.includes('restants') && await p.locator('#su-tiles .tile').count() === 3, tiles);
  ok('Sans engagement : dit et lien vers le sprint planning', (await txt('#su-nocom')).includes('Aucun engagement figé') && await p.locator('#su-nocom [data-act="pl-open"]').count() === 1);
  ok('Tickets par statut : terminés PAY-100 PAY-101 ; à faire PAY-103 PAY-104',
    JSON.stringify(await items('#su-done')) === '["PAY-100","PAY-101"]' && JSON.stringify(await items('#su-todo')) === '["PAY-103","PAY-104"]' && await p.locator('#su-doing').count() === 0,
    await txt('#su-list'));
  const pace = await txt('#su-pace');
  ok('Rythme : 73 % du temps, 19 % des points, en retard, projection', pace.includes('73 %') && pace.includes('19 %') && pace.includes('en retard'), pace);
  const watch = await txt('#su-watch');
  ok('À surveiller : PAY-103 (à faire), PAY-104 (reporté du Sprint 11)', JSON.stringify(await items('#su-watch')) === '["PAY-103","PAY-104"]' && watch.includes('encore « à faire »') && watch.includes('Sprint 11'), watch);
  await p.screenshot({ path: SHOT + '/01-sans-engagement.png', fullPage: true });

  // 4. Engagement figé (PAY-110 retiré depuis, PAY-104 ajouté), PAY-103 démarré
  await p.evaluate(() => {
    S.scrum.plans.push({ sprint: 'Sprint 12', goal: 'Payer par QR code', avail: 100, keys: ['PAY-100', 'PAY-101', 'PAY-103', 'PAY-110'],
      committed: { at: '2026-10-20', goal: 'Payer <b>par QR code</b>', items: [{ key: 'PAY-100', sp: 1 }, { key: 'PAY-101', sp: 2 }, { key: 'PAY-103', sp: 5 }, { key: 'PAY-110', sp: 1 }] } });
    S.issues['PAY-103'].cat = 'indeterminate'; save(); render();
  });
  const com = await txt('#su-com');
  ok('Engagement : figé le 20/10/2026, 9 pts, 2 terminés, 1 en cours, 0 à faire', com.includes('20/10/2026') && com.includes('9 pts') && com.includes('2 terminés') && com.includes('1 en cours') && com.includes('0 à faire'), com);
  ok('Ajoutés après l’engagement : PAY-104 (8 pts)', (await txt('#su-added')).includes('PAY-104') && (await txt('#su-added')).includes('8 pts') && !(await txt('#su-added')).includes('PAY-103'), await txt('#su-added'));
  ok('Retirés du sprint : PAY-110', (await txt('#su-removed')).includes('PAY-110'));
  const goal = await txt('#su-goal');
  ok('Objectif de l’engagement, échappé', goal.includes('Payer <b>par QR code</b>') && goal.includes('engagement') && await p.locator('#su-goal b').count() === 0, goal);
  const tiles2 = await txt('#su-tiles');
  ok('Tuile d’avancement : 3 pts sur 9 engagés', tiles2.includes('3 pts') && tiles2.includes('sur 9'), tiles2);
  ok('Tickets : PAY-103 passe en cours', JSON.stringify(await items('#su-doing')) === '["PAY-103"]' && JSON.stringify(await items('#su-todo')) === '["PAY-104"]');
  ok('Rythme sur l’engagement : 33 % des points', (await txt('#su-pace')).includes('33 %'), await txt('#su-pace'));
  ok('Plus de message « aucun engagement »', await p.locator('#su-nocom').count() === 0);
  await p.screenshot({ path: SHOT + '/02-avec-engagement.png', fullPage: true });

  // 5. Modèle réutilisable (carte de l’Accueil) et cohérence avec la Sprint review
  const mod = await p.evaluate(() => {
    const m = suiviModel(), r = rvModel(m.s);
    return { name: m.s.name, left: m.left, same: JSON.stringify(m.added.map(i => i.key)) === JSON.stringify(r.added.map(i => i.key)) && JSON.stringify(m.removed.map(x => x.key)) === JSON.stringify(r.removed.map(x => x.key))
      && m.comPts === r.comPts && m.done.length === r.done.length, none: (S.scrum.plans.length, true) };
  });
  ok('suiviModel() : sprint, jours restants, mêmes chiffres que la Sprint review', mod.name === 'Sprint 12' && mod.left === 2 && mod.same, JSON.stringify(mod));

  // 6. Plusieurs sprints actifs : sélecteur
  ok('Un seul sprint actif : pas de sélecteur', await p.locator('#su-sprint').count() === 0);
  await p.evaluate(() => { S.issues['PAY-200'].sprints = [{ name: 'Sprint 99', state: 'active', start: todayS(), end: todayS(), id: 99 }]; render(); });
  ok('Deux sprints actifs : sélecteur', await p.locator('#su-sprint option').count() === 2);
  await p.selectOption('#su-sprint', 'Sprint 99');
  ok('Autre sprint choisi', (await txt('#suivi')).includes('Sprint 99') && await p.locator('#su-nocom').count() === 1);
  await p.evaluate(() => { S.issues['PAY-200'].sprints = []; render(); });
  ok('Sprint disparu : retour au sprint en cours', (await txt('#suivi')).includes('Sprint 12'));

  // 6 bis. Seuils du rythme, en points de retard sur la ligne idéale du burndown : 5 ou plus = en retard, de 1 à moins de 5 = à surveiller
  const seuils = await p.evaluate(() => {
    const orig = sprBurndown, out = {};
    try {
      for (const g of [-5, -4.9, 0, 0.9, 1, 4.9, 5, 9]) {
        sprBurndown = () => ({ empty: '', n: 6, base: 50, todayK: 4, real: [50, 50, 50, 50, 20 + g] });
        const m = suiviModel(); out[g] = m ? [m.pace, m.gap] : null;
      }
    } finally { sprBurndown = orig; }
    return out;
  });
  ok('Retard en points : -5 en avance, -4,9 et 0 dans le rythme, 0,9 dans le rythme, 1 et 4,9 à surveiller, 5 et 9 en retard',
    ['ahead', 'ok', 'ok', 'ok', 'watch', 'watch', 'late', 'late'].every((v, i) => seuils[[-5, -4.9, 0, 0.9, 1, 4.9, 5, 9][i]] && seuils[[-5, -4.9, 0, 0.9, 1, 4.9, 5, 9][i]][0] === v), JSON.stringify(seuils));

  // 7. Lien vers la Sprint review, aide
  await p.click('#suivi [data-act="rv-open"]'); await p.waitForSelector('#review');
  ok('« Préparer la sprint review » ouvre la review du Sprint 12', await p.inputValue('#rv-sprint') === 'Sprint 12');
  await tab('suivi'); await p.waitForSelector('#suivi');
  await p.click('[data-act="su-help"]'); await p.waitForSelector('#su-help-root');
  const help = await txt('#su-help-root');
  ok('Aide « Comment ça marche ? »', ['Le rôle du PO', 'Les chiffres', 'Le rythme', 'À surveiller'].every(t => help.includes(t)), help.slice(0, 200));
  await p.keyboard.press('Escape');

  // 8. Aucun sprint actif : état vide
  await p.evaluate(() => { Object.values(S.issues).forEach(i => (i.sprints || []).forEach(s => { if (s.state === 'active') s.state = 'closed'; })); render(); });
  ok('Sans sprint actif : état vide clair avec la sortie vers le planning', await p.locator('#suivi').count() === 0 && (await txt('.empty-state')).includes('Aucun sprint en cours')
    && await p.locator('.empty-state [data-act="goto"][data-tab="planning"]').count() === 1, (await txt('body')).slice(0, 200));
  ok('suiviModel() : null sans sprint actif', await p.evaluate(() => suiviModel() === null));
  await p.screenshot({ path: SHOT + '/03-vide.png', fullPage: true });

  // 9. Lecture seule
  const log = await jiraCalls();
  ok('Aucune requête Jira de plus', log.length === calls0, `${calls0} → ${log.length}`);
  ok('Aucune écriture vers Jira', log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
