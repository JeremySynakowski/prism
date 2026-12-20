// Releases (onglets Releases et Roadmap) : le PO rattache ses Epics / Features à une release (les tranches MVP, Release 2…),
// la release a une date prévue (saisie, ou celle de la version Jira du même nom) et devient un jalon de la frise.
// Prévision : une ligne par release (toutes, même vides : nom, date probable, date prévue et voyant, sans autre chiffre) et une
// sous-ligne par Epic / Feature rattachée, qui porte les chiffres, sa date probable, sa date prévue (saisie, sinon celle
// de sa release) et son voyant ; les Epics / Features
// s'enchaînent (releases dans l'ordre, puis ordre du backlog). Pas de date tant que les travaux n'ont pas démarré
// (aucune story en cours ou terminée) : « Travaux non démarrés » dans le tableau, pas de barre estimée sur la frise.
// Frise regroupée par release, barres estimées pour les Features démarrées sans dates Jira.
// Rattachement depuis le tableau, le détail du ticket et la frise ; hiérarchie SAFe (Epic > Feature > Story) et
// Scrum (Epic > Story) ; reprise des anciennes données (jalon de même nom qu'une tranche). Aucune écriture vers Jira.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/releases', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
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
    const o = { light: tr.dataset.light, text: tr.textContent.replace(/\s+/g, ' ').trim() };
    // Texte affiché de chaque cellule (lignes séparées par une espace) : « 49 pts 12 tickets ouverts dont 1 sans estimation »
    tr.querySelectorAll('td[data-c]').forEach(td => { o[td.dataset.c] = td.innerText.replace(/\s+/g, ' ').trim(); });
    const bar = tr.querySelector('td[data-c="prog"] .fc-bar[data-pct]'); if (bar) o.bar = bar.dataset.pct;   // barre d'avancement d'une release
    return o;
  }, sel);
  // Prévision dans l'onglet Releases, frise dans l'onglet Roadmap : view() ouvre l'onglet s'il n'est pas affiché
  const view = async t => { if (!await p.locator(`nav.tabs button.on[data-tab="${t}"]`).count()) await tab(t); };
  const rel = async id => { await view('releases'); return cells(`#forecast tr[data-fc="s:${id}"]`); };
  const item = async k => { await view('releases'); return cells(`#forecast tr[data-fcitem="${k}"]`); };
  const day = k => p.evaluate(k => frDate(addDays(todayS(), k)), k);
  const wd = k => p.evaluate(k => frDate(addWorkDays(todayS(), k)), k);   // date probable : jours ouvrés réels (vélocité 10 à 16 points, sprints de 10 jours)
  const iso = k => p.evaluate(k => addDays(todayS(), k), k);
  const pick = async (sel, v) => { await p.locator(sel).selectOption(v); };
  const st = () => p.evaluate(() => S);

  // 1. Connexion et lecture du backlog (Jira SAFe : Epic → Feature → Story ; sprints datés, vélocité 10 à 16)
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const [mvp, r2, r3] = await p.evaluate(() => S.slices.map(s => s.id));

  // 2. Prévision : toutes les releases, même vides
  await tab('releases');
  let r = await rel(mvp);
  ok('Toutes les releases affichées, même sans Epic rattachée', r && await rel(r2) && await rel(r3) && r.light === 'empty' && r.text.includes('MVP'), JSON.stringify(r));
  const empty = (await p.textContent(`#forecast tr.fc-add[data-rel="${mvp}"]`)).replace(/\s+/g, ' ');
  ok('Release vide : message et moyen d’ajouter une Epic / Feature (SAFe)', empty.includes('Aucune Epic / Feature rattachée') && await p.locator(`#forecast select[data-fcadd="${mvp}"]`).count() === 1, empty);
  ok('Release vide : le message dit quoi faire, ligne repérée comme vide', empty.includes('rattachez-en une pour obtenir sa date probable') && await p.locator(`#forecast tr.fc-add-empty[data-rel="${mvp}"]`).count() === 1, empty);
  const opts = await p.$$eval(`#forecast select[data-fcadd="${mvp}"] optgroup`, l => l.map(g => g.label + ':' + [...g.querySelectorAll('option')].map(o => o.value).join(',')));
  ok('Choix proposés : Epics puis Features ouvertes, terminées exclues', opts.length === 2 && opts[0] === 'Epic:PAY-1,PAY-2' && opts[1] === 'Feature:PAY-10,PAY-11,PAY-12,PAY-13,PAY-14', JSON.stringify(opts));
  ok('Versions Jira gardées à part, sous les releases', !!(await cells('#forecast tr[data-fc="v:R1"]'))
    && await p.evaluate(() => { const t = [...document.querySelectorAll('#forecast tr.grp')].map(x => x.textContent); return t[0].includes('Releases') && t[1].includes('Versions Jira'); }));

  // Epic entière rattachée à MVP : ses trois Features suivent (12 stories ouvertes sur 15, 49 points)
  await pick(`#forecast select[data-fcadd="${mvp}"]`, 'PAY-1');
  ok('Ajout depuis le tableau : rattachement enregistré dans Prism', (await st()).local['PAY-1'].release === mvp);
  r = await rel(mvp);
  let it = await item('PAY-1');
  // Ligne de release : pas d'avancement chiffré, une barre (moyenne de ses Epics / Features : ici une seule, même pourcentage de tickets terminés)
  const sameFigures = (r, it) => { const m = /^(\d+) \/ (\d+) ticket/.exec(it.prog); return r.prog === '' && r.rest === '' && !!m && r.bar === String(Math.round(m[1] / m[2] * 100)); };
  ok('Ligne de release : barre d’avancement sans chiffre ; date probable (fin de ses Epics / Features) et voyant', sameFigures(r, it) && r.date === `${await wd(39)} dans 4 sprints`
    && r.light === 'nodate' && r.state.includes('Sans date prévue'), JSON.stringify(r));
  ok('Sous-ligne de l’Epic : clé, titre, tickets terminés / total, points, non estimés', it && it.text.includes('PAY-1') && it.text.includes('Payer avec son mobile')
    && it.prog === '3 / 15 tickets terminés 6 pts terminés' && it.rest === '49 pts 12 tickets ouverts dont 1 sans estimation', JSON.stringify(it));
  ok('Sous-ligne de l’Epic démarrée : sprints, date probable et voyant propres', it.date === `${await wd(39)} dans 4 sprints`
    && it.light === 'nodate', JSON.stringify(it));
  // Feature rattachée à une autre release : le rattachement le plus précis l'emporte ; les Epics / Features s'enchaînent
  await pick(`#forecast select[data-fcadd="${r2}"]`, 'PAY-12');
  r = await rel(mvp); it = await item('PAY-1');
  ok('Feature rattachée ailleurs : retirée de la release de son Epic', sameFigures(r, it) && it.prog.startsWith('3 / 10 tickets terminés') && it.rest.startsWith('30 pts 7 tickets ouverts') && it.date === `${await wd(24)} dans 2 sprints`
    && r.date === `${await wd(24)} dans 2 sprints`, JSON.stringify([r, it]));
  it = await item('PAY-12'); r = await rel(r2);
  ok('Release 2 après MVP : date probable de la Feature et de la release cumulées (49 points depuis aujourd’hui)', sameFigures(r, it) && r.date === `${await wd(39)} dans 4 sprints` && it.rest === '19 pts 5 tickets ouverts'
    && it.date === `${await wd(39)} dans 4 sprints` && it.prog.startsWith('0 / 5 tickets terminés'), JSON.stringify([r, it]));
  // Changer de release, retirer
  await pick('#forecast select[data-fcrel="PAY-12"]', r3);
  ok('Changer de release depuis le tableau', (await st()).local['PAY-12'].release === r3 && (await item('PAY-12')).rest.startsWith('19 pts ') && (await rel(r3)).light === 'nodate' && (await rel(r2)).light === 'empty');
  await p.click('#forecast [data-act="rel-del"][data-key="PAY-12"]');
  ok('Retirer : la Feature revient dans la release de son Epic', !(await st()).local['PAY-12'].release && (await item('PAY-1')).rest.startsWith('49 pts ') && (await rel(r3)).light === 'empty');
  await pick(`#forecast select[data-fcadd="${r2}"]`, 'PAY-12');
  const sub = (await p.textContent('#forecast .sub')).replace(/\s+/g, ' ');
  ok('Explication : rattacher ses Epics à une release', sub.includes('Rattachez vos Epics') && sub.length < 300, sub);
  const origin = (await p.textContent('#forecast .fc-origin')).replace(/\s+/g, ' ');
  ok('Explication : héritage, enchaînement des releases, versions Jira à part', origin.includes('suivent') && origin.includes('enchaînent') && origin.includes('fixVersion'), origin);
  ok('Explication : chiffres par Epic / Feature, date seulement une fois les travaux démarrés, releases enchaînées, Epics / Features d’une release indépendantes',
    origin.includes('par Epic / Feature') && origin.includes('Travaux non démarrés') && origin.includes('en cours ou terminée') && origin.includes('même non démarré')
    && origin.includes('Epics / Features sont indépendantes'), origin);

  // 3. Détail du ticket : champ « Release »
  await p.evaluate(() => openDrawer('PAY-13'));
  await pick('.drawer select[data-lrel]', r2);
  ok('Détail d’une Feature : champ Release', (await st()).local['PAY-13'].release === r2 && (await item('PAY-13')).rest.startsWith('19 pts ') && (await item('PAY-13')).date === `${await wd(39)} dans 4 sprints`);
  await p.evaluate(() => openDrawer('PAY-10'));
  const inh = (await p.locator('.drawer select[data-lrel] option').first().textContent()).replace(/\s+/g, ' ');
  ok('Feature sans rattachement propre : release héritée de son Epic indiquée', await p.inputValue('.drawer select[data-lrel]') === '' && inh.includes('PAY-1') && inh.includes('MVP'), inh);
  await p.screenshot({ path: SHOT + '/03-tiroir.png' });
  await p.evaluate(() => openDrawer('PAY-103'));
  const story = (await p.textContent('.drawer')).replace(/\s+/g, ' ');
  ok('Détail d’une story : sa release, et par qui', story.includes('Release : MVP') && story.includes('PAY-1') && await p.locator('.drawer select[data-lrel]').count() === 0);
  await p.click('.drawer header [data-act="close-drawer"]');

  // 4. Frise regroupée par release, menu « Release » sur chaque ligne, barre estimée
  ok('Frise regroupée par release par défaut', (await st()).settings.roadmap.group === 'release');
  await view('roadmap');
  await pick('select[data-rmrel="PAY-14"]', r2);
  ok('Menu « Release » d’une ligne de la frise', (await st()).local['PAY-14'].release === r2);
  const bands = (await p.locator('.tl-left .r.g').allTextContents()).map(x => x.trim());
  ok('Bandeaux dans l’ordre des releases, puis « Sans release » (release sans ligne omise)', bands.length === 3 && bands[0].startsWith('MVP') && bands[1].startsWith('Release 2') && bands[2] === 'Sans release', JSON.stringify(bands));
  const keys = await p.$$eval('.tl-left .r', l => l.map(x => x.classList.contains('g') ? '|' : (x.querySelector('.key') || {}).textContent).filter(Boolean).join(' '));
  ok('Lignes rangées sous leur release, dans l’ordre chronologique (début, puis ordre du backlog)', keys.startsWith('| PAY-1 PAY-10 PAY-11 | PAY-12 PAY-14 PAY-13 | PAY-'), keys);
  const est = await p.evaluate(() => itemDates(iss('PAY-14')));
  ok('Feature sans dates Jira : barre estimée après la release qui précède, indépendamment des autres Features de sa release (30 à 49 points, 12,7 points par sprint de 14 jours)',
    est.est === true && est.s === await iso(33) && est.e === await iso(54), JSON.stringify(est));
  const estBar = p.locator('.bar.est[data-bar="PAY-14"]');
  ok('Barre estimée visible, hachurée, infobulle « estimée »', await estBar.count() === 1 && (await estBar.getAttribute('title')).includes('estimée')
    && (await estBar.evaluate(e => getComputedStyle(e).backgroundImage)).includes('gradient') && await p.locator('.bar.est').count() === 2 && await p.locator('.bar.est[data-bar="PAY-12"]').count() === 1);
  const d10 = await p.evaluate(() => itemDates(iss('PAY-10')));
  ok('Échéance Jira sans début placé : repère à l’échéance, pas de barre estimée (début Jira jamais lu)', d10.pt && d10.ptAt === 'e' && d10.e === '2026-11-30' && !d10.est
    && await p.locator('.bar.pt[data-bar="PAY-10"]').count() === 1, JSON.stringify(d10));
  ok('Plus dans « Sans dates » une fois estimée', await p.locator('[data-act="tl-place"][data-key="PAY-14"]').count() === 0 && await p.locator('[data-act="tl-place"][data-key="PAY-16"]').count() === 1);
  ok('Légende : barre estimée', (await p.textContent('.tl-legend')).includes('Estimée'));

  // Travaux non démarrés : PAY-13 (sa seule story en cours repasse « à faire ») n'a plus de date ; son travail restant
  // ne retarde pas les autres Features de la release : PAY-14 garde ses dates (30 + 19 points)
  const setCat = (keys, cat) => p.evaluate(([keys, cat]) => { keys.forEach(k => { S.issues[k].cat = cat; }); jiraDirty = true; save(); render(); }, [keys, cat]);
  await setCat(['PAY-115'], 'new');
  it = await item('PAY-13');
  ok('Feature non démarrée : « Travaux non démarrés » à la place de la date probable, ni sprints, voyant gris', it.date === 'Travaux non démarrés'
    && it.light === 'notstarted' && it.state === 'Non démarrée' && it.rest === '19 pts 5 tickets ouverts' && it.prog.startsWith('0 / 5 tickets terminés'), JSON.stringify(it));
  it = await item('PAY-14');
  ok('Indépendance : une Feature de la même release, même non démarrée, ne retarde pas les autres (49 points : 4 sprints)', it.date === `${await wd(39)} dans 4 sprints` && it.light === 'nodate', JSON.stringify(it));
  const est2 = await p.evaluate(() => itemDates(iss('PAY-14')));
  ok('Frise : barre estimée de la Feature suivante inchangée (même calcul que le tableau)', est2.est === true && est2.s === await iso(33) && est2.e === await iso(54), JSON.stringify(est2));
  await view('roadmap');
  ok('Frise : barre aux dates Jira d’une Feature non démarrée inchangée', await p.locator('.bar[data-bar="PAY-13"]:not(.est)').count() === 1);
  // PAY-14 non démarrée à son tour : plus de barre estimée, sa ligne reste dans le groupe de sa release
  await setCat(['PAY-120'], 'new');
  it = await item('PAY-14');
  await view('roadmap');
  const ns = p.locator('.tl-canvas .tl-ns[data-ns="PAY-14"]');
  ok('Feature non démarrée sans dates Jira : pas de barre estimée', await p.locator('.bar[data-bar="PAY-14"]').count() === 0 && (await p.evaluate(() => itemDates(iss('PAY-14')))).ns === true
    && it.date === 'Travaux non démarrés', JSON.stringify(it));
  const keys2 = await p.$$eval('.tl-left .r', l => l.map(x => x.classList.contains('g') ? '|' : (x.querySelector('.key') || {}).textContent).filter(Boolean).join(' '));
  ok('Frise : ligne gardée dans son groupe de release, mention « Travaux non démarrés »', await ns.count() === 1 && (await ns.textContent()).trim() === 'Travaux non démarrés'
    && keys2.startsWith('| PAY-1 PAY-10 PAY-11 | PAY-12 PAY-13 PAY-14 |') && await p.locator('[data-act="tl-place"][data-key="PAY-14"]').count() === 0, keys2);
  r = await rel(r2);
  ok('Release dont une Epic / Feature n’a pas démarré : « Travaux non démarrés » à la place de la date probable', r.light === 'notstarted' && r.date === 'Travaux non démarrés'
    && r.state === 'Non démarrée' && (await item('PAY-12')).light === 'nodate', JSON.stringify(r));
  await view('roadmap');
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: SHOT + '/04-non-demarrees-frise.png' });
  // Plus aucune Feature démarrée dans Release 2
  await setCat(['PAY-110'], 'new');
  r = await rel(r2);
  ok('Release dont aucune Epic / Feature n’a démarré : « Travaux non démarrés » à la place de la date probable', r.light === 'notstarted' && r.date === 'Travaux non démarrés'
    && r.state === 'Non démarrée' && r.rest === '' && r.prog === '' && r.bar === '0', JSON.stringify(r));
  await p.locator('#forecast').screenshot({ path: SHOT + '/05-non-demarrees-prevision.png' });
  await setCat(['PAY-110', 'PAY-115', 'PAY-120'], 'indeterminate');
  r = await rel(r2);
  const d56 = await wd(39), indep = await Promise.all(['PAY-12', 'PAY-13', 'PAY-14'].map(item));
  ok('Epics / Features d’une même release indépendantes : chacune part du début de la release (30 + 19 points : 4 sprints)',
    indep.every(x => x.date === `${d56} dans 4 sprints`), JSON.stringify(indep));
  ok('Toutes ses Epics / Features démarrées : date probable de la release à la fin de tout son travail (30 + 3 × 19 = 87 points)', r.date === `${await wd(69)} dans 7 sprints` && r.light === 'nodate', JSON.stringify(r));

  // Epic dont seule une Feature rattachée à part (même release) a démarré : ses propres stories sont à faire, elle n'a
  // donc pas démarré, et sa release non plus
  await pick(`#forecast select[data-fcadd="${mvp}"]`, 'PAY-10');
  const own11 = await p.evaluate(() => Object.values(S.issues).filter(i => i.parent === 'PAY-11' && i.cat !== 'new').map(i => i.key));
  await setCat(own11, 'new');
  it = await item('PAY-1'); r = await rel(mvp);
  ok('Epic à faire, sa Feature rattachée à part en cours : Epic et release « Travaux non démarrés »', own11.length > 0 && it.light === 'notstarted' && it.date === 'Travaux non démarrés'
    && (await item('PAY-10')).light !== 'notstarted' && r.light === 'notstarted' && r.date === 'Travaux non démarrés', JSON.stringify([it, r]));
  const bg = await p.evaluate(() => ['tr.fc-rel', 'tr.fc-sub'].map(t => getComputedStyle(document.querySelector(`#forecast ${t} td`)).backgroundColor));
  ok('Ligne de release d’une autre couleur que ses Epics / Features', bg[0] !== bg[1] && !/rgba\(0, 0, 0, 0\)/.test(bg[0]), JSON.stringify(bg));
  await p.locator(`#forecast tr[data-fc="s:${mvp}"]`).hover();
  const bgHover = await p.evaluate(() => getComputedStyle(document.querySelector('#forecast tr.fc-rel td')).backgroundColor);
  ok('Couleur de la ligne de release gardée au survol', bgHover === bg[0], bgHover);
  await setCat(own11, 'indeterminate');
  await p.click('#forecast [data-act="rel-del"][data-key="PAY-10"]');

  // Date prévue de la release : jalon de la frise et voyant
  await p.fill(`#forecast [data-reldate="${mvp}"]`, await iso(33));
  await p.locator(`#forecast [data-reldate="${mvp}"]`).dispatchEvent('change');
  r = await rel(mvp); it = await item('PAY-1');
  ok('Date prévue saisie : enregistrée sur la release, voyant', (await st()).slices[0].date === await iso(33) && r.light === 'risk' && r.state.includes('À risque'), JSON.stringify(r));
  ok('Epic démarrée : date probable comparée à la date prévue de sa release (3 sprints, 1 jour ouvré après → à risque)', it.light === 'risk' && it.state.includes('À risque')
    && it.date === `${await wd(24)} dans 2 sprints` && it.target.includes('release') && it.target.includes(await day(33))
    && it.target.includes('Échéance à renseigner dans Jira') && await p.locator('#forecast [data-fcitemdate]').count() === 0, JSON.stringify(it));
  await view('roadmap');
  ok('Release datée : jalon sur la frise et date dans son bandeau', await p.locator('.tl-canvas .ms.rel', { hasText: 'MVP' }).count() === 1
    && (await p.locator('.tl-left .r.g').first().textContent()).includes(await day(33)));
  // Nom d'une version Jira : sa date sert de date prévue
  await view('releases');
  await p.click('#forecast [data-act="sm-slices"]');
  await p.fill(`.modal [data-slicename="${r2}"]`, 'R2');
  ok('Gérer les releases : date prévue saisissable', await p.locator(`.modal [data-slicedate="${r2}"]`).count() === 1);
  await p.click('.modal footer .btn');
  r = await rel(r2);
  ok('Release du nom d’une version Jira : date de la version reprise', r.target.includes(await day(50)) && r.target.includes('Jira') && r.light === 'late', JSON.stringify(r));
  // Date prévue d'une Epic / Feature : sa « Date d'échéance » Jira (duedate) ; vide : alerte, et celle de la release
  const setDue = (k, d) => p.evaluate(([k, d]) => { S.issues[k].due = d; jiraDirty = true; save(); render(); }, [k, d]);
  await setDue('PAY-13', '');
  it = await item('PAY-12');
  ok('Feature sans « Date d’échéance » Jira : alerte, date de sa release reprise et comparée', it.light === 'late' && it.target.includes(await day(50)) && it.target.includes('release')
    && it.target.includes('Échéance à renseigner dans Jira'), JSON.stringify(it));
  let box = (await p.textContent('#forecast .fc-nodue-box')).replace(/\s+/g, ' ');
  ok('Encadré d’alerte : Epics / Features ouvertes sans échéance Jira, à renseigner dans Jira', box.includes('sans « Date d’échéance » dans Jira') && box.includes('renseignez-la dans Jira')
    && ['PAY-1', 'PAY-12', 'PAY-13', 'PAY-14'].every(k => box.includes(k)), box);
  await p.click('#forecast .fc-nodue-box [data-act="open"][data-key="PAY-12"]');
  ok('Encadré : un clic ouvre le détail du ticket', (await p.textContent('.drawer h3')).includes('PAY-12'));
  await p.click('.drawer [data-act="close-drawer"]');
  // Échéance renseignée dans Jira (relecture simulée) : elle devient la date prévue, l'alerte disparaît
  await setDue('PAY-12', await iso(80));
  it = await item('PAY-12');
  ok('« Date d’échéance » Jira : date prévue de la Feature, voyant comparé à elle', it.light === 'ahead' && it.target === await day(80) && (await p.getAttribute('#forecast tr[data-fcitem="PAY-12"] td[data-c="target"] span', 'title')).includes('Date d’échéance lue dans Jira')
    && !it.target.includes('release') && !it.target.includes('renseigner'), JSON.stringify(it));
  box = (await p.textContent('#forecast .fc-nodue-box')).replace(/\s+/g, ' ');
  ok('Échéance renseignée : la Feature sort de l’encadré d’alerte', !box.includes('PAY-12') && box.includes('PAY-14'), box);
  ok('Date prévue en lecture seule (pas de saisie dans Prism)', await p.locator('#forecast [data-fcitemdate]').count() === 0 && !('relTarget' in ((await st()).local['PAY-12'] || {})));
  const order = () => p.$$eval(`#forecast tr.fc-sub`, l => l.map(x => x.dataset.fcitem).join(' '));
  ok('Epics / Features rangées par date prévue dans leur release (la plus tardive, échéance Jira, en dernier)', (await order()).endsWith('PAY-13 PAY-14 PAY-12'), await order());
  ok('Date prévue d’une Feature sans effet sur la release', (await rel(r2)).light === 'late' && (await item('PAY-14')).light === 'late');
  await setDue('PAY-12', '');
  ok('Échéance Jira vidée : celle de la release reprise, alerte de retour', (await item('PAY-12')).light === 'late' && (await item('PAY-12')).target.includes('renseigner'));
  ok('Même date prévue : ordre du backlog', (await order()).endsWith('PAY-12 PAY-13 PAY-14'), await order());
  const doneAlert = await p.evaluate(() => { const was = S.issues['PAY-14'].cat; S.issues['PAY-14'].cat = 'done'; S.issues['PAY-14'].due = ''; invalidateModel(); const h = forecastHTML(); S.issues['PAY-14'].cat = was; invalidateModel(); return h; });
  ok('Feature terminée sans échéance : pas d’alerte', !/fc-nodue-box[^]*PAY-14/.test(doneAlert.split('<table')[0]));
  await view('roadmap');
  ok('Jalon de la release R2 à la date de la version', await p.locator('.tl-canvas .ms.rel', { hasText: 'R2' }).count() === 1);
  await p.locator('details.rm-menu[data-menu="ms"] > summary').click(); await p.click('[data-act="ms-versions"]');
  ok('« Versions Jira → jalons » : pas de doublon de la release R2', !(await st()).milestones.some(m => m.label === 'R2') && (await st()).milestones.some(m => m.label === 'R1'));
  await p.click('[data-act="ms-new"]');
  await p.fill('#ms-date', await iso(40)); await p.fill('#ms-label', 'Release 3');
  await p.click('.modal button:has-text("Enregistrer")');
  ok('« + Jalon » au nom d’une release : date de la release, pas de doublon', (await st()).slices[2].date === await iso(40) && !(await st()).milestones.some(m => m.label === 'Release 3'));
  await p.locator('.tl-canvas .ms.rel', { hasText: 'MVP' }).click();
  ok('Clic sur le jalon d’une release : sa fenêtre', (await p.textContent('.modal header')).includes('MVP') && await p.inputValue('.modal #rel-date') === await iso(33));
  await p.locator('.modal footer button', { hasText: 'Annuler' }).click();
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: SHOT + '/01-roadmap-releases.png' });
  await view('releases');
  await p.locator('#forecast').screenshot({ path: SHOT + '/02-prevision.png' });
  await tab('home');
  ok('Accueil : les releases datées dans les prochains jalons', (await p.textContent('#home-milestones')).includes('MVP'));

  // 5. Reprise des données anciennes : jalon du même nom qu'une tranche, date saisie dans l'ancienne prévision
  await p.evaluate(async ([d1, d2, d3, v2]) => {
    const st = clone(Object.assign({}, S)); delete st.issues; delete st.order; delete st.relMigrated;
    st.slices = st.slices.map(s => ({ id: s.id, name: s.name }));
    st.slices[1].name = 'Release 2';
    st.milestones = [{ id: 'm1', label: 'MVP', date: d1, kind: 'Release' }, { id: 'm2', label: 'Démo client', date: d2, kind: 'Démo' },
      { id: 'm3', label: 'R1', date: v2, kind: 'Release', fromVersion: 'R1' }];
    st.settings.forecast.targets = { ['s:' + st.slices[2].id]: d3, 'v:R3': d3 };
    st.settings.roadmap.group = 'parent';
    st.local['PAY-12'] = Object.assign({}, st.local['PAY-12'], { relTarget: d3 });   // ancienne date prévue saisie dans Prism
    await DB.put('state', 'main', st);
  }, [await iso(20), await iso(25), await iso(60), await iso(10)]);
  await p.reload(); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on');
  let s = await st();
  ok('Reprise : la date du jalon de même nom devient celle de la release', s.slices[0].date === await iso(20) && s.slices[2].date === await iso(60) && s.slices[1].date === '', JSON.stringify(s.slices));
  ok('Reprise : jalon absorbé, les autres jalons restent', s.milestones.map(m => m.label).join() === 'Démo client,R1', JSON.stringify(s.milestones));
  ok('Reprise : dates de l’ancienne prévision rangées, celles des versions gardées', !Object.keys(s.settings.forecast.targets).some(k => k.startsWith('s:')) && s.settings.forecast.targets['v:R3'] === await iso(60));
  ok('Reprise : frise regroupée par release, rattachements conservés', s.settings.roadmap.group === 'release' && s.relMigrated === true && s.local['PAY-1'].release === mvp);
  ok('Reprise : ancienne date prévue saisie sur une Feature abandonnée (l’échéance Jira compte)', !('relTarget' in (s.local['PAY-12'] || {})), JSON.stringify(s.local['PAY-12']));
  await tab('roadmap');
  ok('Reprise : un seul jalon MVP sur la frise', await p.locator('.tl-canvas .ms', { hasText: 'MVP' }).count() === 1);
  await p.reload(); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on');
  ok('Reprise sans effet au rechargement suivant', JSON.stringify((await st()).slices) === JSON.stringify(s.slices) && (await st()).milestones.length === 2);

  // 6. Jira Scrum : Epic → Story (pas de Feature) ; une Epic rattachée apporte ses stories
  await mock('scrum');
  await p.evaluate(() => jiraSync()); await p.waitForFunction(() => !jiraBusy && S.order.length === 42, null, { timeout: 15000 });
  await tab('releases');
  r = await rel(mvp); it = await item('PAY-1');
  ok('Scrum : l’Epic rattachée apporte ses stories', r.rest === '' && r.bar === '20' && it.rest.startsWith('49 pts 12 tickets ouverts') && it.prog.startsWith('3 / 15 tickets terminés') && it.date === `${await wd(39)} dans 4 sprints`, JSON.stringify([r, it]));
  const label = (await p.locator(`#forecast select[data-fcadd="${r3}"] option`).first().textContent()).trim();
  ok('Scrum : libellé du niveau au-dessus des stories (« Epic »)', label === '+ Ajouter une Epic' && await p.locator(`#forecast select[data-fcadd="${r3}"] optgroup`).count() === 1, label);
  await pick(`#forecast select[data-fcadd="${r3}"]`, 'PAY-2');
  ok('Scrum : rattacher une autre Epic', (await item('PAY-2')).rest.startsWith('38 pts 10 tickets ouverts') && (await item('PAY-2')).prog.startsWith('0 / 10 tickets terminés'));
  const sEst = await p.evaluate(() => itemDates(iss('PAY-2')));
  ok('Scrum : Epic sans dates Jira estimée', sEst.est === true && /^\d{4}-\d{2}-\d{2}$/.test(sEst.s), JSON.stringify(sEst));
  await setCat(['PAY-115', 'PAY-120'], 'new');
  it = await item('PAY-2');
  const r3ns = (await rel(r3)).light === 'notstarted';
  await view('roadmap');
  ok('Scrum : Epic non démarrée, « Travaux non démarrés » et pas de barre estimée', it.date === 'Travaux non démarrés' && it.light === 'notstarted' && r3ns
    && (await p.evaluate(() => itemDates(iss('PAY-2')))).ns === true && await p.locator('.bar[data-bar="PAY-2"]').count() === 0 && await p.locator('.tl-ns[data-ns="PAY-2"]').count() === 1, JSON.stringify(it));
  // Nom de release échappé
  await p.evaluate(() => { S.slices[0].name = '<b>MVP</b>'; save(); render(); });
  await view('releases');
  ok('Nom de release échappé', (await p.innerHTML('#forecast')).includes('&lt;b&gt;MVP&lt;/b&gt;') && await p.locator('#view b:text-is("MVP")').count() === 0);

  // 7. Lecture seule
  const log = (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf');
  ok('Aucune écriture vers Jira', log.length > 0 && log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
