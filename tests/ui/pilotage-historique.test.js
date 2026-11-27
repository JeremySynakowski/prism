// Pilotage, livraison 1 : modèle S.metrics, réglages, lecture de l'historique Jira (cycle time).
// Jamais d'auteur ni d'assigné stocké ; Jira en lecture seule (GET uniquement).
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

  // ---- Tâche 1 : modèle et réglages
  const m0 = await p.evaluate(() => { loadState({ version: 2 }); return { metrics: S.metrics, set: S.settings.pilotage, empty: pcEmpty() }; });
  ok('État ancien sans metrics : S.metrics vide', m0.metrics && Array.isArray(m0.metrics.items) && m0.metrics.items.length === 0 && Array.isArray(m0.metrics.decisions) && m0.metrics.decisions.length === 0 && Object.keys(m0.metrics.calc).length === 0);
  ok('Réglages par défaut du pilotage', m0.set.win === 90 && Array.isArray(m0.set.startStatuses) && m0.set.startStatuses.length === 0 && m0.set.bugRe === 'bug|anomalie|défaut|incident');
  ok('pcEmpty vrai sans metrics', m0.empty === true);

  const bad = await p.evaluate(() => {
    const big = 'x'.repeat(200);
    loadState({ version: 2,
      metrics: { items: 'non', decisions: [
        { id: 'd1', metricId: 'cycle', verdict: 'persist', date: '2026-01-05', note: 'ok' },
        { id: 'd2', metricId: 'disparu', verdict: 'pivot', date: '2026-01-06', note: '' },
        { id: 'd3', metricId: 'cycle', verdict: 'nimporte', date: '2026-01-07', note: '' }],
        calc: { cycle: { target: 5, threshold: 8, hidden: false }, lead: { target: 'abc', threshold: null, hidden: 'oui' } } },
      settings: { pilotage: { win: 5000, startStatuses: Array(30).fill(big), bugRe: '(' } } });
    return { m: S.metrics, set: S.settings.pilotage };
  });
  ok('metClean : items non tableau → vide', Array.isArray(bad.m.items) && bad.m.items.length === 0);
  ok('metClean : décision d’un indicateur inconnu conservée', bad.m.decisions.some(d => d.metricId === 'disparu'));
  ok('metClean : verdict hors liste rejeté', !bad.m.decisions.some(d => d.id === 'd3') && bad.m.decisions.every(d => ['persist', 'pivot', 'stop'].includes(d.verdict)));
  ok('metClean : calc numérique contrôlé', bad.m.calc.cycle.target === 5 && bad.m.calc.cycle.threshold === 8 && bad.m.calc.lead.target === null && bad.m.calc.lead.hidden === false);
  ok('pilotClean : fenêtre bornée 30–365', bad.set.win === 365);
  ok('pilotClean : 20 statuts de 80 caractères au plus', bad.set.startStatuses.length === 20 && bad.set.startStatuses.every(s => s.length === 80));
  ok('pilotClean : motif invalide remplacé par le défaut', bad.set.bugRe === 'bug|anomalie|défaut|incident');

  const rt = await p.evaluate(() => {
    loadState({ version: 2 });
    S.metrics.calc.cycle = { target: 4, threshold: 7, hidden: true };
    S.metrics.decisions.push({ id: 'd9', metricId: 'cycle', verdict: 'stop', date: '2026-02-02', note: 'arrêt' });
    S.settings.pilotage.win = 60;
    const part = JSON.parse(JSON.stringify(pcPart()));
    const keep = { empty: pcEmpty() };
    loadState({ version: 2, ...part });
    return { keep, calc: S.metrics.calc.cycle, dec: S.metrics.decisions.length, win: S.settings.pilotage.win, diff: pcDiff(pcPart(), { ...part, metrics: { items: [], decisions: [], calc: {} } }) };
  });
  ok('Sauvegarde puis restauration : metrics et réglages conservés', rt.calc.target === 4 && rt.calc.hidden === true && rt.dec === 1 && rt.win === 60);
  ok('pcEmpty faux avec une décision ou un réglage', rt.keep.empty === false);
  ok('pcDiff signale la différence de metrics', rt.diff.some(l => /indicateur|mesure|Pilotage/i.test(l)), rt.diff.join(' | '));

  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
