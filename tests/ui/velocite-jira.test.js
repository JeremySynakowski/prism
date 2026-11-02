// Vélocité comme Jira : points des derniers sprints clos lus dans chaque sprint (GET /rest/agile/1.0/sprint/{id}/issue, lecture seule),
// hors tickets terminés après la clôture du sprint ; le calcul d'après l'historique des tickets reste le repli si la lecture échoue.
const { chromium } = require('playwright');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: 'prevision' }), headers: { 'Content-Type': 'application/json' } });
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  let mode = 'normal', late = null, early = null, nores = null, sameDay = null;   // late : clé d'un ticket dont on repousse la résolution après la clôture
  await p.route('**/jira/rest/agile/1.0/sprint/*/issue*', async route => {
    if (mode === 'down') return route.fulfill({ status: 403, contentType: 'application/json', body: '{"errorMessages":["interdit"]}' });
    const r = await route.fetch(), d = await r.json();
    (d.issues || []).forEach(x => { if (x.key === late) x.fields.resolutiondate = '2099-01-01T10:00:00.000+0100'; if (x.key === sameDay) x.fields.resolutiondate = x.fields.resolutiondate.slice(0, 11) + '23:59:00.000+0000'; if (x.key === nores) x.fields.resolutiondate = null; if (x.key === early) x.fields.resolutiondate = '2000-01-01T10:00:00.000+0100'; });
    route.fulfill({ response: r, json: d });
  });
  const sync = async () => { await p.evaluate(() => jiraSync()); await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 }); };

  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.fill('[data-j="project"]', 'PAY');

  // 1. Lecture normale : un appel par sprint retenu, en GET sur l'API agile, rien d'autre
  await sync();
  const vel = await p.evaluate(() => S.sprintVel);
  const hist = await p.evaluate(() => fcHistory().slice(-3).map(x => [x.name, x.pts, !!x.jira]));
  const log = await readLog();
  const agile = log.filter(l => /rest\/agile\/1\.0\/sprint\/\d+\/issue/.test(l.p));
  ok('Les 3 derniers sprints clos sont lus un par un dans l’API agile', Object.keys(vel).length === 3 && agile.length >= 3 && agile.every(l => l.m === 'GET'), JSON.stringify(vel));
  ok('Aucune écriture vers Jira', log.filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET') && !log.some(l => l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint'));
  ok('fcHistory reprend ces points et le signale', hist.length === 3 && hist.every(h => h[2] && h[1] === vel[h[0]]), JSON.stringify(hist));
  const v1 = await p.evaluate(() => fcVelocity());

  // 2. Un ticket terminé après la clôture du sprint ne compte pas dans ce sprint
  const target = await p.evaluate(() => { const h = fcHistory().slice(-1)[0]; return { name: h.name, key: Object.values(S.issues).find(i => i.cat === 'done' && !i.subtask && i.level <= 0 && i.sp > 0 && i.sprints.some(s => s.name === h.name))?.key, sp: 0 }; });
  late = target.key; await sync();
  const sp = await p.evaluate(k => S.issues[k].sp, target.key), vel2 = await p.evaluate(() => S.sprintVel);
  ok('Ticket résolu après la clôture : exclu du sprint', vel2[target.name] === vel[target.name] - sp && sp > 0, `${vel[target.name]} → ${vel2[target.name]} (−${sp})`);
  ok('Ticket résolu avant la clôture : sprints précédents inchangés', Object.keys(vel).filter(n => n !== target.name).every(n => vel2[n] <= vel[n]));

  // 2 bis. Un ticket résolu avant le début du sprint (« terminé en dehors du sprint » du rapport Jira) ne compte pas non plus
  late = null; early = target.key; await sync();
  const vel2b = await p.evaluate(() => S.sprintVel), tix = await p.evaluate(() => S.sprintTix);
  ok('Ticket résolu avant le début du sprint : exclu', vel2b[target.name] === vel[target.name] - sp && !tix[target.name].some(([k]) => k === target.key), `${vel[target.name]} → ${vel2b[target.name]}`);
  early = null; await sync();
  ok('Tickets comptés gardés par sprint (clé, points)', Object.values(await p.evaluate(() => S.sprintTix)).every(l => l.every(([k, n]) => /^PAY-\d+$/.test(k) && n > 0)));

  // 2 ter. Terminé sans date de résolution et reporté sur un sprint suivant : compté dans son dernier sprint seulement (PAY-129 : sprints 9 et 10)
  nores = 'PAY-129'; await sync();
  const velN = await p.evaluate(() => S.sprintVel), tixN = await p.evaluate(() => S.sprintTix);
  ok('Sans date de résolution : pas compté dans le sprint qu’il a quitté', velN['Sprint 9'] === vel['Sprint 9'] && !tixN['Sprint 9'].some(([k]) => k === nores), JSON.stringify(tixN['Sprint 9']));
  ok('Sans date de résolution : compté dans son dernier sprint', tixN['Sprint 10'].some(([k, , r]) => k === nores && r === ''), JSON.stringify(tixN['Sprint 10']));
  nores = null; await sync();

  // 2 quater. Résolu le jour de la clôture mais après l'heure de clôture (09:00 dans le faux Jira) : pas terminé à la clôture
  sameDay = target.key; await sync();
  const velS = await p.evaluate(() => S.sprintVel);
  ok('Résolu le jour de la clôture, après l’heure : exclu', velS[target.name] === vel[target.name] - sp, `${vel[target.name]} → ${velS[target.name]}`);
  sameDay = null; await sync();

  // 3. Lecture refusée : le calcul d'après l'historique des tickets reste, sans erreur
  mode = 'down'; late = null; await p.evaluate(() => { S.sprintVel = {}; }); await sync();
  const hist3 = await p.evaluate(() => fcHistory().slice(-3).map(x => [x.name, x.pts, !!x.jira]));
  ok('Sprint illisible : repli sur l’historique des tickets', hist3.length === 3 && hist3.every(h => !h[2]) && hist3.map(h => h[1]).join() === '10,12,16', JSON.stringify(hist3));

  // 4. Affichage : l'onglet Releases dit d'où viennent les points
  mode = 'normal'; late = null; await sync();
  await p.locator('nav.tabs .tab-group', { has: p.locator('[data-tab="releases"]') }).hover(); await p.locator('nav.tabs button[data-tab="releases"]').click();
  const txt = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  ok('Releases : vélocité annoncée comme lue dans les sprints Jira', txt.includes('lus dans les sprints Jira'), txt);
  ok('Releases : liste des tickets comptés dans un dépliant', (await p.locator('#forecast .fc-vel details').textContent()).includes(target.key) && (await p.locator('#forecast .fc-vel details').textContent()).includes('Sprint 11'));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  console.log(R.join('\n')); const f = R.filter(x => x.startsWith('FAIL')).length; console.log(`\n${R.length - f}/${R.length} réussis`);
  await b.close(); process.exit(f ? 1 : 0);
})().catch(e => { console.log('CRASH', e); process.exit(1); });
