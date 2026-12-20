// Onglet Préparation (menu Backlog) : quatre colonnes (À cadrer, Trop gros, À affiner, Prêt), une seule par ticket (premier critère vrai),
// exclusions (terminés, sous-tâches, Epics, sprint actif), pastilles (bloqué, jamais présenté, sprint à venir), autonomie (nominal, alerte,
// sans vélocité, sans estimation), réglages, tuile d'Accueil, tiroir, échappement, lecture seule (aucune requête non GET).
// Données injectées dans la page (pas de lecture Jira) : le test ne dépend pas du faux Jira.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/preparation', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ').trim();
  const col = id => p.$$eval(`#prep-${id} [data-item]`, l => l.map(x => x.dataset.item));
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };

  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');

  // 1. Sans backlog lu : invitation à connecter Jira, onglet en première place du menu Backlog
  const order = await p.$$eval('nav.tabs .tab-group[data-group="backlog"] button[data-tab]', l => l.map(x => x.dataset.tab));
  ok('Menu « Backlog » : Préparation en première place, avant WSJF', order[0] === 'prep' && order[1] === 'wsjf', order.join(','));
  ok('Onglet « Préparation », libellé court identique', (await p.textContent('nav.tabs button[data-tab="prep"]')).trim() === 'Préparation' && await p.getAttribute('nav.tabs button[data-tab="prep"]', 'data-short') === 'Préparation');
  await tab('prep'); await p.waitForSelector('.page-head');
  ok('Titre de page « Préparation du backlog »', (await txt('.page-head h2')) === 'Préparation du backlog');
  ok('Sans backlog lu : invitation à connecter Jira', (await txt('#view')).includes('Aucun ticket Jira') && await p.locator('#prep').count() === 0);

  // 2. Jeu de données : 49 tickets possibles, ici 17 (voir ci-dessous)
  const load = o => p.evaluate(o => {
    const t = todayS(), mk = (key, x) => Object.assign({ key, id: key, summary: 'Ticket ' + key, type: 'Story', subtask: false, level: 0, status: 'À faire', cat: 'new', parent: 'PAY-1', sp: 3, sprints: [], blocks: [] }, x);
    const cl = n => ({ name: n, state: 'closed', start: '', end: '' });
    const list = [
      mk('PAY-1', { type: 'Epic', level: 1, parent: '', sp: null }),
      mk('PAY-10', { parent: '', summary: 'Sans parent' }),
      mk('PAY-11', { sp: 21, summary: 'Trop gros par les points' }),
      mk('PAY-12', { sprints: [cl('Sprint 1'), cl('Sprint 2')], summary: 'Reporté deux fois' }),
      mk('PAY-13', { sp: null, summary: 'Sans estimation' }),
      mk('PAY-14', { sp: 5, summary: 'Séance : à revoir' }),
      mk('PAY-15', { sp: 5, summary: 'Séance passée sans critère' }),
      mk('PAY-16', { sp: 5, summary: 'Validé en séance avec critères' }),
      mk('PAY-17', { sp: 3, summary: 'Prêt, jamais présenté' }),
      mk('PAY-18', { sp: 8, summary: 'Prêt dans un sprint à venir', sprints: [{ name: 'Sprint 13', state: 'future', start: '', end: '' }] }),
      mk('PAY-19', { summary: 'Dans le sprint en cours', sprints: [{ name: 'Sprint 12', state: 'active', start: '', end: '' }] }),
      mk('PAY-20', { summary: 'Déjà terminé', cat: 'done', status: 'Terminé' }),
      mk('PAY-21', { summary: 'Sous-tâche', type: 'Sub-task', subtask: true, level: -1 }),
      mk('PAY-22', { sp: 3, summary: '<img src=x onerror="window.__xss=1">' }),
      mk('PAY-23', { sp: 3, summary: 'Bloqué par PAY-24' }),
      mk('PAY-24', { sp: 2, summary: 'Bloquant, prêt', blocks: ['PAY-23'] }),
    ];
    S.issues = {}; S.order = list.map(i => i.key); list.forEach(i => { S.issues[i.key] = i; });
    S.local = {}; S.slices = []; S.refinement = { sessions: [], maps: {} };
    S.settings.jira.fields.sprint = 'customfield_10020'; S.settings.jira.fields.sp = 'customfield_10016';
    S.settings.forecast.source = 'manual'; S.settings.forecast.vel = o.vel;
    S.settings.prep = { maxSp: 13, minAutonomy: 2 }; S.settings.health.off = [];
    if (o.sessions) {
      const d = addDays(t, -7);
      S.refinement.sessions = [{ id: 's1', date: d, title: '', items: [{ key: 'PAY-14', status: 'review' }, { key: 'PAY-15', status: 'ready' }, { key: 'PAY-16', status: 'ready' }], created: 1 }];
      S.refinement.maps = { 'PAY-16': { rules: [{ id: 'r1', text: 'Une règle', examples: [] }], questions: [] } };
    }
    PREP.more = {}; jiraDirty = true; go('prep');
  }, o);
  await load({ vel: 10, sessions: true });
  await p.waitForSelector('#prep');

  // 3. Une colonne par ticket, dans l'ordre du backlog ; exclusions
  const cols = { frame: await col('frame'), split: await col('split'), refine: await col('refine'), ready: await col('ready') };
  ok('À cadrer : PAY-10 (sans parent)', JSON.stringify(cols.frame) === '["PAY-10"]', JSON.stringify(cols.frame));
  ok('Trop gros : PAY-11 (21 pts) et PAY-12 (reporté), dans l’ordre', JSON.stringify(cols.split) === '["PAY-11","PAY-12"]', JSON.stringify(cols.split));
  ok('À affiner : PAY-13, 14, 15 et 23', JSON.stringify(cols.refine) === '["PAY-13","PAY-14","PAY-15","PAY-23"]', JSON.stringify(cols.refine));
  ok('Prêt : PAY-16, 17, 18, 22 et 24', JSON.stringify(cols.ready) === '["PAY-16","PAY-17","PAY-18","PAY-22","PAY-24"]', JSON.stringify(cols.ready));
  const all = Object.values(cols).flat();
  ok('Une seule colonne par ticket, sans doublon', new Set(all).size === all.length && all.length === 12, String(all.length));
  ok('Exclus : Epic, sprint en cours, terminé, sous-tâche', !all.some(k => ['PAY-1', 'PAY-19', 'PAY-20', 'PAY-21'].includes(k)));
  ok('En-têtes : nombre et points de chaque colonne', (await txt('#prep-frame h3')).includes('1') && (await txt('#prep-frame .prep-sum')).startsWith('3 pts')
    && (await txt('#prep-split .prep-sum')).startsWith('24 pts') && (await txt('#prep-ready .prep-sum')).startsWith('21 pts'), await txt('#prep-ready .prep-sum'));

  // 4. Raisons
  const why = k => txt(`[data-item="${k}"] .prep-why`);
  ok('Raison : sans parent', (await why('PAY-10')).includes('aucun parent'), await why('PAY-10'));
  ok('Raison : au-dessus du seuil de 13 points', (await why('PAY-11')).includes('21 pts') && (await why('PAY-11')).includes('13'), await why('PAY-11'));
  ok('Raison : reporté de deux sprints terminés', (await why('PAY-12')).includes('reporté : 2 sprints terminés'), await why('PAY-12'));
  ok('Raison : sans story points', (await why('PAY-13')).includes('pas de story points'), await why('PAY-13'));
  ok('Raison : dernière séance à revoir', (await why('PAY-14')).includes('dernière séance') && (await why('PAY-14')).includes('à revoir'), await why('PAY-14'));
  ok('Raison : séance passée sans critère d’acceptation', (await why('PAY-15')).includes('sans critère d’acceptation'), await why('PAY-15'));
  ok('Raison : prêt validé en séance', (await why('PAY-16')).includes('validée en séance'), await why('PAY-16'));
  ok('Raison : bloqué par PAY-24, avec la pastille « bloqué »', (await why('PAY-23')).includes('bloqué par PAY-24') && (await txt('[data-item="PAY-23"] .chip.carried')) === 'bloqué');
  ok('Pastille « jamais présenté » : tickets absents des séances, pas les autres', await p.locator('[data-item="PAY-17"] .prep-never').count() === 1 && await p.locator('[data-item="PAY-16"] .prep-never').count() === 0);
  ok('Pastille du sprint à venir sur PAY-18', (await txt('[data-item="PAY-18"] .prep-meta')).includes('Sprint 13') && (await txt('[data-item="PAY-18"] .prep-meta')).includes('8 pts'), await txt('[data-item="PAY-18"] .prep-meta'));
  ok('Carte sans estimation : « non estimé »', (await txt('[data-item="PAY-13"] .prep-meta')).includes('non estimé'));

  // 5. Échappement, ouverture du tiroir
  ok('Titre échappé : aucune balise, aucun script exécuté', await p.locator('[data-item="PAY-22"] .prep-title img').count() === 0
    && (await txt('[data-item="PAY-22"] .prep-title')).includes('<img src=x') && !(await p.evaluate(() => window.__xss)));
  await p.click('[data-item="PAY-17"] [data-act="open"]');
  ok('La clé ouvre le tiroir du ticket', await p.evaluate(() => drawerKey === 'PAY-17') && await p.locator('.drawer').count() === 1);
  await p.locator('.drawer [data-act="close-drawer"]').click();

  // 6. Autonomie : 21 pts prêts pour une vélocité de 10 = 2,1 sprints, sans alerte
  const auto = await txt('#prep-auto');
  ok('Autonomie nominale : 2,1 sprints, 21 pts, vélocité 10, pas d’alerte', auto.includes('2,1 sprints') && auto.includes('21 pts') && auto.includes('10') && await p.locator('#prep-alert').count() === 0 && await p.locator('#prep-auto .home-bar').count() === 1, auto);
  await p.screenshot({ path: SHOT + '/01-clair-1366.png', fullPage: true });
  await p.emulateMedia({ colorScheme: 'dark' }); await p.screenshot({ path: SHOT + '/02-sombre-1366.png', fullPage: true }); await p.emulateMedia({ colorScheme: 'light' });

  // 7. Tuile d'Accueil
  await tab('home'); await p.waitForSelector('#kpi-backlog');
  const tile = await txt('#kpi-backlog');
  ok('Tuile Accueil : Préparation, 2,1 sprints prêts, 4 à affiner · 1 à cadrer', tile.includes('Préparation') && tile.includes('2,1') && tile.includes('sprints prêts') && tile.includes('4 à affiner · 1 à cadrer'), tile);
  ok('Tuile Accueil : annonce sa destination', (await p.getAttribute('#kpi-backlog', 'title')) === 'Ouvrir la préparation du backlog' && (await p.textContent('#kpi-backlog .sr-only')).includes('Ouvrir la préparation du backlog'));
  await p.click('#kpi-backlog'); await p.waitForSelector('#prep');
  ok('La tuile ouvre l’onglet Préparation', await p.locator('nav.tabs button.on[data-tab="prep"]').count() === 1);

  // 8. Alerte : vélocité 20, soit 1,1 sprint, sous le minimum de 2
  await load({ vel: 20, sessions: true });
  const alertTxt = await txt('#prep-alert');
  ok('Alerte sous le minimum : 1,1 sprint, message et barre d’alerte', (await txt('#prep-auto')).includes('1,1 sprint') && alertTxt.includes('Moins de 2 sprints') && await p.locator('#prep-auto .home-bar.warn').count() === 1, alertTxt);
  await tab('home');
  ok('Tuile Accueil : « 1,1 sprint prêt »', (await txt('#kpi-backlog')).includes('1,1 sprint prêt'), await txt('#kpi-backlog'));
  await p.screenshot({ path: SHOT + '/03-alerte-accueil.png' });

  // 9. Sans vélocité : points prêts seuls et message
  await load({ vel: null, sessions: true });
  ok('Sans vélocité : 21 pts prêts et message, pas d’alerte', (await txt('#prep-auto-v')).includes('21 pts prêts') && (await txt('#prep-auto')).includes('Vélocité inconnue') && await p.locator('#prep-alert').count() === 0, await txt('#prep-auto'));
  await tab('home');
  ok('Tuile Accueil sans vélocité : « 21 pts prêts »', (await txt('#kpi-backlog')).includes('21') && (await txt('#kpi-backlog')).includes('pts prêts'), await txt('#kpi-backlog'));

  // 10. Sans estimation parmi les prêts, et nombre de prêts non estimés (règle d'estimation désactivée dans Réglages)
  await load({ vel: 10, sessions: true });
  await p.evaluate(() => { S.settings.health.off = ['estimate']; Object.values(S.issues).forEach(i => { if (!i.subtask) i.sp = null; }); render(); });
  ok('Sans estimation : aucun point prêt, message et tickets non estimés comptés', (await txt('#prep-auto')).includes('Aucun point prêt') && (await txt('#prep-auto')).includes('non estimés') && await p.locator('#prep-auto .home-bar').count() === 0, await txt('#prep-auto'));
  ok('Règle d’estimation désactivée : PAY-13 n’est plus « à affiner » pour ce motif', !(await col('refine')).includes('PAY-13'));

  // 11. Réglages : seuil et autonomie minimale, forme contrôlée
  await load({ vel: 10, sessions: true });
  await p.click('#cfg-btn'); await p.click('#cfg-nav [data-to="prep-settings"]');
  await p.fill('#prep-max', '5'); await p.locator('#prep-max').blur();
  await p.fill('#prep-min', '3'); await p.locator('#prep-min').blur();
  ok('Réglages enregistrés : seuil 5, autonomie minimale 3', await p.evaluate(() => S.settings.prep.maxSp === 5 && S.settings.prep.minAutonomy === 3), await p.evaluate(() => JSON.stringify(S.settings.prep)));
  await tab('prep'); await p.waitForSelector('#prep');
  ok('Seuil à 5 : PAY-18 (8 pts) devient trop gros', (await col('split')).includes('PAY-18') && !(await col('ready')).includes('PAY-18'), JSON.stringify(await col('split')));
  ok('Seuil strict : PAY-14 à 5 pts n’est pas trop gros', !(await col('split')).includes('PAY-14'));
  ok('Autonomie minimale à 3 : alerte', await p.locator('#prep-alert').count() === 1 && (await txt('#prep-alert')).includes('Moins de 3 sprints'), await txt('#prep-auto'));
  const bad = await p.evaluate(() => { const v = prepClean({ maxSp: 'x', minAutonomy: -4 }), w = prepClean(null); return JSON.stringify([v, w]); });
  ok('Contrôle de forme : valeurs invalides remplacées par les défauts', bad === JSON.stringify([{ maxSp: 13, minAutonomy: 2 }, { maxSp: 13, minAutonomy: 2 }]), bad);

  // 12. Colonne longue : 15 cartes, puis « Voir les N suivantes »
  await p.evaluate(() => {
    for (let n = 0; n < 20; n++) { const k = 'PAY-9' + String(n).padStart(2, '0'); S.issues[k] = { key: k, id: k, summary: 'Cadrer ' + n, type: 'Story', subtask: false, level: 0, status: 'À faire', cat: 'new', parent: '', sp: 1, sprints: [], blocks: [] }; S.order.push(k); }
    S.settings.prep = { maxSp: 13, minAutonomy: 2 }; PREP.more = {}; render();
  });
  ok('Colonne de 21 cartes : 15 affichées, bouton « Voir les 6 suivantes »', await p.locator('#prep-frame [data-item]').count() === 15 && (await txt('#prep-frame [data-act="prep-more"]')) === 'Voir les 6 suivantes', await txt('#prep-frame h3'));
  await p.click('#prep-frame [data-act="prep-more"]');
  ok('« Voir les suivantes » affiche le reste, le bouton disparaît', await p.locator('#prep-frame [data-item]').count() === 21 && await p.locator('#prep-frame [data-act="prep-more"]').count() === 0);
  await p.evaluate(() => { Object.values(S.issues).forEach(i => { i.parent = 'PAY-1'; }); S.issues['PAY-1'].parent = ''; render(); });
  ok('État vide par colonne : « Aucun ticket »', (await txt('#prep-frame')).includes('Aucun ticket') && await p.locator('#prep-frame [data-item]').count() === 0);

  // 13. Champ Sprint non associé : bandeau d'invitation, le tableau reste
  await p.evaluate(() => { S.settings.jira.fields.sprint = ''; render(); });
  ok('Champ Sprint non associé : bandeau « Associez le champ « Sprint »', (await txt('#view .hint')).includes('Associez le champ') && await p.locator('#prep').count() === 1);
  await p.screenshot({ path: SHOT + '/04-sans-champ-sprint.png', fullPage: true });

  // 14. Lecture seule : aucune requête autre que GET, aucune vers Jira
  const log = await readLog();
  ok('Lecture seule : aucune requête non GET, aucune lecture ni écriture Jira (hors état de la session)', !log.some(l => l.m !== 'GET' || l.p.startsWith('/jira/') || (l.p.startsWith('/api/jira/') && l.p !== '/api/jira/session')), JSON.stringify(log.filter(l => l.m !== 'GET' || l.p.startsWith('/jira/') || (l.p.startsWith('/api/jira/') && l.p !== '/api/jira/session')).slice(0, 3)));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));

  await b.close();
  console.log(R.join('\n'));
  const fails = R.filter(r => r.startsWith('FAIL')).length;
  console.log(`\n${R.length - fails}/${R.length} réussis`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('CRASH: ' + e.stack); process.exit(1); });
