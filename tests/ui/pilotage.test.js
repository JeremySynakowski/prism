// Pilotage, livraisons 2 et 3 : calculs de flux, registre d'indicateurs, onglet Pilotage, réglages, indicateurs techniques,
// de prévisibilité et de Discovery. Rien vers Jira ni l'IA ; mesures collectives (jamais de personne).
// La date du jour est figée par le faux serveur (mercredi 2026-11-04).
const { chromium } = require('playwright');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  await p.goto(URL0); await p.waitForSelector('nav.tabs');
  const seg = id => p.evaluate(x => metSegSet(x), id);   // segment du Pilotage affiché
  const menuClick = async (card, act) => { await p.click(card + ' .met-more > summary'); await p.click(card + ' .met-menu [data-act="' + act + '"]'); };   // action du menu « ⋯ » d'une carte

  // Jeu de tickets terminés : [clé, création, début du travail ('' : jamais en cours), résolution]
  const seed = () => p.evaluate(() => {
    loadState({ version: 2 });
    const mk = (key, o) => { S.issues[key] = { key, summary: key, type: 'Story', level: 0, subtask: false, cat: 'done', status: 'Terminé', parent: '', created: '', resolved: '', ...o }; S.order.push(key); };
    const rows = [['a', '2026-10-01', '2026-10-05', '2026-10-09'], ['b', '2026-10-05', '2026-10-06', '2026-10-08'], ['c', '2026-10-12', '2026-10-12', '2026-10-16'],
      ['d', '2026-10-12', '2026-10-13', '2026-10-14'], ['e', '2026-10-19', '2026-10-20', '2026-10-27'], ['f', '2026-10-19', '2026-10-22', '2026-10-30'],
      ['g', '2026-10-26', '', '2026-10-28'], ['h', '2026-10-28', '2026-10-29', '2026-11-02']];
    rows.forEach(([k, c, s, r]) => mk('T-' + k, { created: c, resolved: r, hist: s ? [[s, 'indeterminate', 'En cours'], [r, 'done', 'Terminé']] : [[r, 'done', 'Terminé']], parent: ['a', 'b', 'c'].includes(k) ? 'E-1' : '' }));
    mk('T-old', { created: '2026-05-01', resolved: '2026-06-01', hist: [['2026-05-02', 'indeterminate', 'En cours']] });
    mk('T-sub', { subtask: true, level: -1, created: '2026-10-01', resolved: '2026-10-02' });
    mk('E-1', { level: 1, type: 'Epic', created: '2026-09-01', resolved: '2026-10-30' });
    mk('T-open', { cat: 'indeterminate', status: 'En cours', created: '2026-10-30', hist: [] });
    mk('T-wip', { cat: 'indeterminate', status: 'En cours', created: '2026-10-01', hist: [['2026-10-26', 'indeterminate', 'En cours']] });
    invalidateModel();
  });
  await seed();

  // ---- Tâche 4 : calculs de flux
  const pc = await p.evaluate(() => [percentile([1, 2, 3, 4, 5], 50), percentile([], 50), percentile([1, 2, 2, 4, 4, 5, 6], 85), percentile([7], 85)]);
  ok('percentile : rang le plus proche, null si vide', JSON.stringify(pc) === '[3,null,5,7]', JSON.stringify(pc));
  const fs = await p.evaluate(() => { const f = flowStats(90); return { n: f.n, lead: [f.lead.avg, f.lead.p85, f.lead.pts.length], cycle: [f.cycle.avg, f.cycle.p85, f.cycle.pts.length, f.cycle.excluded], keys: flowIssues(90).map(i => i.key).sort().join(',') }; });
  ok('flowIssues : terminés dans la fenêtre, hors sous-tâche, Epic, ouverts et anciens', fs.keys === 'T-a,T-b,T-c,T-d,T-e,T-f,T-g,T-h', fs.keys);
  ok('flowStats : lead time moyen (une décimale) et 85e percentile en jours ouvrés', JSON.stringify(fs.lead) === '[4.4,6,8]', JSON.stringify(fs.lead));
  ok('flowStats : cycle time, ticket jamais en cours exclu', JSON.stringify(fs.cycle) === '[3.4,5,7,1]' && fs.n === 8, JSON.stringify(fs.cycle));
  const pt = await p.evaluate(() => flowStats(90).cycle.pts.find(x => x.key === 'T-a'));
  ok('flowStats : un point par ticket (clé, jour, durée)', pt && pt.day === '2026-10-09' && pt.days === 4, JSON.stringify(pt));
  const win = await p.evaluate(() => [flowStats(20) && flowStats(20).n, flowIssues(400).some(i => i.key === 'T-old')]);
  ok('Fenêtre : 20 jours donne 5 tickets (depuis le 15 octobre), 400 jours inclut l’ancien', JSON.stringify(win) === '[5,true]', JSON.stringify(win));
  const few = await p.evaluate(() => { ['d', 'e', 'f', 'g', 'h'].forEach(k => { S.issues['T-' + k].resolved = ''; }); invalidateModel(); return [flowStats(90), flowStats(90, { type: 'epic', key: 'E-1' }).n]; });
  ok('Moins de 5 tickets : null ; un périmètre Epic de 3 tickets suffit', few[0] === null && few[1] === 3, JSON.stringify(few));
  const two = await p.evaluate(() => { S.issues['T-c'].resolved = ''; invalidateModel(); return flowStats(90, { type: 'epic', key: 'E-1' }); });
  ok('Périmètre de 2 tickets : null', two === null);
  await seed();
  const rel = await p.evaluate(() => { const id = S.slices[0].id; S.local['E-1'] = { release: id }; invalidateModel(); return flowIssues(90, { type: 'release', key: id }).map(i => i.key).sort().join(','); });
  ok('Périmètre release : les stories suivent leur Epic rattachée', rel === 'T-a,T-b,T-c', rel);
  await seed();
  const wip = await p.evaluate(() => { const w = wipStats(); return { n: w.n, max: w.max, ages: w.ages.slice().sort((a, c) => a - c), p85: w.p85, unknown: w.unknown }; });
  ok('wipStats : âge en jours ouvrés depuis l’entrée en cours ; sans historique lisible, le ticket n’est pas compté (jamais la création)', wip.n === 2 && wip.ages.length === 1 && wip.max === wip.ages[0] && wip.ages[0] > 0 && wip.unknown === 1, JSON.stringify(wip));
  const back = await p.evaluate(() => { const i = S.issues['T-wip']; i.hist = [['2026-10-02', 'indeterminate', 'En cours'], ['2026-10-10', 'new', 'À faire'], ['2026-11-04', 'indeterminate', 'En cours']]; invalidateModel(); return wipStats().ages.join(','); });
  ok('wipStats : ticket remis à faire puis repris aujourd’hui = 0 jour, pas la première entrée en cours', back === '0', back);
  const vs = await p.evaluate(() => {
    const sp = (n, k, pts) => { S.issues['V-' + n] = { key: 'V-' + n, level: 0, subtask: false, cat: 'done', status: 'Terminé', sp: pts, resolved: '', sprints: [{ name: 'S' + n, state: 'closed', start: `2026-0${n}-01`, end: `2026-0${n}-14` }] }; S.order.push('V-' + n); };
    sp(1, 0, 10); invalidateModel(); const one = velocityStability();
    sp(2, 0, 20); invalidateModel(); const two = velocityStability();
    sp(3, 0, 30); invalidateModel(); const three = velocityStability();
    return { one, two, three };
  });
  ok('velocityStability : null sous 3 sprints, sinon coefficient de variation', vs.one === null && vs.two === null && vs.three && vs.three.n === 3 && Math.abs(vs.three.cv - 0.408) < 0.01, JSON.stringify(vs));

  // ---- Tâche 5 : registre d'indicateurs de flux
  const ids = await p.evaluate(() => MET_CALC.filter(m => m.persp === 'team').map(m => m.id));
  ok('Registre : identifiants stables de l’équipe / flux', ['throughput', 'size', 'flow-time', 'lead', 'cycle', 'wip', 'wip-age', 'vel-stab', 'commit-done'].every(k => ids.includes(k)), ids.join(','));
  ok('Registre : chaque indicateur a une question de décision', await p.evaluate(() => MET_CALC.every(m => m.question && m.label && ['value', 'tech', 'team', 'predict'].includes(m.persp) && ['up', 'down'].includes(m.dir))));
  const stt = await p.evaluate(() => { const c = n => ({ dir: 'down', num: n }), s = { target: 5, threshold: 8 }; return [metState(c(4), s), metState(c(6), s), metState(c(9), s), metState(c(4), {}), metState({ dir: 'up', num: 12 }, { target: 10, threshold: 6 }), metState({ dir: 'up', num: 7 }, { target: 10, threshold: 6 }), metState({ dir: 'up', num: 3 }, { target: 10, threshold: 6 }), metState({ dir: 'down', num: null }, s)]; });
  ok('metState : ok / alerte / mauvais selon la cible et le seuil, vide sans seuil ni mesure', JSON.stringify(stt) === '["ok","warn","bad","","ok","warn","bad",""]', JSON.stringify(stt));
  const empty = await p.evaluate(() => { loadState({ version: 2 }); return metCards('team').map(c => c.res === null); });
  ok('Sans ticket : chaque carte est vide (jamais un zéro)', empty.length >= 7 && empty.every(Boolean));
  await seed();
  await p.evaluate(() => {
    ['1', '2', '3'].forEach((n, k) => { S.issues['V-' + n] = { key: 'V-' + n, level: 0, subtask: false, cat: 'done', status: 'Terminé', sp: [10, 20, 30][k], resolved: '', sprints: [{ name: 'S' + n, state: 'closed', start: `2026-0${n}-01`, end: `2026-0${n}-14` }] }; S.order.push('V-' + n); });
    invalidateModel();
  });
  const cards = await p.evaluate(() => Object.fromEntries(metCards('team').map(c => [c.id, c.res && { v: c.res.value, n: c.res.num, s: c.res.series, sub: c.res.sub }])));
  ok('Carte lead time : moyenne en jours ouvrés, 85e percentile en sous-texte', cards.lead && cards.lead.v === '4,4 j' && cards.lead.n === 4.4 && /85 %/.test(cards.lead.sub) && /6 j/.test(cards.lead.sub), JSON.stringify(cards.lead));
  ok('Carte cycle time : moyenne, tickets sans début signalés', cards.cycle && cards.cycle.v === '3,4 j' && /1 sans début/.test(cards.cycle.sub), JSON.stringify(cards.cycle));
  ok('Cartes lead et cycle : série hebdomadaire', cards.lead.s.length >= 3 && cards.lead.s.every(x => typeof x === 'number'));
  ok('Carte travail en cours : 2 tickets', cards.wip && cards.wip.v === '2' && cards.wip.n === 2, JSON.stringify(cards.wip));
  ok('Carte âge du travail en cours : valeur = âge du ticket le plus ancien (pas une moyenne), avec la comparaison au cycle time', cards['wip-age'] && cards['wip-age'].v === wip.max + ' j' && /Le plus ancien : T-wip/.test(cards['wip-age'].sub) && /85e percentile du cycle time/.test(cards['wip-age'].sub), JSON.stringify(cards['wip-age']));
  ok('Carte âge du travail en cours : sans aucun début lisible, la raison est dite', await p.evaluate(() => { const i = S.issues['T-wip']; const h = i.hist; i.hist = []; invalidateModel(); const c = metCards('team').find(x => x.id === 'wip-age'); i.hist = h; invalidateModel(); return !c.res && /sans début lisible/.test(c.why); }));
  const aging = await p.evaluate(() => { const w = wipStats(), o = wipOver(w, 90); return { refOk: o.ref === null || typeof o.ref === 'number', overSorted: o.over.every((x, k, l) => !k || l[k - 1].age >= x.age), rows: w.rows.map(x => x.key) }; });
  ok('wipOver : repère = 85e percentile du cycle time, tickets listés du plus ancien au plus récent', aging.refOk && aging.overSorted && aging.rows[0] === 'T-wip', JSON.stringify(aging));
  ok('Carte stabilité de la vélocité : 41 % sur 3 sprints', cards['vel-stab'] && cards['vel-stab'].v === '41 %' && cards['vel-stab'].s.length === 3, JSON.stringify(cards['vel-stab']));
  const sz = await p.evaluate(() => {
    const keys = ['T-a', 'T-b', 'T-c', 'T-d', 'T-e', 'T-f'], card = () => metCards('team').find(c => c.id === 'size');
    const none = card().res;
    keys.forEach((k, n) => { S.issues[k].sp = [1, 2, 3, 5, 8, 13][n]; }); invalidateModel();
    const few = card().res; S.issues['T-g'].sp = 5; S.issues['T-open'].sp = 8; S.issues['T-wip'].sp = 3; invalidateModel();
    const r = card().res, st = card().state; S.metrics.calc.size = { target: 5, threshold: 8, hidden: false, types: [] }; invalidateModel();
    return { none, few: few && few.value, v: r.value, n: r.num, sub: r.sub, sub2: r.sub2, st: card().state, unit: card().unit };
  });
  ok('Taille moyenne : sans estimation « données insuffisantes », puis moyenne des tickets terminés estimés', sz.none === null && sz.few === '5,3 pts' && sz.v === '5,3 pts', JSON.stringify(sz));
  ok('Taille moyenne : sous-texte court sur deux lignes (85e percentile et médiane, puis backlog à faire)', sz.sub === '85 % des tickets font 8 pts ou moins (médiane 5)' && sz.sub2 === 'Backlog à faire : 5,5 pts en moyenne · 1 terminé sans estimation', sz.sub + ' / ' + sz.sub2);
  ok('Taille moyenne : cible 5 / seuil 8 → à surveiller', sz.st === 'warn', sz.st);
  const ft = await p.evaluate(() => {
    const mk = (key, o) => { S.issues[key] = { key, summary: key, type: 'Story', level: 0, subtask: false, cat: 'done', status: 'Terminé', parent: '', created: '2026-09-01', resolved: '', ...o }; S.order.push(key); };
    const card = () => metCards('team').find(c => c.id === 'flow-time');
    // 3 Features (plus l'Epic E-1 du jeu de départ) terminées : début = première story passée en cours (la plus ancienne de ses enfants), clôture Jira = résolution de la Feature
    [['F-1', '2026-10-05', '2026-10-30'], ['F-2', '2026-10-12', '2026-10-28'], ['F-3', '2026-10-19', '2026-11-02']].forEach(([k, st, end], n) => {
      mk(k, { level: 1, type: 'Feature', resolved: end });
      mk('FS-' + n + 'a', { parent: k, resolved: end, hist: [[st, 'indeterminate', 'En cours'], [end, 'done', 'Terminé']] });
      mk('FS-' + n + 'b', { parent: k, resolved: end, hist: [[addDays(st, 3), 'indeterminate', 'En cours'], [end, 'done', 'Terminé']] });
    });
    mk('F-4', { level: 1, type: 'Feature', resolved: '2026-11-03' }); mk('FS-4', { parent: 'F-4', resolved: '2026-11-03', hist: [] });
    mk('F-old', { level: 1, type: 'Feature', resolved: '2026-05-01' }); mk('F-open', { level: 1, type: 'Feature', cat: 'indeterminate', resolved: '' });
    invalidateModel();
    const f = flowTimeStats(90), r = card().res;
    S.issues['F-1'].resolved = '2026-10-01'; invalidateModel(); const bad = flowTimeStats(90);
    return { n: f.n, unknown: f.unknown, days: f.pts.map(x => [x.key, x.days]), exp: [workDays('2026-10-12', '2026-10-28'), workDays('2026-10-05', '2026-10-30'), workDays('2026-10-05', '2026-10-30'), workDays('2026-10-19', '2026-11-02')], p50: f.p50, v: r.value, sub: r.sub, sub2: r.sub2, badN: bad.n, badUnknown: bad.unknown };
  });
  ok('Flow time : Epics / Features terminées dans la fenêtre, début = premier ticket passé en cours, sans début lisible écartée', ft.n === 4 && ft.unknown === 1 && JSON.stringify(ft.days.map(x => x[1])) === JSON.stringify(ft.exp) && ft.days.map(x => x[0]).join() === 'F-2,E-1,F-1,F-3', JSON.stringify(ft));
  ok('Flow time : médiane en jours ouvrés, 85e percentile et Features sans début en sous-texte', ft.v === ft.p50 + ' j' && /85 % des Epics \/ Features en \d+ j ou moins · 4 terminées en 90 jours/.test(ft.sub) && ft.sub2 === '1 autre sans début lisible', ft.v + ' / ' + ft.sub + ' / ' + ft.sub2);
  ok('Flow time : sous le minimum, la carte dit pourquoi (Features sans début lisible)', await p.evaluate(() => { S.settings.pilotage.minSmall = 5; invalidateModel(); const c = metCards('team').find(x => x.id === 'flow-time'); S.settings.pilotage.minSmall = 3; invalidateModel(); return c.res === null && /sans début de travail lisible/.test(c.why); }));
  ok('Flow time : clôture avant le début du travail = dates contradictoires, écartée', ft.badN === 3 && ft.badUnknown === 2, JSON.stringify([ft.badN, ft.badUnknown]));
  ok('Carte débit : 1 ticket par sprint sur 3 sprints', cards.throughput && cards.throughput.n === 1 && cards.throughput.s.length === 3, JSON.stringify(cards.throughput));
  ok('Carte débit : « 1 ticket / sprint » au singulier', cards.throughput.v === '1 ticket / sprint', cards.throughput.v);
  const tp = await p.evaluate(() => {
    S.issues['V-1'].type = 'Story'; ['V-2', 'V-3'].forEach(k => { S.issues[k].type = 'Story'; });
    ['1', '2', '3'].forEach(n => { ['a', 'b'].forEach(x => { S.issues['U-' + n + x] = { key: 'U-' + n + x, type: 'Sous-tâche', level: -1, subtask: true, parent: 'V-' + n, cat: 'done', status: 'Terminé', sp: 1, sprints: x === 'a' ? undefined : [{ name: 'S' + n, state: 'closed', start: `2026-0${n}-01`, end: `2026-0${n}-14` }] }; S.order.push('U-' + n + x); }); });
    invalidateModel();
    const by = () => metCards('team', true).find(c => c.id === 'throughput').res;
    const base = by().value; S.metrics.calc.throughput = { target: null, threshold: null, hidden: false, types: ['Sous-tâche'] }; invalidateModel();
    const sub = by(); S.metrics.calc.throughput.types = ['Story', 'Sous-tâche']; invalidateModel(); const both = by();
    S.metrics.calc.throughput = { target: null, threshold: null, hidden: false, types: [] }; invalidateModel();
    return { base, sub: sub.value, subTxt: sub.sub, both: both.value };
  });
  ok('Débit : par défaut les Stories seulement ; types choisis : sous-tâches (celle sans sprint suit son parent), puis mélange', tp.base === '1 ticket / sprint' && tp.sub === '2 tickets / sprint' && /types comptés : Sous-tâche/.test(tp.subTxt) && tp.both === '3 tickets / sprint', JSON.stringify(tp));
  // Sprint terminé sans ticket terminé (tout reporté au sprint suivant) : compté à 0, comme dans la vélocité de la prévision de release
  const tz = await p.evaluate(() => {
    const S4 = { name: 'S4', state: 'closed', start: '2026-04-01', end: '2026-04-14' }, S5 = { name: 'S5', state: 'active', start: '2026-04-15', end: '2026-04-28' };
    S.issues['W-1'] = { key: 'W-1', type: 'Story', level: 0, subtask: false, cat: 'indeterminate', status: 'En cours', sp: 5, sprints: [S4, S5] };
    S.issues['W-2'] = { key: 'W-2', type: 'Story', level: 0, subtask: false, cat: 'done', status: 'Terminé', sp: 3, resolved: '', sprints: [S4, S5] };
    S.order.push('W-1', 'W-2'); invalidateModel();
    const card = () => metCards('team', true).find(c => c.id === 'throughput'), r = card().res;
    S.metrics.calc.throughput = { target: null, threshold: null, hidden: false, types: ['Sous-tâche'] }; invalidateModel(); const sub = card().res;
    S.metrics.calc.throughput.types = []; S.settings.pilotage.minSmall = 5; invalidateModel(); const few = card().res;
    S.settings.pilotage.minSmall = 4; invalidateModel(); const four = card().res;
    S.settings.pilotage.minSmall = 3; invalidateModel();
    const fc = fcHistory().map(x => x.name).join();
    delete S.issues['W-1']; delete S.issues['W-2']; S.order = S.order.filter(k => !/^W-/.test(k)); invalidateModel();
    return { v: r.value, s: r.series, sub: r.sub, subS: sub.series, few, four: !!four, fc };
  });
  ok('Débit : un sprint terminé sans ticket terminé compte 0, dans l’ordre des sprints', tz.v === '0,8 ticket / sprint' && JSON.stringify(tz.s) === '[1,1,1,0]' && /· 4 derniers sprints/.test(tz.sub), JSON.stringify(tz));
  ok('Débit : les types choisis s’appliquent aussi au sprint à 0', JSON.stringify(tz.subS) === '[2,2,2,0]', JSON.stringify(tz.subS));
  ok('Débit : le minimum porte sur les sprints terminés, y compris ceux à 0', tz.few === null && tz.four, JSON.stringify([tz.few, tz.four]));
  ok('Débit : mêmes sprints que la vélocité de la prévision de release', tz.fc === 'S1,S2,S3,S4', tz.fc);
  await p.evaluate(() => { go('pilot'); }); await seg('team');
  await menuClick('#met-throughput', 'met-set');
  ok('Régler le débit : liste des types de ticket lus', (await p.$$eval('#met-types-throughput [data-mtype]', l => l.map(x => x.dataset.mtype))).join() === 'Epic,Feature,Sous-tâche,Story', await p.$$eval('#met-types-throughput [data-mtype]', l => l.map(x => x.dataset.mtype).join()));
  ok('Régler le débit : chaque case à cocher est à gauche de son libellé, sur la même ligne (pas empilée)', await p.$$eval('#met-types-throughput label.chk', l => l.length >= 2 && l.every(x => { const c = x.querySelector('input').getBoundingClientRect(), r = x.getBoundingClientRect(); return c.right <= r.left + 30 && Math.abs((c.top + c.height / 2) - (r.top + r.height / 2)) < 4 && r.height < 30; })));
  await p.check('#met-types-throughput [data-mtype="Sous-tâche"]'); await p.click('#met-throughput [data-act="met-save"]');
  ok('Régler le débit : types enregistrés et carte recalculée', await p.evaluate(() => JSON.stringify(S.metrics.calc.throughput.types) === '["Sous-tâche"]') && (await p.textContent('#met-throughput')).includes('2 tickets / sprint'));
  await p.evaluate(() => { S.metrics.calc.throughput.types = []; save(); render(); });
  ok('Carte engagé contre livré : sans engagement figé, pas assez de données', cards['commit-done'] === null);
  const hid = await p.evaluate(() => { S.metrics.calc.lead = { target: null, threshold: null, hidden: true }; S.metrics.calc.inconnu = { target: 1, threshold: 2, hidden: false }; invalidateModel(); return [metCards('team').some(c => c.id === 'lead'), metCards('team', true).some(c => c.id === 'lead'), metSetting('inconnu').target]; });
  ok('Carte masquée retirée (sauf demande), réglage d’un identifiant inconnu inoffensif', JSON.stringify(hid) === '[false,true,1]', JSON.stringify(hid));

  // ---- Tâche 6 : l'onglet Pilotage
  await seed();
  await p.evaluate(() => {
    S.issues['T-a'].summary = '<img src=x onerror="window.__xss=1">';
    ['1', '2', '3'].forEach((n, k) => { S.issues['V-' + n] = { key: 'V-' + n, summary: 'V-' + n, type: 'Story', parent: '', created: '', level: 0, subtask: false, cat: 'done', status: 'Terminé', sp: [10, 20, 30][k], resolved: '', sprints: [{ name: 'S' + n, state: 'closed', start: `2026-0${n}-01`, end: `2026-0${n}-14` }] }; S.order.push('V-' + n); });
    S.metrics.calc = {}; invalidateModel(); try { localStorage.setItem('opo-pilot-open', '{}'); localStorage.removeItem('opo-pilot-seg'); } catch {}
    go('pilot');
  });
  ok('Bouton Pilotage dans le bandeau, après les menus', await p.locator('nav.tabs > button[data-tab="pilot"]').count() === 1);
  ok('Onglet Pilotage : six segments (synthèse, quatre perspectives, outils), la synthèse d’abord', JSON.stringify(await p.$$eval('#pilot [role="tab"]', l => l.map(z => z.dataset.seg))) === '["syn","predict","team","tech","value","tools"]' && await p.locator('#met-syn').count() === 1 && await p.locator('#pilot .met-zone').count() === 0);
  await seg('team');
  const lead = (await p.textContent('#met-lead')).replace(/\s+/g, ' ');
  ok('Carte : titre, valeur, sous-texte, question de décision', /Lead time/.test(lead) && /4,4 j/.test(lead) && /85 %/.test(lead) && /En combien de temps livre-t-on/.test(lead), lead);
  ok('Carte : mini-graphique SVG de la tendance', await p.locator('#met-lead svg.met-spark').count() === 1 && await p.locator('#met-wip svg.met-spark').count() === 0);
  ok('Carte âge du travail en cours : valeur, bouton Détail', (await p.textContent('#met-wip-age')).includes('Le plus ancien') && await p.locator('#met-wip-age [data-act="met-detail"]').count() === 1);
  await p.click('#met-wip-age [data-act="met-detail"]'); await p.waitForSelector('#modal-root #met-aging');
  ok('Détail de l’âge du travail en cours : un tableau ticket par ticket, aucune personne', await p.locator('#met-aging tbody tr').count() >= 1 && !/assign|auteur/i.test(await p.textContent('#met-aging')));
  await p.keyboard.press('Escape');
  // Régler la cible et le seuil
  await menuClick('#met-lead', 'met-set');
  await p.fill('#met-t-lead', '5'); await p.fill('#met-h-lead', '7');
  await p.click('#met-lead [data-act="met-save"]');
  const setL = await p.evaluate(() => ({ c: S.metrics.calc.lead, cls: $('#met-lead').className, txt: $('#met-lead').textContent.replace(/\s+/g, ' ') }));
  ok('Régler : cible et seuil enregistrés dans S.metrics.calc', setL.c && setL.c.target === 5 && setL.c.threshold === 7);
  ok('Régler : état « dans la cible » en texte et en classe, cible rappelée', /ok/.test(setL.cls) && /Dans la cible/.test(setL.txt) && /5 j/.test(setL.txt) && /7 j/.test(setL.txt), setL.txt);
  await menuClick('#met-lead', 'met-set'); await p.fill('#met-t-lead', '9'); await p.fill('#met-h-lead', '5');
  await p.click('#met-lead [data-act="met-save"]');
  ok('Régler : cible moins bonne que le seuil refusée', await p.evaluate(() => S.metrics.calc.lead.target === 5 && S.metrics.calc.lead.threshold === 7) && (await p.textContent('#toast')).includes('meilleure'));
  await p.click('#met-lead [data-act="met-cancel"]');
  // Masquer / rétablir
  await menuClick('#met-wip', 'met-hide');
  ok('Masquer : la carte disparaît, la liste des cartes masquées apparaît', await p.locator('#met-wip').count() === 0 && (await p.textContent('#pilot')).includes('1 carte masquée'));
  await p.click('#pilot [data-act="met-unhide"][data-id="wip"]');
  ok('Rétablir : la carte revient', await p.locator('#met-wip').count() === 1 && await p.evaluate(() => S.metrics.calc.wip.hidden === false));
  // Aide : une fiche par indicateur calculé, repères et réglage de cible / seuil ; lien « Repères » sur chaque carte
  await p.evaluate(() => { go('pilot'); });
  const hp = await p.evaluate(() => { const t = metHelpSections().map(x => x[1]).join(' | '), all = metHelpSections().map(x => x[2]).join(' '); return { t, labels: MET_CALC.map(m => [m.label, all.includes('<h4>' + m.label + ' ')]).filter(x => !x[1]).map(x => x[0]), groups: [...new Set(metHelpSections().map(x => x[3]))].join('|'), n: (all.match(/Repères habituels/g) || []).length, cs: (all.match(/Cible et seuil/g) || []).length }; });
  ok('Aide : chaque indicateur calculé a sa fiche', hp.labels.length === 0 && hp.n === 18 && hp.cs === 18, JSON.stringify(hp.labels) + ' ' + hp.n);
  ok('Aide : sections regroupées, section « Fixer une cible et un seuil »', hp.groups === 'Bien démarrer|Les indicateurs calculés|Aller plus loin' && /Fixer une cible et un seuil/.test(hp.t), hp.t);
  await menuClick('#met-lead', 'met-help');
  ok('Carte : « Repères » ouvre l’aide sur la zone de l’indicateur', await p.locator('#met-help-p-team:not([hidden])').count() === 1 && (await p.textContent('#met-help-p-team')).includes('Repères habituels'));
  await p.keyboard.press('Escape');
  ok('Aide : le paragraphe sur l’indicateur d’impact donne le chemin (+ Indicateur, Portée, case à cocher)', await p.evaluate(() => { const h = metHelpSections().find(x => x[0] === 'comparer')[2]; return /« \+ Indicateur »/.test(h) && /Portée/.test(h) && /Indicateur d’impact de cette Epic/.test(h) && /Relever/.test(h); }));
  ok('Aide : la fiche de la stabilité de la vélocité donne les repères 25 % et 40 %', await p.evaluate(() => { const h = metHelpSections().find(x => x[0] === 'team')[2]; return /25 % ; seuil = 40 %/.test(h) && /moins de 20 à 25 %/.test(h); }));
  // Nuage de points du cycle time
  ok('Nuage du cycle time : absent de la page, ouvert par « Détail » sur la carte cycle time', await p.locator('#pilot #met-scatter').count() === 0 && await p.locator('#met-cycle [data-act="met-detail"]').count() === 1 && await p.locator('#met-lead [data-act="met-detail"]').count() === 0);
  await p.click('#met-cycle [data-act="met-detail"]'); await p.waitForSelector('#modal-root #met-scatter');
  const sc = await p.evaluate(() => ({ dots: $$('#met-scatter .bd-svg circle.met-dot').length, lines: $$('#met-scatter .bd-svg .met-line').length, label: $('#met-scatter .bd-svg').getAttribute('aria-label'), table: $$('#met-scatter table tbody tr').length }));
  ok('Nuage du cycle time : un point par ticket, moyenne et 85e percentile, alternative en tableau', sc.dots === 7 && sc.lines === 2 && /7 tickets/.test(sc.label) && sc.table === 7, JSON.stringify(sc));
  const lg = await p.textContent('#met-scatter .met-legend');
  ok('Nuage du cycle time : légende des points, de la moyenne et du 85e percentile avec leurs valeurs', await p.locator('#met-scatter .met-legend li').count() === 3 && /Un point = un ticket terminé/.test(lg) && /Moyenne \(\d+(,\d)? j\)/.test(lg) && /85 % \(\d+ j\)/.test(lg) && /ou moins/.test(lg), lg);
  ok('Texte de ticket échappé (aucune exécution de HTML)', await p.evaluate(() => window.__xss === undefined) && (await p.innerHTML('#met-scatter')).includes('&lt;img'));
  await p.click('#modal-root .modal footer .btn');
  ok('Détail : se ferme avec « Fermer »', await p.locator('#met-scatter').count() === 0);
  // Segment choisi : mémorisé dans le localStorage, jamais dans S ; l'ancienne clé de repli des zones n'est ni lue ni effacée
  await p.click('#pilot [role="tab"][data-seg="tech"]');
  ok('Segment choisi : un seul tableau de bord, état mémorisé hors de S, ancienne clé de repli intacte', await p.getAttribute('#pilot [data-seg="tech"]', 'aria-selected') === 'true' && await p.locator('#pilot .met-zone').count() === 1
    && await p.evaluate(() => localStorage.getItem('opo-pilot-seg') === 'tech' && localStorage.getItem('opo-pilot-open') === '{}' && !JSON.stringify(S).includes('opo-pilot')));
  // Aide
  await p.click('#view .page-head-top > .disc-help-btn');
  await p.waitForSelector('#modal-root .disc-help-root');
  const help = await p.textContent('#modal-root .disc-help-root');
  ok('Aide : mesures collectives, jamais pour comparer des personnes', /collectives/.test(help) && /personnes/.test(help));
  await p.keyboard.press('Escape');
  // Sans backlog : cartes vides, pas d'erreur
  await p.evaluate(() => { loadState({ version: 2 }); go('pilot'); }); await seg('team');
  ok('Sans backlog : les cartes disent « Données insuffisantes »', (await p.textContent('#met-lead')).includes('Données insuffisantes'));
  ok('Aucun débordement horizontal à 1366 px', await (async () => { await p.setViewportSize({ width: 1366, height: 900 }); return p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth); })());
  ok('Aucune requête Jira ni IA depuis l’onglet', !(await readLog()).some(l => l.p.startsWith('/jira/') || l.p.startsWith('/api/invest') || l.p === '/api/jira/wsjf'));

  // ---- Tâche 7 : réglages du pilotage
  await p.setViewportSize({ width: 1500, height: 1000 });
  await seed();
  await p.evaluate(() => { S.issues['T-a'].hist.splice(1, 0, ['2026-10-07', 'indeterminate', 'En revue']); invalidateModel(); go('settings'); });
  ok('Réglages : section Pilotage (fenêtre, noms de bug, statuts de départ)', await p.locator('#pilot-settings #pil-win').count() === 1 && await p.locator('#pilot-settings #pil-bug').count() === 1
    && JSON.stringify(await p.$$eval('#pilot-settings [data-pilst]', l => l.map(x => x.dataset.pilst))) === '["En cours","En revue","Terminé"]');
  await p.click('#cfg-nav [data-to="pilot-settings"]'); await p.check('#pilot-settings [data-pilst="En revue"]');
  const sr = await p.evaluate(() => ({ st: S.settings.pilotage.startStatuses, start: cycleStart(S.issues['T-a']), pts: flowStats(90).cycle.pts.length }));
  ok('Statut de départ choisi : enregistré, le début du cycle time change', JSON.stringify(sr.st) === '["En revue"]' && sr.start === '2026-10-07' && sr.pts === 1, JSON.stringify(sr));
  await p.uncheck('#pilot-settings [data-pilst="En revue"]');
  ok('Statut de départ retiré : retour à la première entrée en cours', await p.evaluate(() => S.settings.pilotage.startStatuses.length === 0 && cycleStart(S.issues['T-a']) === '2026-10-05'));
  // Minimums d'affichage réglables : 5 / 3 par défaut, bornés, appliqués aux indicateurs
  ok('Minimums : valeurs par défaut 5 et 3, listes dans les Réglages', await p.evaluate(() => S.settings.pilotage.minTickets === 5 && S.settings.pilotage.minSmall === 3) && await p.locator('#pil-mt').count() === 1 && await p.locator('#pil-ms').count() === 1);
  const mc = await p.evaluate(() => ['x', 0, 1, 99, 4.6, '7'].map(v => { const c = pilotClean({ minTickets: v, minSmall: v }); return [c.minTickets, c.minSmall]; }).concat([[pilotClean(null).minTickets, pilotClean({}).minSmall]]));
  ok('pilotClean : minimums bornés (tickets 2–20, sprints 2–10), défauts si absents ou illisibles', JSON.stringify(mc) === '[[5,3],[2,2],[2,2],[20,10],[5,5],[7,7],[5,3]]', JSON.stringify(mc));
  await p.selectOption('#pil-mt', '9');
  ok('Minimum de tickets à 9 : enregistré, flowStats passe sous le seuil (8 tickets)', await p.evaluate(() => S.settings.pilotage.minTickets === 9 && flowStats(90) === null));
  await p.selectOption('#pil-mt', '8');
  ok('Minimum de tickets à 8 : flowStats revient', await p.evaluate(() => flowStats(90) !== null));
  await p.selectOption('#pil-mt', '5'); await p.selectOption('#pil-ms', '2');
  ok('Minimum de sprints à 2 : enregistré', await p.evaluate(() => S.settings.pilotage.minSmall === 2));
  await p.selectOption('#pil-ms', '3');
  await p.selectOption('#pil-win', '30');
  ok('Fenêtre à 30 jours : enregistrée, utilisée par les indicateurs', await p.evaluate(() => S.settings.pilotage.win === 30 && flowIssues(S.settings.pilotage.win).length === 8));
  await p.evaluate(() => go('pilot'));
  ok('Carte lead time : « sur 30 jours »', (await p.textContent('#met-lead')).includes('sur 30 jours'));
  await p.evaluate(() => go('settings'));
  await p.click('#cfg-nav [data-to="pilot-settings"]'); await p.fill('#pil-bug', '('); await p.locator('#pil-bug').blur();
  ok('Motif de bug invalide refusé avec un message', await p.evaluate(() => S.settings.pilotage.bugRe === 'bug|anomalie|défaut|incident') && /invalide/i.test(await p.textContent('#toast')));
  await p.fill('#pil-bug', 'bug|panne'); await p.locator('#pil-bug').blur();
  ok('Motif de bug valide enregistré', await p.evaluate(() => S.settings.pilotage.bugRe === 'bug|panne'));

  // ---- Tâche 8 : indicateurs techniques
  const card = id => p.evaluate(id => { const c = Object.values(MET_PERSP).flatMap(([k]) => metCards(k, true)).find(x => x.id === id); return c && c.res ? { v: c.res.value, n: c.res.num, s: c.res.series, sub: c.res.sub, parts: c.res.parts } : (c ? null : undefined); }, id);
  const world = fn => p.evaluate(fn);
  const bugT = await p.evaluate(() => { loadState({ version: 2 }); return ['Bug', 'Anomalie', 'Défaut', 'Incident', 'bug critique', 'Story', 'Tâche', 'Epic'].map(t => isBug({ type: t })); });
  ok('isBug : Bug, Anomalie, Défaut, Incident reconnus, Story et Tâche non', JSON.stringify(bugT) === '[true,true,true,true,true,false,false,false]', JSON.stringify(bugT));
  await world(() => {
    loadState({ version: 2 });
    const types = ['Story', 'Story', 'Story', 'Story', 'Bug', 'Bug', 'Tâche', 'Tâche'];
    types.forEach((t, k) => { const key = 'M-' + k; S.issues[key] = { key, summary: key, type: t, level: 0, subtask: false, cat: 'done', status: 'Terminé', parent: '', created: '2026-10-01', resolved: '2026-10-' + String(10 + k).padStart(2, '0') }; S.order.push(key); });
    invalidateModel();
  });
  const mix = await card('mix');
  ok('Répartition du travail : parts par type, total 100 %, part des bugs en valeur', mix && mix.v === '25 % de bugs' && mix.n === 25 && mix.parts.reduce((a, x) => a + x.pct, 0) === 100 && /Story 50 %/.test(mix.sub), JSON.stringify(mix));
  const mix2 = await world(() => { ['M-3', 'M-4', 'M-5', 'M-6', 'M-7'].forEach(k => { delete S.issues[k]; S.order = S.order.filter(x => x !== k); }); ['Bug'].forEach((t, k) => { const key = 'N-' + k; S.issues[key] = { key, summary: key, type: t, level: 0, subtask: false, cat: 'done', status: 'Terminé', parent: '', created: '2026-10-01', resolved: '2026-10-20' }; S.order.push(key); }); invalidateModel(); return metCards('tech').find(c => c.id === 'mix').res; });
  ok('Répartition : moins de 5 tickets, données insuffisantes', mix2 === null);
  await world(() => {
    loadState({ version: 2 });
    const sp = (n, a, b) => ({ name: 'S' + n, state: 'closed', start: a, end: b });
    S.issues['C-1'] = { key: 'C-1', summary: 'C-1', type: 'Story', level: 0, subtask: false, cat: 'done', status: 'Terminé', parent: '', created: '2026-08-20', resolved: '', sprints: [sp(1, '2026-09-01', '2026-09-14'), sp(2, '2026-09-15', '2026-09-28'), sp(3, '2026-09-29', '2026-10-12')] };
    S.order.push('C-1');
    const bug = (k, c, r, cat) => { const key = 'B-' + k; S.issues[key] = { key, summary: key, type: 'Bug', level: 0, subtask: false, cat: cat || 'done', status: cat === 'new' ? 'À faire' : 'Terminé', parent: '', created: c, resolved: r }; S.order.push(key); };
    bug(1, '2026-09-02', '2026-09-03'); bug(2, '2026-09-04', '2026-09-20'); bug(3, '2026-09-16', '2026-09-17'); bug(4, '2026-09-10', '2026-10-01'); bug(5, '2026-10-05', '', 'new');
    bug(6, '2026-10-25', '', 'new'); bug(7, '2026-10-14', '', 'new'); bug(8, '2026-11-02', '', 'indeterminate');
    invalidateModel();
  });
  const bo = await card('bugs-open'), bf = await card('bugs-flow');
  ok('Bugs ouverts : nombre, âge médian et plus ancien en jours calendaires', bo && bo.n === 4 && /âge médian 10 j/.test(bo.sub) && /plus ancien 30 j/.test(bo.sub), JSON.stringify(bo));
  ok('Bugs créés et résolus par sprint : écart par sprint', bf && JSON.stringify(bf.s) === '[2,-1,0]' && /créés 5/.test(bf.sub) && /résolus 4/.test(bf.sub) && bf.v === '+0,3 / sprint', JSON.stringify(bf));
  const hl = await world(() => { const c = metCards('tech').find(x => x.id === 'health'); return { n: c.res && c.res.num, real: healthReport().keys.size, badge: $('#health-badge') ? $('#health-badge').title : '' }; });
  ok('Santé du backlog : même total que la règle de santé, sans la dupliquer', hl.n === hl.real && hl.n > 0, JSON.stringify(hl));
  await world(() => { loadState({ version: 2 }); });
  ok('Sans ticket : indicateurs techniques vides', await world(() => metCards('tech').every(c => c.res === null)));

  // ---- Tâche 9 : prévisibilité des releases
  const rel0 = await world(() => {
    loadState({ version: 2 });
    S.slices = [{ id: 'r1', name: 'R1', date: '2026-09-10', delivered: '2026-09-14' }, { id: 'r2', name: 'R2', date: '2026-09-30', delivered: '2026-09-30' }, { id: 'r3', name: 'R3', date: '2026-10-16', delivered: '2026-10-15' },
      { id: 'r4', name: 'R4', date: '', delivered: '2026-10-20' }, { id: 'r5', name: 'R5', date: '2026-12-01', delivered: '' }];
    return ['date-gap', 'on-time'].map(id => { const c = metCards('predict').find(x => x.id === id); return c && c.res && { v: c.res.value, n: c.res.num, s: c.res.series, sub: c.res.sub }; });
  });
  ok('Écart de date : médiane en jours ouvrés (85e percentile en sous-texte), une valeur par release livrée (sans date prévue ignorée)', rel0[0] && rel0[0].v === '0 j' && JSON.stringify(rel0[0].s) === '[2,0,-1]' && /85 % des releases à \+2 j ou moins/.test(rel0[0].sub) && /3 releases/.test(rel0[0].sub) && /la dernière : -1 j/.test(rel0[0].sub) && /plus grand retard : \+2 j/.test(rel0[0].sub), JSON.stringify(rel0[0]));
  ok('Livrées à l’heure : 2 sur 3, date prévue ou avant', rel0[1] && rel0[1].v === '67 %' && /2 sur 3/.test(rel0[1].sub), JSON.stringify(rel0[1]));
  const rel1 = await world(() => { S.slices = S.slices.slice(0, 2); invalidateModel(); return metCards('predict').map(c => c.res); });
  ok('Moins de 3 releases livrées : données insuffisantes', rel1.every(r => r === null));
  const rel2 = await world(() => { S.slices = [{ id: 'a', name: 'A', date: '2026-09-10', delivered: '2026-09-09' }, { id: 'b', name: 'B', date: '2026-09-10', delivered: '2026-09-08' }, { id: 'c', name: 'C', date: '2026-09-10', delivered: '2026-09-10' }]; invalidateModel(); return metCards('predict').find(c => c.id === 'date-gap').res.value; });
  ok('Avance : écart négatif sans signe plus', rel2 === '-1 j', rel2);

  // ---- Tâche 10 : Discovery et valeur
  const disc = await world(() => {
    loadState({ version: 2 });
    const day = d => new Date(d + 'T12:00:00').getTime();
    const hyp = (id, text, verdict) => ({ id, text, verdict, method: '', criterion: '' });
    const fiche = (id, status, hyps, o = {}) => ({ id, title: 'Fiche ' + id, status, hypotheses: hyps, decisions: [], created: day('2026-09-01'), updated: day('2026-09-01'), review: [], ...o });
    S.discovery = [
      fiche('f1', 'test', [hyp('h1', 'Nous pensons que A', 'confirmed'), hyp('h2', 'Nous pensons que B', 'refuted'), hyp('h3', 'Nous pensons que C', 'open'), hyp('h0', '', 'open')], { review: [{ crit: 'a', value: '', verdict: 'met', date: '' }, { crit: 'b', value: '', verdict: 'partial', date: '' }] }),
      fiche('f2', 'valid', [hyp('h4', 'Nous pensons que D', 'inconclusive'), hyp('h5', 'Nous pensons que E', 'confirmed')], { decisions: [{ id: 'd1', status: 'valid', date: '2026-09-08' }], review: [{ crit: 'c', value: '', verdict: 'met', date: '' }, { crit: 'd', value: '', verdict: 'missed', date: '' }, { crit: 'e', value: '', verdict: '', date: '' }] }),
      fiche('f3', 'drop', [hyp('h6', 'Nous pensons que F', 'refuted'), hyp('h7', 'Nous pensons que G', 'open')], { decisions: [{ id: 'd2', status: 'drop', date: '2026-09-15' }] }),
      fiche('f4', 'valid', [], { created: day('2026-09-14'), decisions: [{ id: 'd3', status: 'valid', date: '2026-09-16' }] }),
      fiche('f5', 'valid', [], { created: day('2026-09-20'), decisions: [{ id: 'd4', status: 'valid', date: '2026-09-10' }] }),   // décision avant la création : ignorée
      fiche('f6', 'explore', []),
    ];
    const get = id => { const c = metCards('value', true).find(x => x.id === id); return c && c.res ? { v: c.res.value, n: c.res.num, s: c.res.series, sub: c.res.sub } : null; };
    return { hv: get('hyp-verdicts'), delay: get('idea-delay'), rev: get('reviews') };
  });
  ok('Hypothèses tranchées : confirmées, infirmées, non concluantes, à tester (fiche abandonnée : seulement ses verdicts)', disc.hv && disc.hv.v === '5 tranchées' && disc.hv.n === 5 && /2 confirmées/.test(disc.hv.sub) && /2 infirmées/.test(disc.hv.sub) && /1 non concluante/.test(disc.hv.sub) && /1 à tester/.test(disc.hv.sub), JSON.stringify(disc.hv));
  ok('Délai de l’idée à la décision : médiane en jours ouvrés, décision avant création ignorée', disc.delay && disc.delay.v === '5 j' && JSON.stringify(disc.delay.s) === '[5,10,2]' && /3 fiches/.test(disc.delay.sub), JSON.stringify(disc.delay));
  ok('Bilans après livraison : critères atteints sur critères jugés', disc.rev && disc.rev.v === '50 %' && /2 atteints/.test(disc.rev.sub) && /1 partiel/.test(disc.rev.sub) && /1 non atteint/.test(disc.rev.sub), JSON.stringify(disc.rev));
  const discNone = await world(() => { S.discovery = []; return metCards('value').every(c => c.res === null); });
  ok('Sans fiche : indicateurs de valeur vides', discNone);
  const leak = await world(() => { S.interviews = [{ id: 'i1', who: 'P1', quotes: 'Citation très confidentielle de Mme Durand', fiches: [] }]; go('pilot'); return document.body.innerText; });
  ok('Aucun contenu d’entretien dans le Pilotage', !/confidentielle|Durand/.test(leak));

  // ---- Correctif de la relecture finale : le cycle time exige 5 tickets avec un début lu
  await seed();
  const cyc = await world(() => {
    Object.values(S.issues).forEach(i => { delete i.hist; }); invalidateModel();
    const none = metCards('team').find(c => c.id === 'cycle').res, leadOk = metCards('team').find(c => c.id === 'lead').res;
    ['a', 'b', 'c'].forEach(k => { S.issues['T-' + k].hist = [[S.issues['T-' + k].created, 'indeterminate', 'En cours']]; }); invalidateModel();
    const few = metCards('team').find(c => c.id === 'cycle').res;
    go('pilot'); return { none, leadOk: !!leadOk, few, scatter: document.querySelectorAll('#met-scatter').length, txt: $('#met-cycle').textContent };
  });
  ok('Aucun début lu : le cycle time dit « Données insuffisantes », jamais « null j »', cyc.none === null && cyc.leadOk && !/null/.test(cyc.txt) && /Données insuffisantes/.test(cyc.txt), cyc.txt);
  ok('3 tickets avec un début lu : pas de médiane sur si peu, ni de nuage', cyc.few === null && cyc.scatter === 0);

  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
