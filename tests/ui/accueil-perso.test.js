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
  const layout = () => p.evaluate(() => S.home.layout && S.home.layout.map(e => e.id + ':' + e.size));
  const order = () => p.$$eval('#view [data-hw]', l => l.map(x => x.dataset.hw));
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
    && await p.locator('#home-kpis').count() === 0 && await p.locator('.home-head #home-todo').count() === 1);
  ok('Bouton « Personnaliser l’Accueil » hors du bandeau de salutation', await p.locator('#hw-edit').count() === 1 && await p.locator('.home-head #hw-edit').count() === 0);
  await seed(null);
  ok('Disposition par défaut : layout null, À faire dans le bandeau', await world(() => S.home.layout === null) && await p.locator('.home-head .home-hi #home-day ~ #home-todo').count() === 1);
  ok('Rangée des 5 tuiles dans l’ordre d’origine', JSON.stringify(await p.$$eval('#home-kpis > .home-kpi', l => l.map(x => x.id))) === '["kpi-backlog","kpi-sprint","kpi-health","kpi-next","kpi-discovery"]');
  ok('Grille des cartes dans l’ordre d’origine', JSON.stringify(await p.$$eval('.home-grid > .home-card', l => l.map(x => x.id))) === '["home-changes","home-health","home-sprint","home-wsjf","home-milestones","home-discovery"]',
    JSON.stringify(await p.$$eval('.home-grid > .home-card', l => l.map(x => x.id))));
  ok('Pas de bordure d’édition hors du mode « Personnaliser »', await p.locator('.hw').count() === 0 && await p.locator('#home-edit').count() === 0);

  // 2. Mode édition : rien ne change tant qu'on ne modifie rien
  await p.click('#hw-edit');
  ok('Édition : panneau nommé, focus dessus, Terminer et Rétablir présents', await p.locator('#home-edit[aria-labelledby="home-edit-h"]').count() === 1 && await world(() => document.activeElement.id) === 'home-edit-h'
    && await p.locator('#hw-done').count() === 1 && await p.locator('[data-act="hw-reset"]').count() === 1);
  ok('Édition : un cadre par composant, 13 au total, contenu rendu inactif', await p.locator('.hw').count() === 13 && await p.locator('.hw .hw-body[inert]').count() === 13 && await world(() => S.home.layout === null));
  ok('Chaque composant a Monter, Descendre, Retirer et un nom accessible', await p.locator('.hw [data-act="hw-move"]').count() === 26 && await p.locator('.hw [data-act="hw-del"]').count() === 13
    && (await p.getAttribute('[data-hw="wsjf"]', 'aria-label')).startsWith('Top 5 WSJF, carte, position 11 sur 13'));
  ok('Basculer tuile / carte seulement quand le composant sait les deux', await p.locator('[data-hw="kpi-health"] [data-act="hw-size"]').count() === 1 && await p.locator('[data-hw="wsjf"] [data-act="hw-size"]').count() === 0);

  // 3. Ordre au clavier, focus conservé, annonce
  await p.focus('[data-hw="kpi-health"] [data-act="hw-move"][data-dir="-1"]'); await p.keyboard.press('Enter');
  ok('Monter au clavier : disposition enregistrée, tuile Santé avant Prochain sprint', (await layout()).slice(0, 4).join() === 'todo:card,kpi-backlog:tile,kpi-health:tile,kpi-sprint:tile');
  ok('Focus conservé sur le bouton Monter de la tuile déplacée', await world(() => document.activeElement.dataset.act + document.activeElement.closest('[data-hw]').dataset.hw) === 'hw-movekpi-health');
  ok('Annonce de la nouvelle position', (await live()).includes('« Santé du backlog (tuile) » : position 3 sur 13'), await live());
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  ok('Monter jusqu’en haut : première place, puis annonce « déjà en premier »', (await layout())[0] === 'kpi-health:tile' && (await live()).includes('est déjà en premier'), (await layout()).join());
  await p.focus('[data-hw="kpi-health"] [data-act="hw-move"][data-dir="1"]'); await p.keyboard.press('Enter');
  ok('Descendre au clavier', (await layout()).slice(0, 3).join() === 'todo:card,kpi-health:tile,kpi-backlog:tile', (await layout()).join());

  // 4. Taille
  await p.click('[data-hw="kpi-health"] [data-act="hw-size"]');
  ok('En carte : la tuile passe dans une grille de cartes', (await layout()).includes('kpi-health:card') && await p.locator('.home-grid [data-hw="kpi-health"] #kpi-health').count() === 1 && await p.locator('#home-kpis [data-hw="kpi-health"]').count() === 0);
  ok('Séquences : tuiles, carte seule, tuiles, sans réordonner', JSON.stringify(await p.$$eval('#view > .home-kpis, #view > .home-grid', l => l.map(g => g.className.split(' ')[0] + ':' + [...g.children].map(c => c.dataset.hw).join('+'))))
    === '["home-grid:kpi-health","home-kpis:kpi-backlog+kpi-sprint+kpi-next+kpi-discovery","home-grid:changes+health+sprint-active+sprint+wsjf+milestones+discovery"]',
    JSON.stringify(await p.$$eval('#view > .home-kpis, #view > .home-grid', l => l.map(g => g.className.split(' ')[0] + ':' + [...g.children].map(c => c.dataset.hw).join('+')))));
  ok('Focus conservé sur le bouton de taille, annonce', await world(() => document.activeElement.dataset.act) === 'hw-size' && (await live()).includes('affiché en carte'));
  await p.click('[data-hw="kpi-health"] [data-act="hw-size"]');
  ok('Retour en tuile', (await layout()).includes('kpi-health:tile'));

  // 5. Retirer, puis ajouter (panneau, recherche, déjà affiché)
  await p.click('[data-hw="wsjf"] [data-act="hw-del"]');
  ok('Retirer : composant supprimé, enregistré, annoncé', !(await layout()).some(x => x.startsWith('wsjf:')) && await p.locator('[data-hw="wsjf"]').count() === 0 && (await live()).includes('« Top 5 WSJF » retiré'));
  ok('Focus après retrait : sur le composant suivant', await world(() => document.activeElement.dataset.hw) === 'milestones');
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
  ok('Ajouter : composant rangé en dernier, taille par défaut, chip « Déjà affiché », focus dans la recherche', (await layout()).slice(-1)[0] === 'wsjf:card' && await p.locator('#home-add [data-hwq]:has-text("Top 5 WSJF") .home-add-done').count() === 1
    && await world(() => document.activeElement.id) === 'hw-q' && (await live()).includes('« Top 5 WSJF » ajouté à la fin'));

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
  ok('Indicateur en carte : titre, « Pour décider », bouton vers Pilotage', await p.locator('.home-grid #home-met-cycle h3').count() === 1 && (await txtOf(p, '#home-met-cycle')).includes('Pour décider : En combien de temps livre-t-on une fois le travail commencé ?')
    && await p.locator('#home-met-cycle [data-tab="pilot"]').count() === 1);
  // Un indicateur calculé avec données : voyant et cible repris de Pilotage
  await world(() => { S.metrics.calc.size = { target: 1, threshold: 2, hidden: true, types: [] }; S.home.layout.push({ id: 'met:size', size: 'tile' }); save(); render(); });
  ok('Indicateur masqué dans Pilotage : toujours affichable sur l’Accueil', await p.locator('#home-met-size').count() === 1);
  ok('Jamais par personne : aucun nom d’assigné dans les indicateurs', !/assign|auteur/i.test(await txtOf(p, '#home-met-throughput') + await txtOf(p, '#home-met-size')));

  // 7. Indicateurs saisis
  await seed({ layout: [{ id: 'item:ad', size: 'tile' }, { id: 'item:ad2', size: 'card' }, { id: 'item:zz', size: 'card' }, { id: 'kpi-discovery', size: 'tile' }] }, [item({}), item({ id: 'ad2', name: 'Usage <b>xss</b>', persp: 'tech', readings: [] })]);
  ok('Indicateur saisi en tuile : dernier relevé, voyant, texte échappé', /40 %/.test(await txtOf(p, '#home-item-ad')) && /À surveiller/.test(await txtOf(p, '#home-item-ad')) && await p.locator('#home-item-ad2 b').count() === 0);
  ok('Indicateur saisi sans relevé en carte : « Aucun relevé »', (await txtOf(p, '#home-item-ad2')).includes('Aucun relevé') && (await txtOf(p, '#home-item-ad2')).includes('Usage <b>xss</b>'));
  ok('Identifiant d’indicateur inconnu : ignoré à l’affichage', await p.locator('#home-item-zz').count() === 0 && (await layout()).includes('item:zz:card'));
  await p.click('#hw-edit');
  ok('Édition : l’indicateur introuvable est signalé avec son bouton Retirer', await p.locator('[data-hw="item:zz"].hw-lost').count() === 1 && (await txtOf(p, '[data-hw="item:zz"]')).includes('Cet indicateur n’existe plus'));
  await p.click('#hw-add-btn');
  ok('Mes indicateurs : les indicateurs saisis non archivés sont proposés', await p.locator('#home-add [data-hwg] h4:text("Mes indicateurs")').count() === 1 && await p.locator('#home-add [data-hwq]:has-text("Adoption mobile")').count() === 1);
  await p.click('#hw-done');
  await world(() => { S.metrics.items[0].archived = true; save(); render(); });
  ok('Indicateur archivé : disparaît de l’Accueil sans plantage, reste dans la disposition', await p.locator('#home-item-ad').count() === 0 && (await layout()).includes('item:ad:tile'));
  await world(() => { S.metrics.items[0].archived = false; save(); render(); });
  ok('Désarchivé : il revient à sa place', await p.locator('#home-item-ad').count() === 1);
  await world(() => { S.metrics.items = []; save(); render(); });
  ok('Indicateurs supprimés : Accueil intact', await p.locator('#home-item-ad, #home-item-ad2').count() === 0 && await p.locator('#kpi-discovery').count() === 1);
  await p.click('#hw-edit'); await p.click('[data-hw="item:ad"] [data-act="hw-del"]');
  ok('Retrait d’un indicateur disparu', !(await layout()).includes('item:ad:tile'));
  await p.click('#hw-done');

  // 8. Glisser-déposer (fenêtre assez haute : aucun défilement pendant le geste)
  await p.setViewportSize({ width: 1366, height: 1500 });
  await seed({ layout: [{ id: 'kpi-backlog', size: 'tile' }, { id: 'kpi-sprint', size: 'tile' }, { id: 'kpi-next', size: 'tile' }, { id: 'wsjf', size: 'card' }, { id: 'milestones', size: 'card' }] });
  await p.click('#hw-edit');
  await p.dragAndDrop('[data-hw="kpi-next"]', '[data-hw="kpi-backlog"]', { targetPosition: { x: 8, y: 40 } });
  ok('Glisser-déposer avant un composant', (await layout()).join() === 'kpi-next:tile,kpi-backlog:tile,kpi-sprint:tile,wsjf:card,milestones:card', (await layout()).join());
  await p.dragAndDrop('[data-hw="kpi-next"]', '[data-hw="milestones"]', { targetPosition: { x: 8, y: 40 } });
  ok('Glisser-déposer d’une tuile entre les cartes : ordre exact, sans réordonner', (await layout()).join() === 'kpi-backlog:tile,kpi-sprint:tile,wsjf:card,kpi-next:tile,milestones:card', (await layout()).join());
  await p.dragAndDrop('[data-hw="kpi-backlog"]', '#hw-end');
  ok('Déposer sur la zone « fin » : en dernier', (await layout()).slice(-1)[0] === 'kpi-backlog:tile', (await layout()).join());
  ok('Annonce du déplacement', (await live()).includes('déplacé'));
  ok('Cadre déplacé retrouvé, focus sur son bouton', await world(() => !!document.activeElement.closest('[data-hw]') && document.activeElement.closest('[data-hw]').dataset.hw) === 'kpi-backlog');
  await p.click('#hw-done');

  await p.setViewportSize({ width: 1366, height: 900 });
  // 9. Persistance après rechargement
  await p.reload(); await p.waitForSelector('nav.tabs');
  ok('Disposition retrouvée après rechargement', (await layout() || []).join() === 'kpi-sprint:tile,wsjf:card,kpi-next:tile,milestones:card,kpi-backlog:tile', String(await layout()));

  // 10. Sans backlog avec une disposition personnalisée
  await world(() => { loadState({ version: 2, home: { layout: [{ id: 'kpi-sprint', size: 'tile' }, { id: 'discovery', size: 'card' }, { id: 'todo', size: 'card' }] } }); tab = 'home'; render(); });
  ok('Sans backlog : invitation à lire Jira, composants dépendant de Jira absents, les autres affichés',
    await p.locator('#home-discovery').count() === 1 && await p.locator('#kpi-sprint').count() === 0 && await p.locator('.home-wide #home-todo').count() === 1);
  await p.click('#hw-edit');
  ok('Sans backlog en édition : composant Jira conservé, avec son explication', await p.locator('[data-hw="kpi-sprint"]').count() === 1 && (await txtOf(p, '[data-hw="kpi-sprint"]')).includes('après la lecture du backlog Jira'));
  await p.click('#hw-done');
  await seed({ layout: [{ id: 'kpi-next', size: 'tile' }, { id: 'todo', size: 'card' }] });
  ok('À faire déplaçable : plus dans le bandeau quand il n’est pas premier', await p.locator('.home-head #home-todo').count() === 0 && await p.locator('.home-wide #home-todo').count() === 1);
  await seed({ layout: [{ id: 'todo', size: 'card' }, { id: 'kpi-next', size: 'tile' }] });
  ok('À faire en tête : dans le bandeau, comme avant', await p.locator('.home-head #home-todo').count() === 1);

  // 11. Écran vide, rétablir
  await seed({ layout: [] });
  ok('Accueil vide : message clair et bouton d’ajout', (await txtOf(p, '#home-empty')).includes('Votre Accueil est vide.') && await p.locator('#home-empty [data-act="hw-edit-add"]').count() === 1 && await p.locator('.home-head #home-todo').count() === 0);
  await p.click('#home-empty [data-act="hw-edit-add"]');
  ok('Bouton d’ajout de l’écran vide : édition et panneau d’ajout ouverts', await p.locator('#home-add').count() === 1 && await world(() => document.activeElement.id) === 'hw-q');
  await p.click('#home-add [data-act="hw-add"][data-id="discovery"]');
  ok('Ajout depuis un Accueil vide', (await layout()).join() === 'discovery:card' && await p.locator('#home-empty').count() === 0);
  await p.click('[data-act="hw-reset"]'); await p.waitForSelector('#modal-root .modal-back');
  ok('Rétablir : confirmation demandée avant', (await txtOf(p, '#modal-root')).includes('Rétablir l’Accueil par défaut') && await world(() => S.home.layout !== null));
  await p.click('#modal-root .btn:has-text("Annuler")');
  ok('Annuler : rien ne change', (await layout()).join() === 'discovery:card');
  await p.click('[data-act="hw-reset"]'); await confirmOk();
  await p.waitForSelector('#modal-root .modal-back', { state: 'detached' });
  ok('Confirmer : disposition par défaut, 13 composants, annoncé', await world(() => S.home.layout === null) && await p.locator('.hw').count() === 13 && (await live()).includes('Accueil par défaut rétabli'));
  await p.click('#hw-done');
  ok('Après rétablissement : l’Accueil d’origine', await p.locator('.home-head #home-todo').count() === 1 && await p.locator('#home-kpis > .home-kpi').count() === 5);

  // 12. homeClean : données anciennes ou corrompues
  const hc = await world(() => {
    const t = v => JSON.stringify(homeClean(v));
    return [t(undefined), t(null), t('x'), t({}), t({ layout: 'x' }), t({ layout: [{ id: 'wsjf', size: 'tile' }, { id: 'wsjf', size: 'card' }, { id: 'kpi-next', size: 'zzz' }, { id: 'met:cycle', size: 'card' }, { id: 'bad id', size: 'card' }, { id: 'item:x', size: 'tile' }, { id: 7 }, null, 'x', { id: 'a'.repeat(101) }, { id: 'item:y', size: 'nimporte' }] }),
      homeClean({ layout: Array.from({ length: 90 }, (_, k) => ({ id: 'item:i' + k, size: 'card' })) }).layout.length, t({ layout: [], autre: 1 })];
  });
  ok('homeClean : absent, nul, texte, objet vide ou disposition invalide → disposition par défaut', hc.slice(0, 5).every(x => x === '{"layout":null}'), hc.slice(0, 5).join(' '));
  ok('homeClean : doublons et identifiants invalides écartés, taille invalide ramenée à la taille par défaut, identifiants inconnus conservés',
    hc[5] === '{"layout":[{"id":"wsjf","size":"card"},{"id":"kpi-next","size":"tile"},{"id":"met:cycle","size":"card"},{"id":"item:x","size":"tile"},{"id":"item:y","size":"card"}]}', hc[5]);
  ok('homeClean : 60 composants au plus', hc[6] === 60);
  ok('homeClean : disposition vide conservée (Accueil volontairement vide)', hc[7] === '{"layout":[]}');
  await world(() => { loadState({ version: 2 }); });
  ok('État neuf : S.home.layout vaut null', await world(() => JSON.stringify(S.home) === '{"layout":null}'));

  // 13. Sauvegardes et synchronisation entre postes
  await world(() => { loadState({ version: 2, home: { layout: [{ id: 'kpi-next', size: 'tile' }] } }); });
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
