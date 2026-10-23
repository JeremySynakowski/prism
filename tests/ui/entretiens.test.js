// Onglet Entretiens (menu Discovery) : synthèses d'entretien sous pseudonyme, rattachées aux fiches de cadrage,
// citées en preuve des hypothèses ; sauvegarde, synchronisation, état abîmé, aucune écriture vers Jira ni appel à l'IA.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/entretiens', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const log = async () => (await fetch(ORIGIN + '/__test/log')).json();
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const confirm = () => p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  const tab = async t => { const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const st = () => p.evaluate(() => S);
  const itws = async () => (await st()).interviews;
  const itwBy = async who => (await itws()).find(x => x.who === who);
  const ficheBy = async t => (await st()).discovery.find(f => f.title === t);
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ').trim();
  const newItw = async (who, date, segment) => {
    await p.locator('[data-act="itw-new"]').first().click();
    await p.fill('[data-itw="who"]', who); await p.fill('[data-itw="date"]', date); await p.locator('[data-itw="date"]').blur();
    if (segment) await p.fill('[data-itw="segment"]', segment);
  };

  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');

  // 1. Menu et onglet vide, avertissement sur les données personnelles
  ok('Menu « Discovery » : entrée « Entretiens »', (await p.textContent('nav.tabs .tab-group[data-group="discovery"] button[data-tab="interviews"]')).trim() === 'Entretiens'
    && await p.getAttribute('nav.tabs button[data-tab="interviews"]', 'data-short') === 'Entretiens');
  ok('Menu « Discovery » : « Entretiens » juste sous « Fiches de cadrage »', (await p.$$eval('nav.tabs .tab-group[data-group="discovery"] button[data-tab]', bs => bs.map(b => b.dataset.tab).join(','))) === 'discovery,interviews,refinement');
  await tab('interviews');
  ok('Titre du menu : « Discovery · Entretiens »', (await txt('nav.tabs .tab-group[data-group="discovery"] .tab-group-btn')).includes('Entretiens'));
  ok('Aucun entretien : message et bouton', (await p.textContent('#view')).includes('Aucun entretien') && await p.locator('[data-act="itw-new"]').count() >= 1);
  const warn = await txt('#itw-warn');
  ok('Avertissement : pseudonyme, pas de données personnelles, sauvegardes et synchronisation', warn.includes('pseudonyme') && warn.includes('données personnelles') && warn.includes('sauvegardes') && warn.includes('synchronisation'), warn);
  ok('Aucune donnée envoyée à l’IA ni à Jira (texte de l’onglet)', (await p.textContent('#view')).includes('Rien n’est envoyé à Jira ni au fournisseur d’IA'));

  // 2. Deux fiches de cadrage, avec une hypothèse sur la première
  await tab('discovery');
  await p.locator('[data-act="disc-new"]').first().click(); await p.fill('[data-disc="title"]', 'Relances de paiement');
  await p.locator('[data-act="disc-new"]').first().click(); await p.fill('[data-disc="title"]', 'Paiement fractionné');
  await p.click('[data-act="disc-hyp-add"]'); await p.fill('[data-hyp="text"]', 'Nous pensons que les clients veulent étaler leurs gros achats');
  ok('Fiche sans entretien : section « Entretiens » vide', (await txt('#disc-itws')).includes('Aucun entretien'), await txt('#disc-itws'));

  // 3. Saisie d'un entretien
  await tab('interviews');
  await p.locator('[data-act="itw-new"]').first().click();
  let s = await itws();
  ok('Nouvel entretien : pseudonyme P1 proposé, date du jour', s.length === 1 && s[0].who === 'P1' && s[0].date === await p.evaluate(() => todayS()), JSON.stringify(s[0]));
  await p.fill('[data-itw="who"]', 'P7');
  ok('Le pseudonyme se met à jour dans la liste pendant la frappe', (await txt('.itw-list')).includes('P7'));
  await p.fill('[data-itw="date"]', '2026-10-12'); await p.locator('[data-itw="date"]').blur();
  await p.fill('[data-itw="segment"]', 'Client particulier, panier > 300 €');
  await p.fill('[data-itw="quotes"]', '« Au-delà de 300 €, je repousse l’achat au mois suivant »');
  await p.fill('[data-itw="pains"]', 'Doit attendre la paie pour acheter\nAbandonne son panier');
  await p.fill('[data-itw="needs"]', 'Étaler le paiement sans frais');
  await p.fill('[data-itw="opps"]', 'Paiement en trois fois');
  await p.check('label.itw-f:has-text("Paiement fractionné") input');
  s = await itws();
  const p7 = s[0], fp = await ficheBy('Paiement fractionné');
  ok('Champs enregistrés dans S.interviews', p7.who === 'P7' && p7.date === '2026-10-12' && p7.segment.includes('300 €') && p7.pains.includes('Abandonne') && p7.needs.includes('Étaler') && p7.opps.includes('trois fois') && p7.quotes.includes('repousse'));
  ok('Rattachement à une fiche de cadrage', JSON.stringify(p7.fiches) === JSON.stringify([fp.id]), JSON.stringify(p7.fiches));
  await newItw('P3', '2026-10-05', 'Client fidèle');
  await p.check('label.itw-f:has-text("Paiement fractionné") input');
  await newItw('P9', '2026-10-15', 'Client professionnel');
  await p.check('label.itw-f:has-text("Relances de paiement") input');
  const order = await p.locator('.itw-list .disc-t').allTextContents();
  ok('Liste triée par date, la plus récente en premier', order.join(',') === 'P9,P7,P3', order.join(','));
  ok('Liste : nombre de fiches et segment', (await txt('.itw-list')).includes('Client fidèle'));
  await p.screenshot({ path: SHOT + '/1-entretien.png', fullPage: true });

  // 4. La fiche affiche ses entretiens ; une hypothèse cite des entretiens en preuve
  await tab('discovery');
  await p.click('.disc-item:has-text("Paiement fractionné")');
  ok('Liste des fiches : nombre d’entretiens', (await txt('.disc-item:has-text("Paiement fractionné") .chips')).includes('2 entretiens')
    && !(await txt('.disc-item:has-text("Relances de paiement") .chips')).includes('2 entretiens'));
  const sec = await txt('#disc-itws');
  ok('Fiche : section « Entretiens » avec P3 et P7', sec.includes('P3') && sec.includes('P7') && !sec.includes('P9'), sec);
  await p.selectOption('[data-hyp="cite"]', { label: 'P7 · 12/10/2026' });
  await p.selectOption('[data-hyp="cite"]', { label: 'P3 · 05/10/2026' });
  let h = (await ficheBy('Paiement fractionné')).hypotheses[0];
  ok('Hypothèse : entretiens cités enregistrés', h.interviews.length === 2);
  ok('Hypothèse : « Étayée par P3, P7 »', (await txt('.disc-hyp .itw-cite')).includes('Étayée par P3, P7'), await txt('.disc-hyp .itw-cite'));
  // Citer un entretien rattaché à une autre fiche le rattache aussi à celle-ci
  await p.selectOption('[data-hyp="cite"]', { label: 'P9 · 15/10/2026' });
  ok('Entretien d’une autre fiche cité : rattaché à cette fiche aussi', (await itwBy('P9')).fiches.length === 2 && (await txt('.disc-item:has-text("Paiement fractionné") .chips')).includes('3 entretiens'));
  ok('Un entretien déjà cité n’est plus proposé', !(await p.locator('[data-hyp="cite"] option').allTextContents()).some(t => t.startsWith('P7')));
  await p.click('.itw-cite [data-act="itw-uncite"]:has-text("P9")');
  h = (await ficheBy('Paiement fractionné')).hypotheses[0];
  ok('Retirer une preuve', h.interviews.length === 2 && (await txt('.disc-hyp .itw-cite')).includes('Étayée par P3, P7') && (await itwBy('P9')).fiches.length === 2);
  await p.screenshot({ path: SHOT + '/2-fiche.png', fullPage: true });

  // 5. Ouvrir un entretien depuis la fiche ; l'entretien montre où il est cité
  await p.click('#disc-itws [data-act="itw-open"]:has-text("P7")');
  ok('Ouvrir un entretien depuis la fiche', await p.evaluate(() => tab) === 'interviews' && await p.inputValue('[data-itw="who"]') === 'P7');
  ok('Entretien : hypothèses qu’il étaye', (await txt('#itw-uses')).includes('Paiement fractionné') && (await txt('#itw-uses')).includes('H1'), await txt('#itw-uses'));
  // Nouvel entretien depuis la fiche : rattaché d'office
  await tab('discovery'); await p.click('.disc-item:has-text("Paiement fractionné")');
  await p.click('#disc-itws [data-act="itw-new"]');
  const pn = (await itws()).find(x => x.who === 'P10');
  ok('Nouvel entretien depuis la fiche : pseudonyme suivant, rattaché à la fiche', !!pn && pn.fiches.includes(fp.id) && await p.evaluate(() => tab) === 'interviews');
  await p.click('[data-act="itw-del"]'); await confirm();

  // 6. Détacher une fiche retire les preuves de ses hypothèses
  await p.click('.itw-item:has-text("P3")');
  await p.uncheck('label.itw-f:has-text("Paiement fractionné") input');
  h = (await ficheBy('Paiement fractionné')).hypotheses[0];
  ok('Fiche détachée : l’entretien n’étaye plus ses hypothèses', h.interviews.length === 1 && (await itwBy('P3')).fiches.length === 0);

  // 7. Supprimer un entretien retire ses citations
  await p.click('.itw-item:has-text("P7")');
  await p.click('[data-act="itw-del"]'); await confirm();
  h = (await ficheBy('Paiement fractionné')).hypotheses[0];
  ok('Entretien supprimé : retiré de la liste et des preuves', !(await itwBy('P7')) && h.interviews.length === 0 && (await itws()).length === 2);
  await tab('discovery'); await p.click('.disc-item:has-text("Paiement fractionné")');
  ok('Fiche : compteur à jour', (await txt('.disc-item:has-text("Paiement fractionné") .chips')).includes('1 entretien') && !(await txt('.disc-hyp')).includes('Étayée par'));

  // 8. Supprimer une fiche : l'entretien reste, sans lien cassé
  await p.click('.disc-item:has-text("Relances de paiement")'); await p.click('[data-act="disc-del"]'); await confirm();
  await tab('interviews'); await p.click('.itw-item:has-text("P9")');
  ok('Fiche supprimée : entretien intact, plus de case pour cette fiche', (await p.locator('[data-itwf]').count()) === 1 && (await txt('.itw-list')).includes('P9') && errors.length === 0, errors.join(' | '));

  // 9. Import d'une fiche dont les hypothèses citent des entretiens d'un autre poste
  const imp = require('path').join(require('os').tmpdir(), 'prism-fiche-import-' + process.pid + '.json');
  fs.writeFileSync(imp, JSON.stringify({ app: 'outil-po', type: 'fiche-cadrage', version: 1, fiches: [{ title: 'Importée', hypotheses: [{ id: 'h1', text: 'Nous pensons que…', interviews: ['inconnu', 7] }] }] }));
  await tab('discovery'); await p.setInputFiles('#file-disc', imp);
  await p.waitForFunction(() => S.discovery.some(f => f.title === 'Importée'));
  ok('Import : citations d’un autre poste ignorées, sans erreur', !(await ficheBy('Importée')).hypotheses[0].interviews && !(await txt('.disc-hyp')).includes('Étayée par') && errors.length === 0, errors.join(' | '));

  // 10. Échappement du texte saisi
  await tab('interviews'); await p.click('.itw-item:has-text("P9")');
  await p.fill('[data-itw="who"]', '<img src=x onerror="window.__xss=1">'); await p.fill('[data-itw="segment"]', '<b>gras</b>');
  await tab('discovery'); await tab('interviews');
  ok('Texte échappé (aucun HTML injecté)', !(await p.evaluate(() => window.__xss)) && (await txt('.itw-list')).includes('<b>gras</b>'));
  await p.fill('[data-itw="who"]', 'P9');

  // 11. Sauvegarde, restauration, synchronisation
  const [bk] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="backup"]')]);
  const bkF = JSON.parse(fs.readFileSync(await bk.path(), 'utf8'));
  ok('Sauvegarde : entretiens inclus', bkF.state.interviews.length === 2 && bkF.state.interviews.some(x => x.who === 'P9'));
  await p.click('.itw-item:has-text("P9")'); await p.click('[data-act="itw-del"]'); await confirm();
  await p.setInputFiles('#file-backup', await bk.path()); await confirm();
  await p.waitForFunction(() => S.interviews.length === 2);
  ok('Restauration : entretiens repris', !!(await itwBy('P9')) && !!(await itwBy('P3')));
  ok('Synchronisation entre postes : entretiens dans les données envoyées', await p.evaluate(() => 'interviews' in pcPart()));
  const diff = await p.evaluate(() => { const o = clone(pcPart()); o.interviews[0].pains = 'autre'; return pcDiff(pcPart(), o); });
  ok('Conflit de synchronisation : entretiens signalés', diff.includes('1 entretien(s)'), diff.join(' | '));
  ok('État vide pour la synchronisation : tient compte des entretiens', await p.evaluate(() => !pcEmpty()));

  // 12. État ancien ou abîmé
  const old = await p.evaluate(() => { const st = clone(S); delete st.interviews; loadState(st); return JSON.stringify(S.interviews); });
  ok('État sans « interviews » (version précédente) : liste vide', old === '[]', old);
  await p.evaluate(() => { const st = clone(S); st.interviews = [null, 'x', { who: 'sans id' }, { id: 'a', who: 5, date: 'hier', fiches: 'abîmé', pains: { x: 1 } }];
    st.discovery[0].hypotheses = [{ id: 'h', text: 'H', interviews: 'abîmé' }, { id: 'h2', text: 'H2', interviews: [null, 'a', 'disparu'] }]; loadState(st); ITW.sel = null; DISC.sel = st.discovery[0].id; render(); });
  ok('État abîmé : un seul entretien gardé, champs remis en forme', await p.evaluate(() => S.interviews.length === 1 && S.interviews[0].who === '5' && S.interviews[0].date === '' && Array.isArray(S.interviews[0].fiches) && S.interviews[0].pains === ''));
  await tab('discovery');
  ok('État abîmé : fiche affichée sans erreur', (await txt('.disc-hyp:nth-child(2) .itw-cite')).includes('Étayée par 5') && errors.length === 0, errors.join(' | '));
  await tab('interviews');
  ok('État abîmé : onglet Entretiens sans erreur', await p.locator('.itw-item').count() === 1 && errors.length === 0, errors.join(' | '));

  const L = await log();
  ok('Aucune écriture vers Jira', !L.some(l => l.p === '/api/jira/wsjf') && L.filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucun appel à l’IA', !L.some(l => l.p.startsWith('/api/invest/')));
  ok('Aucune erreur JavaScript', errors.length === 0 && !(await p.evaluate(() => window.__xss)), errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
