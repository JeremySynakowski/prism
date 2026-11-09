// Inspection de l'interface (développement uniquement, utilisé par l'agent ui-ux-prism) : ouvre Prism contre le faux
// serveur avec des données de démonstration (variante « sprint »), photographie chaque onglet et chaque panneau du
// tiroir, en clair et en sombre (et en largeur de portable avec --portable ; Prism ne vise pas le téléphone), et signale les erreurs JavaScript et les
// débordements horizontaux. Captures dans tests/ui/captures/inspection/. Aucun test : rien n'échoue.
// Usage (par inspecter.sh) : node inspecter.js [onglet…] [--portable] [--clair] [--sombre] [--style=essai.css]
// --style : feuille de style ajoutée à la page le temps des captures, pour montrer une proposition sans modifier le projet.
const { chromium } = require('playwright');
const fs = require('fs');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, OUT = __dirname + '/captures/inspection';
const args = process.argv.slice(2), flag = f => args.includes(f);
const TABS = ['home', 'wsjf', 'roadmap', 'releases', 'storymap', 'invest', 'planning', 'suivi', 'review', 'discovery', 'interviews', 'experiences', 'refinement', 'docs', 'jira', 'settings'];
const PANELS = { sante: 'openHealth()', sprint: 'openSprint()', changements: 'openChanges()' };
const wanted = args.filter(a => !a.startsWith('--'));
const tabs = wanted.length ? TABS.filter(t => wanted.includes(t)) : TABS, panels = wanted.length ? Object.keys(PANELS).filter(k => wanted.includes(k)) : Object.keys(PANELS);
const themes = flag('--clair') ? ['light'] : flag('--sombre') ? ['dark'] : ['light', 'dark'];
const style = (args.find(a => a.startsWith('--style=')) || '').slice(8);
const sizes = [['bureau', 1440, 1000], ...(flag('--portable') ? [['portable', 1366, 768]] : [])];
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });

(async () => {
  await fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: 'sprint' }), headers: { 'Content-Type': 'application/json' } });
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  const errors = [], notes = [];
  p.on('pageerror', e => errors.push('pageerror : ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console : ' + m.text()); });
  p.on('dialog', d => d.dismiss());

  // Connexion au faux Jira, champs, lecture du backlog
  await p.goto(ORIGIN + '/'); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com'); await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length > 0, null, { timeout: 15000 });

  // Données de démonstration saisies dans Prism : notes WSJF, jalons, release, fiches de cadrage, changements
  await p.evaluate(() => {
    const t = todayS(), big = ordered().filter(i => !i.subtask && famOf(i) === 'big');
    big.forEach((i, n) => Object.assign(LV(i.key), { bv: [8, 13, 5, 3, 20, 8][n % 6], tc: [5, 8, 3, 2, 13, 1][n % 6], rr: [3, 2, 1, 5, 8, 2][n % 6], jd: [5, 8, 3, 13, 8, 2][n % 6] }));
    S.milestones.push({ id: 'ms-a', date: addDays(t, 12), label: 'PI Planning 4', kind: 'PI Planning' }, { id: 'ms-b', date: addDays(t, 3), label: 'MEP v2.3', kind: 'Release' });
    S.slices.push({ id: 'r1', name: 'MVP paiement', date: addDays(t, 20) });
    if (big[0]) LV(big[0].key).release = 'r1';
    // Releases livrées (section « Livrées (n) » de l'onglet Releases, story map) : leurs Epics / Features et stories sont terminées
    S.slices.unshift({ id: 'r-pilote', name: 'Pilote', date: addDays(t, -50), delivered: addDays(t, -45) }, { id: 'r-beta', name: 'Bêta', date: addDays(t, -22), delivered: addDays(t, -20) });
    const fin = new Set([big[1], big[2]].filter(Boolean).map(i => i.key));
    for (let n = 0; n < 3; n++) Object.values(S.issues).forEach(i => { if (fin.has(i.parent)) fin.add(i.key); });
    fin.forEach(k => { S.issues[k].cat = 'done'; });
    if (big[1]) LV(big[1].key).release = 'r-pilote';
    if (big[2]) LV(big[2].key).release = 'r-beta';
    S.discovery = [
      { id: 'f1', title: 'Relance des paniers abandonnés', status: 'valid', jiraKey: '', analysisKey: '' },
      { id: 'f2', title: 'Paiement fractionné', status: 'test', jiraKey: 'PAY-10', analysisKey: '' },
      { id: 'f3', title: 'Carte cadeau', status: 'explore', jiraKey: '', analysisKey: '' }];
    S.changes = { at: Date.now(), since: Date.now() - 3600000, added: ['PAY-100'], done: [], changed: [{ key: 'PAY-101', what: [{ f: 'status', from: 'À faire', to: 'En cours' }] }], removed: [] };
    // Liste « À faire » de l'Accueil : une tâche en retard, une du jour, une de la semaine, une faite
    S.todo.items.push({ id: 'td1', text: 'Relancer Julie sur les maquettes du paiement fractionné', due: addDays(t, -2), week: false, key: 'PAY-10', done: '', created: addDays(t, -6) },
      { id: 'td2', text: 'Préparer la démo pour le comité produit', due: t, week: false, key: '', done: '', created: t },
      { id: 'td3', text: 'Relire les critères d’acceptation du paiement QR code', due: addDays(t, 6 - (new Date(t + 'T12:00:00').getDay() + 6) % 7), week: true, key: '', done: '', created: t },
      { id: 'td4', text: 'Envoyer le compte rendu de la review', due: addDays(t, -1), week: false, key: '', done: addDays(t, -1), created: addDays(t, -3) });
    save(); go('home');
  });

  const clean = async () => { await p.evaluate(() => { $$('#toast > *').forEach(e => e.remove()); }); if (style) await p.addStyleTag({ path: style }); };
  const overflow = async name => {
    const w = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    if (w[0] > w[1] + 1) notes.push(`${name} : débordement horizontal (${w[0]} px pour ${w[1]} px)`);
  };
  let n = 0;
  for (const [size, width, height] of sizes) {
    await p.setViewportSize({ width, height });
    for (const theme of themes) {
      await p.emulateMedia({ colorScheme: theme });
      const suffix = `${size}-${theme === 'dark' ? 'sombre' : 'clair'}`;
      for (const t of tabs) {
        await p.evaluate(x => { drawerKey = null; renderDrawer(); go(x); }, t); await p.waitForTimeout(250); await clean();
        await p.screenshot({ path: `${OUT}/${t}-${suffix}.png`, fullPage: true }); n++;
        await overflow(`${t} (${suffix})`);
      }
      for (const k of panels) {
        await p.evaluate(x => { go('home'); eval(x); }, PANELS[k]); await p.waitForTimeout(250); await clean();
        await p.screenshot({ path: `${OUT}/panneau-${k}-${suffix}.png` }); n++;
      }
    }
  }
  await b.close();
  console.log(`${n} captures dans ${OUT}`);
  [...new Set(notes)].forEach(x => console.log('⚠ ' + x));
  [...new Set(errors)].forEach(x => console.log('✗ ' + x));
  if (!notes.length && !errors.length) console.log('Aucune erreur JavaScript, aucun débordement horizontal.');
})().catch(e => { console.error(e); process.exit(1); });
