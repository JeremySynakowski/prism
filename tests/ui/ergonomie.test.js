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
  const tab = async t => { const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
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
  await p.fill('[data-j="project"]', 'PAY');
  await synced(() => p.locator('.panel [data-act="jira-sync"]').click());
  ok('Backlog lu', await p.evaluate(() => S.order.length) === 49);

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
  const HEADS = { wsjf: ['Priorisation WSJF du backlog Jira', 'wsjf-help'], roadmap: [null, 'rm-help'], storymap: ['Story map', 'sm-help'], invest: ['Découpage INVEST', 'iv-help'],
    planning: ['Sprint planning', 'pl-help'], review: ['Sprint review', 'rv-help'], discovery: ['Discovery', 'disc-guide'], interviews: ['Entretiens', 'itw-help'],
    experiences: ['Expériences', 'exp-help'], refinement: ['Refinement', 'ref-help'], docs: ['Documents', 'doc-help'], jira: ['Jira', 'jira-help'], settings: ['Réglages', 'set-help'] };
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

  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
