// Libellé du ticket de niveau 1 (juste au-dessus des Stories) dans la Discovery et le découpage INVEST :
// « Feature » en SAFe et avant toute lecture du backlog, « Epic » dans un Jira à deux niveaux (Epic → Story).
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/libelle', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const txt = sel => p.textContent(sel);
  // Textes de la Discovery et du découpage INVEST qui désignent le ticket de niveau 1
  const labels = async () => {
    await tab('discovery');
    const intro = await txt('#view .panel .sub'), label = await txt('label[for="disc-jiraKey"]'), help = await txt('.disc-edit'), copyTip = await p.getAttribute('[data-act="disc-copy"]', 'title');
    const head = await p.evaluate(() => discHead(S.discovery[0])), miss = await p.evaluate(() => discMissing(S.discovery[0]).join(', '));
    await tab('invest');
    const h2 = await txt('#view h2'), h3 = await txt('#view .iv-grid h3'), ph = await p.getAttribute('[data-iv="input"]', 'placeholder');
    const warn = await p.evaluate(() => jiraCsvExport([], {}).warnings.join(' '));
    return { intro, label, help, copyTip, head, miss, h2, h3, ph, warn };
  };
  const all = (l, w) => [
    ['intro Discovery', l.intro.includes(`préparez le ticket ${w} de Jira`)], ['clé Jira', l.label.trim() === `Clé Jira du ticket ${w}`],
    ['contexte et clé Jira', l.help.includes(`Ces rubriques forment la description du ticket ${w}`) && l.help.includes(`à coller dans un nouveau ticket ${w} (Prism ne le crée pas)`)],
    ['info-bulle « Copier pour Jira »', l.copyTip.includes(`description de ticket ${w}`)], ['texte envoyé au découpage', l.head.startsWith(`${w} : Paiement fractionné`)],
    ['ce qui manque', l.miss.includes(`clé Jira du ticket ${w}`)], ['titre du découpage', l.h2.trim() === `Découpage INVEST d’un ticket ${w}`],
    ['panneau du découpage', l.h3.includes(`${w} à découper`)], ['aide de saisie', l.ph.includes(`décrivez votre ${w} ici`)],
    ['aperçu CSV', l.warn.includes(`Pas de ticket ${w} dans Jira`)],
  ].filter(([, c]) => !c).map(([n]) => n);

  // 1. Avant toute lecture du backlog : « Feature », le comportement d'avant
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await tab('discovery');
  await p.locator('[data-act="disc-new"]').first().click();
  await p.fill('[data-disc="title"]', 'Paiement fractionné');
  await p.evaluate(() => { const d = $('#disc-ctx'); if (d) d.open = true; }); await p.fill('[data-disc="problem"]', 'Les clients abandonnent leur panier');
  ok('Backlog pas encore lu : lvl1Label() vaut « Feature »', await p.evaluate(() => Object.keys(S.issues).length === 0 && lvl1Label() === 'Feature'));
  let l = await labels(), bad = all(l, 'Feature');
  ok('Backlog pas encore lu : « Feature » partout (Discovery et découpage INVEST)', !bad.length, bad.join(', '));
  ok('Aucun « une Feature » genré restant dans la Discovery', !l.intro.includes('une Feature') && !l.help.includes('une Feature'));

  // 2. Backlog SAFe du faux serveur (Epic niv. 2 → Feature niv. 1 → Story) : « Feature »
  await tab('jira');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  ok('Hiérarchie SAFe : Epic au niveau 2, Feature au niveau 1', await p.evaluate(() => JSON.stringify(typesPresent().filter(t => t.level >= 1)) === '[{"name":"Epic","level":2},{"name":"Feature","level":1}]'));
  ok('Hiérarchie SAFe : lvl1Label() vaut « Feature »', await p.evaluate(() => lvl1Label()) === 'Feature');
  l = await labels(); bad = all(l, 'Feature');
  ok('Hiérarchie SAFe : « Feature » partout', !bad.length, bad.join(', '));

  // 3. Jira à deux niveaux (Epic niv. 1 → Story) : « Epic »
  const inject = types => p.evaluate(types => {
    const model = Object.values(S.issues).find(i => i.type === 'Story');
    const issues = {}, order = [];
    types.forEach(([type, level], n) => { const key = 'TWO-' + (n + 1); issues[key] = Object.assign({}, model, { key, id: String(20000 + n), type, level, subtask: false, summary: `${type} ${n + 1}`, parent: '' }); order.push(key); });
    S.issues = issues; S.order = order; jiraDirty = true; render();
  }, types);
  await inject([['Epic', 1], ['Epic', 1], ['Story', 0], ['Story', 0], ['Bug', 0], ['Sous-tâche', -1]]);
  ok('Deux niveaux : lvl1Label() vaut « Epic »', await p.evaluate(() => lvl1Label()) === 'Epic');
  l = await labels(); bad = all(l, 'Epic');
  ok('Deux niveaux : « Epic » partout (Discovery et découpage INVEST)', !bad.length, bad.join(', '));
  ok('Deux niveaux : plus aucun « Feature » dans les textes visés', !Object.values(l).some(v => /feature/i.test(v)), JSON.stringify(Object.values(l).filter(v => /feature/i.test(v))).slice(0, 200));
  await tab('discovery');
  await p.click('.disc-cut-btn'); await p.waitForSelector('[data-iv="input"]');
  ok('Deux niveaux : la fiche part au découpage sous « Epic : »', (await p.inputValue('[data-iv="input"]')).startsWith('Epic : Paiement fractionné'));
  await tab('discovery');
  await p.screenshot({ path: SHOT + '/discovery-epic.png', fullPage: true });

  // 4. Plusieurs types au niveau 1 : le plus fréquent ; nom venu de Jira échappé
  await inject([['Epic', 1], ['<i>Capacité</i>', 1], ['<i>Capacité</i>', 1], ['Story', 0]]);
  ok('Plusieurs types au niveau 1 : le plus fréquent', await p.evaluate(() => lvl1Label()) === '<i>Capacité</i>');
  await tab('invest');
  const h2Html = await p.innerHTML('#view h2');
  ok('Libellé venu de Jira échappé dans le HTML', h2Html.includes('&lt;i&gt;Capacité&lt;/i&gt;') && !(await p.locator('#view h2 i').count()), h2Html);
  await inject([['Story', 0], ['Bug', 0]]);
  ok('Aucun type au niveau 1 : « Feature »', await p.evaluate(() => lvl1Label()) === 'Feature');

  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
