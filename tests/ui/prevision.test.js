// Prévision de release (onglet Roadmap) : pour chaque version Jira et chaque tranche de la story map,
// points restants / terminés, tickets non estimés, date probable en fourchette (vélocité basse / haute)
// comparée à la date prévue, voyant vert / orange / rouge. Vélocité tirée de l'historique des sprints
// (variante « prevision » du faux serveur) ou saisie dans Réglages. Aucune écriture vers Jira.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/prevision', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  // Jira simulé : sprints datés, stories terminées dans les sprints 8 à 11, versions datées par rapport à aujourd'hui
  await fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: 'prevision' }), headers: { 'Content-Type': 'application/json' } });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  // Ligne du tableau de prévision : cellules par nom de colonne (data-c)
  const row = async id => p.evaluate(id => {
    const tr = document.querySelector(`#forecast tr[data-fc="${CSS.escape(id)}"]`);
    if (!tr) return null;
    const o = { light: tr.dataset.light };
    tr.querySelectorAll('td[data-c]').forEach(td => { o[td.dataset.c] = td.textContent.replace(/\s+/g, ' ').trim(); });
    return o;
  }, id);
  const day = k => p.evaluate(k => frDate(addDays(todayS(), k)), k);
  const setFc = async (k, v) => { const el = p.locator(`[data-fc="${k}"]`); if (await el.evaluate(e => e.tagName) === 'SELECT') await el.selectOption(v); else { await el.fill(String(v)); await el.blur(); } };

  // 1. Connexion, champs (story points, sprint) et lecture du backlog
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const sp9 = await p.evaluate(() => S.issues['PAY-129'].sprints);
  ok('Dates des sprints lues avec l’historique (même champ, aucune requête de plus)', sp9.length === 2 && sp9.every(s => /^\d{4}-\d{2}-\d{2}$/.test(s.start) && /^\d{4}-\d{2}-\d{2}$/.test(s.end)), JSON.stringify(sp9));

  // 2. Onglet Roadmap : panneau masqué par défaut, ouvert par le bouton
  await tab('roadmap');
  ok('Panneau de prévision masqué par défaut', await p.locator('#forecast').count() === 0 && await p.getAttribute('[data-act="fc-toggle"]', 'aria-pressed') === 'false');
  await p.click('[data-act="fc-toggle"]');
  ok('Bouton « Prévision de release » : panneau affiché, choix mémorisé', await p.locator('#forecast').count() === 1 && (await p.evaluate(() => S.settings.forecast.show)) === true
    && await p.getAttribute('[data-act="fc-toggle"]', 'aria-pressed') === 'true');
  const vel = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  ok('Vélocité calculée sur les 3 derniers sprints terminés (le sprint 8 est écarté)', vel.includes('10 à 16 points par sprint') && vel.includes('3 derniers sprints terminés')
    && vel.includes('Sprint 9 : 10') && vel.includes('Sprint 10 : 12') && vel.includes('Sprint 11 : 16') && !vel.includes('Sprint 8'), vel);
  ok('Durée des sprints tirée de leurs dates Jira (14 jours)', vel.includes('sprints de 14 jours') && vel.includes('dates des sprints Jira'), vel);

  // R1 : 8 stories ouvertes (une sans estimation), 10 points restants, 9 terminés ; 1 sprint ; prévue dans 10 jours → rouge
  let r = await row('v:R1');
  ok('Version R1 : points restants, terminés, non estimés', r && r.open === '8' && r.done === '9' && r.left === '10' && r.unest.startsWith('1 / 8') && r.unest.includes('13 %'), JSON.stringify(r));
  ok('Version R1 : 1 sprint, date probable dans 14 jours, après la date Jira → rouge', r.sprints === '1 sprint' && r.date === await day(14) && r.target.includes(await day(10)) && r.target.includes('Jira') && r.light === 'late'
    && r.state.includes('En retard'), JSON.stringify(r));
  // R2 : 37 points restants → 3 sprints (16 / sprint) à 4 sprints (10 / sprint) ; prévue dans 50 jours → orange
  r = await row('v:R2');
  ok('Version R2 : fourchette 3 à 4 sprints, entre les deux dates → orange', r && r.left === '37' && r.done === '19' && r.sprints === '3 à 4 sprints'
    && r.date.includes(await day(42)) && r.date.includes(await day(56)) && r.light === 'risk' && r.state.includes('À risque'), JSON.stringify(r));
  // R3 : sans date dans Jira → date saisissable dans Prism
  r = await row('v:R3');
  ok('Version sans date Jira : voyant neutre et date à saisir', r && r.light === 'nodate' && r.left === '8' && await p.locator('#forecast [data-fcdate="v:R3"]').count() === 1, JSON.stringify(r));
  await p.fill('#forecast [data-fcdate="v:R3"]', await p.evaluate(() => addDays(todayS(), 30)));
  await p.locator('#forecast [data-fcdate="v:R3"]').dispatchEvent('change');
  r = await row('v:R3');
  ok('Date prévue saisie dans Prism : enregistrée, voyant vert', r.light === 'ok' && r.state.includes('Dans les temps')
    && await p.evaluate(() => S.settings.forecast.targets['v:R3'] === addDays(todayS(), 30)), JSON.stringify(r));
  ok('Version entièrement terminée masquée (R0)', !(await row('v:R0')) && (await p.textContent('#forecast')).includes('1 version terminée masquée'));
  const escHtml = await p.innerHTML('#forecast');
  ok('Nom de version venu de Jira échappé', escHtml.includes('&lt;b&gt;R4&lt;/b&gt;') && !(await p.locator('#forecast td b:text-is("R4")').count()));

  // Titres alignés sur leurs colonnes (chiffres à droite, texte à gauche)
  const align = await p.evaluate(() => {
    const ths = [...document.querySelectorAll('#forecast thead th')], tds = [...document.querySelector('#forecast tr[data-fc="v:R2"]').children];
    const a = el => getComputedStyle(el).textAlign.replace('start', 'left');
    return ths.map((th, n) => [th.textContent.trim(), a(th), a(tds[n])]);
  });
  ok('Titres des colonnes alignés comme leurs données (nombres à droite)', align.length === 9 && align.every(([, a, b]) => a === b)
    && ['Ouverts', 'Points terminés', 'Points restants', 'Non estimés'].every(t => align.find(x => x[0] === t)[1] === 'right'), JSON.stringify(align));
  // Explication : ce que montre le tableau, légende des voyants, origine des lignes
  const sub = (await p.textContent('#forecast .sub')).replace(/\s+/g, ' ');
  ok('Explication courte de ce que montre le tableau', sub.includes('date de fin probable') && sub.length < 260, sub);
  const legend = await p.$$eval('#forecast .fc-legend li', l => l.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
  ok('Légende des voyants : vert, orange, rouge, gris', legend.length === 4 && legend[0].startsWith('Dans les temps') && legend[1].startsWith('À risque')
    && legend[2].startsWith('En retard') && legend[3].includes('Sans date prévue'), JSON.stringify(legend));
  const origin = (await p.textContent('#forecast .fc-origin')).replace(/\s+/g, ' ');
  ok('Origine des lignes expliquée (versions Jira, tranches de la story map)', origin.includes('fixVersion') && origin.includes('tranche') && origin.includes('Story map'), origin);

  // Tranches de la story map : une story posée dans une tranche y entraîne toutes les stories restantes de sa feature.
  // PAY-13 : PAY-117 dans MVP, PAY-118 dans Release 2, PAY-115, 116 et 119 non posées → MVP (première tranche de la feature).
  // PAY-14 posée elle-même dans Release 2, PAY-120 posée dans MVP → PAY-120 dans MVP, ses 4 autres stories dans Release 2.
  // PAY-200 : story sans parent posée dans MVP, sans estimation.
  await p.evaluate(() => { const [mvp, r2] = S.slices; L('PAY-117').slice = mvp.id; L('PAY-200').slice = mvp.id; L('PAY-118').slice = r2.id; L('PAY-120').slice = mvp.id; L('PAY-14').slice = r2.id; save(); render(); });
  const [mvpId, r2Id, r3Id] = await p.evaluate(() => S.slices.map(s => 's:' + s.id));
  r = await row(mvpId);
  ok('Tranche MVP : stories non posées de la feature comptées (15 points, 6 ouverts dont 1 non estimé)', r && r.left === '15' && r.open === '6' && r.unest.startsWith('1 / 6') && r.light === 'nodate' && r.name.includes('MVP'), JSON.stringify(r));
  r = await row(r2Id);
  ok('Tranche Release 2 : story posée + feature posée (stories posées ailleurs exclues)', r && r.left === '23' && r.open === '5', JSON.stringify(r));
  ok('Tranches vides non affichées', !(await row(r3Id)));
  const from = (await p.textContent(`#forecast tr[data-fc="${mvpId}"] .fc-from`)).replace(/\s+/g, ' ');
  ok('Features à l’origine des stories de la tranche affichées', from.includes('PAY-13') && from.includes('3 non posées') && from.includes('PAY-14') && from.includes('sans parent'), from);
  await p.click(`#forecast tr[data-fc="${mvpId}"] .fc-from summary`);
  await p.locator('#forecast').screenshot({ path: SHOT + '/01-prevision.png' });

  // Bouton « Gérer les tranches » : la fenêtre de la story map, le tableau suit
  await p.click('#forecast [data-act="sm-slices"]');
  ok('« Gérer les tranches » ouvre la fenêtre des tranches', await p.locator('.modal header:text-is("Tranches de release")').count() === 1);
  await p.fill(`.modal [data-slicename="${mvpId.slice(2)}"]`, 'Lot 1');
  await p.click('.modal footer .btn');
  ok('Tranche renommée : le tableau suit', (await row(mvpId)).name.includes('Lot 1'));

  // 3. Réglages : nombre de sprints pris en compte
  await tab('settings');
  ok('Réglages : section « Prévision de release »', (await p.textContent('#view')).includes('Prévision de release') && await p.locator('[data-fc="sprints"]').count() === 1);
  await setFc('sprints', 2);
  await tab('roadmap');
  let v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  ok('2 derniers sprints : vélocité 12 à 16', v.includes('12 à 16 points par sprint') && v.includes('2 derniers sprints terminés') && !v.includes('Sprint 9'), v);
  await tab('settings'); await setFc('sprints', 4);
  await tab('roadmap');
  v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  ok('4 derniers sprints : le sprint 8 (3 points) compte', v.includes('3 à 16 points par sprint') && v.includes('Sprint 8 : 3'), v);
  await tab('settings'); await setFc('sprints', 3);

  // 4. Vélocité saisie : au choix du PO
  await setFc('source', 'manual');
  await tab('roadmap');
  v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  ok('Vélocité saisie choisie mais vide : vélocité inconnue', v.includes('Vélocité inconnue') && (await row('v:R2')).light === 'unknown', v);
  await tab('settings');
  await setFc('low', 5); await setFc('high', 8);
  await tab('roadmap');
  v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  r = await row('v:R2');
  ok('Vélocité saisie dans Réglages : 5 à 8 points, source indiquée', v.includes('5 à 8 points par sprint') && v.includes('saisie dans Réglages') && !v.includes('Sprint 9'), v);
  ok('R2 avec 5 à 8 points : 5 à 8 sprints', r.sprints === '5 à 8 sprints' && r.date.includes(await day(70)) && r.date.includes(await day(112)) && r.light === 'late', JSON.stringify(r));
  await tab('settings'); await setFc('weeks', 3); await setFc('source', 'auto');
  await tab('roadmap');
  v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  ok('Retour à l’historique : durée des sprints Jira prioritaire sur la durée saisie', v.includes('10 à 16 points par sprint') && v.includes('sprints de 14 jours'), v);

  // 5. Données anciennes : tickets lus sans historique de sprint (avant cette version)
  await p.evaluate(() => { Object.values(S.issues).forEach(i => { delete i.sprints; }); jiraDirty = true; save(); render(); });
  v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  r = await row('v:R2');
  ok('Sans historique de sprint : vélocité saisie reprise, et dit pourquoi', v.includes('5 à 8 points par sprint') && v.includes('historique des sprints') && v.includes('sprints de 21 jours') && r.sprints === '5 à 8 sprints'
    && r.date.includes(await day(105)) && r.date.includes(await day(168)), v + ' ' + JSON.stringify(r));
  await tab('settings'); await setFc('low', ''); await setFc('high', '');
  await tab('roadmap');
  v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  r = await row('v:R1');
  ok('Ni historique ni vélocité saisie : vélocité inconnue, points toujours affichés', v.includes('Vélocité inconnue') && r.light === 'unknown' && r.left === '10' && r.sprints === '–', v + ' ' + JSON.stringify(r));
  // Rien à prévoir : message qui dit comment faire apparaître une ligne
  await p.evaluate(() => { Object.values(S.issues).forEach(i => { i.fixVersions = []; }); Object.values(S.local).forEach(l => { delete l.slice; }); jiraDirty = true; save(); render(); });
  const empty = (await p.textContent('#forecast tbody')).replace(/\s+/g, ' ');
  ok('Tableau vide : comment faire apparaître une version ou une tranche', empty.includes('fixVersion') && empty.includes('story map') && await p.locator('#forecast [data-act="sm-slices"]').count() === 1, empty);
  await p.click('[data-act="fc-toggle"]');
  ok('Bouton de nouveau : panneau masqué', await p.locator('#forecast').count() === 0 && (await p.evaluate(() => S.settings.forecast.show)) === false);

  // 6. Lecture seule
  const log = (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf');
  ok('Aucune écriture vers Jira', log.length > 0 && log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
