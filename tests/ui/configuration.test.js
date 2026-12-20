// Page Configuration (#250, #251) : engrenage du bandeau à gauche de « Synchroniser », menu latéral en trois groupes
// (Jira, Équipe, Ce poste), une section affichée à la fois, liens et recherche qui ouvrent la bonne section, aide unique.
const { chromium } = require('playwright');
const S = __dirname, ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const shown = () => p.$$eval('#view section.set-sec:not([hidden])', l => l.map(x => x.id));
  const cur = () => p.$$eval('#cfg-nav a[aria-current="true"]', l => l.map(a => a.dataset.to).join(','));
  const nav = id => p.click(`#cfg-nav [data-to="${id}"]`);
  const synced = async fn => { await fn(); await p.waitForFunction(() => !jiraBusy, null, { timeout: 15000 }); };

  // Arrivée sans backlog lu : Configuration, section Connexion
  await p.goto(URL0); await p.waitForSelector('#jira-cnx');
  ok('Démarrage sans backlog lu : Configuration ouverte sur la Connexion', JSON.stringify(await shown()) === '["jira-cnx"]' && await cur() === 'jira-cnx', JSON.stringify(await shown()));
  ok('Titre de la page « Configuration »', (await p.textContent('#view .page-head h2')).trim() === 'Configuration');
  const gear = await p.evaluate(() => { const g = $('#cfg-btn'); return { label: g.getAttribute('aria-label'), title: g.title, next: g.nextElementSibling && g.nextElementSibling.id,
    cur: g.getAttribute('aria-current'), svg: !!$('svg[aria-hidden="true"]', g), inNav: !!g.closest('nav.tabs') }; });
  ok('Engrenage : juste avant « Synchroniser », hors de la barre d’onglets, nommé et signalé comme page ouverte',
    gear.label === 'Configuration' && /Configuration/.test(gear.title) && gear.next === 'sync-btn' && gear.cur === 'page' && gear.svg && !gear.inNav, JSON.stringify(gear));
  ok('Barre d’onglets : plus d’entrée Jira ni Réglages', await p.locator('nav.tabs [data-tab="jira"], nav.tabs [data-tab="settings"], nav.tabs [data-group="config"]').count() === 0);

  // Connexion, puis « Étape suivante » vers le backlog à lire, où reste l'étiquette de l'équipe
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com'); await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  const cnx = await p.textContent('#jira-cnx');
  ok('Connexion : les deux écritures possibles nommées', cnx.includes('Envoyer vers Jira') && cnx.includes('Valider la séance'), cnx);
  ok('Connecté, backlog pas encore lu : lien « Étape suivante »', await p.locator('#jira-next a[data-to="jira-backlog"]').isVisible());
  await p.click('#jira-next a');
  ok('« Étape suivante » : section Backlog à lire, focus sur son titre', JSON.stringify(await shown()) === '["jira-backlog"]' && await p.evaluate(() => document.activeElement.id) === 'jira-backlog-h');
  ok('Backlog à lire : clé, JQL et étiquette de l’équipe', await p.locator('#jira-backlog [data-j="project"]').isVisible() && await p.locator('#jira-backlog [data-j="jql"]').isVisible() && await p.locator('#jira-backlog [data-j="label"]').isVisible());
  await nav('jira-fields'); await synced(() => p.click('#jira-fields [data-act="jira-fields"]'));
  ok('Après « Charger les champs », la section reste affichée', JSON.stringify(await shown()) === '["jira-fields"]');
  await nav('jira-backlog'); await p.fill('[data-j="project"]', 'PAY');
  await synced(() => p.click('#jira-backlog [data-act="jira-sync"]'));
  ok('Backlog lu', await p.evaluate(() => S.order.length) > 0);
  ok('Backlog lu : plus de lien « Étape suivante »', await p.locator('#jira-next').count() === 0);

  // Sections Jira mises au propre (#251)
  const ids = await p.$$eval('#cfg-nav ul[aria-labelledby="cfg-grp-jira"] a', l => l.map(a => a.dataset.to));
  ok('Groupe Jira : Connexion, Backlog à lire, Familles WSJF, Lecture automatique, Champs', JSON.stringify(ids) === '["jira-cnx","jira-backlog","jira-fam","jira-auto","jira-fields"]', JSON.stringify(ids));
  await nav('jira-fam');
  ok('Familles WSJF : hiérarchie détectée et choix par type', (await p.textContent('#jira-fam')).includes('Hiérarchie détectée') && await p.locator('#jira-fam [data-famtype]').count() >= 2);
  await nav('jira-auto');
  ok('« Lecture automatique » remplace « Synchronisation avec Jira »', (await p.textContent('#jira-auto h2')).trim() === 'Lecture automatique' && !(await p.textContent('#view')).includes('Synchronisation avec Jira'));
  const jiraTxt = await p.$$eval('#view section[id^="jira-"]', l => l.map(x => x.textContent).join(' '));
  ok('Sections Jira : « Synchroniser » n’est plus répété', !/Synchroniser/.test(jiraTxt) && (await p.textContent('#view .page-head')).includes('Synchroniser'));

  // Le menu latéral : une section à la fois, la dernière consultée retrouvée par l'engrenage
  await nav('set-sante-du-backlog');
  ok('Menu latéral : la section choisie seule affichée et signalée', JSON.stringify(await shown()) === '["set-sante-du-backlog"]' && await cur() === 'set-sante-du-backlog');
  await p.click('nav.tabs button[data-tab="home"]');
  ok('Autre onglet : l’engrenage n’est plus signalé', await p.locator('#cfg-btn[aria-current]').count() === 0 && !(await p.getAttribute('#cfg-btn', 'class')).includes('on'));
  await p.click('#cfg-btn');
  ok('Engrenage : retour sur la dernière section consultée', JSON.stringify(await shown()) === '["set-sante-du-backlog"]');

  // Liens existants : ils ouvrent la bonne section
  for (const [act, id] of [['fc-settings', 'fc-settings'], ['health-settings', 'set-sante-du-backlog'], ['pc-status', 'pc-panel']]) {
    await p.evaluate(() => go('home')); await p.evaluate(a => ACT[a](), act);
    ok(`Lien « ${act} » : section ${id}`, JSON.stringify(await shown()) === JSON.stringify([id]), JSON.stringify(await shown()));
  }
  await p.evaluate(() => go('settings'));
  ok('Ancien onglet Réglages : première section de l’équipe', JSON.stringify(await shown()) === '["set-roadmap-et-story-map"]');
  await p.evaluate(() => go('jira'));
  ok('Ancien onglet Jira : section Connexion', JSON.stringify(await shown()) === '["jira-cnx"]');

  // Recherche globale : chaque section est proposée
  await p.click('nav.tabs button[data-tab="home"]');
  await p.keyboard.press('Control+k'); await p.waitForSelector('#pal-q'); await p.fill('#pal-q', 'lecture automatique');
  await p.locator('#pal-list [role="option"]', { hasText: 'Lecture automatique' }).first().click();
  ok('Recherche « lecture automatique » : section ouverte', JSON.stringify(await shown()) === '["jira-auto"]');

  // Une seule aide pour la page
  ok('Une seule aide « Comment ça marche ? »', await p.locator('#view .disc-help-btn').count() === 1 && await p.getAttribute('#view .disc-help-btn', 'data-act') === 'cfg-help');
  await p.click('#view [data-act="cfg-help"]'); await p.waitForSelector('#modal-root .disc-help-root');
  const tabs = await p.$$eval('#modal-root .disc-help-root [role="tab"]', l => l.map(t => t.textContent.trim()));
  ok('Aide : rubriques Jira et réglages réunies', tabs.includes('Se connecter') && tabs.includes('Ce que Prism écrit') && tabs.includes('Ce poste') && tabs.includes('Vos données'), JSON.stringify(tabs));
  await p.keyboard.press('Escape');

  // Pilotage : statuts de départ alignés sur la grille (pas de cadre décalé)
  await nav('pilot-settings');
  const fs = await p.$eval('#pilot-settings .pil-fs', f => { const c = getComputedStyle(f); return c.borderTopWidth + ' ' + c.paddingLeft; });
  ok('Pilotage : statuts de départ sans cadre ni retrait', fs === '0px 0px', fs);

  // Équipe Kanban : ni « sprint » dans le menu ni dans la connexion
  await p.evaluate(() => { S.jmode = { ...(S.jmode || {}), mode: 'kanban', from: 'board' }; render(); });
  await nav('jira-cnx');
  ok('Kanban : aucun « sprint » dans le menu ni la connexion', !/sprint/i.test(await p.textContent('#cfg-nav')) && !/sprint/i.test(await p.textContent('#jira-cnx')));

  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
