// Prévision de release (onglet Releases) : pour chaque release (Epics / Features rattachées) et chaque version Jira,
// points restants / terminés, tickets non estimés, une seule date probable (vélocité moyenne)
// comparée à la date prévue, voyant en avance / vert / orange / rouge. Vélocité tirée de l'historique des sprints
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
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  // Ligne du tableau de prévision : texte affiché des cellules par nom de colonne (data-c), et leurs infobulles (cTip)
  const cellsOf = sel => p.evaluate(sel => {
    const tr = document.querySelector(sel);
    if (!tr) return null;
    const o = { light: tr.dataset.light };
    tr.querySelectorAll('td[data-c]').forEach(td => { const c = td.dataset.c, t = td.title || (td.querySelector('[title]') || {}).title || '';
      o[c] = td.innerText.replace(/\s+/g, ' ').trim(); if (t) o[c + 'Tip'] = t; });
    return o;
  }, sel);
  const row = id => cellsOf(`#forecast tr[data-fc="${id}"]`);
  const day = k => p.evaluate(k => frDate(addDays(todayS(), k)), k);
  const wd = k => p.evaluate(k => frDate(addWorkDays(todayS(), k)), k);   // date probable : en jours ouvrés réels, pas au sprint entier
  const setFc = async (k, v) => { const el = p.locator(`[data-fc="${k}"]`); if (await el.evaluate(e => e.tagName) === 'SELECT') await el.selectOption(v); else { await el.fill(String(v)); await el.blur(); } };

  // 1. Connexion, champs (story points, sprint) et lecture du backlog
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const sp9 = await p.evaluate(() => S.issues['PAY-129'].sprints);
  ok('Dates des sprints lues avec l’historique (même champ, aucune requête de plus)', sp9.length === 2 && sp9.every(s => /^\d{4}-\d{2}-\d{2}$/.test(s.start) && /^\d{4}-\d{2}-\d{2}$/.test(s.end)), JSON.stringify(sp9));

  // 2. Onglet Releases : le tableau de prévision
  await tab('releases');
  ok('Onglet Releases : tableau de prévision affiché', await p.locator('#forecast').count() === 1);
  const vel = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  ok('Vélocité calculée sur les 3 derniers sprints terminés (le sprint 8 est écarté)', vel.includes('Vélocité moyenne 12,7 points par sprint') && vel.includes('3 derniers sprints terminés')
    && vel.includes('Sprint 9 : 10') && vel.includes('Sprint 10 : 12') && vel.includes('Sprint 11 : 16') && !vel.includes('Sprint 8'), vel);
  ok('Durée des sprints tirée de leurs dates Jira (10 jours ouvrés)', vel.includes('sprints de 10 jours') && vel.includes('dates des sprints Jira'), vel);

  // R1 : 8 tickets ouverts sur 14 (un sans estimation), 10 points restants, 9 terminés ; 1 sprint ; prévue dans 10 jours → rouge
  let r = await row('v:R1');
  ok('Version R1 : avancement en tickets terminés sur le total, et points terminés', r && r.prog === '6 / 14 tickets terminés 9 pts terminés', JSON.stringify(r));
  ok('Version R1 : reste en points, tickets ouverts, dont sans estimation (part en infobulle)', r.rest === '10 pts 8 tickets ouverts dont 1 sans estimation' && r.restTip.includes('13 %'), JSON.stringify(r));
  ok('Version R1 : une seule date de fin probable, au rythme moyen (8 jours ouvrés, pas un sprint entier, pas de fourchette), « dans 1 sprint » ; voyant orange (1 jour ouvré après la date prévue)', r.date === `${await wd(8)} dans 1 sprint` && r.target === await day(10) && r.targetTip.includes('Jira') && r.light === 'risk'
    && r.state.includes('À risque'), JSON.stringify(r));
  ok('« (Jira) » plus répété sous les dates prévues', !(await p.textContent('#forecast tbody')).includes('(Jira)'));
  // Portable (~1250 px) : le tableau tient dans le panneau, sans défilement horizontal
  await p.setViewportSize({ width: 1250, height: 800 });
  const fit = await p.evaluate(() => { const w = $('#forecast .tablewrap'); return [w.scrollWidth, w.clientWidth]; });
  ok('Portable : tableau de prévision sans défilement horizontal', fit[0] <= fit[1] + 1, fit.join(' / '));
  await p.setViewportSize({ width: 1500, height: 1000 });
  // R2 : 37 points restants → 3 sprints (16 / sprint) à 4 sprints (10 / sprint) ; prévue dans 50 jours → orange
  r = await row('v:R2');
  ok('Version R2 : date moyenne seule (3 sprints), échéance bien plus tard → En avance', r && r.rest.startsWith('37 pts ') && r.prog.endsWith(' 19 pts terminés') && r.date === `${await wd(30)} dans 3 sprints` && r.light === 'ahead' && r.state.includes('En avance'), JSON.stringify(r));
  // R3 : sans date dans Jira → date saisissable dans Prism
  r = await row('v:R3');
  ok('Version sans date Jira : voyant neutre et date à saisir', r && r.light === 'nodate' && r.rest === '8 pts 1 ticket ouvert' && r.prog === '0 / 1 ticket terminé 0 pt terminé' && await p.locator('#forecast [data-fcdate="v:R3"]').count() === 1, JSON.stringify(r));
  await p.fill('#forecast [data-fcdate="v:R3"]', await p.evaluate(() => addDays(todayS(), 30)));
  await p.locator('#forecast [data-fcdate="v:R3"]').dispatchEvent('change');
  r = await row('v:R3');
  ok('Date prévue saisie dans Prism : enregistrée ; date probable (dans 14 jours) avant elle → « En avance »', r.light === 'ahead' && r.state.includes('En avance')
    && await p.evaluate(() => S.settings.forecast.targets['v:R3'] === addDays(todayS(), 30)), JSON.stringify(r));
  ok('Voyant « En avance » d’une autre couleur que « Dans les temps »', await p.evaluate(() => { const c = l => { const e = document.createElement('span'); e.className = 'fc-light ' + l;
    document.body.appendChild(e); const v = getComputedStyle(e).backgroundColor; e.remove(); return v; }; return c('ahead') !== c('ok'); }));
  await p.fill('#forecast [data-fcdate="v:R3"]', await p.evaluate(() => addWorkDays(todayS(), 7)));
  await p.locator('#forecast [data-fcdate="v:R3"]').dispatchEvent('change');
  r = await row('v:R3');
  ok('Date probable pile à la date prévue → « Dans les temps », sans écart chiffré', r.light === 'ok' && r.state.includes('Dans les temps') && !r.state.includes('échéance'), JSON.stringify(r));
  // Voyant et écart chiffré au rythme moyen (12,7 points par sprint de 10 jours : 8 points → fin probable à +7 jours ouvrés), l'écart seulement pour À risque et En retard
  const setTarget = async k => { await p.fill('#forecast [data-fcdate="v:R3"]', await p.evaluate(k => addWorkDays(todayS(), k), k)); await p.locator('#forecast [data-fcdate="v:R3"]').dispatchEvent('change'); return row('v:R3'); };
  r = await setTarget(4);
  ok('En retard : « +3 jours ouvrés après l’échéance », sans chiffre de tickets ni de points', r.light === 'late' && r.state.includes('En retard') && r.state.includes('+3 jours ouvrés après l’échéance') && !/pt|ticket/.test(r.state), JSON.stringify(r));
  r = await setTarget(6);
  ok('À risque : « +1 jour ouvré après l’échéance » (singulier)', r.light === 'risk' && r.state.includes('+1 jour ouvré après l’échéance'), JSON.stringify(r));
  r = await setTarget(5);
  ok('+2 jours ouvrés après l’échéance → En retard (seuil)', r.light === 'late' && r.state.includes('+2 jours ouvrés après l’échéance'), JSON.stringify(r));
  r = await setTarget(8);
  ok('1 jour ouvré avant l’échéance → En avance, aucun écart affiché', r.light === 'ahead' && !r.state.includes('échéance'), JSON.stringify(r));
  await p.fill('#forecast [data-fcdate="v:R3"]', await p.evaluate(() => addDays(todayS(), 30)));
  await p.locator('#forecast [data-fcdate="v:R3"]').dispatchEvent('change');
  ok('Version entièrement terminée masquée (R0)', !(await row('v:R0')) && (await p.textContent('#forecast')).includes('1 version terminée masquée'));
  const escHtml = await p.innerHTML('#forecast');
  ok('Nom de version venu de Jira échappé', escHtml.includes('&lt;b&gt;R4&lt;/b&gt;') && !(await p.locator('#forecast td b:text-is("R4")').count()));

  // Titres alignés sur leurs colonnes (chiffres à droite, texte à gauche)
  const align = await p.evaluate(() => {
    const ths = [...document.querySelectorAll('#forecast thead th')], tds = [...document.querySelector('#forecast tr[data-fc="v:R2"]').children];
    const a = el => getComputedStyle(el).textAlign.replace('start', 'left');
    return ths.map((th, n) => [th.textContent.trim(), a(th), a(tds[n])]);
  });
  ok('Six colonnes, titres alignés comme leurs données (reste à droite)', JSON.stringify(align.map(x => x[0])) === JSON.stringify(['Périmètre', 'Avancement', 'Reste', 'Fin probable', 'Date prévue', 'Voyant'])
    && align.every(([, a, b]) => a === b) && align[2][1] === 'right', JSON.stringify(align));
  const heads = await p.$$eval('#forecast thead th', l => l.map(t => [t.textContent.trim(), t.title, t.classList.contains('th-help')]));
  ok('Chaque en-tête expliqué en infobulle (souligné en pointillés)', heads.every(([, t, h]) => t.length > 20 && h), JSON.stringify(heads));
  // Groupes de colonnes séparés par un filet ; fin probable et date prévue côte à côte
  const grp = await p.evaluate(() => ['prog', 'date', 'state'].map(c => getComputedStyle(document.querySelector(`#forecast thead th[data-c="${c}"]`)).borderLeftStyle));
  ok('Groupes de colonnes séparés par un filet (avancement, fin probable, voyant)', grp.every(s => s === 'solid')
    && await p.evaluate(() => getComputedStyle(document.querySelector('#forecast thead th[data-c="target"]')).borderLeftStyle) === 'none', grp.join(' '));
  // En-têtes visibles au défilement : collés sous le bandeau (page allongée le temps de la mesure)
  const stick = await p.evaluate(() => { const t = $('#forecast table'), hh = $('header.top').offsetHeight; document.body.style.paddingBottom = '2000px';
    window.scrollTo(0, t.getBoundingClientRect().top + scrollY + 80); const top = $('#forecast thead th').getBoundingClientRect().top;
    window.scrollTo(0, 0); document.body.style.paddingBottom = ''; return [Math.round(top), hh]; });
  ok('En-têtes du tableau toujours visibles au défilement, sous le bandeau', Math.abs(stick[0] - stick[1]) <= 1, stick.join(' / '));
  // Explication : ce que montre le tableau, légende des voyants, origine des lignes
  const sub = (await p.textContent('#forecast .sub')).replace(/\s+/g, ' ');
  ok('Explication courte de ce que montre le tableau', sub.includes('date de fin probable') && sub.includes('Rattachez') && sub.length < 260, sub);
  const legend = await p.$$eval('#forecast .fc-legend li', l => l.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
  ok('Légende des voyants : en avance, vert, orange, rouge, gris, prête à clôturer, terminée', legend.length === 7 && legend[0].startsWith('En avance') && legend[1].startsWith('Dans les temps')
    && legend[2].startsWith('À risque') && legend[3].startsWith('En retard') && legend[4].includes('Sans date prévue')
    && legend[5].startsWith('Prête à clôturer') && legend[6].startsWith('Terminée'), JSON.stringify(legend));
  const origin = (await p.textContent('#forecast .fc-origin')).replace(/\s+/g, ' ');
  ok('Origine des lignes expliquée (releases rattachées, versions Jira)', origin.includes('fixVersion') && origin.includes('rattachées') && origin.includes('release'), origin);
  ok('Détail du calcul replié par défaut (« Comment c’est calculé ? »), « Gérer les releases » visible',
    await p.$eval('#forecast details.fc-origin', d => !d.open && d.querySelector('summary').textContent.includes('Comment c’est calculé'))
    && await p.locator('#forecast .sub [data-act="sm-slices"]').isVisible());

  // Releases (tranches) : seul le rattachement explicite d'Epics / Features compte (voir releases.test.js) ;
  // une story posée dans une tranche de la story map ne fait plus entrer sa feature dans la release
  await p.evaluate(() => { const [mvp] = S.slices; L('PAY-117').slice = mvp.id; L('PAY-200').slice = mvp.id; save(); render(); });
  const [mvpId] = await p.evaluate(() => S.slices.map(s => 's:' + s.id));
  r = await row(mvpId);
  ok('Release sans Epic rattachée : affichée, vide, malgré des stories posées sur la story map', r && r.light === 'empty' && r.rest === '' && r.prog === '' && await p.locator(`#forecast tr[data-fc="${mvpId}"] .fc-bar`).count() === 0 && r.date === '–' && r.dateTip.includes('Aucune Epic') && r.name.includes('MVP'), JSON.stringify(r));
  await p.evaluate(() => { L('PAY-13').release = S.slices[0].id; save(); render(); });
  r = await row(mvpId);
  const it = await cellsOf('#forecast tr[data-fcitem="PAY-13"]');
  ok('Feature rattachée : ses stories comptent, sur sa sous-ligne (19 points, 5 ouvertes)', it.rest === '19 pts 5 tickets ouverts' && it.prog === '0 / 5 tickets terminés 0 pt terminé' && it.date === `${await wd(15)} dans 1 sprint` && !it.date.includes('–'), JSON.stringify(it));
  // Règle métier : une release ne porte pas d'avancement chiffré, seulement une barre (moyenne de ses Epics / Features)
  const relBar = await p.locator(`#forecast tr[data-fc="${mvpId}"] td[data-c="prog"] .fc-bar`);
  ok('Ligne de la release : ni chiffre d’avancement ni reste, une barre ; date probable et voyant', r.rest === '' && r.prog === '' && await relBar.count() === 1
    && await relBar.getAttribute('data-pct') === '0' && (await relBar.getAttribute('aria-label')).includes('Avancement des') && r.date === it.date && r.light === 'nodate', JSON.stringify(r));
  ok('Date probable de la release expliquée : fin de tout son travail réuni, peut être en retard malgré ses Features', r.dateTip.includes('tout son travail réuni') && r.dateTip.includes('en avance alors que la release est en retard'), r.dateTip);
  await p.locator('#forecast').screenshot({ path: SHOT + '/01-prevision.png' });

  // Bouton « Gérer les releases » : la fenêtre des releases de la story map, le tableau suit
  await p.click('#forecast [data-act="sm-slices"]');
  ok('« Gérer les releases » ouvre la fenêtre des releases', await p.locator('.modal header:text-is("Gérer les releases")').count() === 1);
  await p.fill(`.modal [data-slicename="${mvpId.slice(2)}"]`, 'Lot 1');
  await p.click('.modal footer .btn');
  ok('Release renommée : le tableau suit', (await row(mvpId)).name.includes('Lot 1'));

  // 3. Réglages : nombre de sprints pris en compte
  await tab('settings'); await p.click('#cfg-nav [data-to="fc-settings"]');
  ok('Réglages : section « Prévision de release »', (await p.textContent('#view')).includes('Prévision de release') && await p.locator('[data-fc="sprints"]').count() === 1);
  await setFc('sprints', 2);
  await tab('releases');
  let v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  ok('2 derniers sprints : vélocité moyenne 14', v.includes('Vélocité moyenne 14 points par sprint') && v.includes('2 derniers sprints terminés') && !v.includes('Sprint 9'), v);
  await tab('settings'); await p.click('#cfg-nav [data-to="fc-settings"]'); await setFc('sprints', 4);
  await tab('releases');
  v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  ok('4 derniers sprints : le sprint 8 (3 points) compte', v.includes('Vélocité moyenne 10,3 points par sprint') && v.includes('Sprint 8 : 3'), v);
  await tab('settings'); await p.click('#cfg-nav [data-to="fc-settings"]'); await setFc('sprints', 3);

  // 4. Vélocité saisie : au choix du PO
  await setFc('source', 'manual');
  await tab('releases');
  v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  ok('Vélocité saisie choisie mais vide : vélocité inconnue', v.includes('Vélocité inconnue') && (await row('v:R2')).light === 'unknown', v);
  await tab('settings'); await p.click('#cfg-nav [data-to="fc-settings"]');
  ok('Réglages : un seul champ de vélocité saisie (pas de basse / haute)', await p.locator('[data-fc="vel"]').count() === 1 && await p.locator('[data-fc="low"], [data-fc="high"]').count() === 0
    && !(await p.textContent('#view')).includes('basse') && !(await p.textContent('#view')).includes('haute'));
  await setFc('vel', 6.5);
  await tab('releases');
  v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  r = await row('v:R2');
  ok('Vélocité moyenne saisie dans Réglages : 6,5 points, une seule valeur, source indiquée', v.includes('Vélocité moyenne 6,5 points par sprint') && !v.includes(' à ') && v.includes('saisie dans la Configuration') && !v.includes('Sprint 9'), v);
  ok('R2 avec 6,5 points : date au rythme moyen (6,5), 6 sprints, voyant rouge', r.date === `${await wd(57)} dans 6 sprints` && r.light === 'late', JSON.stringify(r));
  await tab('settings'); await p.click('#cfg-nav [data-to="fc-settings"]'); await setFc('weeks', 3); await setFc('source', 'auto');
  await tab('releases');
  v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  ok('Retour à l’historique : durée des sprints Jira prioritaire sur la durée saisie', v.includes('Vélocité moyenne 12,7 points par sprint') && v.includes('sprints de 10 jours'), v);

  // 5. Données anciennes : tickets lus sans historique de sprint (avant cette version)
  await p.evaluate(() => { Object.values(S.issues).forEach(i => { delete i.sprints; }); jiraDirty = true; save(); render(); });
  v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  r = await row('v:R2');
  ok('Sans historique de sprint : vélocité saisie reprise, et dit pourquoi', v.includes('Vélocité moyenne 6,5 points par sprint') && v.includes('historique des sprints') && v.includes('sprints de 15 jours') && r.date === `${await wd(86)} dans 6 sprints`, v + ' ' + JSON.stringify(r));
  await tab('settings'); await p.click('#cfg-nav [data-to="fc-settings"]'); await setFc('vel', '');
  await tab('releases');
  v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  r = await row('v:R1');
  ok('Ni historique ni vélocité saisie : vélocité inconnue, points toujours affichés', v.includes('Vélocité inconnue') && r.light === 'unknown' && r.rest.startsWith('10 pts ') && r.date === '–' && r.dateTip.includes('Vélocité inconnue'), v + ' ' + JSON.stringify(r));
  // Migration : l'ancienne fourchette basse / haute devient la vélocité moyenne saisie, sans rien perdre
  const mig = await p.evaluate(() => {
    const keep = JSON.stringify(S), out = [];
    const load = f => { loadState({ version: 2, settings: { forecast: f } }); const x = S.settings.forecast; return [x.vel, 'low' in x, 'high' in x, x.source, x.sprints, x.weeks]; };
    out.push(load({ source: 'manual', sprints: 4, low: 5, high: 8, weeks: 3 }));   // les deux
    out.push(load({ low: 6, high: null }));                                       // basse seule
    out.push(load({ high: 9 }));                                                  // haute seule
    out.push(load({ low: null, high: null }));                                    // aucune
    out.push(load({ vel: 12, low: 5, high: 8 }));                                 // déjà migrée : la valeur saisie est gardée
    out.push(load({ low: '7', high: 'abc', sprints: 'x', source: 'zz' }));        // données abîmées
    out.push(load(undefined));                                                    // sauvegarde sans réglage de prévision
    loadState(JSON.parse(keep));
    return out;
  });
  ok('Migration : basse + haute → moyenne (6,5), conservant source, sprints, semaines', JSON.stringify(mig[0]) === JSON.stringify([6.5, false, false, 'manual', 4, 3]), JSON.stringify(mig[0]));
  ok('Migration : une seule valeur (basse ou haute) reprise telle quelle', mig[1][0] === 6 && mig[2][0] === 9, JSON.stringify([mig[1], mig[2]]));
  ok('Migration : aucune valeur → pas de vélocité saisie', mig[3][0] === null && mig[6][0] === null && mig[6][3] === 'auto' && mig[6][4] === 3 && mig[6][5] === 2, JSON.stringify([mig[3], mig[6]]));
  ok('Migration : une vélocité déjà saisie est gardée', mig[4][0] === 12 && !mig[4][1], JSON.stringify(mig[4]));
  ok('Migration : valeurs abîmées contrôlées', mig[5][0] === 7 && mig[5][3] === 'auto' && mig[5][4] === 3, JSON.stringify(mig[5]));
  // Ancienne sauvegarde (export `outil-po` avec low / high) restaurée : la vélocité moyenne apparaît dans Réglages
  await p.evaluate(() => { const st = JSON.parse(JSON.stringify(S)); st.settings.forecast = { show: false, source: 'manual', sprints: 3, low: 4, high: 10, weeks: 2, targets: {} }; loadState(st); save(); render(); });
  await tab('settings'); await p.click('#cfg-nav [data-to="fc-settings"]');
  ok('Ancienne sauvegarde : réglages affichent la vélocité moyenne saisie (7)', await p.inputValue('[data-fc="vel"]') === '7' && await p.locator('[data-fc="low"], [data-fc="high"]').count() === 0);
  await tab('releases');
  v = (await p.textContent('#forecast .fc-vel')).replace(/\s+/g, ' ');
  ok('Ancienne sauvegarde : une seule valeur affichée sur Releases', v.includes('Vélocité moyenne 7 points par sprint') && !v.includes(' à '), v);
  await p.evaluate(() => { S.settings.forecast.vel = null; S.settings.forecast.source = 'auto'; save(); render(); });
  // Rien à prévoir : message qui dit comment faire apparaître une ligne
  await p.evaluate(() => { Object.values(S.issues).forEach(i => { i.fixVersions = []; }); S.slices = []; jiraDirty = true; save(); render(); });
  const empty = (await p.textContent('#forecast tbody')).replace(/\s+/g, ' ');
  ok('Tableau vide : comment faire apparaître une release ou une version', empty.includes('fixVersion') && empty.includes('Gérer les releases') && empty.includes('rattachez') && await p.locator('#forecast [data-act="sm-slices"]').count() === 1, empty);

  // 6. Lecture seule
  const log = (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf');
  ok('Aucune écriture vers Jira', log.length > 0 && log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
