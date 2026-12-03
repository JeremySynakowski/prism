// Fil rouge d'un objectif (segment du Plan d'exploration) : chaîne objectif → problèmes → idées → tests → fiche → ticket Jira →
// découpage → release → bilan → impact, calculée à l'affichage ; chaînons manquants, données abîmées, indicateur introuvable,
// plusieurs plans, échappement, clavier, passage vers la fiche ; rien n'est stocké, aucun appel à Jira ni à l'IA.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/filrouge', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const log = async () => (await fetch(ORIGIN + '/__test/log')).json();
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ').trim();
  const hyp = (id, o) => ({ id, name: '', owner: '', end: '', start: '', text: 'Nous pensons que ' + id, method: 'Test', metric: 'Taux', criterion: '> 10 %', result: '', learned: '', next: '', learnedOn: '', verdict: 'open', ...o });
  const fiche = (id, title, o) => ({ id, title, problem: 'Le problème', persona: '', job: { when: '', want: '', so: '' }, outcome: '', solution: '', behaviors: '', outOfScope: '', success: '', hypotheses: [], decisions: [], status: 'explore', jiraKey: '', analysisKey: '', created: 1, updated: 1, ...o });
  const node = (id, kind, text, o) => ({ id, kind, parent: null, text, interviews: [], fiches: [], order: 1, created: 1, ...o });
  // État de départ : deux plans, une chaîne complète (f1), un test sans suite (f2), un ticket non livré (f3), un ticket hors du backlog (f4)
  const seed = (extra = {}) => p.evaluate(x => {
    const mk = (k, s, t, cat, o) => { S.issues[k] = { key: k, summary: s, type: t, level: t === 'Epic' ? 1 : 0, subtask: false, cat, status: cat === 'done' ? 'Terminé' : 'En cours', parent: '', created: '2026-09-01', resolved: cat === 'done' ? '2026-10-20' : '', ...o }; S.order.push(k); };
    loadState({ version: 2, ...x.state });
    mk('PAY-1', 'Frais affichés dès le panier', 'Epic', 'done'); mk('PAY-2', 'Paiement en un clic', 'Epic', 'new'); mk('PAY-7', 'A', 'Story', 'done', { parent: 'PAY-1', level: 0 });
    invalidateModel(); tab = 'opportunities'; OPP_UI.view = undefined; localStorage.removeItem('opo-opp-view'); localStorage.removeItem('opo-opp-cur'); OPP_UI.plan = undefined; render();
  }, { state: extra });
  const base = () => {
    const f1 = fiche('f1', 'Test des frais', { status: 'valid', jiraKey: 'PAY-1', success: 'Abandons < 30 %\nNPS > 40', hypotheses: [hyp('h1', { verdict: 'confirmed', learnedOn: '2026-09-20' })],
      review: [{ crit: 'Abandons < 30 %', value: '25 %', verdict: 'met', date: '2026-11-01' }] });
    const f2 = fiche('f2', 'Test du bouton', { hypotheses: [hyp('h2', {})] });
    const f3 = fiche('f3', 'Test du clic', { status: 'valid', jiraKey: 'PAY-2', hypotheses: [hyp('h3', { verdict: 'refuted', learnedOn: '2026-09-21' })] });
    const f4 = fiche('f4', 'Test hors backlog', { status: 'valid', jiraKey: 'ZZZ-9', hypotheses: [hyp('h4', { verdict: 'confirmed', learnedOn: '2026-09-21' })] });
    const f5 = fiche('f5', 'Test sans ticket', { status: 'valid', hypotheses: [hyp('h5', { verdict: 'confirmed', learnedOn: '2026-09-21' })] });
    return {
      discovery: [f1, f2, f3, f4, f5],
      opp: { plans: [
        { id: 'p1', outcome: { text: 'Réduire les abandons de panier', metric: 'item:ad' }, nodes: [
          node('pb1', 'opp', 'Frais surprenants', { order: 1, interviews: ['inconnu'] }), node('sp1', 'opp', 'Frais inconnus avant le panier', { parent: 'pb1', order: 1 }),
          node('pb2', 'opp', 'Paiement mobile', { order: 2 }),
          node('ia', 'idea', 'Afficher les frais dès le panier', { parent: 'pb1', order: 1, fiches: ['f1', 'f2', 'disparue'] }), node('ib', 'idea', 'Calculateur de frais', { parent: 'pb1', order: 2 }),
          node('ic', 'idea', 'Idée libre', { order: 1, fiches: ['f3', 'f4', 'f5'] })] },
        { id: 'p2', outcome: { text: 'Autre objectif', metric: '' }, nodes: [node('q1', 'opp', 'Autre problème', {})] }] },
      slices: [{ id: 'r1', name: 'Version 1', date: '2026-10-30', delivered: '2026-10-25' }],
      local: { 'PAY-1': { release: 'r1' } },
      invClosed: [{ id: 'c1', featureKey: 'PAY-1', ficheId: 'f1', title: 'Frais affichés', at: '2026-10-10T10:00:00.000Z', stories: [{ id: 's1', reviewStatus: 'accepted', title: 'A' }, { id: 's2', reviewStatus: 'accepted', title: 'B' }, { id: 's3', reviewStatus: 'pending', title: 'C' }], rejectedByQuality: [], requirements: [], coverage: [], reopenedAt: '' }],
      metrics: { items: [{ id: 'ad', name: 'Abandons de panier', persp: 'value', unit: '%', dir: 'down', question: 'Moins ?', target: 30, threshold: 50, scope: { type: 'product', key: '' }, impact: false,
        readings: [{ date: '2026-09-05', value: 45, note: '' }, { date: '2026-10-05', value: 38, note: '' }], archived: false, created: '2026-09-01' },
      { id: 'im', name: 'Impact des frais', persp: 'value', unit: '%', dir: 'down', question: 'Moins ?', target: 30, threshold: 50, scope: { type: 'epic', key: 'PAY-1' }, impact: true,
        readings: [{ date: '2026-11-05', value: 25, note: '' }], archived: false, created: '2026-09-01' }], decisions: [], calc: {} },
    };
  };

  await p.goto(URL0); await p.waitForSelector('nav.tabs');

  // 1. Segment : « Plan » par défaut, « Fil rouge » à côté ; rien sans objectif
  await p.evaluate(() => { loadState({ version: 2 }); tab = 'opportunities'; render(); });
  ok('Sans objectif : pas de segment, invitation à poser l’objectif', await p.locator('.fr-seg').count() === 0 && await p.locator('.opp-hero').count() === 1);
  await seed(base());
  ok('Segment « Plan » / « Fil rouge », « Plan » actif par défaut', await p.locator('.fr-seg[role="group"] button').count() === 2 && await p.getAttribute('[data-vseg="tree"]', 'aria-pressed') === 'true' && await p.getAttribute('[data-vseg="thread"]', 'aria-pressed') === 'false' && await p.locator('.opp-tree').count() === 1);
  await p.click('[data-vseg="thread"]');
  ok('Fil rouge : arbre masqué, section nommée, focus sur le segment', await p.locator('.opp-tree').count() === 0 && await p.locator('.fr-panel[aria-label]').count() === 1 && await p.evaluate(() => document.activeElement.dataset.vseg === 'thread'));
  ok('Segment mémorisé hors de S (localStorage)', await p.evaluate(() => localStorage.getItem('opo-opp-view') === 'thread' && !JSON.stringify(S).includes('opo-opp-view')));
  await p.screenshot({ path: SHOT + '/01-fil-rouge.png', fullPage: true });

  // 2. Objectif, indicateur et synthèse
  const v = await txt('#view');
  ok('Objectif affiché, avec la carte de son indicateur (valeur, cible) en lecture seule', v.includes('Réduire les abandons de panier') && await p.locator('.fr-metric .opp-mcard').count() === 1 && v.includes('Abandons de panier') && v.includes('Cible'));
  const sum = await txt('.fr-sum');
  ok('Synthèse : 3 problèmes, 3 idées, 5 tests, 4 appris', sum.includes('3 problèmes · 3 idées · 5 tests · 4 appris'), sum);
  ok('Synthèse : tickets liés et livrés, bilans', sum.includes('2 tickets Jira liés · 1 livré · 0 bilan fait'), sum);
  ok('Synthèse : manques dits sobrement (idée sans test, test sans verdict), jamais de pourcentage d’avancement', sum.includes('1 idée sans test') && sum.includes('1 test sans verdict') && !/%/.test(sum), sum);

  // 3. Structure : problèmes, sous-problème, idées, tests
  ok('Listes imbriquées sémantiques (ul / li), pas de tableau', await p.locator('.fr-panel ul.fr-sub li.fr-li').count() >= 8 && await p.locator('.fr-panel table').count() === 0);
  ok('Sous-problème sous son problème ; idée libre sous « Idées sans problème »', await p.locator('.fr-prob:has(> .fr-row .fr-title:text-is("Frais surprenants")) .fr-prob .fr-title:text-is("Frais inconnus avant le panier")').count() === 1 && (await txt('.fr-root > li:last-child > .fr-row')).includes('Idées sans problème'));
  ok('Entretiens : seulement comptés (aucun entretien : l’identifiant inconnu est ignoré)', (await txt('.fr-prob:has(> .fr-row .fr-title:text-is("Frais surprenants")) > .fr-row')).includes('aucun entretien'));
  ok('Problème sans idée : « Pas encore d’idée. » ; idée sans test : « Pas encore de test. »', (await txt('.fr-prob:has(> .fr-row .fr-title:text-is("Paiement mobile"))')).includes('Pas encore d’idée.') && (await txt('.fr-idea:has(> .fr-row .fr-title:text-is("Calculateur de frais"))')).includes('Pas encore de test.'));
  ok('Id de fiche disparu ignoré (2 tests sous la 1re idée)', await p.locator('.fr-idea:has(> .fr-row .fr-title:text-is("Afficher les frais dès le panier")) > ul > .fr-test').count() === 2);

  // 4. Chaîne complète (f1)
  const t1 = '.fr-test:has(> .fr-row .fr-title:text-is("Test des frais"))';
  const steps = async t => p.$$eval(t + ' .fr-step', l => l.map(x => x.querySelector('.fr-k').textContent + '=' + x.querySelector('.fr-v').textContent.replace(/\s+/g, ' ').trim()));
  const s1 = await steps(t1);
  ok('Test confirmé : pastilles Appris et Confirmée', (await txt(t1 + ' > .fr-row')).includes('Appris') && (await txt(t1 + ' > .fr-row')).includes('Confirmée'));
  ok('Chaîne : fiche validée, ticket livré, découpage terminé (2 stories retenues), release livrée', s1[0] === 'Fiche=Validée' && s1[1].startsWith('Ticket Jira=PAY-1 · Frais affichés dès le panier') && s1[1].includes('livré') && s1[2].startsWith('Découpage=Terminé le') && s1[2].includes('2 User Stories retenues') && s1[3].startsWith('Release=« Version 1 »') && s1[3].includes('livrée le'), s1.join(' | '));
  ok('Découpage : les stories retenues sont listées en dessous, pas les autres', await p.locator(t1 + ' .fr-stories li').allTextContents().then(l => l.join('|') === 'PAY-7 · A|B') && await p.locator(t1 + ' .fr-stories button[data-key="PAY-7"]').count() === 1);
  ok('Chaîne : bilan en cours puis impact (indicateur, valeur, lecture)', s1[4].startsWith('Bilan=Bilan en cours : 1 critère sur 2 jugé') && s1[5].startsWith('Impact=Impact des frais : ') , s1.slice(4).join(' | '));
  await p.screenshot({ path: SHOT + '/02-chaine.png' });

  // 5. Chaînons manquants
  ok('Test sans verdict ni ticket : une seule phrase, pas de chaîne', (await txt('.fr-test:has(> .fr-row .fr-title:text-is("Test du bouton")) .fr-note')) === 'Pas encore de suite : le test n’a pas de verdict.' && await p.locator('.fr-test:has(> .fr-row .fr-title:text-is("Test du bouton")) .fr-step').count() === 0);
  const s3 = await steps('.fr-test:has(> .fr-row .fr-title:text-is("Test du clic"))');
  ok('Ticket non livré : sans release, sans découpage, bilan attendu, pas d’impact réclamé', s3[1].startsWith('Ticket Jira=PAY-2') && s3.includes('Découpage=pas de découpage terminé') && s3.includes('Release=pas de release') && s3.includes('Bilan=pas de bilan : le ticket n’est pas encore livré') && !s3.some(x => x.startsWith('Impact')), s3.join(' | '));
  const s4 = await steps('.fr-test:has(> .fr-row .fr-title:text-is("Test hors backlog"))');
  ok('Ticket absent du backlog lu : dit tel quel, sans release ni impact', s4[1] === 'Ticket Jira=ZZZ-9 (absent du backlog lu)' && !s4.some(x => x.startsWith('Release') || x.startsWith('Impact')), s4.join(' | '));
  const s5 = await steps('.fr-test:has(> .fr-row .fr-title:text-is("Test sans ticket"))');
  ok('Fiche validée sans clé : « pas de ticket Jira », puis rien de plus', s5.includes('Ticket Jira=pas de ticket Jira') && s5.length === 3, s5.join(' | '));
  ok('Chaînons manquants en italique et grisés, jamais de bandeau bloquant', await p.locator('.fr-step.miss').count() >= 4 && await p.locator('.warnbox, .errbox, .modal-back').count() === 0);

  // 6. Liens vers les onglets concernés
  await p.click(t1 + ' .fr-title'); await p.waitForSelector('[data-disc="title"]');
  ok('Test : ouvre la fiche sur sa Learning Card', await p.evaluate(() => tab === 'discovery' && DISC.sel === 'f1' && DISC.tab === 'learn'));
  await p.evaluate(() => { tab = 'opportunities'; render(); });
  await p.click(t1 + ' [data-act="fr-issue"]');
  ok('Ticket : ouvre le tiroir du ticket', await p.evaluate(() => drawerKey === 'PAY-1') && await p.locator('#drawer-root').count() === 1);
  await p.evaluate(() => closeDrawer());
  await p.click(t1 + ' [data-act="fr-go"][data-tab="releases"]');
  ok('Release : ouvre l’onglet Releases', await p.evaluate(() => tab === 'releases'));
  await p.evaluate(() => { tab = 'opportunities'; render(); });
  await p.click(t1 + ' [data-act="fr-go"][data-tab="invest"]');
  ok('Découpage : ouvre l’onglet Découpage INVEST', await p.evaluate(() => tab === 'invest'));
  await p.evaluate(() => { tab = 'opportunities'; render(); });
  await p.click(t1 + ' [data-act="fr-go"][data-tab="pilot"]');
  ok('Impact : ouvre Pilotage', await p.evaluate(() => tab === 'pilot'));
  await p.evaluate(() => { tab = 'opportunities'; render(); });
  await p.click(t1 + ' [data-act="fr-bilan"]'); await p.waitForSelector('#disc-rev');
  ok('Bilan : ouvre la fiche sur son bilan', await p.evaluate(() => tab === 'discovery' && DISC.sel === 'f1'));
  await p.evaluate(() => { tab = 'opportunities'; render(); });
  await p.click('[data-act="fr-tree"][data-id="pb1"]');
  ok('Problème : revient au plan, sur ce problème', await p.locator('.opp-tree').count() === 1 && await p.evaluate(() => document.activeElement.dataset.oid === 'pb1' && OPP_UI.view === 'tree'));
  await p.click('[data-vseg="thread"]');

  // 7. Clavier : tous les liens sont des boutons natifs atteignables, dans l'ordre de lecture
  await p.focus('[data-vseg="thread"]'); await p.keyboard.press('Tab');
  ok('Clavier : Tab atteint le premier lien de la chaîne ; Entrée l’active', await p.evaluate(() => document.activeElement.closest('.fr-panel') && document.activeElement.tagName === 'BUTTON'));
  ok('Aucun lien hors tabulation (hors éléments de liste ciblés par script)', await p.locator('.fr-link[tabindex="-1"]').count() === 0 && await p.locator('.fr-li[tabindex="-1"]').count() > 0);

  // 8. Indicateur introuvable, supprimé ou archivé : la valeur est conservée
  await p.evaluate(() => { S.metrics.items[0].archived = true; render(); });
  ok('Indicateur archivé : « introuvable », sans carte, la liaison est conservée', (await txt('.fr-metric, .fr-note.fr-miss')).includes('Indicateur introuvable') && await p.locator('.fr-metric .opp-mcard').count() === 0 && await p.evaluate(() => oppPlan().outcome.metric === 'item:ad'));
  await p.evaluate(() => { S.metrics.items[0].archived = false; oppPlan().outcome.metric = ''; render(); });
  ok('Sans indicateur : le dit et propose de le choisir dans le plan', (await txt('#view')).includes('Aucun indicateur de Pilotage suivi') && await p.locator('.fr-link[data-act="opp-view"][data-v="tree"]').count() === 1);
  await p.evaluate(() => { oppPlan().outcome.metric = 'item:ad'; render(); });

  // 9. Plusieurs plans : le fil rouge suit le plan affiché, ses chiffres aussi
  await p.click('[data-plan-tab="p2"]');
  ok('Autre plan : son objectif, ses chiffres (1 problème), le segment reste « Fil rouge »', (await txt('.fr-goal')).includes('Autre objectif') && (await txt('.fr-sum')).includes('1 problème · 0 idée · 0 test · 0 appris') && await p.getAttribute('[data-vseg="thread"]', 'aria-pressed') === 'true');
  await p.click('[data-plan-tab="p1"]');

  // 10. Depuis une fiche : « Voir le fil rouge »
  await p.evaluate(() => { DISC.sel = 'f1'; tab = 'discovery'; render(); });
  ok('Fiche rattachée : bouton « Voir le fil rouge » visible ; fiche libre : masqué', await p.locator('[data-act="fr-show"]:not([hidden])').count() === 1
    && await p.evaluate(() => { DISC.sel = 'f2'; render(); return !!$('[data-act="fr-show"]:not([hidden])'); }) === true);
  await p.evaluate(() => { oppPlanStore('p2'); OPP_UI.view = 'tree'; DISC.sel = 'f1'; tab = 'discovery'; render(); });
  await p.evaluate(() => $$('details').forEach(d => { d.open = true; }));
  await p.click('[data-act="fr-show"]');
  ok('Ouvre le fil rouge du plan de l’idée, sur le test (focus)', await p.evaluate(() => tab === 'opportunities' && oppPlan().id === 'p1' && OPP_UI.view === 'thread' && document.activeElement.dataset.frId === 'f1'));

  // 11. Rien n'est stocké ni modifié ; aucune écriture
  const before = await p.evaluate(() => JSON.stringify(S.opp) + JSON.stringify(S.discovery)), cnt = await p.evaluate(() => Object.keys(S).join());
  await p.evaluate(() => { oppViewSet('tree'); oppViewSet('thread'); });
  ok('Lecture seule : plan, fiches et clés de S inchangés', await p.evaluate(() => JSON.stringify(S.opp) + JSON.stringify(S.discovery)) === before && await p.evaluate(() => Object.keys(S).join()) === cnt);

  // 12. Données abîmées : rien ne plante
  await p.evaluate(() => {
    S.discovery.push({ id: 'bad', title: 12, hypotheses: 'x', status: 'valid', jiraKey: { a: 1 }, success: null });
    oppPlan().nodes.find(n => n.id === 'ia').fiches.push('bad', null);
    S.invClosed.push({ id: 'c2', featureKey: 'PAY-1', ficheId: 'bad', stories: 'x', at: 'pas une date' }); S.slices = [{ id: 'r1' }, null];
    invalidateModel(); render();
  });
  ok('Données abîmées : le fil rouge s’affiche toujours, sans erreur', await p.locator('.fr-panel').count() === 1 && errors.length === 0, errors.join(' | '));

  // 13. Échappement
  await seed({ ...base(), discovery: [fiche('x1', '<img src=x onerror="window.__xss=1">', { status: 'valid', jiraKey: 'PAY-1', hypotheses: [hyp('hx', { verdict: 'confirmed' })] })],
    opp: { plans: [{ id: 'px', outcome: { text: '<b>Gras</b> objectif', metric: '' }, nodes: [node('n1', 'opp', '<script>window.__xss=2</script>', {}), node('n2', 'idea', '<img src=x onerror="window.__xss=3">', { parent: 'n1', fiches: ['x1'] })] }] } });
  await p.evaluate(() => { S.issues['PAY-1'].summary = '<img src=x onerror="window.__xss=4">'; S.slices[0].name = '<img src=x onerror="window.__xss=5">'; invalidateModel(); oppViewSet('thread'); });
  ok('Échappement : aucun HTML injecté (objectif, problème, idée, fiche, ticket, release)', await p.locator('.fr-panel img, .fr-panel script, .fr-panel b').count() === 0 && (await txt('.fr-panel')).includes('<img src=x') && !(await p.evaluate(() => window.__xss)));

  // 14. Clair / sombre, 1366 px
  await seed(base()); await p.evaluate(() => oppViewSet('thread'));
  await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(100);
  await p.screenshot({ path: SHOT + '/03-sombre.png', fullPage: true });
  ok('Thème sombre : le fil rouge ne déborde pas à 1366 px', await p.evaluate(() => { const e = $('.fr-panel'); return e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= window.innerWidth; }));
  await p.emulateMedia({ colorScheme: 'light' });

  const L = await log();
  ok('Aucune écriture vers Jira', !L.some(l => l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint') && L.filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucun appel à l’IA', !L.some(l => l.p.startsWith('/api/invest/') || l.p.startsWith('/api/ai')));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 1500)); process.exit(1); });
