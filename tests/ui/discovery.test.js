const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/discovery', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
// Journal des requêtes reçues par le faux serveur (route de test /__test/log)
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const log = readLog;
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 1000 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const confirm = () => p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  // Onglet : directement, ou via son menu (ouvert au survol)
  // Fond attendu en thème sombre : celui du jeton --panel (css/prism.css), qui ne doit pas être le blanc du thème clair
  const panelBg = () => p.evaluate(() => { const d = document.createElement('div'); d.style.background = 'var(--panel)'; document.body.appendChild(d);
    const c = getComputedStyle(d).backgroundColor; d.remove(); return c === 'rgb(255, 255, 255)' ? 'thème clair appliqué' : c; });
  const tab = async t => { const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const st = () => p.evaluate(() => S);
  const fiche = async () => (await st()).discovery[0];
  const closeCut = () => p.evaluate(() => { const k = discCur().analysisKey; if (!ivcOpenFor(k)) S.invClosed.unshift({ id: uid(), featureKey: k, title: '', at: new Date().toISOString(), reopenedAt: '', stories: [], rejectedByQuality: [], requirements: [], coverage: [] }); save(); render(); });
  const pathOn = async () => (await p.locator('.disc-path li.on').count()) === 1 ? (await p.textContent('.disc-path li.on')).trim() : '';
  // État de chaque étape du parcours : done (faite), todo (sautée, à compléter), on (prochaine à faire), '' (à venir)
  const pathStates = () => p.$$eval('.disc-path li', l => l.map(x => x.classList.contains('done') ? 'done' : x.classList.contains('todo') ? 'todo' : x.classList.contains('on') ? 'on' : '').join(','));
  const pill = name => p.locator('.disc-item', { hasText: name }).locator('.disc-st.done');
  const pathEnd = async () => (await p.locator('#disc-end').count()) ? (await p.textContent('#disc-end')).trim() : '';
  const clip = async () => { await p.waitForTimeout(300); return p.evaluate(() => navigator.clipboard.readText()); };
  // Décision go/no-go : passer à « Validée » ou « Abandonnée » ouvre une modale (raison, date, hypothèses justificatives)
  const decide = async (status, reason, date) => {
    await p.selectOption('[data-disc="status"]', status); await p.waitForSelector('#disc-dec');
    await p.fill('#disc-dec-reason', reason); if (date) await p.fill('#disc-dec-date', date);
    await p.locator('.modal-back button', { hasText: 'Enregistrer la décision' }).click(); await p.waitForSelector('#disc-dec', { state: 'detached' });
  };

  // 0. Connexion Jira et lecture du backlog (pour relier une fiche à une Feature)
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });

  // 1. Onglet et fiche vide
  ok('Menu « Discovery » du bandeau, entrée « Fiches de cadrage »', (await p.textContent('nav.tabs .tab-group[data-group="discovery"] .tab-group-btn')).includes('Discovery')
    && (await p.textContent('nav.tabs button[data-tab="discovery"]')).trim() === 'Fiches de cadrage');
  const topH = await p.evaluate(() => $('header.top').getBoundingClientRect().height);
  ok('Bandeau sur une seule ligne (1 500 px) avec l’onglet Discovery', topH < 70, topH + ' px');
  await tab('discovery');
  const pathTxt = await p.locator('.disc-path li').allTextContents();
  const accroche = (await p.textContent('#view .sub')).trim();
  ok('Parcours en 4 étapes et accroche courte de l’onglet', (await p.locator('.disc-path li').count()) === 4
    && ['Cadrer', 'Valider', 'Créer dans Jira', 'Découper en User Stories'].every((t, i) => pathTxt[i].includes(t))
    && accroche === 'Cadrez une opportunité et prouvez-la avant d’en faire un ticket Feature dans Jira.', pathTxt.join(' | ') + ' / ' + accroche);
  ok('Aucune fiche : étapes non cliquables, pas de barre de repères', await p.locator('.disc-path [data-act="disc-go"]').count() === 0 && await p.locator('.disc-nav').count() === 0);
  ok('Aucune fiche : aucune étape en évidence', await p.locator('.disc-path li.on').count() === 0);
  ok('Aucune fiche : message et bouton de création', (await p.textContent('#view')).includes('Aucune fiche de cadrage') && await p.locator('[data-act="disc-new"]').count() >= 1);
  await p.locator('[data-act="disc-new"]').first().click();
  let s = await st();
  ok('Nouvelle fiche créée, statut « À explorer »', s.discovery.length === 1 && s.discovery[0].status === 'explore' && await p.locator('[data-disc="title"]').count() === 1);
  ok('Nouvelle fiche : étape ① Cadrer en évidence', (await pathOn()).includes('Cadrer'), await pathOn());
  ok('Passage à la Delivery : la fiche deviendra une Feature', (await p.textContent('.disc-edit')).includes('Cette fiche deviendra un ticket Feature dans Jira'));

  // 2. Saisie de la fiche
  await p.fill('[data-disc="title"]', 'Paiement fractionné');
  ok('Le titre se met à jour dans la liste pendant la frappe', (await p.textContent('.disc-list')).includes('Paiement fractionné'));
  await p.fill('[data-disc="problem"]', 'Les clients abandonnent leur panier au-delà de 300 €.');
  await p.fill('[data-disc="persona"]', 'Client particulier, achat ponctuel');
  await p.fill('[data-disc="when"]', 'mon panier dépasse mon budget du mois');
  await p.fill('[data-disc="want"]', 'étaler le paiement');
  await p.fill('[data-disc="so"]', 'acheter sans attendre');
  await p.fill('[data-disc="outcome"]', 'Moins d’abandons de panier au-delà de 300 €');
  await p.fill('[data-disc="solution"]', 'Paiement en trois fois sans frais');
  await p.fill('[data-disc="outOfScope"]', 'Paiement en dix fois\nClients professionnels');
  await p.fill('[data-disc="success"]', 'Taux d’abandon < 20 %\n5 % des commandes en trois fois');
  ok('Aperçu du job à accomplir', (await p.textContent('#disc-job')).includes('Quand mon panier dépasse mon budget du mois, je veux étaler le paiement, afin d’acheter sans attendre.'), await p.textContent('#disc-job'));
  await p.selectOption('[data-disc="status"]', 'test');
  s = await st();
  ok('Champs enregistrés dans S.discovery', s.discovery[0].title === 'Paiement fractionné' && s.discovery[0].job.want === 'étaler le paiement' && s.discovery[0].status === 'test' && s.discovery[0].success.includes('5 %'));
  ok('Statut affiché dans la liste', (await p.textContent('.disc-list')).includes('En test'));
  ok('Fiche non validée : avertissement non bloquant', (await p.textContent('#disc-warn')).includes('pas encore « Validée »') && await p.locator('[data-act="disc-copy"]').isEnabled() && await p.locator('[data-act="disc-cut"]').isEnabled());
  ok('En test : toujours à l’étape ① Cadrer', (await pathOn()).includes('Cadrer'));
  await p.fill('[data-disc="persona"]', 'Client particulier, achat ponctuel en ligne');
  await p.waitForTimeout(600);   // enregistrement différé pendant la frappe (saveSoon)
  await p.reload(); await p.waitForSelector('nav.tabs button.on');
  await tab('discovery');
  s = await st();
  ok('Fiche conservée après rechargement (frappe enregistrée)', s.discovery.length === 1 && s.discovery[0].persona === 'Client particulier, achat ponctuel en ligne' && (await p.inputValue('[data-disc="problem"]')).includes('300 €'), JSON.stringify(s.discovery).slice(0, 300));
  await p.screenshot({ path: SHOT + '/01-fiche.png', fullPage: true });

  // 2 bis. Repères de la fiche : étapes cliquables, barre collante (parties et actions principales)
  const navTxt = (await p.locator('.disc-nav [data-act="disc-go"]').allTextContents()).map(t => t.trim());
  ok('Barre de repères : une entrée par partie de la fiche (pas de bilan sans ticket livré)',
    navTxt.join('|') === 'Problème|Job|Résultat|Solution|Comportements|Critères|Entretiens|Hypothèses|Décisions|Delivery', navTxt.join('|'));
  ok('Barre de repères : actions principales, sans doublon', await p.locator('.disc-nav [data-act="disc-copy"]').count() === 1 && await p.locator('.disc-nav [data-act="disc-cut"]').count() === 1
    && await p.locator('[data-act="disc-copy"]').count() === 1 && await p.locator('[data-act="disc-cut"]').count() === 1);
  // Position d'une partie : son haut doit arriver juste sous la barre collante (elle-même sous le bandeau)
  // (ou aussi haut que possible quand la page est au bout de son défilement : gap renvoie alors 0)
  // Chaque partie entièrement visible dans la barre, jamais sous les actions, même dans une fiche étroite
  const navAllVisible = () => p.evaluate(() => { const box = $('.disc-nav-links').getBoundingClientRect(), acts = $('.disc-nav-acts').getBoundingClientRect();
    return $$('.disc-nav-a').every(a => { const r = a.getBoundingClientRect(); return r.width > 0 && r.left >= box.left - 1 && r.right <= box.right + 1 && r.right <= acts.left + 1; }); });
  const vp0 = p.viewportSize();
  for (const w of [1500, 1280, 1100]) { await p.setViewportSize({ width: w, height: vp0.height }); ok(`Barre de repères à ${w} px : toutes les parties visibles, aucune sous « Copier pour Jira »`, await navAllVisible()); }
  await p.setViewportSize(vp0);
  const partGap = k => p.evaluate(k => { const a = $(`.disc-edit [data-anchor="${k}"]`).getBoundingClientRect().top, n = $('.disc-nav').getBoundingClientRect().bottom;
    const end = Math.abs(scrollY + innerHeight - document.documentElement.scrollHeight) <= 2; return end && a >= n - 1 && a < innerHeight ? 0 : Math.round(a - n); }, k);
  const navOn = async () => (await p.locator('.disc-nav [data-act="disc-go"].on').allTextContents()).map(t => t.trim()).join(',');
  const navStuck = () => p.evaluate(() => { const n = $('.disc-nav').getBoundingClientRect(), h = $('header.top').getBoundingClientRect(); return Math.abs(n.top - h.bottom) <= 2 && n.bottom <= innerHeight; });
  const inView = sel => p.evaluate(sel => { const r = $(sel).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.width > 0; }, sel);
  ok('Étapes du parcours cliquables (fiche affichée)', await p.locator('.disc-path li [data-act="disc-go"]').count() === 4);
  await p.locator('.disc-path li').nth(1).locator('[data-act="disc-go"]').click();
  let gap = await partGap('hyp');
  ok('Clic sur ② Valider : défile jusqu’aux hypothèses, mises en évidence dans la barre', gap >= 0 && gap <= 16 && await navOn() === 'Hypothèses' && await p.evaluate(() => scrollY > 300), `écart ${gap} px, ${await navOn()}`);
  ok('Après défilement : la barre reste visible sous le bandeau', await navStuck());
  ok('Après défilement : « Copier pour Jira » et « Découper » atteignables sans redescendre', await inView('[data-act="disc-copy"]') && await inView('[data-act="disc-cut"]'));
  await p.locator('.disc-path li').nth(2).locator('[data-act="disc-go"]').click();
  gap = await partGap('delivery');
  ok('Clic sur ③ Créer dans Jira : défile jusqu’au passage à la Delivery', (await p.evaluate(() => { const r = $('.disc-edit [data-anchor="delivery"]').getBoundingClientRect(); return r.top >= $('.disc-nav').getBoundingClientRect().bottom - 1 && r.top < innerHeight; }))
    && await navOn() === 'Delivery', `écart ${gap} px, ${await navOn()}`);
  await p.locator('.disc-path li').nth(0).locator('[data-act="disc-go"]').click();
  gap = await partGap('problem');
  ok('Clic sur ① Cadrer : défile jusqu’au problème', gap >= 0 && gap <= 16 && await navOn() === 'Problème', `écart ${gap} px, ${await navOn()}`);
  await p.locator('.disc-nav [data-act="disc-go"]', { hasText: 'Décisions' }).click();
  gap = await partGap('dec');
  ok('Barre : clic sur « Décisions » mène à la partie', gap >= 0 && gap <= 16 && await navOn() === 'Décisions', `écart ${gap} px, ${await navOn()}`);
  // Défilement à la main : la partie visible est mise en évidence
  await p.evaluate(() => { const n = $('.disc-nav'); scrollTo(0, $('.disc-edit [data-anchor="outcome"]').getBoundingClientRect().top + scrollY - $('header.top').offsetHeight - n.offsetHeight - 4); });
  await p.waitForFunction(() => { const a = $('.disc-nav .on'); return a && a.textContent.trim() === 'Résultat'; }, null, { timeout: 2000 }).catch(() => {});
  ok('Défilement à la main : la partie visible est mise en évidence', await navOn() === 'Résultat' && await navStuck(), await navOn());
  await p.mouse.wheel(0, 250); await p.waitForTimeout(300);
  const onAfter = await navOn();
  ok('Défilement à la main : la mise en évidence suit', onAfter && onAfter !== 'Résultat' && ['Solution', 'Comportements'].includes(onAfter), onAfter);
  await p.click('.disc-nav [data-act="disc-copy"]');
  ok('« Copier pour Jira » depuis la barre : description copiée', (await clip()).startsWith('Paiement fractionné\n\nProblème\n'));
  await p.evaluate(() => { $('#toast').innerHTML = ''; });
  await p.locator('.disc-nav [data-act="disc-go"]', { hasText: 'Hypothèses' }).click();
  await p.screenshot({ path: SHOT + '/01-fiche-reperes.png' });
  await p.emulateMedia({ colorScheme: 'dark' });
  const navBg = await p.evaluate(() => getComputedStyle($('.disc-nav')).backgroundColor);
  ok('Barre de repères : thème sombre (variables du thème)', navBg === await panelBg(), navBg);
  await p.screenshot({ path: SHOT + '/01-fiche-reperes-sombre.png' });
  await p.emulateMedia({ colorScheme: 'light' });
  // Petit écran : pas de sommaire latéral, barre repliable
  await p.setViewportSize({ width: 390, height: 640 });
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(100);
  const mob = await p.evaluate(() => ({ page: document.documentElement.scrollWidth, nav: $('.disc-nav').getBoundingClientRect().width, links: getComputedStyle($('.disc-nav-links')).display, tog: getComputedStyle($('.disc-nav-tog')).display }));
  ok('Petit écran : barre repliée, sans débordement de la page', mob.page <= 390 && mob.nav <= 390 && mob.links === 'none' && mob.tog !== 'none', JSON.stringify(mob));
  await p.click('.disc-nav-tog');
  ok('Petit écran : le bouton déplie la liste des parties', await p.locator('.disc-nav-links').isVisible() && (await p.getAttribute('.disc-nav-tog', 'aria-expanded')) === 'true');
  await p.screenshot({ path: SHOT + '/01-fiche-reperes-mobile-ouvert.png' });
  await p.locator('.disc-nav [data-act="disc-go"]', { hasText: 'Critères' }).click();
  gap = await partGap('success');
  ok('Petit écran : un choix mène à la partie et replie la liste', gap >= 0 && gap <= 16 && !(await p.locator('.disc-nav-links').isVisible()) && await navStuck()
    && (await p.textContent('.disc-nav-tog')).includes('Critères'), `écart ${gap} px`);
  ok('Petit écran : actions atteignables, sans débordement', await inView('.disc-nav [data-act="disc-copy"]') && await inView('.disc-nav [data-act="disc-cut"]')
    && await p.evaluate(() => document.documentElement.scrollWidth) <= 390);
  await p.screenshot({ path: SHOT + '/01-fiche-reperes-mobile.png' });
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.screenshot({ path: SHOT + '/01-fiche-reperes-mobile-sombre.png' });
  await p.emulateMedia({ colorScheme: 'light' });
  await p.setViewportSize({ width: 1500, height: 1000 });
  await p.evaluate(() => scrollTo(0, 0));
  ok('Repères : rien n’a changé dans la fiche', JSON.stringify((await st()).discovery[0]) === JSON.stringify(s.discovery[0]));

  // 3. Copier pour Jira
  await p.click('[data-act="disc-copy"]');
  const c1 = await clip();
  ok('Copier pour Jira : description de Feature mise en forme', ['Problème', 'Les clients abandonnent', 'Persona', 'Job à accomplir', 'Quand mon panier dépasse', 'Résultat visé', 'Solution retenue', 'Hors périmètre', '- Paiement en dix fois', 'Critères de succès', '- Taux d’abandon < 20 %'].every(t => c1.includes(t)), c1.slice(0, 200));
  ok('Copier pour Jira : titre de la fiche en première ligne', c1.startsWith('Paiement fractionné\n\nProblème\n'), c1.slice(0, 60));
  const h1 = await p.evaluate(() => [discCopyHtml(discCur()), discHtml(discCur())]);
  ok('Copie mise en forme : titre en tête', h1[0] === '<h2>Paiement fractionné</h2>' + h1[1], h1[0].slice(0, 60));
  await decide('valid', 'Entretiens concluants');
  ok('Validée : ① et ② faites, ③ à faire, plus d’avertissement', (await pathStates()) === 'done,done,on,' && (await pathOn()).includes('Créer dans Jira') && await p.locator('#disc-warn').count() === 0, await pathStates());
  ok('Fiche non découpée : ni pastille ni ligne de fin', await pill('Paiement fractionné').count() === 0 && (await pathEnd()) === '');
  await p.screenshot({ path: SHOT + '/00-parcours.png', fullPage: true });

  // 4. Découper en User Stories
  await p.click('[data-act="disc-cut"]');
  await p.waitForSelector('nav.tabs button.on[data-tab="invest"]', { state: 'attached' });
  const input = await p.inputValue('[data-iv="input"]');
  ok('Découpage INVEST pré-rempli en description libre', input.startsWith('Feature : Paiement fractionné') && input.includes('Les clients abandonnent') && input.includes('Critères de succès'), input.slice(0, 80));
  await p.click('[data-act="iv-go"]');
  await p.waitForSelector('.iv-story', { timeout: 20000 });
  s = await st();
  const ak = await p.evaluate(() => IV.cur.featureKey);
  ok('Clé de l’analyse mémorisée sur la fiche', s.discovery[0].analysisKey === ak && !!s.analyses[ak], ak);
  const ivMsg1 = await p.evaluate(() => IV.msg.kind + ' ' + IV.msg.text);
  ok('Découpage INVEST : rattaché à la fiche, reste la clé Jira', ivMsg1.includes('Découpage rattaché à la fiche « Paiement fractionné » ; reste à compléter : clé Jira du ticket Feature') && !ivMsg1.includes('Discovery terminée'), ivMsg1);
  ok('Requête d’analyse : texte de la fiche', (await log()).filter(l => l.p === '/api/invest/analyze').pop().body.input === input);
  await tab('discovery');
  ok('La fiche indique son découpage', (await p.textContent('#view')).includes('2 US'));
  ok('Découpage lancé mais pas terminé : ④ pas faite (le figement la valide), ③ en cours', (await pathStates()) === 'done,done,on,', await pathStates());
  ok('Découpé sans clé Jira : pas de pastille, la ligne dit ce qui manque', await pill('Paiement fractionné').count() === 0
    && (await pathEnd()).includes('Découpage lancé ; reste à compléter : clé Jira du ticket Feature, découpage à terminer'), await pathEnd());
  await p.screenshot({ path: SHOT + '/05-a-completer.png', fullPage: true });
  // Fiche modifiée : le découpage précédent est retrouvé
  await p.fill('[data-disc="problem"]', 'Les clients abandonnent leur panier au-delà de 250 €.');
  await p.click('[data-act="disc-cut"]');
  await p.waitForSelector('nav.tabs button.on[data-tab="invest"]', { state: 'attached' });
  ok('Fiche modifiée : son découpage est retrouvé', await p.locator('.iv-side .iv-toc-i').count() === 2 && (await p.inputValue('[data-iv="input"]')).includes('250 €'));
  ok('Fiche modifiée : invitation à relancer', (await p.textContent('#view')).includes('La fiche a changé'));

  // 5. Clé Jira de la Feature et lien depuis le tiroir
  await tab('discovery');
  await p.fill('[data-disc="jiraKey"]', ' pay-10 '); await p.locator('[data-disc="jiraKey"]').blur();
  s = await st();
  ok('Clé Jira saisie, normalisée', s.discovery[0].jiraKey === 'PAY-10' && (await p.inputValue('[data-disc="jiraKey"]')) === 'PAY-10');
  await closeCut();
  ok('Validée + clé + découpage terminé : frise entièrement validée, sans recharger', (await pathStates()) === 'done,done,done,done', await pathStates());
  ok('Discovery terminée : pastille dans la liste et ligne de fin', await pill('Paiement fractionné').count() === 1 && (await pill('Paiement fractionné').textContent()) === 'Discovery terminée'
    && (await pathEnd()).startsWith('Discovery terminée') && (await pathEnd()).includes('2 US'), await pathEnd());
  await p.screenshot({ path: SHOT + '/06-terminee.png', fullPage: true });
  // Fiche complète : pour relancer le découpage, il faut d'abord le rouvrir ; l'analyse relancée n'est pas terminée
  await p.evaluate(() => { ivcOpenFor(discCur().analysisKey).reopenedAt = new Date().toISOString(); save(); render(); });
  await p.click('[data-act="disc-cut"]');
  await p.waitForSelector('nav.tabs button.on[data-tab="invest"]', { state: 'attached' });
  await p.click('[data-act="iv-go"]');
  await p.waitForFunction(() => !IV.running && IV.msg && IV.msg.kind === 'ok', null, { timeout: 20000 });
  const ivMsg2 = await p.evaluate(() => IV.msg.kind + ' ' + IV.msg.text);
  ok('Découpage INVEST relancé d’une fiche complète : il reste à le terminer', ivMsg2.includes('reste à compléter : découpage à terminer') && !ivMsg2.includes('clé Jira'), ivMsg2);
  await closeCut();
  await tab('discovery');
  ok('Feature reconnue dans le backlog', (await p.textContent('#disc-jira')).includes('Paiement QR code'));
  await p.click('#disc-jira [data-act="open"]');
  await p.waitForSelector('.drawer');
  ok('Le tiroir de la Feature affiche « Cadrage Discovery »', (await p.textContent('.drawer')).includes('Cadrage Discovery'));
  await p.screenshot({ path: SHOT + '/02-tiroir.png' });
  await p.click('.drawer header [data-act="close-drawer"]');
  await tab('wsjf');
  await p.locator('button.key', { hasText: /^PAY-10$/ }).first().click();
  await p.click('.drawer [data-act="disc-open"]');
  ok('Le lien ouvre la fiche dans l’onglet Discovery', await p.locator('nav.tabs button.on[data-tab="discovery"]').count() === 1 && await p.locator('.drawer').count() === 0 && (await p.inputValue('[data-disc="title"]')) === 'Paiement fractionné');
  await p.fill('[data-disc="jiraKey"]', 'ZZZ-9'); await p.locator('[data-disc="jiraKey"]').blur();
  ok('Clé absente du backlog : signalée', (await p.textContent('#disc-jira')).includes('pas dans le backlog'));
  await p.fill('[data-disc="jiraKey"]', 'PAY-10'); await p.locator('[data-disc="jiraKey"]').blur();

  // 6. Deuxième fiche, échappement, sélection
  await p.locator('[data-act="disc-new"]').first().click();
  await p.fill('[data-disc="title"]', '<img src=x onerror="window.__xss=1">Idée');
  ok('Fiche vide : étape ①', (await pathOn()).includes('Cadrer'));
  await p.fill('[data-disc="jiraKey"]', 'PAY-11'); await p.locator('[data-disc="jiraKey"]').blur();
  ok('Clé Jira sans validation : ③ faite, ② à compléter, ④ à faire', (await pathStates()) === 'done,todo,done,on' && (await pathOn()).includes('Découper'), await pathStates());
  await decide('drop', 'Pas de besoin identifié');
  await tab('wsjf'); await tab('discovery');
  ok('Texte échappé dans la liste', await p.locator('.disc-list img').count() === 0 && !(await p.evaluate(() => window.__xss)) && (await p.textContent('.disc-list')).includes('<img'));
  ok('Deux fiches, la plus récente en tête', (await st()).discovery.length === 2 && (await p.locator('.disc-item').first().textContent()).includes('Idée'));
  await p.locator('.disc-item', { hasText: 'Paiement fractionné' }).click();
  ok('Sélection d’une fiche dans la liste', (await p.inputValue('[data-disc="title"]')) === 'Paiement fractionné');
  ok('Fiche avec seulement une clé : pas de pastille', await pill('onerror').count() === 0);
  // Critère strict : découpée et clé saisie, mais plus « Validée » : pas terminée, ② en orange
  await p.selectOption('[data-disc="status"]', 'test');
  ok('Découpée mais non Validée : pas de pastille, ② à compléter', await pill('Paiement fractionné').count() === 0 && (await pathStates()) === 'done,todo,done,done'
    && (await pathEnd()).includes('reste à compléter : statut « Validée »') && !(await pathEnd()).includes('clé Jira'), (await pathStates()) + ' ' + await pathEnd());
  await decide('valid', 'Validée de nouveau');
  ok('De nouveau Validée : terminée tout de suite', await pill('Paiement fractionné').count() === 1 && (await pathStates()) === 'done,done,done,done');
  // Analyse purgée (plus de 30 analyses) : la fiche reste terminée, seule la mention du découpage disparaît
  const purged = await p.evaluate(() => { const f = discCur(), a = S.analyses[f.analysisKey]; delete S.analyses[f.analysisKey]; render(); return a; });
  ok('Analyse purgée : fiche toujours terminée, sans « Découpage du »', await pill('Paiement fractionné').count() === 1 && (await pathStates()) === 'done,done,done,done'
    && !(await p.textContent('.disc-edit')).includes('Découpage du') && (await pathEnd()).startsWith('Discovery terminée') && !(await pathEnd()).includes('US'), await pathEnd());
  await p.evaluate(a => { S.analyses[discCur().analysisKey] = a; save(); render(); }, purged);
  await p.screenshot({ path: SHOT + '/03-liste.png', fullPage: true });

  // Fiche ancienne, sans job, statut ni clé : s'affiche sans erreur
  await p.evaluate(() => { S.discovery.push({ id: 'ancienne', title: 'Ancienne fiche', problem: 'Un problème' }); render(); });
  await p.locator('.disc-item', { hasText: 'Ancienne fiche' }).click();
  ok('Fiche ancienne affichée (étape ①, avertissement)', (await pathOn()).includes('Cadrer') && await p.locator('#disc-warn').count() === 1);
  await p.click('[data-act="disc-copy"]');
  ok('Fiche ancienne : copie avec son titre', (await clip()).startsWith('Ancienne fiche\n\nProblème'));
  await p.evaluate(() => { S.discovery = S.discovery.filter(f => f.id !== 'ancienne'); DISC.sel = null; save(); render(); });

  // 7. Sauvegarde, suppression
  const [bk] = await Promise.all([p.waitForEvent('download'), p.click('#sync-info').then(() => p.click('#status-pop [data-act="backup"]'))]);
  const bkTxt = fs.readFileSync(await bk.path(), 'utf8');
  ok('Sauvegarde : fiches Discovery incluses', JSON.parse(bkTxt).state.discovery.length === 2 && bkTxt.includes('Paiement fractionné'));
  await p.locator('.disc-item', { hasText: 'onerror' }).click();
  await p.click('[data-act="disc-del"]'); await confirm();
  s = await st();
  ok('Supprimer une fiche', s.discovery.length === 1 && s.discovery[0].title === 'Paiement fractionné');

  // 8. Export et import de fiches (fichier JSON à partager)
  const [ex] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="disc-export"]')]);
  const exJson = JSON.parse(fs.readFileSync(await ex.path(), 'utf8')), exF = exJson.fiches && exJson.fiches[0];
  ok('Export : fichier de la fiche, sans les liens propres à ce poste', ex.suggestedFilename() === 'fiche-cadrage-paiement-fractionne.json' && exJson.type === 'fiche-cadrage'
    && exJson.fiches.length === 1 && exF.title === 'Paiement fractionné' && exF.job && !('id' in exF) && !('analysisKey' in exF), ex.suggestedFilename() + ' ' + JSON.stringify(exF).slice(0, 200));
  const exemple = S + '/../../exemples/fiche-cadrage-paiement-fractionne.json';
  await p.setInputFiles('#file-disc', exemple);
  await p.waitForFunction(() => S.discovery.length === 2);
  s = await st();
  const imp = s.discovery[0];
  ok('Import de la fiche d’exemple : nouvelle fiche, sélectionnée', imp.title === 'Paiement fractionné' && imp.status === 'valid' && imp.persona.startsWith('Client particulier')
    && imp.job.want.includes('étaler') && imp.id !== s.discovery[1].id && imp.analysisKey === '' && (await p.inputValue('[data-disc="persona"]')).startsWith('Client particulier'));
  ok('Fiche importée (Validée, sans clé ni découpage) : ③ à faire, pas de pastille', (await pathStates()) === 'done,done,on,' && await pill('Paiement fractionné').count() === 1, await pathStates());
  // Comportements attendus : rubrique de la fiche, reprise dans la copie pour Jira et dans le texte du découpage
  ok('Rubrique « Comportements attendus » remplie par l’import', (await p.inputValue('[data-disc="behaviors"]')).startsWith('Le client doit pouvoir choisir') && imp.behaviors.split('\n').length === 6);
  await p.click('[data-act="disc-copy"]');
  const cpy = await clip();
  ok('Copie pour Jira : comportements attendus en liste, après la solution', /Solution retenue\n[^]*\n\nComportements attendus\n- Le client doit pouvoir choisir/.test(cpy) && cpy.indexOf('Comportements attendus') < cpy.indexOf('Hors périmètre'), cpy.slice(0, 120));
  await p.click('[data-act="disc-cut"]');
  await p.waitForSelector('nav.tabs button.on[data-tab="invest"]', { state: 'attached' });
  ok('Découpage : le texte envoyé contient les comportements attendus', (await p.evaluate(() => IV.input)).includes("Comportements attendus\n- Le client doit pouvoir choisir") && (await p.evaluate(() => IV.input)).includes("\n- Le système doit afficher l'échéancier"));
  await tab('discovery');
  ok('Clic sur « Découper » puis abandon : rien n’est marqué', (await st()).discovery[0].analysisKey === '' && (await pathStates()) === 'done,done,on,' && (await pathEnd()) === '');
  await p.fill('[data-disc="behaviors"]', 'Le client doit pouvoir annuler');
  ok('Saisie des comportements attendus enregistrée', (await st()).discovery[0].behaviors === 'Le client doit pouvoir annuler');
  await p.setInputFiles('#file-disc', await ex.path());
  await p.waitForFunction(() => S.discovery.length === 3);
  ok('Réimport d’une fiche exportée : copie ajoutée, rien d’écrasé', (await st()).discovery.filter(f => f.title === 'Paiement fractionné').length === 3);
  const tmp = S + '/captures/discovery';
  fs.writeFileSync(tmp + '/pas-une-fiche.json', JSON.stringify({ app: 'outil-po', state: {} }));
  await p.setInputFiles('#file-disc', tmp + '/pas-une-fiche.json');
  await p.waitForSelector('#toast .err:has-text("fiche de cadrage")');
  ok('Fichier qui n’est pas une fiche : refusé', (await st()).discovery.length === 3);
  fs.writeFileSync(tmp + '/piege.json', JSON.stringify({ app: 'outil-po', type: 'fiche-cadrage', version: 1, fiches: [{ title: '<img src=x onerror="window.pirate=1">', status: 'pirate', analysisKey: 'x', id: 'imposé', problem: 42, job: 'texte' }] }));
  await p.setInputFiles('#file-disc', tmp + '/piege.json');
  await p.waitForFunction(() => S.discovery.length === 4);
  s = await st();
  ok('Import contrôlé : texte échappé, statut, clés internes et types ramenés aux valeurs sûres', s.discovery[0].status === 'explore' && s.discovery[0].analysisKey === '' && s.discovery[0].id !== 'imposé'
    && s.discovery[0].problem === '42' && s.discovery[0].job.when === '' && await p.locator('.disc-list img').count() === 0 && !(await p.evaluate(() => window.pirate)));
  await p.screenshot({ path: SHOT + '/04-import.png', fullPage: true });

  // 9. Hypothèses et expériences (test cards), matrice importance × preuve
  await p.locator('[data-act="disc-new"]').first().click();
  await p.fill('[data-disc="title"]', 'Livraison express');
  ok('Fiche sans hypothèse : invitation à en formuler', (await p.textContent('#disc-hyps')).includes('Aucune hypothèse') && (await st()).discovery[0].hypotheses.length === 0);
  // Aide sur les hypothèses : fenêtre « Comment ça marche », sommaire par sections
  ok('Aide : bouton à côté du titre « Hypothèses et expériences », pas de second bouton dans le message d’invitation', await p.locator('h4 [data-act="disc-hyp-help"]').count() === 1
    && await p.locator('#disc-hyps [data-act="disc-hyp-help"]').count() === 0 && await p.locator('#disc-hyps .disc-help-btn').count() === 0
    && (await p.textContent('#disc-hyps')).includes('Formulez ce qui doit être vrai') && (await p.textContent('h4 [data-act="disc-hyp-help"]')).includes('Comment ça marche'));
  await p.locator('h4 [data-act="disc-hyp-help"]').click();
  await p.waitForSelector('#disc-help');
  const helpTabs = await p.locator('#disc-help [role="tab"]').allTextContents();
  const helpWant = ['Pourquoi', 'Types', 'Bien écrire', 'Matrice', 'Test card', 'Expérience', 'Entretiens', 'Effet sur la fiche', 'Exemple', 'Erreurs courantes'];
  ok('Aide : fenêtre ouverte, sommaire des 10 sections', await p.locator('.modal-back #disc-help').count() === 1 && helpWant.every((t, i) => (helpTabs[i] || '').trim() === t)
    && await p.locator('#disc-help [role="tabpanel"]').count() === 10, helpTabs.join(' | '));
  const visSec = () => p.$$eval('#disc-help [role="tabpanel"]', l => l.filter(x => !x.hidden).map(x => x.dataset.sec).join(','));
  ok('Aide : première section affichée seule', await visSec() === 'why' && (await p.getAttribute('#disc-help [role="tab"][data-sec="why"]', 'aria-selected')) === 'true', await visSec());
  await p.locator('#disc-help [role="tab"]', { hasText: 'Matrice' }).click();
  ok('Aide : le sommaire change de section', await visSec() === 'matrix' && (await p.getAttribute('#disc-help [role="tab"][data-sec="matrix"]', 'aria-selected')) === 'true'
    && (await p.getAttribute('#disc-help [role="tab"][data-sec="why"]', 'aria-selected')) === 'false'
    && (await p.textContent('#disc-help [data-sec="matrix"][role="tabpanel"]')).includes('À tester d’abord'), await visSec());
  await p.locator('#disc-help [role="tabpanel"][data-sec="matrix"] [data-act="disc-help-sec"]').click();
  ok('Aide : « Suivant » mène à la section suivante', await visSec() === 'card', await visSec());
  await p.locator('#disc-help [role="tab"]', { hasText: 'Bien écrire' }).click();
  ok('Aide : exemples bon et mauvais mis en évidence', await p.locator('#disc-help [data-sec="write"] .disc-help-ex.good').count() >= 1 && await p.locator('#disc-help [data-sec="write"] .disc-help-ex.bad').count() >= 1);
  await p.evaluate(() => { $('#toast').innerHTML = ''; });   // messages des étapes précédentes : hors des captures
  await p.screenshot({ path: SHOT + '/10-aide-hypotheses.png' });
  await p.emulateMedia({ colorScheme: 'dark' });
  const helpBg = await p.evaluate(() => getComputedStyle($('.modal-back .modal')).backgroundColor);
  ok('Aide : thème sombre (variables du thème)', helpBg === await panelBg(), helpBg);
  await p.screenshot({ path: SHOT + '/10-aide-hypotheses-sombre.png' });
  await p.locator('#disc-help [role="tab"]', { hasText: 'Matrice' }).click();
  await p.screenshot({ path: SHOT + '/10-aide-matrice-sombre.png' });
  await p.locator('#disc-help [role="tab"]', { hasText: 'Exemple' }).click();
  await p.screenshot({ path: SHOT + '/10-aide-exemple-sombre.png' });
  await p.emulateMedia({ colorScheme: 'light' });
  await p.setViewportSize({ width: 390, height: 640 });
  const helpBox = await p.locator('.modal-back .modal').boundingBox();
  const helpScroll = await p.evaluate(() => { const b = $('.modal-back .modal .body'); return b.scrollHeight > b.clientHeight && getComputedStyle(b).overflowY === 'auto'; });
  ok('Aide : sur un petit écran, la fenêtre tient dans la page et défile à l’intérieur', helpBox.y >= 0 && helpBox.y + helpBox.height <= 640 && helpScroll, JSON.stringify(helpBox));
  await p.screenshot({ path: SHOT + '/10-aide-hypotheses-mobile.png' });
  await p.setViewportSize({ width: 1500, height: 1000 });
  await p.keyboard.press('Escape');
  ok('Aide : Échap ferme la fenêtre', await p.locator('#disc-help').count() === 0);
  await p.locator('h4 [data-act="disc-hyp-help"]').click(); await p.waitForSelector('#disc-help');
  // Section « Expérience » : l'expérience elle-même (dates, critère, verdict, learning card), renvoi à l'onglet Expériences
  await p.locator('#disc-help [role="tab"]', { hasText: 'Expérience' }).click();
  const expSec = (await p.textContent('#disc-help [data-sec="exp"][role="tabpanel"]')).replace(/\s+/g, ' ');
  ok('Aide des hypothèses : section « Expérience » (dates, critère, verdict, learning card, onglet Expériences)', ['Début de l’expérience', 'Fin prévue', 'Critère de succès', 'Verdict', 'Nous avons appris…', 'Donc nous allons…', 'onglet Expériences']
    .every(t => expSec.includes(t)), expSec);
  await p.locator('#disc-help [data-sec="exp"][role="tabpanel"] [data-act="exp-help"]').click(); await p.waitForSelector('#exp-help');
  ok('Section « Expérience » : lien vers l’aide de l’onglet Expériences (une seule fenêtre)', await p.locator('#disc-help').count() === 0 && await p.locator('.modal-back').count() === 1);
  await p.keyboard.press('Escape');
  await p.locator('h4 [data-act="disc-hyp-help"]').click(); await p.waitForSelector('#disc-help');
  await p.mouse.click(5, 500);
  ok('Aide : un clic à l’extérieur ferme la fenêtre ; rien n’est enregistré', await p.locator('#disc-help').count() === 0 && (await st()).discovery[0].hypotheses.length === 0);
  // Mode d'emploi global de la fiche de cadrage : sommaire en groupes, une section à la fois, « ? » par partie
  ok('Mode d’emploi : bouton visible en haut de l’onglet', await p.locator('section.page-head .page-head-top [data-act="disc-guide"]:not([data-sec])').count() === 1
    && (await p.textContent('.page-head-top [data-act="disc-guide"]:not([data-sec])')).includes('Comment ça marche ?'));
  await p.locator('.page-head-top [data-act="disc-guide"]:not([data-sec])').click();
  await p.waitForSelector('#disc-guide');
  const gTabs = (await p.locator('#disc-guide [role="tab"]').allTextContents()).map(t => t.trim());
  const gWant = ['Parcours', 'Problème et persona', 'Job à accomplir', 'Résultat visé', 'Solution retenue', 'Comportements et hors périmètre', 'Critères de succès',
    'Entretiens', 'Hypothèses', 'Statut et décisions', 'Copier pour Jira', 'Découpage INVEST', 'Bilan après livraison', 'Export et import', 'Exemple complet', 'Erreurs courantes'];
  const gGroups = (await p.locator('#disc-guide .disc-help-gt').allTextContents()).map(t => t.trim());
  ok('Mode d’emploi : fenêtre ouverte, 16 sections rangées en 5 groupes', await p.locator('.modal-back #disc-guide').count() === 1 && gTabs.join('|') === gWant.join('|')
    && await p.locator('#disc-guide [role="tabpanel"]').count() === 16 && gGroups.join('|') === 'Démarrer|Cadrer|Valider|Passer à Jira|Repères', gTabs.join(' | ') + ' / ' + gGroups.join(' | '));
  const gVis = () => p.$$eval('#disc-guide [role="tabpanel"]', l => l.filter(x => !x.hidden).map(x => x.dataset.sec).join(','));
  ok('Mode d’emploi : s’ouvre sur le parcours (① à ⑤)', await gVis() === 'path' && (await p.$$eval('#disc-guide [role="tabpanel"][data-sec="path"] ol .step-no', l => l.map(x => x.textContent).join(''))) === '12345', await gVis());
  const gPath = await p.textContent('#disc-guide [role="tabpanel"][data-sec="path"]');
  ok('Mode d’emploi : reprend ce que disait l’ancienne introduction, et explique les repères', ['avant qu’elle n’existe dans Jira', 'reste dans ce navigateur et dans vos sauvegardes', 'rien ne part vers Jira',
    'un clic sur une étape', 'reste visible pendant le défilement'].every(t => gPath.includes(t)) && (await p.textContent('#disc-guide [role="tabpanel"][data-sec="jira"]')).includes('Prism ne crée aucun ticket'), gPath.slice(0, 300));
  const gPanels = await p.$$eval('#disc-guide [role="tabpanel"]', l => l.map(x => ({ k: x.dataset.sec, h: !!x.querySelector('h3'), len: x.textContent.trim().length, next: !!x.querySelector('[data-act="disc-help-sec"]') })));
  ok('Mode d’emploi : chaque section a un titre, un contenu et « Suivant » (sauf la dernière)', gPanels.every((x, i) => x.h && x.len > 150 && x.next === (i < gPanels.length - 1)), JSON.stringify(gPanels.filter(x => !x.h || x.len <= 150)));
  const gEx = await p.$$eval('#disc-guide [role="tabpanel"]', l => l.filter(x => x.querySelector('.disc-help-ex.good') && x.querySelector('.disc-help-ex.bad')).map(x => x.dataset.sec));
  ok('Mode d’emploi : exemples « Bon / À éviter » dans les parties à remplir', ['problem', 'job', 'outcome', 'behaviors', 'success'].every(k => gEx.includes(k)), gEx.join(','));
  ok('Mode d’emploi : « Bon » et « À éviter » marqués d’une icône (coche, croix)', await p.locator('#disc-guide .disc-help-ex.good b svg.ico').count() > 0 && await p.locator('#disc-guide .disc-help-ex.bad b svg.ico').count() > 0);
  await p.locator('#disc-guide [role="tabpanel"][data-sec="path"] [data-act="disc-help-sec"]').click();
  ok('Mode d’emploi : « Suivant » passe d’un groupe à l’autre', await gVis() === 'problem', await gVis());
  await p.locator('#disc-guide [role="tab"]', { hasText: 'Critères de succès' }).click();
  const gSucc = await p.textContent('#disc-guide [role="tabpanel"][data-sec="success"]');
  ok('Mode d’emploi : critère de succès de la fiche distingué de celui d’une hypothèse', gSucc.includes('hypothèse') && gSucc.includes('après la livraison') && gSucc.includes('pendant la Discovery'), gSucc.slice(0, 200));
  await p.evaluate(() => { $('#toast').innerHTML = ''; });
  await p.screenshot({ path: SHOT + '/11-mode-emploi.png' });
  await p.locator('#disc-guide [role="tab"]', { hasText: 'Exemple complet' }).click();
  ok('Mode d’emploi : exemple complet du paiement fractionné', (await p.textContent('#disc-guide [data-sec="example"][role="tabpanel"]')).includes('Paiement fractionné'));
  await p.screenshot({ path: SHOT + '/11-mode-emploi-exemple.png' });
  await p.emulateMedia({ colorScheme: 'dark' });
  const gBg = await p.evaluate(() => getComputedStyle($('.modal-back .modal')).backgroundColor);
  ok('Mode d’emploi : thème sombre (variables du thème)', gBg === await panelBg(), gBg);
  await p.locator('#disc-guide [role="tab"]', { hasText: 'Résultat visé' }).click();
  await p.screenshot({ path: SHOT + '/11-mode-emploi-sombre.png' });
  await p.emulateMedia({ colorScheme: 'light' });
  await p.setViewportSize({ width: 390, height: 640 });
  const gBox = await p.locator('.modal-back .modal').boundingBox();
  const gFit = await p.evaluate(() => { const b = $('.modal-back .modal .body'); return b.scrollHeight > b.clientHeight && getComputedStyle(b).overflowY === 'auto'; });
  ok('Mode d’emploi : sur un petit écran, la fenêtre tient dans la page et défile à l’intérieur', gBox.x >= 0 && gBox.x + gBox.width <= 390 && gBox.y >= 0 && gBox.y + gBox.height <= 640 && gFit, JSON.stringify(gBox));
  await p.locator('#disc-guide [role="tab"]', { hasText: 'Critères de succès' }).click();
  const gSee = await p.evaluate(() => { const b = $('.modal-back .modal .body').getBoundingClientRect(), h = $('#disc-guide [data-sec="success"][role="tabpanel"] h3').getBoundingClientRect(); return h.top >= b.top && h.bottom <= b.bottom; });
  ok('Mode d’emploi : sur un petit écran, la section choisie s’affiche sous le sommaire', gSee && await gVis() === 'success');
  await p.screenshot({ path: SHOT + '/11-mode-emploi-mobile.png' });
  await p.setViewportSize({ width: 1500, height: 1000 });
  await p.keyboard.press('Escape');
  ok('Mode d’emploi : Échap ferme la fenêtre', await p.locator('#disc-guide').count() === 0 && await p.locator('.modal-back').count() === 0);
  // « ? » à côté du titre de chaque partie : ouvre le mode d'emploi directement à la bonne section
  const qs = await p.$$eval('.disc-edit [data-act="disc-guide"][data-sec]', l => l.map(x => x.dataset.sec));
  ok('« ? » de partie : un par partie de la fiche', ['status', 'problem', 'job', 'outcome', 'solution', 'behaviors', 'success', 'itw', 'jira', 'cut'].every(k => qs.includes(k)) && qs.length >= 12, qs.join(','));
  await p.locator('.disc-edit [data-act="disc-guide"][data-sec="job"]').click(); await p.waitForSelector('#disc-guide');
  ok('« ? » du job : le mode d’emploi s’ouvre sur « Job à accomplir »', await gVis() === 'job' && (await p.getAttribute('#disc-guide [role="tab"][data-sec="job"]', 'aria-selected')) === 'true'
    && (await p.getAttribute('#disc-guide [role="tab"][data-sec="path"]', 'aria-selected')) === 'false' && await p.evaluate(() => document.activeElement.id) === 'disc-guide-t-job', await gVis());
  await p.keyboard.press('Escape');
  let gAll = true;
  for (const k of [...new Set(qs)]) {
    await p.locator(`.disc-edit [data-act="disc-guide"][data-sec="${k}"]`).first().click(); await p.waitForSelector('#disc-guide');
    if (await gVis() !== k) gAll = false;
    await p.keyboard.press('Escape');
  }
  ok('« ? » de partie : chacun mène à sa section', gAll && await p.locator('.modal-back').count() === 0);
  // Hypothèses : résumé dans le mode d'emploi, lien vers l'aide détaillée (et retour)
  await p.locator('.disc-edit [data-act="disc-guide"][data-sec="itw"]').click(); await p.waitForSelector('#disc-guide');
  await p.locator('#disc-guide [role="tab"]', { hasText: /^Hypothèses$/ }).click();
  ok('Mode d’emploi : la section Hypothèses résume et propose l’aide détaillée', await gVis() === 'hyp' && await p.locator('#disc-guide [data-sec="hyp"][role="tabpanel"] [data-act="disc-hyp-help"]').count() === 1);
  await p.locator('#disc-guide [data-sec="hyp"][role="tabpanel"] [data-act="disc-hyp-help"]').click(); await p.waitForSelector('#disc-help');
  ok('Lien vers l’aide des hypothèses : une seule fenêtre ouverte, la bonne', await p.locator('#disc-guide').count() === 0 && await p.locator('.modal-back').count() === 1
    && await p.locator('#disc-help [role="tabpanel"]').count() === 10);
  await p.locator('.modal-back footer button', { hasText: 'Mode d’emploi de la fiche' }).click(); await p.waitForSelector('#disc-guide');
  ok('Aide des hypothèses : retour au mode d’emploi, sur la section Hypothèses', await p.locator('#disc-help').count() === 0 && await p.locator('.modal-back').count() === 1 && await gVis() === 'hyp', await gVis());
  await p.keyboard.press('Escape');
  // Infobulles : la question à se poser, sur chaque champ de la fiche
  const dTips = await p.$$eval('.disc-edit [data-disc]', l => l.map(x => [x.dataset.disc, x.getAttribute('title') || '']));
  ok('Infobulles sur les champs de la fiche (une question)', dTips.length >= 13 && dTips.every(([, t]) => t.trim().length > 15 && t.includes('?')), JSON.stringify(dTips.filter(([, t]) => !t.includes('?'))));
  ok('Mode d’emploi : rien n’est enregistré', (await st()).discovery[0].hypotheses.length === 0 && (await st()).discovery[0].title === 'Livraison express');
  await p.click('[data-act="disc-hyp-add"]'); await p.click('[data-act="disc-hyp-add"]');
  const tip = async k => (await p.locator(`.disc-hyp [data-hyp="${k}"]`).first().getAttribute('title')) || '';
  ok('Infobulles : Importance, Preuve actuelle, Critère de succès', (await tip('importance')).includes('l’opportunité tombe') && (await tip('evidence')).includes('Faible')
    && (await tip('criterion')).includes('avant'), [await tip('importance'), await tip('evidence'), await tip('criterion')].join(' | '));
  ok('Aide : le lien du message d’invitation disparaît avec la première hypothèse, le bouton du titre reste', await p.locator('#disc-hyps [data-act="disc-hyp-help"]').count() === 0 && await p.locator('h4 [data-act="disc-hyp-help"]').count() === 1);
  s = await st();
  ok('Deux hypothèses ajoutées, formulées « Nous pensons que… »', await p.locator('.disc-hyp').count() === 2 && s.discovery[0].hypotheses.length === 2
    && (await p.locator('.disc-hyp [data-hyp="text"]').first().inputValue()).startsWith('Nous pensons que') && s.discovery[0].hypotheses.every(h => h.verdict === 'open'));
  const hp1 = p.locator(".disc-hyp").nth(0);
  await hp1.locator('[data-hyp="text"]').fill('Nous pensons que les clients paieront 5 € pour être livrés le lendemain');
  await hp1.locator('[data-hyp="type"]').selectOption('viab');
  await hp1.locator('[data-hyp="importance"]').selectOption('high');
  await hp1.locator('[data-hyp="method"]').fill('Smoke test : bouton « Livraison express » sur la page panier');
  await hp1.locator('[data-hyp="criterion"]').fill('Au moins 3 % de clics sur deux semaines');
  await p.locator('.disc-hyp').nth(1).locator('[data-hyp="text"]').fill('<img src=x onerror="window.__hyp=1">Nous pensons que les transporteurs suivront');
  await p.locator('.disc-hyp').nth(1).locator('[data-hyp="type"]').selectOption('faisa');
  await p.locator('.disc-hyp').nth(1).locator('[data-hyp="importance"]').selectOption('high');
  await p.locator('.disc-hyp').nth(1).locator('[data-hyp="evidence"]').selectOption('strong');
  s = await st();
  const hy = s.discovery[0].hypotheses;
  ok('Test card enregistrée (type, importance, méthode, critère défini avant)', hy[0].type === 'viab' && hy[0].importance === 'high' && hy[0].evidence === 'weak' && hy[0].method.startsWith('Smoke test') && hy[0].criterion.includes('3 %')
    && hy[1].evidence === 'strong' && hy[1].type === 'faisa', JSON.stringify(hy).slice(0, 300));
  ok('Matrice : importante et peu prouvée = « À tester d’abord »', (await p.textContent('.disc-mx [data-q="test"]')).includes('H1') && !(await p.textContent('.disc-mx [data-q="test"]')).includes('H2')
    && (await p.textContent('.disc-mx [data-q="known"]')).includes('H2'), await p.textContent('.disc-mx'));
  ok('Hypothèse échappée', await p.locator('#disc-hyps img').count() === 0 && !(await p.evaluate(() => window.__hyp)));
  await p.screenshot({ path: SHOT + '/07-hypotheses.png', fullPage: true });

  // 10. Décision go/no-go : avertir sans bloquer, raison obligatoire, annulation
  await p.selectOption('[data-disc="status"]', 'valid'); await p.waitForSelector('#disc-dec');
  ok('Validée avec hypothèses importantes non confirmées : avertissement dans la modale', (await p.textContent('#disc-dec')).includes('2 hypothèses importantes non confirmées'), await p.textContent('#disc-dec'));
  await p.locator('.modal-back button', { hasText: 'Annuler' }).click();
  s = await st();
  ok('Décision annulée : statut inchangé, rien dans le journal', s.discovery[0].status === 'explore' && (await p.inputValue('[data-disc="status"]')) === 'explore' && s.discovery[0].decisions.length === 0);
  await hp1.locator('[data-hyp="result"]').fill('4,2 % de clics');
  await hp1.locator('[data-hyp="verdict"]').selectOption('confirmed');
  ok('Hypothèse confirmée : sort de « À tester d’abord »', !(await p.textContent('.disc-mx [data-q="test"]')).includes('H1') && (await st()).discovery[0].hypotheses[0].result === '4,2 % de clics');
  await p.selectOption('[data-disc="status"]', 'valid'); await p.waitForSelector('#disc-dec');
  ok('Modale : une hypothèse importante non confirmée, H1 confirmée cochée d’office', (await p.textContent('#disc-dec')).includes('1 hypothèse importante non confirmée : H2')
    && await p.locator('#disc-dec [data-dhyp]').nth(0).isChecked() && !(await p.locator('#disc-dec [data-dhyp]').nth(1).isChecked()) && await p.locator('#disc-dec img').count() === 0);
  await p.locator('.modal-back button', { hasText: 'Enregistrer la décision' }).click();
  await p.waitForSelector('#toast .err:has-text("raison")');
  ok('Raison obligatoire : la modale reste ouverte', await p.locator('#disc-dec').count() === 1 && (await st()).discovery[0].status === 'explore');
  await p.fill('#disc-dec-reason', 'Smoke test concluant ; transporteurs à confirmer'); await p.fill('#disc-dec-date', '2026-10-01');
  await p.locator('.modal-back button', { hasText: 'Enregistrer la décision' }).click(); await p.waitForSelector('#disc-dec', { state: 'detached' });
  s = await st();
  const d1 = s.discovery[0].decisions[0];
  ok('Décision enregistrée (statut, raison, date, hypothèse justificative)', s.discovery[0].status === 'valid' && s.discovery[0].decisions.length === 1 && d1.status === 'valid' && d1.date === '2026-10-01'
    && d1.reason.startsWith('Smoke test') && d1.hyps.length === 1 && d1.hyps[0] === s.discovery[0].hypotheses[0].id, JSON.stringify(d1));
  const jr = await p.textContent('#disc-decisions');
  ok('Journal des décisions sur la fiche', ['Validée', '01/10/2026', 'Smoke test concluant', 'H1'].every(t => jr.includes(t)), jr);
  ok('Fiche Validée : avertissement non bloquant sur H2', (await p.textContent('#disc-hyp-warn')).includes('H2') && await p.locator('[data-act="disc-copy"]').isEnabled());
  await p.click('[data-act="disc-copy"]');
  const c3 = await clip();
  ok('Copier pour Jira : hypothèses confirmées seulement', c3.includes('Hypothèses confirmées\n- Nous pensons que les clients paieront 5 € pour être livrés le lendemain (4,2 % de clics)') && !c3.includes('transporteurs'), c3);
  ok('Texte du découpage INVEST : sans les hypothèses', !(await p.evaluate(() => discText(discCur()))).includes('Hypothèses'));
  await p.screenshot({ path: SHOT + '/08-decision.png', fullPage: true });
  // Abandon : hypothèse infirmée cochée d'office, filtre « ce qu'on a appris »
  await p.locator('.disc-hyp').nth(1).locator('[data-hyp="verdict"]').selectOption('refuted');
  await p.selectOption('[data-disc="status"]', 'drop'); await p.waitForSelector('#disc-dec');
  ok('Abandon : hypothèse infirmée cochée d’office', !(await p.locator('#disc-dec [data-dhyp]').nth(0).isChecked()) && await p.locator('#disc-dec [data-dhyp]').nth(1).isChecked());
  await p.fill('#disc-dec-reason', 'Les transporteurs ne livrent pas le lendemain en zone rurale');
  await p.locator('.modal-back button', { hasText: 'Enregistrer la décision' }).click(); await p.waitForSelector('#disc-dec', { state: 'detached' });
  s = await st();
  ok('Deux décisions, la plus récente en tête, datée du jour', s.discovery[0].decisions.length === 2 && s.discovery[0].decisions[0].status === 'drop' && /^\d{4}-\d{2}-\d{2}$/.test(s.discovery[0].decisions[0].date)
    && (await p.locator('#disc-decisions li').count()) === 2 && (await p.locator('#disc-decisions li').first().textContent()).includes('Abandonnée'));
  await p.click('[data-act="disc-learn"]');
  const learn = await p.locator('.disc-item').allTextContents();
  ok('Filtre « Abandonnées : ce qu’on a appris »', learn.length === 1 && learn[0].includes('Livraison express') && learn[0].includes('Les transporteurs ne livrent pas'), learn.join(' | '));
  await p.screenshot({ path: SHOT + '/09-appris.png', fullPage: true });
  await p.click('[data-act="disc-learn"]');
  ok('Filtre retiré : toutes les fiches', await p.locator('.disc-item').count() === (await st()).discovery.length);

  // 11. Export / import des hypothèses et décisions
  const [ex2] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="disc-export"]')]);
  const ex2F = JSON.parse(fs.readFileSync(await ex2.path(), 'utf8')).fiches[0];
  ok('Export : hypothèses et décisions incluses', ex2F.hypotheses.length === 2 && ex2F.hypotheses[0].verdict === 'confirmed' && ex2F.decisions.length === 2 && ex2F.decisions[1].hyps[0] === ex2F.hypotheses[0].id);
  const n0 = (await st()).discovery.length;
  await p.setInputFiles('#file-disc', await ex2.path());
  await p.waitForFunction(n => S.discovery.length === n + 1, n0);
  s = await st();
  const im2 = s.discovery[0], src = s.discovery[1];
  ok('Import : hypothèses et décisions reprises, identifiants renouvelés et liens conservés', im2.hypotheses.length === 2 && im2.hypotheses[0].id !== src.hypotheses[0].id && im2.hypotheses[0].text === src.hypotheses[0].text
    && im2.decisions.length === 2 && im2.decisions[1].hyps[0] === im2.hypotheses[0].id && im2.decisions[0].reason.startsWith('Les transporteurs'), JSON.stringify(im2.decisions));
  fs.writeFileSync(tmp + '/piege2.json', JSON.stringify({ app: 'outil-po', type: 'fiche-cadrage', version: 1, fiches: [{ title: 'Piège 2',
    hypotheses: [{ id: 'h', text: '<b>x</b>', type: 'pirate', importance: 'énorme', evidence: 3, verdict: 'pirate', method: { a: 1 } }, 'chaîne', null],
    decisions: [{ status: 'pirate', reason: 'x' }, { status: 'drop', date: 'pas une date', reason: 'r', hyps: ['inconnu', 'h'] }, 'texte'] }] }));
  await p.setInputFiles('#file-disc', tmp + '/piege2.json');
  await p.waitForFunction(n => S.discovery.length === n + 2, n0);
  const pg = (await st()).discovery[0], ph = pg.hypotheses[0] || {}, pd = pg.decisions[0] || {};
  ok('Import contrôlé des hypothèses et décisions', pg.hypotheses.length === 1 && ph.type === 'desir' && ph.importance === 'low' && ph.evidence === 'weak' && ph.verdict === 'open' && ph.method === '' && ph.id !== 'h'
    && pg.decisions.length === 1 && pd.status === 'drop' && pd.date === '' && pd.hyps.length === 1 && pd.hyps[0] === ph.id, JSON.stringify(pg).slice(0, 400));
  ok('Hypothèse importée échappée', await p.locator('#disc-hyps b', { hasText: /^x$/ }).count() === 0 && (await p.inputValue('.disc-hyp [data-hyp="text"]')) === '<b>x</b>');

  // 12. Supprimer une hypothèse
  await p.locator('.disc-item', { hasText: 'Livraison express' }).nth(1).click();
  await p.locator('.disc-hyp').nth(1).locator('[data-act="disc-hyp-del"]').click(); await confirm();
  s = await st();
  const le = s.discovery.find(f => f.title === 'Livraison express' && f.id === src.id);
  ok('Hypothèse supprimée, journal toujours affiché', le.hypotheses.length === 1 && await p.locator('.disc-hyp').count() === 1 && (await p.locator('#disc-decisions li').count()) === 2
    && (await p.textContent('#disc-decisions')).includes('hypothèse supprimée'), await p.textContent('#disc-decisions'));

  ok('Aucune écriture vers Jira', !(await log()).some(l => l.p === '/api/jira/wsjf') && (await log()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
