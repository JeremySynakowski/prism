// Étiquette de l'équipe : une sous-équipe repérée par un label dans un backlog Jira partagé. Le backlog lu, la vélocité des sprints
// clos et les sprints du board se limitent aux tickets qui la portent (parents lus en plus) ; lectures GET seulement, aucune écriture.
const { chromium } = require('playwright');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const post = (u, d) => fetch(ORIGIN + u, { method: 'POST', body: JSON.stringify(d), headers: { 'Content-Type': 'application/json' } });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await post('/__test/jira', { variant: 'sprint-vide' });   // board Scrum avec un sprint à venir vide (Sprint 15)
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const sync = async () => { await p.evaluate(() => jiraSync()); await p.waitForFunction(() => !jiraBusy, null, { timeout: 15000 }); };
  const query = async () => (await p.textContent('#jira-query')).replace(/\s+/g, ' ').trim();
  const searches = async () => (await readLog()).filter(l => l.p === '/jira/rest/api/3/search/jql').map(l => new URLSearchParams(l.q).get('jql'));

  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY');
  ok('Sans étiquette : requête lue = projet dans l’ordre du backlog', await query() === 'Requête lue : project = "PAY" ORDER BY rank', await query());

  // 1. Lecture de référence, sans étiquette
  await sync();
  const ref = await p.evaluate(() => {
    const last = fcHistory().slice(-1)[0].name, kids = k => Object.values(S.issues).filter(i => i.parent === k).map(i => i.key);
    const desc = k => [k, ...kids(k).flatMap(desc)];
    // T : ticket terminé et estimé du dernier sprint clos, sans enfant hors sous-tâches → hors de l'étiquette
    const t = Object.values(S.issues).find(i => i.cat === 'done' && !i.subtask && i.level <= 0 && i.sp > 0 && i.resolved && i.sprints.length === 1 && i.sprints[0].name === last);
    // X : sprint en cours ou à venir du board, dont aucun ticket ne portera l'étiquette (sprint d'une autre sous-équipe)
    const x = S.boardSprints.find(s => s.name !== 'Sprint 15' && Object.values(S.issues).some(i => i.sprints.some(z => z.name === s.name)));
    const out = new Set([...desc(t.key), ...Object.values(S.issues).filter(i => i.sprints.some(z => z.name === x.name)).flatMap(i => desc(i.key))]);
    // Les parents d'un ticket gardé restent lus : on les garde aussi dans l'étiquette pour un compte exact
    return { last, t: t.key, sp: t.sp, x: x.name, n: S.order.length, vel: S.sprintVel, board: S.boardSprints.map(s => s.name),
      keep: S.order.filter(k => !out.has(k)), out: [...out] };
  });
  ok('Référence : sprint vide et sprint X proposés par le board', ref.board.includes('Sprint 15') && ref.board.includes(ref.x), JSON.stringify(ref.board));

  // 2. Étiquette avec espace : refusée, rien n'est lu
  await p.fill('[data-j="label"]', 'equipe reseau');
  ok('Étiquette avec espace : message sous les champs', /ne doit pas contenir d’espace/.test(await query()), await query());
  const n0 = (await searches()).length;
  await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForSelector('#toast :text("Étiquette de l’équipe invalide")');
  ok('Étiquette avec espace : aucune lecture du backlog', (await searches()).length === n0);

  // 3. Étiquette « ops » sur tous les tickets sauf T et ceux du sprint X (une autre sous-équipe)
  await post('/__test/set', Object.fromEntries(ref.keep.map(k => [k, { labels: ['ops'] }])));
  await p.fill('[data-j="label"]', 'ops');
  ok('Projet + étiquette : requête composée affichée', await query() === 'Requête lue : project = "PAY" AND labels = "ops" ORDER BY rank', await query());
  const before = (await readLog()).length;
  await sync();
  const log = (await readLog()).slice(before), jqls = log.filter(l => l.p === '/jira/rest/api/3/search/jql').map(l => new URLSearchParams(l.q).get('jql'));
  ok('Le backlog est lu avec l’étiquette', jqls[0] === 'project = "PAY" AND labels = "ops" ORDER BY rank', jqls[0]);
  const got = await p.evaluate(() => ({ keys: S.order.slice(), vel: S.sprintVel, board: S.boardSprints.map(s => s.name), last: S.lastJql, changes: S.changes }));
  ok('Seuls les tickets de l’étiquette sont lus', got.keys.length === ref.keep.length && ref.out.every(k => !got.keys.includes(k)), `${got.keys.length} / ${ref.keep.length}`);
  ok('Changement d’étiquette = changement de requête (pas de faux changements)', got.changes && got.changes.queryChanged === true);
  ok('Vélocité : le ticket hors étiquette ne compte plus', got.vel[ref.last] === ref.vel[ref.last] - ref.sp, `${ref.vel[ref.last]} → ${got.vel[ref.last]} (−${ref.sp})`);
  ok('Vélocité : demande le champ labels', log.filter(l => /^\/jira\/rest\/agile\/1\.0\/sprint\/\d+\/issue$/.test(l.p)).some(l => /labels/.test(new URLSearchParams(l.q).get('fields') || '')));
  ok('Sprints du board : celui d’une autre sous-équipe écarté, le sprint vide gardé', !got.board.includes(ref.x) && got.board.includes('Sprint 15'), JSON.stringify(got.board));
  ok('Lectures seulement, aucune écriture vers Jira', log.filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET') && !log.some(l => l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint'));

  // 4. Requête JQL saisie : l'étiquette s'y ajoute, ORDER BY gardé à la fin
  await p.fill('[data-j="jql"]', 'project = PAY AND type != Epic ORDER BY rank');
  ok('JQL + étiquette : requête restreinte, ordre gardé', await query() === 'Requête lue : (project = PAY AND type != Epic) AND labels = "ops" ORDER BY rank', await query());
  await p.fill('[data-j="jql"]', '');

  // 5. Étiquette retirée : tout le projet de nouveau, vélocité et sprints d'origine
  await p.fill('[data-j="label"]', '');
  ok('Étiquette vide : requête d’origine', await query() === 'Requête lue : project = "PAY" ORDER BY rank', await query());
  await sync();
  const back = await p.evaluate(() => ({ n: S.order.length, vel: S.sprintVel[fcHistory().slice(-1)[0].name], board: S.boardSprints.map(s => s.name) }));
  ok('Étiquette vide : tout le backlog, vélocité et sprints d’origine', back.n === ref.n && back.vel === ref.vel[ref.last] && back.board.includes(ref.x), JSON.stringify(back));

  // 6. Réglage propre à l'équipe, gardé au rechargement
  await p.fill('[data-j="label"]', 'ops'); await p.evaluate(() => flushSave());
  await p.reload(); await p.waitForFunction(() => typeof S !== 'undefined' && S.settings);
  ok('Étiquette enregistrée', await p.evaluate(() => S.settings.jira.label) === 'ops');

  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  console.log(R.join('\n')); const f = R.filter(x => x.startsWith('FAIL')).length; console.log(`\n${R.length - f}/${R.length} réussis`);
  await b.close(); process.exit(f ? 1 : 0);
})().catch(e => { console.log('CRASH', e); process.exit(1); });
