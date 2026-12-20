// Ergonomie transverse : notifications (toasts), bandeau du haut, en-têtes et aide de l'onglet WSJF, accueil.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/ergonomie', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const toasts = () => p.$$eval('#toast > div', l => l.map(d => ({ msg: d.querySelector('.toast-msg') ? d.querySelector('.toast-msg').textContent : d.textContent, cls: d.className })));
  const clearToasts = () => p.evaluate(() => { $('#toast').innerHTML = ''; });
  const synced = async fn => { await fn(); await p.waitForFunction(() => !jiraBusy, null, { timeout: 15000 }); };

  // Connexion et lecture du backlog du faux serveur
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await tab('jira');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY');
  await synced(() => p.locator('.panel [data-act="jira-sync"]').click());
  ok('Backlog lu', await p.evaluate(() => S.order.length) === 49);

  // Rangement des menus par cadence du PO (Discovery, Backlog, Roadmap & releases, Sprint, Configuration), un seul réglage de lecture de Jira (onglet Jira)
  const grp = g => p.$$eval(`nav.tabs .tab-group[data-group="${g}"] button[data-tab]`, l => l.map(x => x.dataset.tab).join(','));
  ok('Menu « Discovery » : fiches, entretiens, opportunités, expériences', await grp('discovery') === 'discovery,interviews,opportunities,experiences', await grp('discovery'));
  ok('Menu « Backlog » : Préparation, WSJF, INVEST, Refinement', await grp('backlog') === 'prep,wsjf,invest,refinement', await grp('backlog'));
  ok('Menu « Roadmap & releases » : Roadmap, Releases, Story map', await grp('roadmap') === 'roadmap,releases,storymap', await grp('roadmap'));
  ok('Plus de menu « Configuration » : l’engrenage du bandeau le remplace', await p.locator('nav.tabs .tab-group[data-group="config"]').count() === 0 && await p.locator('header #cfg-btn').count() === 1);
  ok('Bandeau : Accueil, quatre menus, Pilotage et Documents, dans l’ordre', JSON.stringify(await p.$$eval('nav.tabs > button, nav.tabs > .tab-group', l => l.map(x => x.matches('button') ? x.dataset.tab : x.dataset.group)))
    === '["home","discovery","backlog","roadmap","sprint","pilot","docs"]');
  ok('Titres de menu : Discovery, Backlog, Roadmap & releases, Sprint', JSON.stringify(await p.$$eval('nav.tabs .tab-group-btn', l => l.map(b => { const c = b.cloneNode(true); c.querySelector('.cur').remove(); return c.textContent.trim(); })))
    === '["Discovery","Backlog","Roadmap & releases","Sprint"]');
  ok('Chaque onglet du menu a un libellé court distinct du titre du menu', await p.$$eval('nav.tabs .tab-menu button[data-tab]', l => l.every(b => b.dataset.short && (() => { const c = b.closest('.tab-group').querySelector('.tab-group-btn').cloneNode(true); c.querySelector('.cur').remove(); return b.dataset.short !== c.textContent.trim(); })())));
  // Portable (1366 px), titre de menu le plus long : l'état de Jira reste lisible, bandeau sur une ligne
  await p.setViewportSize({ width: 1366, height: 768 }); await tab('storymap');
  const fit = await p.evaluate(() => { const s = document.querySelector('#sync-short'), h = document.querySelector('header.top'), n = document.querySelector('nav.tabs');
    return { cut: s.scrollWidth > s.clientWidth + 1, h: h.getBoundingClientRect().height, title: document.querySelector('.tab-group.on .tab-group-btn').textContent.replace(/\s+/g, ' ').trim() }; });
  ok('1366 px : titre de menu réduit, état de Jira non tronqué, bandeau sur une ligne', !fit.cut && fit.h < 70 && fit.title.includes('Story map'), JSON.stringify(fit));
  await p.setViewportSize({ width: 1500, height: 1000 }); await tab('jira');
  // Clavier : Tab atteint le titre de chaque menu, Entrée l'ouvre, Échap le referme
  await p.focus('nav.tabs .tab-group[data-group="roadmap"] .tab-group-btn'); await p.keyboard.press('Enter');
  ok('Clavier : Entrée ouvre le menu « Roadmap & releases »', await p.locator('nav.tabs .tab-group[data-group="roadmap"] .tab-menu').isVisible());
  ok('Clavier : le focus va à la première entrée du menu (parcours aux flèches : a11y.test.js)', await p.evaluate(() => document.activeElement.dataset.tab) === 'roadmap');
  await p.keyboard.press('Escape'); await p.mouse.move(5, 600);
  ok('Clavier : Échap referme le menu', !(await p.locator('nav.tabs .tab-group[data-group="roadmap"] .tab-menu').isVisible()));
  // Titres de menu sans flèche : le menu s'annonce par aria-haspopup et par le titre éclairé au survol, menu ouvert
  const ttl = await p.$$eval('nav.tabs .tab-group-btn', l => l.map(b => ({ svg: b.querySelectorAll('svg').length, pop: b.getAttribute('aria-haspopup'), exp: b.getAttribute('aria-expanded'), txt: /[▾▼⌄›>]/.test(b.textContent) })));
  ok('Titres de menu : ni flèche ni glyphe, aria-haspopup et aria-expanded gardés', ttl.length === 4 && ttl.every(t => !t.svg && !t.txt && t.pop === 'true' && t.exp === 'false'), JSON.stringify(ttl));
  ok('Onglets directs (Accueil, Pilotage, Documents) sans aria-haspopup', await p.$$eval('nav.tabs > button', l => l.length >= 3 && l.every(b => !b.hasAttribute('aria-haspopup'))));
  const bgOf = sel => p.$eval(sel, b => getComputedStyle(b).backgroundColor);
  const bkSel = 'nav.tabs .tab-group[data-group="backlog"] .tab-group-btn', bkRest = await bgOf(bkSel);
  await p.hover(bkSel);
  ok('Survol d’un titre de menu : le titre s’éclaire et son menu s’ouvre', (await bgOf(bkSel)) !== bkRest && await p.locator('nav.tabs .tab-group[data-group="backlog"] .tab-menu').isVisible(), bkRest + ' → ' + await bgOf(bkSel));
  await p.hover('nav.tabs .tab-group[data-group="backlog"] .tab-menu button[data-tab]');
  ok('Pointeur dans le menu : le titre reste éclairé', (await bgOf(bkSel)) !== bkRest);
  await p.mouse.move(5, 600); await p.waitForTimeout(250);
  ok('Pointeur sorti : le titre revient à son fond de repos', (await bgOf(bkSel)) === bkRest);
  ok('Menu « Sprint » : planning, suivi, review', await grp('sprint') === 'planning,suivi,review', await grp('sprint'));
  ok('Libellé « Priorisation WSJF » dans le bandeau et la page', (await p.textContent('nav.tabs button[data-tab="wsjf"]')).trim() === 'Priorisation WSJF');
  ok('Configuration : section « Lecture automatique » (fréquence et lecture à l’ouverture)', (await p.textContent('#jira-auto h2')).trim() === 'Lecture automatique'
    && await p.locator('#jira-auto [data-syncevery]').count() === 1 && await p.locator('#jira-auto [data-jopt="autoSync"]').count() === 1);
  ok('Configuration : plus de section « Synchronisation avec Jira », un seul réglage de fréquence', !(await p.textContent('#view')).includes('Synchronisation avec Jira') && await p.locator('#view [data-syncevery]').count() === 1);
  await tab('wsjf');
  ok('Page WSJF titrée « Priorisation WSJF »', (await p.textContent('#view .page-head h2')).trim() === 'Priorisation WSJF');
  await tab('jira');

  // 1. Notifications
  await synced(() => p.click('header [data-act="jira-sync"]'));
  await synced(() => p.click('header [data-act="jira-sync"]'));
  const syncs = (await toasts()).filter(t => t.msg.startsWith('Jira synchronisé'));
  ok('Toasts : deux synchronisations de suite, un seul message « Jira synchronisé »', syncs.length === 1, JSON.stringify(await toasts()));
  await clearToasts();
  await p.evaluate(() => { toast('Premier', 'ok'); toast('Deuxième', 'ok'); toast('Troisième'); toast('Erreur de test', 'err'); });
  let t = await toasts();
  ok('Toasts : 3 au plus, le plus ancien succès disparaît', t.length === 3 && !t.some(x => x.msg === 'Premier') && t.some(x => x.msg === 'Erreur de test'), JSON.stringify(t));
  await p.evaluate(() => { toast('Erreur de test', 'err'); toast('Troisième'); });
  t = await toasts();
  ok('Toasts : un message identique n’est pas répété', t.length === 3 && t.filter(x => x.msg === 'Erreur de test').length === 1 && t.filter(x => x.msg === 'Troisième').length === 1, JSON.stringify(t));
  ok('Toasts : le message répété passe en dernier (le plus récent)', t[t.length - 1].msg === 'Troisième', JSON.stringify(t));
  const box = await p.locator('#toast > div').last().boundingBox();
  ok('Toasts : en bas à droite sur grand écran', box && box.x + box.width > 1500 - 40 && box.y + box.height > 1000 - 40 && box.x > 750, JSON.stringify(box));
  await p.screenshot({ path: SHOT + '/toasts.png' });
  await p.evaluate(() => toast('Jira synchronisé : 49 ticket(s)', 'ok'));
  await p.waitForFunction(() => ![...$$('#toast > div')].some(d => d.textContent.includes('Jira synchronisé')), null, { timeout: 6000 });
  ok('Toasts : une erreur reste affichée plus longtemps qu’un succès', (await toasts()).some(x => x.msg === 'Erreur de test'));
  const close = p.locator('#toast > div.err button.toast-close');
  ok('Toasts : une erreur a un bouton de fermeture accessible', await close.count() === 1 && (await close.getAttribute('aria-label')) === 'Fermer ce message');
  await close.click();
  ok('Toasts : l’erreur se ferme au clic', !(await toasts()).some(x => x.msg === 'Erreur de test'));
  await p.evaluate(() => toast('<img src=x onerror="window.pirate=1">', 'err'));
  ok('Toasts : texte échappé', await p.locator('#toast img').count() === 0 && !(await p.evaluate(() => window.pirate)) && (await p.textContent('#toast')).includes('<img'));
  await clearToasts();

  // 2. Bandeau du haut
  await p.evaluate(() => { S.changes = { at: Date.now(), since: S.lastSync, queryChanged: true }; paintSync(); });
  const qc = p.locator('#sync-status [data-qchanged]');
  ok('Bandeau : requête modifiée dite en clair', (await p.textContent('#sync-status')).includes('requête Jira modifiée') && !(await p.textContent('#sync-status')).includes('nouvelle requête'), await p.textContent('#sync-status'));
  ok('Bandeau : infobulle de la requête modifiée', await qc.count() === 1 && /JQL/.test(await qc.getAttribute('title')) && /pas de comparaison/.test(await qc.getAttribute('title')), await qc.getAttribute('title'));
  const hb = p.locator('#health-badge');
  const n = +((await hb.textContent()).match(/\d+/) || [-1])[0];
  ok('Bandeau : pastille de santé, libellé accessible', n > 0 && (await hb.getAttribute('aria-label')) === `${n} tickets à corriger (santé du backlog)`, await hb.getAttribute('aria-label'));
  ok('Bandeau : pastille de santé, infobulle', /Santé du backlog : \d+ tickets à corriger/.test(await hb.getAttribute('title')) && /Cliquez/.test(await hb.getAttribute('title')), await hb.getAttribute('title'));
  // Indicateur d'état (Jira, heure de lecture, changements) et son panneau
  const si = p.locator('#sync-info'), pop = p.locator('#status-pop');
  await p.evaluate(() => { S.changes = { at: Date.now(), since: S.lastSync, added: ['PAY-100', 'PAY-101', 'PAY-102'], done: [], changed: [], removed: [] }; paintSync(); });
  ok('Bandeau : indicateur d’état visible, Jira connecté et heure de lecture', await si.isVisible() && /^\d\d:\d\d$/.test(await p.textContent('#sync-short')) && (await si.getAttribute('class')).includes('on'), await p.textContent('#sync-short'));
  // Bandeau à icônes discrètes (synchroniser, heure de lecture, thème, arrêt de l'outil)
  const ico = await p.evaluate(() => ['sync-btn', 'theme-btn', 'quit-btn'].map(id => { const b = document.getElementById(id), r = b.getBoundingClientRect(); return [id, !b.hidden && r.width > 0, b.getAttribute('aria-label'), b.textContent.trim()]; }));
  ok('Bandeau : trois icônes sans texte (synchroniser, thème, arrêter Prism), libellés accessibles', ico.every(x => x[1] && x[2] && x[3] === '') && ico[2][2] === 'Arrêter Prism', JSON.stringify(ico));
  const order = await p.evaluate(() => ['sync-btn', 'sync-info', 'theme-btn', 'quit-btn'].map(id => document.getElementById(id).getBoundingClientRect().left));
  ok('Bandeau : ordre synchroniser, heure de lecture, thème, arrêt', order.every((x, i) => !i || x > order[i - 1]), order.join(','));
  const nQuit = async q => ((await (await q.request.get(ORIGIN + '/__test/log')).text()).match(/\/api\/quit/g) || []).length;
  await p.click('#quit-btn');
  ok('Arrêt : confirmation demandée, qui rassure sur les données', (await p.textContent('.modal')).includes('Arrêter Prism ?') && (await p.textContent('.modal')).includes('enregistrées sur ce poste'));
  await p.click('.modal footer .btn:not(.primary)');
  ok('Arrêt annulable : rien n’est envoyé au serveur, la page reste', await nQuit(p) === 0 && await p.locator('#quit-btn').isVisible());
  {
    const q = await ctx.newPage(); await q.goto(URL0); await q.waitForSelector('#quit-btn');
    await q.click('#quit-btn'); await q.click('.modal footer .btn.primary'); await q.waitForSelector('text=Prism est arrêté');
    ok('Arrêt confirmé : POST /api/quit avec la clé de session, page remplacée par un message', await nQuit(q) === 1 && (await q.textContent('.bye-card h1')).includes('À bientôt') && (await q.textContent('.bye-card')).includes('Prism est arrêté. Vous pouvez fermer cet onglet.') && (await q.textContent('body')).includes('Lancer-Prism.cmd') && await q.locator('.bye-card .logo svg').count() === 1
      && (await q.title()) === 'Prism arrêté');
    await q.screenshot({ path: SHOT + '/au-revoir.png' });
    await q.close();
  }
  ok('Bandeau : nombre de changements sur l’indicateur, libellé accessible', await p.locator('#sync-new').isVisible() && (await p.textContent('#sync-new')) === '+3' && (await p.getAttribute('#sync-new', 'aria-label')) === '3 changements depuis la lecture précédente');
  ok('Bandeau : panneau d’état fermé au départ', await pop.isHidden() && (await si.getAttribute('aria-expanded')) === 'false' && (await si.getAttribute('aria-controls')) === 'status-pop');
  ok('Bandeau : plus de bouton de sauvegarde ni d’heure de lecture affichés en permanence', await p.locator('header [data-act="backup"]').isHidden() && await p.locator('#sync-status').isHidden());
  await si.click();
  const popTxt = await pop.textContent();
  ok('Panneau d’état : ouvert au clic', await pop.isVisible() && (await si.getAttribute('aria-expanded')) === 'true');
  ok('Panneau d’état : Jira, dernière lecture, postes, sauvegarde', ['Jira', 'Connecté à', 'monentreprise.atlassian.net', 'Dernière lecture', 'Synchronisation entre postes', 'Désactivée', 'Sauvegarde', 'Prism enregistre tout automatiquement'].every(x => popTxt.includes(x)), popTxt);
  ok('Panneau d’état : heure de lecture et changements cliquables', /^Lu à \d\d:\d\d · 3 changements$/.test((await p.textContent('#sync-status')).trim()) && await p.locator('#sync-status [data-act="changes"] svg.ico').count() === 1 && await p.locator('#status-pop [data-act="changes"]').isVisible(), await p.textContent('#sync-status'));
  ok('Panneau d’état : sauvegarde et réglages des postes atteignables', await p.locator('#status-pop [data-act="backup"]').isVisible() && await p.locator('#status-pop [data-act="pc-status"]').isVisible());
  await p.screenshot({ path: SHOT + '/panneau-etat.png', clip: { x: 900, y: 0, width: 600, height: 480 } });
  await p.keyboard.press('Escape');
  ok('Panneau d’état : Échap le ferme et rend le focus à l’indicateur', await pop.isHidden() && await p.evaluate(() => document.activeElement.id === 'sync-info') && (await si.getAttribute('aria-expanded')) === 'false');
  await p.keyboard.press('Enter');
  ok('Panneau d’état : ouvert au clavier (Entrée)', await pop.isVisible());
  await p.keyboard.press('Tab');
  ok('Panneau d’état : Tab entre dans le panneau', await p.evaluate(() => !!document.activeElement.closest('#status-pop')), await p.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));
  for (let i = 0; i < 3; i++) await p.keyboard.press('Tab');   // « 3 changements », réglages des postes, sauvegarde, puis le bouton du thème
  ok('Panneau d’état : refermé quand le focus le quitte', await pop.isHidden() && await p.evaluate(() => document.activeElement.dataset.act === 'theme'), await p.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));
  await si.click(); await p.click('main');
  ok('Panneau d’état : refermé par un clic ailleurs', await pop.isHidden());
  await si.click(); await p.click('#status-pop [data-act="changes"]');
  ok('Panneau d’état : « 3 changements » ouvre le panneau des changements et referme le panneau d’état', await pop.isHidden() && await p.locator('#changes').count() === 1);
  await p.click('.drawer header [data-act="close-drawer"]');
  await p.evaluate(() => { jiraSess.authenticated = false; paintSync(); });
  ok('Jira déconnecté : visible sans clic sur l’indicateur', (await p.textContent('#sync-short')) === 'Jira déconnecté' && (await si.getAttribute('class')).includes('off') && await p.locator('#sync-new').isHidden());
  await si.click();
  ok('Jira déconnecté : le panneau mène à l’onglet Jira', (await pop.textContent()).includes('Non connecté') && await p.locator('#status-pop [data-act="goto"][data-tab="jira"]').isVisible());
  await p.click('#status-pop [data-act="goto"][data-tab="jira"]');
  ok('Jira déconnecté : Configuration ouverte sur la connexion', await p.locator('#cfg-btn[aria-current="page"]').count() === 1 && await p.locator('#jira-cnx').isVisible() && await pop.isHidden());
  // Une seule ligne sur un portable (1280 px), même chargé : déconnecté, ou conflit entre postes et changements
  await p.setViewportSize({ width: 1280, height: 800 }); await tab('storymap');
  const hh = () => p.evaluate(() => document.querySelector('header.top').offsetHeight);
  ok('Bandeau sur une ligne à 1280 px : Jira déconnecté', await hh() < 70, String(await hh()));
  await p.screenshot({ path: SHOT + '/bandeau-1280-deconnecte.png', clip: { x: 0, y: 0, width: 1280, height: 70 } });
  await p.evaluate(() => { jiraSess.authenticated = true; paintSync(); const pc = $('#pc-status'); pc.hidden = false; pc.className = 'pc-pill conflict'; pc.textContent = '⇄ Conflit'; });
  ok('Bandeau sur une ligne à 1280 px : conflit entre postes et changements', await hh() < 70 && await p.locator('header [data-act="jira-sync"]').isVisible(), String(await hh()));
  await p.screenshot({ path: SHOT + '/bandeau-1280-conflit.png', clip: { x: 0, y: 0, width: 1280, height: 70 } });
  await p.evaluate(() => { $('#pc-status').hidden = true; }); await p.setViewportSize({ width: 1500, height: 1000 });
  ok('Bandeau sur une ligne à 1500 px', await hh() < 70, String(await hh()));
  await si.click();
  const bk = p.locator('header [data-act="backup"]');
  ok('Bandeau : plus de bouton « Sauvegarder »', !(await p.textContent('header')).includes('Sauvegarder'));
  ok('Bandeau : export de sauvegarde nommé et expliqué', (await bk.getAttribute('aria-label')) === 'Exporter une sauvegarde' && /automatiquement/.test(await bk.getAttribute('title')), await bk.getAttribute('title'));
  const [dl] = await Promise.all([p.waitForEvent('download'), bk.click()]);
  ok('Bandeau : l’export télécharge toujours la sauvegarde', /^prism-sauvegarde-.*\.json$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  await tab('settings');
  ok('Réglages : « Exporter une sauvegarde »', await p.locator('#view [data-act="backup"]', { hasText: 'Exporter une sauvegarde' }).count() === 1);
  await p.screenshot({ path: SHOT + '/bandeau.png', clip: { x: 0, y: 0, width: 1500, height: 60 } });

  // 3. Accueil : « Synchroniser » une seule fois (bandeau)
  await tab('home');
  ok('Accueil : pas de doublon « Synchroniser » dans le bloc Bonjour', await p.locator('.home-head [data-act="jira-sync"]').count() === 0 && await p.locator('header [data-act="jira-sync"]').count() === 1);
  await p.screenshot({ path: SHOT + '/accueil.png' });

  // 4. Onglet WSJF : en-têtes, introduction, aide
  await tab('wsjf'); await p.waitForSelector('#view table.grid');
  const heads = async () => p.$$eval('#view table.grid thead th', l => Object.fromEntries(l.map(th => [th.textContent.trim(), th.getAttribute('title') || ''])));
  const want = { 'VM': 'Valeur métier', 'Urg.': 'Urgence', 'RR|OE': 'Réduction de risque', 'WSJF': 'Weighted Shortest Job First', 'Rang Jira': 'backlog Jira', 'Rang WSJF': 'score WSJF' };
  for (const fam of ['work', 'big']) {
    await p.click(`[data-act="wsjf-family"][data-v="${fam}"]`);
    const h = await heads(), size = fam === 'big' ? 'Taille (j)' : 'Taille';
    const all = { ...want, [size]: 'Taille' };
    const bad = Object.entries(all).filter(([k, w]) => !(h[k] || '').includes(w) || !(h[k] || '').includes('?')).map(([k]) => k);
    ok(`WSJF (${fam === 'big' ? 'Epics / Features' : 'Stories / Tâches'}) : infobulle avec nom complet et question sur chaque en-tête`, !bad.length, bad.join(', ') + ' ' + JSON.stringify(h));
  }
  ok('WSJF : en-têtes expliqués signalés (soulignés en pointillé)', await p.locator('#view table.grid thead th.th-help[title]').count() === 7);
  const intro = (await p.textContent('#view .panel .sub')).trim();
  ok('WSJF : introduction courte, sans la formule', intro.length < 200 && !intro.includes('÷'), intro);
  ok('WSJF : bouton « Comment ça marche ? »', await p.locator('#view [data-act="wsjf-help"]', { hasText: 'Comment ça marche' }).count() === 1);
  await p.screenshot({ path: SHOT + '/wsjf.png' });
  await p.click('#view [data-act="wsjf-help"]'); await p.waitForSelector('#wsjf-help');
  const tabsTxt = (await p.locator('#wsjf-help [role="tab"]').allTextContents()).map(x => x.trim());
  const secs = ['Le principe', 'Deux familles', 'Notes en Fibonacci', 'La taille', 'Ordre Jira, ordre WSJF', 'Envoyer vers Jira', 'Export CSV', 'Un exemple', 'Erreurs courantes'];
  ok('Aide WSJF : fenêtre ouverte, sommaire des 9 sections', secs.every((s, i) => tabsTxt[i] === s) && await p.locator('#wsjf-help [role="tabpanel"]').count() === 9, tabsTxt.join(' | '));
  const vis = () => p.$$eval('#wsjf-help [role="tabpanel"]', l => l.filter(x => !x.hidden).map(x => x.dataset.sec).join(','));
  ok('Aide WSJF : la formule dans la première section', await vis() === 'principe' && (await p.textContent('#wsjf-help [data-sec="principe"][role="tabpanel"]')).includes('(Valeur métier + Urgence + Réduction de risque / opportunité) ÷ Taille'));
  await p.locator('#wsjf-help [role="tab"]', { hasText: 'Deux familles' }).click();
  ok('Aide WSJF : le sommaire change de section', await vis() === 'familles' && (await p.textContent('#wsjf-help [data-sec="familles"][role="tabpanel"]')).includes('au sein d’une famille'));
  await p.locator('#wsjf-help [role="tabpanel"][data-sec="familles"] [data-act="disc-help-sec"]').click();
  ok('Aide WSJF : « Suivant » passe à la section suivante', await vis() === 'notes');
  const txtOf = s => p.textContent(`#wsjf-help [data-sec="${s}"][role="tabpanel"]`);
  ok('Aide WSJF : libellés repris de l’onglet', (await txtOf('ordre')).includes('Ordre Jira') && (await txtOf('ordre')).includes('Ordre WSJF') && (await txtOf('envoi')).includes('Écrire dans Jira')
    && (await txtOf('envoi')).includes('Champs Jira utilisés') && (await txtOf('csv')).includes('Exporter le classement (CSV)') && (await txtOf('notes')).includes('1, 2, 3, 5, 8, 13, 20'));
  ok('Aide WSJF : envoi limité aux notes, l’ordre Jira jamais modifié', /seulement vos notes/i.test(await txtOf('envoi')) && (await txtOf('envoi')).includes('jamais'));
  await p.locator('#wsjf-help [role="tab"]', { hasText: 'Un exemple' }).click();
  ok('Aide WSJF : exemple chiffré', (await txtOf('exemple')).includes('2,40') && (await txtOf('exemple')).includes('1,15'));
  await p.screenshot({ path: SHOT + '/wsjf-aide.png' });
  await p.keyboard.press('Escape');
  ok('Aide WSJF : Échap ferme la fenêtre', await p.locator('#wsjf-help').count() === 0);
  ok('Aide WSJF : aucune requête vers Jira en écriture', !(await (await p.request.get(ORIGIN + '/__test/log')).text()).includes('/api/jira/wsjf'));

  // 4 bis. En-tête commun des onglets : titre, explication, aide « Comment ça marche ? » toujours en haut à droite
  const HEADS = { wsjf: ['Priorisation WSJF', 'wsjf-help'], roadmap: [null, 'rm-help'], storymap: ['Story map', 'sm-help'], invest: ['Découpage INVEST', 'iv-help'],
    planning: ['Sprint planning', 'pl-help'], review: ['Sprint review', 'rv-help'], discovery: ['Discovery', 'disc-guide'], interviews: ['Entretiens', 'itw-help'], opportunities: ['Plan d’exploration', 'opp-help'],
    experiences: ['Expériences', 'disc-guide'], refinement: ['Refinement', 'ref-help'], docs: ['Documents', 'doc-help'], pilot: ['Pilotage', 'met-help'], jira: ['Configuration', 'cfg-help'] };
  for (const [t, [title, act]] of Object.entries(HEADS)) {
    await tab(t);
    const h = await p.evaluate(() => {
      const ph = $$('#view .page-head'), head = ph[0], top = head && $('.page-head-top', head), help = top && top.lastElementChild;
      const hb = help && help.getBoundingClientRect(), pb = head && head.getBoundingClientRect();
      return { n: ph.length, first: !!head && $('#view').firstElementChild === head, h2: head && $('h2', head) ? $('h2', head).textContent.trim() : '',
        firstH2: $('#view h2') && head && head.contains($('#view h2')), sub: head && $('.page-head-sub', head) ? $('.page-head-sub', head).textContent.trim() : '',
        help: help ? help.dataset.act : '', helpTxt: help ? help.textContent.trim() : '', right: hb && pb ? Math.round(pb.right - hb.right) : -1 };
    });
    ok(`En-tête commun (${t}) : un seul, en tête de l’onglet, titre et explication`, h.n === 1 && h.first && h.firstH2 && (title === null || h.h2.startsWith(title)) && h.sub.length > 10, JSON.stringify(h));
    ok(`En-tête commun (${t}) : « Comment ça marche ? » en haut à droite`, h.help === act && h.helpTxt === 'Comment ça marche ?' && h.right >= 0 && h.right <= 40, JSON.stringify(h));
    await p.click('#view .page-head-top > .disc-help-btn');
    await p.waitForSelector('#modal-root .disc-help-root');
    const mt = await p.textContent('#modal-root .modal header');
    ok(`Aide (${t}) : fenêtre à sommaire ouverte`, /comment ça marche|mode d’emploi/i.test(mt) && await p.locator('#modal-root .disc-help-root [role="tab"]').count() >= 1, mt);
    await p.keyboard.press('Escape');
    ok(`Aide (${t}) : Échap la ferme`, await p.locator('#modal-root .disc-help-root').count() === 0);
  }
  await tab('home');
  ok('Accueil : bandeau d’accueil inchangé, sans en-tête commun', await p.locator('#view .home-head').count() === 1 && await p.locator('#view .page-head').count() === 0);
  await tab('roadmap');
  ok('Roadmap : titre modifiable dans l’en-tête', await p.locator('.page-head h2 input[data-rm="title"]').count() === 1 && (await p.getAttribute('.page-head [data-rm="title"]', 'aria-label')) === 'Titre de la roadmap');
  await p.fill('.page-head [data-rm="title"]', 'Roadmap paiement');
  await p.waitForFunction(() => S.settings.roadmap.title === 'Roadmap paiement');
  ok('Roadmap : le titre saisi dans l’en-tête est enregistré', await p.evaluate(() => S.settings.roadmap.title) === 'Roadmap paiement');
  await p.fill('.page-head [data-rm="title"]', 'Roadmap produit');
  await p.screenshot({ path: SHOT + '/entete-roadmap.png', clip: { x: 0, y: 0, width: 1500, height: 260 } });
  await tab('storymap'); await p.screenshot({ path: SHOT + '/entete-storymap.png', clip: { x: 0, y: 0, width: 1500, height: 260 } });

  // 5. Petit écran : toasts en bas au centre, sur toute la largeur
  await p.setViewportSize({ width: 390, height: 800 });
  await p.evaluate(() => toast('Message sur petit écran', 'ok'));
  const sb = await p.locator('#toast > div').last().boundingBox();
  ok('Toasts : en bas au centre sur petit écran, pleine largeur', sb && sb.x <= 24 && sb.x + sb.width >= 390 - 24 && sb.y + sb.height > 800 - 40, JSON.stringify(sb));
  await p.screenshot({ path: SHOT + '/toasts-mobile.png' });

  await p.setViewportSize({ width: 1500, height: 1000 });
  // Vocabulaire : « release » partout (plus de « tranche »), pluriels accordés, écritures Jira annoncées, job sans tiret isolé
  const voc = await p.evaluate(() => ({ p: [plural(0, 'ticket'), plural(1, 'ticket'), plural(2, 'ticket'), plural(1, 'story', 'stories'), plural(3, 'story', 'stories')], sx: [sx(1), sx(2)],
    pt: [sprPt(1), sprPt(5)], diff: pcDiff({ slices: [{ id: 'a', name: 'x' }], jalons: [] }, { slices: [] }) }));
  ok('plural() : 0 et 1 au singulier, pluriel irrégulier fourni', JSON.stringify(voc.p) === JSON.stringify(['0 ticket', '1 ticket', '2 tickets', '1 story', '3 stories']) && voc.sx.join() === ',s', JSON.stringify(voc));
  ok('Points : « pt » au singulier', voc.pt[0] === '1 pt' && voc.pt[1] === '5 pts', voc.pt.join());
  await tab('storymap');
  const smTxt = await p.textContent('#view');
  ok('Story map : « Gérer les releases » et « Releases depuis les versions Jira », plus de « tranche »', smTxt.includes('Gérer les releases') && smTxt.includes('Releases depuis les versions Jira') && !/tranche/i.test(smTxt), smTxt.slice(0, 200));
  await tab('settings');
  ok('Réglages : releases de la story map, plus de « tranche »', !/tranche/i.test(await p.textContent('#view')) && (await p.textContent('#view')).includes('Releases de la story map'));
  await tab('jira');
  const jt = await p.textContent('.panel:has(h2:text-is("Connexion à Jira Cloud")) .sub');
  ok('Jira : la connexion annonce aussi la mise à jour du sprint (Valider la séance)', jt.includes('Envoyer vers Jira') && jt.includes('Valider la séance') && jt.includes('sprint'), jt);
  await tab('discovery');
  await p.locator('[data-act="disc-new"]').first().click();
  const jb = (await p.textContent('#disc-job')).trim();
  ok('Discovery : sous « Job à accomplir » vide, une phrase d’aide et non un tiret isolé', jb.length > 10 && jb !== '—', jb);

  // Connexion Jira vérifiée en arrière-plan (#191) : une autre connexion l'emporte (409) mais le serveur est connecté → connecté
  const conc = await p.evaluate(async () => { const j = S.settings.jira, e = j.email; j.email = 'concurrence@entreprise.com';
    const r = await jiraLogin('bon-token', false, true), a = jiraSess.authenticated; j.email = e; await jiraLogin('bon-token', false, true); return r === true && a && jiraSess.authenticated; });
  ok('Connexion Jira : 409 (autre connexion gagnante) relit la session au lieu de déconnecter', conc);
  // Politique de sécurité du contenu (#191) : même en-tête que le vrai serveur, aucune violation en parcourant chaque onglet
  const csp = [];
  p.on('console', m => { if (/Content Security Policy/i.test(m.text())) csp.push(m.text()); });
  await p.evaluate(() => document.addEventListener('securitypolicyviolation', e => console.error('Content Security Policy : ' + e.violatedDirective + ' ' + e.blockedURI)));
  const head = await (await ctx.request.get(URL0)).headers();
  const pol = head['content-security-policy'] || '';
  ok('CSP : page servie avec une politique stricte et sans référent', /script-src 'self'( 'sha256-[A-Za-z0-9+/=]+')+;/.test(pol) && !/unsafe-eval/.test(pol) && pol.includes("object-src 'none'") && pol.includes("frame-ancestors 'none'") && head['referrer-policy'] === 'no-referrer', pol);
  for (const t of await p.$$eval('nav.tabs button[data-tab]', l => l.map(b => b.dataset.tab))) { await tab(t); await p.waitForTimeout(150); }
  await p.locator('.tabs [data-act="theme"], [data-act="theme"]').first().click().catch(() => {});
  ok('CSP : aucun onglet ne la viole (scripts, styles, images)', csp.length === 0, csp.join(' | '));
  const injected = await p.evaluate(() => { const d = document.createElement('div'); d.innerHTML = '<img src="x" onerror="window.__pwned = 1">'; document.body.appendChild(d); const s = document.createElement('script'); s.textContent = 'window.__pwned = 2'; document.body.appendChild(s); return new Promise(r => setTimeout(() => { d.remove(); s.remove(); r(window.__pwned); }, 300)); });
  ok('CSP : un script injecté (gestionnaire on…=, script en ligne) ne s’exécute pas', injected === undefined, String(injected));
  csp.length = 0;
  for (let i = errors.length - 1; i >= 0; i--) if (/Content Security Policy|Refused to (execute|load)/.test(errors[i])) errors.splice(i, 1);

  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
