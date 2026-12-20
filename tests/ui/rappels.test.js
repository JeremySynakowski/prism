// Rappels automatiques de la liste « À faire » (Accueil) : recalculés à chaque affichage, jamais stockés ; S.todo.auto ne garde que
// les décisions du PO (« C'est fait », « Plus tard »). Dates relatives à aujourd'hui, donc fixes pour chaque scénario :
// planning (J−2 à J+1, veille et lendemain de la fenêtre), repli sur la fin du sprint en cours, dates absentes, sprint pas encore créé,
// mise à jour du sprint Jira sans écriture, sprint review (fin −1 à +5 jours), refinement (7 jours, séance datée, ordre du jour vide),
// releases (échue, en retard, à risque) sans avancement chiffré, « Plus tard », « C'est fait », échappement, tri, purge de auto.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/rappels', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: 'sprint' }), headers: { 'Content-Type': 'application/json' } });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ').trim();

  // Lecture du backlog (variante « sprint » : Sprint 12 en cours, Sprint 13 et 14 à venir, tickets pas prêts dans le Sprint 13)
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.click('#cfg-btn'); await p.click('#cfg-nav [data-to="jira-cnx"]');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length > 0, null, { timeout: 15000 });
  await p.click('nav.tabs button[data-tab="home"]'); await p.waitForSelector('#home-todo');

  // Remise à zéro : dates relatives des sprints (début, fin), rien de saisi, aucune release, toute la liste affichée
  const setup = o => p.evaluate(o => {
    const d = k => k === null || k === undefined ? '' : addWorkDays(todayS(), k);
    Object.values(S.issues).forEach(i => (i.sprints || []).forEach(s => {
      const k = o.dates && o.dates[s.name];
      if (k) { s.start = d(k[0]); s.end = d(k[1]); }
      if (s.name === 'Sprint 12') s.state = 'active'; if (s.name === 'Sprint 13' || s.name === 'Sprint 14') s.state = 'future';
    }));
    S.scrum = { plans: [], reviews: [] }; S.todo.auto = {}; S.todo.items = []; S.refinement.sessions = []; S.slices = [];
    if (window.__relRows) { window.relRows = window.__relRows; window.__relRows = null; }
    TD.all = true; if (tab !== 'home') go('home'); else render();
  }, o);
  // Sprint 12 en cours (a, b) ; Sprint 13 à venir (début c)
  const sp = (end12, start13) => ({ dates: { 'Sprint 11': [-26, -12], 'Sprint 12': [end12 - 14, end12], 'Sprint 13': [start13, start13 === null ? null : start13 + 14], 'Sprint 14': start13 === null ? [null, null] : [start13 + 20, start13 + 34] } });
  const rem = () => p.$$eval('#home-todo .home-todo-mark', l => l.map(x => ({ id: x.dataset.tdAuto, done: x.classList.contains('done'), text: x.querySelector('.home-todo-main').textContent.trim(),
    sub: ((x.querySelector('.home-todo-sub') || {}).textContent || '').trim(), btns: [...x.querySelectorAll('button')].map(y => y.textContent.trim()), when: x.querySelector('.home-todo-when').textContent.trim() })));
  const ids = async () => (await rem()).map(x => x.id);
  const has = async id => (await ids()).includes(id);
  const one = async id => (await rem()).find(x => x.id === id);
  const t = await p.evaluate(() => todayS()), day = k => p.evaluate(k => addWorkDays(todayS(), k), k);
  const short = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const PL = 'planning|Sprint 13', RV = 'review|Sprint 12';

  // 1. Sprint planning : de J−2 à J+1 (J = début du Sprint 13), veille et lendemain de la fenêtre
  const win = {};
  for (const k of [3, 2, 1, 0, -1, -2]) { await setup(sp(9, k)); win[k] = await has(PL); }
  ok('Planning : rappelé de J−2 à J+1, pas la veille (J−3) ni le lendemain (J+2)', JSON.stringify(win) === JSON.stringify({ 3: false, 2: true, 1: true, 0: true, '-1': true, '-2': false }), JSON.stringify(win));
  await setup(sp(9, 2));
  let x = await one(PL);
  ok('Planning à J−2 : texte, bouton « Préparer », « C’est fait » et « Plus tard » toujours visibles', x.text === 'Préparer le sprint planning du Sprint 13'
    && JSON.stringify(x.btns) === '["Préparer","C’est fait","Plus tard"]' && x.when.includes(short(await day(2))), JSON.stringify(x));
  // Convention des boutons de navigation (goBtn) : classe « go », flèche décorative dans un rond plein d'accent, libellé sans flèche, nulle part sur l'Accueil
  const gb = await p.$$eval('#view .btn.go', l => l.map(b => { const r = b.querySelector('.go-ico[aria-hidden="true"]'), cs = r && getComputedStyle(r);
    return { t: b.textContent.trim(), svg: !!(r && r.querySelector('svg.ico')), round: !!cs && cs.borderRadius === '50%' && cs.backgroundColor === getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().replace(/^#(..)(..)(..)$/, (_, a, c, d) => `rgb(${parseInt(a, 16)}, ${parseInt(c, 16)}, ${parseInt(d, 16)})`) }; }));
  ok('Boutons de navigation de l’Accueil : classe « go », flèche décorative dans un rond d’accent, libellé sans « → »', gb.length >= 3 && gb.every(b => b.svg && b.round && !b.t.includes('→') && b.t.length > 0), JSON.stringify(gb));
  ok('Aucun bouton de l’Accueil ne finit par une flèche en caractère', await p.$$eval('#view button', l => l.every(b => !/[→➔➜]\s*$/.test(b.textContent))));
  ok('Sous-ligne : tickets pas prêts', /^\d+ tickets? pas prêts?$/.test(x.sub) || /pas prêts?/.test(x.sub), x.sub);
  await p.evaluate(() => { Object.values(S.issues).forEach(i => (i.sprints || []).forEach(s => { if (s.name === 'Sprint 13') s.goal = ''; })); (S.boardSprints || []).forEach(s => { if (s.name === 'Sprint 13') s.goal = ''; }); });
  await p.evaluate(() => render());
  ok('Sous-ligne : objectif non saisi quand ni Jira ni Prism n’en ont', (await one(PL)).sub.includes('objectif non saisi'), (await one(PL)).sub);
  ok('Rappel marqué d’une icône, hors de la liste des tâches saisies', await p.locator(`#home-todo [data-td-auto="${PL}"] svg`).count() >= 1
    && await p.locator('#home-todo input[type="checkbox"]').count() === 0);
  await p.screenshot({ path: SHOT + '/rappels.png' });
  // Coche automatique : séance validée (un engagement sans validation de séance ne coche pas)
  await p.evaluate(() => { plEnsure('Sprint 13').committed = { at: todayS(), goal: '', items: [{ key: 'PAY-113', sp: 5 }] }; render(); });
  ok('Engagement sans validation de séance : rappel toujours à faire', !(await one(PL)).done);
  await p.evaluate(() => { plEnsure('Sprint 13').validatedAt = new Date().toISOString(); render(); });
  x = await one(PL);
  ok('Séance validée : rappel coché tout seul, barré, avec sa preuve, sans boutons', x.done && /^Séance validée le \d{1,2} [^ ]+ \d{4}$/.test(x.sub) && x.btns.length === 0
    && await p.locator(`#home-todo [data-td-auto="${PL}"] s`).count() === 1, JSON.stringify(x));
  await p.evaluate(() => { plEnsure('Sprint 13').reopenedAt = new Date().toISOString(); render(); });
  ok('Séance rouverte : le rappel revient', !(await one(PL)).done);
  await p.evaluate(() => { const q = plEnsure('Sprint 13'); q.validatedAt = new Date().toISOString(); q.reopenedAt = ''; render(); });
  ok('Séance validée de nouveau : rappel coché', (await one(PL)).done);
  await setup(sp(9, -2)); await p.evaluate(() => { plEnsure('Sprint 13').committed = { at: todayS(), goal: '', items: [] }; render(); });
  ok('Après la fenêtre (J+2), même coché : disparu', !(await has(PL)));
  // Repli sur la fin du sprint en cours quand le sprint à venir n'a pas de date de début
  await setup(sp(2, null));
  ok('Sprint à venir sans début : la fin du sprint en cours sert de J', await has(PL) && !(await has('dates|Sprint 13')));
  await setup(sp(3, null)); const lim3 = await has(PL);
  await setup(sp(-1, null)); const lim4 = await has(PL);
  await setup(sp(-2, null)); const lim5 = await has(PL);
  ok('Repli : mêmes limites de fenêtre (J−3 non, J+1 oui, J+2 non)', !lim3 && lim4 && !lim5, `${lim3} ${lim4} ${lim5}`);
  await setup(sp(2, 10));
  ok('Début du sprint à venir connu : il l’emporte sur la fin du sprint en cours', !(await has(PL)));
  // Dates absentes : une ligne discrète
  await setup(sp(2, null)); await p.evaluate(() => { Object.values(S.issues).forEach(i => (i.sprints || []).forEach(s => { if (s.name === 'Sprint 12') s.end = ''; })); render(); });
  x = await one('dates|Sprint 13');
  ok('Aucune date de sprint : ligne « dates absentes », sans bouton d’action, « Plus tard » possible', x && x.text.startsWith('Dates de sprint absentes dans Jira') && JSON.stringify(x.btns) === '["C’est fait","Plus tard"]' && !(await has(PL)), JSON.stringify(x));
  await p.click('[data-td-auto="dates|Sprint 13"] button:has-text("Plus tard")');
  ok('« Plus tard » sur la ligne des dates absentes', !(await has('dates|Sprint 13')));
  // Pas de prochain sprint dans Jira
  await setup(sp(1, 5));
  const snap = await p.evaluate(() => JSON.stringify(Object.entries(S.issues).map(([k, i]) => [k, i.sprints])));
  await p.evaluate(() => { Object.values(S.issues).forEach(i => { if (i.sprints) i.sprints = i.sprints.filter(s => s.name !== 'Sprint 13' && s.name !== 'Sprint 14'); }); render(); });
  x = await one('planning|après Sprint 12');
  ok('Prochain sprint pas encore créé : rappel pour le créer, puis préparer', x && x.text === 'Créer le prochain sprint dans Jira, puis préparer le sprint planning' && x.btns[0] === 'Préparer', JSON.stringify(x));
  await p.evaluate(s => JSON.parse(s).forEach(([k, l]) => { S.issues[k].sprints = l; }), snap);

  // 2. Sprint Jira à mettre à jour après l'engagement : aucune écriture tant qu'on ne confirme pas
  await setup(sp(9, 2));
  const before = (await readLog()).length;
  await p.evaluate(() => { const q = plEnsure('Sprint 13'); q.keys = [...q.keys, 'PAY-113']; q.committed = { at: todayS(), goal: '', items: q.keys.map(k => ({ key: k, sp: 1 })) }; render(); });
  x = await one('jira-sprint|Sprint 13');
  ok('Engagement différent du sprint Jira : rappel avec ce qui change', x && !x.done && x.text === 'Mettre à jour le sprint Jira du Sprint 13 après l’engagement' && x.sub.includes('à ajouter au sprint'), JSON.stringify(x));
  await p.click('[data-td-auto="jira-sprint|Sprint 13"] button:has-text("Ouvrir")');
  await p.waitForFunction(() => tab === 'planning');
  ok('« Ouvrir » mène au Sprint planning du bon sprint', await p.evaluate(() => tab === 'planning' && plCur().name === 'Sprint 13'));
  const post = (await readLog()).slice(before).filter(l => l.m !== 'GET' || l.p === '/api/jira/sprint');
  ok('Aucune écriture vers Jira tant qu’on ne confirme pas dans le planning', !post.some(l => l.p === '/api/jira/sprint' || l.p === '/api/jira/wsjf'), JSON.stringify(post));
  await p.evaluate(() => { plEnsure('Sprint 13').keys = plJiraKeys('Sprint 13'); go('home'); });
  ok('Sprint Jira identique à l’engagement : plus de rappel', !(await has('jira-sprint|Sprint 13')));

  // 3. Sprint review : de la veille de la fin du sprint à 5 jours après
  const rw = {};
  for (const k of [2, 1, 0, -5, -6]) { await setup(sp(k, 20)); rw[k] = await has(RV); }
  ok('Review : de fin−1 jour à fin+5 jours, pas avant ni après', JSON.stringify(rw) === JSON.stringify({ 2: false, 1: true, 0: true, '-5': true, '-6': false }), JSON.stringify(rw));
  await setup(sp(1, 20)); x = await one(RV);
  ok('Review avant la fin : « Préparer », fin du sprint en sous-ligne', x.text === 'Préparer la sprint review du Sprint 12' && x.btns[0] === 'Préparer' && x.sub === `Fin du sprint le ${short(await day(1))}`, JSON.stringify(x));
  await setup(sp(-1, 20)); x = await one(RV);
  ok('Review après la fin : verdict à saisir, en retard', x.text === 'Valider la sprint review du Sprint 12' && x.btns[0] === 'Valider' && x.when.startsWith('En retard'), JSON.stringify(x));
  await p.evaluate(() => { rvEnsure('Sprint 12').verdict = 'partial'; render(); });
  x = await one(RV);
  ok('Verdict saisi seul : le rappel reste, « Verdict saisi » en sous-texte', !x.done && x.sub === 'Verdict saisi' && x.btns[0] === 'Valider', JSON.stringify(x));
  await p.evaluate(() => { rvEnsure('Sprint 12').validatedAt = new Date().toISOString(); render(); });
  x = await one(RV);
  ok('Séance validée : rappel coché tout seul avec sa preuve', x.done && /^Séance validée le \d{1,2} [^ ]+ \d{4}$/.test(x.sub) && x.btns.length === 0, JSON.stringify(x));
  await p.evaluate(() => { rvEnsure('Sprint 12').reopenedAt = new Date().toISOString(); render(); });
  ok('Séance rouverte : le rappel revient', !(await one(RV)).done);
  await p.evaluate(() => { rvEnsure('Sprint 12').validatedAt = ''; rvEnsure('Sprint 12').reopenedAt = ''; render(); });
  await setup(sp(-1, 20)); await p.click(`[data-td-auto="${RV}"] button:has-text("Valider")`);
  ok('« Valider » ouvre la Sprint review de ce sprint', await p.evaluate(() => tab === 'review' && rvCur().name === 'Sprint 12'));

  // 4. « Plus tard » et « C'est fait »
  await setup(sp(1, 20));
  await p.click(`[data-td-auto="${RV}"] button:has-text("Plus tard")`);
  const tomorrow = await day(1);
  ok('« Plus tard » : masqué, décision rangée jusqu’à demain', !(await has(RV)) && await p.evaluate(k => JSON.stringify(S.todo.auto[k]), RV) === JSON.stringify({ until: tomorrow }));
  ok('Après « Plus tard » : annonce et focus sur le titre', (await p.evaluate(() => document.activeElement.id)) === 'home-todo-h');
  await p.evaluate(k => { S.todo.auto[k] = { until: todayS() }; render(); }, RV);
  ok('Le lendemain (« jusqu’à » atteint) : le rappel revient', await has(RV));
  await p.click(`[data-td-auto="${RV}"] button:has-text("C’est fait")`);
  x = await one(RV);
  ok('« C’est fait » : barré aujourd’hui, décision rangée', x.done && x.sub === 'Marqué fait aujourd’hui' && await p.evaluate(k => JSON.stringify(S.todo.auto[k]), RV) === JSON.stringify({ done: t }));
  await p.evaluate(k => { S.todo.auto[k] = { done: addDays(todayS(), -1) }; render(); }, RV);
  ok('Le lendemain : le rappel fait disparaît', !(await has(RV)));
  // Le sprint suivant n'est pas masqué : le Sprint 13 devient le sprint en cours et se termine demain
  await p.evaluate(() => { Object.values(S.issues).forEach(i => (i.sprints || []).forEach(s => {
    if (s.name === 'Sprint 12') { s.state = 'closed'; s.end = addWorkDays(todayS(), -9); }
    if (s.name === 'Sprint 13') { s.state = 'active'; s.start = addWorkDays(todayS(), -13); s.end = addWorkDays(todayS(), 1); } })); render(); });
  ok('« C’est fait » ne masque pas l’occurrence suivante (autre sprint)', await has('review|Sprint 13') && !(await has(RV)));

  // 5. Refinement : tickets pas prêts, sprint planning dans 7 jours ou moins, aucune séance datée d'ici là
  const rf = {};
  for (const k of [8, 7, 0, -1]) { await setup(sp(20, k)); rf[k] = await has('refine|Sprint 13'); }
  ok('Refinement : de J−7 à J, pas avant (J−8) ni après le début du sprint', JSON.stringify(rf) === JSON.stringify({ 8: false, 7: true, 0: true, '-1': false }), JSON.stringify(rf));
  await setup(sp(20, 5)); x = await one('refine|Sprint 13');
  ok('Refinement : texte, tickets pas prêts et date du planning', x.text === 'Planifier une séance de refinement avant le Sprint 13' && /pas prêts?/.test(x.sub) && x.sub.includes(short(await day(5))) && x.btns[0] === 'Planifier', JSON.stringify(x));
  await p.evaluate(() => { S.refinement.sessions.push({ id: 's1', date: addWorkDays(todayS(), 3), title: '', items: [{ key: 'PAY-106', status: '' }], created: 1 }); render(); });
  x = await one('refine|Sprint 13');
  ok('Séance datée dans la fenêtre : rappel coché avec sa preuve', x.done && x.sub === `Séance planifiée le ${short(await day(3))}`, JSON.stringify(x));
  await p.evaluate(() => { S.refinement.sessions[0].date = addWorkDays(todayS(), 6); render(); });
  ok('Séance après le sprint planning : pas dans la fenêtre, rappel à faire', !(await one('refine|Sprint 13')).done);
  await p.evaluate(() => { S.refinement.sessions[0].date = addWorkDays(todayS(), -1); render(); });
  ok('Séance passée : pas dans la fenêtre, rappel à faire', !(await one('refine|Sprint 13')).done);

  // 6. Séance de refinement aujourd'hui ou demain sans aucune Story rattachée
  await setup(sp(20, 30));
  const ag = {};
  for (const k of [0, 1, 2, -1]) { await p.evaluate(k => { S.refinement.sessions = [{ id: 'ag', date: addWorkDays(todayS(), k), title: 'Paiement <b>1</b>', items: [], created: 1 }]; render(); }, k); ag[k] = await has('agenda|ag'); }
  ok('Séance sans Story : aujourd’hui ou demain seulement', JSON.stringify(ag) === JSON.stringify({ 0: true, 1: true, 2: false, '-1': false }), JSON.stringify(ag));
  await p.evaluate(() => { S.refinement.sessions[0].date = todayS(); S.refinement.sessions[0].items = []; render(); });
  x = await one('agenda|ag');
  ok('Séance sans Story : texte, titre de la séance échappé en sous-ligne', x.text === 'Aucune Story rattachée à la séance de refinement d’aujourd’hui' && x.sub === 'Paiement <b>1</b>' && await p.locator('#home-todo b').count() === 0, JSON.stringify(x));
  await p.evaluate(() => { S.refinement.sessions[0].title = ''; S.refinement.sessions[0].items = [{ key: 'PAY-10', status: '' }]; render(); });
  ok('Séance sans titre mais avec une Story : pas de rappel', !(await has('agenda|ag')));
  await p.evaluate(() => { S.refinement.sessions[0].title = 'Paiement <b>1</b>'; S.refinement.sessions[0].items = []; render(); });
  await p.click('[data-td-auto="agenda|ag"] button:has-text("Préparer")');
  ok('« Préparer » ouvre le Refinement sur cette séance', await p.evaluate(() => tab === 'refinement' && refCur().id === 'ag'));
  await p.evaluate(() => { S.refinement.sessions[0].items = [{ key: 'PAY-106', status: '' }]; go('home'); });
  ok('Ordre du jour rempli : plus de rappel', !(await has('agenda|ag')));

  // 7. Releases : échue non clôturée, en retard, à risque ; jamais d'avancement chiffré
  const slice = (date, name = 'R1') => p.evaluate(([date, name]) => { S.slices = [{ id: 'r1', name, date, delivered: '' }]; S.local['PAY-1'] = Object.assign(S.local['PAY-1'] || {}, { release: 'r1' }); render(); }, [date, name]);
  await setup(sp(20, 30));
  await slice(await day(-3));
  x = await one('rel-due|r1');
  ok('Release échue non clôturée : rappel avec son nom et sa date', x && x.text === `Release « R1 » échue le ${short(await day(-3))}, pas encore clôturée` && x.when.startsWith('En retard') && x.btns[0] === 'Voir', JSON.stringify(x));
  await slice(t);
  ok('Release datée d’aujourd’hui : pas encore échue', !(await has('rel-due|r1')));
  await slice(await day(-3)); await p.evaluate(() => { S.slices[0].delivered = todayS(); render(); });
  ok('Release clôturée : plus de rappel', !(await has('rel-due|r1')));
  await slice(await day(-3)); await p.evaluate(() => { delete S.local['PAY-1'].release; render(); });
  ok('Release sans Epic / Feature rattachée : pas de rappel (elle ne peut pas être clôturée)', !(await has('rel-due|r1')));
  // « late » et « risk » : voyant calculé par la prévision, imposé ici pour fixer les dates
  const force = (light, ...targets) => p.evaluate(([light, targets]) => {
    if (!window.__relRows) window.__relRows = window.relRows;
    window.relRows = () => targets.map((d, n) => ({ sc: { id: 's:r' + n, kind: 'release', name: n ? 'R' + (n + 1) : 'R1', rel: { id: 'r' + n, name: n ? 'R' + (n + 1) : 'R1' } }, items: [], target: d, light, n: 7, open: 3, left: 21, pts: 40 }));
    render();
  }, [light, targets]);
  const lim = {};
  for (const k of [0, 30, 31]) { await setup(sp(20, 30)); await force('late', await day(k)); lim[k] = await has('rel-late|r0'); }
  ok('Release en retard : date dans 30 jours ou moins (pas à 31 jours)', JSON.stringify(lim) === JSON.stringify({ 0: true, 30: true, 31: false }), JSON.stringify(lim));
  await setup(sp(20, 30)); await force('late', await day(20), await day(5), await day(-4));
  ok('Release en retard : la plus proche seulement (les échues relèvent d’un autre rappel)', JSON.stringify(await ids()) === JSON.stringify(['rel-late|r1']), JSON.stringify(await ids()));
  x = await one('rel-late|r1');
  ok('Release en retard : nom, état et date', x.text === `Release « R2 » en retard sur sa date du ${short(await day(5))}`, x.text);
  await setup(sp(20, 30)); await force('risk', await day(40), await day(12));
  x = await one('rel-risk|r1');
  ok('Release à risque : seulement dans les 30 jours, la plus proche', JSON.stringify(await ids()) === JSON.stringify(['rel-risk|r1']) && x.text === `Release « R2 » à risque pour sa date du ${short(await day(12))}`, JSON.stringify(await rem()));
  const all = await rem();
  await setup(sp(20, 30)); await slice(await day(-3)); await force('late', await day(5), await day(9));
  const relTxt = (await rem()).filter(y => y.id.startsWith('rel-')).map(y => y.text + ' ' + y.sub).concat(all.map(y => y.text + ' ' + y.sub)).join(' | ');
  ok('Rappels de release : jamais d’avancement chiffré (ni %, ni tickets, ni points)', relTxt.length > 20 && !/%|ticket|point|story|stories|\d+\s*\/\s*\d+/i.test(relTxt.replace(/\b\d\d\/\d\d\b/g, '')), relTxt);

  // 8. Échappement des noms de sprint et de release
  await setup(sp(1, 2));
  await p.evaluate(() => { const n = 'Sprint <img src=x onerror="window.__x=1">'; Object.values(S.issues).forEach(i => (i.sprints || []).forEach(s => { if (s.name === 'Sprint 13') s.name = n; if (s.name === 'Sprint 12') s.name = n + '12'; })); render(); });
  await slice(await day(-2), 'R<img src=x onerror="window.__x=2">');
  const html = await p.evaluate(() => $('#home-todo').innerHTML);
  ok('Noms de sprint et de release échappés (texte, infobulle, attributs)', await p.evaluate(() => !window.__x) && await p.locator('#home-todo img').count() === 0 && html.includes('&lt;img') && (await rem()).length >= 3, String((await rem()).length));

  // 9. Ordre : retard, aujourd'hui, à venir ; rappels avant les tâches à échéance égale ; plafond de 5 lignes
  await setup(sp(1, 2));
  await p.evaluate(() => { const t = todayS(); S.todo.items.push({ id: 'a', text: 'Tâche du planning', due: addDays(t, 2), week: false, key: '', done: '', created: t },
    { id: 'b', text: 'Tâche en retard', due: addDays(t, -3), week: false, key: '', done: '', created: t },
    { id: 'c', text: 'Tâche plus tard', due: addDays(t, 9), week: false, key: '', done: '', created: t }); TD.all = false; render(); });
  const order = await p.$$eval('#home-todo > .home-todo-list .home-todo-item', l => l.map(y => (y.querySelector('label') || y.querySelector('.home-todo-main')).textContent.trim()));
  ok('Ordre : en retard d’abord, puis à échéance égale le rappel avant la tâche', order[0] === 'Tâche en retard' && order.indexOf('Préparer le sprint planning du Sprint 13'.replace('Sprint 13', 'Sprint <img src=x onerror="window.__x=1">')) < order.indexOf('Tâche du planning'), JSON.stringify(order));
  ok('Plafond de 5 lignes puis « + N autres »', order.length === 5 && /^\+ \d+ autres?$/.test(await txt('#home-todo [data-act="td-more"]')), String(order.length));
  ok('Compteur « À faire (n) » : rappels et tâches à faire', /^À faire \(\d+\)$/.test(await txt('#home-todo-h')), await txt('#home-todo-h'));

  // 10. Forme et purge de S.todo.auto
  const clean = await p.evaluate(() => { const t = todayS(); return todoClean({ items: [], auto: { 'planning|Sprint 15': { done: t }, 'review|S': { until: addDays(t, 1) }, 'vieux|S': { done: addDays(t, -61) }, 'recent|S': { done: addDays(t, -59) },
    'mauvais|1': 'x', 'mauvais|2': { done: 'hier' }, 'mauvais|3': null, 'deux|S': { done: t, until: t, autre: 1 } } }).auto; });
  ok('todoClean : décisions gardées, plus de 60 jours purgées, formes abîmées retirées', JSON.stringify(Object.keys(clean).sort()) === JSON.stringify(['deux|S', 'planning|Sprint 15', 'recent|S', 'review|S']) && JSON.stringify(clean['deux|S']) === JSON.stringify({ done: await day(0) }), JSON.stringify(clean));
  ok('Rien n’est stocké pour un rappel non décidé', await p.evaluate(() => Object.keys(S.todo.auto).length) === 0);

  // 11. Sauvegarde à exporter (sans synchronisation entre postes) : 10 jours ouvrés après la dernière, ou après le premier jour de données sans sauvegarde
  await setup(sp(20, 30));
  const bk = async o => p.evaluate(o => {
    const set = (k, v) => v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v);
    set('opo-backup-at', o.at === null ? null : addWorkDays(todayS(), o.at)); set('opo-backup-since', o.since === null ? null : addWorkDays(todayS(), o.since));
    S.todo.items = o.data ? [{ id: 'bk', text: 'Une tâche', due: '', week: false, key: '', done: '', created: todayS() }] : [];
    PC.cfg = o.sync ? { folder: 'C:\\OneDrive\\Prism' } : null; render();
  }, o);
  const bkRow = async () => (await rem()).find(y => y.id.startsWith('backup-old|'));
  await bk({ at: -12, since: null, data: true });
  let r = await bkRow();
  ok('Sauvegarde : rappel quand la dernière date de 10 jours ouvrés ou plus, avec sa date et « Exporter »', r && r.text === 'Exporter une sauvegarde de vos données' && r.sub.includes('Dernière sauvegarde exportée le')
    && r.btns.includes('Exporter') && r.btns.includes('C’est fait') && r.btns.includes('Plus tard') && !/sprint/i.test(r.text + r.sub), JSON.stringify(r));
  await bk({ at: -9, since: null, data: true });
  ok('Sauvegarde récente (9 jours ouvrés) : pas de rappel', !await bkRow());
  await bk({ at: -12, since: null, data: true, sync: true });
  ok('Synchronisation entre postes activée : pas de rappel', !await bkRow());
  await bk({ at: null, since: -12, data: true });
  r = await bkRow();
  ok('Aucune sauvegarde, données saisies depuis 10 jours ouvrés : rappel', r && r.sub.includes('Aucune sauvegarde exportée'), JSON.stringify(r));
  await bk({ at: null, since: null, data: true });
  ok('Aucune sauvegarde, premières données aujourd’hui : pas encore de rappel (point de départ retenu)', !await bkRow() && await p.evaluate(() => localStorage.getItem('opo-backup-since') === todayS()));
  await bk({ at: -12, since: null, data: true });
  await p.click('#home-todo [data-td-auto^="backup-old|"] [data-do="later"]');
  ok('Sauvegarde : « Plus tard » masque le rappel', !await bkRow());
  await p.evaluate(() => { S.todo.auto = {}; render(); });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#home-todo [data-td-auto^="backup-old|"] [data-act="backup"]')]);
  ok('Sauvegarde : « Exporter » télécharge la sauvegarde et le rappel disparaît', /^prism-sauvegarde-\d{4}-\d\d-\d\d\.json$/.test(dl.suggestedFilename()) && !await bkRow(), dl.suggestedFilename());
  await p.evaluate(() => { localStorage.removeItem('opo-backup-at'); localStorage.removeItem('opo-backup-since'); PC.cfg = null; });

  const log = await readLog();
  ok('Aucune écriture vers Jira', log.every(l => l.p !== '/api/jira/wsjf' && l.p !== '/api/jira/sprint' && (!l.p.startsWith('/jira/') || l.m === 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
