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
  const fs = await p.evaluate(() => { const f = flowStats(90); return { n: f.n, lead: [f.lead.p50, f.lead.p85, f.lead.pts.length], cycle: [f.cycle.p50, f.cycle.p85, f.cycle.pts.length, f.cycle.excluded], keys: flowIssues(90).map(i => i.key).sort().join(',') }; });
  ok('flowIssues : terminés dans la fenêtre, hors sous-tâche, Epic, ouverts et anciens', fs.keys === 'T-a,T-b,T-c,T-d,T-e,T-f,T-g,T-h', fs.keys);
  ok('flowStats : lead time médiane et 85e percentile en jours ouvrés', JSON.stringify(fs.lead) === '[3,6,8]', JSON.stringify(fs.lead));
  ok('flowStats : cycle time, ticket jamais en cours exclu', JSON.stringify(fs.cycle) === '[4,5,7,1]' && fs.n === 8, JSON.stringify(fs.cycle));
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
  const wip = await p.evaluate(() => { const w = wipStats(); return { n: w.n, ages: w.ages.slice().sort((a, c) => a - c), p85: w.p85 }; });
  ok('wipStats : tickets en cours, âge en jours depuis le début du travail (sinon la création)', wip.n === 2 && JSON.stringify(wip.ages) === '[5,9]' && wip.p85 === 9, JSON.stringify(wip));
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
  ok('Registre : identifiants stables de l’équipe / flux', ['throughput', 'lead', 'cycle', 'wip', 'wip-age', 'vel-stab', 'commit-done'].every(k => ids.includes(k)), ids.join(','));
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
  ok('Carte lead time : médiane en jours ouvrés, 85e percentile en sous-texte', cards.lead && cards.lead.v === '3 j' && cards.lead.n === 3 && /85 %/.test(cards.lead.sub) && /6 j/.test(cards.lead.sub), JSON.stringify(cards.lead));
  ok('Carte cycle time : médiane, tickets sans début signalés', cards.cycle && cards.cycle.v === '4 j' && /1 sans début/.test(cards.cycle.sub), JSON.stringify(cards.cycle));
  ok('Cartes lead et cycle : série hebdomadaire', cards.lead.s.length >= 3 && cards.lead.s.every(x => typeof x === 'number'));
  ok('Carte travail en cours : 2 tickets', cards.wip && cards.wip.v === '2' && cards.wip.n === 2, JSON.stringify(cards.wip));
  ok('Carte âge du travail en cours : sous 3 tickets, pas assez de données', cards['wip-age'] === null);
  ok('Carte stabilité de la vélocité : 41 % sur 3 sprints', cards['vel-stab'] && cards['vel-stab'].v === '41 %' && cards['vel-stab'].s.length === 3, JSON.stringify(cards['vel-stab']));
  ok('Carte débit : 1 ticket par sprint sur 3 sprints', cards.throughput && cards.throughput.n === 1 && cards.throughput.s.length === 3, JSON.stringify(cards.throughput));
  ok('Carte engagé contre livré : sans engagement figé, pas assez de données', cards['commit-done'] === null);
  const hid = await p.evaluate(() => { S.metrics.calc.lead = { target: null, threshold: null, hidden: true }; S.metrics.calc.inconnu = { target: 1, threshold: 2, hidden: false }; invalidateModel(); return [metCards('team').some(c => c.id === 'lead'), metCards('team', true).some(c => c.id === 'lead'), metSetting('inconnu').target]; });
  ok('Carte masquée retirée (sauf demande), réglage d’un identifiant inconnu inoffensif', JSON.stringify(hid) === '[false,true,1]', JSON.stringify(hid));

  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
