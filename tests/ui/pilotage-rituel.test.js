// Pilotage, étape 3 « rituel de décision » : rappel « À faire » à la date de réévaluation d'une décision du journal (règle
// met-review de TD_RULES, sans backlog lu), et bloc « Qu'avons-nous appris ? Quelle décision ? » de la Sprint review
// (décisions à réévaluer, indicateurs hors cible, décisions du sprint, saisie d'une décision, séance validée en lecture seule).
// Date du jour figée : mercredi 2026-11-04. Rien vers Jira ni l'IA.
const { chromium } = require('playwright');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
(async () => {
  await fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: 'sprint' }), headers: { 'Content-Type': 'application/json' } });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const world = fn => p.evaluate(fn);
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ');
  const items = [
    { id: 'ad', name: 'Adoption <i>', persp: 'value', unit: '%', dir: 'up', question: 'Faut-il relancer ?', target: 60, threshold: 30, scope: { type: 'product', key: '' }, readings: [{ date: '2026-10-05', value: 50, note: '' }] },
    { id: 'inc', name: 'Incidents', persp: 'tech', unit: 'incidents', dir: 'down', question: 'Faut-il stabiliser ?', target: 2, threshold: 5, scope: { type: 'product', key: '' }, readings: [{ date: '2026-10-05', value: 6, note: '' }] },
    { id: 'ot', name: 'Tenue <i>', persp: 'predict', unit: '%', dir: 'up', question: 'Tient-on les dates ?', target: 60, threshold: 30, scope: { type: 'product', key: '' }, readings: [{ date: '2026-10-05', value: 50, note: '' }] }];
  const dec = (id, metric, date, review, text = 'Décision ' + id) => ({ id, metric, text, date, value: 1, review });

  /* ---------- 1. Rappel « À faire » sans backlog lu ---------- */
  await p.goto(URL0); await p.waitForSelector('nav.tabs');
  const home = async decisions => {
    await p.evaluate(([items, decisions]) => { loadState({ version: 2, metrics: { items, decisions, calc: {} } }); go('home'); }, [items, decisions]);
    await p.waitForSelector('#home-todo');
  };
  const rem = () => p.$$eval('#home-todo [data-td-auto^="met-review|"]', l => l.map(x => ({ id: x.dataset.tdAuto, done: x.classList.contains('done'), text: x.querySelector('.home-todo-main').textContent.trim(),
    sub: ((x.querySelector('.home-todo-sub') || {}).textContent || '').trim(), late: !!x.querySelector('.home-todo-when.late'), btns: [...x.querySelectorAll('button')].map(y => y.textContent.trim()) })));
  await home([dec('far', 'item:ad', '2026-10-01', '2026-11-12'), dec('old', 'item:ad', '2026-08-01', '2026-09-01'), dec('none', 'item:ad', '2026-10-01', '')]);
  ok('Pas de rappel : réévaluation trop lointaine, trop ancienne ou absente', (await rem()).length === 0, JSON.stringify(await rem()));

  await home([dec('a', 'item:ad', '2026-10-01', '2026-11-05', 'Lancer <b>l’onboarding</b>'), dec('i', 'item:inc', '2026-10-02', '2026-11-03', 'Stabiliser')]);
  let x = await rem();
  ok('Sans backlog lu : un rappel, la réévaluation la plus ancienne d’abord, clé = mesure + échéance', x.length === 1 && x[0].id === 'met-review|item:inc|2026-11-03', JSON.stringify(x));
  ok('Texte : indicateur, décision et sa date ; en retard ; boutons', x[0].text === 'Réévaluer la décision sur « Incidents »' && x[0].sub === 'Décision du 02/10 : Stabiliser' && x[0].late && !x[0].done
    && JSON.stringify(x[0].btns) === '["Réévaluer","C’est fait","Plus tard"]', JSON.stringify(x));
  await p.click('[data-td-auto="met-review|item:inc|2026-11-03"] button:has-text("Réévaluer")');
  ok('« Réévaluer » ouvre Pilotage sur la perspective de l’indicateur', await world(() => tab === 'pilot')
    && await world(() => localStorage.getItem('opo-pilot-seg') === 'tech'));

  await home([dec('i2', 'item:inc', '2026-11-04', ''), dec('a', 'item:ad', '2026-10-01', '2026-11-05', 'Lancer <b>l’onboarding</b>'), dec('i', 'item:inc', '2026-10-02', '2026-11-03', 'Stabiliser')]);
  x = await rem();
  ok('Une nouvelle décision sur la mesure vaut réévaluation : le rappel suivant passe devant', x.length === 1 && x[0].id === 'met-review|item:ad|2026-11-05' && !x[0].done && !x[0].late
    && x[0].text === 'Réévaluer la décision sur « Adoption <i> »' && await p.locator('#home-todo i').count() === 0, JSON.stringify(x));
  await home([dec('a2', 'item:ad', '2026-11-04', ''), dec('i2', 'item:inc', '2026-11-04', ''), dec('a', 'item:ad', '2026-10-01', '2026-11-05'), dec('i', 'item:inc', '2026-10-02', '2026-11-03')]);
  x = await rem();
  ok('Toutes réévaluées : ligne barrée avec sa preuve', x.length === 1 && x[0].done && x[0].sub === 'Nouvelle décision le 04/11' && x[0].btns.length === 0, JSON.stringify(x));
  await home([dec('a', 'item:ad', '2026-10-01', '2026-11-05'), dec('same', 'item:ad', '2026-10-01', '')]);
  ok('Même jour : une décision notée avant ne compte pas comme réévaluation', !(await rem())[0].done);
  await home([dec('gone', 'item:zz', '2026-10-01', '2026-11-04', 'Ancienne')]);
  x = await rem();
  ok('Indicateur disparu : rappel conservé, signalé, renvoi vers le journal', x.length === 1 && x[0].text === 'Réévaluer la décision sur « Indicateur disparu »', JSON.stringify(x));
  await p.click('[data-td-auto="met-review|item:zz|2026-11-04"] button:has-text("C’est fait")');
  ok('« C’est fait » : décision du PO sur l’occurrence', await world(() => !!(S.todo.auto['met-review|item:zz|2026-11-04'] || {}).done));
  ok('Les rappels de décision ne sont jamais stockés dans les tâches', await world(() => S.todo.items.length === 0));

  /* ---------- 2. Sprint review ---------- */
  await world(() => loadState({ version: 2 }));
  await world(() => go('jira')); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const calls0 = (await readLog()).filter(l => l.p.startsWith('/jira/')).length;
  const sp = await world(() => { go('review'); const s = rvCur(); return { name: s.name, start: s.start, end: s.end }; });
  await p.waitForSelector('#rv-learn');
  ok('Bloc présent, vide : explication utile', (await txt('#rv-learn h3')) === 'Qu’avons-nous appris ? Quelle décision ?' && (await txt('#rv-learn')).includes('Aucune décision à réévaluer'), await txt('#rv-learn'));
  await p.evaluate(([items, sp]) => {
    S.metrics.items = items;
    S.metrics.decisions = [
      { id: 'n1', metric: 'item:ot', text: 'Notée <b>pendant</b> le sprint', date: sp.start, value: 50, review: '' },
      { id: 'd1', metric: 'item:ot', text: 'Relancer <i>la campagne</i>', date: '2026-09-01', value: 40, review: '2026-11-02' },
      { id: 'd0', metric: 'item:inc', text: 'Avant le sprint', date: '2026-08-01', value: 4, review: '' }];
    save(); render();
  }, [items, sp]);
  ok('Décision du sprint : listée, texte échappé', (await txt('#rv-learn-noted')).includes('Notée <b>pendant</b> le sprint') && await p.locator('#rv-learn b:has-text("pendant")').count() === 0
    && !(await txt('#rv-learn-noted')).includes('Avant le sprint'), await txt('#rv-learn'));
  // n1 (du sprint) est plus récente que d1 : d1 est donc déjà réévaluée
  ok('Décision suivie d’une plus récente : pas à réévaluer', await p.locator('#rv-learn-due').count() === 0);
  await world(() => { S.metrics.decisions = S.metrics.decisions.filter(d => d.id !== 'n1'); save(); render(); });
  const due = await txt('#rv-learn-due');
  ok('Décision à réévaluer : indicateur, date, décision, évolution', due.includes('Tenue <i>') && due.includes('réévaluation prévue le 02/11/2026') && due.includes('Relancer <i>la campagne</i>')
    && due.includes('40 % → 50 % · Mieux') && await p.locator('#rv-learn i').count() === 0, due);
  const al = await txt('#rv-learn-alerts');
  ok('Indicateur hors seuil listé (et pas celui déjà à réévaluer)', al.includes('Hors seuil') && al.includes('Incidents') && al.includes('Faut-il stabiliser ?') && !al.includes('Adoption'), al);

  // Pas de rétrospective dans Prism : la revue ne reprend que les indicateurs de Prévisibilité et de Technique / qualité,
  // sans la santé du backlog (issue #229). Rien n'est perdu : journal de Pilotage et rappels « À faire » inchangés.
  await world(() => {
    S.metrics.calc.health = { target: 0, threshold: 0 }; const st = rvCur().start;
    S.metrics.decisions.push({ id: 'x1', metric: 'item:ad', text: 'Exclue <b>valeur</b>', date: '2026-09-01', value: 40, review: '2026-10-30' },
      { id: 'x2', metric: 'throughput', text: 'Exclue équipe', date: st, value: 1, review: '' },
      { id: 'x3', metric: 'health', text: 'Exclue santé', date: st, value: 1, review: '2026-11-03' });
    save(); render();
  });
  ok('Santé du backlog hors seuil dans Pilotage, Adoption à surveiller', await world(() => metCards('tech').find(c => c.id === 'health').state === 'bad'
    && metCards('value').find(c => c.id === 'ad').state === 'warn'));
  const lr = await txt('#rv-learn');
  ok('Revue : ni indicateur ni décision hors Prévisibilité / Technique, ni santé du backlog', !lr.includes('Exclue') && !lr.includes('Adoption')
    && await p.locator('#rv-learn-alerts [data-met="health"], #rv-learn-alerts [data-met="item:ad"]').count() === 0
    && await world(() => rvLearnModel(rvCur()).alerts.every(c => ['predict', 'tech'].includes(c.persp) && c.id !== 'health')), lr);
  ok('Revue : les indicateurs gardés restent (prévisibilité saisie, technique)', (await txt('#rv-learn-due')).includes('Tenue <i>') && (await txt('#rv-learn-alerts')).includes('Incidents'));
  ok('Revue : une phrase renvoie vers Pilotage pour les autres', lr.includes('Les autres indicateurs restent dans Pilotage'), lr);
  const opts = await p.$$eval('#rv-dec-metric option', l => l.map(o => o.value).filter(Boolean));
  const grp = await p.$$eval('#rv-dec-metric optgroup', l => l.map(o => o.label));
  ok('Menu « Indicateur… » : seulement Prévisibilité et Technique, sans santé du backlog', ['item:ot', 'item:inc', 'mix', 'bugs-open', 'bugs-flow', 'date-gap', 'on-time'].every(v => opts.includes(v))
    && !['health', 'throughput', 'cycle', 'item:ad', 'hyp-verdicts'].some(v => opts.includes(v)) && JSON.stringify(grp) === '["Prévisibilité","Technique / qualité","Mes indicateurs (saisis)"]', JSON.stringify([opts, grp]));
  ok('Compte rendu : décisions exclues absentes', await world(() => !rvLearnLines(rvCur()).some(t => t.includes('Exclue'))));
  await world(() => rvDecPick('health'));
  ok('« Noter une décision » sur un indicateur exclu : refusé', await world(() => RV.dec !== 'health') && (await p.textContent('#toast')).includes('Pilotage'));
  await world(() => { const s = $('#rv-dec-metric'); s.add(new Option('x', 'item:ad')); s.value = 'item:ad'; });
  await p.fill('#rv-dec-text', 'Forcée'); await p.click('[data-act="rv-dec-add"]');
  ok('Saisie forcée sur un indicateur exclu : refusée', await world(() => S.metrics.decisions.length === 5 && !S.metrics.decisions.some(d => d.text === 'Forcée')));
  ok('Décisions exclues conservées et visibles dans le journal de Pilotage', await world(() => { const h = metJournalHTML(); return S.metrics.decisions.length === 5
    && h.includes('Exclue &lt;b&gt;valeur&lt;/b&gt;') && h.includes('Exclue équipe') && h.includes('Exclue santé'); }));
  ok('Rappel « À faire » toujours donné pour un indicateur exclu', await world(() => { go('home'); return !!document.querySelector('[data-td-auto="met-review|item:ad|2026-10-30"]'); }));
  await world(() => { S.metrics.decisions = S.metrics.decisions.filter(d => !d.id.startsWith('x')); save(); go('review'); });
  await p.waitForSelector('#rv-learn-alerts');
  await p.fill('#rv-dec-text', '');

  await p.click('#rv-learn-alerts [data-act="rv-dec-pick"]');
  ok('« Noter une décision » : indicateur choisi, focus sur la décision', await p.inputValue('#rv-dec-metric') === 'item:inc' && await world(() => document.activeElement.id === 'rv-dec-text'));
  await p.click('[data-act="rv-dec-add"]');
  ok('Décision vide refusée', await world(() => S.metrics.decisions.length === 2) && (await p.textContent('#toast')).includes('Écrivez la décision'));
  await p.fill('#rv-dec-text', '  Stabiliser avant toute nouveauté  '); await p.fill('#rv-dec-review', '2026-12-02');
  await p.click('[data-act="rv-dec-add"]');
  const d = await world(() => S.metrics.decisions[0]);
  ok('Décision ajoutée au journal de Pilotage : mesure, texte, date et valeur du jour, réévaluation', d.metric === 'item:inc' && d.text === 'Stabiliser avant toute nouveauté' && d.date === '2026-11-04'
    && d.value === 6 && d.review === '2026-12-02' && Object.keys(d).sort().join() === 'date,id,metric,review,text,value', JSON.stringify(d));
  ok('Elle apparaît dans les décisions du sprint', (await txt('#rv-learn-noted')).includes('Stabiliser avant toute nouveauté'));
  await p.selectOption('#rv-dec-metric', '');
  await p.fill('#rv-dec-text', 'Sans indicateur'); await p.click('[data-act="rv-dec-add"]');
  ok('Sans indicateur : refusée', await world(() => S.metrics.decisions.length === 3));
  await p.click('#rv-learn-due [data-act="rv-dec-pick"]');
  await p.fill('#rv-dec-text', 'Persévérer'); await p.click('[data-act="rv-dec-add"]');
  ok('Réévaluée depuis la review : plus « à réévaluer »', await p.locator('#rv-learn-due').count() === 0 && await world(() => S.metrics.decisions[0].metric === 'item:ot'));

  // Compte rendu et document de séance
  await p.click('[data-act="rv-copy"]'); await p.waitForTimeout(300);
  const cr = await world(() => navigator.clipboard.readText());
  ok('Compte rendu : section des décisions', cr.includes('Ce que nous avons appris, nos décisions') && cr.includes('Incidents : Stabiliser avant toute nouveauté (réévaluation le 02/12/2026)'), cr);
  ok('Document de séance : même section', await world(() => seaRvSecs(rvModel(rvCur())).some(x => x.h === 'Ce que nous avons appris, nos décisions' && x.ul.some(t => t.includes('Persévérer')))));

  // Séance validée : lecture seule
  await p.click('[data-act="rv-verdict"][data-v="met"]');
  await p.click('[data-act="rv-validate"]'); await p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  await p.waitForFunction(() => rvLocked(rvOf(rvCur().name)));
  ok('Séance validée : bloc lisible, sans saisie ni bouton', await p.locator('#rv-learn-noted').count() === 1 && await p.locator('#rv-dec-text').count() === 0 && await p.locator('#rv-learn [data-act]').count() === 0);
  const n = await world(() => { RV.dec = 'item:ot'; rvDecPick('item:inc'); return S.metrics.decisions.length; });
  ok('Séance validée : action refusée', n === 4 && (await p.textContent('#toast')).includes('Séance validée'));

  ok('Aucun appel Jira de plus, aucune écriture', (await readLog()).filter(l => l.p.startsWith('/jira/')).length === calls0
    && !(await readLog()).some(l => l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint' || l.p.startsWith('/api/invest')));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.error(e); process.exit(1); });
