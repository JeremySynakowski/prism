// Pilotage, étape 2 : indicateurs saisis (modèle, relevés, création, CSV, comparaison d'Epics, impact des Epics livrées).
// Rien vers Jira ni l'IA ; mesures collectives ; la date du jour est figée par le faux serveur (mercredi 2026-11-04).
const { chromium } = require('playwright');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  await p.goto(URL0); await p.waitForSelector('nav.tabs');
  const world = fn => p.evaluate(fn);

  // ---- Tâche 1 : modèle des indicateurs saisis
  const m1 = await world(() => {
    loadState({ version: 2, metrics: { items: [
      { id: 'a', name: '  Adoption  ', persp: 'value', unit: '%', dir: 'up', question: 'Q', target: 60, threshold: 30, scope: { type: 'product', key: '' }, impact: true,
        readings: [{ date: '2026-10-05', value: 40, note: 'n' }, { date: '2026-09-05', value: '35,5', note: '' }, { date: '2026-10-05', value: 45, note: 'remplace' }, { date: 'xx', value: 1 }, { date: '2026-10-06', value: 'abc' }, { date: '2026-10-07', value: 50, note: 'y'.repeat(400) }],
        archived: true, created: '2026-09-01' },
      { id: 'b', name: 'Incidents', persp: 'nimporte', unit: 'u'.repeat(50), dir: 'sideways', scope: { type: 'epic', key: 'PAY-1' }, impact: true, readings: 'non' },
      { id: 'c', name: '', persp: 'tech' }, { id: 'a', name: 'Doublon', persp: 'tech' }, 'x', null,
      { id: 'd', name: 'Release', persp: 'predict', scope: { type: 'planete', key: 'z' }, impact: true }],
      decisions: [], calc: {} } });
    return S.metrics.items;
  });
  const [ia, ib, id] = m1;
  ok('metClean : indicateurs sans nom, doublons et formes invalides écartés', m1.length === 3 && ia.id === 'a' && ib.id === 'b' && id.id === 'd', JSON.stringify(m1.map(x => x.id)));
  ok('metClean : nom nettoyé, cible et seuil numériques, archivé conservé', ia.name === 'Adoption' && ia.target === 60 && ia.threshold === 30 && ia.archived === true && ia.created === '2026-09-01');
  ok('metClean : relevés triés par date, un par jour (le dernier gagne), valeur décimale à virgule, invalides écartés, note limitée à 300',
    JSON.stringify(ia.readings.map(r => [r.date, r.value])) === '[["2026-09-05",35.5],["2026-10-05",45],["2026-10-07",50]]' && ia.readings[1].note === 'remplace' && ia.readings[2].note.length === 300, JSON.stringify(ia.readings));
  ok('metClean : perspective, sens, unité et relevés par défaut', ib.persp === 'value' && ib.dir === 'up' && ib.unit.length === 20 && Array.isArray(ib.readings) && ib.readings.length === 0);
  ok('metClean : impact seulement pour une Epic ; portée inconnue ramenée au produit', ia.impact === false && ib.impact === true && ib.scope.key === 'PAY-1' && id.scope.type === 'product' && id.impact === false);
  const m2 = await world(() => { loadState({ version: 2, metrics: { items: Array.from({ length: 130 }, (_, k) => ({ id: 'i' + k, name: 'N' + k, persp: 'tech' })), decisions: [], calc: {} } }); return S.metrics.items.length; });
  ok('metClean : 100 indicateurs au plus', m2 === 100);
  const m3 = await world(() => { loadState({ version: 2, metrics: { items: [{ id: 'e1', name: 'A', persp: 'value', scope: { type: 'epic', key: 'E-1' }, impact: true }, { id: 'e2', name: 'B', persp: 'value', scope: { type: 'epic', key: 'E-1' }, impact: true }], decisions: [], calc: {} } }); return S.metrics.items.map(x => x.impact); });
  ok('metClean : un seul indicateur d’impact par Epic', JSON.stringify(m3) === '[true,false]', JSON.stringify(m3));
  const rt = await world(() => { const part = JSON.parse(JSON.stringify(pcPart())); loadState({ version: 2, ...part }); return JSON.stringify(S.metrics.items.map(x => x.id)); });
  ok('Sauvegarde puis restauration des indicateurs', rt === '["e1","e2"]');

  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
