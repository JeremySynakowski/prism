// Accueil personnalisable : composants, ordre, taille, ajout et retrait, indicateurs de Pilotage et indicateurs saisis, rétablissement,
// forme contrôlée au chargement (homeClean), persistance, clavier et glisser-déposer. Sans personnalisation l'Accueil reste celui d'origine.
// Lecture seule : aucune requête vers Jira.
const { chromium } = require('playwright');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  await p.goto(URL0); await p.waitForSelector('nav.tabs');
  const world = fn => p.evaluate(fn);
  const layout = () => p.evaluate(() => S.home.layout && S.home.layout.map(e => e.id));
  const geo = id => p.evaluate(id => { const e = S.home.layout && S.home.layout.find(x => x.id === id); return e ? [e.x, e.y, e.w, e.h].join() : null; }, id);
  const overlaps = () => p.evaluate(() => { const l = S.home.layout || []; return l.some((a, i) => l.some((b, j) => i < j && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)); });
    const live = async () => { await p.waitForTimeout(150); return (await p.textContent('#home-live')).trim(); };
  const seed = async (home, items) => {
    await p.evaluate(({ home, items }) => {
      loadState({ version: 2, home });
      const mk = (k, s, t, cat, sp) => { S.issues[k] = { key: k, summary: s, type: t, level: t === 'Epic' ? 1 : 0, subtask: false, cat, status: cat === 'done' ? 'Terminé' : 'À faire', parent: '', created: '2026-10-01', sp }; S.order.push(k); };
      mk('PAY-1', 'Payer avec son mobile', 'Epic', 'new'); mk('PAY-2', 'Saisir la carte', 'Story', 'new', 3); mk('PAY-3', 'Valider le paiement', 'Story', 'done', 2);
      if (items) S.metrics.items = items;
      tab = 'home'; HOME_UI.edit = false; HOME_UI.add = false; HOME_UI.q = ''; render();
    }, { home, items });
  };
  const item = o => ({ id: 'ad', name: 'Adoption mobile', persp: 'value', unit: '%', dir: 'up', question: 'Les clients utilisent-ils la fonction ?', target: 60, threshold: 30,
    scope: { type: 'product', key: '' }, impact: false, readings: [{ date: '2026-09-05', value: 35, note: '' }, { date: '2026-10-05', value: 40, note: '' }], archived: false, created: '2026-09-01', ...o });
  const confirmOk = async () => { await p.waitForSelector('#modal-root .modal-back'); await p.click('#modal-root .btn.primary'); };

  // 1. Sans personnalisation : l'Accueil d'origine
  await world(() => { loadState({ version: 2 }); tab = 'home'; render(); });
  ok('Sans backlog ni personnalisation : invitation à lire Jira puis la Discovery, comme avant', await p.locator('#view .panel .needjira, #view .panel:has-text("Jira")').count() >= 1 && await p.locator('#home-discovery').count() === 1
    && await p.locator('.home-board').count() === 0 && await p.locator('.home-head #home-todo').count() === 1);
  ok('Bouton « Personnaliser l’Accueil » hors du bandeau de salutation', await p.locator('#hw-edit').count() === 1 && await p.locator('.home-head #hw-edit').count() === 0);
  await seed(null);
  ok('Disposition par défaut : layout null, À faire dans le bandeau', await world(() => S.home.layout === null) && await p.locator('.home-head .home-hi #home-day ~ #home-todo').count() === 1);
  ok('Rangée des 5 tuiles dans l’ordre d’origine', JSON.stringify(await p.$$eval('.home-board > .hc > .home-kpi', l => l.map(x => x.id))) === '["kpi-backlog","kpi-sprint","kpi-health","kpi-next","kpi-discovery"]');
  ok('Grille des cartes dans l’ordre d’origine', JSON.stringify(await p.$$eval('.home-board > .hc > .home-card', l => l.map(x => x.id))) === '["home-changes","home-health","home-sprint","home-wsjf","home-milestones","home-discovery"]',
    JSON.stringify(await p.$$eval('.home-board > .hc > .home-card', l => l.map(x => x.id))));
  const rects = () => p.$$eval('.home-board > .hc', l => l.map(x => { const r = x.getBoundingClientRect(); return { id: x.dataset.hc, l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), b: Math.round(r.bottom) }; }));
  const r0 = await rects(), byId = id => r0.find(x => x.id === id);
  ok('Défaut : les 5 tuiles sur une même ligne, remplissant la largeur', ['kpi-backlog', 'kpi-sprint', 'kpi-health', 'kpi-next', 'kpi-discovery'].every(id => byId(id).t === byId('kpi-backlog').t)
    && byId('kpi-discovery').l + byId('kpi-discovery').w >= 1340 - 2, JSON.stringify(r0.slice(0, 5)));
  ok('Défaut : cartes trois par ligne sous les tuiles, à la même hauteur', byId('changes').t === byId('health').t && byId('health').t === byId('sprint').t && byId('wsjf').t > byId('changes').t && byId('changes').t > byId('kpi-backlog').b, JSON.stringify(r0.slice(5)));
  ok('Pas de bordure d’édition hors du mode « Personnaliser »', await p.locator('.hw').count() === 0 && await p.locator('#home-edit').count() === 0);

  // 2. Mode édition : rien ne change tant qu'on ne modifie rien
  await p.click('#hw-edit');
  ok('Édition : panneau nommé, focus dessus, Terminer et Rétablir présents', await p.locator('#home-edit[aria-labelledby="home-edit-h"]').count() === 1 && await world(() => document.activeElement.id) === 'home-edit-h'
    && await p.locator('#hw-done').count() === 1 && await p.locator('[data-act="hw-reset"]').count() === 1);
  ok('Édition : un cadre par composant, 13 au total, contenu rendu inactif', await p.locator('.hw').count() === 13 && await p.locator('.hw .hw-body[inert]').count() === 13 && await world(() => S.home.layout === null));
  ok('Chaque composant a Retirer, un nom accessible avec sa place, une poignée de taille, et la consigne d’aide les décrit', await p.locator('.hw [data-act="hw-del"]').count() === 13 && await p.locator('.hw .hw-resize').count() === 13
    && (await p.getAttribute('[data-hw="wsjf"]', 'aria-label')).startsWith('Top 5 WSJF, colonne ') && await p.locator('.hw[tabindex="0"][aria-describedby="hw-help"]').count() === 13 && await p.locator('#hw-help').count() === 1
    && await p.locator('[data-act="hw-move"]').count() === 0);
  ok('Basculer tuile / carte seulement quand le composant sait les deux', await p.locator('[data-hw="kpi-health"] [data-act="hw-size"]').count() === 1 && await p.locator('[data-hw="wsjf"] [data-act="hw-size"]').count() === 0);

  // 3. Déplacement au clavier : flèches, focus conservé, annonce
  ok('Défaut en édition : place de la tuile Santé annoncée (colonne 5, ligne 4)', await geo('kpi-health') === null && await p.getAttribute('[data-hw="kpi-health"]', 'aria-label') === 'Santé du backlog (tuile), colonne 5, ligne 4, largeur 3, hauteur 2', await p.getAttribute('[data-hw="kpi-health"]', 'aria-label'));
  await p.focus('[data-hw="kpi-health"]'); await p.keyboard.press('ArrowLeft');
  ok('Flèche gauche : la tuile Santé recule d’une colonne, les autres ne se chevauchent pas', await geo('kpi-health') === '3,3,3,2' && !(await overlaps()), await geo('kpi-health'));
  ok('Focus conservé sur le cadre déplacé', await world(() => document.activeElement.dataset.hw) === 'kpi-health');
  ok('Annonce de la nouvelle place', (await live()).includes('« Santé du backlog (tuile) » : colonne 4, ligne 4, largeur 3, hauteur 2'), await live());
  for (let k = 0; k < 8; k++) await p.keyboard.press('ArrowRight');
  ok('Bord droit : la tuile reste dans la grille (colonne 10 au plus pour 3 colonnes)', (await geo('kpi-health')).startsWith('9,') && !(await overlaps()), await geo('kpi-health'));
  await p.keyboard.press('ArrowRight');
  ok('Au bord : annonce « ne peut pas aller plus loin »', (await live()).includes('ne peut pas aller plus loin'), await live());
  await p.focus('[data-hw="kpi-health"]'); await p.keyboard.press('ArrowUp');
  ok('Flèche haut au-dessus de la rangée : un composant jamais sous la ligne 1', parseInt((await geo('kpi-health')).split(',')[1]) >= 0 && !(await overlaps()), await geo('kpi-health'));
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown');
  ok('Flèche bas dans une carte : elle est poussée, personne ne se chevauche', !(await overlaps()) && await p.locator('.hw').count() === 13, await geo('kpi-health'));

  // 4. Taille : Maj + flèches, préréglage Tuile / Carte
  await p.focus('[data-hw="wsjf"]');
  const g0 = (await geo('wsjf')).split(',').map(Number);
  await p.keyboard.press('Shift+ArrowRight'); await p.keyboard.press('Shift+ArrowDown');
  const g1 = (await geo('wsjf')).split(',').map(Number);
  ok('Maj + flèches : largeur et hauteur augmentent d’une case', g1[2] === g0[2] + 1 && g1[3] === g0[3] + 1 && !(await overlaps()), g0 + ' -> ' + g1);
  ok('Annonce de la taille', (await live()).includes(`largeur ${g1[2]}, hauteur ${g1[3]}`), await live());
  for (let k = 0; k < 14; k++) await p.keyboard.press('Shift+ArrowLeft');
  ok('Largeur minimale 1, jamais en dessous', (await geo('wsjf')).split(',')[2] === '1');
  for (let k = 0; k < 30; k++) await p.keyboard.press('Shift+ArrowDown');
  ok('Hauteur bornée (24 lignes au plus)', (await geo('wsjf')).split(',')[3] === '24' && !(await overlaps()));
  await world(() => { S.home.layout = null; save(); render(); });
  await p.click('[data-hw="kpi-health"] [data-act="hw-size"]');
  ok('Préréglage « En carte » : 6 colonnes sur 3 lignes, rendu en carte', await geo('kpi-health') !== null && (await geo('kpi-health')).split(',').slice(2).join() === '6,3' && await p.locator('[data-hw="kpi-health"].hw-card').count() === 1 && !(await overlaps()), await geo('kpi-health'));
  ok('Focus conservé sur le bouton de taille, annonce', await world(() => document.activeElement.dataset.act) === 'hw-size' && (await live()).includes('affiché en carte'));
  await p.click('[data-hw="kpi-health"] [data-act="hw-size"]');
  ok('Retour en tuile : 3 colonnes sur 2 lignes', (await geo('kpi-health')).split(',').slice(2).join() === '3,2' && await p.locator('[data-hw="kpi-health"].hw-tile').count() === 1);
  // Tuile et carte côte à côte sur une même ligne : on place une carte à droite d'une tuile
  await world(() => { S.home.layout = homePack([{ id: 'kpi-next', x: 0, y: 0, w: 3, h: 2 }, { id: 'wsjf', x: 3, y: 0, w: 9, h: 4 }, { id: 'kpi-backlog', x: 0, y: 2, w: 3, h: 2 }]); save(); render(); });
  const mix = await p.$$eval('.hw', l => l.map(x => { const r = x.getBoundingClientRect(); return { id: x.dataset.hw, t: Math.round(r.top), l: Math.round(r.left) }; }));
  ok('Tuile et carte côte à côte sur une même ligne', mix.find(x => x.id === 'kpi-next').t === mix.find(x => x.id === 'wsjf').t && mix.find(x => x.id === 'wsjf').l > mix.find(x => x.id === 'kpi-next').l, JSON.stringify(mix));

  // 5. Retirer, puis ajouter (panneau, recherche, déjà affiché)
  await p.click('[data-hw="wsjf"] [data-act="hw-del"]');
  ok('Retirer : composant supprimé, enregistré, annoncé', !(await layout()).some(x => x.startsWith('wsjf:')) && await p.locator('[data-hw="wsjf"]').count() === 0 && (await live()).includes('« Top 5 WSJF » retiré'));
  ok('Focus après retrait : sur le composant suivant', await world(() => document.activeElement.dataset.hw) === 'kpi-backlog', await world(() => document.activeElement.outerHTML.slice(0, 80)));
  await p.click('#hw-add-btn');
  ok('Panneau d’ajout : champ de recherche focalisé, groupes dans l’ordre', await world(() => document.activeElement.id) === 'hw-q' && await p.getAttribute('#hw-add-btn', 'aria-expanded') === 'true'
    && JSON.stringify(await p.$$eval('#home-add [data-hwg] h4', l => l.map(x => x.textContent))) === '["Accueil","Équipe et flux","Technique et qualité","Prévisibilité","Valeur"]');
  ok('Panneau d’ajout : une ligne par indicateur de Pilotage (registre MET_CALC) et par composant d’accueil',
    await p.locator('#home-add [data-hwq]').count() === await world(() => MET_CALC.length + 13) && await p.locator('#home-add [data-hwq]', { hasText: 'Quelle' }).count() === 0
    && (await txtOf(p, '#home-add')).includes('Peut-on s’appuyer sur la vélocité pour annoncer des dates ?'));
  ok('Déjà affiché signalé, sans bouton d’ajout', await p.locator('#home-add [data-hwq]:has-text("Préparation") .home-add-done').count() === 1 && await p.locator('#home-add [data-act="hw-add"][data-id="kpi-backlog"]').count() === 0);
  await p.fill('#hw-q', 'débit');
  ok('Recherche : seuls les composants correspondants restent, nombre annoncé', await p.locator('#home-add [data-hwq]:visible').count() === 1 && (await txtOf(p, '#hw-count')) === '1 composant trouvé' && await p.locator('#home-add [data-hwg]:visible').count() === 1);
  ok('Recherche : le focus reste dans le champ', await world(() => document.activeElement.id) === 'hw-q');
  await p.fill('#hw-q', 'zzzz');
  ok('Recherche sans résultat : message', (await txtOf(p, '#hw-count')) === 'Aucun composant ne correspond.');
  await p.fill('#hw-q', '');
  await p.click('#home-add [data-act="hw-add"][data-id="wsjf"]');
  ok('Ajouter : composant placé sans chevauchement, taille par défaut (4 × 4), chip « Déjà affiché », focus dans la recherche', (await layout()).includes('wsjf') && (await geo('wsjf')).split(',').slice(2).join() === '4,4' && !(await overlaps()) && await p.locator('#home-add [data-hwq]:has-text("Top 5 WSJF") .home-add-done').count() === 1
    && await world(() => document.activeElement.id) === 'hw-q' && (await live()).includes('« Top 5 WSJF » ajouté : colonne'));

  // 6. Indicateur de Pilotage
  await p.click('#home-add [data-act="hw-add"][data-id="met:throughput"]');
  await p.click('#home-add [data-act="hw-add"][data-id="met:cycle"]');
  await p.click('#hw-done');
  ok('Terminer : plus de mode édition, focus sur « Personnaliser »', await p.locator('.hw').count() === 0 && await world(() => document.activeElement.id) === 'hw-edit');
  ok('Indicateur de Pilotage en tuile : valeur ou « Données insuffisantes », cliquable', await p.locator('#home-met-throughput.home-kpi').count() === 1
    && /Données insuffisantes|tickets/.test(await txtOf(p, '#home-met-throughput')) && await p.getAttribute('#home-met-throughput', 'data-tab') === 'pilot');
  await p.click('#home-met-throughput');
  ok('Un clic ouvre Pilotage', await world(() => tab) === 'pilot');
  await world(() => { go('home'); });
  // Tuile -> carte : question de décision
  await p.click('#hw-edit'); await p.click('[data-hw="met:cycle"] [data-act="hw-size"]'); await p.click('#hw-done');
  ok('Indicateur en carte : titre, « Pour décider », bouton vers Pilotage', await p.locator('.home-board #home-met-cycle h3').count() === 1 && (await txtOf(p, '#home-met-cycle')).includes('Pour décider : En combien de temps livre-t-on une fois le travail commencé ?')
    && await p.locator('#home-met-cycle [data-tab="pilot"]').count() === 1);
  // Un indicateur calculé avec données : voyant et cible repris de Pilotage
  await world(() => { S.metrics.calc.size = { target: 1, threshold: 2, hidden: true, types: [] }; S.home.layout = homePack([...S.home.layout, { id: 'met:size', x: 0, y: 99, w: 3, h: 2 }]); save(); render(); });
  ok('Indicateur masqué dans Pilotage : toujours affichable sur l’Accueil', await p.locator('#home-met-size').count() === 1);
  ok('Jamais par personne : aucun nom d’assigné dans les indicateurs', !/assign|auteur/i.test(await txtOf(p, '#home-met-throughput') + await txtOf(p, '#home-met-size')));

  // 7. Indicateurs saisis
  await seed({ layout: [{ id: 'item:ad', size: 'tile' }, { id: 'item:ad2', size: 'card' }, { id: 'item:zz', size: 'card' }, { id: 'kpi-discovery', size: 'tile' }] }, [item({}), item({ id: 'ad2', name: 'Usage <b>xss</b>', persp: 'tech', readings: [] })]);
  ok('Indicateur saisi en tuile : dernier relevé, voyant, texte échappé', /40 %/.test(await txtOf(p, '#home-item-ad')) && /À surveiller/.test(await txtOf(p, '#home-item-ad')) && await p.locator('#home-item-ad2 b').count() === 0);
  ok('Indicateur saisi sans relevé en carte : « Aucun relevé »', (await txtOf(p, '#home-item-ad2')).includes('Aucun relevé') && (await txtOf(p, '#home-item-ad2')).includes('Usage <b>xss</b>'));
  ok('Identifiant d’indicateur inconnu : ignoré à l’affichage', await p.locator('#home-item-zz').count() === 0 && (await layout()).includes('item:zz'));
  await p.click('#hw-edit');
  ok('Édition : l’indicateur introuvable est signalé avec son bouton Retirer', await p.locator('[data-hw="item:zz"].hw-lost').count() === 1 && (await txtOf(p, '[data-hw="item:zz"]')).includes('Cet indicateur n’existe plus'));
  await p.click('#hw-add-btn');
  ok('Mes indicateurs : les indicateurs saisis non archivés sont proposés', await p.locator('#home-add [data-hwg] h4:text("Mes indicateurs")').count() === 1 && await p.locator('#home-add [data-hwq]:has-text("Adoption mobile")').count() === 1);
  await p.click('#hw-done');
  await world(() => { S.metrics.items[0].archived = true; save(); render(); });
  ok('Indicateur archivé : disparaît de l’Accueil sans plantage, reste dans la disposition', await p.locator('#home-item-ad').count() === 0 && (await layout()).includes('item:ad'));
  await world(() => { S.metrics.items[0].archived = false; save(); render(); });
  ok('Désarchivé : il revient à sa place', await p.locator('#home-item-ad').count() === 1);
  await world(() => { S.metrics.items = []; save(); render(); });
  ok('Indicateurs supprimés : Accueil intact', await p.locator('#home-item-ad, #home-item-ad2').count() === 0 && await p.locator('#kpi-discovery').count() === 1);
  await p.click('#hw-edit'); await p.click('[data-hw="item:ad"] [data-act="hw-del"]');
  ok('Retrait d’un indicateur disparu', !(await layout()).includes('item:ad'));
  await p.click('#hw-done');

  // 8. Glisser-déposer à la souris : n'importe quelle case, aperçu, poussée sans chevauchement, redimensionnement (fenêtre assez haute : aucun défilement pendant le geste)
  await p.setViewportSize({ width: 1366, height: 1500 });
  const G = (id, x, y, w, h) => ({ id, x, y, w, h });
  await seed({ layout: [G('kpi-backlog', 0, 0, 3, 2), G('kpi-sprint', 3, 0, 3, 2), G('kpi-next', 6, 0, 3, 2), G('wsjf', 0, 2, 6, 4), G('milestones', 6, 2, 6, 4)] });
  await p.click('#hw-edit');
  const cell = (col, row) => p.evaluate(({ col, row }) => { const c = homeCells(); return { x: c.x0 + c.cols.s[col], y: c.y0 + c.rows.s[row] }; }, { col, row });
  const dragTo = async (id, col, row, { stop = false } = {}) => {
    const r = await p.$eval(`[data-hw="${id}"]`, x => { const r = x.getBoundingClientRect(); return { l: r.left, t: r.top }; }), t = await cell(col, row);
    await p.mouse.move(r.l + 14, r.t + 10); await p.mouse.down(); await p.mouse.move(r.l + 30, r.t + 30, { steps: 3 });
    await p.mouse.move(t.x + 14, t.y + 10, { steps: 6 });
    if (stop) return;
    await p.mouse.up();
  };
  await dragTo('kpi-next', 9, 0, { stop: true });
  ok('Pendant le geste : un cadre fantôme montre la case visée', await p.locator('#hw-ghost').count() === 1 && (await txtOf(p, '#hw-ghost')).includes('Colonne 10, ligne 1') && await p.locator('[data-hw="kpi-next"].hw-drag').count() === 1, await txtOf(p, '#hw-ghost'));
  await p.mouse.up();
  ok('Déposé dans une case libre : colonne 10, ligne 1 exactement', await geo('kpi-next') === '9,0,3,2' && await p.locator('#hw-ghost').count() === 0, await geo('kpi-next'));
  ok('Annonce du déplacement et focus sur le cadre', (await live()).includes('« Prochaine échéance » : colonne 10, ligne 1, largeur 3, hauteur 2') && await world(() => document.activeElement.dataset.hw) === 'kpi-next', await live());
  await dragTo('kpi-backlog', 3, 2);
  ok('Déposé sur un autre composant : il prend la place, l’autre est poussé vers le bas, aucun chevauchement', await geo('kpi-backlog') === '3,2,3,2' && parseInt((await geo('wsjf')).split(',')[1]) >= 4 && !(await overlaps()), await geo('kpi-backlog') + ' | ' + await geo('wsjf'));
  await dragTo('kpi-sprint', 0, 12);
  ok('Déposé loin sous le reste : remonté jusqu’à la première place libre, jamais de ligne vide', parseInt((await geo('kpi-sprint')).split(',')[1]) < 12 && !(await overlaps()), await geo('kpi-sprint'));
  // Redimensionnement par la poignée du coin bas droit
  const before = (await geo('milestones')).split(',').map(Number);
  const hr = await p.$eval('[data-hw="milestones"] .hw-resize', x => { const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const colStep = await p.evaluate(() => { const c = homeCells(); return c.cols.s[1] - c.cols.s[0]; }), rowStep = await p.evaluate(() => { const c = homeCells(); return c.rows.s[1] - c.rows.s[0]; });
  await p.mouse.move(hr.x, hr.y); await p.mouse.down(); await p.mouse.move(hr.x - colStep * 2, hr.y + rowStep, { steps: 6 });
  ok('Redimensionnement : le fantôme annonce la nouvelle taille', (await txtOf(p, '#hw-ghost')).includes(`${before[2] - 2} × ${before[3] + 1}`), await txtOf(p, '#hw-ghost'));
  await p.mouse.up();
  const after = (await geo('milestones')).split(',').map(Number);
  ok('Redimensionné : 2 colonnes de moins, 1 ligne de plus, sans chevauchement, même case de départ', after[2] === before[2] - 2 && after[3] === before[3] + 1 && after[0] === before[0] && !(await overlaps()), before + ' -> ' + after);
  await p.mouse.move(hr.x, hr.y);
  ok('Pas de glisser sur les boutons : « Retirer » reste un clic', await p.locator('[data-hw="milestones"] [data-act="hw-del"]').count() === 1);
  const saved = await world(() => JSON.stringify(S.home.layout));
  await p.click('#hw-done');

  await p.setViewportSize({ width: 1366, height: 900 });
  // 9. Persistance après rechargement
  await p.reload(); await p.waitForSelector('nav.tabs');
  ok('Disposition (places et tailles) retrouvée après rechargement', await world(() => JSON.stringify(S.home.layout)) === saved && saved.includes('"x":9'), String(saved).slice(0, 200));

  // 10. Sans backlog avec une disposition personnalisée
  await world(() => { loadState({ version: 2, home: { layout: [{ id: 'kpi-sprint', size: 'tile' }, { id: 'discovery', size: 'card' }, { id: 'todo', size: 'card' }] } }); tab = 'home'; render(); });
  ok('Sans backlog : invitation à lire Jira, composants dépendant de Jira absents, les autres affichés',
    await p.locator('#home-discovery').count() === 1 && await p.locator('#kpi-sprint').count() === 0 && await p.locator('.hc #home-todo').count() === 1);
  await p.click('#hw-edit');
  ok('Sans backlog en édition : composant Jira conservé, avec son explication', await p.locator('[data-hw="kpi-sprint"]').count() === 1 && (await txtOf(p, '[data-hw="kpi-sprint"]')).includes('après la lecture du backlog Jira'));
  await p.click('#hw-done');
  await seed({ layout: [{ id: 'kpi-next', size: 'tile' }, { id: 'todo', size: 'card' }] });
  ok('À faire déplaçable : plus dans le bandeau quand il n’est pas premier', await p.locator('.home-head #home-todo').count() === 0 && await p.locator('.hc #home-todo').count() === 1);
  await seed({ layout: [{ id: 'todo', size: 'card' }, { id: 'kpi-next', size: 'tile' }] });
  ok('À faire en tête : dans le bandeau, comme avant', await p.locator('.home-head #home-todo').count() === 1);

  // 11. Écran vide, rétablir
  await seed({ layout: [] });
  ok('Accueil vide : message clair et bouton d’ajout', (await txtOf(p, '#home-empty')).includes('Votre Accueil est vide.') && await p.locator('#home-empty [data-act="hw-edit-add"]').count() === 1 && await p.locator('.home-head #home-todo').count() === 0);
  await p.click('#home-empty [data-act="hw-edit-add"]');
  ok('Bouton d’ajout de l’écran vide : édition et panneau d’ajout ouverts', await p.locator('#home-add').count() === 1 && await world(() => document.activeElement.id) === 'hw-q');
  await p.click('#home-add [data-act="hw-add"][data-id="discovery"]');
  ok('Ajout depuis un Accueil vide', (await layout()).join() === 'discovery' && await p.locator('#home-empty').count() === 0);
  await p.click('[data-act="hw-reset"]'); await p.waitForSelector('#modal-root .modal-back');
  ok('Rétablir : confirmation demandée avant', (await txtOf(p, '#modal-root')).includes('Rétablir l’Accueil par défaut') && await world(() => S.home.layout !== null));
  await p.click('#modal-root .btn:has-text("Annuler")');
  ok('Annuler : rien ne change', (await layout()).join() === 'discovery');
  await p.click('[data-act="hw-reset"]'); await confirmOk();
  await p.waitForSelector('#modal-root .modal-back', { state: 'detached' });
  ok('Confirmer : disposition par défaut, 13 composants, annoncé', await world(() => S.home.layout === null) && await p.locator('.hw').count() === 13 && (await live()).includes('Accueil par défaut rétabli'));
  await p.click('#hw-done');
  ok('Après rétablissement : l’Accueil d’origine', await p.locator('.home-head #home-todo').count() === 1 && await p.locator('.home-board > .hc > .home-kpi').count() === 5);

  // 12. homeClean : migration de l'ancienne forme { id, size }, données corrompues, bornes, chevauchements
  const hc = await world(() => {
    const t = v => JSON.stringify(homeClean(v));
    const old = homeClean({ layout: [{ id: 'todo', size: 'card' }, ...['kpi-backlog', 'kpi-sprint', 'kpi-health', 'kpi-next', 'kpi-discovery'].map(id => ({ id, size: 'tile' })), ...['changes', 'health', 'sprint', 'wsjf', 'milestones'].map(id => ({ id, size: 'card' })), { id: 'item:ghost', size: 'card' }] }).layout;
    const dirty = homeClean({ layout: [{ id: 'a', x: -5, y: -2, w: 99, h: 0 }, { id: 'b', x: 11, y: 0, w: 5, h: 99 }, { id: 'c', x: 0, y: 0, w: 4, h: 2 }, { id: 'c', x: 0, y: 0, w: 1, h: 1 }, { id: 'bad id', x: 0, y: 0, w: 1, h: 1 }, { id: 'd', x: 2.4, y: 2.4, w: 3, h: 3 }, null, 'x', { id: 7 }] }).layout;
    const full = homeClean({ layout: [{ id: 'p', x: 0, y: 0, w: 6, h: 3 }, { id: 'q', x: 3, y: 1, w: 6, h: 3 }, { id: 'r', x: 0, y: 0, w: 12, h: 2 }] }).layout;
    return { bad: [t(undefined), t(null), t('x'), t({}), t({ layout: 'x' })], old, dirty, full, max: homeClean({ layout: Array.from({ length: 90 }, (_, k) => ({ id: 'item:i' + k, x: 0, y: k, w: 1, h: 1 })) }).layout.length, empty: t({ layout: [], autre: 1 }),
      legacyUnknown: homeClean({ layout: [{ id: 'item:x', size: 'tile' }, { id: 'item:y', size: 'nimporte' }, { id: 'kpi-next', size: 'zzz' }] }).layout.map(e => [e.id, e.w, e.h].join(':')).join() };
  });
  const inGrid = l => l.every(e => e.x >= 0 && e.y >= 0 && e.w >= 1 && e.h >= 1 && e.x + e.w <= 12 && e.h <= 24);
  const hit = l => l.some((a, i) => l.some((b, j) => i < j && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
  ok('homeClean : absent, nul, texte, objet vide ou disposition invalide → disposition par défaut', hc.bad.every(x => x === '{"layout":null}'), hc.bad.join(' '));
  ok('Migration : À faire pleine largeur en haut, les 5 tuiles sur une ligne, les cartes trois par ligne, dans l’ordre', JSON.stringify(hc.old.map(e => [e.id, e.x, e.y, e.w, e.h].join(':')))
    === JSON.stringify(['todo:0:0:12:3', 'kpi-backlog:0:3:2:2', 'kpi-sprint:2:3:2:2', 'kpi-health:4:3:3:2', 'kpi-next:7:3:3:2', 'kpi-discovery:10:3:2:2', 'changes:0:5:4:4', 'health:4:5:4:4', 'sprint:8:5:4:4', 'wsjf:0:9:4:4', 'milestones:4:9:4:4', 'item:ghost:8:9:4:4']), JSON.stringify(hc.old.map(e => [e.id, e.x, e.y, e.w, e.h].join(':'))));
  ok('Migration : identifiant inconnu conservé, aucune entrée perdue (12 sur 12), rien ne sort de la grille ni ne se chevauche', hc.old.length === 12 && hc.old.some(e => e.id === 'item:ghost') && inGrid(hc.old) && !hit(hc.old));
  ok('Migration : taille invalide ramenée à la taille par défaut, identifiants inconnus conservés', hc.legacyUnknown === 'item:x:3:2,item:y:4:4,kpi-next:3:2', hc.legacyUnknown);
  ok('Données corrompues : valeurs recadrées, doublons et identifiants invalides écartés, jamais hors grille ni de chevauchement', inGrid(hc.dirty) && !hit(hc.dirty) && JSON.stringify(hc.dirty.map(e => e.id).sort()) === '["a","b","c","d"]', JSON.stringify(hc.dirty));
  ok('Chevauchements corrigés : les composants poussés vers le bas, ordre d’origine respecté', inGrid(hc.full) && !hit(hc.full) && hc.full.length === 3, JSON.stringify(hc.full));
  ok('homeClean : 60 composants au plus', hc.max === 60);
  ok('homeClean : disposition vide conservée (Accueil volontairement vide)', hc.empty === '{"layout":[]}');
  await world(() => { loadState({ version: 2 }); });
  ok('État neuf : S.home.layout vaut null', await world(() => JSON.stringify(S.home) === '{"layout":null}'));
  await world(() => { loadState({ version: 2, home: { layout: [{ id: 'kpi-next', x: 4, y: 1, w: 3, h: 2 }] } }); });
  ok('Nouvelle forme relue : remontée sans ligne vide', await world(() => JSON.stringify(S.home.layout) === '[{"id":"kpi-next","x":4,"y":0,"w":3,"h":2}]'), await world(() => JSON.stringify(S.home.layout)));

  // 13. Sauvegardes et synchronisation entre postes
  await world(() => { loadState({ version: 2, home: { layout: [{ id: 'kpi-next', x: 0, y: 0, w: 3, h: 2 }] } }); });
  ok('Une disposition rend l’état non vide pour la synchronisation, et se retrouve dans la sauvegarde', await world(() => !pcEmpty() && JSON.parse(JSON.stringify(pcPart())).home.layout[0].id === 'kpi-next'));
  ok('Différence entre postes signalée', await world(() => pcDiff(pcPart(), { ...pcPart(), home: { layout: null } }).join().includes('disposition de l’Accueil différente')));

  // 14. Largeur d'un portable, sans débordement, avec beaucoup de composants
  await seed({ layout: [...['met:throughput', 'met:size', 'met:flow-time', 'met:lead', 'met:cycle', 'met:wip', 'met:wip-age', 'met:vel-stab'].map(id => ({ id, size: 'tile' })), { id: 'met:commit-done', size: 'card' }, { id: 'met:date-gap', size: 'card' }, { id: 'met:mix', size: 'card' }] });
  ok('Portable : pas de débordement horizontal (édition fermée)', await world(() => document.documentElement.scrollWidth <= window.innerWidth));
  await p.click('#hw-edit'); await p.click('#hw-add-btn');
  ok('Portable : pas de débordement horizontal (édition et ajout ouverts)', await world(() => document.documentElement.scrollWidth <= window.innerWidth));
  await p.screenshot({ path: __dirname + '/captures/accueil-perso-edition.png', fullPage: true }).catch(() => {});

  // 15. Aucune écriture vers Jira
  const log = await readLog();
  ok('Aucune requête vers Jira ni écriture : l’Accueil est en lecture seule', !log.some(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint'), JSON.stringify(log.filter(l => l.p.startsWith('/jira/')).slice(0, 3)));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
async function txtOf(p, sel) { return ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim(); }
