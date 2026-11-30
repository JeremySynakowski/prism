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
      loadState({ version: 2, home: home && home.layout && home.layout.length && home.layout[0].x !== undefined ? { u: 2, ...home } : home });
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
  ok('Chaque composant a Retirer, un nom accessible avec sa place, une poignée de taille, et la consigne d’aide les décrit', await p.locator('.hw [data-act="hw-del"]').count() === 13 && await p.locator('.hw .hw-resize').count() === 96 && await p.locator('.hw-head .hw-resize').count() === 0
    && (await p.getAttribute('[data-hw="wsjf"]', 'aria-label')).startsWith('Top 5 WSJF, colonne ') && await p.locator('.hw[tabindex="0"][aria-describedby="hw-help"]').count() === 13 && await p.locator('#hw-help').count() === 1
    && await p.locator('[data-act="hw-move"]').count() === 0);
  ok('Basculer tuile / carte seulement quand le composant sait les deux', await p.locator('[data-hw="kpi-health"] [data-act="hw-size"]').count() === 1 && await p.locator('[data-hw="wsjf"] [data-act="hw-size"]').count() === 0);

  // 3. Déplacement au clavier : flèches, focus conservé, annonce
  ok('Défaut en édition : place de la tuile Santé annoncée (colonne 5, ligne 7 : sous À faire)', await geo('kpi-health') === null && await p.getAttribute('[data-hw="kpi-health"]', 'aria-label') === 'Santé du backlog (tuile), colonne 5, ligne 7, largeur 3, hauteur 5', await p.getAttribute('[data-hw="kpi-health"]', 'aria-label'));
  await p.focus('[data-hw="kpi-health"]'); await p.keyboard.press('ArrowLeft');
  ok('Flèche gauche : la tuile Santé recule d’une colonne, les autres ne se chevauchent pas', await geo('kpi-health') === '3,6,3,5' && !(await overlaps()), await geo('kpi-health'));
  ok('Focus conservé sur le cadre déplacé', await world(() => document.activeElement.dataset.hw) === 'kpi-health');
  ok('Annonce de la nouvelle place', (await live()).includes('« Santé du backlog (tuile) » : colonne 4, ligne 7, largeur 3, hauteur 5'), await live());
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
  ok('Largeur minimale d’une carte : 4 colonnes, jamais en dessous', (await geo('wsjf')).split(',')[2] === '4');
  await p.keyboard.press('Shift+ArrowLeft'); ok('Largeur minimale : annonce de la raison', (await live()).includes('largeur minimale atteinte (4 colonnes)'), await live());
  for (let k = 0; k < 16; k++) await p.keyboard.press('Control+Shift+ArrowDown');
  ok('Hauteur bornée (60 lignes au plus ; Ctrl + Maj : 4 lignes à la fois)', (await geo('wsjf')).split(',')[3] === '60' && !(await overlaps()));
  await world(() => { S.home.layout = null; save(); render(); });
  await p.click('[data-hw="kpi-health"] [data-act="hw-size"]');
  ok('Préréglage « En carte » : 6 colonnes sur 9 lignes, rendu en carte', await geo('kpi-health') !== null && (await geo('kpi-health')).split(',').slice(2).join() === '6,9' && await p.locator('[data-hw="kpi-health"].hw-card').count() === 1 && !(await overlaps()), await geo('kpi-health'));
  ok('Focus conservé sur le bouton de taille, annonce', await world(() => document.activeElement.dataset.act) === 'hw-size' && (await live()).includes('affiché en carte'));
  await p.click('[data-hw="kpi-health"] [data-act="hw-size"]');
  ok('Retour en tuile : 3 colonnes sur 5 lignes', (await geo('kpi-health')).split(',').slice(2).join() === '3,5' && await p.locator('[data-hw="kpi-health"].hw-tile').count() === 1);
  // Tuile et carte côte à côte sur une même ligne : on place une carte à droite d'une tuile
  await world(() => { homeSet(homePack([{ id: 'kpi-next', x: 0, y: 0, w: 3, h: 5 }, { id: 'wsjf', x: 3, y: 0, w: 9, h: 9 }, { id: 'kpi-backlog', x: 0, y: 5, w: 3, h: 5 }])); save(); render(); });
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
  ok('Ajouter : composant placé sans chevauchement, taille par défaut (4 × 9), chip « Déjà affiché », focus sur le composant ajouté', (await layout()).includes('wsjf') && (await geo('wsjf')).split(',').slice(2).join() === '4,9' && !(await overlaps()) && await p.locator('#home-add [data-hwq]:has-text("Top 5 WSJF") .home-add-done').count() === 1
    && await world(() => document.activeElement.dataset.hw) === 'wsjf' && (await live()).includes('« Top 5 WSJF » ajouté : colonne'));

  // 6. Indicateur de Pilotage
  await p.click('#home-add [data-act="hw-add"][data-id="met:throughput"]');
  await p.click('#home-add [data-act="hw-add"][data-id="met:cycle"]');
  await p.click('#hw-done');
  ok('Terminer : plus de mode édition, focus sur « Personnaliser »', await p.locator('.hw').count() === 0 && await world(() => document.activeElement.id) === 'hw-edit');
  ok('Indicateur de Pilotage en tuile : valeur ou « Données insuffisantes », cliquable', await p.locator('#home-met-throughput.home-kpi').count() === 1
    && /Données insuffisantes|tickets/.test(await txtOf(p, '#home-met-throughput')) && await p.getAttribute('#home-met-throughput', 'data-act') === 'home-met');
  await p.click('#home-met-throughput');
  ok('Un clic ouvre Pilotage', await world(() => tab) === 'pilot');
  await world(() => { go('home'); });
  // Tuile -> carte : question de décision
  await p.click('#hw-edit'); await p.click('[data-hw="met:cycle"] [data-act="hw-size"]'); await p.click('#hw-done');
  ok('Indicateur en carte : titre, « Pour décider », bouton vers Pilotage', await p.locator('.home-board #home-met-cycle h3').count() === 1 && (await txtOf(p, '#home-met-cycle')).includes('Pour décider : En combien de temps livre-t-on une fois le travail commencé ?')
    && await p.locator('#home-met-cycle [data-act="home-met"]').count() === 1);
  // Un clic sur un indicateur ouvre Pilotage sur sa perspective (ici Équipe), carte comme tuile
  await world(() => { localStorage.setItem('opo-pilot-seg', 'syn'); });
  await p.click('#home-met-cycle [data-act="home-met"]'); await p.waitForTimeout(150);
  ok('Clic sur un indicateur de l’Accueil : Pilotage s’ouvre sur sa perspective (Équipe)', await world(() => tab === 'pilot' && localStorage.getItem('opo-pilot-seg') === 'team') && await p.locator('#met-seg-team[aria-selected="true"]').count() === 1, await world(() => tab + ' ' + localStorage.getItem('opo-pilot-seg')));
  await world(() => { go('home'); });
  // Un indicateur calculé avec données : voyant et cible repris de Pilotage
  await world(() => { S.metrics.calc.size = { target: 1, threshold: 2, hidden: true, types: [] }; homeSet(homePack([...S.home.layout, { id: 'met:size', x: 0, y: 99, w: 3, h: 5 }])); save(); render(); });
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
  await seed({ layout: [G('kpi-backlog', 0, 0, 3, 5), G('kpi-sprint', 3, 0, 3, 5), G('kpi-next', 6, 0, 3, 5), G('wsjf', 0, 5, 6, 9), G('milestones', 6, 5, 6, 9)] });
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
  ok('Déposé dans une case libre : colonne 10, ligne 1 exactement', await geo('kpi-next') === '9,0,3,5' && await p.locator('#hw-ghost').count() === 0, await geo('kpi-next'));
  ok('Annonce du déplacement et focus sur le cadre', (await live()).includes('« Prochaine échéance » : colonne 10, ligne 1, largeur 3, hauteur 5') && await world(() => document.activeElement.dataset.hw) === 'kpi-next', await live());
  await dragTo('kpi-next', 0, 5);
  ok('Déposé sur un autre composant : il prend la place, l’autre est poussé vers le bas, aucun chevauchement', await geo('kpi-next') === '0,5,3,5' && parseInt((await geo('wsjf')).split(',')[1]) >= 10 && !(await overlaps()), await geo('kpi-next') + ' | ' + await geo('wsjf'));
  await dragTo('kpi-sprint', 0, 40);
  ok('Déposé loin sous le reste : il reste exactement là où on le pose (placement libre, aucun compactage)', parseInt((await geo('kpi-sprint')).split(',')[1]) >= 38 && (await geo('kpi-sprint')).startsWith('0,') && !(await overlaps()), await geo('kpi-sprint'));
  // Redimensionnement par la poignée du coin bas droit. Le dépôt à la ligne 40 a fait défiler la page : on remonte en haut avant de viser la
  // poignée, sinon elle se trouve dans la zone de défilement automatique (près du bandeau), la page défile pendant le geste et la hauteur
  // obtenue dépend de la vitesse de la machine (4 × 7, 4 × 8 ou 4 × 9 au lieu de 4 × 10).
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.waitForFunction(() => scrollY === 0 && !document.querySelector('#view .hw-drag'));
  const before = (await geo('milestones')).split(',').map(Number);
  const hr = await p.$eval('[data-hw="milestones"] .hw-rz-se', x => { const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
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
  ok('Disposition (places et tailles) retrouvée après rechargement', await world(() => JSON.stringify(S.home.layout)) === saved && saved.includes('"w":4,"h":10'), String(saved).slice(0, 200));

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
  const inGrid = l => l.every(e => e.x >= 0 && e.y >= 0 && e.w >= 1 && e.h >= 1 && e.x + e.w <= 12 && e.h <= 60);
  const hit = l => l.some((a, i) => l.some((b, j) => i < j && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
  ok('homeClean : absent, nul, texte, objet vide ou disposition invalide → disposition par défaut', hc.bad.every(x => x === '{"layout":null}'), hc.bad.join(' '));
  ok('Migration : À faire pleine largeur en haut, les 5 tuiles sur une ligne, les cartes trois par ligne, dans l’ordre', JSON.stringify(hc.old.map(e => [e.id, e.x, e.y, e.w, e.h].join(':')))
    === JSON.stringify(['todo:0:0:12:6', 'kpi-backlog:0:6:2:5', 'kpi-sprint:2:6:2:5', 'kpi-health:4:6:3:5', 'kpi-next:7:6:3:5', 'kpi-discovery:10:6:2:5', 'changes:0:11:4:9', 'health:4:11:4:9', 'sprint:8:11:4:9', 'wsjf:0:20:4:9', 'milestones:4:20:4:9', 'item:ghost:8:20:4:9']), JSON.stringify(hc.old.map(e => [e.id, e.x, e.y, e.w, e.h].join(':'))));
  ok('Migration : identifiant inconnu conservé, aucune entrée perdue (12 sur 12), rien ne sort de la grille ni ne se chevauche', hc.old.length === 12 && hc.old.some(e => e.id === 'item:ghost') && inGrid(hc.old) && !hit(hc.old));
  ok('Migration : taille invalide ramenée à la taille par défaut, identifiants inconnus conservés', hc.legacyUnknown === 'item:x:3:5,item:y:4:9,kpi-next:3:5', hc.legacyUnknown);
  ok('Données corrompues : valeurs recadrées, doublons et identifiants invalides écartés, jamais hors grille ni de chevauchement', inGrid(hc.dirty) && !hit(hc.dirty) && JSON.stringify(hc.dirty.map(e => e.id).sort()) === '["a","b","c","d"]', JSON.stringify(hc.dirty));
  ok('Chevauchements corrigés : les composants poussés vers le bas, ordre d’origine respecté', inGrid(hc.full) && !hit(hc.full) && hc.full.length === 3, JSON.stringify(hc.full));
  ok('homeClean : 60 composants au plus', hc.max === 60);
  ok('homeClean : disposition vide conservée (Accueil volontairement vide)', hc.empty === '{"layout":[]}');
  await world(() => { loadState({ version: 2 }); });
  ok('État neuf : S.home.layout vaut null', await world(() => JSON.stringify(S.home) === '{"layout":null}'));
  await world(() => { loadState({ version: 2, home: { u: 2, layout: [{ id: 'kpi-next', x: 4, y: 1, w: 3, h: 5 }] } }); });
  ok('Nouvelle forme relue : la place enregistrée est conservée, sans remontée', await world(() => JSON.stringify(S.home.layout) === '[{"id":"kpi-next","x":4,"y":1,"w":3,"h":5}]'), await world(() => JSON.stringify(S.home.layout)));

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

  // 14b. Édition fidèle : même cadre, même hauteur, « À faire » à sa place
  await p.setViewportSize({ width: 1366, height: 1500 });
  await seed(null);
  const sizes = sel => p.$$eval(sel, l => Object.fromEntries(l.map(x => { const r = x.getBoundingClientRect(); return [x.dataset.hc || x.dataset.hw, [r.width, r.height]]; })));
  const todoBox = () => p.$eval('#home-todo', x => { const r = x.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width), Math.round(r.height)].join(':'); });
  const viewSizes = await sizes('.home-board > .hc'), viewTodo = await todoBox(), viewTop = await p.$eval('.home-board', x => Math.round(x.getBoundingClientRect().top + scrollY));
  await world(() => { HOME_UI.fresh = ''; }); await p.click('#hw-edit'); await p.mouse.move(2, 2); await p.waitForTimeout(300);   // souris hors des composants : le survol en agrandit un très légèrement
  const editSizes = await sizes('.home-board > .hw'), common = Object.keys(viewSizes).filter(k => editSizes[k]);
  ok('Édition fidèle : chaque composant affiché garde sa largeur et sa hauteur (à 1 px près : aucune barre ajoutée au cadre)', common.length >= 8 && common.every(k => Math.abs(viewSizes[k][0] - editSizes[k][0]) <= 1.5 && Math.abs(viewSizes[k][1] - editSizes[k][1]) <= 1.5), JSON.stringify([viewSizes, editSizes]));
  ok('Édition fidèle : « À faire » garde sa place dans le bandeau, même largeur, même hauteur, cadre superposé', await todoBox() === viewTodo && await p.locator('.home-head .hw-head #home-todo').count() === 1, viewTodo + ' / ' + await todoBox());
  ok('Édition fidèle : une hauteur de composant est un nombre entier de lignes de 40 px moins 20 px, au contenu près', await p.$$eval('.home-board > .hw', l => l.every(x => ((Math.round(x.getBoundingClientRect().height) + 20) % 40 <= 3 || (Math.round(x.getBoundingClientRect().height) + 20) % 40 >= 38))), JSON.stringify(await p.$$eval('.home-board > .hw', l => l.map(x => x.dataset.hw + ':' + x.getBoundingClientRect().height))));
  ok('Barre d’outils superposée : invisible hors survol, visible au survol, sans changer la taille du cadre', await p.$eval('[data-hw="wsjf"] .hw-bar', x => getComputedStyle(x).opacity) === '0' && await (async () => {
    const h0 = await p.$eval('[data-hw="wsjf"]', x => x.offsetHeight); await p.hover('[data-hw="wsjf"]'); await p.waitForTimeout(250);
    return await p.$eval('[data-hw="wsjf"] .hw-bar', x => getComputedStyle(x).opacity) === '1' && await p.$eval('[data-hw="wsjf"]', x => x.offsetHeight) === h0; })());
  ok('Repères de grille visibles en édition (colonnes et lignes)', await p.$eval('#home-board', x => getComputedStyle(x, '::before').backgroundImage.includes('repeating-linear-gradient')));
  await p.click('#hw-done');

  // 14c. Geste prévisible : aperçu en direct, placement libre, hauteur mesurée
  await seed({ layout: [G('kpi-backlog', 0, 0, 3, 5), G('kpi-sprint', 3, 0, 3, 5), G('kpi-next', 6, 0, 3, 5), G('kpi-health', 9, 0, 3, 5), G('wsjf', 0, 5, 6, 9)] });
  await p.click('#hw-edit'); await p.waitForTimeout(150);
  const top = id => p.$eval(`[data-hw="${id}"]`, x => Math.round(x.getBoundingClientRect().top));
  const left = id => p.$eval(`[data-hw="${id}"]`, x => Math.round(x.getBoundingClientRect().left));
  const saved0 = await world(() => JSON.stringify(S.home.layout)), wTop = await top('wsjf'), spL = await left('kpi-sprint');
  await dragTo('kpi-next', 0, 5, { stop: true }); await p.waitForTimeout(300);
  ok('Aperçu en direct : pendant le glissement, les composants poussés bougent déjà, rien n’est enregistré', await top('wsjf') > wTop && await world(() => JSON.stringify(S.home.layout)) === saved0 && await p.locator('#hw-ghost').count() === 1, `${wTop} -> ${await top('wsjf')}`);
  await p.mouse.up(); await p.waitForTimeout(200);
  ok('Déposé : le composant déplacé reste exactement où on le pose, l’autre est poussé dessous, rien ne se chevauche', await geo('kpi-next') === '0,5,3,5' && parseInt((await geo('wsjf')).split(',')[1]) >= 10 && !(await overlaps()), await geo('kpi-next') + ' | ' + await geo('wsjf'));
  await seed({ layout: [G('kpi-backlog', 0, 0, 3, 5), G('kpi-sprint', 3, 0, 3, 5), G('kpi-next', 6, 0, 3, 5), G('kpi-health', 9, 0, 3, 5), G('wsjf', 0, 5, 6, 9)] });
  await p.click('#hw-edit'); await p.waitForTimeout(150);
  await dragTo('kpi-backlog', 6, 5);
  ok('Placement libre : le composant posé dans un espace vide ne fait bouger aucun autre, le trou laissé reste vide', await geo('kpi-backlog') === '6,5,3,5' && await geo('kpi-sprint') === '3,0,3,5' && await geo('kpi-next') === '6,0,3,5' && await geo('kpi-health') === '9,0,3,5' && await geo('wsjf') === '0,5,6,9' && !(await overlaps()),
    await geo('kpi-backlog') + ' ' + await geo('kpi-sprint') + ' ' + await geo('kpi-next') + ' ' + await geo('kpi-health') + ' ' + await geo('wsjf'));
  await p.click('#hw-done');

  // 14d. Clavier : chaque flèche fait quelque chose ou dit pourquoi pas ; Ctrl : grand pas
  await seed({ layout: [G('wsjf', 0, 0, 4, 9), G('milestones', 0, 9, 4, 9)] });
  await p.click('#hw-edit'); await p.waitForTimeout(150);
  await p.focus('[data-hw="wsjf"]'); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(100);
  ok('Flèche bas contre un voisin : le composant passe réellement dessous (échange de places)', parseInt((await geo('wsjf')).split(',')[1]) > parseInt((await geo('milestones')).split(',')[1]) && !(await overlaps()) && (await live()).includes('« Top 5 WSJF » : colonne 1, ligne'), await geo('wsjf') + ' | ' + await geo('milestones') + ' | ' + await live());
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('ArrowDown');
  ok('Flèche bas dans le vide : le composant descend d’une ligne, sans rien déplacer d’autre', (await geo('wsjf')).startsWith('0,') && parseInt((await geo('wsjf')).split(',')[1]) > 18 && await geo('milestones') === '0,9,4,9' && !(await overlaps()), await geo('wsjf') + ' | ' + await geo('milestones'));
  await p.focus('[data-hw="milestones"]'); for (let n = 0; n < 10; n++) await p.keyboard.press('ArrowUp');
  ok('Flèche haut tout en haut : annonce claire', (await live()).includes('il est déjà tout en haut'), await live());
  await p.click('#hw-done'); await seed({ layout: [G('kpi-next', 0, 0, 3, 5)] }); await p.click('#hw-edit'); await p.waitForTimeout(150);
  await p.focus('[data-hw="kpi-next"]'); await p.keyboard.press('Control+ArrowRight');
  ok('Ctrl + flèche droite : pas de 3 colonnes', (await geo('kpi-next')).startsWith('3,'), await geo('kpi-next'));
  await p.keyboard.press('Control+ArrowRight'); await p.keyboard.press('Control+ArrowLeft');
  ok('Ctrl + flèche : 3 colonnes à la fois dans les deux sens', (await geo('kpi-next')).startsWith('3,'), await geo('kpi-next'));
  await p.keyboard.press('Control+Shift+ArrowRight');
  ok('Ctrl + Maj + flèche droite : largeur +3 colonnes', (await geo('kpi-next')).split(',')[2] === '6', await geo('kpi-next'));
  await p.click('#hw-done');

  // 14e. Poignées de redimensionnement : bord droit, bord bas, coin ; tailles minimales
  await seed({ layout: [G('wsjf', 0, 0, 6, 9), G('kpi-next', 8, 0, 3, 5)] });
  await p.click('#hw-edit'); await p.waitForTimeout(150);
  ok('Huit poignées par composant (quatre bords, quatre coins), d’au moins 12 px de zone utile', await p.locator('[data-hw="wsjf"] .hw-resize').count() === 8 && await p.$$eval('[data-hw="wsjf"] .hw-resize', l => l.every(x => { const r = x.getBoundingClientRect(); return Math.max(r.width, r.height) >= 12 && Math.min(r.width, r.height) >= 12; })));
  ok('Curseurs adaptés aux poignées', JSON.stringify(await p.$$eval('[data-hw="wsjf"] .hw-resize', l => l.map(x => getComputedStyle(x).cursor))) === '["ew-resize","ns-resize","nwse-resize","ns-resize","ew-resize","nwse-resize","nesw-resize","nesw-resize"]' && await p.$eval('[data-hw="wsjf"]', x => getComputedStyle(x).cursor) === 'grab');
  const handle = async (id, edge, dx, dy) => {
    const c = await p.$eval(`[data-hw="${id}"] .hw-rz-${edge}`, x => { const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await p.mouse.move(c.x, c.y); await p.mouse.down(); await p.mouse.move(c.x + dx / 2, c.y + dy / 2, { steps: 4 }); await p.mouse.move(c.x + dx, c.y + dy, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(150);
  };
  const colW = await p.evaluate(() => homeCells().sx);
  await handle('wsjf', 'e', colW, 0);
  ok('Poignée du bord droit : seule la largeur change (+1 colonne)', (await geo('wsjf')) === '0,0,7,9', await geo('wsjf'));
  await handle('wsjf', 's', 0, 80);
  ok('Poignée du bord bas : seule la hauteur change (+2 lignes)', (await geo('wsjf')) === '0,0,7,11', await geo('wsjf'));
  await handle('wsjf', 'se', -colW * 20, 0);
  ok('Largeur minimale d’une carte de détail : 4 colonnes, même en tirant bien plus loin', (await geo('wsjf')).split(',')[2] === '4', await geo('wsjf'));
  await handle('kpi-next', 'e', -colW * 5, 0);
  ok('Largeur minimale d’une tuile : 2 colonnes', (await geo('kpi-next')).split(',')[2] === '2', await geo('kpi-next'));
  await handle('wsjf', 's', 0, -400);
  ok('Hauteur : jamais sous le contenu, même en tirant vers le haut (la carte n’est pas coupée)', await p.evaluate(() => { const b = homeBox('wsjf'); const c = $('.hw-body > *', b); return c.scrollHeight <= c.clientHeight + 1 && b.offsetHeight >= c.scrollHeight; }));
  await p.click('#hw-done');

  // 14e2. Redimensionnement depuis le haut, la gauche et les quatre coins (le bord opposé reste fixe)
  await p.setViewportSize({ width: 1366, height: 1500 });
  const hdl = async (id, edge, dx, dy, keep = false) => {
    const c = await p.$eval(`[data-hw="${id}"] .hw-rz-${edge}`, x => { const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await p.mouse.move(c.x, c.y); await p.mouse.down(); await p.mouse.move(c.x + dx / 2, c.y + dy / 2, { steps: 4 }); await p.mouse.move(c.x + dx, c.y + dy, { steps: 4 });
    if (keep) return; await p.mouse.up(); await p.waitForTimeout(150);
  };
  const cs = await p.evaluate(() => homeCells()), step = { x: cs.sx, y: cs.sy };
  const G2 = (id, x, y, w, h) => ({ id, x, y, w, h });
  // Placement libre : aucun compactage, le composant tiré garde sa place ; seuls ceux qu'il recouvre sont poussés vers le bas
  const fresh = async lay => { await seed({ layout: lay || [G2('kpi-sprint', 0, 0, 12, 6), G2('wsjf', 4, 6, 6, 9)] }); await p.click('#hw-edit'); await p.waitForTimeout(150); };
  const rightOf = async id => { const q = (await geo(id)).split(',').map(Number); return q[0] + q[2]; };
  const gnum = async id => (await geo(id)).split(',').map(Number);
  const undoDepth = () => p.evaluate(() => HOME_UI.hist.past.length);
  await fresh();
  const d0 = await undoDepth();
  await hdl('wsjf', 'n', 0, -step.y * 2);
  let g = await gnum('wsjf');
  ok('Poignée du bord haut : tirer vers le haut agrandit (+2 lignes), colonnes inchangées, le composant du dessus est poussé en dessous, sans chevauchement', g[3] === 11 && g[0] === 4 && g[2] === 6 && (await gnum('kpi-sprint'))[1] === g[1] + g[3] && !(await overlaps()), await geo('wsjf') + ' | ' + await geo('kpi-sprint'));
  ok('Un geste = une seule étape d’annulation', await undoDepth() === d0 + 1, d0 + ' -> ' + await undoDepth());
  await hdl('wsjf', 'n', 0, step.y);
  ok('Tirer le bord haut vers le bas rétrécit (-1 ligne), le bord bas reste fixe', (await gnum('wsjf'))[3] === 10 && (await gnum('wsjf'))[1] === 5, await geo('wsjf'));
  await hdl('wsjf', 'n', 0, -step.y * 40);
  ok('Bord haut : au bord de la grille (y = 0) la poignée s’arrête sans erreur', (await gnum('wsjf'))[1] === 0 && (await gnum('wsjf'))[3] >= 10 && errors.length === 0, await geo('wsjf') + ' ' + errors.join(';'));
  await hdl('wsjf', 'n', 0, step.y * 80);
  ok('Bord haut : jamais sous la hauteur minimale', await p.evaluate(() => { const e = S.home.layout.find(x => x.id === 'wsjf'), [, mh] = homeMin('wsjf'); return e.h >= mh && e.h <= mh + 6; }), await geo('wsjf'));
  await fresh();
  await hdl('wsjf', 'w', -step.x * 2, 0);
  ok('Poignée du bord gauche : tirer vers la gauche agrandit (x -2, w +2), la droite reste fixe', (await geo('wsjf')).split(',')[0] === '2' && await rightOf('wsjf') === 10, await geo('wsjf'));
  await hdl('wsjf', 'w', -step.x * 40, 0);
  ok('Bord gauche : s’arrête à la colonne 1 (x ≥ 0)', (await geo('wsjf')).split(',')[0] === '0' && await rightOf('wsjf') === 10, await geo('wsjf'));
  await hdl('wsjf', 'w', step.x * 40, 0);
  ok('Bord gauche : largeur minimale respectée (4 colonnes), la droite reste fixe', (await geo('wsjf')).split(',')[0] === '6' && (await geo('wsjf')).split(',')[2] === '4' && await rightOf('wsjf') === 10, await geo('wsjf'));
  await fresh();
  await hdl('wsjf', 'nw', -step.x, -step.y * 2);
  g = await gnum('wsjf');
  ok('Coin haut gauche : x -1, largeur +1, hauteur +2, droite fixe', g[0] === 3 && g[2] === 7 && g[3] === 11 && g[0] + g[2] === 10 && !(await overlaps()), await geo('wsjf'));
  await fresh();
  await hdl('wsjf', 'ne', step.x, -step.y);
  g = await gnum('wsjf');
  ok('Coin haut droit : largeur +1, hauteur +1, gauche fixe', g[0] === 4 && g[2] === 7 && g[3] === 10 && !(await overlaps()), await geo('wsjf'));
  await fresh();
  await hdl('wsjf', 'sw', -step.x, step.y);
  g = await gnum('wsjf');
  ok('Coin bas gauche : x -1, largeur +1, hauteur +1, droite fixe', g[0] === 3 && g[2] === 7 && g[3] === 10 && g[0] + g[2] === 10 && !(await overlaps()), await geo('wsjf'));
  await p.click('#hw-done');
  // Un composant au-dessus : agrandir vers le haut le pousse, jamais de chevauchement
  await seed({ layout: [G2('kpi-next', 4, 0, 3, 5), G2('wsjf', 4, 5, 6, 9)] });
  await p.click('#hw-edit'); await p.waitForTimeout(150);
  await hdl('wsjf', 'n', 0, -step.y * 3, true);
  ok('Pendant le geste : le fantôme annonce la nouvelle taille (hauteur +3)', (await txtOf(p, '#hw-ghost')).includes('6 × 12') && !(await overlaps()), await txtOf(p, '#hw-ghost'));
  await p.mouse.up(); await p.waitForTimeout(150);
  const gw = (await geo('wsjf')).split(','), gk = (await geo('kpi-next')).split(',').map(Number);
  ok('Agrandir vers le haut sous un composant : il est poussé en dessous, sans chevauchement', gw[3] === '12' && !(await overlaps()), (await geo('wsjf')) + ' | ' + (await geo('kpi-next')));
  ok('Annonce du résultat après le geste', (await live()).includes('« Top 5 WSJF » : colonne'), await live());
  await p.keyboard.press('Control+z'); await p.waitForTimeout(150);
  ok('Ctrl + Z annule d’un coup tout le geste', (await geo('wsjf')) === '4,5,6,9' && (await geo('kpi-next')) === '4,0,3,5', await geo('wsjf') + ' | ' + await geo('kpi-next'));
  // Conflit avec la barre de saisie : la poignée haute ne la recouvre que sur le liseré ; les boutons restent cliquables
  const box = await p.$eval('[data-hw="wsjf"]', x => { const r = x.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width }; });
  await p.mouse.move(box.l + 60, box.t + 3);
  ok('Liseré supérieur (3 px) : poignée de redimensionnement', await p.evaluate(({ x, y }) => document.elementFromPoint(x, y).classList.contains('hw-rz-n'), { x: box.l + 60, y: box.t + 3 }));
  ok('Barre de saisie : sous le liseré (y ≥ 12 px) on retrouve la barre, pour déplacer', await p.evaluate(({ x, y }) => !!document.elementFromPoint(x, y).closest('.hw-bar'), { x: box.l + 60, y: box.t + 16 }));
  ok('Boutons de la barre (Retirer) : jamais recouverts par un coin ou un bord', await p.$eval('[data-hw="wsjf"] [data-act="hw-del"]', x => { const r = x.getBoundingClientRect(); return [[.1, .1], [.9, .1], [.9, .9], [.5, .5], [.95, .5]].every(([a, b]) => document.elementFromPoint(r.left + r.width * a, r.top + r.height * b).closest('[data-act="hw-del"]')); }));
  await p.click('#hw-done');
  // Clavier : Maj + flèche haut / gauche rétrécit (bord bas / droit), Alt + Maj + flèche haut / gauche agrandit par le haut / la gauche
  await fresh();
  await p.focus('[data-hw="wsjf"]');
  await p.keyboard.press('Shift+ArrowUp'); await p.keyboard.press('Shift+ArrowLeft');
  let gk1 = await gnum('wsjf');
  ok('Maj + flèche haut / gauche : rétrécit par le bas et la droite (comportement inchangé : colonne de départ fixe, largeur -1)', gk1[0] === 4 && gk1[2] === 5 && gk1[3] <= 9, await geo('wsjf'));
  await p.keyboard.press('Alt+Shift+ArrowUp'); await p.keyboard.press('Alt+Shift+ArrowLeft');
  g = await gnum('wsjf');
  ok('Alt + Maj + flèche haut / gauche : agrandit par le haut (+1 ligne) et la gauche (+1 colonne), droite fixe', g[3] === gk1[3] + 1 && g[0] === gk1[0] - 1 && g[2] === gk1[2] + 1 && g[0] + g[2] === gk1[0] + gk1[2] && !(await overlaps()), await geo('wsjf'));
  ok('Annonce fidèle de la nouvelle place', (await live()).includes(`colonne ${g[0] + 1}, ligne ${g[1] + 1}, largeur ${g[2]}, hauteur ${g[3]}`), await live());
  await p.keyboard.press('Alt+Shift+ArrowDown'); await p.keyboard.press('Alt+Shift+ArrowRight');
  g = await gnum('wsjf');
  ok('Alt + Maj + flèche bas / droite : rétrécit par le haut (-1 ligne) et la gauche (-1 colonne)', g[0] === gk1[0] && g[2] === gk1[2] && g[3] <= gk1[3] + 1, await geo('wsjf') + ' (avant : ' + gk1 + ')');
  const gAvant = await geo('wsjf'); await p.keyboard.press('Control+Alt+Shift+ArrowUp');
  ok('Ctrl + Alt + Maj (AltGr) : sans effet', (await geo('wsjf')) === gAvant, await geo('wsjf'));
  await fresh([G2('wsjf', 0, 0, 6, 9)]);
  await p.focus('[data-hw="wsjf"]'); await p.keyboard.press('Alt+Shift+ArrowUp');
  ok('Au bord de la grille : rien ne bouge, la raison est annoncée', (await geo('wsjf')) === '0,0,6,9' && (await live()).includes('ne peut pas aller plus loin'), await geo('wsjf') + ' | ' + await live());
  ok('L’aide du mode édition documente Alt + Maj', (await p.textContent('#hw-help')).includes('Alt + Maj'));
  await p.click('#hw-done'); await p.setViewportSize({ width: 1366, height: 900 });

  // 14f. Défilement automatique pendant un glissement, Échap annule
  await p.setViewportSize({ width: 1366, height: 560 });
  await seed(null); await p.click('#hw-edit'); await p.waitForTimeout(150);
  await p.evaluate(() => homeBox('kpi-backlog').scrollIntoView({ block: 'center' })); await p.waitForTimeout(100);
  const sy0 = await p.evaluate(() => scrollY), bb = await p.$eval('[data-hw="kpi-backlog"]', x => { const r = x.getBoundingClientRect(); return { l: r.left, t: r.top }; });
  await p.mouse.move(bb.l + 14, bb.t + 10); await p.mouse.down(); await p.mouse.move(bb.l + 40, bb.t + 50, { steps: 3 }); await p.mouse.move(bb.l + 60, 550, { steps: 5 });
  await p.waitForTimeout(700);
  const sy1 = await p.evaluate(() => scrollY);
  ok('Près du bord bas de la fenêtre, la page défile toute seule pendant le glissement', sy1 > sy0 + 50, `${sy0} -> ${sy1}`);
  ok('Pendant un glissement, les messages sont masqués (ils ne couvrent pas les poignées)', await p.evaluate(() => { toast('Essai'); return getComputedStyle($('#toast')).display === 'none'; }));
  await p.mouse.move(bb.l + 60, 20, { steps: 4 }); await p.waitForTimeout(700);
  ok('Près du bord haut (sous le bandeau), la page remonte toute seule', await p.evaluate(() => scrollY) < sy1 - 50, `${sy1} -> ${await p.evaluate(() => scrollY)}`);
  await p.keyboard.press('Escape'); await p.mouse.up(); await p.waitForTimeout(150);
  ok('Échap annule le geste : rien n’est modifié, plus de fantôme, messages de retour', await world(() => S.home.layout === null) && await p.locator('#hw-ghost').count() === 0 && await p.evaluate(() => getComputedStyle($('#toast')).display !== 'none'));
  await p.click('#hw-done'); await p.setViewportSize({ width: 1366, height: 900 });

  // 14g. Annuler / Rétablir : Ctrl + Z, Ctrl + Y, Ctrl + Maj + Z et boutons ; jamais dans un champ de saisie
  await seed({ layout: [G('kpi-next', 0, 0, 3, 5), G('wsjf', 3, 0, 4, 9)] });
  await p.click('#hw-edit');
  ok('Au début de l’édition : Annuler et Rétablir sont désactivés', await p.locator('#hw-undo[disabled]').count() === 1 && await p.locator('#hw-redo[disabled]').count() === 1);
  await p.focus('[data-hw="kpi-next"]'); await p.keyboard.press('Control+ArrowRight');
  ok('Une modification : Annuler devient disponible', await p.locator('#hw-undo:not([disabled])').count() === 1 && await p.locator('#hw-redo[disabled]').count() === 1 && await world(() => HOME_UI.hist.past.length) === 1, await world(() => HOME_UI.hist.past.length));
  await p.focus('[data-hw="kpi-next"]'); await p.keyboard.press('Control+z');
  ok('Ctrl + Z annule la dernière modification', (await geo('kpi-next')).startsWith('0,') && (await live()).includes('Modification annulée'), await geo('kpi-next'));
  await p.keyboard.press('Control+y');
  ok('Ctrl + Y la rétablit', (await geo('kpi-next')).startsWith('3,'), await geo('kpi-next'));
  await p.keyboard.press('Control+z'); await p.keyboard.press('Control+Shift+z');
  ok('Ctrl + Maj + Z rétablit aussi', (await geo('kpi-next')).startsWith('3,'), await geo('kpi-next'));
  await p.click('#hw-undo');
  ok('Bouton Annuler', (await geo('kpi-next')).startsWith('0,') && await p.locator('#hw-redo:not([disabled])').count() === 1);
  await p.click('#hw-redo');
  ok('Bouton Rétablir', (await geo('kpi-next')).startsWith('3,'));
  await p.click('[data-hw="kpi-next"] [data-act="hw-del"]');
  ok('Retirer est une étape annulable', !(await layout()).includes('kpi-next') && (await p.keyboard.press('Control+z'), (await layout()).includes('kpi-next')));
  await p.click('[data-act="hw-reset"]'); await confirmOk(); await p.waitForSelector('#modal-root .modal-back', { state: 'detached' });
  ok('« Rétablir l’Accueil par défaut » est annulable', await world(() => S.home.layout === null) && (await p.keyboard.press('Control+z'), (await layout()).includes('wsjf')));
  await p.click('#hw-add-btn'); await p.fill('#hw-q', 'abc');
  const nPast = await world(() => HOME_UI.hist.past.length), keep = await world(() => JSON.stringify(S.home.layout));
  await p.keyboard.press('Control+z'); await p.keyboard.press('Control+y');
  ok('Dans le champ de recherche, Ctrl + Z / Ctrl + Y ne touchent pas à la disposition', await world(() => JSON.stringify(S.home.layout)) === keep && await world(() => HOME_UI.hist.past.length) === nPast);
  await p.click('#hw-done'); await p.click('#hw-edit');
  ok('L’historique s’efface à la fermeture du mode édition (et n’est jamais dans S)', await p.locator('#hw-undo[disabled]').count() === 1 && !JSON.stringify(await world(() => S)).includes('"hist"'));
  await p.click('#hw-done');

  // 14h. Ajout : visible, mis en évidence, focus, annoncé
  await seed(null); await p.click('#hw-edit'); await p.click('#hw-add-btn');
  await p.click('#home-add [data-act="hw-add"][data-id="met:cycle"]'); await p.waitForTimeout(900);
  const inView = await p.$eval('[data-hw="met:cycle"]', x => { const r = x.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  ok('Ajout : le composant est dans la fenêtre (la page a défilé jusqu’à lui)', inView);
  ok('Ajout : mis en évidence, focus dessus, annoncé', await p.locator('[data-hw="met:cycle"].hw-new').count() === 1 && await world(() => document.activeElement.dataset.hw) === 'met:cycle' && (await live()).includes('« Cycle time » ajouté : colonne'), await live());
  await p.click('#hw-done');

  // 14i. Préréglages
  const pre = await world(() => HOME_PRESETS.map(pr => {
    const lay = homePresetLayout(pr);
    if (!lay) return { id: pr.id, def: true };
    const ids = pr.items.map(i => i[0]), same = lay.length === pr.items.length && pr.items.every(([id, x, y, w, h]) => { const e = lay.find(q => q.id === id); return e && e.x === x && e.y === y && e.w === w && e.h === h; });
    const hitAny = lay.some((a, i) => lay.some((b, j) => i < j && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
    return { id: pr.id, known: ids.every(i => HOME_STATIC.has(i) && !i.startsWith('item:')), same, hitAny, inGrid: lay.every(e => e.x + e.w <= 12 && e.w >= homeMin(e.id)[0] && e.h >= homeMin(e.id)[1]) };
  }));
  ok('Cinq préréglages : Par défaut, Pilotage d’équipe, Sprint, Discovery, Releases et prévisibilité', JSON.stringify(await world(() => HOME_PRESETS.map(x => x.label))) === '["Par défaut","Pilotage d’équipe","Sprint","Discovery","Releases et prévisibilité"]');
  ok('Préréglages : composants du catalogue seulement, géométrie inchangée par le nettoyage, dans la grille, sans chevauchement', pre.filter(x => !x.def).length === 4 && pre.filter(x => !x.def).every(x => x.known && x.same && !x.hitAny && x.inGrid), JSON.stringify(pre));
  await seed({ layout: [G('wsjf', 0, 0, 4, 9)] }); await p.click('#hw-edit'); await p.click('#hw-pre-btn');
  ok('Menu « Préréglages » : une ligne par préréglage avec son explication', await p.locator('#home-presets [data-act="hw-preset"]').count() === 5 && await p.getAttribute('#hw-pre-btn', 'aria-expanded') === 'true');
  for (const id of ['equipe', 'sprint', 'discovery', 'releases']) {
    await p.click(`#home-presets [data-act="hw-preset"][data-id="${id}"]`); await p.waitForSelector('#modal-root .modal-back');
    const asked = (await txtOf(p, '#modal-root')).includes('sera remplacée');
    await p.click('#modal-root .btn:has-text("Annuler")'); await p.waitForSelector('#modal-root .modal-back', { state: 'detached' });
    const untouched = (await layout()).join() === 'wsjf';
    await p.click(`#home-presets [data-act="hw-preset"][data-id="${id}"]`); await confirmOk(); await p.waitForSelector('#modal-root .modal-back', { state: 'detached' }); await p.waitForTimeout(250);
    const want = await p.evaluate(i => homePresetLayout(HOME_PRESETS.find(x => x.id === i)).map(e => e.id).join(), id);
    const got = (await layout()).join(), domHit = await p.$$eval('.home-board > *', l => l.some((a, i) => l.some((b, j) => { if (i >= j) return false; const r = a.getBoundingClientRect(), s = b.getBoundingClientRect(); return r.left < s.right - 1 && s.left < r.right - 1 && r.top < s.bottom - 1 && s.top < r.bottom - 1; })));
    ok(`Préréglage « ${id} » : confirmation demandée, annulée sans effet, appliqué ensuite sans chevauchement à l’écran`, asked && untouched && got === want && !domHit && await world(() => document.documentElement.scrollWidth <= window.innerWidth), `${got} | ${domHit}`);
    await p.keyboard.press('Control+z'); await p.waitForTimeout(100);
    ok(`Préréglage « ${id} » : annulé par Ctrl + Z`, (await layout()).join() === 'wsjf');
    if (!await p.locator('#home-presets').count()) await p.click('#hw-pre-btn');
  }
  await p.click('#home-presets [data-act="hw-preset"][data-id="defaut"]'); await confirmOk(); await p.waitForSelector('#modal-root .modal-back', { state: 'detached' });
  ok('Préréglage « Par défaut » : l’Accueil d’origine (disposition par défaut)', await world(() => S.home.layout === null));
  await p.keyboard.press('Control+z');
  ok('… et il s’annule', (await layout()).join() === 'wsjf');
  await p.click('#hw-done');
  // 14j. Dashboards enregistrés (S.home.saved)
  await p.click('[data-act="hw-edit"]'); await p.click('#hw-pre-btn');
  ok('Dashboards : « Mes dashboards » vide au départ', await p.locator('#home-saved-none').count() === 1);
  const layBefore = await world(() => JSON.stringify(S.home.layout));
  await p.click('#hw-save'); await p.waitForSelector('#hw-name'); await p.fill('#hw-name', 'Revue du lundi'); await p.click('.modal-back footer .primary');
  await p.waitForSelector('#modal-root .modal-back', { state: 'detached' });
  ok('Dashboard enregistré sous son nom, disposition copiée', await world(() => S.home.saved.length === 1 && S.home.saved[0].name === 'Revue du lundi' && JSON.stringify(S.home.saved[0].layout) === JSON.stringify(S.home.layout)) && await p.locator('#home-saved li').count() === 1);
  await p.click('#hw-save'); await p.waitForSelector('#hw-name'); await p.fill('#hw-name', 'revue du LUNDI'); await p.click('.modal-back footer .primary');
  await p.waitForTimeout(200); await p.click('.modal-back footer button:first-child').catch(() => {});
  ok('Nom en double refusé', await world(() => S.home.saved.length === 1));
  await p.click('#home-presets [data-act="hw-preset"][data-id="sprint"]'); await confirmOk(); await p.waitForSelector('#modal-root .modal-back', { state: 'detached' });
  ok('Préréglage appliqué : les dashboards enregistrés sont conservés', await world(() => S.home.saved.length === 1));
  if (!await p.locator('#home-presets').count()) await p.click('#hw-pre-btn');
  await p.click('[data-act="hw-saved-apply"]'); await confirmOk(); await p.waitForSelector('#modal-root .modal-back', { state: 'detached' });
  ok('Dashboard appliqué : retour à la disposition enregistrée', await world(() => JSON.stringify(S.home.layout)) === layBefore);
  if (!await p.locator('#home-presets').count()) await p.click('#hw-pre-btn');
  await p.click('[data-act="hw-saved-ren"]'); await p.waitForSelector('#hw-name'); await p.fill('#hw-name', 'Lundi'); await p.click('.modal-back footer .primary');
  await p.waitForSelector('#modal-root .modal-back', { state: 'detached' });
  ok('Dashboard renommé', await world(() => S.home.saved[0].name === 'Lundi'));
  const svc = await world(() => homeClean({ u: 2, layout: null, saved: [{ id: 'a', name: ' X ', layout: [{ id: 'wsjf', x: 0, y: 0, w: 6, h: 9 }] }, { id: 'a', name: 'dup', layout: null }, { id: 'b!', name: 'Y', layout: null }, { id: 'c', name: '', layout: null }, { id: 'd', name: 'Z', layout: 5 }] }).saved);
  ok('Nettoyage : doublons, ids et noms invalides écartés, disposition recadrée', svc.length === 1 && svc[0].name === 'X' && svc[0].layout[0].id === 'wsjf', JSON.stringify(svc));
  await p.click('[data-act="hw-saved-del"]'); await confirmOk(); await p.waitForSelector('#modal-root .modal-back', { state: 'detached' });
  ok('Dashboard supprimé : plus de clé « saved »', await world(() => !('saved' in S.home)));
  await p.click('#hw-done');
  // Conversion des dispositions de la première version (lignes de 84 px) et marque de l'unité
  const cv = await world(() => ({ old: homeClean({ layout: [{ id: 'kpi-next', x: 0, y: 0, w: 3, h: 2 }] }), nu: homeClean({ u: 2, layout: [{ id: 'kpi-next', x: 0, y: 0, w: 3, h: 5 }] }), min: homeClean({ u: 2, layout: [{ id: 'wsjf', x: 0, y: 0, w: 1, h: 1 }] }) }));
  ok('Disposition de la première version convertie (h 2 → 4 lignes), unité marquée', cv.old.layout[0].h === 4 && cv.old.u === 2 && cv.nu.layout[0].h === 5 && cv.nu.u === 2, JSON.stringify(cv));
  ok('Tailles minimales appliquées au nettoyage (carte de détail : 4 colonnes, 3 lignes)', cv.min.layout[0].w === 4 && cv.min.layout[0].h === 3, JSON.stringify(cv.min));
  await p.setViewportSize({ width: 1366, height: 900 });

  // 15. Aucune écriture vers Jira
  const log = await readLog();
  ok('Aucune requête vers Jira ni écriture : l’Accueil est en lecture seule', !log.some(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint'), JSON.stringify(log.filter(l => l.p.startsWith('/jira/')).slice(0, 3)));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
async function txtOf(p, sel) { return ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim(); }
