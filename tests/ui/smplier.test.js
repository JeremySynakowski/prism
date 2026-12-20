// Story map : une release se plie et se déplie d'un clic sur son nom. Pliée, elle ne garde que son en-tête (nom, total) ;
// le réglage est mémorisé (S.settings.storymap.folded) et survit au rechargement. L'export et l'impression montrent tout.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/smplier', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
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
  const laneNames = () => p.$$eval('.sm .lane-name', l => l.map(e => e.textContent.trim()));

  // 1. Connexion, lecture du backlog, deux stories posées dans MVP
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const mvp = await p.evaluate(() => S.slices[0].id);
  const [a, c] = await p.evaluate(mvp => {
    S.settings.storymap.showDone = true;
    const ks = ordered().filter(i => !i.subtask && i.level <= 0).map(i => i.key).slice(0, 2);
    ks.forEach(k => { L(k).slice = mvp; }); save(); render(); return ks;
  }, mvp);
  await tab('storymap');
  const fold = p.locator(`.sm [data-act="sm-fold"][data-fold="${mvp}"]`);
  ok('Release dépliée par défaut', await fold.getAttribute('aria-expanded') === 'true' && (await cards()).includes(a) && (await cards()).includes(c));

  // 2. Pliage d'un clic sur le nom
  await fold.click();
  const lane = p.locator('tbody.sm-lane', { has: p.locator(`[data-fold="${mvp}"]`) });
  ok('Release pliée : ses cartes sont masquées', !(await cards()).includes(a) && !(await cards()).includes(c) && await lane.locator('td.cell').count() === 0);
  ok('Release pliée : en-tête conservé avec son total', (await laneNames()).includes('MVP') && /2 stories.*pliée/.test(await lane.locator('.lane-meta').textContent())
    && await fold.getAttribute('aria-expanded') === 'false');
  ok('Les autres releases restent dépliées', await p.locator(`.sm td.cell[data-lane=""]`).count() > 0);
  ok('Réglage mémorisé', JSON.stringify(await p.evaluate(() => S.settings.storymap.folded)) === JSON.stringify([mvp]));
  await p.screenshot({ path: SHOT + '/01-pliee.png' });

  // 3. Export : toutes les releases, avec leurs cartes
  const html = await p.evaluate(() => storymapExport());
  ok('Export : la release pliée y est complète', html.includes(a) && html.includes(c) && !html.includes('data-act="sm-fold"') && !html.includes('class="sm-lane sm-lane-folded') && !html.includes(' sm-lane-folded"'));

  // 4. Rechargement : la release reste pliée
  await p.evaluate(() => flushSave()); await p.reload();
  await tab('storymap');
  ok('Après rechargement : toujours pliée', !(await cards()).includes(a) && await p.locator(`.sm [data-fold="${mvp}"]`).getAttribute('aria-expanded') === 'false');

  // 5. Dépliage
  await p.locator(`.sm [data-fold="${mvp}"]`).click();
  ok('Release dépliée de nouveau', (await cards()).includes(a) && (await cards()).includes(c) && JSON.stringify(await p.evaluate(() => S.settings.storymap.folded)) === '[]');

  // 6. Le backlog (« À découper ») se plie aussi ; une release supprimée sort de la liste
  await p.locator('.sm [data-fold=""]').click();
  ok('Backlog plié', await p.locator('.sm td.cell[data-lane=""]').count() === 0 && JSON.stringify(await p.evaluate(() => S.settings.storymap.folded)) === '[""]');
  ok('Release disparue retirée au prochain pliage', await p.evaluate(() => { S.settings.storymap.folded = ['', 'disparue']; smToggleFold(S.slices[0].id); return S.settings.storymap.folded.join('|'); }) === `|${mvp}`);

  // 7. Lecture seule
  const log = (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint');
  ok('Aucune écriture vers Jira', log.length > 0 && log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
