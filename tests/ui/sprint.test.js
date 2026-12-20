// Prochain sprint : est-il prêt ? Carte de l'Accueil et panneau du tiroir. Pour chaque sprint à venir : tickets, points
// comparés à la fourchette de vélocité (capacité estimée), tickets pas prêts (Definition of Ready tirée des règles de santé),
// et tickets du sprint en cours qui risquent de déborder. Variante « sprint » du faux serveur. Aucune requête ni écriture Jira de plus.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/sprint', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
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
  const jiraCalls = async () => (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf');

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

  // 2. Accueil : carte « Prochain sprint »
  await tab('home');
  const card = await txt('#home-sprint');
  ok('Accueil : carte du prochain sprint (Sprint 13, 6 tickets, 17 points)', card.includes('Sprint 13') && card.includes('6 tickets') && card.includes('17 pts'), card);
  ok('Accueil : verdict « trop chargé » face à la vélocité moyenne de 12,7', card.includes('Trop chargé') && card.includes('12,7'), card);
  ok('Accueil : tickets pas prêts comptés', card.includes('3 tickets pas prêts'), card);
  ok('Accueil : autre sprint à venir signalé', card.includes('1 autre sprint à venir'), card);
  ok('Accueil : la carte « Prochain sprint » ne parle plus du sprint en cours', !card.includes('Sprint 12') && !card.includes('déborder'), card);
  const cur = await txt('#home-sprint-active');
  ok('Accueil : carte « Sprint en cours » (titre, nom, jour 9 sur 11, 2 jours restants)', cur.includes('Sprint en cours') && cur.includes('Sprint 12') && cur.includes('jour 9 sur 11') && cur.includes('2 jours restants'), cur);
  ok('Accueil : carte « Sprint en cours », avancement en tickets terminés et en points', /\d+ \/ \d+ tickets? terminés?/.test(cur) && /\d+ \/ \d+ pts?/.test(cur) && await p.locator('#home-sprint-active .home-bar').count() === 1, cur);
  ok('Accueil : carte « Sprint en cours », tickets à surveiller (ou rien à surveiller)', /\d+ tickets? à surveiller|Rien à surveiller/.test(cur), cur);
  const sm = await p.evaluate(() => { const m = suiviModel('Sprint 12'); return { done: m.finished.length, total: m.total, pts: m.doneBase, base: m.base }; });
  ok('Accueil : carte « Sprint en cours », mêmes chiffres que le suivi du sprint', cur.includes(`${sm.done} / ${sm.total} ticket`) && cur.includes(`${String(sm.pts).replace('.', ',')} / ${String(sm.base).replace('.', ',')} pt`), cur + JSON.stringify(sm));
  ok('Accueil : carte « Sprint en cours », objectif absent signalé, sinon repris de Jira', cur.includes('Objectif') || cur.includes('Aucun objectif saisi dans Jira'), cur);
  ok('Accueil : carte « Sprint en cours » : mène à l’onglet Suivi du sprint', await p.locator('#home-sprint-active [data-act="goto"][data-tab="suivi"]').count() === 1);
  ok('Accueil : capacité présentée comme une estimation', card.includes('estim'), card);
  const hd = await txt('#home-day');
  ok('Accueil : jour du sprint en cours dans l’en-tête (Sprint 12, du 23/10 au 06/11)', hd.includes('jour 9 sur 11 du Sprint 12'), hd);
  const kpi = await txt('#kpi-sprint');
  ok('Accueil : indicateur du sprint, points face à la capacité et verdict', kpi.includes('Sprint 13') && kpi.includes('17 / 12,7 pts') && kpi.includes('Trop chargé')
    && kpi.includes('3 tickets pas prêts') && await p.locator('#kpi-sprint .home-gauge.over').count() === 1, kpi);
  await p.screenshot({ path: SHOT + '/01-accueil.png', fullPage: true });

  ok('Accueil : l’indicateur du sprint et la carte ouvrent le Sprint planning du Sprint 13', await p.locator('#kpi-sprint[data-act="pl-open"][data-name="Sprint 13"]').count() === 1
    && await p.locator('#home-sprint [data-act="pl-open"][data-name="Sprint 13"]').count() === 1);
  await p.click('#kpi-sprint'); await p.waitForSelector('#planning');
  ok('Clic sur l’indicateur : onglet Sprint planning, Sprint 13', await p.inputValue('#pl-sprint') === 'Sprint 13');
  await tab('home');

  // 3. Panneau du tiroir
  await p.click('#home-sprint [data-act="sprint"]');
  await p.waitForSelector('#sprint');
  const head = await txt('#sprint .spr-help');
  ok('Panneau : capacité estimée d’après la vélocité, à confirmer avec l’équipe', head.includes('Capacité estimée') && head.includes('vélocité') && head.includes('historique des sprints Jira') && head.includes('pas un engagement'), head);
  ok('Panneau : aide en trois points courts (capacité, ticket prêt, mise à jour)', await p.locator('#sprint .spr-help li').count() === 3
    && head.includes('Ticket prêt') && head.includes('estimé') && head.includes('rattaché à un parent') && head.includes('non bloqué par un ticket ouvert') && head.includes('relisez le backlog'), head);
  const names = await p.$$eval('#sprint [data-sprint]', l => l.map(x => x.dataset.sprint));
  ok('Sprints à venir dans l’ordre (dates Jira)', JSON.stringify(names) === '["Sprint 13","Sprint 14"]', JSON.stringify(names));
  const s13 = await txt('#sprint [data-sprint="Sprint 13"]');
  ok('Sprint 13 : 6 tickets, 17 pts pour une vélocité de 12,7 : trop chargé', s13.includes('6 tickets') && s13.includes('17 pts pour une vélocité de 12,7') && await p.locator('#sprint [data-sprint="Sprint 13"] .spr-v.over').count() === 1, s13);
  ok('Sprint 13 : tickets non estimés signalés', s13.includes('2 tickets non estimés'), s13);
  const notReady = await p.$$eval('#sprint [data-sprint="Sprint 13"] .spr-nr [data-key]', l => [...new Set(l.map(x => x.dataset.key))]);
  ok('Sprint 13 : tickets pas prêts (PAY-106, PAY-107, PAY-200), les autres absents', JSON.stringify(notReady) === '["PAY-106","PAY-107","PAY-200"]', JSON.stringify(notReady));
  const why = k => p.textContent(`#sprint [data-sprint="Sprint 13"] .spr-nr [data-item="${k}"]`).then(t => t.replace(/\s+/g, ' '));
  ok('Raison : sans estimation', (await why('PAY-106')).includes('Sans estimation'), await why('PAY-106'));
  ok('Raison : bloqué par un ticket ouvert', (await why('PAY-107')).includes('bloqué par PAY-103'), await why('PAY-107'));
  ok('Raisons cumulées : sans parent et sans estimation', (await why('PAY-200')).includes('Sans parent') && (await why('PAY-200')).includes('Sans estimation'), await why('PAY-200'));
  ok('Des Stories sont notées en WSJF : celles qui ne le sont pas ne sont pas prêtes', (await why('PAY-107')).includes('WSJF non noté') && !(await txt('#sprint [data-sprint="Sprint 14"]')).includes('WSJF'), await why('PAY-107'));
  const s14 = await txt('#sprint [data-sprint="Sprint 14"]');
  ok('Sprint 14 : 2 tickets, 13 pts, juste au-dessus de la capacité (12,7), tous prêts', s14.includes('2 tickets') && s14.includes('13 pts') && await p.locator('#sprint [data-sprint="Sprint 14"] .spr-v.over').count() === 1
    && s14.includes('Tous les tickets sont prêts') && await p.locator('#sprint [data-sprint="Sprint 14"] .spr-nr').count() === 0, s14);
  ok('Titre Jira échappé', s14.includes('Export <u>brut</u>') && await p.locator('#sprint u').count() === 0, s14);
  const act = await txt('#spr-active');
  const risky = await p.$$eval('#spr-active [data-item]', l => l.map(x => x.dataset.item));
  ok('Sprint en cours : fin dans 2 jours, PAY-103 et PAY-104 risquent de déborder', act.includes('Sprint 12') && act.includes('dans 2 j') && JSON.stringify(risky) === '["PAY-103","PAY-104"]', act + ' ' + JSON.stringify(risky));
  ok('Raisons du risque : encore « à faire », reporté', act.includes('encore « à faire »') && act.includes('reporté') && act.includes('Sprint 11'), act);
  await p.screenshot({ path: SHOT + '/02-panneau.png' });

  // 4. Un ticket listé s'ouvre dans le tiroir, avec un retour au panneau
  await p.click('#sprint [data-item="PAY-107"] [data-act="open"]');
  await p.waitForSelector('.drawer h3:has-text("PAY-107")');
  ok('Ticket ouvert depuis le panneau', await p.locator('#sprint').count() === 0);
  await p.click('.drawer header button:has-text("Prochain sprint")');
  ok('Retour au panneau du prochain sprint', await p.locator('#sprint [data-sprint="Sprint 13"]').count() === 1);

  // Aucune Story / Tâche notée en WSJF (le WSJF ne sert qu'aux Epics / Features) : règle WSJF ignorée
  const local0 = await p.evaluate(() => JSON.stringify(S.local));
  await p.evaluate(() => { Object.keys(S.local).forEach(k => { const i = iss(k); if (i && famOf(i) === 'work') ['bv', 'tc', 'rr', 'js'].forEach(f => delete S.local[k][f]); }); renderDrawer(); });
  const nw13 = await txt('#sprint [data-sprint="Sprint 13"]');
  ok('Aucune Story notée en WSJF : règle WSJF ignorée', !nw13.includes('WSJF') && (await txt('#sprint .spr-help')).includes('estimé') && !(await txt('#sprint .spr-help')).includes('WSJF'), nw13);
  await p.evaluate(l => { S.local = JSON.parse(l); renderDrawer(); }, local0);

  // 5. Vélocité saisie : « de la marge » ; inconnue : pas de verdict
  await p.evaluate(() => { Object.assign(S.settings.forecast, { source: 'manual', vel: 35 }); save(); renderDrawer(); });
  const m13 = await txt('#sprint [data-sprint="Sprint 13"]');
  ok('Vélocité moyenne saisie de 35 : de la marge', m13.includes('17 pts pour une vélocité de 35') && m13.includes('De la marge') && (await txt('#sprint .spr-help')).includes('vélocité saisie'), m13);
  await p.evaluate(() => { Object.assign(S.settings.forecast, { vel: null }); save(); renderDrawer(); });
  const u13 = await txt('#sprint [data-sprint="Sprint 13"]');
  ok('Vélocité inconnue : points affichés, sans verdict', u13.includes('17 pts') && u13.includes('Vélocité inconnue') && await p.locator('#sprint .spr-v').count() === 0, u13);
  await p.evaluate(() => { Object.assign(S.settings.forecast, { source: 'auto' }); save(); renderDrawer(); });
  await p.click('#sprint [data-act="close-drawer"] >> nth=-1');

  // 6. Sans sprint à venir, puis sans champ Sprint : message utile, pas d'erreur
  const backup = await p.evaluate(() => JSON.stringify(S.issues));
  await p.evaluate(() => { Object.values(S.issues).forEach(i => { if (i.sprints) i.sprints = i.sprints.filter(s => s.state !== 'future'); }); render(); });
  ok('Sans sprint à venir, la carte « Sprint en cours » reste affichée', await p.locator('#home-sprint-active').count() === 1);
  const none = await txt('#home-sprint');
  ok('Aucun sprint à venir : message utile', none.includes('Aucun sprint à venir') && none.includes('Jira'), none);
  await p.click('#home-sprint [data-act="sprint"]');
  ok('Aucun sprint à venir : panneau sans erreur', (await txt('#sprint')).includes('Aucun sprint à venir'));
  await p.click('#sprint [data-act="close-drawer"] >> nth=-1');
  await p.evaluate(b => { S.issues = JSON.parse(b); S.settings.jira.fields.sprint = ''; render(); }, backup);
  ok('Champ Sprint non associé : pas de carte « Sprint en cours »', await p.locator('#home-sprint-active').count() === 0);
  const nofield = await txt('#home-sprint');
  ok('Champ Sprint non associé : comment l’associer', nofield.includes('Associez le champ « Sprint »'), nofield);

  // 7. Lecture seule, aucune requête Jira de plus
  const log = await jiraCalls();
  ok('Aucune requête Jira de plus pour le prochain sprint', log.length === calls0, `${calls0} → ${log.length}`);
  ok('Aucune écriture vers Jira', log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
