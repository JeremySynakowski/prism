// Sprint planning : préparer un sprint à venir encore vide, lu sur le board Jira (GET /rest/agile/1.0/board/{id}/sprint, lecture seule).
// Le sprint vide figure dans le choix avec son identifiant et son objectif ; la validation de la séance le met à jour (seule écriture :
// /api/jira/sprint, sprintId du sprint vide) ; board illisible : sprints des tickets seulement, sans erreur ; équipe Kanban : aucune lecture.
const { chromium } = require('playwright');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const variant = v => fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: v }), headers: { 'Content-Type': 'application/json' } });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await variant('sprint-vide');
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ');
  const sync = async () => { await p.evaluate(() => jiraSync()); await p.waitForFunction(() => !jiraBusy, null, { timeout: 15000 }); };
  const boardGets = async () => (await readLog()).filter(l => /^\/jira\/rest\/agile\/1\.0\/board\/\d+\/sprint$/.test(l.p));
  const options = () => p.$$eval('#pl-sprint option', l => l.map(o => o.textContent));

  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });

  // 1. Sprint à venir vide lu sur le board
  ok('Sprints du board lus (à venir et en cours, dont le vide)', await p.evaluate(() => S.boardSprints.some(s => s.name === 'Sprint 15' && s.id === 15 && s.state === 'future' && s.goal === 'Objectif du sprint vide')
    && S.boardSprints.some(s => s.name === 'Sprint 13')), await p.evaluate(() => JSON.stringify(S.boardSprints)));
  ok('Une lecture par page du board, en GET', (await boardGets()).length === 1 && (await boardGets())[0].m === 'GET');
  ok('Sprint déjà connu par les tickets : pas de doublon', await p.evaluate(() => [...sprintIndex().values()].filter(s => s.name === 'Sprint 13').length === 1 && sprintIndex().get('Sprint 13').state === 'future'));
  ok('Propre au poste : jamais copié par la synchronisation entre postes', await p.evaluate(() => SYNC_SKIP.includes('boardSprints') && !('boardSprints' in pcPart())));
  await tab('planning'); await p.waitForSelector('#planning');
  ok('Choix : le sprint vide est proposé', JSON.stringify(await options()) === '["Sprint 13 (à venir)","Sprint 14 (à venir)","Sprint 15 (à venir)","Sprint 12 (en cours)"]', JSON.stringify(await options()));
  await p.selectOption('#pl-sprint', 'Sprint 15'); await p.waitForTimeout(200);
  ok('Sprint vide : objectif repris de Jira, aucun ticket proposé', await p.evaluate(() => plCur().goal === 'Objectif du sprint vide' && plKeys('Sprint 15').length === 0));

  // 2. Préparation et validation : le sprint vide reçoit les tickets
  await p.fill('#pl-add', 'PAY-110'); await p.press('#pl-add', 'Enter'); await p.waitForTimeout(200);
  await p.click('[data-act="pl-commit"]'); await p.waitForSelector('.modal-back');
  await p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  await p.waitForSelector('#pl-sync'); await p.locator('.modal-back button', { hasText: 'Mettre à jour Jira' }).last().click(); await p.waitForSelector('#pl-sync-res');
  const sc = (await readLog()).filter(l => l.p === '/api/jira/sprint');
  ok('Validation : une seule écriture, sur l’identifiant du sprint vide', sc.length === 1 && JSON.stringify(sc[0].body) === JSON.stringify({ sprintId: 15, add: ['PAY-110'] }), JSON.stringify(sc.map(l => l.body)));
  ok('Ni message « n’existe pas » ni sprint absent', !(await p.locator('#pl-sync-none').count()));
  await p.locator('.modal-back button', { hasText: 'Fermer' }).last().click();

  // 3. Board illisible (404) : sprints des tickets seulement, sans erreur
  await variant('sprint-board-illisible'); await sync();
  ok('Board illisible : aucun sprint du board, lecture sans erreur', await p.evaluate(() => S.boardSprints.length === 0 && !sprintIndex().has('Sprint 15')) && !errors.length, errors.join(' | '));

  // 4. Équipe Kanban : aucune lecture du board
  const n0 = (await boardGets()).length;
  await variant('kanban'); await sync();
  ok('Kanban : aucune lecture des sprints du board, aucun sprint gardé', (await boardGets()).length === n0 && await p.evaluate(() => isKanban() && S.boardSprints.length === 0 && !sprintIndex().has('Sprint 15')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
