// Tableau Jira de l'équipe : deux espaces Jira qui se ressemblent (même nom de tableau, même clé apparente). Le tableau choisi
// donne le périmètre lu (son filtre Jira : « filter = N »), le mode de travail et les sprints. Lectures GET seulement.
const { chromium } = require('playwright');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const post = (u, d) => fetch(ORIGIN + u, { method: 'POST', body: JSON.stringify(d), headers: { 'Content-Type': 'application/json' } });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await post('/__test/jira', { variant: 'deux-tableaux' });
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const sync = async () => { await p.evaluate(() => jiraSync()); await p.waitForFunction(() => !jiraBusy, null, { timeout: 15000 }); };
  const query = async () => (await p.textContent('#jira-query')).replace(/\s+/g, ' ').trim();
  const backlog = () => '#cfg-nav [data-to="jira-backlog"]';

  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click(backlog()); await p.fill('[data-j="project"]', 'PAY');

  // 1. Référence : tout le projet, les deux tableaux donnent le mode (Scrum l'emporte)
  await sync();
  const ref = await p.evaluate(() => ({ n: S.order.length, mode: S.jmode.mode, sprints: S.boardSprints.length }));
  ok('Sans tableau : tout le projet, mode Scrum', ref.n > 10 && ref.mode === 'scrum', JSON.stringify(ref));

  // 2. Liste des tableaux : les deux homonymes se distinguent par leur espace Jira
  await p.click(backlog()); await p.click('[data-act="jira-boards"]');
  await p.waitForSelector('#toast :text("2 tableaux trouvés")');
  const opts = await p.$$eval('[data-jboard] option', o => o.map(x => x.textContent.trim()));
  ok('Deux tableaux proposés, avec leur espace', opts.length === 3 && opts.some(t => /Paiement bis \(PAY\)/.test(t) && /id 10001/.test(t) && /Kanban/.test(t)) && opts.some(t => /Paiement \(PAY\)/.test(t)), JSON.stringify(opts));
  const boardReq = (await readLog()).filter(l => l.p === '/jira/rest/agile/1.0/board').slice(-1)[0];
  ok('Tableaux lus pour le projet indiqué', boardReq && new URLSearchParams(boardReq.q).get('projectKeyOrId') === 'PAY', JSON.stringify(boardReq));

  // 3. Choix du second tableau : son filtre est lu, la requête lue l'utilise (étiquette en plus)
  await p.selectOption('[data-jboard]', '2');
  await p.waitForFunction(() => S.settings.jira.boardFilter === 102);
  await p.click(backlog());
  ok('Requête lue = filtre du tableau', (await query()).startsWith('Requête lue : filter = 102 ORDER BY rank (filtre du tableau Tableau PAY (Paiement bis'), await query());
  await p.fill('[data-j="label"]', 'ops');
  ok('Filtre du tableau + étiquette', (await query()).startsWith('Requête lue : filter = 102 AND labels = "ops" ORDER BY rank'), await query());
  await p.fill('[data-j="label"]', '');

  const before = (await readLog()).length;
  await sync();
  const log = (await readLog()).slice(before), jqls = log.filter(l => l.p === '/jira/rest/api/3/search/jql').map(l => new URLSearchParams(l.q).get('jql'));
  ok('Le backlog est lu par le filtre du tableau', jqls[0] === 'filter = 102 ORDER BY rank', jqls[0]);
  ok('Le filtre est relu à la lecture', log.some(l => l.p === '/jira/rest/agile/1.0/board/2/configuration'));
  ok('Seules des lectures (GET)', log.every(l => !l.m || l.m === 'GET'), JSON.stringify(log.filter(l => l.m && l.m !== 'GET')));
  const st = await p.evaluate(() => ({ keys: S.order, mode: S.jmode.mode, odd: S.order.filter(k => !Object.values(S.issues).some(i => i.parent === k)).every(k => +k.split('-')[1] % 2 === 1) }));
  ok('Seuls les tickets du tableau (et leurs parents)', st.keys.length < ref.n && st.odd, `${st.keys.length} / ${ref.n}`);
  ok('Mode donné par le tableau choisi (Kanban)', st.mode === 'kanban', st.mode);
  ok('Mode : seul le tableau choisi est lu', log.some(l => l.p === '/jira/rest/agile/1.0/board/2') && !log.some(l => l.p === '/jira/rest/agile/1.0/board'));

  // 4. Une requête JQL saisie l'emporte sur le filtre ; le tableau reste nommé
  await p.click(backlog()); await p.fill('[data-j="jql"]', 'project = "PAY" ORDER BY rank');
  ok('JQL saisie prioritaire, avec mention du tableau', /^Requête lue : project = "PAY" ORDER BY rank La requête JQL saisie l’emporte sur le filtre du tableau/.test(await query()), await query());
  await p.fill('[data-j="jql"]', '');

  // 5. Tableau devenu illisible : rien n'est lu, message clair
  await p.evaluate(() => { S.settings.jira.board = 9; S.settings.jira.boardName = 'Tableau disparu'; save(); });
  const n0 = (await readLog()).filter(l => l.p === '/jira/rest/api/3/search/jql').length;
  await p.evaluate(() => jiraSync());
  await p.waitForSelector('#toast :text("Tableau Jira « Tableau disparu » illisible")');
  ok('Tableau illisible : aucune lecture du backlog', (await readLog()).filter(l => l.p === '/jira/rest/api/3/search/jql').length === n0);

  // 6. Aucun tableau : retour au projet entier ; réglage propre à l'équipe, gardé au rechargement
  await p.click(backlog()); await p.selectOption('[data-jboard]', '');
  await p.waitForFunction(() => S.settings.jira.board === 0);
  ok('Sans tableau : requête du projet', await query() === 'Requête lue : project = "PAY" ORDER BY rank', await query());
  await sync();
  ok('Sans tableau : tout le backlog et le mode Scrum', await p.evaluate(n => S.order.length === n && S.jmode.mode === 'scrum', ref.n));
  await p.click(backlog()); await p.selectOption('[data-jboard]', '1'); await p.waitForFunction(() => S.settings.jira.boardFilter === 101);
  await p.evaluate(() => flushSave()); await p.reload(); await p.waitForFunction(() => typeof S !== 'undefined' && S.settings);
  ok('Tableau enregistré', await p.evaluate(() => S.settings.jira.board === 1 && S.settings.jira.boardFilter === 101 && /Paiement \(PAY\)/.test(S.settings.jira.boardName)));

  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  console.log(R.join('\n')); const f = R.filter(x => x.startsWith('FAIL')).length; console.log(`\n${R.length - f}/${R.length} réussis`);
  await b.close(); process.exit(f ? 1 : 0);
})().catch(e => { console.log('CRASH', e); process.exit(1); });
