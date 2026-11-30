// Pilotage : journal des décisions (S.metrics.decisions) : note sur une carte, évolution depuis, journal repliable, suppression,
// bornes, indicateur disparu, rechargement. Rien vers Jira ni l'IA ; mesures collectives (aucun auteur). Date du jour figée : mercredi 2026-11-04.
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
  const world = fn => p.evaluate(fn);
  const seg = id => p.evaluate(x => metSegSet(x), id);
  const items = [
    { id: 'ad', name: 'Adoption', persp: 'value', unit: '%', dir: 'up', question: 'Q ?', target: 60, threshold: 30, scope: { type: 'product', key: '' }, readings: [{ date: '2026-10-05', value: 40, note: '' }] },
    { id: 'inc', name: 'Incidents', persp: 'tech', unit: 'incidents', dir: 'down', question: 'Q ?', target: 2, threshold: 5, scope: { type: 'product', key: '' }, readings: [{ date: '2026-10-05', value: 4, note: '' }] }];
  const load = decisions => p.evaluate(([items, decisions]) => { loadState({ version: 2, metrics: { items, decisions, calc: {} } }); go('pilot'); }, [items, decisions]);
  await load([]);
  await seg('value');

  // Ajout sur une carte d'indicateur saisi
  ok('Carte : bouton « Noter une décision »', await p.locator('#met-ad [data-act="met-dec-new"]').count() === 1);
  await p.click('#met-ad [data-act="met-dec-new"]');
  ok('Le champ de la décision prend le focus', await world(() => document.activeElement && document.activeElement.id === 'md-t-item:ad'));
  await p.click('#met-ad [data-act="met-dec-save"]');
  ok('Décision vide refusée', await world(() => S.metrics.decisions.length === 0));
  await p.fill('[id="md-t-item:ad"]', '  Lancer <b>l’onboarding</b> guidé  ');
  await p.fill('[id="md-r-item:ad"]', '2026-11-01');
  await p.click('#met-ad [data-act="met-dec-save"]');
  ok('Réévaluation dans le passé refusée', await world(() => S.metrics.decisions.length === 0));
  await p.fill('[id="md-r-item:ad"]', '2026-11-20');
  await p.click('#met-ad [data-act="met-dec-save"]');
  const d1 = await world(() => S.metrics.decisions.slice());
  ok('Décision enregistrée : mesure, texte nettoyé, date du jour, valeur du jour, réévaluation, sans auteur',
    d1.length === 1 && d1[0].metric === 'item:ad' && d1[0].text === 'Lancer <b>l’onboarding</b> guidé' && d1[0].date === '2026-11-04' && d1[0].value === 40 && d1[0].review === '2026-11-20'
    && !('author' in d1[0]) && Object.keys(d1[0]).sort().join() === 'date,id,metric,review,text,value', JSON.stringify(d1));
  const card = await p.textContent('#met-ad');
  ok('Carte : dernière décision visible, texte échappé, réévaluation', card.includes('Lancer <b>l’onboarding</b> guidé') && await p.locator('#met-ad .met-dec-last b').count() === 0 && card.includes('Réévaluation le 20/11/2026'), card);
  ok('Carte : sans changement de valeur, « 40 % → 40 % · Stable »', card.includes('40 % → 40 % · Stable'), card);
  await world(() => { S.metrics.items[0].readings.push({ date: '2026-11-03', value: 55, note: '' }); render(); });
  ok('Sens « plus haut est mieux » : 40 % → 55 % · Mieux', (await p.textContent('#met-ad')).includes('40 % → 55 % · Mieux'));
  await world(() => { S.metrics.items[0].readings.push({ date: '2026-11-04', value: 30, note: '' }); render(); });
  ok('Valeur en baisse : Moins bien', (await p.textContent('#met-ad')).includes('40 % → 30 % · Moins bien'));

  // Indicateur dont le sens est « plus bas est mieux »
  await seg('tech');
  await p.click('#met-inc [data-act="met-dec-new"]'); await p.fill('[id="md-t-item:inc"]', 'Renforcer les tests'); await p.click('#met-inc [data-act="met-dec-save"]');
  await world(() => { S.metrics.items[1].readings.push({ date: '2026-11-04', value: 2, note: '' }); render(); });
  ok('Sens « plus bas est mieux » : 4 → 2 = Mieux', (await p.textContent('#met-inc')).includes('Mieux'), await p.textContent('#met-inc'));

  // Mesure calculée (hors données : valeur nulle)
  await world(() => { const id = MET_CALC.find(m => m.persp === 'team').id; metSegSet('team'); return id; });
  await world(() => { const m = MET_CALC.find(x => x.persp === 'team'); S.metrics.decisions.unshift({ id: 'c1', metric: m.id, text: 'Réduire le travail en cours', date: '2026-10-20', value: null, review: '' }); render(); });
  ok('Décision sur une mesure calculée sans valeur : conservée avec valeur nulle', await world(() => S.metrics.decisions[0].value === null));

  // Journal (onglet Outils)
  await seg('tools');
  ok('Journal : toutes les décisions, la plus récente d’abord', await p.locator('#met-journal tbody tr').count() === 3
    && (await p.locator('#met-journal tbody tr').first().textContent()).includes('04/11/2026'), await p.textContent('#met-journal'));
  ok('Journal : texte échappé', await p.locator('#met-journal tbody b').count() === 0);
  ok('Journal : replié et rouvert, état dans le localStorage `opo-pilot-dec`, jamais dans S', await (async () => {
    await p.click('#met-journal [data-act="met-dec-fold"]');
    const closed = await p.locator('#met-journal-body').isHidden() && await world(() => localStorage.getItem('opo-pilot-dec') === '0') && await world(() => !JSON.stringify(S).includes('opo-pilot-dec'));
    await p.click('#met-journal [data-act="met-dec-fold"]');
    return closed && await p.locator('#met-journal-body').isVisible() && await p.getAttribute('#met-journal [data-act="met-dec-fold"]', 'aria-expanded') === 'true';
  })());

  // Indicateur disparu : décision conservée et signalée
  await world(() => { S.metrics.items = S.metrics.items.filter(x => x.id !== 'inc'); save(); render(); });
  const gone = await p.textContent('#met-journal');
  ok('Indicateur supprimé : décision conservée et signalée « Indicateur disparu »', gone.includes('Indicateur disparu') && gone.includes('Renforcer les tests') && await world(() => S.metrics.decisions.length === 3));

  // Suppression avec confirmation
  await p.click('#met-journal tbody tr:has-text("Réduire le travail") [data-act="met-dec-del"]');
  await p.click('#modal-root .btn:not(.primary)');
  ok('Suppression : annulée, rien ne change', await world(() => S.metrics.decisions.length === 3));
  await p.click('#met-journal tbody tr:has-text("Réduire le travail") [data-act="met-dec-del"]');
  await p.click('#modal-root .btn.primary');
  ok('Suppression : après confirmation', await world(() => S.metrics.decisions.length === 2 && !S.metrics.decisions.some(d => d.id === 'c1')));

  // Persistance et rechargement
  await p.waitForTimeout(600); await p.reload(); await p.waitForSelector('nav.tabs');
  const back = await world(() => S.metrics.decisions.map(d => [d.metric, d.value, d.review]));
  ok('Rechargement : décisions relues', JSON.stringify(back) === '[["item:inc",4,""],["item:ad",40,"2026-11-20"]]', JSON.stringify(back));

  // Forme contrôlée au chargement
  const cl = await world(() => {
    loadState({ version: 2, metrics: { items: [], calc: {}, decisions: [
      { id: 'x1', metric: 'cycle', text: 'ok', date: '2026-10-01', value: '3,5', review: 'pas une date' },
      { id: 'x1', metric: 'cycle', text: 'doublon' }, { id: 'x2', metric: '', text: 'sans mesure' }, { id: 'x3', metric: 'cycle', text: '   ' },
      { id: 'x4', metric: 'item:zz', text: 'y'.repeat(1500), date: 'hier', value: 'abc' }, 'texte', null,
      { id: 'x5', metricId: 'cycle', verdict: 'stop', note: 'ancienne forme' }] } });
    return S.metrics.decisions;
  });
  ok('metClean : doublons, mesure ou texte vides et anciennes formes écartés ; valeur décimale à virgule ; date invalide vidée ; texte borné à 1 000',
    cl.length === 2 && cl[0].value === 3.5 && cl[0].review === '' && cl[1].text.length === 1000 && cl[1].date === '' && cl[1].value === null, JSON.stringify(cl).slice(0, 300));
  const many = await world(() => { loadState({ version: 2, metrics: { items: [], calc: {}, decisions: Array.from({ length: 350 }, (_, k) => ({ id: 'm' + k, metric: 'cycle', text: 't' + k, date: '2026-10-01' })) } }); return S.metrics.decisions.length; });
  ok('metClean : 300 décisions au plus', many === 300);

  // Limite à la saisie : refus explicite
  await load(Array.from({ length: 300 }, (_, k) => ({ id: 'm' + k, metric: 'item:ad', text: 't' + k, date: '2026-10-01', value: 1, review: '' })));
  await seg('value');
  await p.click('#met-ad [data-act="met-dec-new"]'); await p.fill('[id="md-t-item:ad"]', 'La 301e');
  await p.click('#met-ad [data-act="met-dec-save"]');
  ok('301e décision refusée avec un message explicite, rien d’abandonné', await world(() => S.metrics.decisions.length === 300 && !S.metrics.decisions.some(d => d.text === 'La 301e'))
    && (await p.textContent('#toast')).includes('Limite de 300 décisions'), await p.textContent('#toast'));

  // Sauvegarde et synchronisation
  const sync = await world(() => { loadState({ version: 2, metrics: { items: [], calc: {}, decisions: [{ id: 'd', metric: 'cycle', text: 'a', date: '2026-10-01', value: 1, review: '' }] } }); return [pcEmpty(), typeof pcDiff]; });
  ok('Une décision seule compte comme donnée personnelle (sauvegardes et synchronisation)', sync[0] === false);

  ok('Aucun appel Jira ni IA', !(await readLog()).some(l => l.p.startsWith('/jira/') || l.p.startsWith('/api/invest') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint'));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
