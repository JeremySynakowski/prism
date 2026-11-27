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

  // ---- Tâche 2 : cartes et relevés
  await world(() => {
    loadState({ version: 2 });
    S.issues['E-1'] = { key: 'E-1', summary: 'Payer avec son mobile', type: 'Epic', level: 1, subtask: false, cat: 'indeterminate', status: 'En cours', parent: '', created: '2026-09-01' }; S.order.push('E-1');
    const it = (o) => ({ name: 'X', persp: 'value', unit: '', dir: 'up', question: '', target: null, threshold: null, scope: { type: 'product', key: '' }, impact: false, readings: [], archived: false, created: '2026-09-01', ...o });
    S.metrics.items = [
      it({ id: 'ad', name: 'Adoption', unit: '%', question: 'Les clients utilisent-ils la fonction ?', target: 60, threshold: 30, readings: [{ date: '2026-09-05', value: 35, note: '' }, { date: '2026-10-05', value: 40, note: 'sondage' }, { date: '2026-10-20', value: 45, note: '' }] }),
      it({ id: 'nr', name: 'Satisfaction', persp: 'value', unit: '/10' }),
      it({ id: 'ep', name: 'Paiements mobiles', persp: 'value', scope: { type: 'epic', key: 'E-1' } }),
      it({ id: 'ab', name: 'Autre Epic', persp: 'tech', dir: 'down', scope: { type: 'epic', key: 'PAY-999' } }),
      it({ id: 'xs', name: '<img src=x onerror="window.__xss2=1">', persp: 'tech', note: '' }),
    ];
    go('pilot');
  });
  const c1 = (await p.textContent('#met-ad')).replace(/\s+/g, ' ');
  ok('Carte saisie : dernier relevé, date, nombre de relevés, question', /45 %/.test(c1) && /20\/10\/2026/.test(c1) && /3 relevés/.test(c1) && /Les clients utilisent-ils/.test(c1), c1);
  ok('Carte saisie : état d’après la cible et le seuil, tendance', /À surveiller/.test(c1) && await p.locator('#met-ad svg.met-spark').count() === 1 && /Cible ≥ 60 %/.test(c1));
  ok('Carte sans relevé : « Aucun relevé », jamais « Données insuffisantes »', /Aucun relevé/.test(await p.textContent('#met-nr')) && !/Données insuffisantes/.test(await p.textContent('#met-nr')));
  ok('Portée Epic : titre de l’Epic ; Epic absente du backlog lu signalée', /Payer avec son mobile/.test(await p.textContent('#met-ep')) && /absente du backlog lu/.test(await p.textContent('#met-ab')));
  ok('Nom saisi échappé', await world(() => window.__xss2 === undefined) && (await p.innerHTML('#pilot')).includes('&lt;img'));
  ok('Les indicateurs saisis sont dans leur zone (valeur, technique)', await p.locator('.met-zone[data-persp="value"] #met-ad').count() === 1 && await p.locator('.met-zone[data-persp="tech"] #met-ab').count() === 1);
  // Relever
  await p.click('#met-ad [data-act="met-read"]');
  await p.fill('#mr-d-ad', '2026-11-03'); await p.fill('#mr-v-ad', '52,5'); await p.fill('#mr-n-ad', 'après la campagne');
  await p.click('#met-ad [data-act="met-read-save"]');
  const r1 = await world(() => S.metrics.items[0].readings);
  ok('Relever : enregistré, trié, valeur à virgule', r1.length === 4 && r1[3].date === '2026-11-03' && r1[3].value === 52.5 && r1[3].note === 'après la campagne');
  ok('Relever : la carte montre le nouveau relevé', /52,5 %/.test(await p.textContent('#met-ad')) && /4 relevés/.test(await p.textContent('#met-ad')));
  await p.click('#met-ad [data-act="met-read"]'); await p.fill('#mr-d-ad', '2026-11-03'); await p.fill('#mr-v-ad', '55');
  await p.click('#met-ad [data-act="met-read-save"]');
  ok('Relever le même jour : remplace, ne double pas', await world(() => S.metrics.items[0].readings.length === 4 && S.metrics.items[0].readings[3].value === 55) && /remplacé/.test(await p.textContent('#toast')));
  await p.click('#met-ad [data-act="met-read"]'); await p.fill('#mr-d-ad', '2026-12-25'); await p.fill('#mr-v-ad', '60');
  await p.click('#met-ad [data-act="met-read-save"]');
  ok('Relever : date future refusée', await world(() => S.metrics.items[0].readings.length === 4) && /future|invalide/i.test(await p.textContent('#toast')));
  await p.fill('#mr-d-ad', '2026-11-04'); await p.fill('#mr-v-ad', 'abc');
  await p.click('#met-ad [data-act="met-read-save"]');
  ok('Relever : valeur non numérique refusée', await world(() => S.metrics.items[0].readings.length === 4) && /nombre/i.test(await p.textContent('#toast')));
  await p.click('#met-ad [data-act="met-cancel"]');
  // Supprimer un relevé
  await p.click('#met-ad summary'); 
  await world(() => { document.querySelector('#toast').innerHTML = ''; });   // les messages d'erreur restent affichés et couvriraient le bouton
  await p.click('#met-ad [data-act="met-read-del"][data-date="2026-09-05"]');
  await p.click('#modal-root .btn.primary');
  ok('Supprimer un relevé : après confirmation', await world(() => S.metrics.items[0].readings.length === 3 && !S.metrics.items[0].readings.some(r => r.date === '2026-09-05')));
  ok('Aucun appel Jira ni IA', !(await readLog()).some(l => l.p.startsWith('/jira/') || l.p.startsWith('/api/invest')));

  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
