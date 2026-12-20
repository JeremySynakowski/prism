// Apprentissage sans suite (Discovery) : alerte non bloquante calculée (discHypNoFollow) sur les cartes « Apprises » de l'onglet
// Expériences, bouton « Nouvelle hypothèse depuis cet apprentissage » ; aucun nouveau stockage, aucun appel à Jira ni à l'IA.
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
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const card = txt => p.locator('#exp-board .exp-card', { hasText: txt });
  await p.goto(URL0); await p.waitForSelector('nav.tabs');
  await p.evaluate(() => {
    const t = todayS(), old = addDays(t, -20);
    const hy = (id, text, extra) => Object.assign({ id, text, type: 'desir', importance: 'high', evidence: 'weak', method: '', criterion: 'c', result: 'r', learned: 'appris', next: '', verdict: 'refuted', learnedOn: old }, extra);
    const fi = (id, title, hyps, extra) => Object.assign({ id, title, status: 'test', job: {}, decisions: [], hypotheses: hyps, created: 1, updated: 1 }, extra);
    S.interviews = [{ id: 'itw1', who: 'P1', segment: '', date: t, quotes: 'Propos très confidentiel', pains: '', needs: '', opps: '', fiches: ['fA'] }];
    S.discovery = [
      fi('fA', 'Sans suite', [hy('hA', 'Hyp-A', { next: 'Tester <b>4 fois</b>', interviews: ['itw1'] })]),
      fi('fC', 'Trop récent', [hy('hC', 'Hyp-C', { learnedOn: addDays(t, -1) })]),
      fi('fD', 'Avec décision', [hy('hD', 'Hyp-D')], { decisions: [{ id: 'd1', status: 'valid', reason: 'ok', date: t }], status: 'explore' }),
      fi('fE', 'Autre hypothèse ouverte', [hy('hE', 'Hyp-E'), { id: 'hE2', text: 'Hyp-E2', verdict: 'open', criterion: 'c' }]),
      fi('fF', 'Idée suivie', [hy('hF', 'Hyp-F')]),
      fi('fG', 'Fiche sœur', []),
      fi('fH', 'Sans date', [hy('hH', 'Hyp-H', { learnedOn: '' })]),
      fi('fI', 'Confirmée sans suite', [hy('hI', 'Hyp-I', { verdict: 'confirmed' })]),
      fi('fJ', 'Abandonnée', [hy('hJ', 'Hyp-J')], { status: 'drop' }),
    ];
    S.opp = { plans: [{ id: 'p1', outcome: { text: 'Objectif', metric: '' }, nodes: [
      { id: 'o1', kind: 'opp', parent: '', text: 'Problème', interviews: [], fiches: [], order: 0, created: 1 },
      { id: 'i1', kind: 'idea', parent: 'o1', text: 'Idée 1', interviews: [], fiches: ['fA'], order: 0, created: 1 },
      { id: 'i2', kind: 'idea', parent: 'o1', text: 'Idée 2', interviews: [], fiches: ['fF', 'fG'], order: 1, created: 1 }] }] };
    save(); render();
  });
  await tab('experiences');
  const al = async t => card(t).locator('.exp-alert', { hasText: 'sans suite' }).count();
  ok('Alerte sur un apprentissage ancien sans suite', await al('Hyp-A') === 1);
  const txt = await card('Hyp-A').locator('.exp-alert', { hasText: 'sans suite' }).textContent();
  ok('Texte : étiquette Hn, verdict et âge, sans propos', /H1 infirmée il y a \d+ jours ouvrés, sans suite/.test(txt) && !txt.includes('Hyp-A') && !txt.includes('confidentiel'), txt);
  ok('Silence : apprentissage trop récent', await al('Hyp-C') === 0);
  ok('Silence : décision sur la fiche', await al('Hyp-D') === 0);
  ok('Silence : autre hypothèse à tester dans la fiche', await al('Hyp-E') === 0);
  ok('Silence : autre fiche sur la même idée', await al('Hyp-F') === 0);
  ok('Silence : pas de date d’apprentissage', await al('Hyp-H') === 0);
  ok('Confirmée sans suite : alerte aussi', await al('Hyp-I') === 1 && (await card('Hyp-I').textContent()).includes('H1 confirmée'));
  ok('Fiche abandonnée : apprentissage repris (étiquette « Fiche abandonnée »), sans alerte « sans suite » ni bouton', await card('Hyp-J').count() === 1 && await card('Hyp-J').locator('.exp-drop').count() === 1
    && await card('Hyp-J').locator('.exp-alert').count() === 0 && await card('Hyp-J').locator('[data-act="exp-next"]').count() === 0);
  ok('Bouton seulement sur les cartes en alerte', await p.locator('#exp-board [data-act="exp-next"]').count() === 2 && await card('Hyp-A').locator('[data-act="exp-next"]').count() === 1);
  ok('Résumé : 2 apprentissages sans suite', (await p.textContent('#exp-alerts')).includes('2 apprentissages sans suite'), await p.textContent('#exp-alerts'));
  ok('Texte échappé', await p.locator('#exp-board b').count() === 0 || (await p.$$eval('#exp-board b', l => l.every(x => /^H\d+$/.test(x.textContent)))));
  await card('Hyp-A').locator('[data-act="exp-next"]').click();
  const r = await p.evaluate(() => ({ f: S.discovery[0], idea: S.opp.plans[0].nodes.find(n => n.id === 'i1'), sel: DISC.sel, n: S.discovery.length }));
  ok('Nouvelle fiche créée, titrée d’après « next » seulement', r.n === 10 && r.f.title === 'Tester <b>4 fois</b>' && r.f.problem === '' && r.f.hypotheses.length === 0 && r.sel === r.f.id, JSON.stringify(r.f));
  ok('Rattachée à la même idée du plan', r.idea.fiches.includes(r.f.id) && r.idea.fiches.length === 2);
  ok('Fiche ouverte dans l’onglet Discovery', await p.locator('[data-disc="title"]').count() === 1 && await p.inputValue('[data-disc="title"]') === 'Tester <b>4 fois</b>');
  await tab('experiences');
  ok('L’alerte disparaît une fois la suite créée', await al('Hyp-A') === 0 && (await p.textContent('#exp-alerts')).includes('1 apprentissage sans suite'));
  ok('Sans idée du plan : nouvelle fiche sans rattachement', await p.evaluate(() => { discNextFrom('fI', 'hI'); return S.discovery[0].title === '' && S.opp.plans[0].nodes.every(n => !n.fiches.includes(S.discovery[0].id)); }));
  ok('Aucune écriture vers Jira, aucun appel à l’IA', !(await readLog()).some(l => l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint' || l.p.startsWith('/api/invest')) && (await readLog()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
