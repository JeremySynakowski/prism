// Onglets du menu Discovery : chaque action n'apparaît qu'une fois par vue. Les boutons qui figuraient à la fois dans le bloc titre
// et plus bas (« + Nouvelle fiche », « Importer une fiche », « + Nouvel entretien », « + Nouvelle séance ») ne restent que dans la page,
// dans tous les états (liste vide, élément sélectionné, synthèse des entretiens).
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/doublons', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const n = sel => p.locator('#view ' + sel).count();
  // Une seule fois dans la vue, hors du bloc titre
  const once = async (name, act, where) => {
    const all = await n(`[data-act="${act}"]:not([data-fiche])`), head = await n(`.page-head [data-act="${act}"]`), there = await n(`${where} [data-act="${act}"]`);
    ok(`${name} : « ${act} » une seule fois, dans la page`, all === 1 && head === 0 && there === 1, `vue ${all}, titre ${head}, ${where} ${there}`);
  };
  // Aucun bouton de la ligne du titre (actions, aide) ne se retrouve ailleurs dans la vue : même action, même libellé
  const noDup = async name => {
    const dup = await p.$$eval('#view .page-head-top [data-act]', bs => bs.filter(x => [...document.querySelectorAll(`#view [data-act="${x.dataset.act}"]`)]
      .filter(y => y.textContent.trim() === x.textContent.trim()).length > 1).map(x => x.dataset.act));
    ok(`${name} : aucun bouton du titre en double`, !dup.length, dup.join(', '));
  };

  await p.goto(URL0); await p.waitForSelector('nav.tabs');

  // Fiches de cadrage
  await tab('discovery');
  await once('Discovery vide', 'disc-new', '.empty'); await once('Discovery vide', 'disc-import', '.empty'); await noDup('Discovery vide');
  await p.locator('[data-act="disc-new"]').click();
  ok('« + Nouvelle fiche » de l’invitation : fiche créée', (await p.evaluate(() => S.discovery.length)) === 1);
  await p.fill('[data-disc="title"]', 'Paiement fractionné');
  await once('Discovery avec fiche', 'disc-new', '.disc-list'); await once('Discovery avec fiche', 'disc-import', '.disc-list'); await noDup('Discovery avec fiche');
  ok('Discovery avec fiche : bloc titre sans actions, aide conservée', await n('.page-head .page-head-act') === 0 && await n('.page-head [data-act="disc-guide"], .page-head .disc-help-btn') >= 1);
  await p.locator('.disc-list [data-act="disc-new"]').click();
  ok('« + Nouvelle fiche » de la liste : deuxième fiche créée et titre focalisé', (await p.evaluate(() => S.discovery.length)) === 2 && await p.evaluate(() => document.activeElement.dataset.disc) === 'title');
  await p.fill('[data-disc="title"]', 'Relances de paiement');
  await p.click('[data-act="disc-hyp-add"]'); await p.fill('[data-hyp="text"]', 'Nous pensons que les clients oublient de payer');
  await p.screenshot({ path: SHOT + '/discovery.png' });

  // Entretiens
  await tab('interviews');
  await once('Entretiens vide', 'itw-new', '.empty'); await noDup('Entretiens vide');
  await p.locator('[data-act="itw-new"]').click();
  ok('« + Nouvel entretien » de l’invitation : entretien créé', (await p.evaluate(() => S.interviews.length)) === 1);
  await p.fill('[data-itw="pains"]', 'Oublie la date d’échéance'); await p.locator('[data-itw="pains"]').blur();
  await once('Entretien sélectionné', 'itw-new', '.itw-list'); await noDup('Entretien sélectionné');
  ok('Entretien sélectionné : « Synthèse » reste dans le bloc titre', await n('.page-head [data-act="itw-synth"]') === 1 && await n('[data-act="itw-synth"]') === 1);
  await p.locator('.itw-list [data-act="itw-new"]').click();
  ok('« + Nouvel entretien » de la liste : deuxième entretien créé', (await p.evaluate(() => S.interviews.length)) === 2);
  await p.screenshot({ path: SHOT + '/entretiens.png' });
  await p.click('[data-act="itw-synth"]');
  ok('Synthèse affichée', await n('#itw-sum') === 1);
  await once('Synthèse des entretiens', 'itw-new', '.panel:not(.page-head)'); await noDup('Synthèse des entretiens');
  ok('Synthèse : « Retour aux entretiens » reste dans le bloc titre', (await p.textContent('.page-head [data-act="itw-synth"]')).includes('Retour aux entretiens'));
  await p.screenshot({ path: SHOT + '/synthese.png' });
  await p.locator('#view [data-act="itw-new"]').click();
  ok('« + Nouvel entretien » de la synthèse : entretien créé, retour à la saisie', (await p.evaluate(() => S.interviews.length)) === 3 && await n('#itw-sum') === 0 && await n('[data-itw="who"]') === 1);

  // Expériences : aucune action dans le titre, une seule invitation
  await tab('experiences');
  await noDup('Expériences'); ok('Expériences : bloc titre sans actions', await n('.page-head .page-head-act') === 0);

  // Refinement
  await tab('refinement');
  await once('Refinement vide', 'ref-new', '.empty'); await noDup('Refinement vide');
  await p.locator('[data-act="ref-new"]').click();
  ok('« + Nouvelle séance » de l’invitation : séance créée', (await p.evaluate(() => S.refinement.sessions.length)) === 1);
  await once('Séance sélectionnée', 'ref-new', '.disc-list'); await noDup('Séance sélectionnée');
  ok('Refinement : bloc titre sans actions, aide conservée', await n('.page-head .page-head-act') === 0 && await n('.page-head [data-act="ref-help"]') === 1);
  await p.locator('.disc-list [data-act="ref-new"]').click();
  ok('« + Nouvelle séance » de la liste : deuxième séance créée, titre focalisé', (await p.evaluate(() => S.refinement.sessions.length)) === 2 && await p.evaluate(() => document.activeElement.dataset.ref) === 'title');
  await p.screenshot({ path: SHOT + '/refinement.png' });

  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
