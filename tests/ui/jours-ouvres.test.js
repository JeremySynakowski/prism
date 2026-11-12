// Jours ouvrés (lundi à vendredi) : isWorkDay, workDays, addWorkDays, daysUntil (commun.js), durée d'un sprint (fcDays),
// dates probables (fcDates), temps du sprint (sprTime), délais des rappels (tdDays). Un week-end compte comme le vendredi.
// Fonctions pures appelées dans la page : aucune connexion à Jira. La date du jour est figée par le faux serveur (un mercredi).
const { chromium } = require('playwright');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await p.goto(URL0); await p.waitForSelector('nav.tabs');
  const ev = (f, a) => p.evaluate(f, a);
  // 2026-11-02 lundi, 03 mardi, 04 mercredi, 05 jeudi, 06 vendredi, 07 samedi, 08 dimanche, 09 lundi, 13 vendredi, 16 lundi
  ok('Date du jour figée par le faux serveur (mercredi 2026-11-04)', await ev(() => todayS() === '2026-11-04' && new Date().getDay() === 3));
  ok('isWorkDay : lundi à vendredi oui, samedi et dimanche non', JSON.stringify(await ev(() => ['2026-11-02', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09'].map(isWorkDay))) === '[true,true,false,false,true]');
  ok('isWorkDay : jours d’avant 1970 et d’une autre année', await ev(() => isWorkDay('1969-12-31') && !isWorkDay('1969-12-28') && isWorkDay('2028-02-29') && !isWorkDay('2027-01-02')));
  const wd = await ev(() => [['2026-11-02', '2026-11-03'], ['2026-11-06', '2026-11-09'], ['2026-11-07', '2026-11-09'], ['2026-11-08', '2026-11-09'], ['2026-11-02', '2026-11-16'],
    ['2026-11-04', '2026-11-04'], ['2026-11-07', '2026-11-08'], ['2026-11-09', '2026-11-04'], ['2026-11-04', '2026-11-18']].map(([a, c]) => workDays(a, c)));
  ok('workDays : lundi → mardi 1, vendredi → lundi 1, samedi → lundi 1, 2 semaines 10, le week-end ne compte pas, négatif avant', JSON.stringify(wd) === '[1,1,1,1,10,0,0,-3,10]', JSON.stringify(wd));
  const aw = await ev(() => [['2026-11-04', 1], ['2026-11-06', 1], ['2026-11-04', 3], ['2026-11-04', 10], ['2026-11-07', 1], ['2026-11-08', 0], ['2026-11-07', 0], ['2026-11-09', -1], ['2026-11-04', -3], ['2026-11-04', 0]].map(([s, k]) => addWorkDays(s, k)));
  ok('addWorkDays : saute le week-end, jamais un samedi ni un dimanche, le week-end part du vendredi', JSON.stringify(aw) === JSON.stringify(['2026-11-05', '2026-11-09', '2026-11-09', '2026-11-18', '2026-11-09', '2026-11-06', '2026-11-06', '2026-11-06', '2026-10-30', '2026-11-04']), JSON.stringify(aw));
  ok('addWorkDays et workDays sont réciproques sur 400 jours', await ev(() => { let s = '2026-11-02'; for (let k = 0; k < 400; k++, s = addDays(s, 1)) for (const j of [-23, -1, 0, 1, 7, 30]) { const r = addWorkDays(s, j); if (!isWorkDay(r) || (isWorkDay(s) && workDays(s, r) !== j)) return false; } return true; }));
  ok('daysUntil : jamais 0 pour une autre date (échéance un samedi → demain si on est vendredi)', JSON.stringify(await ev(() => [daysUntil('2026-11-04', '2026-11-04'), daysUntil('2026-11-07', '2026-11-06'), daysUntil('2026-11-05'), daysUntil('2026-11-09', '2026-11-06'), daysUntil('2026-11-03')])) === '[0,1,1,1,-1]');

  // Durée d'un sprint : jours ouvrés entre le début et la fin (14 jours calendaires = 10), sinon semaines × 5
  const fd = await ev(() => {
    const h = (a, c) => [{ name: 'A', start: a, end: c, pts: 1 }];
    const r = [fcDays(h('2026-10-05', '2026-10-19')).n, fcDays(h('2026-10-05', '2026-10-16')).n, fcDays(h('2026-10-05', '2026-10-26')).n];
    S.settings.forecast.weeks = 3; r.push(fcDays([]).n, fcDays([]).jira); S.settings.forecast.weeks = 2; return r;
  });
  ok('fcDays : sprint Jira lundi → lundi 10, lundi → vendredi 9, lundi → lundi à 3 semaines 15 ; réglage 3 semaines = 15', JSON.stringify(fd) === '[10,9,15,15,false]', JSON.stringify(fd));
  // Date probable : jamais un week-end, sprints × durée en jours ouvrés (une seule date, au rythme moyen : 7,5 points par sprint de 10 jours)
  const fc = await ev(() => {
    const v = { src: 'manual', avg: 7.5, days: { n: 10, jira: false } }, out = [];
    ['2026-11-04', '2026-11-06', '2026-11-07', '2026-11-09'].forEach(t => { const r = fcDates({ target: '' }, 15, v, t); out.push(r.mean, r.meanN); });
    return out;
  });
  ok('fcDates : 2 sprints de 10 jours depuis un mercredi → +20 jours ouvrés ; depuis un week-end, comme le vendredi',
    JSON.stringify(fc) === JSON.stringify(['2026-12-02', 2, '2026-12-04', 2, '2026-12-04', 2, '2026-12-07', 2]), JSON.stringify(fc));
  // Date probable en jours ouvrés réels : le reste ne se pousse pas à la fin d'un sprint entier (5 points au rythme de 10 par sprint de 10 jours = 5 jours ouvrés)
  const fr = await ev(() => {
    const v = { src: 'manual', avg: 10, days: { n: 10, jira: false } }, a = fcDates({ target: '' }, 5, v, '2026-11-04'), b = fcDates({ target: '' }, 1, v, '2026-11-04');
    return [a.mean, a.meanN, b.mean, a.opt === undefined, a.pes === undefined, fcDates({ target: '' }, 5, { src: '' }, '2026-11-04').mean === undefined];
  });
  ok('fcDates : 5 points sur 10 par sprint → +5 jours ouvrés (pas +10) ; 1 point → le lendemain au moins ; « dans 1 sprint » ; plus de date optimiste ni pessimiste',
    JSON.stringify(fr) === JSON.stringify(['2026-11-11', 1, '2026-11-05', true, true, true]), JSON.stringify(fr));
  // Libellé « dans ce sprint » / « dans N sprints » : rang de la date probable par rapport à la fin du sprint en cours (vendredi 13 novembre)
  const rk = await ev(() => {
    const v = { src: 'manual', avg: 10, days: { n: 10, jira: false } };
    S.issues = { 'A-1': { key: 'A-1', sprints: [{ name: 'S1', state: 'active', start: '2026-11-02', end: '2026-11-13' }] } };
    const r = [5, 10, 11, 25].map(left => fcDates({ target: '' }, left, v, '2026-11-04').meanN);
    S.issues = {}; return r.concat([fcDates({ target: '' }, 5, v, '2026-11-04').meanN, fcSprintWord(0), fcSprintWord(2)]);
  });
  ok('fcDates : fin dans le sprint en cours → 0 (« ce sprint »), puis 1, 2, 3 sprints après lui ; sans sprint en cours, reste ÷ vélocité',
    JSON.stringify(rk) === JSON.stringify([0, 1, 1, 2, 1, 'ce sprint', '2 sprints']), JSON.stringify(rk));
  // Voyant : écart signé en jours ouvrés entre la fin probable (mercredi 4 + 5 jours ouvrés = mercredi 11) et la date prévue
  const lt = await ev(() => {
    const v = { src: 'manual', avg: 10, days: { n: 10, jira: false } };
    return ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-16', ''].map(t => { const r = fcDates({ target: t }, 5, v, '2026-11-04'); return [r.light, r.gap || 0]; });
  });
  ok('Voyant : fin probable mercredi 11 ; prévue lundi 9 (+2 j) → En retard, mardi 10 (+1 j) → À risque, mercredi 11 (0) → Dans les temps, jeudi 12 (−1 j) → En avance',
    JSON.stringify(lt.slice(0, 4)) === JSON.stringify([['late', 2], ['risk', 1], ['ok', 0], ['ahead', 0]]), JSON.stringify(lt));
  ok('Voyant : prévue vendredi 13, samedi 14 ou lundi 16 → En avance ; sans date prévue → Sans date prévue (la date probable reste calculée)',
    JSON.stringify(lt.slice(4)) === JSON.stringify([['ahead', 0], ['ahead', 0], ['ahead', 0], ['nodate', 0]]), JSON.stringify(lt));
  // Week-end : un samedi ou un dimanche compte comme le vendredi ; fin probable vendredi 13 (vendredi 6 + 5 jours ouvrés)
  const we = await ev(() => {
    const v = { src: 'manual', avg: 10, days: { n: 10, jira: false } };
    return ['2026-11-13', '2026-11-14', '2026-11-15', '2026-11-12', '2026-11-11'].map(t => fcDates({ target: t }, 5, v, '2026-11-06').light);
  });
  ok('Voyant : fin probable vendredi 13 ; prévue vendredi, samedi ou dimanche → Dans les temps, jeudi → À risque, mercredi → En retard',
    JSON.stringify(we) === JSON.stringify(['ok', 'ok', 'ok', 'risk', 'late']), JSON.stringify(we));
  ok('Vélocité inconnue → unknown, même avec une date prévue', await ev(() => fcDates({ target: '2026-11-20' }, 5, { src: null, days: { n: 10 } }, '2026-11-04').light === 'unknown'));
  ok('Dates probables toujours un jour ouvré', await ev(() => { const v = { src: 'manual', avg: 5, days: { n: 10, jira: false } }; for (let k = 0; k < 60; k++) for (const l of [1, 9, 40]) { const r = fcDates({ target: '' }, l, v, addDays('2026-11-02', k)); if (!isWorkDay(r.mean)) return false; } return true; }));
  // Temps du sprint : jours restants / écoulés en jours ouvrés
  const st = await ev(() => ['2026-11-05', '2026-11-06', '2026-11-07', '2026-11-09', '2026-11-10'].map(t => { const x = sprTime({ start: '2026-10-26', end: '2026-11-09' }, t); return [x.len, x.left, x.elapsed]; }));
  ok('sprTime : sprint du 26/10 au 09/11 (11 jours, premier et dernier compris) ; jeudi 6 jours restants… dimanche 1, lundi dernier jour, mardi fin dépassée', JSON.stringify(st) === '[[11,2,8],[11,1,9],[11,1,9],[11,0,10],[11,-1,11]]', JSON.stringify(st));
  ok('sprWhen : « dans 2 j » pour un jeudi + 2 jours ouvrés, vendredi → lundi = 1 jour', await ev(() => sprWhen('2026-11-06') === 'dans 2 j' && sprWhen('2026-11-04') === 'aujourd’hui' && sprWhen('2026-11-03') === 'il y a 1 j'));
  // Rappels : les délais comptent en jours ouvrés
  ok('tdDays : vendredi → lundi = 1 jour, mercredi → mercredi suivant = 5, pas de jour de week-end', JSON.stringify(await ev(() => [tdDays('2026-11-09', '2026-11-06'), tdDays('2026-11-11', '2026-11-04'), tdDays('2026-11-03', '2026-11-06')])) === '[1,5,-3]');
  ok('tdIn : fenêtre de 14 à 30 jours ouvrés écoulés', JSON.stringify(await ev(() => ['2026-10-16', '2026-10-15', '2026-09-23', '2026-09-22'].map(d => tdIn(d, '2026-11-04', [14, 30])))) === '[false,true,true,false]');
  const kn = await ev(() => ['2026-11-06', '2026-11-16', '2026-11-04'].map(d => homeKpiNext({ date: d, label: 'Jalon' }).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')));
  ok('Prochaine échéance : J-2 (vendredi), J-8 (lundi suivant, week-end non compté), aujourd’hui', kn[0].includes('J-2') && kn[1].includes('J-8') && kn[2].includes('Aujourd’hui') && kn[0].includes('Bientôt') && !kn[1].includes('Bientôt'), JSON.stringify(kn));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
