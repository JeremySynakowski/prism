// Fiche de cadrage ↔ découpage INVEST : « Découper » reprend la clé Jira (ou le titre) de la fiche, le lien est porté par l'identifiant
// de la fiche (jamais par une clé « libre » partagée), la liste affiche un titre parlant, et les anciens découpages sont rattrapés avec prudence.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/decoupage-fiche', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const STORY = { id: 'US-01', title: 'faire a', story: 'En tant que client, je veux a, afin de b.', role: 'client', want: 'a', benefit: 'b', scenarios: [], reviewStatus: 'accepted', covers: [1] };
// Réponse du moteur d'analyse imitée : sans clé dans la demande, titre « Feature saisie libre » (comme le vrai serveur) ; avec une clé, titre Jira
const ndjson = (key, title) => [
  JSON.stringify({ type: 'result', data: { ok: true, key, title, mode: key ? 'jira' : 'simulation', stories: [STORY], requirements: ['a'], aiUsed: false, documentsAnalyzed: 0, qualityRejected: 0 } })].join('\n') + '\n';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1100 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  await p.route('**/api/invest/analyze', route => {
    const input = JSON.parse(route.request().postData()).input || '', m = input.match(/\b([A-Z][A-Z0-9]+-\d+)\b/);
    route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: ndjson(m ? m[1] : '', m ? 'Titre Jira de ' + m[1] : 'Feature saisie libre') });
  });
  const confirm = () => p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  const st = () => p.evaluate(() => S);
  await p.goto(URL0); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on');
  const fiche = (id, title, extra) => p.evaluate(([id, title, extra]) => { S.discovery.push(Object.assign({ id, title, status: 'valid', jiraKey: '', analysisKey: '', hypotheses: [], decisions: [], created: Date.now(), updated: Date.now(),
    problem: 'Le client abandonne son panier.', persona: 'Client', outcome: 'Moins d’abandons.', success: 'Taux < 20 %' }, extra)); save(); }, [id, title, extra || {}]);
  const cut = async id => { await p.evaluate(id => { DISC.sel = id; go('discovery'); }, id); await p.waitForSelector('[data-act="disc-cut"]'); await p.click('[data-act="disc-cut"]'); await p.waitForSelector('[data-iv="input"]'); };
  const run = async () => { await p.click('[data-act="iv-go"]'); await p.waitForSelector('.iv-story', { timeout: 20000 }); };
  const finish = async () => { await p.click('[data-act="iv-finish"]'); await confirm(); await p.waitForSelector('#iv-closed'); };

  // 1. Fiche sans clé Jira : titre de la fiche, lien par identifiant
  await fiche('fA', 'Relance des paniers'); await fiche('fB', 'Carte cadeau');
  await cut('fA'); await run();
  let s = await st(), a = Object.values(s.analyses)[0];
  ok('Sans clé Jira : l’analyse porte l’identifiant de la fiche', a.ficheId === 'fA', JSON.stringify(a.ficheId));
  ok('Sans clé Jira : le titre est celui de la fiche, jamais « Feature saisie libre »', a.result.title === 'Relance des paniers', a.result.title);
  ok('La liste des analyses affiche « libre » et le titre de la fiche', await p.locator('#view table.grid').first().textContent().then(t => t.includes('libre') && t.includes('Relance des paniers') && !t.includes('Feature saisie libre')));
  await finish();
  s = await st();
  ok('Terminer : l’entrée figée porte l’identifiant de la fiche', s.invClosed[0].ficheId === 'fA');
  ok('Terminer : la fiche A voit son étape « Découper » faite, pas la fiche B', await p.evaluate(() => discCutDone(S.discovery[0]) && !discCutDone(S.discovery[1]) && discStepStates(S.discovery[0])[3] === 'done'));
  ok('Découpages terminés : titre de la fiche, clé « libre »', await p.locator('#iv-closed-list').textContent().then(t => t.includes('libre') && t.includes('Relance des paniers') && !t.includes('Feature saisie libre')));
  await p.screenshot({ path: SHOT + '/01-liste.png', fullPage: true });

  // 2. Deux fiches de même titre : jamais confondues
  await fiche('fC', 'Relance des paniers');
  ok('Deux fiches de même titre : la seconde n’hérite pas du découpage', await p.evaluate(() => !discCutDone(S.discovery[2]) && discCutDone(S.discovery[0])));

  // 3. Fiche avec clé Jira : « Découper » reprend la clé
  await fiche('fD', 'Paiement fractionné', { jiraKey: 'SCRUM-39' });
  await cut('fD');
  const input = await p.inputValue('[data-iv="input"]');
  ok('Avec clé Jira : la clé de la fiche est reprise dans la saisie', input.startsWith('SCRUM-39') && input.includes('Paiement fractionné'), input.slice(0, 60));
  await run();
  s = await st(); a = s.analyses['SCRUM-39'];
  ok('Avec clé Jira : analyse rangée sous la clé, fiche liée par identifiant', !!a && a.ficheId === 'fD' && s.discovery[3].analysisKey === 'SCRUM-39');
  await finish();
  ok('Avec clé Jira : étape « Découper » validée', await p.evaluate(() => discCutDone(S.discovery[3]) && discDone(S.discovery[3])));
  ok('Liste : clé SCRUM-39 et titre Jira', await p.locator('#iv-closed-list').textContent().then(t => t.includes('SCRUM-39') && t.includes('Titre Jira de SCRUM-39')));
  // Texte retouché dans l'onglet INVEST : le lien reste (la saisie commence toujours par la fiche)
  // 4. Rattrapage : découpage libre ancien, sans identifiant
  await p.evaluate(() => {
    const mk = (k, input, title) => { S.analyses[k] = { featureKey: k, input, savedAt: new Date().toISOString(), result: { title, requirements: ['a'], aiUsed: false }, stories: [Object.assign({}, STORY_)], rejectedByQuality: [] };
      S.invClosed.unshift({ id: 'old-' + k, featureKey: k, title, at: new Date().toISOString(), reopenedAt: '', stories: [Object.assign({}, STORY_)], rejectedByQuality: [], requirements: [], coverage: [] }); };
    window.STORY_ = { id: 'US-01', title: 'a', story: 's', reviewStatus: 'accepted', covers: [1], scenarios: [] };
    S.discovery.push({ id: 'fE', title: 'Programme fidélité', status: 'valid', jiraKey: '', analysisKey: '', hypotheses: [], decisions: [], created: 1, updated: 1, problem: 'x' });
    S.discovery.push({ id: 'fF', title: 'Autre idée', status: 'valid', jiraKey: '', analysisKey: '', hypotheses: [], decisions: [], created: 1, updated: 1, problem: 'y' });
    mk('libre:zz1', 'Feature : Programme fidélité\n\nProblème : x', 'Feature saisie libre');   // texte de la fiche : un seul candidat
    mk('libre:zz2', 'Description quelconque saisie à la main', 'Feature saisie libre');            // aucun indice
    save(); render();
  });
  ok('Rattrapage : texte commençant exactement par la fiche (un seul candidat) → fiche reconnue', await p.evaluate(() => discCutDone(S.discovery.find(f => f.id === 'fE'))));
  ok('Rattrapage : aucun indice → fiche non devinée', await p.evaluate(() => !discCutDone(S.discovery.find(f => f.id === 'fF'))));
  await p.evaluate(() => go('invest')); await p.waitForSelector('#iv-closed-list');
  ok('Rattrapage : la ligne sans fiche propose « Rattacher à une fiche »', await p.locator('#iv-closed-list [data-act="iv-link"]').count() === 1);
  await p.locator('#iv-closed-list [data-act="iv-link"]').click();
  await p.waitForSelector('#iv-link-pick');
  ok('Rattacher : liste des fiches proposée', await p.locator('#iv-link-pick option').count() >= 3);
  await p.selectOption('#iv-link-pick', 'fF');
  await p.locator('.modal-back button', { hasText: 'Rattacher' }).last().click();
  s = await st();
  ok('Rattacher : choix explicite mémorisé (entrée figée + analyse + fiche)', s.invClosed.find(c => c.featureKey === 'libre:zz2').ficheId === 'fF' && s.analyses['libre:zz2'].ficheId === 'fF' && s.discovery.find(f => f.id === 'fF').analysisKey === 'libre:zz2');
  ok('Rattacher : étape « Découper » de la fiche choisie validée', await p.evaluate(() => discCutDone(S.discovery.find(f => f.id === 'fF'))));
  ok('Rattacher : plus de bouton, titre de la fiche affiché', await p.locator('#iv-closed-list [data-act="iv-link"]').count() === 0 && await p.locator('#iv-closed-list').textContent().then(t => t.includes('Autre idée')));
  await p.screenshot({ path: SHOT + '/02-rattrapage.png', fullPage: true });

  // 5. Forme contrôlée et rechargement
  await p.evaluate(() => flushSave()); await p.reload(); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on');
  ok('Rechargement : identifiant conservé sur les découpages terminés', (await st()).invClosed.filter(c => c.ficheId).length >= 3);
  ok('Forme contrôlée : ficheId non texte ignoré', await p.evaluate(() => { const r = ivcClean([{ id: 'a', featureKey: 'X-1', ficheId: 5 }, { id: 'b', featureKey: 'X-2', ficheId: 'f1' }]); return r[0].ficheId === '' && r[1].ficheId === 'f1'; }));
  ok('Aucune écriture vers Jira', (await readLog()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log('CRASH ' + e.message); process.exit(1); });
