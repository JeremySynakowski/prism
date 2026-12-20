// Story map : une Feature terminée (statut Jira, ou toutes ses stories terminées) sort de la grille ; en 2 niveaux, une
// Epic terminée. Elle est rangée dans un bandeau vert, au-dessus, à la ligne de sa release (rattachée à elle ou à son Epic,
// sinon celle de la plupart de ses stories, sinon « Sans release ») : seules les Epics / Features terminées y figurent,
// avec leurs stories dessous, le nom cliquable. Aucune donnée modifiée, aucune écriture vers Jira.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/smterminee', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const mock = v => fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: v }), headers: { 'Content-Type': 'application/json' } });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await mock('prevision');
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const cards = () => p.$$eval('.sm [data-story]', l => l.map(e => e.dataset.story));
  const heads = () => p.$$eval('.sm thead button[data-act="open"]', l => l.map(e => e.dataset.key));

  // 1. Connexion, lecture du backlog (SAFe : Epics PAY-1 → PAY-3, Features PAY-10 → PAY-16)
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const [, r2, r3] = await p.evaluate(() => S.slices.map(s => s.id));
  const kids = k => p.evaluate(k => Object.values(S.issues).filter(i => i.parent === k && !i.subtask).map(i => i.key).sort(), k);
  const s11 = await kids('PAY-11'), s13 = await kids('PAY-13'), s12 = await kids('PAY-12');
  await p.evaluate(() => { S.settings.storymap.showDone = true; S.settings.storymap.levels = 3; save(); render(); });
  await tab('storymap');
  ok('Avant : Features PAY-11 et PAY-13 dans la grille', (await heads()).includes('PAY-11') && (await heads()).includes('PAY-13') && s11.every(async k => (await cards()).includes(k)));
  const before = await p.evaluate(() => JSON.stringify({ slices: S.slices, local: S.local }));

  // 2. PAY-11 : toutes ses stories terminées, rattachée à Release 2 ; PAY-13 : statut terminé, sans release, ses stories dans Release 3
  await p.evaluate(([s11, s13, r2, r3]) => {
    s11.forEach(k => { S.issues[k].cat = 'done'; }); L('PAY-11').release = r2;
    S.issues['PAY-13'].cat = 'done'; s13.forEach(k => { L(k).slice = r3; }); L(s13[0]).slice = r2;
    jiraDirty = true; save(); render();
  }, [s11, s13, r2, r3]);
  const after = await p.evaluate(() => JSON.stringify({ slices: S.slices, local: S.local }));
  ok('Features terminées : hors de la grille (colonne et stories)', !(await heads()).includes('PAY-11') && !(await heads()).includes('PAY-13')
    && !(await cards()).some(k => s11.includes(k) || s13.includes(k)), JSON.stringify(await heads()));
  ok('Feature pas terminée : toujours dans la grille', (await heads()).includes('PAY-12') && s12.every(k => true) && (await cards()).includes(s12[0]));
  ok('Epic de la Feature terminée toujours en tête de ses autres Features', (await heads()).includes('PAY-1') && (await heads()).includes('PAY-2'));
  const b2 = p.locator(`.sm-fin-rel[data-smfin="${r2}"]`), b3 = p.locator(`.sm-fin-rel[data-smfin="${r3}"]`);
  const sum2 = (await b2.locator('summary').textContent()).replace(/\s+/g, ' ').trim();
  ok('Ligne de Release 2 : la Feature rattachée, repliée, en vert', await b2.count() === 1 && !(await b2.evaluate(e => e.open)) && sum2.startsWith('Release 2')
    && sum2.includes('1 Feature terminée') && sum2.includes(`${s11.length} stories`) && !!await b2.locator('summary svg.ico').count(), sum2);
  ok('Ligne de Release 3 : la Feature dont la plupart des stories y sont', await b3.count() === 1 && await b3.locator('[data-smitem]').evaluateAll(l => l.map(e => e.dataset.smitem).join()) === 'PAY-13');
  ok('Seules les Epics / Features terminées dans la ligne', await b2.locator('[data-smitem]').evaluateAll(l => l.map(e => e.dataset.smitem).join()) === 'PAY-11'
    && await p.locator('.sm-fin-rel [data-smitem="PAY-12"], .sm-fin-rel [data-smitem="PAY-1"]').count() === 0);
  ok('Bandeaux au-dessus de la grille', await p.locator('.sm .sm-fin-rel, .sm-scroll .sm-fin-rel').count() === 0);
  await b2.locator('summary').click();
  const list = await b2.locator('[data-smkey]').evaluateAll(l => l.map(e => e.dataset.smkey).sort());
  ok('Déplié : ses stories dessous, sans glisser-déposer', JSON.stringify(list) === JSON.stringify(s11) && await b2.locator('[draggable], [data-story], [data-cell]').count() === 0, JSON.stringify(list));
  await p.screenshot({ path: SHOT + '/01-feature-terminee.png' });
  await b2.locator('[data-smitem="PAY-11"] > .sm-done-item [data-act="open"][data-key="PAY-11"]').click();
  ok('Nom de la Feature cliquable : ouvre son détail', await p.locator('.drawer').isVisible() && (await p.locator('.drawer').textContent()).includes('PAY-11'));
  await p.click('.drawer header [data-act="close-drawer"]');
  ok('Données inchangées par l’affichage', await p.evaluate(() => JSON.stringify({ slices: S.slices, local: S.local })) === after && after !== before);

  // 3. Export : bandeau présent, sans lien interactif
  const html = await p.evaluate(() => storymapExport());
  ok('Export : ligne de la Feature terminée', html.includes(`data-smfin="${r2}"`) && html.includes('PAY-11') && !html.includes('data-act="open"'));

  // 4. 2 niveaux : une Epic terminée sort de la grille ; sans release ni tranche : « Sans release »
  await p.evaluate(() => {
    const all = new Set(['PAY-3']); Object.values(S.issues).forEach(i => { if (all.has(i.parent)) all.add(i.key); });
    all.forEach(k => { if (k !== 'PAY-3') { S.issues[k].cat = 'done'; delete L(k).slice; } });
    S.settings.storymap.levels = 2; jiraDirty = true; save(); render();
  });
  const none = p.locator('.sm-fin-rel[data-smfin=""]');
  ok('2 niveaux : Epic terminée hors de la grille, dans « Sans release »', !(await heads()).includes('PAY-3') && (await heads()).includes('PAY-1')
    && await none.count() === 1 && (await none.locator('summary').textContent()).includes('Sans release') && await none.locator('[data-smitem="PAY-3"]').count() === 1);
  ok('2 niveaux : l’Epic avec une Feature terminée reste (Epic pas terminée)', (await heads()).includes('PAY-2'));
  await p.screenshot({ path: SHOT + '/02-epic-terminee.png' });

  // 5. Lecture seule
  const log = (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint');
  ok('Aucune écriture vers Jira', log.length > 0 && log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
