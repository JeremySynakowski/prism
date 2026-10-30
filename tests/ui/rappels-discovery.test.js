// Rappels Discovery de la liste « À faire » (Accueil) : expérience à échéance dépassée (fin+1 à fin+30 jours), expérience lancée
// sans date de fin (début+14 à début+60), bilan après livraison (14 à 120 jours après la clôture Jira), fiche validée sans ticket
// (7 à 45 jours après la décision). Fenêtres bornes comprises, clé d'occurrence, preuve cochée, bouton, texte sans contenu d'hypothèse.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/rappels-discovery', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: 'sprint' }), headers: { 'Content-Type': 'application/json' } });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ').trim();

  // Lecture du backlog (variante « sprint » : Sprint 12 en cours, Sprint 13 et 14 à venir, tickets pas prêts dans le Sprint 13)
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.hover('nav.tabs .tab-group[data-group="config"]'); await p.click('nav.tabs button[data-tab="jira"]');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length > 0, null, { timeout: 15000 });
  await p.click('nav.tabs button[data-tab="home"]'); await p.waitForSelector('#home-todo');


  const setup = fiches => p.evaluate(fiches => {
    const d = k => addWorkDays(todayS(), k);
    Object.values(S.issues).forEach(i => (i.sprints || []).forEach(s => {
      const k = { 'Sprint 11': [-26, -12], 'Sprint 12': [-4, 10], 'Sprint 13': [20, 34], 'Sprint 14': [40, 54] }[s.name];
      if (k) { s.start = d(k[0]); s.end = d(k[1]); }
      s.state = s.name === 'Sprint 12' ? 'active' : s.name === 'Sprint 13' || s.name === 'Sprint 14' ? 'future' : s.state;
    }));
    S.scrum = { plans: [], reviews: [] }; S.todo.auto = {}; S.todo.items = []; S.refinement.sessions = []; S.slices = [];
    S.discovery = fiches.map(f => Object.assign({ id: 'f1', title: 'Paiement', status: 'test', hypotheses: [], decisions: [], jiraKey: '', success: '', review: [] }, f));
    TD.all = true; if (tab !== 'home') go('home'); else render();
  }, fiches);
  const hyp = o => Object.assign({ id: 'h1', text: 'SECRET <b>texte</b> d’hypothèse', criterion: 'c', start: '', end: '', verdict: 'open', importance: 'high', evidence: 'weak', type: 'desir' }, o);
  const rem = () => p.$$eval('#home-todo .home-todo-mark', l => l.map(x => ({ id: x.dataset.tdAuto, done: x.classList.contains('done'), text: x.querySelector('.home-todo-main').textContent.trim(),
    sub: ((x.querySelector('.home-todo-sub') || {}).textContent || '').trim(), btns: [...x.querySelectorAll('button')].map(y => y.textContent.trim()) })));
  const mine = async re => (await rem()).filter(x => re.test(x.id));
  const day = k => p.evaluate(k => addWorkDays(todayS(), k), k);
  const short = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const win = async (build, re, ks) => { const o = {}; for (const k of ks) { await setup(await build(k)); o[k] = (await mine(re)).length; } return o; };

  // 1. Expérience à échéance dépassée : fin+1 à fin+30 jours, verdict à rendre
  const late = async k => [{ hypotheses: [hyp({ start: await day(k - 20), end: await day(k) })] }];
  let w = await win(late, /^hyp-late/, [0, -1, -30, -31]);
  ok('Échéance dépassée : de fin+1 à fin+30 jours (pas le jour même ni à fin+31)', JSON.stringify(w) === JSON.stringify({ 0: 0, '-1': 1, '-30': 1, '-31': 0 }), JSON.stringify(w));
  await setup(await late(-3)); let x = (await mine(/^hyp-late/))[0];
  ok('Échéance dépassée : texte, date, bouton, clé d’occurrence', x.text === 'Expérience H1 de la fiche « Paiement » : fin prévue dépassée, verdict à rendre' && x.sub === `Fin prévue le ${short(await day(-3))}`
    && JSON.stringify(x.btns) === '["Trancher","C’est fait","Plus tard"]' && x.id === `hyp-late|h1|${await day(-3)}`, JSON.stringify(x));
  ok('Aucun texte de l’hypothèse dans le rappel', !(x.text + x.sub).includes('SECRET') && await p.locator('#home-todo b').count() === 0);
  await p.click('[data-td-auto^="hyp-late"] button:has-text("Trancher")');
  ok('« Trancher » ouvre la fiche sur ses hypothèses', await p.evaluate(() => tab === 'discovery' && DISC.sel === 'f1'));
  await setup(await late(-3)); await p.evaluate(() => { S.discovery[0].hypotheses[0].end = addWorkDays(todayS(), 4); render(); });
  ok('Fin prolongée : plus de rappel', !(await mine(/^hyp-late/)).length);
  await p.evaluate(() => { const h = S.discovery[0].hypotheses[0]; h.end = addWorkDays(todayS(), -3); h.verdict = 'confirmed'; render(); });
  ok('Verdict rendu : plus de rappel', !(await mine(/^hyp-late/)).length);
  await p.evaluate(() => { const h = S.discovery[0].hypotheses[0]; h.verdict = 'open'; h.end = addWorkDays(todayS(), -2); S.discovery[0].status = 'drop'; render(); });
  ok('Fiche abandonnée : pas de rappel', !(await mine(/^hyp-late/)).length);
  await setup(await late(-3)); const k1 = (await mine(/^hyp-late/))[0].id; await p.evaluate(() => { S.discovery[0].hypotheses[0].end = addWorkDays(todayS(), -5); render(); });
  ok('Nouvelle fin prévue : autre clé d’occurrence', (await mine(/^hyp-late/))[0].id !== k1);
  await p.click('[data-td-auto^="hyp-late"] button:has-text("Plus tard")');
  ok('« Plus tard » masque le rappel', !(await mine(/^hyp-late/)).length);

  // 2. Expérience lancée sans date de fin : début+14 à début+60 jours
  const open = async k => [{ hypotheses: [hyp({ start: await day(k) })] }];
  w = await win(open, /^hyp-open/, [-13, -14, -60, -61]);
  ok('Sans date de fin : de début+14 à début+60 jours', JSON.stringify(w) === JSON.stringify({ '-13': 0, '-14': 1, '-60': 1, '-61': 0 }), JSON.stringify(w));
  await setup(await open(-20)); x = (await mine(/^hyp-open/))[0];
  ok('Sans date de fin : texte, bouton, clé', x.text === `Expérience H1 de la fiche « Paiement » lancée le ${short(await day(-20))} sans date de fin` && x.btns[0] === 'Fixer'
    && x.id === `hyp-open|h1|${await day(-20)}` && !(x.text + x.sub).includes('SECRET'), JSON.stringify(x));
  await p.click('[data-td-auto^="hyp-open"] button:has-text("Fixer")');
  ok('« Fixer » ouvre la fiche', await p.evaluate(() => tab === 'discovery' && DISC.sel === 'f1'));
  await setup(await open(-20)); await p.evaluate(() => { S.discovery[0].hypotheses[0].end = addWorkDays(todayS(), 5); render(); });
  ok('Date de fin saisie : plus de rappel', !(await mine(/^hyp-open/)).length);
  await p.evaluate(() => { const h = S.discovery[0].hypotheses[0]; h.end = ''; h.verdict = 'refuted'; render(); });
  ok('Verdict rendu : plus de rappel', !(await mine(/^hyp-open/)).length);
  await setup([{ hypotheses: [hyp({ start: await day(-20) }), hyp({ id: 'h2', start: await day(-30) })] }]);
  x = await mine(/^hyp-/);
  ok('Une seule ligne par règle : la plus ancienne (H2)', x.length === 1 && x[0].text.startsWith('Expérience H2'), JSON.stringify(x));

  // 3. Bilan après livraison : 14 à 120 jours après la clôture Jira
  const key = await p.evaluate(() => S.order[0]);
  const shipAt = async (k, extra) => { await setup([Object.assign({ status: 'valid', jiraKey: key, success: 'Abandon < 25 %\nCSAT > 4' }, extra)]);
    const d = await day(k); await p.evaluate(([key, d]) => { S.issues[key].cat = 'done'; S.issues[key].resolved = d; render(); }, [key, d]); };
  const bw = {}; for (const k of [-13, -14, -120, -121]) { await shipAt(k); bw[k] = (await mine(/^bilan/)).length; }
  ok('Bilan : de 14 à 120 jours après la clôture', JSON.stringify(bw) === JSON.stringify({ '-13': 0, '-14': 1, '-120': 1, '-121': 0 }), JSON.stringify(bw));
  await shipAt(-20); x = (await mine(/^bilan/))[0];
  ok('Bilan : texte, critères à juger, bouton, clé', x.text === `Bilan à faire pour la fiche « Paiement » : ${key} est livré` && x.sub === '2 critères sur 2 à juger' && x.btns[0] === 'Mesurer' && x.id === `bilan|f1|${key}`, JSON.stringify(x));
  await p.click('[data-td-auto^="bilan"] button:has-text("Mesurer")');
  ok('« Mesurer » ouvre la fiche sur le bilan', await p.evaluate(() => tab === 'discovery' && DISC.sel === 'f1' && DISC_NAV.lock === 'review' && !!$('#disc-rev')));
  await shipAt(-20, { review: [{ crit: 'Abandon < 25 %', value: '', verdict: 'met', date: '' }] }); x = (await mine(/^bilan/))[0];
  ok('Bilan commencé : 1 critère sur 2 à juger', x.sub === '1 critère sur 2 à juger', x.sub);
  await shipAt(-20, { review: [{ crit: 'Abandon < 25 %', value: '', verdict: 'met', date: '' }, { crit: 'CSAT > 4', value: '', verdict: 'missed', date: '' }] }); x = (await mine(/^bilan/))[0];
  ok('Bilan fait : coché avec sa preuve, sans boutons', x.done && x.sub === 'Bilan fait' && x.btns.length === 0, JSON.stringify(x));
  await shipAt(-20, { success: '' });
  ok('Fiche sans critère de succès : pas de rappel', !(await mine(/^bilan/)).length);
  await shipAt(-20); await p.evaluate(key => { S.issues[key].resolved = ''; render(); }, key);
  ok('Ticket sans date de clôture : pas de rappel', !(await mine(/^bilan/)).length);
  await shipAt(-20); await p.evaluate(key => { S.issues[key].cat = 'indeterminate'; render(); }, key);
  ok('Ticket pas terminé : pas de rappel', !(await mine(/^bilan/)).length);
  await shipAt(-20); const kb = (await mine(/^bilan/))[0].id; await p.evaluate(() => { S.discovery[0].jiraKey = S.order[1]; S.issues[S.order[1]].cat = 'done'; S.issues[S.order[1]].resolved = addWorkDays(todayS(), -20); render(); });
  ok('Autre ticket lié : autre clé d’occurrence', (await mine(/^bilan/))[0].id !== kb);

  // 4. Fiche validée sans ticket : 7 à 45 jours après la décision
  const valid = async (k, extra) => [Object.assign({ status: 'valid', decisions: [{ id: 'd1', status: 'valid', date: await day(k), reason: 'SECRET raison', hyps: [] }] }, extra)];
  w = await win(valid, /^valid\|/, [-6, -7, -45, -46]);
  ok('Fiche validée sans ticket : de 7 à 45 jours après la décision', JSON.stringify(w) === JSON.stringify({ '-6': 0, '-7': 1, '-45': 1, '-46': 0 }), JSON.stringify(w));
  await setup(await valid(-10)); x = (await mine(/^valid\|/))[0];
  ok('Fiche validée : texte, bouton, clé, rien de la raison', x.text === `Fiche « Paiement » validée le ${short(await day(-10))} : créer le ticket dans Jira, puis le lier` && x.btns[0] === 'Ouvrir'
    && x.id === `valid|f1|${await day(-10)}` && !(x.text + x.sub).includes('SECRET'), JSON.stringify(x));
  await p.click('[data-td-auto^="valid|"] button:has-text("Ouvrir")');
  ok('« Ouvrir » ouvre la fiche sur sa partie « livraison »', await p.evaluate(() => tab === 'discovery' && DISC.sel === 'f1' && DISC_NAV.lock === 'delivery'));
  await setup(await valid(-10, { jiraKey: key })); x = (await mine(/^valid\|/))[0];
  ok('Clé du ticket saisie : coché avec sa preuve', x.done && x.sub === `Ticket lié : ${key}` && x.btns.length === 0, JSON.stringify(x));
  await setup(await valid(-10, { status: 'test' }));
  ok('Fiche repassée « En test » : pas de rappel', !(await mine(/^valid\|/)).length);
  await setup(await valid(-10)); const kv = (await mine(/^valid\|/))[0].id;
  await p.evaluate(() => { S.discovery[0].decisions[0].date = addWorkDays(todayS(), -12); render(); });
  ok('Nouvelle décision de validation : autre clé d’occurrence', (await mine(/^valid\|/))[0].id !== kv);

  // 5. Échappement, silence sans backlog lu, aucune écriture
  await setup([{ title: 'Fiche <img src=x onerror="window.__x=1">', hypotheses: [hyp({ start: await day(-20) })] }]);
  ok('Titre de fiche échappé', await p.evaluate(() => !window.__x) && await p.locator('#home-todo img').count() === 0 && (await mine(/^hyp-open/)).length === 1);
  await p.evaluate(() => { window.__order = S.order; S.order = []; render(); });
  ok('Sans backlog lu : aucun rappel (comme les autres)', !(await rem()).length);
  const lg = await readLog();
  ok('Aucune écriture vers Jira', lg.every(l => l.p !== '/api/jira/wsjf' && l.p !== '/api/jira/sprint' && (!l.p.startsWith('/jira/') || l.m === 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
