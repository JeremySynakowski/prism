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
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const st = () => p.evaluate(() => S);
  const fiche = async () => (await st()).discovery[0];
  const closeCut = () => p.evaluate(() => { const k = discCur().analysisKey; if (!ivcOpenFor(k)) S.invClosed.unshift({ id: uid(), featureKey: k, title: '', at: new Date().toISOString(), reopenedAt: '', stories: [], rejectedByQuality: [], requirements: [], coverage: [] }); save(); render(); });
  const pathOn = async () => (await p.locator('.disc-path li.on').count()) === 1 ? (await p.textContent('.disc-path li.on')).trim() : '';
  // État de chaque étape du parcours : done (faite), todo (sautée, à compléter), on (prochaine à faire), '' (à venir)
  const pathStates = () => p.$$eval('.disc-path li:not(.idle)', l => l.map(x => x.classList.contains('done') ? 'done' : x.classList.contains('todo') ? 'todo' : x.classList.contains('on') ? 'on' : '').join(','));
  const pill = name => p.locator('.disc-item', { hasText: name }).locator('.disc-st.done');
  const pathEnd = async () => (await p.locator('#disc-end').count()) ? (await p.textContent('#disc-end')).trim() : '';
  // Contexte (facultatif) : replié par défaut ; les rubriques du cadrage se saisissent une fois déplié
  const openCtx = () => p.evaluate(() => { ['#disc-ctx', '#disc-prep'].forEach(q => { const d = $(q); if (d && !d.open) d.open = true; }); }).then(() => p.waitForFunction(() => DISC.ctx === true && DISC.prep === true));
  // « Copier pour Jira » est au pied de la Learning Card
  const copyJira = async () => { if (await p.locator('#disc-tab-learn').count()) await p.click('#disc-tab-learn'); await p.click('[data-act="disc-copy"]'); };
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
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });

  // 1. Onglet et fiche vide
  ok('Menu « Discovery » du bandeau, entrée « Fiches de cadrage »', (await p.textContent('nav.tabs .tab-group[data-group="discovery"] .tab-group-btn')).includes('Discovery')
    && (await p.textContent('nav.tabs button[data-tab="discovery"]')).trim() === 'Fiches de cadrage');
  const topH = await p.evaluate(() => $('header.top').getBoundingClientRect().height);
  ok('Bandeau sur une seule ligne (1 500 px) avec l’onglet Discovery', topH < 70, topH + ' px');
  await tab('discovery');
  const pathTxt = await p.locator('.disc-path li').allTextContents();
  const accroche = (await p.textContent('#view .sub')).trim();
  ok('Parcours en 4 étapes et accroche courte de l’onglet', (await p.locator('.disc-path li').count()) === 5
    && ['Tester', 'Valider', 'Créer dans Jira', 'Découper'].every((t, i) => pathTxt[i].includes(t))
    && accroche === 'Formulez une hypothèse, testez-la, retenez ce que vous avez appris, puis préparez le ticket Feature de Jira.', pathTxt.join(' | ') + ' / ' + accroche);
  ok('Aucune fiche : étapes non cliquables, pas de barre de repères', await p.locator('.disc-path [data-act="disc-go"]').count() === 0 && await p.locator('.disc-nav').count() === 0);
  ok('Aucune fiche : aucune étape en évidence', await p.locator('.disc-path li.on').count() === 0);
  ok('Aucune fiche : message et bouton de création', (await p.textContent('#view')).includes('Aucune fiche de cadrage') && await p.locator('[data-act="disc-new"]').count() >= 1);
  await p.locator('[data-act="disc-new"]').first().click();
  let s = await st();
  ok('Nouvelle fiche créée, statut « À explorer »', s.discovery.length === 1 && s.discovery[0].status === 'explore' && await p.locator('[data-disc="title"]').count() === 1);
  ok('Nouvelle fiche : étape ① Tester en évidence', (await pathOn()).includes('Tester'), await pathOn());
  ok('Cadrage de la solution : la clé Jira du ticket Feature s’y trouve', (await p.textContent('#disc-prep')).includes('Clé Jira du ticket Feature') && !(await p.textContent('#disc-ctx')).includes('Clé Jira'));

  // 2. Saisie de la fiche
  ok('Nouvelle fiche : contexte replié, invitation à écrire la Test Card', await p.evaluate(() => !$('#disc-ctx').open) && (await pathOn()).includes('Tester') && await p.locator('#disc-nocard').isVisible());
  await p.locator('[data-act="disc-hyp-add"]').click();   // la fiche neuve n'a pas de Test Card : on l'écrit
  await p.fill('[data-disc="title"]', 'Paiement fractionné');
  ok('Le titre se met à jour dans la liste pendant la frappe', (await p.textContent('.disc-list')).includes('Paiement fractionné'));
  await openCtx();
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
  ok('État affiché dans la liste : une seule puce, « À cadrer » (aucune Test Card écrite)', (await p.textContent('.disc-list')).includes('À cadrer') && await p.locator('.disc-item.on .disc-st').count() === 1);
  ok('Fiche non validée : avertissement non bloquant', (await p.textContent('#disc-warn')).includes('pas encore « Validée »') && await p.locator('[data-act="disc-copy"]').isEnabled() && await p.locator('.disc-cut-btn').isEnabled());
  ok('En test : toujours à l’étape ① Cadrer', (await pathOn()).includes('Tester'));
  await p.fill('[data-disc="persona"]', 'Client particulier, achat ponctuel en ligne');
  await p.waitForTimeout(600);   // enregistrement différé pendant la frappe (saveSoon)
  await p.reload(); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on');
  await tab('discovery');
  s = await st();
  ok('Fiche conservée après rechargement (frappe enregistrée)', s.discovery.length === 1 && s.discovery[0].persona === 'Client particulier, achat ponctuel en ligne' && (await p.inputValue('[data-disc="problem"]')).includes('300 €'), JSON.stringify(s.discovery).slice(0, 300));
  await p.screenshot({ path: SHOT + '/01-fiche.png', fullPage: true });

  // 2 bis. Étapes de la frise cliquables ; plus de barre de repères collante ni de sommaire des 11 parties
  ok('Étapes du parcours cliquables (fiche affichée)', await p.locator('.disc-path li [data-act="disc-go"]').count() === 4);
  ok('Plus de barre de repères ni d’ancres', await p.locator('.disc-nav, .disc-anchor, [data-act="disc-nav-tog"]').count() === 0);
  await p.locator('.disc-path li').nth(1).locator('[data-act="disc-go"]').click();
  ok('Clic sur ② Valider : la Learning Card s’affiche', (await p.getAttribute('#disc-tab-learn', 'aria-selected')) === 'true' && await p.locator('#disc-panel-learn').isVisible() && !(await p.locator('#disc-panel-test').isVisible()));
  await p.locator('.disc-path li').nth(0).locator('[data-act="disc-go"]').click();
  ok('Clic sur ① Tester : la Test Card s’affiche', (await p.getAttribute('#disc-tab-test', 'aria-selected')) === 'true' && await p.locator('#disc-panel-test').isVisible());
  await p.evaluate(() => { const d = $('#disc-prep'); d.open = false; });
  await p.waitForFunction(() => DISC.prep === false);
  await p.locator('.disc-path li').nth(2).locator('[data-act="disc-go"]').click();
  ok('Clic sur ③ Créer dans Jira : « Cadrage de la solution » se déplie sur la clé Jira, visible', await p.evaluate(() => $('#disc-prep').open) && await p.locator('#disc-jiraKey').isVisible()
    && await p.evaluate(() => { const r = $('#disc-jira-block').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; }));
  await openCtx();
  await p.evaluate(() => scrollTo(0, 0));
  ok('Repères : rien n’a changé dans la fiche', JSON.stringify((await st()).discovery[0]) === JSON.stringify(s.discovery[0]));

  // 3. Copier pour Jira
  await copyJira();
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
  await p.click('.disc-cut-btn');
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
  await p.click('.disc-cut-btn');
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
  await p.click('.disc-cut-btn');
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
  ok('Fiche vide : étape ①', (await pathOn()).includes('Tester'));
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
  ok('Fiche ancienne sans Test Card : étape ①, une seule invitation, sans l’avertissement « pas encore validée »', (await pathOn()).includes('Tester') && await p.locator('#disc-nocard').count() === 1 && await p.locator('#disc-warn').count() === 0 && await p.locator('.tc-cta [data-act="disc-copy"]').count() === 1);
  await copyJira();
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
  await copyJira();
  const cpy = await clip();
  ok('Copie pour Jira : comportements attendus en liste, après la solution', /Solution retenue\n[^]*\n\nComportements attendus\n- Le client doit pouvoir choisir/.test(cpy) && cpy.indexOf('Comportements attendus') < cpy.indexOf('Hors périmètre'), cpy.slice(0, 120));
  await p.click('.disc-cut-btn');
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

  // 9. Une fiche = une hypothèse : Test Card puis Learning Card, en deux onglets
  const today = await p.evaluate(() => todayS());
  const tabSel = async () => (await p.$$eval('.disc-tabs [role="tab"]', l => l.filter(b => b.getAttribute('aria-selected') === 'true').map(b => b.dataset.card))).join(',');
  await p.locator('[data-act="disc-new"]').first().click();
  await p.fill('[data-disc="title"]', 'Badge vérifié');
  s = await st();
  ok('Nouvelle fiche : aucune Test Card créée, une invitation à l’écrire', s.discovery[0].hypotheses.length === 0 && await p.locator('#disc-nocard').count() === 1 && await p.locator('.disc-tabs').count() === 0);
  await p.locator('[data-act="disc-hyp-add"]').click();
  s = await st();
  ok('« Écrire la Test Card » : une seule hypothèse, vide, prête à remplir', s.discovery[0].hypotheses.length === 1 && s.discovery[0].hypotheses[0].text === '' && s.discovery[0].hypotheses[0].verdict === 'open'
    && s.discovery[0].hypotheses[0].cost === '' && s.discovery[0].hypotheses[0].name === '' && s.discovery[0].hypotheses[0].owner === '' && s.discovery[0].hypotheses[0].metric === '' && s.discovery[0].hypotheses[0].learnedOn === '');
  const tabsTxt = (await p.locator('.disc-tabs [role="tab"]').allTextContents()).map(t => t.trim());
  ok('Deux onglets « 1 · Test Card » et « 2 · Learning Card » (role tablist), ouverte sur la Test Card', tabsTxt.join('|') === '1 · Test Card|2 · Learning Card' && (await p.getAttribute('.disc-tabs', 'role')) === 'tablist'
    && await tabSel() === 'test' && await p.locator('#disc-panel-test').isVisible() && !(await p.locator('#disc-panel-learn').isVisible())
    && (await p.getAttribute('#disc-tab-test', 'aria-controls')) === 'disc-panel-test' && (await p.getAttribute('#disc-panel-test', 'role')) === 'tabpanel', tabsTxt.join('|'));
  const tcLabels = (await p.locator('#disc-panel-test .tc-step > label').allTextContents()).map(t => t.replace(/\s+/g, ' ').trim());
  ok('Test Card : ① Nous pensons que…, ② Pour le vérifier, nous allons…, ③ Et nous mesurerons…, ④ Nous aurons raison si…', ['Nous pensons que…', 'Pour le vérifier, nous allons…', 'Et nous mesurerons…', 'Nous aurons raison si…'].every((t, i) => tcLabels[i].startsWith(t)), tcLabels.join(' | '));
  const metaLab = (await p.locator('#disc-panel-test .tc-meta label').allTextContents()).map(t => t.trim());
  ok('Test Card : nom du test, échéance, responsable (et début du test)', metaLab.join('|') === 'Nom du test|Échéance|Responsable|Début du test', metaLab.join('|'));
  const dis = await p.textContent('.disc-edit');
  ok('Type, importance, preuve et matrice ne s’affichent plus', !/Importance|Preuve actuelle|Désirabilité|Viabilité/.test(dis) && await p.locator('.disc-mx, [data-hyp="type"], [data-hyp="importance"], [data-hyp="evidence"]').count() === 0);
  ok('Deux blocs : « Cadrage du problème » au-dessus des cartes, « Cadrage de la solution » dessous (plus de « facultatif »)', (await p.textContent('#disc-ctx > summary')).includes('Cadrage du problème') && (await p.textContent('#disc-prep > summary')).includes('Cadrage de la solution')
    && !(await p.textContent('.disc-edit')).includes('facultatif') && await p.evaluate(() => { const y = q => $(q).getBoundingClientRect().top; return y('#disc-ctx') < y('#disc-panel-test') && y('#disc-panel-test') < y('#disc-prep'); }));
  await p.fill('[data-hyp="name"]', 'Test du badge');
  await p.fill('[data-hyp="end"]', '2026-12-12');
  await p.fill('[data-hyp="owner"]', 'Camille');
  await p.fill('[data-hyp="text"]', 'un badge « vérifié » augmentera le nombre de fans inscrits');
  await p.fill('[data-hyp="method"]', 'inviter 100 fans avec badge et 100 sans');
  await p.fill('[data-hyp="metric"]', 'le nombre d’inscrits dans chaque groupe');
  await p.fill('[data-hyp="criterion"]', 'au moins deux fois plus d’inscrits avec le badge');
  await p.click('[data-act="disc-seg"][data-k="cost"][data-v="mid"]');
  await p.click('[data-act="disc-seg"][data-k="reliab"][data-v="high"]');
  s = await st();
  let hy = s.discovery[0].hypotheses[0];
  ok('Test Card enregistrée : name, end, owner, text, method, metric, criterion, coût et fiabilité', hy.name === 'Test du badge' && hy.end === '2026-12-12' && hy.owner === 'Camille' && hy.text.startsWith('un badge')
    && hy.method.startsWith('inviter') && hy.metric.startsWith('le nombre') && hy.criterion.startsWith('au moins') && hy.cost === 'mid' && hy.reliab === 'high', JSON.stringify(hy));
  ok('Coût et fiabilité : boutons Faible / Moyen / Élevé et Faible / Moyenne / Forte, choix actif marqué', (await p.locator('[data-k="cost"]').allTextContents()).join('|') === 'Faible|Moyen|Élevé'
    && (await p.locator('[data-k="reliab"]').allTextContents()).join('|') === 'Faible|Moyenne|Forte'
    && (await p.getAttribute('[data-k="cost"][data-v="mid"]', 'aria-pressed')) === 'true' && (await p.getAttribute('[data-k="cost"][data-v="low"]', 'aria-pressed')) === 'false');
  await p.click('[data-act="disc-seg"][data-k="cost"][data-v="mid"]');
  ok('Second clic sur le choix actif : coût retiré', (await fiche()).hypotheses[0].cost === '' && await p.evaluate(() => document.activeElement.dataset.v) === 'mid');
  await p.click('[data-act="disc-seg"][data-k="cost"][data-v="mid"]');
  // Clavier : flèches gauche / droite entre les deux onglets
  await p.focus('#disc-tab-test');
  await p.keyboard.press('ArrowRight');
  ok('Flèche droite : Learning Card affichée, focus sur son onglet', await tabSel() === 'learn' && await p.locator('#disc-panel-learn').isVisible() && !(await p.locator('#disc-panel-test').isVisible())
    && await p.evaluate(() => document.activeElement.id) === 'disc-tab-learn' && (await p.getAttribute('#disc-tab-learn', 'tabindex')) === '0' && (await p.getAttribute('#disc-tab-test', 'tabindex')) === '-1');
  await p.keyboard.press('ArrowLeft');
  ok('Flèche gauche : retour à la Test Card', await tabSel() === 'test' && await p.evaluate(() => document.activeElement.id) === 'disc-tab-test');
  await p.keyboard.press('End'); const e1 = await tabSel(); await p.keyboard.press('Home');
  ok('Fin / Début : dernière / première carte', e1 === 'learn' && await tabSel() === 'test');
  // Learning Card : l'hypothèse en citation non modifiable
  await p.keyboard.press('ArrowRight');
  const lcLabels = (await p.locator('#disc-panel-learn .tc-step > label').allTextContents()).map(t => t.replace(/\s+/g, ' ').trim());
  ok('Learning Card : ① Nous pensions que…, ② Nous avons observé…, ③ Nous en avons appris que…, ④ Donc, nous allons…', ['Nous pensions que…', 'Nous avons observé…', 'Nous en avons appris que…', 'Donc, nous allons…'].every((t, i) => lcLabels[i].startsWith(t)), lcLabels.join(' | '));
  ok('Learning Card : citation de l’hypothèse, non modifiable', (await p.textContent('#disc-quote')).includes('un badge « vérifié » augmentera') && await p.locator('#disc-quote input, #disc-quote textarea, #disc-quote [contenteditable]').count() === 0
    && await p.locator('#disc-panel-learn [data-hyp="text"]').count() === 0);
  ok('Learning Card : critère rappelé, date et verdict', (await p.textContent('#disc-crit')).includes('au moins deux fois') && await p.locator('#disc-panel-learn [data-hyp="learnedOn"]').count() === 1
    && (await p.locator('#disc-panel-learn [data-k="verdict"]').allTextContents()).join('|') === 'Confirmée|Infirmée|Non concluante');
  await p.keyboard.press('ArrowLeft');
  await p.fill('[data-hyp="text"]', 'un badge « vérifié » augmentera le nombre de fans inscrits, vraiment');
  await p.keyboard.press('Tab');   // sortie du champ : retour à la page
  ok('Texte de l’hypothèse modifié dans la Test Card : la citation suit', (await p.textContent('#disc-quote')).endsWith('vraiment'));
  // Enchaînement Test → Learning
  await p.click('#disc-panel-test [data-act="disc-tab"]');
  ok('« J’ai les résultats » : Learning Card affichée, focus sur « Nous avons observé… »', await tabSel() === 'learn' && await p.evaluate(() => document.activeElement.dataset.hyp) === 'result');
  await p.fill('[data-hyp="result"]', '5 inscrits sur 100 avec badge, 4 sur 100 sans');
  await p.fill('[data-hyp="learned"]', 'le badge coûte trop cher pour l’effet obtenu');
  await p.fill('[data-hyp="next"]', 'chercher la vraie cause du peu de partage');
  ok('Avant le verdict : la fiche est « À tester »', (await p.textContent('.disc-item.on .chips')).includes('À tester') && await p.locator('.disc-item.on .disc-st').count() === 1);
  await p.click('[data-act="disc-seg"][data-k="verdict"][data-v="refuted"]');
  hy = (await fiche()).hypotheses[0];
  ok('Verdict Infirmée : enregistré, date de l’apprentissage proposée (aujourd’hui)', hy.verdict === 'refuted' && hy.learnedOn === today && hy.result.startsWith('5 inscrits') && hy.learned.includes('trop cher') && hy.next.startsWith('chercher')
    && await tabSel() === 'learn', JSON.stringify(hy));
  ok('Verdict rendu : puce « Appris », une seule puce d’état', (await p.textContent('.disc-item.on .chips')).includes('Appris') && await p.locator('.disc-item.on .disc-st').count() === 1 && (await p.getAttribute('[data-k="verdict"][data-v="refuted"]', 'aria-pressed')) === 'true');
  await p.fill('[data-hyp="learnedOn"]', '2026-12-14'); await p.locator('[data-hyp="learnedOn"]').blur();
  ok('Date de l’apprentissage modifiable', (await fiche()).hypotheses[0].learnedOn === '2026-12-14');
  ok('Un seul bouton « Découper » dans la fiche (en-tête) ; « Copier pour Jira » est sous « Cadrage de la solution »', await p.locator('[data-act="disc-cut"]').count() === 1
    && await p.locator('.tc-cta [data-act="disc-cut"]').count() === 0 && await p.locator('.disc-prep-wrap .tc-cta [data-act="disc-copy"]').count() === 1 && (await p.textContent('#disc-copyinfo')).includes('Description') && !(await p.textContent('#view')).includes('Pas encore découpée en User Stories')
    && await p.evaluate(() => { const d = $('#disc-prep'), c = $('.disc-prep-wrap .tc-cta'); return !!(d.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING); }));
  ok('En-tête de fiche : bouton « Découper » plein, jamais abrégé', (await p.textContent('.disc-head .disc-cut-btn')).trim() === 'Découper' && (await p.getAttribute('.disc-head .disc-cut-btn', 'class')).includes('primary'));
  // Fiche sans contexte : rien à découper, mais la fiche l'explique et déplie le contexte
  await p.evaluate(() => { $('#disc-prep').open = false; });
  await p.waitForFunction(() => DISC.prep === false);
  await p.click('.disc-cut-btn', { force: true });
  await p.waitForSelector('#toast .err:has-text("Rien à découper")');
  ok('Découper sans contexte : message précis, « Cadrage de la solution » déplié et comportements attendus au curseur, on reste sur la fiche', await p.evaluate(() => $('#disc-prep').open && document.activeElement.id === 'disc-behaviors') && await p.locator('nav.tabs button.on[data-tab="discovery"]').count() === 1);
  await p.evaluate(() => { $('#toast').innerHTML = ''; });
  await p.screenshot({ path: SHOT + '/07-learning-card.png', fullPage: true });
  await p.click('#disc-tab-test');
  await p.screenshot({ path: SHOT + '/07-test-card.png', fullPage: true });
  await p.emulateMedia({ colorScheme: 'dark' });
  const tcBg = await p.evaluate(() => getComputedStyle($('#disc-panel-test')).backgroundColor);
  ok('Test Card : thème sombre (variable --panel)', tcBg === await panelBg(), tcBg);
  await p.screenshot({ path: SHOT + '/07-test-card-sombre.png', fullPage: true });
  await p.click('#disc-tab-learn');
  await p.screenshot({ path: SHOT + '/07-learning-card-sombre.png', fullPage: true });
  await p.emulateMedia({ colorScheme: 'light' });
  await p.setViewportSize({ width: 390, height: 800 });
  const mob = await p.evaluate(() => ({ page: document.documentElement.scrollWidth, tabs: $('.disc-tabs').getBoundingClientRect().right }));
  ok('Petit écran : pas de débordement horizontal, onglets visibles', mob.page <= 390 && mob.tabs <= 390, JSON.stringify(mob));
  await p.screenshot({ path: SHOT + '/07-learning-card-mobile.png', fullPage: true });
  await p.setViewportSize({ width: 1500, height: 1000 });
  await p.click('#disc-tab-test');

  // Alertes d'un test : lancé sans critère, fin passée sans verdict
  await p.locator('[data-act="disc-new"]').first().click();
  await p.fill('[data-disc="title"]', 'Livraison express');
  await p.locator('[data-act="disc-hyp-add"]').click();
  await p.fill('[data-hyp="text"]', 'les clients paieront 5 € pour être livrés le lendemain');
  await p.fill('[data-hyp="start"]', '2026-10-01'); await p.locator('[data-hyp="start"]').blur();
  ok('Test lancé sans critère de réussite : alerte', (await p.textContent('#disc-panel-test .disc-hyp-alerts')).includes('sans critère de réussite') && (await p.textContent('.disc-item.on .chips')).includes('Test en cours'));
  await p.fill('[data-hyp="criterion"]', 'au moins 3 % de clics'); await p.locator('[data-hyp="criterion"]').blur();
  await p.fill('[data-hyp="end"]', '2026-10-15'); await p.locator('[data-hyp="end"]').blur();
  ok('Fin prévue passée sans verdict : alerte (critère saisi : l’autre alerte disparaît)', (await p.textContent('#disc-panel-test .disc-hyp-alerts')).includes('Date de fin passée sans verdict') && !(await p.textContent('#disc-panel-test .disc-hyp-alerts')).includes('sans critère'));
  await p.fill('[data-hyp="end"]', '2026-09-01'); await p.locator('[data-hyp="end"]').blur();
  await p.waitForSelector('#toast .err:has-text("fin prévue")');
  ok('Fin avant le début : refusée', (await fiche()).hypotheses[0].end === '2026-10-15');
  await p.evaluate(() => { $('#toast').innerHTML = ''; });

  // 10. Statut et décision : alerte « Test Card sans verdict » non bloquante, bloc « Décision » simple
  await p.selectOption('[data-disc="status"]', 'valid'); await p.waitForSelector('#disc-dec');
  ok('Validée avec une Test Card sans verdict : avertissement dans la fenêtre', (await p.textContent('#disc-dec .warnbox')).includes('1 Test Card sans verdict'), await p.textContent('#disc-dec'));
  await p.locator('.modal-back button', { hasText: 'Annuler' }).click();
  s = await st();
  ok('Décision annulée : statut inchangé, rien dans le journal', s.discovery[0].status === 'explore' && (await p.inputValue('[data-disc="status"]')) === 'explore' && s.discovery[0].decisions.length === 0);
  await p.selectOption('[data-disc="status"]', 'valid'); await p.waitForSelector('#disc-dec');
  ok('Fenêtre de décision : raison et date, pas de liste d’hypothèses pour une fiche à une hypothèse', await p.locator('#disc-dec [data-dhyp]').count() === 0 && await p.locator('#disc-dec-reason').count() === 1);
  await p.locator('.modal-back button', { hasText: 'Enregistrer la décision' }).click();
  await p.waitForSelector('#toast .err:has-text("raison")');
  ok('Raison obligatoire : la fenêtre reste ouverte', await p.locator('#disc-dec').count() === 1 && (await fiche()).status === 'explore');
  await p.fill('#disc-dec-reason', 'On y va quand même ; verdict à rendre'); await p.fill('#disc-dec-date', '2026-10-01');
  await p.locator('.modal-back button', { hasText: 'Enregistrer la décision' }).click(); await p.waitForSelector('#disc-dec', { state: 'detached' });
  s = await st();
  ok('Décision enregistrée (statut, raison, date)', s.discovery[0].status === 'valid' && s.discovery[0].decisions.length === 1 && s.discovery[0].decisions[0].date === '2026-10-01' && s.discovery[0].decisions[0].reason.startsWith('On y va'));
  await p.click('#disc-tab-learn');
  ok('Alerte « 1 Test Card sans verdict », non bloquante (copie possible)', (await p.textContent('#disc-hyp-warn')).includes('1 Test Card sans verdict') && await p.locator('[data-act="disc-copy"]').isEnabled()
    && !(await p.textContent('.disc-edit')).includes('hypothèses importantes'));
  const dec1 = await p.textContent('#disc-decisions');
  ok('Bloc « Décision » : statut, date, raison', ['Validée', '01/10/2026', 'On y va quand même'].every(t => dec1.includes(t)), dec1);
  await p.click('[data-act="disc-seg"][data-k="verdict"][data-v="confirmed"]');
  await p.fill('[data-hyp="result"]', '4,2 % de clics'); await p.fill('[data-hyp="learned"]', 'les gros paniers cliquent deux fois plus'); await p.fill('[data-hyp="next"]', 'proposer la livraison express dès 150 €');
  ok('Verdict rendu : plus d’alerte', await p.locator('#disc-hyp-warn').count() === 0 && (await fiche()).hypotheses[0].verdict === 'confirmed');
  await copyJira();
  const c3 = await clip();
  ok('Copier pour Jira : hypothèse confirmée avec son résultat, son enseignement et la suite', c3.includes('Hypothèses confirmées\n- les clients paieront 5 € pour être livrés le lendemain (4,2 % de clics) — Appris : les gros paniers cliquent deux fois plus — Suite : proposer la livraison express dès 150 €'), c3);
  ok('Texte du découpage INVEST : sans les hypothèses', !(await p.evaluate(() => discText(discCur()))).includes('Hypothèses'));
  await p.selectOption('[data-disc="status"]', 'drop'); await p.waitForSelector('#disc-dec');
  await p.fill('#disc-dec-reason', 'Les transporteurs ne livrent pas le lendemain en zone rurale');
  await p.locator('.modal-back button', { hasText: 'Enregistrer la décision' }).click(); await p.waitForSelector('#disc-dec', { state: 'detached' });
  await p.click('#disc-tab-learn');
  s = await st();
  ok('Deux décisions conservées, une seule affichée (la dernière)', s.discovery[0].decisions.length === 2 && s.discovery[0].decisions[0].status === 'drop' && await p.locator('#disc-decisions li').count() === 1
    && (await p.textContent('#disc-decisions')).includes('Abandonnée') && (await p.textContent('#disc-decisions')).includes('1 décision plus ancienne conservée'), await p.textContent('#disc-decisions'));
  await p.screenshot({ path: SHOT + '/08-decision.png', fullPage: true });

  // Liste : filtre Toutes / À tester / Appris, une seule puce d'état, état vide explicite
  const filt = async v => { await p.click(`[data-act="disc-filter"][data-v="${v}"]`); return (await p.locator('.disc-item .disc-t').allTextContents()).map(t => t.trim()); };
  ok('Filtre : trois boutons Toutes, À tester, Appris', (await p.locator('.disc-filter button').allTextContents()).join('|') === 'Toutes|À tester|Appris' && (await p.getAttribute('[data-v="all"]', 'aria-pressed')) === 'true');
  const all0 = await filt('all');
  ok('Chaque fiche porte une seule puce d’état', (await p.$$eval('.disc-item', l => l.every(x => x.querySelectorAll('.disc-st').length === 1))));
  const tst = await filt('test'), app = await filt('learned');
  ok('Filtre « À tester » : les fiches sans verdict ; « Appris » : abandonnées, validées ou tranchées, avec ce qu’on en a appris', tst.every(t => !app.includes(t)) && tst.length + app.length === all0.length
    && app.includes('Livraison express') && app.includes('Badge vérifié') && !tst.includes('Livraison express')
    && (await p.locator('.disc-item', { hasText: 'Livraison express' }).textContent()).includes('Appris : Les transporteurs ne livrent pas'), `${all0.join(',')} / ${tst.join(',')} / ${app.join(',')}`);
  const keep = await p.evaluate(() => JSON.stringify(S.discovery));
  await p.evaluate(() => { DISC.list = 'test'; S.discovery.forEach(f => { f.status = 'drop'; }); render(); });
  ok('Filtre « À tester » sans fiche : message explicite', (await p.textContent('#disc-fiches')).includes('Aucune fiche à tester'));
  await p.evaluate(() => { DISC.list = 'learned'; S.discovery.forEach(f => { f.status = 'explore'; f.hypotheses = []; }); render(); });
  ok('Filtre « Appris » sans fiche : message explicite', (await p.textContent('#disc-fiches')).includes('Aucune fiche apprise'));
  await p.evaluate(k => { S.discovery = JSON.parse(k); DISC.list = 'all'; render(); }, keep);   // état d'avant l'essai : rien n'a été enregistré entre-temps
  await p.screenshot({ path: SHOT + '/09-liste.png', fullPage: true });

  // 11. Export et import : nouveaux champs, type / importance / preuve conservés, contrôle des valeurs
  const [ex2] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="disc-export"]')]);
  const ex2F = JSON.parse(fs.readFileSync(await ex2.path(), 'utf8')).fiches[0];
  ok('Export : champs de la Test Card et de la Learning Card, type, importance et preuve conservés', ex2F.hypotheses.length === 1 && ['name', 'owner', 'metric', 'learnedOn', 'method', 'criterion', 'result', 'learned', 'next', 'cost', 'reliab', 'type', 'importance', 'evidence'].every(k => k in ex2F.hypotheses[0])
    && ex2F.hypotheses[0].owner === '' && ex2F.decisions.length === 2, JSON.stringify(ex2F.hypotheses[0]));
  const n0 = (await st()).discovery.length;
  await p.setInputFiles('#file-disc', await ex2.path());
  await p.waitForFunction(n => S.discovery.length === n + 1, n0);
  s = await st();
  const im2 = s.discovery[0], src = s.discovery[1];
  const strip = h => { const o = Object.assign({}, h); delete o.id; return JSON.stringify(Object.keys(o).sort().map(k => [k, o[k]])); };
  ok('Aller-retour export / import : l’hypothèse revient identique (identifiant renouvelé), décisions conservées', im2.hypotheses.length === 1 && im2.hypotheses[0].id !== src.hypotheses[0].id
    && ['text', 'name', 'owner', 'metric', 'method', 'criterion', 'result', 'learned', 'next', 'cost', 'reliab', 'learnedOn', 'start', 'end', 'verdict', 'type', 'importance', 'evidence'].every(k => im2.hypotheses[0][k] === src.hypotheses[0][k])
    && im2.decisions.length === 2 && im2.decisions[0].status === 'drop' && im2.decisions[1].status === 'valid', strip(im2.hypotheses[0]));
  fs.writeFileSync(tmp + '/piege2.json', JSON.stringify({ app: 'outil-po', type: 'fiche-cadrage', version: 1, fiches: [{ title: 'Piège 2',
    hypotheses: [{ id: 'h', text: '<b>x</b>', type: 'pirate', importance: 'énorme', evidence: 3, verdict: 'pirate', method: { a: 1 }, name: '<i>n</i>', owner: 5, metric: [1], cost: 'gigantesque', reliab: 7, learnedOn: 'pas une date', start: '2026-02-30x' }, 'chaîne', null],
    decisions: [{ status: 'pirate', reason: 'x' }, { status: 'drop', date: 'pas une date', reason: 'r', hyps: ['inconnu', 'h'] }, 'texte'] }] }));
  await p.setInputFiles('#file-disc', tmp + '/piege2.json');
  await p.waitForFunction(n => S.discovery.length === n + 2, n0);
  const pg = (await st()).discovery[0], ph = pg.hypotheses[0] || {}, pd = pg.decisions[0] || {};
  ok('Import contrôlé : valeurs inconnues ramenées aux valeurs sûres (type, coût, date, texte)', pg.hypotheses.length === 1 && ph.type === 'desir' && ph.importance === 'low' && ph.evidence === 'weak' && ph.verdict === 'open' && ph.method === '' && ph.id !== 'h'
    && ph.cost === '' && ph.reliab === '' && ph.learnedOn === '' && ph.start === '' && ph.owner === '5' && ph.metric === '' && ph.name === '<i>n</i>'
    && pg.decisions.length === 1 && pd.status === 'drop' && pd.date === '' && pd.hyps.length === 1 && pd.hyps[0] === ph.id, JSON.stringify(pg).slice(0, 400));
  ok('Hypothèse importée échappée', await p.locator('.disc-edit b', { hasText: /^x$/ }).count() === 0 && await p.locator('.disc-edit i', { hasText: /^n$/ }).count() === 0 && (await p.inputValue('[data-hyp="text"]')) === '<b>x</b>');

  // 12. Fiche ancienne à plusieurs hypothèses : lisible, rien de perdu
  const legacy = { id: 'vieille', title: 'Fiche ancienne', problem: 'Un problème', status: 'test', jiraKey: '', analysisKey: '', rules: [{ id: 'r', text: 'ancienne règle' }],
    hypotheses: [
      { id: 'a1', text: 'Nous pensons que les clients veulent étaler', type: 'viab', importance: 'high', evidence: 'strong', method: 'Smoke test', criterion: '3 % de clics', result: '4,2 %', learned: 'Ça marche', next: 'Construire', start: '2026-10-01', end: '2026-10-15', verdict: 'confirmed', interviews: ['zz'] },
      { id: 'a2', text: 'Nous pensons que les transporteurs suivront', type: 'faisa', importance: 'low', evidence: 'weak', method: '', criterion: '', result: '', verdict: 'open' }],
    decisions: [{ id: 'd1', status: 'valid', date: '2026-10-16', reason: 'Concluant', hyps: ['a1', 'a2'], at: 1 }], review: [], created: 1, updated: 1 };
  const before = JSON.stringify(legacy);
  await p.evaluate(l => { S.discovery.unshift(JSON.parse(JSON.stringify(l))); DISC.sel = 'vieille'; DISC.hyp = null; DISC.tab = 'test'; render(); }, legacy);
  ok('Fiche ancienne : ouverte sur la Test Card de H1, sélecteur H1 / H2', await tabSel() === 'test' && (await p.locator('.tc-hsel button').allTextContents()).join('|') === 'H1|H2' && (await p.inputValue('[data-hyp="text"]')).includes('veulent étaler')
    && (await p.inputValue('[data-hyp="method"]')) === 'Smoke test' && (await p.inputValue('[data-hyp="criterion"]')) === '3 % de clics' && (await p.inputValue('[data-hyp="name"]')) === '');
  await p.click('#disc-tab-learn');
  ok('Fiche ancienne : Learning Card de H1 (résultat, appris, suite, verdict) lisible', (await p.inputValue('[data-hyp="result"]')) === '4,2 %' && (await p.inputValue('[data-hyp="learned"]')) === 'Ça marche' && (await p.inputValue('[data-hyp="next"]')) === 'Construire'
    && (await p.getAttribute('[data-k="verdict"][data-v="confirmed"]', 'aria-pressed')) === 'true');
  await p.click('[data-act="disc-hyp-sel"][data-id="a2"]');
  ok('Sélecteur : H2 affichée avec sa propre carte', (await p.getAttribute('[data-act="disc-hyp-sel"][data-id="a2"]', 'aria-pressed')) === 'true' && (await p.inputValue('[data-hyp="text"]')).includes('transporteurs'));
  await p.click('#disc-tab-test');
  await p.fill('[data-hyp="method"]', 'Appeler deux transporteurs');
  const afterEdit = (await st()).discovery[0];
  ok('Rien n’est perdu : type, importance, preuve, entretiens cités, ancien atelier et décision intacts', afterEdit.hypotheses[0].type === 'viab' && afterEdit.hypotheses[0].importance === 'high' && afterEdit.hypotheses[0].evidence === 'strong'
    && afterEdit.hypotheses[1].type === 'faisa' && afterEdit.hypotheses[1].method === 'Appeler deux transporteurs' && afterEdit.hypotheses[0].interviews[0] === 'zz'
    && afterEdit.rules[0].text === 'ancienne règle' && JSON.stringify(afterEdit.decisions) === JSON.stringify(legacy.decisions)
    && JSON.stringify(afterEdit.hypotheses[0]) === JSON.stringify(legacy.hypotheses[0]), JSON.stringify(afterEdit.hypotheses[0]));
  ok('Décision d’une fiche à plusieurs hypothèses : hypothèses justificatives citées', (await p.textContent('#disc-decisions')).includes('H1') && (await p.textContent('#disc-decisions')).includes('H2'));
  await p.selectOption('[data-disc="status"]', 'drop'); await p.waitForSelector('#disc-dec');
  ok('Fiche à plusieurs hypothèses : la fenêtre de décision garde les cases d’hypothèses', await p.locator('#disc-dec [data-dhyp]').count() === 2);
  await p.locator('.modal-back button', { hasText: 'Annuler' }).click();
  const [ex3] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="disc-export"]')]);
  const ex3F = JSON.parse(fs.readFileSync(await ex3.path(), 'utf8')).fiches[0];
  ok('Export d’une fiche ancienne : les deux hypothèses avec type, importance et preuve', ex3F.hypotheses.length === 2 && ex3F.hypotheses[0].type === 'viab' && ex3F.hypotheses[0].importance === 'high' && ex3F.hypotheses[0].evidence === 'strong' && ex3F.hypotheses[1].type === 'faisa'
    && ex3F.hypotheses[0].learned === 'Ça marche' && ex3F.decisions[0].hyps.length === 2);
  await p.setInputFiles('#file-disc', await ex3.path());
  await p.waitForFunction(() => S.discovery.filter(f => f.title === 'Fiche ancienne').length === 2);
  const back = (await st()).discovery[0];
  ok('Réimport d’une fiche ancienne : deux hypothèses, décision reliée aux nouveaux identifiants, type / importance / preuve conservés', back.id !== 'vieille' && back.hypotheses.length === 2 && back.hypotheses[0].id !== 'a1'
    && back.decisions[0].hyps.join() === back.hypotheses.map(h => h.id).join() && back.hypotheses[0].type === 'viab' && back.hypotheses[0].importance === 'high' && back.hypotheses[0].evidence === 'strong' && back.hypotheses[1].type === 'faisa'
    && back.hypotheses[0].learned === 'Ça marche' && !('interviews' in back.hypotheses[0]));
  await p.evaluate(() => { S.discovery = S.discovery.filter(f => f.id === 'vieille' || f.title !== 'Fiche ancienne'); DISC.sel = 'vieille'; render(); });
  await p.evaluate(() => { S.discovery[0].hypotheses = []; render(); });
  ok('Fiche sans aucune hypothèse : invitation à écrire la Test Card (pas d’onglets vides)', await p.locator('#disc-nocard').count() === 1 && await p.locator('.disc-tabs').count() === 0);
  await p.click('#disc-nocard [data-act="disc-hyp-add"]');
  ok('« Écrire la Test Card » : une hypothèse vide, prête à remplir', (await p.evaluate(() => S.discovery[0].hypotheses.length)) === 1 && await p.evaluate(() => document.activeElement.dataset.hyp) === 'text');
  await p.click('#disc-panel-test .tc-more > summary'); await p.click('#disc-panel-test [data-act="disc-hyp-del"]'); await confirm();
  ok('Hypothèse supprimée : la fiche reste', (await p.evaluate(() => S.discovery[0].hypotheses.length)) === 0 && await p.locator('#disc-nocard').count() === 1);
  await p.evaluate(() => { S.discovery = S.discovery.filter(f => f.id !== 'vieille'); DISC.sel = null; save(); render(); });

  // 12 bis. Frise fidèle, fiche sans contexte, Learning Card dans l'ordre du travail
  const seed = (extra, hyp) => p.evaluate(([e, h]) => {
    S.discovery = [Object.assign({ id: 'fz', title: 'Fiche frise', status: 'test', jiraKey: '', analysisKey: '', problem: '', behaviors: '', decisions: [],
      hypotheses: [Object.assign({ id: 'hz', text: 'Les clients paieront en 3 fois', name: 'Test bouton', owner: '', method: 'Bouton factice', cost: '', reliab: '', metric: 'Clics', criterion: 'Au moins 3 % de clics',
        result: '', learned: '', next: '', start: addDays(todayS(), -3), end: addDays(todayS(), 9), learnedOn: '', type: 'desir', importance: 'low', evidence: 'weak', verdict: 'open' }, h)] }, e)];
    DISC.sel = 'fz'; DISC.hyp = null; DISC.tab = 'test'; DISC.ctx = false; DISC.prep = false; DISC.list = 'all'; save(); render();
  }, [extra, hyp || {}]);
  const notes = () => p.$$eval('.disc-path li', l => l.map(x => x.querySelector('small').textContent));
  await seed({ jiraKey: 'PAY-1' });
  ok('Frise : test sans verdict mais ticket créé, « Tester » à compléter (plus de coche trompeuse), « Valider » aussi', (await pathStates()) === 'todo,todo,done,on' && (await notes())[0].startsWith('À compléter : test en cours jusqu’au'), (await pathStates()) + ' ' + (await notes()).join('|'));
  ok('Frise : toujours cinq colonnes, « Mesurer » grisée et non cliquable sans ticket livré', await p.locator('.disc-path li').count() === 5 && await p.locator('.disc-path li.idle').count() === 1
    && (await notes())[4] === 'Après la livraison du ticket' && await p.locator('.disc-path li.idle [data-act]').count() === 0);
  ok('Frise : l’état est écrit (sous-texte) et lu (aria-label), l’étape à faire porte aria-current', (await p.getAttribute('.disc-path li:nth-child(1) [data-act="disc-go"]', 'aria-label')).startsWith('Étape 1, Tester : à compléter.')
    && (await p.locator('.disc-path li[aria-current="step"]').count()) === 1 && (await p.locator('.disc-path li.todo').first().textContent()).includes('À compléter'));
  await seed({}, { start: '' });
  ok('Frise : Test Card écrite non lancée, « Test à lancer », étape ① à faire', (await notes())[0] === 'Test à lancer' && (await pathStates()) === 'on,,,');
  await seed({ status: 'valid' }, { verdict: 'confirmed', learnedOn: '2026-11-04' });
  ok('Frise : verdict rendu, « Tester » faite avec son verdict, ③ à faire', (await pathStates()) === 'done,done,on,' && (await notes())[0] === 'Verdict : Confirmée');
  await seed({ status: 'drop' }, { verdict: 'refuted' });
  ok('Frise : sous-texte du statut', (await notes())[1] === 'Statut : Abandonnée');

  // Fiche sans contexte : « Découper » indisponible, avec la raison
  await seed({});
  ok('Sans contexte : « Découper » marqué indisponible, la raison en infobulle', await p.getAttribute('.disc-cut-btn', 'aria-disabled') === 'true' && (await p.getAttribute('.disc-cut-btn', 'title')).includes('Renseignez d’abord le contexte'));
  await p.click('.disc-cut-btn', { force: true });
  ok('Clic sans contexte : le message explique, on reste sur Discovery avec le contexte déplié', (await p.evaluate(() => tab)) === 'discovery' && await p.evaluate(() => $('#disc-prep').open)
    && await p.locator('#toast div:has-text("Rien à découper")').count() >= 1);
  await p.fill('#disc-behaviors', 'Le client doit pouvoir payer en 3 fois');
  ok('Contexte saisi : « Découper » redevient disponible sans redessiner', await p.getAttribute('.disc-cut-btn', 'aria-disabled') === null && (await p.getAttribute('.disc-cut-btn', 'title')) === 'Ouvrir le Découpage INVEST avec le texte de la fiche');
  await p.fill('#disc-behaviors', '');
  ok('Contexte vidé : « Découper » indisponible de nouveau', await p.getAttribute('.disc-cut-btn', 'aria-disabled') === 'true');
  await p.evaluate(() => { S.discovery[0].hypotheses = []; render(); });
  ok('Sans Test Card ni contexte : une seule invitation, ni bandeau ni avertissement', await p.locator('#disc-nocard').count() === 1 && await p.locator('.tc-cta, #disc-warn').count() === 0);

  // Learning Card : critère, citation, faits, enseignement, décision, puis verdict et date ; proposition de validation
  await seed({ behaviors: 'Le client doit pouvoir payer en 3 fois' }, { verdict: 'open' });
  await p.click('#disc-tab-learn');
  const order = await p.evaluate(() => ['#disc-crit', '#disc-quote', '[data-hyp="result"]', '[data-hyp="learned"]', '[data-hyp="next"]', '[data-act="disc-seg"][data-k="verdict"]', '#disc-decisions']
    .map(q => { const e = $('#disc-panel-learn ' + q); return e ? e.getBoundingClientRect().top : -1; }));
  ok('Learning Card : critère visible en tête, puis citation, faits, enseignement, décision à prendre, verdict (avec sa date), puis les décisions notées', order.every(y => y > 0) && order.every((y, i) => !i || y > order[i - 1]), order.join(' < '));
  ok('Learning Card : le critère fixé avant le test est dans un encadré lisible', (await p.textContent('#disc-crit')).includes('Au moins 3 % de clics') && (await p.textContent('#disc-crit')).includes('Critère fixé avant le test'));
  ok('Verdict encore ouvert : aucune proposition de validation', await p.locator('#disc-suggest').count() === 0);
  await p.click('[data-act="disc-seg"][data-k="verdict"][data-v="confirmed"]');
  ok('Verdict « Confirmée » : la fiche peut passer à « Validée » (proposition, statut inchangé)', await p.locator('#disc-suggest [data-act="disc-validate"]').count() === 1 && (await p.evaluate(() => S.discovery[0].status)) === 'test');
  await p.click('#disc-suggest [data-act="disc-validate"]'); await p.waitForSelector('#disc-dec');
  ok('La proposition ouvre la décision habituelle (raison demandée), rien n’est validé tout seul', (await p.textContent('#disc-dec')).includes('Validée') && (await p.evaluate(() => S.discovery[0].status)) === 'test');
  await p.locator('.modal-back button', { hasText: 'Annuler' }).click(); await p.waitForSelector('#disc-dec', { state: 'detached' });
  ok('Annuler : statut inchangé, proposition toujours là', (await p.evaluate(() => S.discovery[0].status)) === 'test' && await p.locator('#disc-suggest').count() === 1);
  await p.click('[data-act="disc-seg"][data-k="verdict"][data-v="refuted"]');
  ok('Verdict « Infirmée » : pas de proposition', await p.locator('#disc-suggest').count() === 0);
  await seed({ status: 'valid' }, { verdict: 'confirmed' }); await p.click('#disc-tab-learn');
  ok('Fiche déjà validée : pas de proposition', await p.locator('#disc-suggest').count() === 0);

  // 12 ter. Dates en toutes lettres, menu « Plus… », colonnes de la Test Card
  await seed({}, { start: '2026-11-19', end: '2026-12-03' });
  ok('Date saisie : écrite en toutes lettres sous le champ (le natif MM/JJ/AAAA prête à confusion)', (await p.textContent('#hyp-0-end-w')) === 'jeudi 3 décembre 2026' && (await p.textContent('#hyp-0-start-w')) === 'jeudi 19 novembre 2026'
    && (await p.getAttribute('#hyp-0-end', 'aria-describedby')) === 'hyp-0-end-w');
  await p.fill('#hyp-0-end', '2026-12-04'); await p.locator('#hyp-0-end').blur();
  ok('Date modifiée : la mention suit', (await p.textContent('#hyp-0-end-w')) === 'vendredi 4 décembre 2026');
  await p.fill('#hyp-0-end', '2026-11-10'); await p.locator('#hyp-0-end').blur();
  ok('Fin avant le début : refusée, la mention revient à la date conservée', (await p.textContent('#hyp-0-end-w')) === 'vendredi 4 décembre 2026' && (await p.inputValue('#hyp-0-end')) === '2026-12-04');
  await p.setViewportSize({ width: 1366, height: 768 });
  const cols = () => p.$$eval('#disc-panel-test .tc-meta > div', l => l.map(x => Math.round(x.getBoundingClientRect().top)));
  const colsA = await cols();
  ok('1366 px : les quatre champs de la Test Card en 2 × 2, « Nom du test » pleine largeur de sa demi-rangée', colsA[0] === colsA[1] && colsA[2] === colsA[3] && colsA[2] > colsA[0]);
  await p.setViewportSize({ width: 1500, height: 900 });
  const colsB = await cols();
  ok('1500 px : les quatre champs sur une rangée', new Set(colsB).size === 1);
  ok('Pied de la Test Card : « Supprimer l’hypothèse » et « + Autre hypothèse » dans « Plus… », fermé par défaut',
    await p.locator('#disc-panel-test .tc-foot > [data-act="disc-hyp-del"], #disc-panel-test .tc-foot > [data-act="disc-hyp-add"]').count() === 0 && !(await p.locator('#disc-panel-test .tc-more [data-act="disc-hyp-del"]').isVisible()));
  await p.click('#disc-panel-test .tc-more > summary');
  ok('« Plus… » ouvert : les deux actions apparaissent', await p.locator('#disc-panel-test .tc-more [data-act="disc-hyp-del"]').isVisible() && await p.locator('#disc-panel-test .tc-more [data-act="disc-hyp-add"]').isVisible());
  await p.click('#disc-title');
  ok('Clic ailleurs : le menu se ferme', !(await p.locator('#disc-panel-test .tc-more [data-act="disc-hyp-del"]').isVisible()));
  await p.click('#disc-panel-test .tc-more > summary'); await p.keyboard.press('Escape');
  ok('Échap : le menu se ferme et le focus revient sur « Plus… »', !(await p.locator('#disc-panel-test .tc-more [data-act="disc-hyp-del"]').isVisible()) && await p.evaluate(() => document.activeElement.tagName) === 'SUMMARY');

  // 12 quater. Contexte en deux blocs
  await seed({ problem: 'Un panier sur trois est abandonné.\nSuite de l’énoncé', persona: 'Client particulier', jiraKey: '' }, {});
  ok('Deux blocs repliés par défaut, chacun avec son résumé en une ligne', await p.evaluate(() => !$('#disc-ctx').open && !$('#disc-prep').open)
    && (await p.textContent('#disc-ctx-sum')).includes('2 sur 4') && (await p.textContent('#disc-ctx-sum')).includes('Un panier sur trois est abandonné.') && !(await p.textContent('#disc-ctx-sum')).includes('Suite de l’énoncé')
    && (await p.textContent('#disc-prep-sum')).includes('0 sur 5') && (await p.textContent('#disc-prep-sum')).includes('comportements attendus à saisir'));
  ok('Le bandeau « Copier pour Jira » reste visible sous « Cadrage de la solution », bloc replié', await p.locator('.disc-prep-wrap .tc-cta [data-act="disc-copy"]').isVisible() && await p.locator('#disc-behaviors').isHidden());
  ok('Les cinq rubriques du ticket sont dans « Cadrage de la solution », les quatre du cadrage dans « Cadrage du problème »',
    JSON.stringify(await p.$$eval('#disc-prep [data-disc]', l => l.map(x => x.dataset.disc))) === JSON.stringify(['solution', 'behaviors', 'outOfScope', 'success', 'jiraKey'])
    && JSON.stringify(await p.$$eval('#disc-ctx [data-disc]', l => l.map(x => x.dataset.disc))) === JSON.stringify(['problem', 'persona', 'when', 'want', 'so', 'outcome']));
  await p.focus('#disc-prep > summary'); await p.keyboard.press('Enter');
  ok('Clavier : Entrée sur le résumé déplie le bloc et l’état est mémorisé', await p.evaluate(() => $('#disc-prep').open && DISC.prep === true));
  await p.fill('#disc-behaviors', 'Le client doit pouvoir payer en 3 fois'); await p.fill('#disc-success', 'Taux d’abandon < 20 %'); await p.fill('#disc-jiraKey', 'pay-77'); await p.locator('#disc-jiraKey').blur();
  ok('Le résumé suit la saisie : 3 sur 5, prêt à découper', (await p.textContent('#disc-prep-sum')).includes('3 sur 5') && (await p.textContent('#disc-prep-sum')).includes('prêt à découper'));
  await p.click('#disc-ctx > summary'); await p.fill('#disc-persona', ''); await p.fill('#disc-problem', '');
  ok('Cadrage vidé : « rien de saisi » dans le résumé', (await p.textContent('#disc-ctx-sum')).includes('rien de saisi'));
  await p.click('#disc-tab-learn'); await p.click('#disc-tab-test');
  ok('Les blocs gardent leur état d’un onglet à l’autre et après un nouvel affichage', await p.evaluate(() => { render(); return $('#disc-prep').open && $('#disc-ctx').open; }));
  ok('Données inchangées : mêmes champs sur la fiche, mêmes champs exportés', await p.evaluate(() => S.discovery[0].behaviors === 'Le client doit pouvoir payer en 3 fois' && S.discovery[0].jiraKey === 'PAY-77' && S.discovery[0].success === 'Taux d’abandon < 20 %'
    && DISC_FIELDS.join() === 'title,problem,persona,outcome,solution,behaviors,outOfScope,success'));
  await p.evaluate(() => { DISC.prep = false; render(); });
  await p.locator('.disc-path li').nth(2).locator('[data-act="disc-go"]').click();
  ok('Frise : ③ Créer dans Jira déplie « Cadrage de la solution » sur la clé Jira', await p.evaluate(() => $('#disc-prep').open) && await p.locator('#disc-jiraKey').isVisible());
  await p.evaluate(() => { DISC.prep = false; todoDisc('fz', 'delivery'); });
  ok('Rappel Discovery (td-disc, delivery) : même renvoi', await p.evaluate(() => $('#disc-prep').open) && await p.locator('#disc-jiraKey').isVisible());
  await p.evaluate(() => { S.discovery = [Object.assign(S.discovery[0], { problem: '', persona: '', behaviors: '', success: '' })]; DISC.prep = false; render(); });
  await p.click('.disc-cut-btn', { force: true });
  ok('Découper sans rien : « Cadrage de la solution » s’ouvre, curseur sur les comportements attendus', await p.evaluate(() => $('#disc-prep').open && document.activeElement.id === 'disc-behaviors'));

  // 13. Aide : une seule fenêtre « Test Card et Learning Card"
  ok('Aide : un seul bouton « Comment ça marche ? » dans le titre, plus d’aide des hypothèses ni de mode d’emploi séparés', await p.locator('.page-head-top [data-act="disc-guide"]').count() === 1
    && await p.locator('[data-act="disc-hyp-help"], [data-act="exp-help"], .disc-qm').count() === 0);
  await p.locator('.page-head-top [data-act="disc-guide"]').click(); await p.waitForSelector('#disc-help');
  const hTabs = (await p.locator('#disc-help [role="tab"]').allTextContents()).map(t => t.trim());
  ok('Aide : fenêtre « Test Card et Learning Card » à sommaire', (await p.textContent('.modal-back .modal')).includes('Test Card et Learning Card') && ['Pourquoi', 'Parcours complet', 'Test Card', 'Learning Card', 'Exemple'].every((t, i) => hTabs[i] === t) && await p.locator('.modal-back').count() === 1, hTabs.join('|'));
  await p.locator('#disc-help [role="tab"]', { hasText: 'Parcours complet' }).click();
  const hPath = await p.textContent('#disc-help [data-sec="path"][role="tabpanel"]');
  ok('Aide : parcours complet, du sujet au bilan, dans l’ordre', ['Repérer le sujet', 'Cadrer le problème', 'Tester', 'Valider', 'Cadrer la solution', 'Créer dans Jira', 'Découper', 'Mesurer'].map(t => hPath.indexOf(t)).every((x, i, l) => x >= 0 && (i === 0 || x > l[i - 1]))
    && hPath.includes('Prism n’en crée aucun') && await p.locator('#disc-help [data-sec="path"] .step-no').count() === 5);
  await p.locator('#disc-help [role="tab"]', { hasText: 'Exemple' }).click();
  const hEx = await p.textContent('#disc-help [data-sec="example"][role="tabpanel"]');
  ok('Aide : exemple « badge vérifié », Test Card puis Learning Card', ['Badge vérifié', 'Nous pensons que', 'Pour le vérifier, nous allons', 'Et nous mesurerons', 'Nous aurons raison si', 'Nous avons observé', 'Nous en avons appris que', 'Donc, nous allons'].every(t => hEx.includes(t)));
  await p.locator('#disc-help [role="tab"]', { hasText: /^Test Card$/ }).click();
  ok('Aide : exemples « Bon » et « À éviter »', await p.locator('#disc-help [data-sec="test"] .disc-help-ex.good').count() >= 1 && await p.locator('#disc-help [data-sec="test"] .disc-help-ex.bad').count() >= 1);
  ok('Aide : pas de vocabulaire anglais « Job » ni « Delivery » dans les titres de la fiche', !/\bDelivery\b/.test(await p.textContent('.disc-edit')) && !/\bJob\b/.test(await p.textContent('.disc-edit')));
  await p.evaluate(() => { $('#toast').innerHTML = ''; });
  await p.screenshot({ path: SHOT + '/10-aide.png' });
  await p.emulateMedia({ colorScheme: 'dark' });
  const helpBg = await p.evaluate(() => getComputedStyle($('.modal-back .modal')).backgroundColor);
  ok('Aide : thème sombre (variables du thème)', helpBg === await panelBg(), helpBg);
  await p.screenshot({ path: SHOT + '/10-aide-sombre.png' });
  await p.emulateMedia({ colorScheme: 'light' });
  await p.keyboard.press('Escape');
  ok('Aide : Échap ferme la fenêtre', await p.locator('#disc-help').count() === 0);

  // 14. Fiches abîmées ou en double au chargement (sauvegarde, synchronisation, données anciennes) : remises en forme, rien ne plante
  await p.evaluate(() => { $('#toast').innerHTML = ''; });
  const sane = await p.evaluate(() => { const a = JSON.stringify([S.discovery, S.interviews]); loadState(clone(S)); return a === JSON.stringify([S.discovery, S.interviews]) && !$('#toast').textContent.includes('écarté'); });
  ok('Chargement : données saines inchangées, aucun message', sane);
  const fixed = await p.evaluate(() => {
    const st = clone(S), base = st.discovery[0];
    st.discovery = [null, 'x', 42, [],
      { ...clone(base), id: 'dup', title: 123, problem: { x: 1 }, job: 'abîmé', status: 'bizarre', hypotheses: 'abîmé', decisions: { x: 1 }, review: 'abîmé', jiraKey: 7 },
      { ...clone(base), id: 'dup', title: 'Doublon', hypotheses: [null, { id: 'hx', text: 5, interviews: 'abîmé', start: 3 }, { id: 'hx', text: 'Deux' }, { text: 'Sans id' }],
        decisions: [null, { status: 'valid', reason: 9, hyps: 'abîmé' }] },
      { ...clone(base), id: 12, title: 'Id nombre' }, { title: 'Sans id' }];
    st.opp = { plans: [{ id: 'p1', outcome: { text: '', metric: '' }, nodes: [{ id: 'o1', kind: 'opp', parent: null, text: 'O' }, { id: 'i1', kind: 'idea', parent: 'o1', text: 'I', fiches: ['dup'] }] }] };
    st.interviews = [{ id: 'e', who: 'P1' }, { id: 'e', who: 'P2' }];
    loadState(st); render();
    const d = S.discovery, ids = d.map(f => f.id), hs = d[1].hypotheses;
    return { n: d.length, uniq: new Set(ids).size === ids.length, first: d[0].id === 'dup' && d[0].title === '123' && d[0].problem === '' && d[0].status === 'explore',
      arrays: d.slice(0, 2).every(f => Array.isArray(f.hypotheses) && Array.isArray(f.decisions)) && Array.isArray(d[0].review) && typeof d[0].job === 'object' && d[0].jiraKey === '',
      hyp: hs.length === 3 && hs[0].id === 'hx' && hs[1].id !== 'hx' && !!hs[2].id && hs[0].text === '5' && Array.isArray(hs[0].interviews) && hs[0].start === '',
      dec: d[1].decisions.length === 1 && d[1].decisions[0].reason === '9' && Array.isArray(d[1].decisions[0].hyps),
      idNum: d[2].id === '12', link: oppOf('i1').fiches[0] === 'dup' && S.discovery.find(f => f.id === 'dup') === d[0],
      itw: S.interviews.length === 2 && S.interviews[0].id === 'e' && S.interviews[1].id !== 'e' && S.interviews[1].who === 'P2',
      toast: $('#toast').textContent };
  });
  ok('Chargement abîmé : entrées inutilisables écartées, autres fiches gardées', fixed.n === 4, JSON.stringify(fixed));
  ok('Chargement abîmé : identifiants de fiches uniques, le premier garde le sien (lien du plan conservé)', fixed.uniq && fixed.first && fixed.link && fixed.idNum, JSON.stringify(fixed));
  ok('Chargement abîmé : listes et champs remis en forme', fixed.arrays && fixed.hyp && fixed.dec, JSON.stringify(fixed));
  ok('Chargement abîmé : entretiens en double rendus distincts', fixed.itw, JSON.stringify(fixed));
  ok('Chargement abîmé : message discret du nombre d’éléments écartés', /6 éléments abîmés écartés/.test(fixed.toast), fixed.toast);
  const idem = await p.evaluate(() => { const a = JSON.stringify([S.discovery, S.interviews, S.opp]); loadState(clone(S)); return a === JSON.stringify([S.discovery, S.interviews, S.opp]); });
  ok('Chargement abîmé : remise en forme stable (deux chargements, même état)', idem);
  for (const t of ['home', 'discovery', 'experiences', 'interviews']) { await tab(t); await p.waitForTimeout(100); }
  ok('Chargement abîmé : Accueil, fiches, Expériences et Entretiens sans erreur', errors.length === 0, errors.join(' | '));
  await tab('discovery');
  ok('Chargement abîmé : les deux fiches au même identifiant s’ouvrent séparément', await p.locator('.disc-item').count() === 4);

  // État vide
  await p.evaluate(() => { S.discovery = []; DISC.sel = null; save(); render(); });
  ok('État vide explicite : une fiche = une hypothèse', (await p.textContent('#view .empty')).includes('Une fiche = une hypothèse à tester, puis ce que vous en avez appris') && await p.locator('#view .empty [data-act="disc-new"]').count() === 1);
  await p.screenshot({ path: SHOT + '/11-vide.png', fullPage: true });

  ok('Aucune écriture vers Jira', !(await log()).some(l => l.p === '/api/jira/wsjf') && (await log()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
