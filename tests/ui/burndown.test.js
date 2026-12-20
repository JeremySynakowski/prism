// Burndown (Sprint review et Suivi du sprint) : calcul du modèle (sprBurnCalc, sprBurndown dans sprint.js), graphique SVG, bascule points / tickets,
// tableau de valeurs, engagement figé et ajouts, repli sans engagement, états vides. Variante « sprint » du faux serveur.
// Lecture seule : aucune requête Jira de plus.
const { chromium } = require('playwright');
const fs = require('fs');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const SHOT = __dirname + '/captures/burndown';
fs.mkdirSync(SHOT, { recursive: true });
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: 'sprint' }), headers: { 'Content-Type': 'application/json' } });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  const ev = (f, a) => p.evaluate(f, a);
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ');
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const jiraCalls = async () => (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf').length;

  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com'); await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const calls0 = await jiraCalls();

  // 1. Modèle pur : sprint du lundi 05/10 au vendredi 16/10 (10 jours ouvrés), engagés A 5, B 3, C 2, ajouté D 4
  const base = { start: '2026-10-05', end: '2026-10-16', today: '2026-10-14', closed: false, unit: 'pts', at: '2026-10-05',
    committed: [{ key: 'A', w: 5 }, { key: 'B', w: 3 }, { key: 'C', w: 2 }], added: [{ key: 'D', w: 4 }], done: { A: '2026-10-07', B: '2026-10-12', D: '2026-10-13' } };
  const m = await ev(x => sprBurnCalc(x), base);
  ok('Jours ouvrés : 10 jours, 11 points, week-end sauté', m.n === 10 && m.days.length === 10 && m.days[4] === '2026-10-09' && m.days[5] === '2026-10-12' && m.ideal.length === 11);
  ok('Idéal : de 10 à 0 en ligne droite', m.ideal[0] === 10 && m.ideal[5] === 5 && m.ideal[10] === 0);
  ok('Réel : baisse à la clôture de A (3e jour) et de B (6e jour), s’arrête à aujourd’hui (8e jour)', JSON.stringify(m.real) === '[10,10,10,5,5,5,2,2,2]' && m.todayK === 8, JSON.stringify(m.real));
  ok('Ajouts : la ligne remonte après l’engagement (+4 du 2e au 6e jour), redescend à la clôture de D', JSON.stringify(m.adds) === '[10,10,14,9,9,9,6,2,2]', JSON.stringify(m.adds));
  const closed = await ev(x => sprBurnCalc(Object.assign({}, x, { closed: true })), base);
  ok('Sprint terminé : le réel va jusqu’au dernier jour', closed.real.length === 11 && closed.todayK === 10);
  const wk = await ev(x => sprBurnCalc(Object.assign({}, x, { done: { A: '2026-10-10' } })), base);
  ok('Ticket clos un samedi : compté le vendredi', wk.real[5] === 5 && wk.real[4] === 10, JSON.stringify(wk.real));
  const tk = await ev(x => sprBurnCalc(Object.assign({}, x, { unit: 'tickets', committed: x.committed.map(c => ({ key: c.key, w: 1 })), added: [{ key: 'D', w: 1 }] })), base);
  ok('En nombre de tickets : 3 engagés, reste 1 au 8e jour', tk.base === 3 && tk.real[8] === 1 && tk.adds[8] === 1 && tk.adds[2] === 4, JSON.stringify(tk.adds));
  const fb = await ev(x => sprBurnCalc(Object.assign({}, x, { fallback: true })), base);
  ok('Sans engagement : pas de trace d’ajouts', fb.adds === null && fb.fallback === true);
  const nd = await ev(x => sprBurnCalc(Object.assign({}, x, { done: { A: '' } })), base);
  ok('Clôture sans date : compté au dernier jour affiché, signalé', nd.undated === 1 && nd.real[8] === 5 && nd.real[7] === 10, JSON.stringify(nd.real));
  const em = await ev(x => [sprBurnCalc(Object.assign({}, x, { start: '' })).empty, sprBurnCalc(Object.assign({}, x, { committed: [], added: [] })).empty,
    sprBurnCalc(Object.assign({}, x, { committed: [{ key: 'A', w: 0 }], added: [] })).empty, sprBurnCalc(Object.assign({}, x, { start: '2026-10-17', end: '2026-10-18' })).empty], base);
  ok('États vides : sans dates, sans ticket, sans points, week-end seul', em.every(Boolean) && em[0].includes('dates') && em[2].includes('story points') && em[3].includes('jour ouvré'), JSON.stringify(em));

  // 2. Interface : Sprint 12 sans engagement figé (repli sur les tickets du sprint dans Jira)
  await tab('review'); await p.waitForSelector('#review');
  ok('Burndown sous les chiffres, SVG en ligne', await p.locator('#rv-fig ~ #rv-burn svg.bd-svg').count() === 1);
  ok('Repli signalé à l’écran (sans engagement figé)', (await txt('#rv-bd-fb')).includes('Aucun engagement figé') && await p.locator('.bd-adds').count() === 0);
  ok('SVG accessible : titre, description, tableau de valeurs en texte', await p.locator('svg.bd-svg[role="img"] title').count() === 1 && await p.locator('#rv-bd-table tbody tr').count() >= 2);
  const base0 = await ev(() => { const x = sprBurndown(rvCur(), 'pts', todayS()); return { e: x.empty, t: x.total, f: x.fallback }; });
  ok('Modèle du sprint : état non vide, repli, points comptés', !base0.e && base0.f && base0.t > 0, JSON.stringify(base0));
  // Clôtures datées : PAY-100 il y a 5 jours, PAY-101 hier
  await ev(() => { S.issues['PAY-100'].resolved = addDays(todayS(), -5); S.issues['PAY-101'].resolved = addDays(todayS(), -1); render(); });
  const d1 = await ev(() => { const x = sprBurndown(rvCur(), 'pts', todayS()); return { r: x.real, b: x.base, k: x.todayK }; });
  ok('Le réel baisse de 3 pts (PAY-100 : 1, PAY-101 : 2) d’après les dates de clôture', d1.r[0] === d1.b && d1.r[d1.k] === d1.b - 3, JSON.stringify(d1));
  ok('Résumé : reste à faire en points', (await txt('#rv-bd-sum')).includes('reste') && (await txt('#rv-bd-sum')).includes('pt'), await txt('#rv-bd-sum'));
  // Bascule tickets
  await p.click('[data-act="rv-unit"][data-u="tickets"]');
  ok('Bascule en tickets : bouton pressé, titre et résumé en tickets', await p.getAttribute('[data-act="rv-unit"][data-u="tickets"]', 'aria-pressed') === 'true'
    && (await txt('#rv-burn h3')).includes('nombre de tickets') && (await txt('#rv-bd-sum')).includes('ticket'), await txt('#rv-bd-sum'));
  await p.click('[data-act="rv-unit"][data-u="pts"]');
  ok('Retour aux points', (await txt('#rv-burn h3')).includes('en points'));

  // 3. Engagement figé, avec un ticket ajouté (PAY-104) : la trace des ajouts apparaît
  await ev(() => { S.scrum.plans.push({ sprint: 'Sprint 12', goal: '', avail: 100, keys: ['PAY-100', 'PAY-101', 'PAY-103'],
    committed: { at: addDays(todayS(), -13), goal: '', items: [{ key: 'PAY-100', sp: 1 }, { key: 'PAY-101', sp: 2 }, { key: 'PAY-103', sp: 5 }] } }); save(); render(); });
  ok('Avec engagement : trace des ajouts, plus de repli', await p.locator('svg.bd-svg .bd-adds').count() === 1 && await p.locator('#rv-bd-fb').count() === 0 && (await txt('#rv-bd-sum')).includes('ajouté'), await txt('#rv-bd-sum'));
  ok('Tableau : colonne « Avec les ajouts »', (await txt('#rv-bd-table thead')).includes('Avec les ajouts'));
  await p.screenshot({ path: SHOT + '/clair.png', fullPage: true }).catch(() => {});
  await p.emulateMedia({ colorScheme: 'dark' }); await p.screenshot({ path: SHOT + '/sombre.png', fullPage: true }).catch(() => {});
  await p.emulateMedia({ colorScheme: 'light' });

  // 3 bis. Suivi du sprint : même graphique, repère « Aujourd'hui », bascule propre à l'onglet
  await tab('suivi'); await p.waitForSelector('#suivi');
  ok('Suivi : burndown dans le panneau, SVG en ligne avec la trace des ajouts', await p.locator('#suivi #su-burn svg.bd-svg .bd-adds').count() === 1 && await p.locator('#su-bd-table tbody tr').count() >= 2);
  ok('Suivi : repère « Aujourd’hui » visible, réel arrêté à aujourd’hui, idéal jusqu’à la fin', await p.locator('#su-burn .bd-today').count() === 1 && (await txt('#su-burn svg')).includes('Aujourd’hui')
    && await ev(() => { const x = sprBurndown(suCur(), 'pts', todayS()); return x.real.length === x.todayK + 1 && x.ideal.length === x.n + 1 && x.todayK < x.n; }));
  ok('Suivi : un jour ouvré par graduation, du premier au dernier, sans « fin », repère d’aujourd’hui sur le dernier jour écoulé', await ev(() => {
    const x = sprBurndown(suCur(), 'pts', todayS()), t = [...document.querySelectorAll('#su-burn svg text.bd-t')].map(e => e.textContent);
    return t.includes(sprDay(x.days[0])) && t.includes(sprDay(x.days[x.n - 1])) && !t.some(v => v.startsWith('fin ')) && document.querySelectorAll('#su-burn svg line.bd-grid').length === 3 && !!document.querySelector('#su-burn .bd-today');
  }));
  ok('Suivi : limites dites à l’écran', (await txt('#su-burn .bd-note')).includes('rouvert') && (await txt('#su-burn .bd-note')).includes('date d’ajout'));
  await p.click('#su-burn [data-act="su-unit"][data-u="tickets"]');
  ok('Suivi : bascule en tickets, propre à l’onglet', (await txt('#su-burn h3')).includes('nombre de tickets') && await ev(() => SU.unit === 'tickets' && RV.unit !== 'tickets'));
  await tab('review'); await p.waitForSelector('#review');
  ok('Review : unité inchangée (points) après le choix du Suivi', (await txt('#rv-burn h3')).includes('en points') && await p.locator('#rv-burn svg.bd-svg').count() === 1 && await p.locator('#rv-burn #su-burn').count() === 0);
  await p.click('#rv-burn [data-act="rv-unit"][data-u="tickets"]'); await p.click('#rv-burn [data-act="rv-unit"][data-u="pts"]');
  await tab('suivi');
  ok('Suivi : unité inchangée après le choix de la review', (await txt('#su-burn h3')).includes('nombre de tickets'));
  await p.click('#su-burn [data-act="su-unit"][data-u="pts"]');
  await p.screenshot({ path: SHOT + '/suivi-clair.png', fullPage: true }).catch(() => {});
  await p.emulateMedia({ colorScheme: 'dark' }); await p.screenshot({ path: SHOT + '/suivi-sombre.png', fullPage: true }).catch(() => {});
  await p.emulateMedia({ colorScheme: 'light' });
  await ev(() => { S.scrum.plans = []; save(); render(); });
  ok('Suivi sans engagement figé : repli dit, graphique présent', (await txt('#su-bd-fb')).includes('Aucun engagement figé') && await p.locator('#su-burn svg.bd-svg').count() === 1);
  await ev(() => { Object.values(S.issues).forEach(i => (i.sprints || []).forEach(s => { if (s.state === 'active') { s.start = ''; s.end = ''; } })); (S.boardSprints || []).forEach(s => { if (s.state === 'active') { s.start = ''; s.end = ''; } }); render(); });
  ok('Suivi sans dates de sprint : message clair, pas de graphique', (await txt('#su-bd-empty')).includes('dates de début et de fin') && await p.locator('#su-burn svg.bd-svg').count() === 0);
  await ev(() => { S.scrum.plans.push({ sprint: 'Sprint 12', goal: '', avail: 100, keys: [], committed: { at: addDays(todayS(), -13), goal: '', items: [{ key: 'PAY-100', sp: 1 }] } }); save(); });
  await tab('review');

  // 4. Sprint terminé, et sprint sans dates : état vide clair, pas d'erreur
  await p.selectOption('#rv-sprint', 'Sprint 11');
  ok('Sprint terminé : graphique ou état clair, pas d’erreur', await p.locator('#rv-burn').count() === 1);
  await ev(() => { Object.values(S.issues).forEach(i => (i.sprints || []).forEach(s => { s.start = ''; s.end = ''; })); render(); });
  ok('Sans dates de sprint : message clair, pas de graphique', (await txt('#rv-bd-empty')).includes('dates de début et de fin') && await p.locator('svg.bd-svg').count() === 0);
  ok('Burndown : aucune requête Jira de plus', await jiraCalls() === calls0);
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
