// Atelier d'affinage (Example Mapping) sur une fiche de cadrage : règles, exemples, questions, mode présentation.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/atelier', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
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
  const tab = async t => { const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const st = () => p.evaluate(() => S);
  const fiche = async () => (await st()).discovery[0];
  const sum = async () => (await p.textContent('#disc-map-sum')).replace(/\s+/g, ' ').trim();
  const clip = async () => { await p.waitForTimeout(300); return p.evaluate(() => navigator.clipboard.readText()); };
  const focused = () => p.evaluate(() => { const a = document.activeElement; return a ? (a.dataset.map || '') + ':' + (a.dataset.id || '') : ''; });

  // 1. Fiche et section de l'atelier, vide
  await p.goto(URL0); await p.waitForSelector('nav.tabs');
  await tab('discovery');
  await p.locator('[data-act="disc-new"]').first().click();
  await p.fill('[data-disc="title"]', 'Paiement fractionné');
  await p.fill('[data-disc="solution"]', 'Paiement en trois fois sans frais');
  ok('Section « Atelier d’affinage » sur la fiche, avec son mode d’emploi', (await p.textContent('.disc-edit')).includes('Atelier d’affinage (Example Mapping)')
    && (await p.textContent('#disc-map-help')).includes('exemples concrets'));
  ok('Atelier vide : compteurs à zéro, aucune carte', /0 règle · 0 exemple · 0 question ouverte/.test(await sum()) && await p.locator('.map-card').count() === 0, await sum());
  let f = await fiche();
  ok('Nouvelle fiche : listes de règles et de questions vides', Array.isArray(f.rules) && !f.rules.length && Array.isArray(f.questions) && !f.questions.length);

  // 2. Règles et exemples
  await p.click('[data-act="disc-rule-add"]');
  f = await fiche();
  ok('Ajout d’une règle : carte créée et focalisée', f.rules.length === 1 && await p.locator('.map-rule [data-map="rule"]').count() === 1 && (await focused()) === 'rule:' + f.rules[0].id, await focused());
  await p.fill('.map-rule [data-map="rule"]', 'Le paiement en trois fois est réservé aux paniers d’au moins 100 €');
  await p.locator('.map-rule').first().locator('[data-act="disc-ex-add"]').click();
  f = await fiche();
  ok('Ajout d’un exemple sous la règle : carte focalisée', f.rules[0].examples.length === 1 && (await focused()) === 'ex:' + f.rules[0].examples[0].id, await focused());
  await p.locator('.map-rule').first().locator('[data-map="ex"]').first().fill('Panier de 250 € : trois échéances de 83,33 €');
  await p.locator('.map-rule').first().locator('[data-act="disc-ex-add"]').click();
  await p.locator('.map-rule').first().locator('[data-map="ex"]').nth(1).fill('Panier de 99 € : option non proposée');
  await p.click('[data-act="disc-rule-add"]');
  await p.locator('.map-rule').nth(1).locator('[data-map="rule"]').fill('<b>Échéances</b> prélevées à 30 et 60 jours');
  await p.waitForTimeout(700);
  f = await fiche();
  ok('Règles et exemples enregistrés pendant la frappe', f.rules.length === 2 && f.rules[0].text.startsWith('Le paiement en trois fois') && f.rules[0].examples.map(x => x.text).join('|') === 'Panier de 250 € : trois échéances de 83,33 €|Panier de 99 € : option non proposée'
    && f.rules[1].examples.length === 0, JSON.stringify(f.rules).slice(0, 300));
  const clipped = () => p.$$eval('textarea.map-card', l => l.filter(t => t.scrollHeight > t.clientHeight + 2).length);
  ok('Cartes à la hauteur de leur texte (rien de coupé)', await clipped() === 0);
  ok('Règles numérotées R1, R2', (await p.locator('.map-rule .map-num').allTextContents()).join(',') === 'R1,R2');
  ok('Texte d’une règle échappé', await p.locator('.disc-map b', { hasText: 'Échéances' }).count() === 0);
  ok('Règle sans exemple signalée', (await p.locator('.map-rule').nth(1).getAttribute('class')).includes('bare') && (await p.textContent('.map-rule:nth-child(2)')).includes('Aucun exemple'));

  // 3. Questions
  await p.click('[data-act="disc-q-add"]');
  f = await fiche();
  ok('Ajout d’une question : carte focalisée', f.questions.length === 1 && (await focused()) === 'q:' + f.questions[0].id, await focused());
  await p.fill('[data-map="q"]', 'Que se passe-t-il si une échéance est refusée ?');
  await p.click('[data-act="disc-q-add"]');
  await p.locator('[data-map="q"]').nth(1).fill('Les frais de port comptent-ils dans les 100 € ?');
  await p.locator('[data-map="qa"]').nth(1).fill('Oui, le seuil porte sur le total payé');
  await p.waitForTimeout(700);
  ok('Compteurs à jour', /2 règles · 2 exemples · 2 questions ouvertes/.test(await sum()), await sum());
  ok('Questions ouvertes signalées au passage à la Delivery', (await p.textContent('#disc-q-warn')).includes('2 question(s) de l’atelier'));
  await p.locator('[data-map="qdone"]').nth(1).check();
  f = await fiche();
  ok('Question résolue : enregistrée, réponse gardée', f.questions[1].done === true && f.questions[1].answer === 'Oui, le seuil porte sur le total payé' && f.questions[0].done === false);
  ok('Question résolue : compteur et avertissement mis à jour', /1 question ouverte/.test(await sum()) && (await p.textContent('#disc-q-warn')).includes('1 question(s)')
    && (await p.locator('.map-q').nth(1).getAttribute('class')).includes('done'), await sum());
  await p.screenshot({ path: SHOT + '/01-atelier.png', fullPage: true });

  // 4. Reprise dans « Copier pour Jira » et dans le découpage INVEST
  await p.click('[data-act="disc-copy"]');
  const cpy = await clip();
  ok('Copie pour Jira : règles et exemples, après les critères de succès', cpy.includes('Règles métier et exemples\n- Règle : Le paiement en trois fois est réservé aux paniers d’au moins 100 €\n- Exemple : Panier de 250 € : trois échéances de 83,33 €\n- Exemple : Panier de 99 € : option non proposée\n- Règle : <b>Échéances</b> prélevées à 30 et 60 jours'), cpy);
  ok('Copie pour Jira : questions encore ouvertes, pas celles résolues', cpy.includes('Questions ouvertes\n- Que se passe-t-il si une échéance est refusée ?') && !cpy.includes('frais de port'));
  await p.click('[data-act="disc-cut"]');
  await p.waitForSelector('[data-iv="input"]');
  const iv = await p.evaluate(() => IV.input);
  ok('Découpage INVEST : règles et exemples dans le texte, sans les questions', iv.includes('Règle : Le paiement en trois fois') && iv.includes('Exemple : Panier de 99 €') && !iv.includes('Questions ouvertes'), iv.slice(0, 200));
  await tab('discovery');

  // 5. Mode présentation (projection en séance)
  await p.click('[data-act="disc-show"]');
  await p.waitForSelector('#disc-show');
  const fs1 = await p.evaluate(() => parseFloat(getComputedStyle($('#disc-show [data-map="rule"]')).fontSize));
  const box = await p.locator('#disc-show').boundingBox();
  ok('Mode présentation : plein écran, grandes cartes', box.width >= 1490 && box.height >= 990 && fs1 >= 20, `${box.width}×${box.height}, ${fs1} px`);
  ok('Mode présentation : titre de la fiche, règles et questions', (await p.textContent('#disc-show h2')).includes('Paiement fractionné') && await p.locator('#disc-show .map-rule').count() === 2
    && await p.locator('#disc-show .map-q').count() === 2 && (await p.textContent('#disc-show')).includes('Échap'));
  ok('Mode présentation : cartes à la hauteur de leur texte', await clipped() === 0);
  ok('Mode présentation : un seul atelier affiché (pas de doublon sous le calque)', await p.locator('.disc-map').count() === 1);
  await p.screenshot({ path: SHOT + '/02-presentation.png' });
  await p.click('#disc-show [data-act="disc-rule-add"]');
  f = await fiche();
  ok('Mode présentation : ajout d’une règle, focalisée', f.rules.length === 3 && await p.locator('#disc-show .map-rule').count() === 3 && (await focused()) === 'rule:' + f.rules[2].id);
  await p.keyboard.type('Remboursement au prorata des échéances payées');
  await p.keyboard.press('Escape');
  await p.waitForSelector('#disc-show', { state: 'detached' });
  f = await fiche();
  ok('Échap quitte le mode présentation, la saisie est gardée', f.rules[2].text === 'Remboursement au prorata des échéances payées' && await p.locator('.disc-edit').count() === 1);
  await p.click('[data-act="disc-show"]'); await p.waitForSelector('#disc-show');
  await p.click('#disc-show [data-act="disc-show-off"]');
  await p.waitForSelector('#disc-show', { state: 'detached' });
  ok('Bouton « Quitter » du mode présentation', await p.locator('.disc-edit').count() === 1);

  // 6. Suppressions
  await p.locator('.map-rule').first().locator('[data-act="disc-ex-del"]').first().click();
  f = await fiche();
  ok('Suppression d’un exemple', f.rules[0].examples.length === 1 && f.rules[0].examples[0].text.startsWith('Panier de 99'));
  await p.locator('.map-q').first().locator('[data-act="disc-q-del"]').click();
  f = await fiche();
  ok('Suppression d’une question', f.questions.length === 1 && f.questions[0].text.startsWith('Les frais de port'));
  await p.locator('.map-rule').first().locator('[data-act="disc-rule-del"]').click(); await confirm();
  f = await fiche();
  ok('Suppression d’une règle et de ses exemples, après confirmation', f.rules.length === 2 && f.rules[0].text.startsWith('<b>Échéances') && (await p.locator('.map-rule .map-num').allTextContents()).join(',') === 'R1,R2');

  // 7. Conservation après rechargement
  await p.reload(); await p.waitForSelector('nav.tabs'); await tab('discovery');
  ok('Atelier conservé après rechargement', await p.locator('.map-rule').count() === 2 && await p.locator('.map-q').count() === 1 && await p.isChecked('[data-map="qdone"]'));

  // 8. Export / import
  const [ex] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="disc-export"]')]);
  const exF = JSON.parse(fs.readFileSync(await ex.path(), 'utf8')).fiches[0];
  ok('Export : règles, exemples et questions inclus', exF.rules.length === 2 && exF.rules[1].text.startsWith('Remboursement') && exF.questions.length === 1 && exF.questions[0].done === true && exF.questions[0].answer.startsWith('Oui'));
  await p.setInputFiles('#file-disc', await ex.path());
  await p.waitForFunction(() => S.discovery.length === 2);
  let s = await st();
  const im = s.discovery[0], src = s.discovery[1];
  ok('Import : atelier repris, identifiants renouvelés', im.rules.length === 2 && im.rules[0].id !== src.rules[0].id && im.rules[0].text === src.rules[0].text
    && im.questions[0].id !== src.questions[0].id && im.questions[0].done === true);
  const tmp = fs.mkdtempSync(require('os').tmpdir() + '/atelier-');
  fs.writeFileSync(tmp + '/piege.json', JSON.stringify({ app: 'outil-po', type: 'fiche-cadrage', version: 1, fiches: [{ title: 'Piège',
    rules: [{ id: 'r', text: { a: 1 }, examples: [{ text: 'ex' }, 'chaîne', null, { text: 42 }] }, 'texte', null],
    questions: [{ text: 'Q ?', done: 'oui', answer: ['x'] }, 7] }] }));
  await p.setInputFiles('#file-disc', tmp + '/piege.json');
  await p.waitForFunction(() => S.discovery.length === 3);
  const pg = (await st()).discovery[0];
  ok('Import contrôlé de l’atelier', pg.rules.length === 1 && pg.rules[0].text === '' && pg.rules[0].id !== 'r' && pg.rules[0].examples.map(x => x.text).join('|') === 'ex|42'
    && pg.questions.length === 1 && pg.questions[0].done === false && pg.questions[0].answer === '', JSON.stringify(pg).slice(0, 300));
  fs.writeFileSync(tmp + '/ancienne.json', JSON.stringify({ app: 'outil-po', type: 'fiche-cadrage', version: 1, fiches: [{ title: 'Ancienne fiche' }] }));
  await p.setInputFiles('#file-disc', tmp + '/ancienne.json');
  await p.waitForFunction(() => S.discovery.length === 4);
  const old = (await st()).discovery[0];
  ok('Fiche exportée avant l’atelier : listes vides', Array.isArray(old.rules) && !old.rules.length && Array.isArray(old.questions) && !old.questions.length && /0 règle/.test(await sum()));

  // 9. Fiche enregistrée avant l'atelier (sans rules ni questions) : affichage et ajout sans erreur
  await p.evaluate(() => { const f = S.discovery[0]; delete f.rules; delete f.questions; render(); });
  await p.click('[data-act="disc-q-add"]');
  ok('Fiche ancienne : ajout d’une question sans erreur', (await fiche()).questions.length === 1);

  ok('Aucune écriture vers Jira', !(await log()).some(l => l.p === '/api/jira/wsjf') && (await log()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
