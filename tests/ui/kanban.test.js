// Équipe Kanban : mode détecté à la lecture de Jira (type du board du projet, sinon tickets sans sprint), sprint planning
// masqué, menu « Flux » (Suivi du flux, Revue de période), « Prêt à tirer », Accueil, prévision en tickets, Pilotage,
// réglages des périodes, onglet Jira. Vocabulaire : aucun « sprint » dans le texte visible, les info-bulles, les libellés
// accessibles et les textes indicatifs, onglet par onglet, aide par aide (contenu des tickets Jira exclu). L'équipe Scrum
// n'est pas changée (retour au board Scrum). Variante « kanban » du faux serveur. Lecture seule : aucune écriture vers Jira.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/kanban', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const variant = v => fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: v }), headers: { 'Content-Type': 'application/json' } });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await variant('kanban');
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  const confirm = () => p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ');
  const sync = async () => { await p.evaluate(() => jiraSync()); await p.waitForFunction(() => !jiraBusy, null, { timeout: 15000 }); };

  // 1. Connexion, champs et lecture : board Kanban → mode Kanban
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  await p.waitForFunction(() => Object.values(S.issues).some(i => Array.isArray(i.hist) && i.hist.length), null, { timeout: 15000 });
  const board = (await readLog()).filter(l => l.p.startsWith('/jira/rest/agile/1.0/board'));
  ok('Board du projet lu (GET)', board.length >= 1 && board.every(l => l.m === 'GET'), JSON.stringify(board));
  ok('Mode détecté : Kanban, d’après le board', await p.evaluate(() => S.jmode.mode === 'kanban' && S.jmode.from === 'board' && isKanban()));
  ok('Onglet Jira : mode affiché, pas de champ « Sprint »', (await txt('#jira-mode')).includes('Kanban') && await p.locator('[data-jfield="sprint"]').count() === 0, await txt('#jira-mode'));
  ok('Mode propre au poste : hors synchronisation', await p.evaluate(() => SYNC_SKIP.includes('jmode')));

  // 2. Menu : « Flux », planning masqué, onglets renommés
  const grp = 'nav.tabs .tab-group[data-group="sprint"]';
  ok('Menu « Flux »', (await txt(grp + ' .tab-group-btn')).trim().startsWith('Flux'), await txt(grp + ' .tab-group-btn'));
  ok('Sprint planning masqué', await p.locator(grp + ' [data-tab="planning"]').isHidden());
  ok('« Suivi du flux » et « Revue de période »', (await p.textContent(grp + ' [data-tab="suivi"]')).trim() === 'Suivi du flux' && (await p.textContent(grp + ' [data-tab="review"]')).trim() === 'Revue de période');
  await p.evaluate(() => go('planning'));
  ok('Le planning ouvre le suivi du flux', await p.evaluate(() => tab === 'suivi') && await p.locator('#flux').count() === 1);

  // 3. Suivi du flux
  await tab('suivi'); await p.waitForSelector('#flux');
  ok('Période en cours, tuiles', (await txt('#flux')).includes('Période du') && await p.locator('#kb-tiles .tile').count() >= 3, await txt('#kb-tiles'));
  ok('Débit par semaine : graphique et tableau de 8 semaines', await p.locator('#kb-thru svg.kb-svg').count() === 1 && await p.locator('#kb-th-table tbody tr').count() === 8);
  const recent = await p.evaluate(() => {   // espace récent : la fenêtre du débit commence au premier ticket, pas 8 semaines plus tôt
    const first = Object.values(S.issues).flatMap(i => [i.created, i.resolved]).filter(isDate).sort()[0];
    const t1 = kbThroughput(KB_THRU_WEEKS, addDays(first, 1)), t3 = kbThroughput(KB_THRU_WEEKS, addDays(first, 15)), full = kbThroughput();
    return { w1: t1.weeks.length, avg1: t1.avg === t1.total, w3: t3.weeks.length, avg3: Math.abs(t3.avg - t3.total / 3) < 1e-9, full: full.weeks.length };
  });
  ok('Débit d’un espace récent : calculé sur les semaines réelles (1 au moins)', recent.w1 === 1 && recent.avg1 && recent.w3 === 3 && recent.avg3 && recent.full === 8, JSON.stringify(recent));
  ok('Flux cumulé dessiné', await p.locator('#kb-cfd svg.kb-svg').count() === 1);
  const cfd = await p.evaluate(() => {   // espace récent : le graphique commence au premier ticket, pas 8 semaines plus tôt
    const first = Object.values(S.issues).flatMap(i => [i.created, i.resolved]).filter(isDate).sort()[0];
    let start = first; while (!isWorkDay(start)) start = addDays(start, 1);
    const later = addDays(first, 100), young = kbCfd(KB_THRU_WEEKS, addDays(first, 15)), full = kbCfd(KB_THRU_WEEKS, later);
    return { start, young: young.rows[0].d, yr: young.recent, full: full.rows[0].d, fr: full.recent, window: addDays(kbMonday(later), -7 * KB_THRU_WEEKS) };
  });
  ok('Flux cumulé d’un espace récent : commence au premier ticket', cfd.young === cfd.start && cfd.yr === true && cfd.full >= cfd.window && cfd.fr === false, JSON.stringify(cfd));
  const sw = await p.$$eval('#kb-cfd .bd-legend .kb-sw', l => l.map(e => getComputedStyle(e).backgroundColor));
  ok('Flux cumulé : trois couleurs visibles et distinctes en légende', sw.length === 3 && !sw.includes('rgba(0, 0, 0, 0)') && new Set(sw).size === 3, JSON.stringify(sw));
  const read = await txt('#kb-cfd-read');
  ok('Flux cumulé : mode de lecture sous le graphique', ['Comment lire', 'épaisseur', 'En cours', 'Terminés'].every(s => read.includes(s)) && !/sprint/i.test(read), read);
  const age = await txt('#kb-age');
  ok('Tickets en cours : PAY-105 vieillit', age.includes('PAY-105') && await p.locator('#kb-age .kb-old').count() >= 1, age.slice(0, 300));
  await p.screenshot({ path: SHOT + '/01-suivi-flux.png', fullPage: true });

  // 4. Réglages : périodes et limite de travail en cours
  await tab('settings'); await p.click('#cfg-nav [data-to="kb-settings"]');
  ok('Réglages Kanban à la place des sprints', await p.locator('#kb-settings').count() === 1 && await p.locator('#kb-weeks').count() === 1);
  await p.click('#cfg-nav [data-to="kb-settings"]'); await p.fill('#kb-wip', '1'); await p.locator('#kb-wip').dispatchEvent('change');
  ok('Limite enregistrée', await p.evaluate(() => S.settings.kanban.wip === 1));
  await p.fill('#kb-start', '2026-01-06'); await p.locator('#kb-start').dispatchEvent('change');
  ok('Premier jour qui n’est pas un lundi refusé', await p.evaluate(() => S.settings.kanban.start === ''));
  await tab('suivi'); await p.waitForSelector('#flux');
  ok('Limite dépassée : alerte', (await txt('#kb-wip-alert')).includes('limite de 1'), await txt('#kb-wip-alert'));

  // 5. Revue de période : pas de verdict, retours, validation
  await tab('review'); await p.waitForSelector('#review');
  ok('Revue de la période en cours, sans verdict ni présentation', (await p.inputValue('#rv-sprint')).startsWith('Période du')
    && await p.locator('[data-act="rv-verdict"], [data-act="sea-start"]').count() === 0);
  await p.fill('#rv-fb-text', 'Les clients veulent un reçu'); await p.click('[data-act="rv-fb-add"]');
  ok('Retour ajouté', await p.locator('#rv-feedback [data-fb]').count() === 1);
  await p.click('[data-act="rv-validate"]'); await p.waitForSelector('.modal-back');
  const conf = await txt('.modal-back');
  ok('Validation sans verdict : confirmation', !/sprint/i.test(conf) && conf.includes('période'), conf.slice(0, 200));
  await confirm(); await p.waitForTimeout(300);
  ok('Séance validée : figée', await p.evaluate(() => rvLocked(rvOf(rvCur().name))) && await p.locator('#rv-fb-text').count() === 0);
  await p.screenshot({ path: SHOT + '/02-revue.png', fullPage: true });

  // 5 bis. Revues de période gardées quand la durée ou le premier jour change (jour figé : mercredi 4 nov. 2026)
  const rvNames = () => p.evaluate(() => S.scrum.reviews.map(r => r.sprint + '|' + (r.from || '') + '|' + (r.to || '')).sort().join(' ; '));
  const cur0 = await p.evaluate(() => { const r = rvOf(kbCur().name); return r && [r.from, r.to].join(); });
  ok('Revue de période : ses dates sont gardées', cur0 === '2026-11-02,2026-11-13', cur0);
  await p.evaluate(() => { const r = rvEnsure(kbPeriods()[1].name); r.note = 'Ancienne revue de la période précédente'; save(); });
  const mig = await p.evaluate(() => scrumClean({ reviews: [{ sprint: 'Période du 3 nov. au 14 nov. 2025' }, { sprint: 'Période du 29 déc. au 9 janv. 2026' }, { sprint: 'Sprint 12' }] }).reviews.map(r => [r.sprint, r.from, r.to].join()));
  ok('Migration : dates déduites du nom d’une ancienne revue de période, rien pour une sprint review', mig.join(' ; ') === 'Période du 3 nov. au 14 nov. 2025,2025-11-03,2025-11-14 ; Période du 29 déc. au 9 janv. 2026,2025-12-29,2026-01-09 ; Sprint 12,,', mig.join(' ; '));
  await tab('settings'); await p.click('#cfg-nav [data-to="kb-settings"]');
  ok('Réglages : le texte annonce le rattachement des revues', /rattachée à la nouvelle période/.test(await txt('#kb-settings')) && !/sprint/i.test(await txt('#kb-settings')));
  await p.click('#cfg-nav [data-to="kb-settings"]'); await p.fill('#kb-start', '2026-11-09'); await p.locator('#kb-start').dispatchEvent('change'); await p.waitForTimeout(200);
  ok('Premier jour dans le futur refusé, avec une explication', await p.evaluate(() => S.settings.kanban.start === '') && /pas dans le futur/.test(await txt('#toast')));
  ok('Premier jour futur écarté au chargement', await p.evaluate(() => kbClean({ weeks: 2, start: '2026-11-09' }).start === '' && kbClean({ weeks: 2, start: '2026-10-19' }).start === '2026-10-19'));
  ok('Chargement : premier jour futur écarté, ses revues suivent les nouvelles périodes', await p.evaluate(() => {
    const s0 = S.scrum; S.scrum = { plans: [], reviews: [{ sprint: 'Période du 9 nov. au 20 nov. 2026', from: '2026-11-09', to: '2026-11-20', feedback: [] }] };
    const k = kbLoad({ weeks: 2, start: '2026-11-09', wip: 0 }), n = S.scrum.reviews[0].sprint; S.scrum = s0; return k.start === '' && n === 'Période du 2 nov. au 13 nov. 2026';
  }));
  const before = await rvNames();
  await p.fill('#kb-start', '2026-10-19'); await p.locator('#kb-start').dispatchEvent('change'); await p.waitForTimeout(200);
  ok('Premier jour changé sans effet sur les revues : pas de confirmation', await p.locator('.modal-back').count() === 0 && await p.evaluate(() => S.settings.kanban.start === '2026-10-19') && await rvNames() === before, await rvNames());
  await p.selectOption('#kb-weeks', '4'); await p.waitForSelector('.modal-back');
  const cf = await txt('.modal-back');
  ok('Durée changée : confirmation avec le nombre de revues concernées', cf.includes('1 revue sera rattachée') && cf.includes('1 revue passera dans « Revues d’anciennes périodes »') && !/sprint/i.test(cf), cf.slice(0, 300));
  await p.locator('.modal-back button', { hasText: 'Annuler' }).last().click(); await p.waitForTimeout(200);
  ok('Confirmation annulée : rien ne change', await p.evaluate(() => S.settings.kanban.weeks === 2) && await p.inputValue('#kb-weeks') === '2' && await rvNames() === before);
  await p.selectOption('#kb-weeks', '4'); await p.waitForSelector('.modal-back'); await confirm(); await p.waitForTimeout(300);
  const relinked = await p.evaluate(() => { const c = kbCur(), r = rvOf(c.name); return { c: c.name, fb: r && r.feedback.length, locked: rvLocked(r), old: kbOldReviews().map(x => x.note) }; });
  ok('Revue validée rattachée à la nouvelle période qui contient son premier jour, toujours validée', relinked.c === 'Période du 19 oct. au 13 nov. 2026' && relinked.fb === 1 && relinked.locked, JSON.stringify(relinked));
  ok('Deux revues dans la même période : l’autre est gardée dans les anciennes périodes', relinked.old.join() === 'Ancienne revue de la période précédente', JSON.stringify(relinked));
  ok('Export de la revue rattachée : retours retrouvés', await p.evaluate(() => kbRvExport(rvModel(rvCur())).text.includes('Les clients veulent un reçu')));
  await tab('review'); await p.waitForSelector('#review');
  const old = await txt('#kb-rv-old');
  ok('« Revues d’anciennes périodes » : replié, dates réelles, lecture seule', await p.evaluate(() => !$('#kb-rv-old').open) && old.includes('Du 19/10/2026 au 30/10/2026') && old.includes('Ancienne revue de la période précédente')
    && await p.locator('#kb-rv-old input, #kb-rv-old textarea, #kb-rv-old button').count() === 0 && !/sprint/i.test(old), old.slice(0, 300));
  await tab('settings'); await p.click('#cfg-nav [data-to="kb-settings"]');
  await p.click('#cfg-nav [data-to="kb-settings"]'); await p.selectOption('#kb-weeks', '2'); await p.waitForSelector('.modal-back');
  ok('Retour à 2 semaines : les deux revues retrouvent leur période', (await txt('.modal-back')).includes('2 revues seront rattachées'), await txt('.modal-back'));
  await confirm(); await p.waitForTimeout(300);
  ok('Retour à 2 semaines : chaque revue à sa période, plus d’anciennes périodes', await rvNames() === before && await p.evaluate(() => !kbOldReviews().length), await rvNames());
  await p.evaluate(() => { S.settings.kanban.start = ''; save(); });

  // 6. Prêt à tirer et Accueil
  await p.evaluate(() => openSprint()); await p.waitForSelector('#sprint #kb-ready');
  ok('« Prêt à tirer » : haut du backlog et Definition of Ready', (await txt('#sprint')).includes('Prêt à tirer') && (await txt('#kb-ready')).includes('en haut du backlog'));
  await p.click('#sprint [data-act="close-drawer"]');
  await tab('home'); await p.waitForSelector('.home-board, #home-board');
  const home = await txt('main');
  ok('Accueil : période en cours et prêt à tirer', home.includes('Période en cours') && home.includes('Prêt à tirer'), home.slice(0, 300));
  ok('Catalogue de l’Accueil sans « Engagé contre livré »', await p.evaluate(() => !homeCatalog().some(w => w.id === 'met:commit-done')));

  // 7. Prévision en tickets, Pilotage
  await tab('releases'); await p.waitForSelector('main');
  ok('Prévision au débit (tickets par semaine)', await p.evaluate(() => fcVelocity().src === 'flow' && fcCount([{ cat: 'new', sp: 8 }]).left === 1));
  await tab('pilot'); await p.waitForSelector('#pilot');
  await p.evaluate(() => metSegSet('team'));
  const pil = await txt('#pilot');
  ok('Pilotage : débit et stabilité par semaine, pas d’engagement', pil.includes('Débit par semaine') && pil.includes('Stabilité du débit') && !pil.includes('Engagé contre livré'), pil.slice(0, 300));

  // 8. Rappel de revue : la période qui finit
  const rv = await p.evaluate(() => TD_RULES.find(r => r.id === 'review').test({ t: kbCur().end, r: sprintReport() }));
  ok('Rappel « Préparer la revue de la période »', !!rv && rv.text.startsWith('Préparer la revue de la période du') && !/sprint/i.test(rv.text + rv.sub), JSON.stringify(rv));

  // 9. Vocabulaire : aucun « sprint » visible, onglet par onglet, aide par aide (contenu Jira exclu)
  const scan = where => p.evaluate(w => {
    const jiraTxt = new Set(); document.querySelectorAll('select[data-jfield] option').forEach(o => jiraTxt.add(o.textContent)); Object.values(S.issues).forEach(i => { [i.summary, i.status, i.type].forEach(x => x && jiraTxt.add(String(x))); });
    const strip = s => { let t = s; jiraTxt.forEach(x => { if (x.length > 3) t = t.split(x).join(' '); }); return t; };
    const out = [], re = /sprint/i;
    const vis = el => el.checkVisibility ? el.checkVisibility() : !!el.offsetParent;
    const roots = [document.querySelector('header'), document.querySelector('nav.tabs'), document.querySelector('main'), document.getElementById('drawer-root'), document.getElementById('modal-root')].filter(Boolean);
    roots.forEach(r => {
      const t = strip(r.innerText || ''); let m; const g = /sprint/gi;
      while ((m = g.exec(t))) out.push(`${w} · texte : …${t.slice(Math.max(0, m.index - 50), m.index + 40).replace(/\s+/g, ' ')}…`);
      r.querySelectorAll('[title], [aria-label], [placeholder]').forEach(el => {
        if (!vis(el) || el.closest('select[data-jfield]')) return;
        ['title', 'aria-label', 'placeholder'].forEach(a => { const v = el.getAttribute(a); if (v && re.test(strip(v))) out.push(`${w} · ${a} : ${v}`); });
      });
    });
    // Aides : toutes les sections, même celles qui ne sont pas affichées
    document.querySelectorAll('#modal-root .disc-help-root').forEach(r => { const t = strip(r.textContent); if (re.test(t)) { const i = t.search(re); out.push(`${w} · aide : …${t.slice(Math.max(0, i - 60), i + 40)}…`); } });
    return out;
  }, where);
  // 8 bis. Équipe passée de Scrum à Kanban : les anciens sprints restent dans les tickets (gardés pour un retour en Scrum),
  // sans jamais être affichés, et la vélocité des sprints n'est pas lue (le débit la remplace)
  const nVel = async () => (await readLog()).filter(l => l.p.startsWith('/jira/rest/agile/1.0/sprint/')).length;
  await variant('kanban-historique'); await sync();
  ok('Historique des sprints gardé dans les tickets', await p.evaluate(() => isKanban() && iss('PAY-105').sprints.length === 3 && iss('PAY-106').sprint === 'Sprint 12'),
    await p.evaluate(() => JSON.stringify([iss('PAY-105').sprints, iss('PAY-106').sprint])));
  ok('Kanban : aucune lecture de la vélocité des sprints', await nVel() === 0, String(await nVel()));
  ok('Kanban : un changement de sprint seul ne compte pas dans « Changements »', await p.evaluate(() => S.changes && S.changes.changed.some(x => x.key === 'PAY-106') && chgCount(S.changes) === 0),
    await p.evaluate(() => JSON.stringify(S.changes)));
  await tab('wsjf'); await p.waitForTimeout(150);
  ok('Liste WSJF : pas de pastille « reporté »', await p.locator('main .chip.carried').count() === 0);
  await p.evaluate(() => openDrawer('PAY-105')); await p.waitForTimeout(100);
  const dr = await txt('.drawer');
  ok('Tiroir : ni ligne « Sprints » ni pastille « reporté »', !/sprint/i.test(dr) && await p.locator('.drawer .chip.carried').count() === 0, dr.slice(0, 300));
  await p.evaluate(() => closeDrawer());
  await p.evaluate(() => { refNew(); discNew(); itwNew(); });   // une séance de refinement, une fiche, un entretien : leurs formulaires sont lus aussi
  const found = [];
  const tabs = await p.$$eval('nav.tabs button[data-tab]', l => l.filter(x => !x.hidden).map(x => x.dataset.tab));
  for (const t of tabs) {
    await p.evaluate(x => { closeDrawer && closeDrawer(); go(x); }, t); await p.waitForTimeout(150);
    found.push(...await scan('onglet ' + t));
    const helps = await p.$$('main .disc-help-btn');
    for (let k = 0; k < helps.length; k++) {
      const h = (await p.$$('main .disc-help-btn'))[k]; if (!h || !(await h.isVisible())) continue;
      await h.click(); await p.waitForTimeout(100);
      found.push(...await scan(`aide ${k + 1} de l’onglet ${t}`));
      await p.keyboard.press('Escape'); await p.waitForTimeout(50);
    }
  }
  await p.evaluate(() => go('teams')); await p.waitForSelector('#team-cards');   // page « Équipes », hors bandeau
  found.push(...await scan('page Équipes'));
  for (const [n, f] of [['prêt à tirer', 'openSprint'], ['santé', 'openHealth'], ['changements', 'openChanges']]) {
    await p.evaluate(x => window[x](), f); await p.waitForTimeout(150);
    found.push(...await scan('panneau ' + n)); await p.evaluate(() => closeDrawer());
  }
  for (const k of ['PAY-105', 'PAY-106']) {   // tickets aux anciens sprints
    await p.evaluate(x => openDrawer(x), k); await p.waitForTimeout(100);
    found.push(...await scan('tiroir ' + k)); await p.evaluate(() => closeDrawer());
  }
  // Confirmation de l'effacement des données (fermée sans confirmer)
  await tab('settings'); await p.click('#cfg-nav [data-to="set-donnees"]'); await p.click('[data-act="wipe"]'); await p.waitForSelector('.modal-back');
  found.push(...await scan('confirmation de l’effacement'));
  await p.locator('.modal-back button', { hasText: 'Annuler' }).last().click();
  // Synchronisation entre postes : différences entre deux états (préparations et revues comprises)
  found.push(...(await p.evaluate(() => pcDiff({ scrum: { plans: [{ sprint: 'P1' }], reviews: [{ sprint: 'P1' }] } }, { scrum: { plans: [], reviews: [] } })))
    .filter(t => /sprint/i.test(t)).map(t => 'synchronisation entre postes : ' + t));
  // Onglet Jira : la liste des champs (regroupement « Équipe ») ne propose pas le champ Sprint
  await tab('jira'); await p.waitForTimeout(100);
  found.push(...(await p.$$eval('select[data-jfield] option', l => l.map(o => o.textContent).filter(t => /sprint/i.test(t)).map(t => 'onglet Jira, champ proposé : ' + t))));
  await p.evaluate(() => aboutPrism()); await p.waitForTimeout(100);
  found.push(...(await p.evaluate(() => [...document.querySelectorAll('#modal-root details')].map(d => d.textContent).filter(t => /sprint/i.test(t)).map(t => 'À propos : ' + t.slice(0, 80)))));
  await p.keyboard.press('Escape');
  // Textes calculés : catalogue de l'Accueil, préréglages, indicateurs, recherche, rappels
  found.push(...await p.evaluate(() => {
    const l = [];
    homeCatalog().forEach(w => { if (/sprint/i.test(w.label + ' ' + w.desc)) l.push('Accueil, composant ' + w.id + ' : ' + w.label + ' / ' + w.desc); });
    HOME_PRESETS.forEach(x => { if (/sprint/i.test(x.label + ' ' + x.desc)) l.push('Accueil, préréglage ' + x.id + ' : ' + x.label + ' / ' + x.desc); });
    metCalcOn().forEach(m => { if (/sprint/i.test(m.label + ' ' + m.question)) l.push('Indicateur ' + m.id + ' : ' + m.label); });
    metCards('team').concat(metCards('tech'), metCards('predict'), metCards('value')).forEach(c => { const s = c.res ? c.res.value + ' ' + c.res.sub + ' ' + (c.res.sub2 || '') : c.why || ''; if (/sprint/i.test(s)) l.push('Carte ' + c.id + ' : ' + s); });
    return l;
  }));
  await p.evaluate(() => palOpen()); await p.waitForTimeout(150);
  await p.keyboard.type('sprint'); await p.waitForTimeout(150);
  found.push(...await scan('recherche « sprint »'));
  await p.keyboard.press('Escape');
  ok('Aucun « sprint » dans l’interface Kanban', !found.length, `${found.length} : ${found.slice(0, 25).join(' | ')}`);
  await p.screenshot({ path: SHOT + '/03-accueil.png', fullPage: true });

  // 10. Retour au board Scrum : l'équipe Scrum n'est pas changée
  const vel0 = await nVel();
  await variant('prevision'); await sync();
  ok('Board Scrum : mode Scrum', await p.evaluate(() => S.jmode.mode === 'scrum' && !isKanban()));
  ok('Scrum : vélocité des sprints lue à nouveau (GET)', await nVel() > vel0, `${vel0} → ${await nVel()}`);
  await p.evaluate(() => openDrawer('PAY-102')); await p.waitForTimeout(100);
  ok('Scrum : ligne « Sprints » du tiroir', (await txt('.drawer')).includes('Sprints'), (await txt('.drawer')).slice(0, 300));
  await p.evaluate(() => closeDrawer());
  ok('Menu « Sprint », planning visible', (await txt(grp + ' .tab-group-btn')).trim().startsWith('Sprint') && await p.locator(grp + ' [data-tab="planning"]').isVisible() === false
    && await p.evaluate(() => !document.querySelector('nav.tabs [data-tab="planning"]').hidden));
  ok('« Suivi du sprint » et « Sprint review »', (await p.textContent(grp + ' [data-tab="suivi"]')).trim() === 'Suivi du sprint' && (await p.textContent(grp + ' [data-tab="review"]')).trim() === 'Sprint review');
  await tab('pilot'); await p.waitForSelector('#pilot'); await p.evaluate(() => metSegSet('team'));
  ok('Pilotage Scrum : débit par sprint et engagé contre livré', (await txt('#pilot')).includes('Débit par sprint') && (await txt('#pilot')).includes('Engagé contre livré'));

  // 11. Sans board lisible : tickets sans sprint (champ Sprint associé) → Kanban, d'après les tickets
  await variant('kanban-sans-board'); await sync();
  ok('Sans board : Kanban d’après les tickets', await p.evaluate(() => S.jmode.mode === 'kanban' && S.jmode.from === 'sprints'));
  await variant('scrum-sans-board'); await sync();
  ok('Sans board, tickets dans des sprints : Scrum', await p.evaluate(() => S.jmode.mode === 'scrum' && S.jmode.from === 'sprints'));

  // 12. Lecture seule
  const log = (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint');
  ok('Aucune écriture vers Jira', log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
