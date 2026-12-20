// Onglet Refinement (menu Backlog) : séances, ordre du jour de Stories, Example Mapping par Story (rangé par clé Jira),
// statut dans la séance, mode présentation, copie des critères d'acceptation ; retrait de l'atelier de la fiche de cadrage.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/refinement', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const log = async () => (await fetch(ORIGIN + '/__test/log')).json();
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
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const st = () => p.evaluate(() => S);
  const ref = async () => (await st()).refinement;
  const cur = async () => { const r = await ref(), id = await p.evaluate(() => REF.sel); return r.sessions.find(s => s.id === id); };
  const agenda = async () => (await cur()).items.map(x => x.key).join(',');
  const sum = async () => (await p.textContent('#ref-story .toolbar .map-sum')).replace(/\s+/g, ' ').trim();
  const clip = async () => { await p.waitForTimeout(300); return p.evaluate(() => navigator.clipboard.readText()); };
  const focused = () => p.evaluate(() => { const a = document.activeElement; return a ? (a.dataset.map || '') + ':' + (a.dataset.id || '') : ''; });
  const toastHas = t => p.waitForSelector(`#toast div:has-text("${t}")`, { timeout: 5000 }).then(() => true, () => false);
  const search = async q => { await p.fill('[data-ref="q"]', q); };

  // 0. Connexion Jira et lecture du backlog
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });

  // 1. L'atelier n'est plus sur la fiche de cadrage ; les fiches enregistrées avec l'atelier se chargent toujours
  await tab('discovery');
  await p.locator('[data-act="disc-new"]').first().click();
  await p.fill('[data-disc="title"]', 'Paiement fractionné');
  await p.locator('[data-act="disc-hyp-add"]').click();
  await p.evaluate(() => { const d = $('#disc-prep'); if (d) d.open = true; }); await p.fill('[data-disc="solution"]', 'Paiement en trois fois sans frais');
  await p.waitForTimeout(500);
  ok('Fiche de cadrage : plus d’atelier d’affinage (section, cartes, présentation)', !(await p.textContent('.disc-edit')).includes('Atelier d’affinage')
    && await p.locator('.disc-edit .ex-map, .disc-edit .map-card, [data-act="disc-show"], [data-act="disc-rule-add"], #disc-q-warn').count() === 0);
  ok('Nouvelle fiche : sans champs rules ni questions', !('rules' in (await st()).discovery[0]) && !('questions' in (await st()).discovery[0]));
  // Fiche enregistrée avec l'atelier de la version précédente : affichée sans erreur, champs gardés mais ignorés
  await p.evaluate(() => { const f = S.discovery[0]; f.rules = [{ id: 'r1', text: 'Règle ancienne', examples: [{ id: 'x1', text: 'Exemple ancien' }] }];
    f.questions = [{ id: 'q1', text: 'Question ancienne ?', answer: '', done: false }]; save(); });
  await p.reload(); await p.waitForSelector('nav.tabs'); await tab('discovery');
  ok('Fiche avec ancien atelier : chargée sans erreur, données conservées', (await st()).discovery[0].rules.length === 1 && await p.locator('.disc-edit').count() === 1 && errors.length === 0, errors.join(' | '));
  await p.click('#disc-tab-learn'); await p.click('[data-act="disc-copy"]');
  const dcopy = await clip();
  ok('« Copier pour Jira » : plus de règles ni de questions de l’atelier', dcopy.includes('Paiement en trois fois') && !dcopy.includes('Règle') && !dcopy.includes('Question ancienne'), dcopy.slice(0, 200));
  await p.click('.disc-cut-btn'); await p.waitForSelector('[data-iv="input"]');
  const ivIn = await p.evaluate(() => IV.input);
  ok('Découpage INVEST : plus de lignes « Règle : » / « Exemple : »', !ivIn.includes('Règle') && !ivIn.includes('Exemple ancien'), ivIn.slice(0, 200));
  await tab('discovery');
  const [dex] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="disc-export"]')]);
  const exF = JSON.parse(fs.readFileSync(await dex.path(), 'utf8')).fiches[0];
  ok('Export de fiche : sans l’atelier', !('rules' in exF) && !('questions' in exF) && exF.title === 'Paiement fractionné');
  const tmp = fs.mkdtempSync(require('os').tmpdir() + '/refinement-');
  fs.writeFileSync(tmp + '/ancienne.json', JSON.stringify({ app: 'outil-po', type: 'fiche-cadrage', version: 1, fiches: [{ title: 'Fiche de la version précédente',
    rules: [{ text: 'R', examples: [{ text: 'E' }, null] }, 'x'], questions: [{ text: 'Q ?', done: true }, 7] }] }));
  await p.setInputFiles('#file-disc', tmp + '/ancienne.json');
  await p.waitForFunction(() => S.discovery.length === 2);
  const imp = (await st()).discovery[0];
  ok('Import d’une fiche exportée avec l’atelier : acceptée, atelier ignoré', imp.title === 'Fiche de la version précédente' && !('rules' in imp) && !('questions' in imp));

  // 2. Onglet Refinement dans le menu Backlog
  const menuTxt = (await p.textContent('nav.tabs .tab-group[data-group="backlog"] .tab-menu')).replace(/\s+/g, ' ').trim();
  ok('Menu « Backlog » : « Préparation », « Priorisation WSJF », « Découpage INVEST » et « Refinement », dans cet ordre', menuTxt === 'Préparation Priorisation WSJF Découpage INVEST Refinement', menuTxt);
  await tab('refinement');
  ok('Titre du menu : « Backlog · Refinement »', (await p.textContent('nav.tabs .tab-group.on .tab-group-btn')).includes('Refinement'));
  ok('Aucune séance : message et bouton de création', (await p.textContent('#view')).includes('Aucune séance de refinement') && (await p.textContent('#view')).includes('rien n’est écrit dans Jira'));
  const topH = await p.evaluate(() => $('header.top').getBoundingClientRect().height);
  ok('Bandeau sur une seule ligne (1 500 px) avec l’onglet Refinement', topH < 70, topH + ' px');

  // 3. Création d'une séance
  await p.locator('[data-act="ref-new"]').first().click();
  let r = await ref();
  const today = await p.evaluate(() => todayS());
  ok('Nouvelle séance : date du jour, titre focalisé', r.sessions.length === 1 && r.sessions[0].date === today && await p.evaluate(() => document.activeElement.dataset.ref) === 'title');
  await p.fill('[data-ref="title"]', 'Refinement du sprint 12');
  await p.fill('[data-ref="date"]', '2026-10-27'); await p.locator('[data-ref="date"]').dispatchEvent('change');
  await p.waitForTimeout(400);
  r = await ref();
  ok('Date et titre enregistrés, affichés dans la liste', r.sessions[0].title === 'Refinement du sprint 12' && r.sessions[0].date === '2026-10-27'
    && (await p.textContent('.disc-list')).includes('27/10/2026 · Refinement du sprint 12'), await p.textContent('.disc-list'));

  // 4. Suggestions de la santé du backlog : Stories pas prêtes
  const sug = await p.textContent('.ref-suggest');
  ok('Suggestions : Stories pas prêtes repérées par la santé du backlog', sug.includes('Stories pas prêtes') && ['PAY-200', 'PAY-201', 'PAY-202'].every(k => sug.includes(k)) && sug.includes('sans parent')
    && !sug.includes('PAY-300') && !sug.includes('PAY-10 '), sug.replace(/\s+/g, ' ').slice(0, 300));

  // 5. Ajout par recherche (clé ou titre)
  await search('paiement qr');
  const found = await p.textContent('#ref-results');
  ok('Recherche par titre (sans accents ni casse) : Stories seulement', found.includes('PAY-100') && found.includes('Story 1 de Paiement QR code') && !/PAY-10\b(?!\d)/.test(found), found.replace(/\s+/g, ' ').slice(0, 200));
  await search('PAY-101'); await p.press('[data-ref="q"]', 'Enter');
  ok('Recherche par clé, Entrée : Story ajoutée, champ vidé et focalisé', await agenda() === 'PAY-101' && await p.inputValue('[data-ref="q"]') === '' && await p.evaluate(() => document.activeElement.dataset.ref) === 'q');
  await search('orpheline 2'); await p.locator('#ref-results [data-act="ref-add"]').first().click();
  await p.locator('.ref-suggest [data-act="ref-add"][data-key="PAY-200"]').click();
  ok('Ajout depuis la recherche et depuis les suggestions', await agenda() === 'PAY-101,PAY-201,PAY-200', await agenda());
  ok('Suggestion ajoutée : retirée des suggestions', !(await p.textContent('.ref-suggest')).includes('PAY-200'));
  await search('PAY-300');
  ok('Sous-tâche et Feature exclues de la recherche', !(await p.textContent('#ref-results')).includes('+ PAY-300'));
  await search('PAY-101');
  ok('Story déjà à l’ordre du jour : plus proposée', !(await p.textContent('#ref-results')).includes('+ PAY-101'));
  await p.evaluate(() => refAdd('PAY-101'));
  ok('Doublon refusé', await toastHas('déjà à l’ordre du jour') && await agenda() === 'PAY-101,PAY-201,PAY-200');
  await search('');

  // 6. Ordre et retrait
  await p.locator('.ref-item', { hasText: 'PAY-200' }).locator('[data-act="ref-move"][data-d="-1"]').click();
  ok('Monter une Story', await agenda() === 'PAY-101,PAY-200,PAY-201', await agenda());
  ok('Numérotation de l’ordre du jour', (await p.locator('.ref-n').allTextContents()).join(',') === '1,2,3');
  await p.locator('.ref-item', { hasText: 'PAY-101' }).locator('[data-act="ref-move"][data-d="1"]').click();
  ok('Descendre une Story', await agenda() === 'PAY-200,PAY-101,PAY-201', await agenda());
  await p.locator('.ref-item', { hasText: 'PAY-201' }).locator('[data-act="ref-remove"]').click();
  ok('Retirer une Story', await agenda() === 'PAY-200,PAY-101', await agenda());
  ok('Première Story : « Monter » désactivé', await p.locator('.ref-item').first().locator('[data-d="-1"]').isDisabled());

  // 7. Example Mapping de PAY-101
  await p.locator('.ref-item', { hasText: 'PAY-101' }).locator('[data-act="ref-pick"]').click();
  ok('Story choisie : en-tête avec clé, titre, statut Jira', (await p.textContent('#ref-story .ref-head')).includes('PAY-101') && (await p.textContent('#ref-story .ref-head')).includes('Story 2 de Paiement QR code')
    && await p.locator('#ref-story .ref-head .st').count() === 1 && (await p.getAttribute('.ref-item.on [data-act="ref-pick"]', 'data-key')) === 'PAY-101');
  ok('Lien « Ouvrir dans Jira »', await p.getAttribute('#ref-story a:has-text("Ouvrir dans Jira")', 'href') === 'https://monentreprise.atlassian.net/browse/PAY-101'
    && await p.getAttribute('#ref-story a:has-text("Ouvrir dans Jira")', 'target') === '_blank');
  ok('Example Mapping vide : compteurs à zéro', /0 règle · 0 exemple · 0 question ouverte/.test(await sum()) && await p.locator('#ref-story .map-card').count() === 0, await sum());
  await p.click('#ref-story [data-act="map-rule-add"]');
  r = await ref();
  ok('Ajout d’une règle : rangée sous la clé de la Story, carte focalisée', r.maps['PAY-101'].rules.length === 1 && (await focused()) === 'rule:' + r.maps['PAY-101'].rules[0].id, await focused());
  await p.keyboard.type('Le paiement QR code est refusé au-delà de 500 €');
  await p.locator('.map-rule').first().locator('[data-act="map-ex-add"]').click();
  await p.keyboard.type('Achat de 650 € : QR code refusé, carte proposée');
  await p.locator('.map-rule').first().locator('[data-act="map-ex-add"]').click();
  await p.keyboard.type('Achat de 499 € : QR code accepté');
  await p.click('#ref-story [data-act="map-rule-add"]');
  await p.keyboard.type('<b>Reçu</b> envoyé par courriel');
  await p.click('#ref-story [data-act="map-q-add"]');
  await p.keyboard.type('Le plafond est-il par achat ou par jour ?');
  await p.click('#ref-story [data-act="map-q-add"]');
  await p.keyboard.type('Le QR code expire-t-il ?');
  await p.locator('[data-map="qa"]').nth(1).fill('Oui, après 5 minutes');
  await p.locator('[data-map="qdone"]').nth(1).check();
  await p.waitForTimeout(500);
  r = await ref();
  const m101 = r.maps['PAY-101'];
  ok('Règles, exemples et questions enregistrés', m101.rules.length === 2 && m101.rules[0].examples.map(x => x.text).join('|') === 'Achat de 650 € : QR code refusé, carte proposée|Achat de 499 € : QR code accepté'
    && m101.questions.length === 2 && m101.questions[1].done === true && m101.questions[1].answer === 'Oui, après 5 minutes', JSON.stringify(m101).slice(0, 300));
  ok('Compteur de la Story et de l’ordre du jour à jour', /2 règles · 2 exemples · 1 question ouverte/.test(await sum())
    && (await p.textContent('.ref-item.on .map-sum')).includes('2 règles'), await sum());
  ok('Règle sans exemple signalée', (await p.locator('.map-rule').nth(1).getAttribute('class')).includes('bare') && (await p.locator('.map-rule').nth(1).textContent()).includes('Aucun exemple'));
  ok('Texte d’une règle échappé', await p.locator('.ex-map b', { hasText: 'Reçu' }).count() === 0);
  const clipped = () => p.$$eval('textarea.map-card', l => l.filter(t => t.scrollHeight > t.clientHeight + 2).length);
  ok('Cartes à la hauteur de leur texte', await clipped() === 0);

  // 8. Statut de la Story dans la séance
  await p.click('#ref-story [data-act="ref-status"][data-v="ready"]');
  ok('Statut « Prête » enregistré et affiché', (await cur()).items.find(x => x.key === 'PAY-101').status === 'ready' && (await p.textContent('.ref-item.on .ref-st')).includes('Prête')
    && await p.getAttribute('#ref-story [data-v="ready"]', 'aria-pressed') === 'true' && (await p.textContent('.ref-session')).includes('1 prête'));
  await p.click('#ref-story [data-act="ref-status"][data-v="ready"]');
  ok('Second clic : retour à « À affiner »', (await cur()).items.find(x => x.key === 'PAY-101').status === '' && (await p.textContent('.ref-item.on .ref-st')).includes('À affiner'));
  await p.click('#ref-story [data-act="ref-status"][data-v="review"]');
  ok('Statut « À revoir »', (await cur()).items.find(x => x.key === 'PAY-101').status === 'review');
  await p.screenshot({ path: SHOT + '/01-seance.png', fullPage: true });

  // 9. Copier les critères d'acceptation (aucune écriture dans Jira)
  await p.click('#ref-story [data-act="ref-copy"]');
  const cpy = await clip();
  ok('Copie : règles numérotées et leurs exemples', cpy.startsWith('Critères d’acceptation\nRègle 1 : Le paiement QR code est refusé au-delà de 500 €\n- Exemple : Achat de 650 € : QR code refusé, carte proposée\n- Exemple : Achat de 499 € : QR code accepté\n\nRègle 2 : <b>Reçu</b> envoyé par courriel'), cpy);
  ok('Copie : questions encore ouvertes seulement', cpy.includes('Questions ouvertes\n- Le plafond est-il par achat ou par jour ?') && !cpy.includes('expire'));
  const html = await p.evaluate(() => mapCriteria(refMap('PAY-101')).html);
  ok('Copie mise en forme : texte échappé', html.includes('&lt;b&gt;Reçu&lt;/b&gt;') && html.includes('<h3>Critères d’acceptation</h3>'));
  await p.locator('.ref-item', { hasText: 'PAY-200' }).locator('[data-act="ref-pick"]').click();
  await p.click('#ref-story [data-act="ref-copy"]');
  ok('Story sans Example Mapping : rien à copier, message', await toastHas('Aucune règle ni question'));

  // 10. Titre de Story piégé : échappé partout
  await p.evaluate(() => { S.issues['PAY-200'].summary = '<img src=x id=piege onerror="window.__xss=1">Titre piégé'; render(); });
  ok('Titre de Story piégé échappé (ordre du jour, en-tête)', await p.locator('#piege').count() === 0 && (await p.textContent('#ref-story .ref-title')).includes('<img src=x')
    && (await p.textContent('.ref-agenda')).includes('<img'));

  // 11. Mode présentation : Story par Story, plein écran, grandes cartes
  await p.click('[data-act="ref-show"]');
  await p.waitForSelector('#ref-show');
  const box = await p.locator('#ref-show').boundingBox();
  ok('Mode présentation : plein écran, en commençant par la Story affichée', box.width >= 1490 && box.height >= 990 && (await p.textContent('#ref-show')).includes('Story 1 / 2')
    && (await p.textContent('#ref-show .ref-head')).includes('PAY-200'), `${box.width}×${box.height}`);
  ok('Mode présentation : titre piégé échappé, une seule vue affichée', await p.locator('#piege').count() === 0 && await p.locator('.ex-map').count() === 1 && await p.locator('.ref-session').count() === 0);
  ok('Mode présentation : « Précédente » désactivée sur la première Story', await p.locator('#ref-show [data-act="ref-prev"]').isDisabled());
  await p.click('#ref-show [data-act="ref-next"]');
  const fs1 = await p.evaluate(() => parseFloat(getComputedStyle($('#ref-show [data-map="rule"]')).fontSize));
  ok('Suivante : Story 2 / 2, ses règles en grandes cartes', (await p.textContent('#ref-show')).includes('Story 2 / 2') && (await p.textContent('#ref-show .ref-head')).includes('PAY-101')
    && await p.locator('#ref-show .map-rule').count() === 2 && fs1 >= 20 && await p.locator('#ref-show [data-act="ref-next"]').isDisabled(), fs1 + ' px');
  ok('Mode présentation : cartes à la hauteur de leur texte', await clipped() === 0);
  await p.screenshot({ path: SHOT + '/02-presentation.png' });
  await p.click('#ref-show [data-act="ref-status"][data-v="ready"]');
  ok('Mode présentation : statut modifiable', (await cur()).items.find(x => x.key === 'PAY-101').status === 'ready' && await p.locator('#ref-show').count() === 1);
  await p.keyboard.press('ArrowLeft');
  ok('Flèche gauche : Story précédente', (await p.textContent('#ref-show')).includes('Story 1 / 2'));
  await p.keyboard.press('ArrowRight');
  await p.click('#ref-show [data-act="map-rule-add"]');
  await p.keyboard.type('Remboursement sur le moyen de paiement d’origine');
  await p.keyboard.press('ArrowLeft');
  ok('Flèches sans effet pendant la saisie', (await p.textContent('#ref-show')).includes('Story 2 / 2'));
  await p.keyboard.press('Escape');
  await p.waitForSelector('#ref-show', { state: 'detached' });
  ok('Échap quitte le mode présentation, la saisie est gardée', (await ref()).maps['PAY-101'].rules[2].text === 'Remboursement sur le moyen de paiement d’origine' && await p.locator('.ref-session').count() === 1);
  await p.click('[data-act="ref-show"]'); await p.waitForSelector('#ref-show');
  await p.click('#ref-show [data-act="ref-show-off"]'); await p.waitForSelector('#ref-show', { state: 'detached' });
  ok('Bouton « Quitter » du mode présentation', await p.locator('.ref-session').count() === 1);

  // 12. Deuxième séance : la Story garde son Example Mapping
  await p.locator('[data-act="ref-new"]').first().click();
  await p.fill('[data-ref="title"]', 'Refinement du sprint 13');
  await search('PAY-101'); await p.press('[data-ref="q"]', 'Enter');
  r = await ref();
  ok('Deuxième séance : l’Example Mapping de PAY-101 est repris', r.sessions.length === 2 && await p.locator('#ref-story .map-rule').count() === 3 && /3 règles/.test(await sum())
    && Object.keys(r.maps).filter(k => k === 'PAY-101').length === 1, await sum());
  ok('Statut propre à chaque séance', (await cur()).items[0].status === '' && r.sessions.find(s => s.title === 'Refinement du sprint 12').items.find(x => x.key === 'PAY-101').status === 'ready');
  await p.click('#ref-story [data-act="map-q-add"]');
  await p.keyboard.type('Question posée à la deuxième séance ?');
  await p.waitForTimeout(400);
  ok('Modification visible depuis la première séance', (await ref()).maps['PAY-101'].questions.length === 3);
  await p.click('[data-act="ref-del"]'); await confirm();
  r = await ref();
  ok('Suppression d’une séance : son Example Mapping est gardé', r.sessions.length === 1 && r.maps['PAY-101'].questions.length === 3 && (await p.textContent('.disc-list')).includes('sprint 12'));

  // 13. Story absente du backlog lu
  await search('pay-999');
  ok('Clé absente du backlog : proposée quand même', (await p.textContent('#ref-results')).includes('absente du backlog lu'));
  await p.press('[data-ref="q"]', 'Enter');
  ok('Story absente : affichée avec sa clé, sans planter', await agenda() === 'PAY-200,PAY-101,PAY-999' && (await p.textContent('#ref-story .ref-head')).includes('PAY-999')
    && (await p.textContent('#ref-story')).includes('absente du backlog lu') && (await p.textContent('.ref-item.on')).includes('absente du backlog lu'));
  await p.click('#ref-story [data-act="map-rule-add"]'); await p.keyboard.type('Règle d’une Story hors requête');
  await p.click('[data-act="ref-show"]'); await p.waitForSelector('#ref-show');
  ok('Story absente : présentable', (await p.textContent('#ref-show .ref-head')).includes('PAY-999') && (await p.textContent('#ref-show')).includes('Story 3 / 3'));
  await p.keyboard.press('Escape'); await p.waitForSelector('#ref-show', { state: 'detached' });

  // 14. Conservation, sauvegarde et restauration, synchronisation
  await p.reload(); await p.waitForSelector('nav.tabs'); await tab('refinement');
  ok('Séance et Example Mapping conservés après rechargement', await agenda() === 'PAY-200,PAY-101,PAY-999' && (await ref()).maps['PAY-999'].rules[0].text === 'Règle d’une Story hors requête');
  const [bk] = await Promise.all([p.waitForEvent('download'), p.click('#sync-info').then(() => p.click('#status-pop [data-act="backup"]'))]);
  const bkF = JSON.parse(fs.readFileSync(await bk.path(), 'utf8'));
  ok('Sauvegarde : séances et Example Mapping inclus', bkF.state.refinement.sessions.length === 1 && bkF.state.refinement.maps['PAY-101'].rules.length === 3);
  await p.click('[data-act="ref-del"]'); await confirm();
  ok('Séance supprimée', (await ref()).sessions.length === 0 && (await p.textContent('#view')).includes('Aucune séance'));
  await p.setInputFiles('#file-backup', await bk.path()); await confirm();
  await p.waitForFunction(() => S.refinement.sessions.length === 1);
  ok('Restauration : séance et Example Mapping repris', await agenda() === 'PAY-200,PAY-101,PAY-999' && (await ref()).maps['PAY-101'].rules.length === 3);
  const diff = await p.evaluate(() => { const o = clone(pcPart()); o.refinement.sessions[0].title = 'autre'; o.refinement.maps['PAY-101'].rules.pop(); return pcDiff(pcPart(), o); });
  ok('Conflit de synchronisation : séance et Example Mapping signalés', diff.includes('1 séance de refinement') && diff.includes('1 Story à l’Example Mapping différent'), diff.join(' | '));
  ok('Synchronisation entre postes : séances dans les données envoyées', await p.evaluate(() => 'refinement' in pcPart()));
  // État enregistré par une version sans Refinement, ou abîmé : chargé sans erreur
  const old = await p.evaluate(() => { const st = clone(S); delete st.refinement; loadState(st); return JSON.stringify(S.refinement); });
  ok('État sans « refinement » (version précédente) : séances vides', old === '{"sessions":[],"maps":{}}', old);
  await p.evaluate(() => { const st = clone(S); st.refinement = { sessions: [null, 'x', { id: 'a', date: 5, items: 'abîmé' }, { id: 'b', items: [null, { key: 7 }, { key: 'PAY-101' }] }], maps: { 'PAY-101': 'abîmé' } }; loadState(st); REF.sel = 'b'; render(); });
  ok('État abîmé : affiché sans erreur', await p.locator('.ref-item').count() === 1 && await p.locator('#ref-story .map-rule').count() === 0 && errors.length === 0, errors.join(' | '));
  await p.evaluate(() => { REF.sel = 'a'; render(); });
  ok('Séance à l’ordre du jour abîmé : affichée vide', (await p.textContent('.ref-session')).includes('Ordre du jour vide'));

  ok('Aucune écriture vers Jira', !(await log()).some(l => l.p === '/api/jira/wsjf') && (await log()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucune erreur JavaScript', errors.length === 0 && !(await p.evaluate(() => window.__xss)), errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
