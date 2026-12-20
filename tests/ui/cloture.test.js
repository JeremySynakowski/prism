// Clôture des releases (onglets Releases et Roadmap) : une release n'est jamais terminée toute seule. Toutes ses Epics / Features
// terminées : voyant « Prête à clôturer » ; le PO la clôture en saisissant sa date de livraison (bouton « Clôturer » de la
// prévision, fenêtre « Gérer les releases » ou fenêtre de son jalon), refusé tant qu’une Epic / Feature est ouverte ou sans Epic / Feature rattachée (une release vide déjà clôturée le reste). Release clôturée : « Livrée le … », voyant
// « Terminée », rattachement d’une Epic / Feature terminée seulement (après confirmation), jalon à la date de livraison ; ticket rouvert ensuite : signalé, non prévu. Epic / Feature
// terminée : ligne sur fond vert et rattachement figé (prévision, frise, détail, action refusée). Effacer la date de
// livraison rouvre la release, en le disant. Reprise des données sans date de livraison. Aucune écriture vers Jira.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/cloture', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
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
  const cells = sel => p.evaluate(sel => {
    const tr = document.querySelector(sel);
    if (!tr) return null;
    const o = { light: tr.dataset.light, cls: tr.className, text: tr.textContent.replace(/\s+/g, ' ').trim() };
    tr.querySelectorAll('td[data-c]').forEach(td => { o[td.dataset.c] = td.textContent.replace(/\s+/g, ' ').trim(); });
    return o;
  }, sel);
  // Prévision dans l'onglet Releases, frise dans l'onglet Roadmap : view() ouvre l'onglet s'il n'est pas affiché
  const view = async t => { if (!await p.locator(`nav.tabs button.on[data-tab="${t}"]`).count()) await tab(t); };
  const rel = async id => { await view('releases'); return cells(`#forecast tr[data-fc="s:${id}"]`); };
  const item = async k => { await view('releases'); return cells(`#forecast tr[data-fcitem="${k}"]`); };
  const day = k => p.evaluate(k => frDate(addDays(todayS(), k)), k);
  const iso = k => p.evaluate(k => addDays(todayS(), k), k);
  const pick = (sel, v) => p.locator(sel).selectOption(v);
  const st = () => p.evaluate(() => S);
  const opts = sel => p.$$eval(`${sel} option`, l => l.map(o => o.value));
  // Une Epic / Feature et ses stories passent au statut donné (relecture simulée)
  const setCat = (keys, cat) => p.evaluate(([keys, cat]) => {
    const all = new Set(keys); Object.values(S.issues).forEach(i => { if (all.has(i.parent)) all.add(i.key); });
    all.forEach(k => { S.issues[k].cat = cat; }); jiraDirty = true; save(); render();
  }, [keys, cat]);

  // 1. Connexion, lecture du backlog (SAFe : PAY-1 → PAY-10, PAY-11, PAY-12 ; PAY-2 → PAY-13, PAY-14)
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const [mvp, r2, r3] = await p.evaluate(() => S.slices.map(s => s.id));
  ok('Nouvelles releases : pas de date de livraison', (await st()).slices.every(s => s.delivered === ''), JSON.stringify((await st()).slices));
  await p.evaluate(() => { S.settings.roadmap.showDone = true; save(); });
  await tab('releases');
  await pick(`#forecast select[data-fcadd="${mvp}"]`, 'PAY-10');
  await pick(`#forecast select[data-fcadd="${mvp}"]`, 'PAY-11');
  await pick(`#forecast select[data-fcadd="${r2}"]`, 'PAY-12');
  ok('Release avec du travail ouvert : ni « Terminée » ni « Prête à clôturer », bouton « Clôturer » proposé', !['done', 'ready'].includes((await rel(mvp)).light)
    && await p.locator(`#forecast [data-act="rel-close"][data-id="${mvp}"]`).count() === 1, JSON.stringify(await rel(mvp)));

  // 2. Epic / Feature terminée : fond vert, rattachement figé
  await setCat(['PAY-10'], 'done');
  let it = await item('PAY-10');
  ok('Feature terminée : ligne marquée « terminée » dans la prévision', it.cls.includes('fc-done') && it.light === 'done', JSON.stringify(it));
  ok('Feature terminée : colonne « Reste » vide (ni « 0 pt » ni « rien d’ouvert »), avancement et voyant gardés', it.rest === '' && /tickets? terminés?/.test(it.prog) && it.state.includes('Terminée'), JSON.stringify(it));
  const look = () => p.evaluate(() => {
    const td = document.querySelector('#forecast tr[data-fcitem="PAY-10"] td[data-c="name"]'), cs = getComputedStyle(td);
    const probe = document.createElement('i'); probe.style.background = 'var(--ok-soft)'; document.body.appendChild(probe);
    const want = getComputedStyle(probe).backgroundColor; probe.remove();
    return { bg: cs.backgroundColor, want, opacity: getComputedStyle(td.parentElement).opacity, color: cs.color, filter: getComputedStyle(td.parentElement).filter };
  });
  let lk = await look();
  ok('Fond vert pâle (couleur « Terminé »), ni grisé ni atténué (clair)', lk.bg === lk.want && lk.bg === 'rgb(230, 244, 234)' && lk.opacity === '1' && lk.filter === 'none', JSON.stringify(lk));
  await p.locator('#forecast tr[data-fcitem="PAY-10"]').hover();
  ok('Fond vert gardé au survol', (await look()).bg === lk.want);
  const sel10 = p.locator('#forecast select[data-fcrel="PAY-10"]');
  ok('Prévision : menu de release inactif, infobulle, pas de « Retirer »', await sel10.isDisabled() && (await sel10.getAttribute('title')).includes('Terminée : rattachement figé')
    && await p.locator('#forecast [data-act="rel-del"][data-key="PAY-10"]').count() === 0 && await p.locator('#forecast [data-act="rel-del"][data-key="PAY-11"]').count() === 1);
  await view('roadmap');
  const rm10 = p.locator('select[data-rmrel="PAY-10"]');
  ok('Frise : menu « Release » de la ligne inactif, infobulle', await rm10.count() === 1 && await rm10.isDisabled() && (await rm10.getAttribute('title')).includes('rattachement figé'));
  await p.evaluate(() => openDrawer('PAY-10'));
  const dr = p.locator('.drawer select[data-lrel]');
  ok('Détail du ticket : champ « Release » inactif, infobulle et explication', await dr.isDisabled() && (await dr.getAttribute('title')).includes('rattachement figé')
    && (await p.textContent('.drawer')).includes('Terminée : rattachement figé'));
  await p.click('.drawer header [data-act="close-drawer"]');
  await p.evaluate(([k, id]) => relSet(k, id), ['PAY-10', r2]);
  await p.evaluate(k => relSet(k, ''), 'PAY-10');
  ok('Action refusée pour un ticket terminé (changement et retrait)', (await st()).local['PAY-10'].release === mvp && (await p.textContent('#toast')).includes('rattachement figé'));
  await view('releases');
  const fc11 = await p.locator('#forecast select[data-fcrel="PAY-11"]').isEnabled();
  await view('roadmap');
  ok('Epic / Feature ouverte : menu actif', fc11 && await p.locator('select[data-rmrel="PAY-11"]').isEnabled());
  ok('Feature terminée sans release : menu actif (rien à figer)', (await p.evaluate(() => S.issues['PAY-16'].cat)) === 'done' && !(await st()).local['PAY-16']?.release
    && await p.locator('select[data-rmrel="PAY-16"]').isEnabled());

  // 3. Toutes les Epics / Features terminées : « Prête à clôturer », jamais terminée toute seule
  await view('releases');
  await p.click('#forecast [data-act="rel-del"][data-key="PAY-11"]');
  let r = await rel(mvp);
  ok('Tout terminé : voyant « Prête à clôturer », pas « Terminée »', r.light === 'ready' && r.state.includes('Prête à clôturer') && !r.state.includes('Terminée')
    && (await st()).slices[0].delivered === '', JSON.stringify(r));
  ok('Prête à clôturer : bouton « Clôturer » mis en avant, la release reste ouverte au rattachement', await p.locator(`#forecast [data-act="rel-close"][data-id="${mvp}"].primary`).count() === 1
    && await p.locator(`#forecast select[data-fcadd="${mvp}"]`).count() === 1);
  ok('Légende : « Prête à clôturer » et « Terminée »', (await p.textContent('#forecast .fc-legend')).includes('Prête à clôturer') && (await p.textContent('#forecast .fc-legend')).includes('Terminée'));
  await p.locator('#forecast').screenshot({ path: SHOT + '/01-prete-a-cloturer.png' });
  await pick(`#forecast select[data-fcadd="${mvp}"]`, 'PAY-11');

  // 4. Clôture refusée tant qu'une Epic / Feature rattachée est ouverte (PAY-11), aux trois endroits et dans la fonction
  const btn = p.locator(`#forecast [data-act="rel-close"][data-id="${mvp}"]`);
  ok('Epic / Feature ouverte : « Clôturer » inactif, infobulle « 1 Epic / Feature encore ouverte »', await btn.isDisabled()
    && (await btn.getAttribute('title')).includes('1 Epic / Feature encore ouverte') && (await rel(mvp)).light !== 'ready', await btn.getAttribute('title'));
  await p.evaluate(id => relCloseModal(id), mvp);
  ok('Clôture refusée par la fonction de la prévision : pas de fenêtre, clé citée', await p.locator('.modal').count() === 0 && (await p.textContent('#toast')).includes('Clôture impossible : 1 Epic / Feature encore ouverte : PAY-11'));
  await p.click('#forecast [data-act="sm-slices"]');
  await p.fill(`.modal [data-slicedeliv="${mvp}"]`, await iso(-2));
  await p.locator(`.modal [data-slicedeliv="${mvp}"]`).dispatchEvent('change');
  ok('« Gérer les releases » : saisie refusée, champ vidé', await p.inputValue(`.modal [data-slicedeliv="${mvp}"]`) === '' && (await st()).slices[0].delivered === '');
  await p.click('.modal footer .btn');
  ok('« Gérer les releases » : release toujours ouverte', (await st()).slices[0].delivered === '' && (await rel(mvp)).light !== 'done');
  await p.fill(`#forecast [data-reldate="${mvp}"]`, await iso(30));
  await p.locator(`#forecast [data-reldate="${mvp}"]`).dispatchEvent('change');
  await view('roadmap');
  await p.locator('.tl-canvas .ms.rel', { hasText: 'MVP' }).click();
  ok('Fenêtre du jalon : clôture refusée annoncée, clés listées', (await p.textContent('.modal #rel-block')).includes('PAY-11'));
  await p.fill('.modal #rel-deliv', await iso(-2));
  await p.locator('.modal footer button', { hasText: 'Enregistrer' }).click();
  ok('Fenêtre du jalon : saisie refusée, fenêtre gardée ouverte', await p.locator('.modal #rel-deliv').count() === 1 && (await st()).slices[0].delivered === '');
  await p.locator('.modal footer button', { hasText: 'Annuler' }).click();
  ok('Fonction d’enregistrement : même contrôle', await p.evaluate(id => relSetDelivered(relById(id), '2026-01-01'), mvp) === false && (await st()).slices[0].delivered === '');

  // 5. Tout terminé : clôture depuis la prévision. PAY-11 : toutes ses stories terminées, mais son statut Jira reste
  // « en cours » (cas courant d'une Epic / Feature) : elle compte comme terminée partout (clôture, fond vert, verrou)
  await setCat(['PAY-11'], 'done');
  await p.evaluate(() => { S.issues['PAY-11'].cat = 'indeterminate'; jiraDirty = true; save(); render(); });
  const it11 = await item('PAY-11');
  ok('Stories toutes terminées, statut Jira encore en cours : colonne « Reste » vide aussi', it11.rest === '', JSON.stringify(it11));
  ok('Stories toutes terminées, statut Jira encore en cours : ligne verte et rattachement figé (même règle que la clôture)', it11.cls.includes('fc-done')
    && await p.locator('#forecast select[data-fcrel="PAY-11"]').isDisabled() && await p.locator('#forecast [data-act="rel-del"][data-key="PAY-11"]').count() === 0, JSON.stringify(it11));
  await p.evaluate(() => relSet('PAY-11', ''));
  ok('Stories toutes terminées : retrait refusé aussi par l’action', (await st()).local['PAY-11'].release === mvp);
  await p.evaluate(() => openDrawer('PAY-11'));
  ok('Stories toutes terminées : champ « Release » du détail inactif', await p.locator('.drawer select[data-lrel]').isDisabled());
  await p.click('.drawer header [data-act="close-drawer"]');
  await view('roadmap');
  ok('Stories toutes terminées : menu « Release » de la frise inactif', await p.locator('select[data-rmrel="PAY-11"]').isDisabled());
  const endBefore = await p.evaluate(() => relPlan().end.get('PAY-12'));
  await view('releases');
  ok('Tout terminé : « Clôturer » actif', await btn.isEnabled() && (await rel(mvp)).light === 'ready');
  await btn.click();
  const body = (await p.textContent('.modal .body')).replace(/\s+/g, ' ');
  ok('Fenêtre « Clôturer » : date du jour proposée, effets expliqués', await p.inputValue('.modal #rel-deliv') === await iso(0) && (await p.textContent('.modal header')).includes('MVP')
    && body.includes('Terminée') && body.includes('Jira'), body);
  await p.fill('.modal #rel-deliv', await iso(-2));
  await p.locator('.modal footer button', { hasText: 'Clôturer' }).click();
  r = await rel(mvp);
  ok('Clôturée : date de livraison enregistrée', (await st()).slices[0].delivered === await iso(-2));
  ok('Clôturée : « Livrée le … » à la place de la date probable, voyant « Terminée »', r.date.startsWith(`Livrée le ${await day(-2)}`) && r.light === 'done' && r.state.includes('Terminée'), JSON.stringify(r));
  ok('Clôturée : plus de « Clôturer »', await p.locator(`#forecast [data-act="rel-close"][data-id="${mvp}"]`).count() === 0);
  // Rattachement après livraison (fausse manipulation à corriger) : Epics / Features terminées seulement, après confirmation
  // Livrée : rangée dans « Livrées (n) » (repliée), sous-lignes et « + Ajouter » derrière son caret
  await p.click('#forecast [data-act="rel-hist"]'); await p.click(`#forecast [data-act="rel-burn"][data-id="${mvp}"]`);
  const addSel = `#forecast select[data-fcadd="${mvp}"]`;
  const addOpts = await opts(addSel);
  ok('Release clôturée : « + Ajouter » ne propose que des Epics / Features terminées', addOpts.includes('PAY-15') && !addOpts.includes('PAY-14') && !addOpts.includes('PAY-13'), JSON.stringify(addOpts));
  await pick(addSel, 'PAY-15');
  ok('Rattacher à une release livrée : confirmation demandée', (await p.textContent('.modal header')).includes('release livrée') && (await p.textContent('.modal .body')).includes('PAY-15'));
  await p.locator('.modal footer button', { hasText: 'Annuler' }).click();
  ok('Confirmation annulée : rien n’est rattaché', !((await st()).local['PAY-15'] || {}).release && await p.inputValue(addSel) === '');
  await pick(addSel, 'PAY-15');
  await p.locator('.modal footer button', { hasText: 'Rattacher' }).click();
  ok('Confirmation acceptée : Epic / Feature terminée rattachée à la release livrée, puis figée', (await st()).local['PAY-15'].release === mvp
    && await p.locator('#forecast select[data-fcrel="PAY-15"]').isDisabled());
  await p.evaluate(() => { delete L('PAY-15').release; save(); render(); });
  const fc12 = !(await opts('#forecast select[data-fcrel="PAY-12"]')).includes(mvp);
  await view('roadmap');
  ok('Menus « Release » : une release livrée n’est plus proposée en rattachement', fc12 && !(await opts('select[data-rmrel="PAY-14"]')).includes(mvp));
  await p.evaluate(() => openDrawer('PAY-13'));
  ok('Détail du ticket : la release livrée n’est plus proposée', !(await opts('.drawer select[data-lrel]')).includes(mvp));
  // Sa release actuelle reste dans la liste (sinon le menu perdrait sa valeur) : « MVP (livrée) »
  await p.evaluate(() => { L('PAY-15').release = relById(S.slices[0].id).id; save(); render(); });
  const cur15 = await p.evaluate(() => { openDrawer('PAY-15'); const s = document.querySelector('.drawer select[data-lrel]'); return s ? [s.value, [...s.options].map(o => o.textContent.trim())] : null; });
  ok('Détail du ticket : la release actuelle (livrée) du ticket reste dans la liste', cur15 && cur15[0] === mvp && cur15[1].some(t => t.includes('(livrée)')), JSON.stringify(cur15));
  await p.evaluate(() => { delete L('PAY-15').release; save(); render(); openDrawer('PAY-13'); });
  await p.click('.drawer header [data-act="close-drawer"]');
  await p.evaluate(([k, id]) => relSet(k, id), ['PAY-13', mvp]);
  ok('Action refusée vers une release clôturée pour un ticket pas terminé', !(await st()).local['PAY-13'] || (await st()).local['PAY-13'].release !== mvp);
  await view('roadmap');
  const ms = p.locator('.tl-canvas .ms.rel', { hasText: 'MVP' });
  const msX = async d => p.evaluate(d => { const m = lastModel; return m.X(d) - 5; }, d);
  ok('Frise : jalon à la date de livraison (et non plus à la date prévue)', await ms.count() === 1 && (await ms.getAttribute('title')).includes(`Livrée le ${await day(-2)}`)
    && Math.abs(parseFloat(await ms.evaluate(e => e.style.left)) - await msX(await iso(-2))) < 1);
  ok('Frise : bandeau de la release avec sa date de livraison', (await p.locator('.tl-left .r.g').first().textContent()).includes(`livrée le ${await day(-2)}`));
  ok('Frise : release clôturée affichée « Terminée » (coche, jalon et bandeau en vert)', await ms.evaluate(e => !!e.firstElementChild && e.firstElementChild.matches('svg.ico')) && await p.locator('.tl-canvas .ms.rel.done').count() === 1
    && (await p.locator('.tl-left .r.g.done').first().textContent()).includes('Terminée') && await p.locator('.tl-left .r.g.done .lbl > svg.ico').count() === 1 && await p.locator('.tl-canvas .band.done').count() === 1
    && await p.locator('.tl-canvas .ms.rel:not(.done)').count() === (await p.evaluate(() => S.slices.filter(s => !relClosed(s) && relMarkDate(s)).length)));
  // Frise : Epic / Feature terminée (ici PAY-11 : stories toutes terminées, statut Jira encore en cours) en vert, avec ✓
  const b11 = p.locator('.tl-canvas .bar[data-bar="PAY-11"]'), b12 = p.locator('.tl-canvas .bar[data-bar="PAY-12"]');
  const row = k => p.locator('.tl-left .r', { has: p.locator('.key', { hasText: new RegExp(`^${k}$`) }) });
  ok('Frise : Epic / Feature terminée en vert avec une coche ✓ (barre et colonne de gauche)', (await b11.getAttribute('class')).split(/\s+/).includes('done')
    && await b11.locator('.tl-ck').count() === 1 && await row('PAY-11').locator('.tl-ck').count() === 1
    && (await b11.getAttribute('title')).includes('terminée'), await b11.getAttribute('class'));
  ok('Frise : Epic / Feature pas terminée ni verte ni cochée', !(await b12.getAttribute('class')).split(/\s+/).includes('done') && await b12.locator('.tl-ck').count() === 0
    && await row('PAY-12').locator('.tl-ck').count() === 0);
  ok('Frise : coche verte dans la colonne de gauche', await row('PAY-11').locator('.tl-ck').evaluate(e => getComputedStyle(e).color) === await p.evaluate(() => { const i = document.createElement('i'); i.style.color = 'var(--ok)'; document.body.appendChild(i); const c = getComputedStyle(i).color; i.remove(); return c; }));
  // Date de clôture Jira (champ « Résolu ») sous une Epic / Feature terminée : frise (colonne de gauche), détail, prévision
  const res3 = await p.evaluate(() => S.issues['PAY-3'].resolved);
  ok('Champ « Résolu » lu dans Jira', /^\d{4}-\d{2}-\d{2}$/.test(res3 || '') && await p.evaluate(() => /resolutiondate/.test(jiraSync.toString())), res3);
  ok('Frise : « Clôturée le … » sous le titre d’une Epic clôturée dans Jira', (await row('PAY-3').locator('.tl-closed').textContent()) === `Clôturée le ${await p.evaluate(d => frDate(d), res3)}`);
  ok('Frise : « À clôturer dans Jira » sous une Feature aux stories terminées, statut Jira encore en cours', (await row('PAY-11').locator('.tl-closed.todo').textContent()) === 'À clôturer dans Jira'
    && await row('PAY-12').locator('.tl-closed').count() === 0);
  await p.evaluate(() => { S.issues['PAY-10'].resolved = addDays(todayS(), -3); jiraDirty = true; save(); render(); });
  ok('Prévision : date de clôture Jira sous « Terminée »', (await item('PAY-10')).state.includes(`Terminée`) && (await item('PAY-10')).state.includes(`Clôturée le ${await day(-3)}`)
    && (await item('PAY-11')).state.includes('À clôturer dans Jira'), JSON.stringify(await item('PAY-10')));
  await p.evaluate(() => openDrawer('PAY-10'));
  ok('Détail du ticket : « Clôture Jira »', (await p.textContent('.drawer .kv')).includes(`Clôture Jira`) && (await p.textContent('.drawer .kv')).includes(`Clôturée le ${await day(-3)}`));
  await p.click('.drawer header [data-act="close-drawer"]');
  await view('roadmap');
  await p.locator('.tl-wrap').screenshot({ path: SHOT + '/05-roadmap-terminee.png' });
  // Accueil, « Prochains jalons » : release livrée depuis moins de 30 jours en tête, texte vert, « Livrée le … »
  await p.evaluate(() => { S.milestones.push({ id: 'ms-test', label: 'Démo client', date: addDays(todayS(), 5), kind: 'Démo' }); save(); });
  await tab('home');
  const okColor = await p.evaluate(() => { const i = document.createElement('i'); i.style.color = 'var(--ok)'; document.body.appendChild(i); const c = getComputedStyle(i).color; i.remove(); return c; });
  let hm = p.locator('#home-milestones .home-ms-done');
  ok('Accueil : release livrée dans « Prochains jalons », avec sa date de livraison', await hm.count() === 1 && (await hm.textContent()).includes('MVP') && await hm.locator('b svg.ico').count() === 1
    && (await hm.textContent()).includes(`Livrée le ${await day(-2)}`) && (await p.locator('#home-milestones li').first().getAttribute('class')) === 'home-ms-done', await hm.count() ? await hm.textContent() : '');
  ok('Accueil : release livrée en texte vert, différent des autres jalons', await hm.evaluate(e => getComputedStyle(e).color) === okColor
    && await p.locator('#home-milestones li:not(.home-ms-done)').first().evaluate(e => getComputedStyle(e).color) !== okColor);
  await p.locator('#home-milestones').screenshot({ path: SHOT + '/06-accueil-jalons.png' });
  await p.evaluate(id => { relById(id).delivered = addDays(todayS(), -40); save(); render(); }, mvp);
  ok('Accueil : release livrée il y a plus de 30 jours, plus affichée', await p.locator('#home-milestones .home-ms-done').count() === 0 && !(await p.textContent('#home-milestones')).includes('MVP'));
  await p.evaluate(([id, d]) => { relById(id).delivered = d; S.milestones = S.milestones.filter(m => m.id !== 'ms-test'); save(); render(); }, [mvp, await iso(-2)]);
  await tab('roadmap');

  // Ticket rouvert dans Jira après la clôture : la release reste clôturée, le travail est signalé et non prévu
  await setCat(['PAY-11'], 'indeterminate');
  r = await rel(mvp); it = await item('PAY-11');
  ok('Ticket rouvert après livraison : release toujours « Terminée », ligne avertie', r.light === 'done' && r.date.startsWith(`Livrée le ${await day(-2)}`) && r.date.includes('rouverts après livraison'), JSON.stringify(r));
  ok('Ticket rouvert après livraison : Feature signalée, menu actif pour la déplacer', it.light === 'reopened' && it.state.includes('Rouverte après livraison') && it.date === '–'
    && await p.locator('#forecast select[data-fcrel="PAY-11"]').isEnabled(), JSON.stringify(it));
  const endAfter = await p.evaluate(() => relPlan().end.get('PAY-12'));
  const own12 = await p.evaluate(() => Object.values(S.issues).filter(i => i.parent === 'PAY-12' && i.cat !== 'done').reduce((a, i) => a + (num(i.sp) || 0), 0));
  ok('Travail rouvert non prévu : la release suivante ne l’attend pas', endAfter === own12 && endBefore === endAfter && !(await p.evaluate(() => relPlan().steps.some(s => s.i.parent === 'PAY-11'))),
    JSON.stringify([endBefore, endAfter, own12]));
  ok('Plus de voyant « Hors prévision »', !(await p.textContent('#forecast')).includes('Hors prévision') && !('out' in await p.evaluate(() => FC_LIGHTS)));
  await p.evaluate(() => window.scrollTo(0, 0));
  await view('roadmap');
  await p.screenshot({ path: SHOT + '/02-frise.png' });
  await view('releases');
  await p.locator('#forecast').screenshot({ path: SHOT + '/03-cloturee-clair.png' });
  await p.emulateMedia({ colorScheme: 'dark' });
  lk = await look();
  ok('Fond vert pâle lisible en sombre', lk.bg === lk.want && lk.bg === 'rgb(29, 51, 36)' && lk.opacity === '1', JSON.stringify(lk));
  await p.locator('#forecast').screenshot({ path: SHOT + '/04-cloturee-sombre.png' });
  await p.emulateMedia({ colorScheme: 'light' });
  await setCat(['PAY-11'], 'done');

  // 6. Release sans Epic / Feature rattachée (Release 3) : clôture refusée partout (bouton, fenêtre, fonction, « Gérer les releases »)
  const btn3 = p.locator(`#forecast [data-act="rel-close"][data-id="${r3}"]`);
  ok('Release vide : « Clôturer » inactif, infobulle « Aucune Epic / Feature rattachée »', await btn3.isDisabled()
    && (await btn3.getAttribute('title')).includes('Clôture impossible : Aucune Epic / Feature rattachée') && (await rel(r3)).light === 'empty', await btn3.getAttribute('title'));
  await p.evaluate(id => relCloseModal(id), r3);
  ok('Release vide : fenêtre « Clôturer » refusée', await p.locator('.modal').count() === 0 && (await p.textContent('#toast')).includes('Clôture impossible : Aucune Epic / Feature rattachée'));
  ok('Release vide : fonction d’enregistrement refusée', await p.evaluate(id => relSetDelivered(relById(id), '2026-01-01'), r3) === false && (await st()).slices[2].delivered === '');
  await p.click('#forecast [data-act="sm-slices"]');
  await p.fill(`.modal [data-slicedeliv="${r3}"]`, await iso(-1));
  await p.locator(`.modal [data-slicedeliv="${r3}"]`).dispatchEvent('change');
  ok('Release vide : « Gérer les releases » refuse la saisie, champ vidé', await p.inputValue(`.modal [data-slicedeliv="${r3}"]`) === '' && (await st()).slices[2].delivered === '');
  await p.click('.modal footer .btn');
  await view('roadmap');
  await p.evaluate(id => relModal(id), r3);
  ok('Release vide : fenêtre du jalon, refus annoncé', (await p.textContent('.modal #rel-block')).includes('Aucune Epic / Feature rattachée'));
  await p.fill('.modal #rel-deliv', await iso(-1));
  await p.locator('.modal footer button', { hasText: 'Enregistrer' }).click();
  ok('Release vide : fenêtre du jalon, saisie refusée', await p.locator('.modal #rel-deliv').count() === 1 && (await st()).slices[2].delivered === '');
  await p.locator('.modal footer button', { hasText: 'Annuler' }).click();
  await view('releases');

  // 6 bis. Clôture depuis « Gérer les releases » (Release 3, une Feature terminée rattachée), puis effacement = réouverture annoncée
  await p.evaluate(([k, id]) => relSet(k, id), ['PAY-16', r3]);
  await p.click('#forecast [data-act="sm-slices"]');
  ok('Gérer les releases : champ « Date de livraison » rempli pour la release clôturée', await p.inputValue(`.modal [data-slicedeliv="${mvp}"]`) === await iso(-2)
    && (await p.locator(`.modal [data-slicedeliv="${r3}"]`).getAttribute('aria-label')).includes('Date de livraison'));
  await p.fill(`.modal [data-slicedeliv="${r3}"]`, await iso(-1));
  await p.locator(`.modal [data-slicedeliv="${r3}"]`).dispatchEvent('change');
  await p.screenshot({ path: SHOT + '/05-gerer-releases.png' });
  await p.click('.modal footer .btn');
  r = await rel(r3);
  ok('Clôture depuis « Gérer les releases »', (await st()).slices[2].delivered === await iso(-1) && r.light === 'done' && r.date.startsWith(`Livrée le ${await day(-1)}`), JSON.stringify(r));
  await p.click('#forecast [data-act="sm-slices"]');
  ok('Pas d’avertissement tant que la date reste', await p.locator(`.modal [data-sid="${r3}"] .sl-reopen`).isHidden());
  await p.fill(`.modal [data-slicedeliv="${r3}"]`, '');
  await p.locator(`.modal [data-slicedeliv="${r3}"]`).dispatchEvent('input');
  await p.locator(`.modal [data-slicedeliv="${r3}"]`).dispatchEvent('change');
  const warn = p.locator(`.modal [data-sid="${r3}"] .sl-reopen`);
  ok('Date de livraison effacée : avertissement « sera rouverte »', await warn.isVisible() && (await warn.textContent()).includes('rouverte'));
  await p.click('.modal footer .btn');
  ok('Effacée : release rouverte, et annoncée', (await st()).slices[2].delivered === '' && (await rel(r3)).light !== 'done' && (await p.textContent('#toast')).includes('rouverte'));

  // 7. Clôture depuis la fenêtre du jalon (Release 2, sa Feature terminée)
  await setCat(['PAY-12'], 'done');
  await p.fill(`#forecast [data-reldate="${r2}"]`, await iso(40));
  await p.locator(`#forecast [data-reldate="${r2}"]`).dispatchEvent('change');
  await view('roadmap');
  await p.locator('.tl-canvas .ms.rel', { hasText: 'Release 2' }).click();
  ok('Fenêtre du jalon : champ « Date de livraison » vide, pas de refus annoncé', await p.inputValue('.modal #rel-deliv') === '' && (await p.textContent('.modal .body')).includes('Date de livraison')
    && await p.locator('.modal #rel-block').count() === 0);
  await p.fill('.modal #rel-deliv', await iso(-1));
  await p.screenshot({ path: SHOT + '/06-fenetre-jalon.png' });
  await p.locator('.modal footer button', { hasText: 'Enregistrer' }).click();
  r = await rel(r2);
  const ms2 = p.locator('.tl-canvas .ms.rel', { hasText: 'Release 2' });
  ok('Clôture depuis le jalon : date de livraison, voyant « Terminée », date prévue gardée', (await st()).slices[1].delivered === await iso(-1) && (await st()).slices[1].date === await iso(40) && r.light === 'done', JSON.stringify(r));
  await view('roadmap');
  ok('Jalon déplacé à la date de livraison', (await ms2.getAttribute('title')).includes(`Livrée le ${await day(-1)}`)
    && Math.abs(parseFloat(await ms2.evaluate(e => e.style.left)) - await msX(await iso(-1))) < 1);
  await ms2.click();
  await p.fill('.modal #rel-deliv', '');
  await p.locator('.modal #rel-deliv').dispatchEvent('input');
  ok('Fenêtre du jalon : effacer annonce la réouverture', await p.locator('.modal #rel-reopen').isVisible() && (await p.textContent('.modal #rel-reopen')).includes('rouverte'));
  await p.locator('.modal footer button', { hasText: 'Annuler' }).click();
  ok('Annuler : la release reste clôturée', (await st()).slices[1].delivered === await iso(-1));

  // 7 bis. Nom d'une release clôturée : figé (fenêtre du jalon et fonction), redevient modifiable une fois rouverte
  await ms2.click();
  ok('Release clôturée : champ « Nom » inactif dans la fenêtre du jalon', await p.locator('.modal #rel-name').isDisabled());
  await p.fill('.modal #rel-deliv', '');
  await p.locator('.modal #rel-deliv').dispatchEvent('input');
  ok('Date de livraison effacée : le nom redevient modifiable', await p.locator('.modal #rel-name').isEnabled());
  await p.fill('.modal #rel-deliv', await iso(-1));
  await p.locator('.modal #rel-deliv').dispatchEvent('input');
  ok('Date de livraison remise : le nom est de nouveau figé', await p.locator('.modal #rel-name').isDisabled());
  await p.locator('.modal footer button', { hasText: 'Annuler' }).click();
  const refus = await p.evaluate(id => { const r = relById(id); return [relRename(r, 'Autre'), r.name, document.getElementById('toast').textContent]; }, r2);
  ok('Fonction : renommer une release clôturée est refusé, message en français', refus[0] === false && refus[1] === 'Release 2'
    && refus[2].includes('Rouvrez-la') && refus[2].includes('date de livraison') && (await st()).slices[1].name === 'Release 2', JSON.stringify(refus));
  ok('Fonction : une release ouverte se renomme', await p.evaluate(id => { const r = relById(id); return [relRename(r, 'Release 3 bis'), r.name]; }, r3).then(x => x[0] === true && x[1] === 'Release 3 bis'));
  await p.evaluate(id => relRename(relById(id), 'Release 3'), r3);

  // 8. Reprise d'anciennes données sans date de livraison (ou abîmée), et données gardées au rechargement
  await p.evaluate(async () => {
    const s = clone(Object.assign({}, S)); delete s.issues; delete s.order;
    s.slices = s.slices.map((x, n) => n === 0 ? { id: x.id, name: x.name, date: x.date, delivered: x.delivered } : n === 1 ? { id: x.id, name: x.name } : Object.assign({}, x, { delivered: 'pas une date' }));
    s.slices.push({ id: 'vide-livree', name: 'Ancienne release', date: '', delivered: addDays(todayS(), -30) });
    await DB.put('state', 'main', s);
  });
  await p.reload(); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on');
  const sl = (await st()).slices;
  ok('Reprise : date de livraison gardée, absente ou abîmée → release ouverte', sl[0].delivered === await iso(-2) && sl[1].delivered === '' && sl[2].delivered === '', JSON.stringify(sl));
  await tab('releases');
  ok('Reprise : la release sans date de livraison n’est pas terminée', (await rel(r2)).light !== 'done' && (await rel(mvp)).light === 'done');
  ok('Release vide déjà clôturée (données existantes) : reste clôturée', (await st()).slices[3].delivered === await iso(-30) && (await rel('vide-livree')).light === 'done'
    && (await rel('vide-livree')).date.startsWith(`Livrée le ${await day(-30)}`) && await p.locator('#forecast [data-act="rel-close"][data-id="vide-livree"]').count() === 0, JSON.stringify(await rel('vide-livree')));
  ok('Release vide déjà clôturée : sa date de livraison reste modifiable', await p.evaluate(d => relSetDelivered(relById('vide-livree'), d), await iso(-29)) === true
    && (await st()).slices[3].delivered === await iso(-29));

  // 9. Nom échappé dans la fenêtre « Clôturer »
  await p.evaluate(id => { relById(id).name = '<b>R2</b>'; save(); render(); }, r2);
  await p.click(`#forecast [data-act="rel-close"][data-id="${r2}"]`);
  ok('Nom de release échappé dans la fenêtre « Clôturer »', (await p.textContent('.modal header')).includes('<b>R2</b>') && await p.locator('.modal b:text-is("R2")').count() === 0);
  await p.locator('.modal footer button', { hasText: 'Annuler' }).click();

  // 10. Lecture seule
  const log = (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf');
  ok('Aucune écriture vers Jira', log.length > 0 && log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
