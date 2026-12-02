// Onglet Opportunités (menu Discovery) : de l'objectif aux idées, arbre au clavier, états vides, saisie en place,
// échappement, forme contrôlée (oppClean), sauvegarde, synchronisation ; aucune écriture vers Jira ni appel à l'IA.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/opportunites', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const log = async () => (await fetch(ORIGIN + '/__test/log')).json();
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1366, height: 900 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const confirm = () => p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  const tab = async t => { const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ').trim();
  const nodes = () => p.evaluate(() => S.opp.nodes);
  const byText = async t => (await nodes()).find(n => n.text === t);
  const row = t => p.locator('.opp-row:has(> .opp-txt)', { hasText: t }).first();
  const item = t => row(t).locator('xpath=..');
  const addTop = async t => { await p.locator('[data-act="opp-add"][data-kind="opp"]:not([data-id])').first().click(); await p.fill('[data-opp-in="add"]', t); await p.keyboard.press('Enter'); };

  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');

  // 1. Menu, état sans objectif
  ok('Menu Discovery : Cadrage, Entretiens, Plan d’exploration, Expériences dans cet ordre', (await p.$$eval('nav.tabs .tab-group[data-group="discovery"] button[data-tab]', bs => bs.map(x => x.dataset.tab).join(','))) === 'discovery,interviews,opportunities,experiences');
  ok('Entrée « Plan d’exploration » : libellé et libellé court', (await p.textContent('nav.tabs button[data-tab="opportunities"]')).trim() === 'Plan d’exploration' && await p.getAttribute('nav.tabs button[data-tab="opportunities"]', 'data-short') === 'Exploration');
  ok('État de départ : S.opp vide', await p.evaluate(() => S.opp.outcome.text === '' && S.opp.nodes.length === 0));
  await tab('opportunities');
  ok('Titre du menu : « Discovery · Exploration »', (await txt('nav.tabs .tab-group[data-group="discovery"] .tab-group-btn')).includes('Exploration'));
  const sub = await txt('.page-head-sub');
  ok('Aide courte, sans jargon', sub === 'De l’objectif aux tests : ce que vous voulez changer, les problèmes à résoudre pour y arriver, les idées, et comment vous les vérifiez.' && !/opportunity solution tree/i.test(await txt('#view')), sub);
  ok('Sans objectif : invitation à le définir', (await txt('#view .opp-hero')).includes('Quel changement voulez-vous obtenir') && await p.locator('[data-opp-in="outcome"]').count() === 1 && await p.locator('.opp-tree').count() === 0);
  await p.screenshot({ path: SHOT + '/01-vide.png' });
  await p.fill('[data-opp-in="outcome"]', '   '); await p.keyboard.press('Enter');
  ok('Objectif vide refusé', await p.evaluate(() => S.opp.outcome.text === ''));

  // 2. Objectif puis premier problème
  await p.fill('[data-opp-in="outcome"]', 'Réduire de moitié les abandons de panier'); await p.keyboard.press('Enter');
  ok('Objectif enregistré', await p.evaluate(() => S.opp.outcome.text === 'Réduire de moitié les abandons de panier'));
  ok('Arbre affiché : role="tree", objectif au niveau 1 avec son étiquette OBJECTIF', await p.locator('ul.opp-tree[role="tree"]').count() === 1
    && await p.getAttribute('.opp-li[data-oid="outcome"]', 'aria-level') === '1' && (await txt('.opp-goal .opp-badge')).toLowerCase() === 'objectif');
  ok('Sans problème : invitation et saisie déjà ouverte', (await txt('.opp-empty')).includes('Quels problèmes') && await p.locator('[data-opp-in="add"]').count() === 1 && await p.evaluate(() => document.activeElement.dataset.oppIn === 'add'));
  await p.screenshot({ path: SHOT + '/02-sans-probleme.png' });
  await p.keyboard.type('Les frais de livraison surprennent'); await p.keyboard.press('Enter');
  ok('Problème ajouté (Entrée), saisie prête pour le suivant', (await nodes()).length === 1 && await p.locator('[data-opp-in="add"]').count() === 1);
  await p.keyboard.type('Le paiement échoue sur mobile'); await p.keyboard.press('Enter');
  await p.keyboard.type('Trop vite annulé'); await p.keyboard.press('Escape');
  ok('Échap annule la saisie sans rien ajouter', (await nodes()).length === 2 && await p.locator('[data-opp-in]').count() === 0);
  const ns = await nodes();
  ok('Modèle : kind opp, parent null, order croissant, id, created', ns.every(n => n.kind === 'opp' && n.parent === null && typeof n.id === 'string' && n.id && n.created > 0 && Array.isArray(n.interviews) && Array.isArray(n.fiches)) && ns[0].order < ns[1].order);
  const lab = await txt('.opp-li[data-oid="' + ns[0].id + '"] > .opp-row .opp-badge');
  ok('Étiquette PROBLÈME en toutes lettres', lab.toLowerCase() === 'problème', lab);
  ok('Info-bulle : « opportunité »', (await p.getAttribute('.opp-li[data-oid="' + ns[0].id + '"] > .opp-row .opp-badge', 'title')).includes('opportunité'));

  // 3. Idées et sous-problème
  await row('Les frais de livraison').locator('[data-act="opp-add"][data-kind="idea"]').click();
  await p.fill('[data-opp-in="add"]', 'Afficher les frais dès la fiche produit'); await p.keyboard.press('Enter'); await p.keyboard.press('Escape');
  const idea = await byText('Afficher les frais dès la fiche produit');
  const pb1 = await byText('Les frais de livraison surprennent');
  ok('Idée rattachée au problème, étiquette IDÉE', idea && idea.kind === 'idea' && idea.parent === pb1.id && (await txt('.opp-li[data-oid="' + idea.id + '"] > .opp-row .opp-badge')).toLowerCase() === 'idée');
  ok('Compteur du problème : « 1 idée »', (await txt('.opp-li[data-oid="' + pb1.id + '"] > .opp-row .opp-n')).includes('1 idée'));
  await row('Les frais de livraison').locator('[data-act="opp-add"][data-kind="opp"]').click();
  await p.fill('[data-opp-in="add"]', 'Frais inconnus avant le panier'); await p.keyboard.press('Enter'); await p.keyboard.press('Escape');
  const sp = await byText('Frais inconnus avant le panier');
  ok('Sous-problème : parent = problème, niveau 3', sp && sp.kind === 'opp' && sp.parent === pb1.id && await p.getAttribute('.opp-li[data-oid="' + sp.id + '"]', 'aria-level') === '3');
  ok('Un seul niveau de sous-problème : pas de « + Sous-problème » sur un sous-problème, pas de « + Sous-problème » sur une idée', await p.locator('.opp-li[data-oid="' + sp.id + '"] > .opp-row [data-act="opp-add"][data-kind="opp"]').count() === 0
    && await p.locator('.opp-li[data-oid="' + idea.id + '"] > .opp-row [data-act="opp-add"]').count() === 0);
  ok('Le sous-problème est avant l’idée dans le groupe', await p.evaluate(id => { const g = document.querySelector('.opp-li[data-oid="' + id + '"] > .opp-group'); return g.querySelector(':scope > .opp-li').classList.contains('k-sub') && g.querySelector(':scope > .opp-li.k-idea') !== null; }, pb1.id));
  ok('Sous-problème : étiquette « Sous-problème »', (await txt('.opp-li[data-oid="' + sp.id + '"] > .opp-row .opp-badge')).toLowerCase() === 'sous-problème');
  await p.locator('.opp-li[data-oid="' + sp.id + '"] > .opp-row [data-act="opp-add"][data-kind="idea"]').click();
  await p.fill('[data-opp-in="add"]', 'Calculateur de frais'); await p.keyboard.press('Enter'); await p.keyboard.press('Escape');
  ok('Idée sous un sous-problème, niveau 4', await p.getAttribute('.opp-li[data-oid="' + (await byText('Calculateur de frais')).id + '"]', 'aria-level') === '4');
  await p.screenshot({ path: SHOT + '/03-arbre.png' });

  // 4. Échappement
  await row('Le paiement échoue').locator('[data-act="opp-add"][data-kind="idea"]').click();
  await p.screenshot({ path: SHOT + '/10-saisie.png' });
  await p.fill('[data-opp-in="add"]', '<b id="xss">gras</b><img src=x onerror="window.__xss=1">'); await p.keyboard.press('Enter'); await p.keyboard.press('Escape');
  ok('Texte HTML échappé (pas de balise injectée)', await p.locator('#view b#xss').count() === 0 && (await txt('#view')).includes('<b id="xss">gras</b>') && !(await p.evaluate(() => window.__xss)));

  // 5. Renommer (Entrée sur l'élément) et annuler
  await item('Le paiement échoue').focus();
  await p.keyboard.press('Enter');
  ok('Entrée sur un problème ouvre la saisie en place, texte actuel prérempli', await p.inputValue('[data-opp-in="rename"]') === 'Le paiement échoue sur mobile');
  await p.fill('[data-opp-in="rename"]', 'Le paiement mobile échoue'); await p.keyboard.press('Enter');
  ok('Renommé', !!(await byText('Le paiement mobile échoue')) && !(await byText('Le paiement échoue sur mobile')));
  ok('Après validation, le focus revient sur l’élément', await p.evaluate(() => document.activeElement.classList.contains('opp-li') && document.activeElement.querySelector('.opp-txt').textContent === 'Le paiement mobile échoue'));
  await p.keyboard.press('Enter'); await p.fill('[data-opp-in="rename"]', 'Autre'); await p.keyboard.press('Escape');
  ok('Échap annule le renommage', !!(await byText('Le paiement mobile échoue')) && !(await byText('Autre')));
  // Objectif : modifier
  await p.locator('[data-act="opp-edit"][data-id="outcome"]').click();
  await p.fill('[data-opp-in="rename"]', 'Réduire les abandons de panier de 50 %'); await p.keyboard.press('Enter');
  ok('Objectif modifiable', await p.evaluate(() => S.opp.outcome.text === 'Réduire les abandons de panier de 50 %'));

  // 6. Menu ⋯ : monter / descendre / déplacer / supprimer
  const openMenu = async t => { await row(t).locator('[data-act="opp-menu"]').click(); };
  await openMenu('Le paiement mobile échoue');
  ok('Menu ⋯ : actions attendues', ['Renommer', 'Monter', 'Descendre', 'Déplacer sous', 'Supprimer'].every(w => (async () => true)()) && (await txt('.opp-menu')).includes('Renommer') && (await txt('.opp-menu')).includes('Monter') && (await txt('.opp-menu')).includes('Descendre') && (await txt('.opp-menu')).includes('Déplacer sous') && (await txt('.opp-menu')).includes('Supprimer'));
  ok('Menu ⋯ : role="menu" et éléments role="menuitem"', await p.locator('.opp-menu[role="menu"] [role="menuitem"]').count() >= 5);
  await p.screenshot({ path: SHOT + '/08-menu.png' });
  await p.keyboard.press('Escape');
  ok('Échap ferme le menu', await p.locator('.opp-menu').count() === 0);
  await openMenu('Le paiement mobile échoue'); await p.locator('.opp-menu [data-act="opp-m-up"]').click();
  ok('Monter : le problème passe avant', await p.evaluate(() => { const t = S.opp.nodes.filter(n => n.kind === 'opp' && !n.parent).sort((a, b) => a.order - b.order).map(n => n.text); return t[0] === 'Le paiement mobile échoue'; }));
  ok('Monter : l’ordre affiché suit', (await p.$$eval('.opp-goal ~ .opp-group > .opp-li.k-opp > .opp-row .opp-txt', e => e.map(x => x.textContent)))[0] === 'Le paiement mobile échoue');
  await openMenu('Le paiement mobile échoue');
  ok('Premier élément : « Monter » désactivé', await p.locator('.opp-menu [data-act="opp-m-up"]').isDisabled());
  await p.keyboard.press('Escape');
  await openMenu('Le paiement mobile échoue'); await p.locator('.opp-menu [data-act="opp-m-down"]').click();
  ok('Descendre : retour à l’ordre initial', await p.evaluate(() => S.opp.nodes.filter(n => n.kind === 'opp' && !n.parent).sort((a, b) => a.order - b.order)[0].text === 'Les frais de livraison surprennent'));
  // Déplacer une idée sous un autre problème
  await openMenu('Calculateur de frais'); await p.locator('.opp-menu [data-act="opp-m-move"]').click();
  await p.screenshot({ path: SHOT + '/09-deplacer.png' });
  ok('Déplacer sous… : liste les problèmes, sans le parent actuel', (await txt('.opp-menu')).includes('Le paiement mobile échoue') && !(await txt('.opp-menu')).includes('« Frais inconnus avant le panier »'));
  await p.locator('.opp-menu [data-act="opp-moveto"]', { hasText: 'Le paiement mobile échoue' }).click();
  const pb2 = await byText('Le paiement mobile échoue');
  ok('Idée déplacée', (await byText('Calculateur de frais')).parent === pb2.id);
  // Sous-problème → premier niveau puis re-sous
  await openMenu('Frais inconnus avant le panier'); await p.locator('.opp-menu [data-act="opp-m-move"]').click();
  ok('Sous-problème : « Au premier niveau » proposé', (await txt('.opp-menu')).includes('Au premier niveau'));
  await p.locator('.opp-menu [data-act="opp-moveto"][data-to=""]').click();
  ok('Sous-problème passé au premier niveau', (await byText('Frais inconnus avant le panier')).parent === null);
  // Un problème avec sous-problème ne peut pas devenir sous-problème
  await openMenu('Les frais de livraison'); await p.locator('.opp-menu [data-act="opp-m-move"]').click();
  ok('Problème sans sous-problème : peut passer sous un autre', await p.locator('.opp-menu [data-act="opp-moveto"]').count() >= 1);
  await p.locator('.opp-menu [data-act="opp-moveto"]', { hasText: 'Frais inconnus avant le panier' }).click();
  ok('Problème avec idées devenu sous-problème : ses idées le suivent', (await byText('Les frais de livraison surprennent')).parent === (await byText('Frais inconnus avant le panier')).id && (await byText('Afficher les frais dès la fiche produit')).parent === (await byText('Les frais de livraison surprennent')).id);
  ok('Profondeur 2 respectée : aucune chaîne de problèmes de plus de 2 niveaux', await p.evaluate(() => S.opp.nodes.filter(n => n.kind === 'opp').every(n => { const q = S.opp.nodes.find(x => x.id === n.parent); return !q || !q.parent; })));
  await openMenu('Frais inconnus avant le panier'); await p.locator('.opp-menu [data-act="opp-m-move"]').click();
  ok('Problème qui a des sous-problèmes : pas de « Déplacer sous » vers un problème', await p.locator('.opp-menu [data-act="opp-moveto"]').count() === 0 && (await txt('.opp-menu')).includes('sous-problème'));
  await p.keyboard.press('Escape');
  await p.screenshot({ path: SHOT + '/04-apres-deplacements.png' });

  // 7. Suppression : refus expliqué, confirmation
  await openMenu('Le paiement mobile échoue'); await p.locator('.opp-menu [data-act="opp-m-del"]').click();
  const toastT = await txt('#toast');
  ok('Suppression d’un problème qui a des idées : refus expliqué, rien perdu', toastT.includes('idée') && !!(await byText('Le paiement mobile échoue')) && await p.locator('.modal-back').count() === 0, toastT);
  await p.locator('#toast .toast-close').click();
  const n0 = (await nodes()).length;
  await openMenu('Calculateur de frais'); await p.locator('.opp-menu [data-act="opp-m-del"]').click();
  ok('Suppression d’une idée : demande confirmation', await p.locator('.modal-back').count() === 1 && (await txt('.modal-back')).includes('Calculateur de frais'));
  await p.locator('.modal-back button', { hasText: 'Annuler' }).last().click();
  ok('Annuler garde l’idée', (await nodes()).length === n0);
  await openMenu('Calculateur de frais'); await p.locator('.opp-menu [data-act="opp-m-del"]').click(); await confirm();
  ok('Idée supprimée après confirmation', (await nodes()).length === n0 - 1 && !(await byText('Calculateur de frais')));
  // Le problème n'a plus que l'idée échappée : on la supprime, puis le problème (vide)
  const xssIdea = (await nodes()).find(n => n.text.startsWith('<b id'));
  await openMenu('<b id="xss">'); await p.locator('.opp-menu [data-act="opp-m-del"]').click(); await confirm();
  ok('Idée au texte HTML supprimée', !(await nodes()).some(n => n.id === xssIdea.id));
  await openMenu('Le paiement mobile échoue'); await p.locator('.opp-menu [data-act="opp-m-del"]').click(); await confirm();
  ok('Problème sans idée : supprimé après confirmation', !(await byText('Le paiement mobile échoue')));

  // 8. Repli mémorisé (localStorage, jamais dans S)
  const top = await byText('Frais inconnus avant le panier');
  await p.locator('.opp-li[data-oid="' + top.id + '"] > .opp-row [data-act="opp-toggle"]').click();
  ok('Repli : sous-groupe retiré, aria-expanded="false"', await p.getAttribute('.opp-li[data-oid="' + top.id + '"]', 'aria-expanded') === 'false' && await p.locator('.opp-li[data-oid="' + top.id + '"] > .opp-group').count() === 0);
  ok('Repli mémorisé dans le localStorage opo-opp-open, pas dans S', await p.evaluate(id => JSON.parse(localStorage.getItem('opo-opp-open'))[id] === false && !JSON.stringify(S).includes('opo-opp-open'), top.id));
  await p.reload(); await p.waitForSelector('text=Connexion à Jira Cloud'); await tab('opportunities');
  ok('Repli conservé après rechargement', await p.getAttribute('.opp-li[data-oid="' + top.id + '"]', 'aria-expanded') === 'false');
  await p.locator('[data-act="opp-fold"][data-v="1"]').click();
  ok('Tout déplier', await p.getAttribute('.opp-li[data-oid="' + top.id + '"]', 'aria-expanded') === 'true');

  // 9. Clavier
  await p.locator('.opp-li[data-oid="outcome"]').focus();
  await p.keyboard.press('ArrowDown');
  ok('Flèche bas : premier problème', await p.evaluate(() => document.activeElement.classList.contains('opp-li') && document.activeElement.dataset.oid !== 'outcome'));
  const first = await p.evaluate(() => document.activeElement.dataset.oid);
  await p.keyboard.press('ArrowLeft');
  ok('Flèche gauche : replie un élément ouvert', await p.getAttribute('.opp-li[data-oid="' + first + '"]', 'aria-expanded') === 'false');
  await p.keyboard.press('ArrowLeft');
  ok('Flèche gauche encore : remonte au parent (l’objectif)', await p.evaluate(() => document.activeElement.dataset.oid) === 'outcome');
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowRight');
  ok('Flèche droite : déplie', await p.getAttribute('.opp-li[data-oid="' + first + '"]', 'aria-expanded') === 'true');
  await p.keyboard.press('ArrowRight');
  ok('Flèche droite encore : va au premier enfant', await p.evaluate(f => document.activeElement.dataset.oid !== f && document.activeElement.closest('.opp-li[data-oid="' + f + '"]') !== null, first));
  await p.keyboard.press('End');
  ok('Fin : dernier élément visible', await p.evaluate(() => { const l = [...document.querySelectorAll('.opp-li')]; return document.activeElement === l[l.length - 1]; }));
  await p.keyboard.press('Home');
  ok('Début : objectif', await p.evaluate(() => document.activeElement.dataset.oid) === 'outcome');
  ok('Un seul élément de l’arbre est dans l’ordre de tabulation (parmi les éléments)', await p.evaluate(() => document.querySelectorAll('.opp-li[tabindex="0"]').length) === 1);
  await p.locator('.opp-li:not([data-oid="outcome"])').first().focus(); await p.keyboard.press('Alt+ArrowDown');
  ok('Alt + flèche bas : déplace l’élément (sans erreur)', errors.length === 0, errors.join(' | '));
  await p.keyboard.press('Shift+F10');
  ok('Maj + F10 : ouvre le menu ⋯', await p.locator('.opp-menu').count() === 1 && await p.evaluate(() => document.activeElement.getAttribute('role')) === 'menuitem');
  await p.keyboard.press('Escape');
  ok('Échap ferme le menu et rend le focus à l’élément', await p.locator('.opp-menu').count() === 0 && await p.evaluate(() => document.activeElement.classList.contains('opp-li')));

  // 10. Plafond
  const cap = await p.evaluate(() => { const st = clone(S); st.opp.nodes = Array.from({ length: 200 }, (_, i) => ({ id: 'n' + i, kind: 'opp', parent: null, text: 'P' + i, interviews: [], fiches: [], order: i, created: 1 })); loadState(st); render(); return S.opp.nodes.length; });
  await p.locator('[data-act="opp-add"][data-kind="opp"]:not([data-id])').first().click(); await p.fill('[data-opp-in="add"]', 'De trop'); await p.keyboard.press('Enter');
  ok('Plafond de 200 éléments : refus expliqué', cap === 200 && (await nodes()).length === 200 && (await txt('#toast')).includes('200'));

  // 11. oppClean sur données abîmées
  const dirty = await p.evaluate(() => {
    const long = 'x'.repeat(500);
    return JSON.stringify(oppClean({ outcome: { text: long, metric: 5 }, nodes: [
      null, 'x', { id: 'a', kind: 'opp', parent: null, text: '  Problème A  ', order: 'zz' },
      { id: 'a', kind: 'opp', parent: null, text: 'doublon' },
      { id: 'b', kind: 'opp', parent: 'a', text: 'Sous B' },
      { id: 'c', kind: 'opp', parent: 'b', text: 'Trop profond C' },
      { id: 'd', kind: 'idea', parent: 'a', text: 'Idée D', interviews: ['i1', 5, null], fiches: 'abîmé' },
      { id: 'e', kind: 'idea', parent: 'disparu', text: 'Idée orpheline' },
      { id: 'f', kind: 'opp', parent: 'disparu', text: 'Problème au parent perdu' },
      { id: 'g', kind: 'opp', parent: 'h', text: 'Cycle G' }, { id: 'h', kind: 'opp', parent: 'g', text: 'Cycle H' },
      { id: 'i', kind: 'idea', parent: 'd', text: 'Idée sous une idée' },
      { id: 'j', kind: 'opp', parent: 'j', text: 'Son propre parent' },
      { id: 'k', kind: 'truc', text: 'Genre inconnu' }, { id: 'l', kind: 'opp', text: '   ' }, { kind: 'opp', text: 'sans id' }, { id: 7, kind: 'opp', text: 'id numérique' },
    ] }));
  });
  const d = JSON.parse(dirty);
  const g = id => d.nodes.find(n => n.id === id);
  ok('oppClean : objectif tronqué à 300, métrique en texte', d.outcome.text.length === 300 && d.outcome.metric === '');
  ok('oppClean : doublons, ids invalides, genre inconnu et texte vide écartés', ['null', 'doublon', 'sans id', 'id numérique', 'Genre inconnu'].every(t => !d.nodes.some(n => n.text === t)) && !g('l') && g('a').text === 'Problème A');
  ok('oppClean : sous-problème gardé, trop profond ramené au premier niveau de chaîne', g('b').parent === 'a' && g('c').parent === 'a');
  ok('oppClean : idée gardée avec ses liens remis en forme', g('d').parent === 'a' && JSON.stringify(g('d').interviews) === '["i1"]' && JSON.stringify(g('d').fiches) === '[]');
  ok('oppClean : parent introuvable → rien perdu (problème au premier niveau, idée sans problème)', g('f').parent === null && g('e').parent === null && g('e').kind === 'idea');
  ok('oppClean : cycles et auto-référence défaits', g('g').parent === null || g('h').parent === null, JSON.stringify([g('g'), g('h'), g('j')]));
  ok('oppClean : auto-référence défaite', g('j').parent === null);
  ok('oppClean : idée sous une idée sans parent valide', g('i').parent === null);
  ok('oppClean : ordre renumeroté sans trou par groupe', d.nodes.filter(n => n.kind === 'opp' && !n.parent).map(n => n.order).sort((x, y) => x - y).every((o, i) => o === i));
  const caps = await p.evaluate(() => oppClean({ outcome: {}, nodes: Array.from({ length: 300 }, (_, i) => ({ id: 'z' + i, kind: 'opp', text: 't' + i })) }).nodes.length);
  ok('oppClean : plafond de 200', caps === 200);
  const old = await p.evaluate(() => { const st = clone(S); delete st.opp; loadState(st); return JSON.stringify(S.opp); });
  ok('Ancienne sauvegarde sans arbre : arbre vide', old === '{"outcome":{"text":"","metric":""},"nodes":[]}', old);
  const bad = await p.evaluate(() => { const st = clone(S); st.opp = 'abîmé'; loadState(st); const a = JSON.stringify(S.opp); st.opp = { outcome: 'x', nodes: 'y' }; loadState(st); return a + '|' + JSON.stringify(S.opp); });
  ok('Arbre abîmé : remis à zéro', bad === '{"outcome":{"text":"","metric":""},"nodes":[]}|{"outcome":{"text":"","metric":""},"nodes":[]}', bad);
  await p.evaluate(() => { const st = clone(S); st.opp = { outcome: { text: 'Objectif <i>A</i>' }, nodes: [{ id: 'a', kind: 'opp', text: 'Problème <u>A</u>' }, { id: 'e', kind: 'idea', parent: 'zz', text: 'Idée orpheline' }] }; loadState(st); tab = 'opportunities'; render(); });
  ok('Données abîmées : onglet affiché sans erreur, idée orpheline signalée', await p.locator('.opp-li').count() === 3 && (await txt('#view')).includes('Sans problème') && errors.length === 0, errors.join(' | '));
  ok('Données abîmées : objectif HTML échappé', await p.locator('#view i').count() === 0 && await p.locator('#view u').count() === 0);
  await p.screenshot({ path: SHOT + '/05-orpheline.png' });

  // 12. Sauvegarde, rechargement, synchronisation
  await p.evaluate(() => { const st = clone(S); st.opp = { outcome: { text: 'Objectif sauvegardé', metric: '' }, nodes: [{ id: 'a', kind: 'opp', parent: null, text: 'Problème sauvegardé', interviews: [], fiches: [], order: 0, created: 1 }] }; loadState(st); save(); render(); });
  await p.locator('[data-act="opp-add"][data-kind="idea"]').first().click(); await p.fill('[data-opp-in="add"]', 'Idée sauvegardée'); await p.keyboard.press('Enter'); await p.keyboard.press('Escape');
  await p.waitForTimeout(400);
  const [bk] = await Promise.all([p.waitForEvent('download'), p.click('#sync-info').then(() => p.click('#status-pop [data-act="backup"]'))]);
  const bj = JSON.parse(fs.readFileSync(await bk.path(), 'utf8'));
  ok('Sauvegarde : l’arbre est inclus', bj.state.opp.outcome.text === 'Objectif sauvegardé' && bj.state.opp.nodes.length === 2);
  await p.reload(); await p.waitForSelector('text=Connexion à Jira Cloud'); await tab('opportunities');
  ok('Rechargement : arbre conservé', (await txt('.opp-goal')).includes('Objectif sauvegardé') && (await txt('#view')).includes('Idée sauvegardée'));
  const diff = await p.evaluate(() => { const o = clone(pcPart()); o.opp.nodes[0].text = 'autre'; return pcDiff(pcPart(), o); });
  ok('Synchronisation : la différence est annoncée', diff.some(t => t.includes('plan d’exploration')), JSON.stringify(diff));
  ok('Synchronisation : aucune différence si l’arbre est identique ou absent à distance', await p.evaluate(() => { const o = clone(pcPart()); return pcDiff(pcPart(), o).length === 0; })
    && await p.evaluate(() => { loadState(emptyState()); const o = clone(pcPart()); delete o.opp; return pcDiff(pcPart(), o).length === 0; }));
  ok('État vide pour la synchronisation : tient compte de l’arbre', await p.evaluate(() => { loadState(emptyState()); const v = pcEmpty(); S.opp.outcome.text = 'x'; const w = pcEmpty(); S.opp.outcome.text = ''; S.opp.nodes.push({ id: 'q', kind: 'opp', text: 'q' }); return v && !w && !pcEmpty(); }));

  // 13. Affichage : pas de défilement horizontal à 1366 px, clair et sombre
  await p.evaluate(() => { const st = clone(S); st.opp = { outcome: { text: 'Un objectif plutôt long pour vérifier que le texte passe à la ligne correctement dans la carte de l’objectif sans déborder', metric: '' }, nodes: [
    { id: 'a', kind: 'opp', parent: null, text: 'Un problème avec un texte très long ' + 'mot '.repeat(40), order: 0, created: 1 }, { id: 'b', kind: 'opp', parent: 'a', text: 'Sous-problème', order: 0, created: 1 }, { id: 'c', kind: 'idea', parent: 'b', text: 'Idée ' + 'x'.repeat(120), order: 0, created: 1 }] }; loadState(st); tab = 'opportunities'; render(); });
  ok('1366 px : pas de défilement horizontal', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await p.screenshot({ path: SHOT + '/06-long-clair.png' });
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  ok('Thème sombre : pas de défilement horizontal', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await p.screenshot({ path: SHOT + '/07-long-sombre.png' });

  // 14. Fiches Discovery rattachées aux idées (tests)
  await p.evaluate(() => document.documentElement.removeAttribute('data-theme'));
  const hyp = (id, o) => Object.assign({ id, text: 'Nous pensons que ' + id, verdict: 'open' }, o);
  await p.evaluate(h => {
    const st = clone(S);
    st.discovery = [
      { id: 'f1', title: 'Fiche à tester', status: 'explore', hypotheses: [{ id: 'h1', text: 'Nous pensons que A', verdict: 'open' }] },
      { id: 'f2', title: 'Fiche en cours', status: 'test', hypotheses: [{ id: 'h2', text: 'Nous pensons que B', verdict: 'open', start: '2026-12-01' }] },
      { id: 'f3', title: 'Fiche apprise', status: 'explore', hypotheses: [{ id: 'h3', text: 'Nous pensons que C', verdict: 'confirmed', learned: 'Oui' }] },
      { id: 'f4', title: 'Fiche sans Test Card', status: 'explore', hypotheses: [] },
      { id: 'f5', title: 'Fiche abandonnée', status: 'drop', hypotheses: [{ id: 'h5', text: 'Nous pensons que E', verdict: 'open' }] },
      { id: 'f6', title: '<b id="xss2">Fiche piégée</b>', status: 'explore', hypotheses: [{ id: 'h6', text: 'Nous pensons que F', verdict: 'refuted' }] },
    ];
    st.opp = { outcome: { text: 'Objectif des tests', metric: '' }, nodes: [
      { id: 'p1', kind: 'opp', parent: null, text: 'Problème P', order: 0, created: 1 },
      { id: 'i1', kind: 'idea', parent: 'p1', text: 'Idée un', order: 0, created: 1, fiches: ['f1', 'ghost', 'f2', 'f3', 'f1'] },
      { id: 'i2', kind: 'idea', parent: 'p1', text: 'Idée deux', order: 1, created: 1, fiches: ['f2'] },
    ] };
    loadState(st); tab = 'opportunities'; render();
  });
  const fi = () => p.evaluate(() => JSON.stringify(S.opp.nodes.map(n => [n.id, n.fiches])));
  ok('oppClean : une fiche dans une seule idée (la première gardée), doublon retiré, id inconnu conservé', await fi() === '[["p1",[]],["i1",["f1","ghost","f2","f3"]],["i2",[]]]', await fi());
  const tl = i => p.locator(`.opp-li[data-oid="${i}"] > .opp-group > .opp-li.k-test`);
  ok('Idée un : 3 lignes TEST (l’id disparu est ignoré)', await tl('i1').count() === 3);
  ok('Étiquette TEST en toutes lettres', (await txt('.opp-li[data-oid="fiche:f1"] .opp-badge')).toLowerCase() === 'test');
  ok('États : À tester, En cours, Appris + verdict', (await txt('.opp-li[data-oid="fiche:f1"] > .opp-row')).includes('À tester') && (await txt('.opp-li[data-oid="fiche:f2"] > .opp-row')).includes('En cours')
    && (await txt('.opp-li[data-oid="fiche:f3"] > .opp-row')).includes('Appris') && (await txt('.opp-li[data-oid="fiche:f3"] > .opp-row')).includes('Confirmée'));
  ok('Niveau ARIA du test = idée + 1, role treeitem, libellé complet', await p.getAttribute('.opp-li[data-oid="fiche:f1"]', 'aria-level') === '4' && await p.getAttribute('.opp-li[data-oid="fiche:f1"]', 'role') === 'treeitem'
    && (await p.getAttribute('.opp-li[data-oid="fiche:f3"]', 'aria-label')) === 'Test : Fiche apprise, Appris, confirmée');
  ok('Idée un : compteur « 3 tests », barre « 3 tests »', (await txt('.opp-li[data-oid="i1"] > .opp-row .opp-n')).includes('3 tests') && (await txt('.opp-bar')).includes('3 tests'));
  ok('Fiches non rattachées : f4 et f6, pas la fiche abandonnée ni les rattachées', (await txt('#opp-free h3')).includes('(2)') && await p.locator('#opp-free .opp-free-row').count() === 2 && !(await txt('#opp-free')).includes('abandonnée'));
  ok('Titre de fiche échappé', await p.locator('#view b#xss2').count() === 0 && (await txt('#opp-free')).includes('<b id="xss2">Fiche piégée</b>'));
  await p.screenshot({ path: SHOT + '/20-tests.png' });
  // Ouvrir la fiche sur la bonne hypothèse
  await p.locator('.opp-li[data-oid="fiche:f3"] .opp-link').click();
  ok('Clic sur un test : onglet Discovery, bonne fiche, Learning Card (verdict rendu)', await p.evaluate(() => tab === 'discovery' && DISC.sel === 'f3' && DISC.hyp === 'h3' && DISC.tab === 'learn'));
  // Champ « Idée de l'arbre » sur la fiche
  await p.evaluate(() => { document.getElementById('disc-ctx').open = true; });
  ok('Fiche rattachée : le champ reflète l’idée, « Voir dans le plan d’exploration » visible', await p.inputValue('#disc-idea') === 'i1' && await p.locator('#disc-idea-box [data-act="opp-show"]:visible').count() === 1);
  ok('Vocabulaire : « Titre de la fiche », plus aucun « Titre de l’opportunité » ni « Opportunités » visible dans la fiche', (await txt('#view')).includes('Titre de la fiche') && !/Titre de l’opportunité|Opportunités/.test(await txt('#view')) && !/Titre de l’opportunité|Opportunités/.test(await txt('nav.tabs')), await txt('nav.tabs'));
  ok('Liste des fiches : puce « Idée : … » discrète, absente des non rattachées', (await txt('.disc-item[data-id="f3"] .disc-idea-chip')).startsWith('Idée : Idée un') && await p.locator('.disc-item[data-id="f4"] .disc-idea-chip').count() === 0
    && (await p.getAttribute('.disc-item[data-id="f3"] .disc-idea-chip', 'title')) === 'Problème : Problème P');
  await p.screenshot({ path: SHOT + '/21-fiche-idee.png' });
  await p.selectOption('#disc-idea', 'i2');
  ok('Fiche : changer d’idée déplace le test (une seule idée)', await fi() === '[["p1",[]],["i1",["f1","ghost","f2"]],["i2",["f3"]]]', await fi());
  ok('Fiche : la puce de la liste suit', (await txt('.disc-item[data-id="f3"] .disc-idea-chip')).startsWith('Idée : Idée deux'));
  await p.selectOption('#disc-idea', '');
  ok('Fiche : « aucune » détache sans supprimer la fiche', await fi() === '[["p1",[]],["i1",["f1","ghost","f2"]],["i2",[]]]' && await p.evaluate(() => S.discovery.length === 6) && await p.locator('#disc-idea-box [data-act="opp-show"]:visible').count() === 0);
  ok('Rien d’autre n’a changé sur la fiche (pas de champ ajouté)', await p.evaluate(() => !('idea' in S.discovery.find(f => f.id === 'f3')) && Object.keys(S.discovery.find(f => f.id === 'f3')).every(k => k !== 'oppIdea')));
  await p.selectOption('#disc-idea', 'i1');
  await p.click('#disc-idea-box [data-act="opp-show"]');
  ok('« Voir dans le plan d’exploration » : onglet Plan d’exploration, le test reçoit le focus', await p.evaluate(() => tab === 'opportunities' && document.activeElement.dataset.oid === 'fiche:f3'));
  // Rattacher depuis le bloc « non rattachées »
  await p.selectOption('#opp-free .opp-free-row:has-text("sans Test Card") select', 'i2');
  ok('Bloc non rattachées : choisir une idée rattache et le test apparaît sous l’idée', await fi() === '[["p1",[]],["i1",["f1","ghost","f2","f3"]],["i2",["f4"]]]' && await tl('i2').count() === 1 && (await txt('#opp-free h3')).includes('(1)'));
  ok('Fiche sans Test Card : état « Test Card à écrire »', (await txt('.opp-li[data-oid="fiche:f4"] > .opp-row')).includes('Test Card à écrire'));
  // « + Test » : fiche existante
  await p.locator('.opp-li[data-oid="i2"] > .opp-row [data-act="opp-test"]').click();
  ok('« + Test » : menu avec Nouvelle fiche et Rattacher une fiche existante', (await txt('.opp-menu')).includes('Nouvelle fiche') && (await txt('.opp-menu')).includes('Rattacher une fiche existante') && await p.locator('.opp-menu[role="menu"] [role="menuitem"]').count() === 2);
  await p.screenshot({ path: SHOT + '/22-menu-test.png' });
  await p.locator('.opp-menu [data-act="opp-pickfiche"]').click();
  ok('Rattacher une fiche existante : liste des fiches non rattachées (titre et état)', await p.locator('.opp-menu [data-act="opp-attach"]').count() === 1 && (await txt('.opp-menu')).includes('Fiche piégée'));
  await p.screenshot({ path: SHOT + '/23-menu-rattacher.png' });
  await p.locator('.opp-menu [data-act="opp-attach"]').click();
  ok('Fiche choisie rattachée à l’idée, plus aucun bloc « non rattachées »', await fi() === '[["p1",[]],["i1",["f1","ghost","f2","f3"]],["i2",["f4","f6"]]]' && await p.locator('#opp-free').count() === 0);
  ok('Verdict infirmé affiché', (await txt('.opp-li[data-oid="fiche:f6"] > .opp-row')).includes('Infirmée'));
  // Nouvelle fiche pré-rattachée
  await p.locator('.opp-li[data-oid="i2"] > .opp-row [data-act="opp-test"]').click();
  await p.locator('.opp-menu [data-act="opp-newfiche"]').click();
  const nf = await p.evaluate(() => ({ tab, sel: DISC.sel, n: S.discovery.length, ideas: S.opp.nodes.find(n => n.id === 'i2').fiches }));
  ok('Nouvelle fiche : créée, ouverte, rattachée à l’idée', nf.tab === 'discovery' && nf.n === 7 && nf.ideas.length === 3 && nf.ideas[2] === nf.sel);
  ok('Nouvelle fiche : le titre a le focus', await p.evaluate(() => document.activeElement && document.activeElement.id === 'disc-title'));
  await p.evaluate(() => { document.getElementById('disc-ctx').open = true; });
  ok('Nouvelle fiche : le champ « Idée du plan d’exploration » indique l’idée', await p.inputValue('#disc-idea') === 'i2');
  // Menu ⋯ d'un test : détacher
  await tab('opportunities');
  await p.locator('.opp-li[data-oid="fiche:f4"] [data-act="opp-menu"]').click();
  ok('Menu ⋯ du test : Ouvrir la fiche, Détacher de l’idée', (await txt('.opp-menu')).includes('Ouvrir la fiche') && (await txt('.opp-menu')).includes('Détacher de l’idée'));
  await p.locator('.opp-menu [data-act="opp-detach"]').click();
  ok('Détacher : la fiche revient dans « non rattachées », jamais supprimée', await p.evaluate(() => S.discovery.some(f => f.id === 'f4') && !S.opp.nodes.some(n => n.fiches.includes('f4'))) && (await txt('#opp-free')).includes('Fiche sans Test Card'));
  // Clavier
  await p.locator('.opp-li[data-oid="fiche:f1"]').focus();
  await p.keyboard.press('ArrowDown');
  ok('Clavier : flèche bas passe au test suivant', await p.evaluate(() => document.activeElement.dataset.oid === 'fiche:f2'));
  await p.keyboard.press('ArrowLeft');
  ok('Clavier : flèche gauche sur un test remonte à son idée', await p.evaluate(() => document.activeElement.dataset.oid === 'i1'));
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight');
  ok('Clavier : flèche droite descend jusqu’au premier test', await p.evaluate(() => document.activeElement.dataset.oid === 'fiche:f1'));
  ok('Clavier : un seul test dans l’ordre de tabulation', await p.evaluate(() => document.querySelectorAll('.opp-li[tabindex="0"]').length === 1 && document.querySelector('.opp-li[tabindex="0"]').dataset.oid === 'fiche:f1'));
  await p.keyboard.press('Delete');
  ok('Clavier : Suppr sur un test le détache (sans supprimer la fiche)', await p.evaluate(() => !S.opp.nodes.some(n => n.fiches.includes('f1')) && S.discovery.some(f => f.id === 'f1')));
  await p.locator('.opp-li[data-oid="fiche:f2"]').focus(); await p.keyboard.press('Enter');
  ok('Clavier : Entrée sur un test ouvre sa fiche sur la bonne hypothèse', await p.evaluate(() => tab === 'discovery' && DISC.sel === 'f2' && DISC.hyp === 'h2' && DISC.tab === 'test'));
  await tab('opportunities');
  await p.locator('.opp-li[data-oid="fiche:f2"]').focus(); await p.keyboard.press('Shift+F10');
  ok('Clavier : Maj + F10 sur un test ouvre son menu', await p.locator('.opp-menu [data-act="opp-detach"]').count() === 1);
  await p.keyboard.press('Escape');
  // Supprimer une idée qui a des tests : confirmation explicite, fiches détachées et conservées
  await p.locator('.opp-li[data-oid="i1"] > .opp-row [data-act="opp-menu"]').click(); await p.locator('.opp-menu [data-act="opp-m-del"]').click();
  const msg = await txt('.modal-back');
  ok('Supprimer une idée avec tests : la confirmation dit que les tests sont détachés, fiches non supprimées', /détachés/.test(msg) && /pas supprimées/.test(msg), msg);
  await confirm();
  ok('Idée supprimée : ses fiches sont non rattachées et existent toujours', await p.evaluate(() => !S.opp.nodes.some(n => n.id === 'i1') && ['f1', 'f2', 'f3'].every(id => S.discovery.some(f => f.id === id))) && (await txt('#opp-free h3')).includes('(') && (await txt('#opp-free')).includes('Fiche en cours'));
  // Supprimer une fiche Discovery : retirée de l'arbre
  await p.selectOption('#opp-free .opp-free-row:has-text("Fiche en cours") select', 'i2');
  await tab('discovery'); await p.click('.disc-item[data-id="f2"]'); await p.click('[data-act="disc-del"]'); await confirm();
  ok('Fiche Discovery supprimée : son identifiant disparaît de l’arbre', await p.evaluate(() => !S.discovery.some(f => f.id === 'f2') && !S.opp.nodes.some(n => n.fiches.includes('f2'))));
  await tab('opportunities');
  ok('Arbre sans erreur après la suppression de la fiche', await p.locator('.opp-li[data-oid="fiche:f2"]').count() === 0 && errors.length === 0, errors.join(' | '));
  // Sans idée : pas de liste de rattachement, invitation
  await p.evaluate(() => { const st = clone(S); st.opp = { outcome: { text: 'Objectif', metric: '' }, nodes: [{ id: 'p1', kind: 'opp', parent: null, text: 'Seul problème', order: 0, created: 1 }] }; loadState(st); tab = 'opportunities'; render(); });
  ok('Sans idée : les fiches non rattachées invitent à ajouter une idée, sans liste', (await txt('#opp-free')).includes('Ajoutez d’abord une idée') && await p.locator('#opp-free select').count() === 0);
  await tab('discovery'); await p.click('.disc-item >> nth=0'); await p.evaluate(() => { document.getElementById('disc-ctx').open = true; });
  ok('Fiche sans aucune idée dans l’arbre : champ désactivé avec explication', await p.locator('#disc-idea[disabled]').count() === 1 && (await txt('.disc-idea-help')).includes('Ajoutez d’abord une idée'));
  // Une fiche rattachée puis abandonnée reste visible, étiquetée
  await p.evaluate(() => { const st = clone(S); st.opp = { outcome: { text: 'Objectif', metric: '' }, nodes: [{ id: 'p1', kind: 'opp', parent: null, text: 'P', order: 0, created: 1 }, { id: 'i1', kind: 'idea', parent: 'p1', text: 'I', order: 0, created: 1, fiches: ['f5'] }] }; loadState(st); tab = 'opportunities'; render(); });
  ok('Fiche abandonnée déjà rattachée : visible, étiquetée « Abandonnée »', (await txt('.opp-li[data-oid="fiche:f5"] > .opp-row')).includes('Abandonnée'));
  // Données abîmées
  const dirty2 = await p.evaluate(() => JSON.stringify(oppClean({ outcome: { text: 'o' }, nodes: [
    { id: 'a', kind: 'opp', text: 'Problème', fiches: ['x'] },
    { id: 'b', kind: 'idea', parent: 'a', text: 'Idée b', fiches: ['x', 'y', 'y', 7, null] }, { id: 'c', kind: 'idea', parent: 'a', text: 'Idée c', fiches: ['y', 'z'] }, { id: 'd', kind: 'idea', text: 'Idée d', fiches: 'abîmé' }] })));
  const dd = JSON.parse(dirty2), gg = id => dd.nodes.find(n => n.id === id);
  ok('oppClean : fiches seulement sur les idées, sans doublon, une seule idée par fiche', JSON.stringify(gg('a').fiches) === '[]' && JSON.stringify(gg('b').fiches) === '["x","y"]' && JSON.stringify(gg('c').fiches) === '["z"]' && JSON.stringify(gg('d').fiches) === '[]', dirty2);

  // ===== Étape 3 : entretiens liés, thèmes, alertes =====
  await p.evaluate(() => { document.documentElement.removeAttribute('data-theme'); });
  const seed = (extra = {}) => p.evaluate(x => {
    const st = clone(S), now = Date.now();
    st.discovery = [{ id: 'g1', title: 'Fiche apprise G', status: 'explore', hypotheses: [{ id: 'hg1', text: 'Nous pensons que G', verdict: 'confirmed', learned: 'Oui' }] },
      { id: 'g2', title: 'Fiche en cours G', status: 'test', hypotheses: [{ id: 'hg2', text: 'Nous pensons que H', verdict: 'open', start: '2026-12-01' }] }];
    st.interviews = [
      { id: 't1', date: '2026-10-01', who: 'P1', segment: 'Particulier', quotes: 'SECRET_CITATION', pains: 'Frais cachés\nPaiement trop long', needs: '', opps: '', fiches: [], themes: { 'pains|frais cachés': 'Frais cachés' } },
      { id: 't2', date: '2026-10-05', who: 'P2', segment: 'Pro', quotes: '', pains: 'Frais cachés', needs: '', opps: '', fiches: [], themes: { 'pains|frais cachés': 'Frais cachés' } },
      { id: 't3', date: '2026-10-09', who: 'P3', segment: '', quotes: '', pains: '', needs: '', opps: '', fiches: [] }];
    st.opp = { outcome: { text: 'Objectif', metric: '' }, nodes: [
      { id: 'p1', kind: 'opp', parent: null, text: 'Frais surprenants', order: 0, created: 1, interviews: ['t1', 'ghost'] },
      { id: 'p2', kind: 'opp', parent: null, text: 'Paiement mobile', order: 1, created: 1, interviews: [] },
      { id: 'p3', kind: 'opp', parent: null, text: 'Problème tout neuf', order: 2, created: now, interviews: [] },
      { id: 'i1', kind: 'idea', parent: 'p2', text: 'Seule idée', order: 0, created: 1, fiches: [] },
      { id: 'i2', kind: 'idea', parent: 'p1', text: 'Idée testée', order: 0, created: 1, fiches: ['g1'] },
      { id: 'i3', kind: 'idea', parent: 'p1', text: 'Idée en cours', order: 1, created: 1, fiches: ['g2'] },
      { id: 'i4', kind: 'idea', parent: 'p3', text: 'Idée neuve', order: 0, created: now, fiches: [] }] };
    Object.assign(st, x); loadState(st); tab = 'opportunities'; OPP_UI.menu = null; OPP_UI.test = null; OPP_UI.attn = false; render();
  }, extra);
  await seed();
  const meta = id => p.locator(`.opp-li[data-oid="${id}"] > .opp-meta`);
  const alerts = async id => (await meta(id).locator('.opp-alert').allTextContents()).map(t => t.trim());
  ok('Problème sans entretien : « Aucun entretien ne l’étaye »', (await alerts('p2')).includes('Aucun entretien ne l’étaye'));
  ok('Problème étayé : pas cette alerte (identifiant disparu ignoré)', !(await alerts('p1')).includes('Aucun entretien ne l’étaye') && await meta('p1').locator('.opp-chip').count() === 1);
  ok('Problème avec une seule idée : « Une seule idée… »', (await alerts('p2')).includes('Une seule idée : en cherchez-vous d’autres ?') && !(await alerts('p1')).some(t => t.startsWith('Une seule idée')));
  ok('Idée sans test : « Pas encore testée »', (await alerts('i1')).includes('Pas encore testée'));
  ok('Idée avec un test en cours seulement : « Pas encore testée »', (await alerts('i3')).includes('Pas encore testée'));
  ok('Idée avec un test terminé : aucune alerte', (await alerts('i2')).length === 0);
  ok('Arbre naissant : éléments récents silencieux', (await alerts('p3')).length === 0 && (await alerts('i4')).length === 0);
  ok('Alerte : icône et texte, jamais de bandeau ni de blocage', await meta('p2').locator('.opp-alert svg').count() === 2 && await p.locator('.warnbox, .opp-banner').count() === 0);
  ok('Alertes pures : oppAlerts ne stocke rien dans S', await p.evaluate(() => JSON.stringify(S.opp).indexOf('Aucun entretien') < 0 && oppAlerts(oppOf('p2')).length === 2 && oppAlerts(oppOf('p2'), 1).length === 0));
  ok('Compteur : « 4 points d’attention » (p2 ×2, i1, i3)', (await txt('.opp-attn')).includes('4 points d’attention'), await txt('.opp-bar'));
  await p.screenshot({ path: SHOT + '/30-alertes.png' });
  await p.click('.opp-attn');
  ok('Compteur : filtre l’arbre sur ce qui demande attention', await p.locator('.opp-li[data-oid="p3"]').count() === 0 && await p.locator('.opp-li[data-oid="p2"]').count() === 1 && await p.locator('.opp-li[data-oid="i2"]').count() === 0 && await p.locator('.opp-li[data-oid="i3"]').count() === 1 && await p.getAttribute('.opp-attn', 'aria-pressed') === 'true');
  await p.screenshot({ path: SHOT + '/31-filtre.png' });
  await p.click('.opp-attn');
  ok('Compteur : second clic, tout l’arbre revient', await p.locator('.opp-li[data-oid="p3"]').count() === 1);
  // Disparition des alertes
  await p.locator('.opp-li[data-oid="i1"] > .opp-row [data-act="opp-test"]').click(); await p.locator('.opp-menu [data-act="opp-pickfiche"]').click();
  ok('Aucune fiche libre ici', (await txt('.opp-menu')).includes('Toutes vos fiches sont déjà rattachées'));
  await p.keyboard.press('Escape');
  await p.evaluate(() => { oppAdd('p2', 'idea', 'Deuxième idée'); render(); });
  ok('Une deuxième idée : « Une seule idée » disparaît', !(await alerts('p2')).some(t => t.startsWith('Une seule idée')));
  await p.evaluate(() => { oppAttach('g1', 'i1'); render(); });
  ok('Un test terminé rattaché : « Pas encore testée » disparaît', (await alerts('i1')).length === 0);

  // Lier / délier un entretien
  await p.locator('.opp-li[data-oid="p2"] > .opp-meta [data-act="opp-itw-open"]').click();
  const mi = await p.locator('.opp-menu [role="menuitemcheckbox"]').allTextContents();
  ok('Menu « Lier un entretien » : un choix par entretien, pseudonyme et date', mi.length === 3 && mi[0].includes('P3') && mi[2].includes('P1'), mi.join('|'));
  ok('Menu : aucune citation ni segment', !(await txt('.opp-menu')).includes('SECRET_CITATION') && !(await txt('.opp-menu')).includes('Particulier'));
  await p.screenshot({ path: SHOT + '/32-menu-entretiens.png' });
  await p.locator('.opp-menu [data-itw="t2"]').click();
  ok('Cocher : lien enregistré, menu resté ouvert, focus gardé sur l’élément', await p.evaluate(() => JSON.stringify(oppOf('p2').interviews) === '["t2"]' && document.activeElement.dataset.itw === 't2' && document.querySelector('.opp-menu [data-itw="t2"]').getAttribute('aria-checked') === 'true'));
  await p.locator('.opp-menu [data-itw="t3"]').click();
  await p.locator('.opp-menu [data-itw="t3"]').click();
  ok('Décocher : lien retiré', await p.evaluate(() => JSON.stringify(oppOf('p2').interviews) === '["t2"]'));
  await p.locator('.opp-menu [data-act="opp-menu-close"]').click();
  ok('Terminé : menu fermé, puce « P2 » affichée, alerte « sans entretien » disparue', await p.locator('.opp-menu').count() === 0 && (await txt('.opp-li[data-oid="p2"] > .opp-meta')).includes('P2') && !(await alerts('p2')).includes('Aucun entretien ne l’étaye'));
  ok('Aucun contenu d’entretien dans la page', !(await p.content()).includes('SECRET_CITATION'));
  await p.locator('.opp-li[data-oid="p2"] > .opp-meta .opp-chip').click();
  ok('Retirer d’un clic sur la puce', await p.evaluate(() => oppOf('p2').interviews.length === 0 && document.activeElement.dataset.oid === 'p2') && (await alerts('p2')).includes('Aucun entretien ne l’étaye'));
  // Clavier
  await p.locator('.opp-li[data-oid="p2"] > .opp-meta [data-act="opp-itw-open"]').focus(); await p.keyboard.press('Enter');
  ok('Clavier : Entrée ouvre le menu, le premier choix a le focus', await p.evaluate(() => document.activeElement.classList.contains('opp-mi')));
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter');
  ok('Clavier : flèche bas puis Entrée coche', await p.evaluate(() => oppOf('p2').interviews.length === 1));
  await p.keyboard.press('Escape');
  ok('Clavier : Échap ferme le menu et rend le focus', await p.locator('.opp-menu').count() === 0 && await p.evaluate(() => document.activeElement.dataset.oid === 'p2'));
  // Sous-problème
  await p.evaluate(() => { const st = clone(S); st.opp.nodes.push({ id: 'sp1', kind: 'opp', parent: 'p1', text: 'Sous-problème S', order: 0, created: 1, interviews: [] }); loadState(st); tab = 'opportunities'; render(); });
  ok('Sous-problème : entretiens liés et alerte aussi', await p.locator('.opp-li[data-oid="sp1"] > .opp-meta [data-act="opp-itw-open"]').count() === 1 && (await alerts('sp1')).includes('Aucun entretien ne l’étaye'));
  ok('Une idée n’a pas d’entretiens à lier', await p.locator('.opp-li[data-oid="i2"] > .opp-meta [data-act="opp-itw-open"]').count() === 0);

  // Thème → problème
  ok('Bouton « + Problème depuis un thème d’entretien » actif', await p.locator('[data-act="opp-theme-open"]:not([aria-disabled])').count() === 1);
  await p.click('[data-act="opp-theme-open"]');
  ok('Menu des thèmes : libellé et participants', (await txt('.opp-menu')).includes('Frais cachés') && (await txt('.opp-menu')).includes('2 participants'));
  await p.screenshot({ path: SHOT + '/33-menu-themes.png' });
  await p.locator('.opp-menu [data-act="opp-theme"]').click();
  const nv = await p.evaluate(() => S.opp.nodes.filter(n => n.text === 'Frais cachés'));
  ok('Thème → problème créé avec le seul libellé et les entretiens du thème', nv.length === 1 && nv[0].kind === 'opp' && nv[0].parent === null && JSON.stringify(nv[0].interviews.slice().sort()) === '["t1","t2"]' && nv[0].fiches.length === 0);
  ok('Le nouveau problème a le focus, aucune citation reprise', await p.evaluate(() => document.activeElement.dataset.oid === S.opp.nodes.find(n => n.text === 'Frais cachés').id) && !(await p.evaluate(() => JSON.stringify(S.opp))).includes('SECRET_CITATION') && !(await p.evaluate(() => JSON.stringify(S.opp))).includes('Paiement trop long'));
  await p.click('[data-act="opp-theme-open"]'); await p.locator('.opp-menu [data-act="opp-theme"]').click();
  ok('Même thème une seconde fois : pas de doublon', await p.evaluate(() => S.opp.nodes.filter(n => n.text === 'Frais cachés').length === 1) && (await txt('#toast')).includes('existe déjà'));
  await p.evaluate(() => { const n = S.opp.nodes.find(x => x.text === 'Frais cachés'); n.text = 'FRAIS cachés'; n.interviews = ['t1']; render(); });
  await p.click('[data-act="opp-theme-open"]'); await p.locator('.opp-menu [data-act="opp-theme"]').click();
  ok('Texte normalisé (casse) : le problème existant est repris, ses entretiens complétés, pas de doublon', await p.evaluate(() => { const l = S.opp.nodes.filter(n => itwNorm(n.text) === 'frais cachés'); return l.length === 1 && JSON.stringify(l[0].interviews.slice().sort()) === '["t1","t2"]'; }));
  await seed({ interviews: [] });
  ok('Sans thème : bouton désactivé avec explication visible', await p.locator('[data-act="opp-theme-open"][aria-disabled="true"]').count() === 1 && (await txt('.opp-addhint')).includes('Aucun thème'));
  await p.click('[data-act="opp-theme-open"]', { force: true });
  ok('Sans thème : le clic explique et n’ouvre rien', await p.locator('.opp-menu').count() === 0 && (await txt('#toast')).includes('Aucun thème'));
  ok('Sans entretien du tout : le menu de liaison renvoie vers les entretiens', await (async () => { await p.locator('.opp-li[data-oid="p2"] > .opp-meta [data-act="opp-itw-open"]').click(); const r = (await txt('.opp-menu')).includes('Aucun entretien saisi') && await p.locator('.opp-menu [data-act="opp-itw-go"]').count() === 1; await p.keyboard.press('Escape'); return r; })());
  // Suppression d'un entretien
  await seed();
  await tab('interviews'); await p.click('.itw-item[data-id="t1"]'); await p.click('[data-act="itw-del"]');
  ok('Supprimer un entretien : la confirmation cite les problèmes de l’arbre', (await txt('.modal-back')).includes('retiré de 1 problème'), await txt('.modal-back'));
  await confirm();
  ok('Entretien supprimé : son id disparaît de l’arbre', await p.evaluate(() => !S.interviews.some(x => x.id === 't1') && !S.opp.nodes.some(n => n.interviews.includes('t1'))));
  // oppClean sur données abîmées
  const dirty3 = await p.evaluate(() => oppClean({ outcome: { text: 'o' }, nodes: [
    { id: 'a', kind: 'opp', text: 'P', interviews: ['t1', 't1', 7, null, '', 't2'] }, { id: 'b', kind: 'idea', parent: 'a', text: 'I', interviews: ['t1'] },
    { id: 'c', kind: 'opp', text: 'Q', interviews: 'abîmé' }, { id: 'd', kind: 'opp', text: 'R' }] }));
  const dg = id => dirty3.nodes.find(n => n.id === id);
  ok('oppClean : entretiens en chaînes sans doublon, forme abîmée → vide, jamais affichés sur une idée', JSON.stringify(dg('a').interviews) === '["t1","t2"]' && JSON.stringify(dg('b').interviews) === '["t1"]' && dg('c').interviews.length === 0 && dg('d').interviews.length === 0, JSON.stringify(dirty3));
  // Texte piégé
  await p.evaluate(() => { const st = clone(S); st.interviews = [{ id: 'x1', date: '', who: '<img src=x onerror="window.__xss=1">', segment: '', quotes: '', pains: '', needs: '', opps: '', fiches: [] }];
    st.opp = { outcome: { text: 'O', metric: '' }, nodes: [{ id: 'q1', kind: 'opp', parent: null, text: 'Q', order: 0, created: 1, interviews: ['x1'] }] }; loadState(st); tab = 'opportunities'; render(); });
  ok('Pseudonyme piégé échappé (puce et menu)', await p.locator('.opp-chip img').count() === 0 && !(await p.evaluate(() => window.__xss)));
  await p.locator('[data-act="opp-itw-open"]').click();
  ok('Pseudonyme piégé échappé dans le menu', await p.locator('.opp-menu img').count() === 0 && !(await p.evaluate(() => window.__xss)));
  await p.keyboard.press('Escape');
  await seed();
  await p.screenshot({ path: SHOT + '/34-clair.png' });
  await p.evaluate(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
  await p.screenshot({ path: SHOT + '/35-sombre.png' });
  await p.evaluate(() => { document.documentElement.removeAttribute('data-theme'); });
  await p.evaluate(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
  await p.screenshot({ path: SHOT + '/24-tests-sombre.png' });

  // ===== Étape 4 : l'objectif suit un indicateur de Pilotage =====
  await p.evaluate(() => { document.documentElement.removeAttribute('data-theme'); });
  const mtr = { id: 'ad', name: 'Adoption <b id="xm">x</b>', persp: 'value', unit: '%', dir: 'up', question: 'Q ?', target: 60, threshold: 30, scope: { type: 'product', key: '' }, readings: [{ date: '2026-10-01', value: 30, note: '' }, { date: '2026-10-05', value: 40, note: '' }] };
  const seedM = (metric, items = [mtr]) => seed({ metrics: { items, decisions: [], calc: {} }, opp: { outcome: { text: 'Objectif', metric }, nodes: [{ id: 'p1', kind: 'opp', parent: null, text: 'Un problème', order: 0, created: 1, interviews: [] }] } });
  const mbox = '.opp-li[data-oid="outcome"] > .opp-metric';
  const metric = () => p.evaluate(() => S.opp.outcome.metric);
  const lines0 = () => p.evaluate(() => localStorage.getItem('opo-pilot-seg'));
  await seedM('');
  const pick = () => p.click(mbox + ' [data-act="opp-met-pick"]');
  const choose = v => p.click(`.opp-menu [data-act="opp-met-set"][data-id="${v}"]`);
  ok('Sans indicateur : invitation facultative sous l’objectif, aucune valeur affichée', (await txt(mbox)).includes('Suivre avec un indicateur de Pilotage') && (await txt(mbox)).includes('facultatif') && await p.locator(mbox + ' .opp-mcard').count() === 0);
  await p.screenshot({ path: SHOT + '/40-indicateur-invitation.png' });
  await pick();
  ok('Menu ouvert, focus sur « Aucun »', await p.evaluate(() => document.activeElement.matches('.opp-mi[data-act="opp-met-set"]') && document.activeElement.textContent.startsWith('Aucun')) && await p.getAttribute(mbox + ' [data-act="opp-met-pick"]', 'aria-expanded') === 'true');
  const groups = await p.$$eval('.opp-menu .opp-mn', g => g.map(x => x.textContent));
  ok('Menu groupé par perspective puis indicateurs saisis, « Aucun » en premier', groups.join('|') === 'Prévisibilité|Équipe / flux|Technique / qualité|Fonctionnel / valeur|Mes indicateurs (saisis)' && (await p.$eval('.opp-menu .opp-mi', o => o.textContent)).startsWith('Aucun'), groups.join('|'));
  ok('Nom saisi échappé dans le menu', await p.locator('.opp-menu b#xm').count() === 0 && (await p.$$eval('.opp-menu .opp-mi', o => o.some(x => x.textContent.includes('<b id="xm">')))));
  await p.screenshot({ path: SHOT + '/41-indicateur-choix.png' });
  await p.keyboard.press('Escape');
  ok('Échap referme le menu sans rien lier, focus rendu à l’objectif', await p.locator('.opp-menu').count() === 0 && await metric() === '' && await p.evaluate(() => document.activeElement.dataset.oid === 'outcome'));
  await pick(); await p.click('#view h2, #view .page-head', { position: { x: 5, y: 5 } }).catch(() => {});
  ok('Clic ailleurs referme le menu sans rien lier', await p.locator('.opp-menu').count() === 0 && await metric() === '');
  await pick(); await choose('item:ad');
  ok('Lier un indicateur saisi : id enregistré, menu refermé', await metric() === 'item:ad' && await p.locator('.opp-menu').count() === 0);
  const card = await txt(mbox);
  ok('Indicateur saisi : nom, dernier relevé, cible et état', card.includes('Adoption <b id="xm">x</b>') && card.includes('40 %') && card.includes('relevé du') && card.includes('Cible ≥ 60 %') && card.includes('seuil 30 %') && card.includes('À surveiller'), card);
  ok('Nom piégé échappé dans la carte', await p.locator(mbox + ' b#xm').count() === 0 && await p.locator(mbox + ' .opp-mcard .met-spark').count() === 1);
  await p.screenshot({ path: SHOT + '/42-indicateur-saisi.png' });
  await p.reload(); await p.waitForSelector('nav.tabs');
  ok('Sauvegarde : le lien survit au rechargement', await p.evaluate(() => S.opp.outcome.metric) === 'item:ad');
  await seedM('item:ad');
  // Voir dans Pilotage
  await p.click(mbox + ' [data-act="opp-met-go"]');
  ok('« Voir dans Pilotage » ouvre la perspective de l’indicateur', await p.evaluate(() => tab) === 'pilot' && await lines0() === 'value' && (await p.locator('#met-ad').count()) === 1);
  // Indicateur calculé : même valeur que la carte de Pilotage, ou « Données insuffisantes » tel quel
  await seedM('lead');
  const calc = await p.evaluate(() => { const c = metCards('team', true).find(x => x.id === 'lead'); return { none: !c.res, why: c.why }; });
  ok('Indicateur calculé sous le seuil : « Données insuffisantes » rendu tel quel, sans valeur inventée', calc.none && (await txt(mbox)).includes('Données insuffisantes') && (await txt(mbox)).includes('Lead time'), await txt(mbox));
  await seedM('hyp-verdicts');
  const hv = await p.evaluate(() => { const c = metCards('value', true).find(x => x.id === 'hyp-verdicts'); return c.res ? c.res.value : null; });
  ok('Indicateur calculé : la valeur affichée est celle de la carte de Pilotage', hv !== null ? (await txt(mbox)).includes(hv) : (await txt(mbox)).includes('Données insuffisantes'), `${hv}`);
  await p.click(mbox + ' [data-act="opp-met-go"]');
  ok('Voir dans Pilotage (calculé) : perspective « value »', await lines0() === 'value' && await p.evaluate(() => tab) === 'pilot');
  // Changer puis délier
  await seedM('lead');
  await pick();
  ok('Changer : l’indicateur actuel est marqué et a le focus', await p.evaluate(() => document.activeElement.dataset.id === 'lead' && document.activeElement.getAttribute('aria-current') === 'true'));
  await choose('item:ad');
  ok('Changer : le nouvel indicateur remplace l’ancien', await metric() === 'item:ad');
  await p.click(mbox + ' [data-act="opp-met-off"]');
  ok('Délier : métrique vide, invitation de retour, objectif intact', await metric() === '' && (await txt(mbox)).includes('Suivre avec un indicateur') && await p.evaluate(() => S.opp.outcome.text === 'Objectif' && S.opp.nodes.length === 1));
  await pick(); await choose('');
  ok('« Aucun » dans la liste délie aussi', await metric() === '');
  // Disparu ou archivé : signalé, jamais perdu
  await seedM('item:ad', []);
  const gone = await txt(mbox);
  ok('Indicateur supprimé : « introuvable », valeur conservée, rien d’inventé', gone.includes('introuvable') && gone.includes('Changer') && gone.includes('Délier') && await metric() === 'item:ad' && await p.locator(mbox + ' .opp-mcard').count() === 0, gone);
  await p.screenshot({ path: SHOT + '/43-indicateur-introuvable.png' });
  await pick();
  ok('Menu avec un indicateur introuvable : entrée « introuvable » marquée actuelle', await p.evaluate(() => document.activeElement.dataset.id === 'item:ad' && document.activeElement.textContent.includes('introuvable')));
  await p.keyboard.press('Escape');
  ok('Fermer le menu ne perd pas la valeur', await metric() === 'item:ad');
  await seedM('item:ad', [{ ...mtr, archived: true }]);
  ok('Indicateur archivé : signalé « introuvable », valeur conservée', (await txt(mbox)).includes('introuvable') && await metric() === 'item:ad');
  await p.evaluate(() => { S.metrics.items[0].archived = false; render(); });
  ok('Restauré : l’indicateur réapparaît tout seul', (await txt(mbox)).includes('40 %') && !(await txt(mbox)).includes('introuvable'));
  await seedM('met-inconnu');
  ok('Identifiant calculé inconnu : « introuvable » aussi, valeur conservée', (await txt(mbox)).includes('introuvable') && await metric() === 'met-inconnu');
  // Sans aucun indicateur disponible
  await seedM('', []);
  await p.evaluate(() => { window.__calc = MET_CALC.splice(0, MET_CALC.length); render(); });
  ok('Sans aucun indicateur : explication claire et renvoi vers Pilotage, pas de liste vide', (await txt(mbox)).includes('Aucun indicateur disponible') && await p.locator(mbox + ' [data-act="opp-met-pick"]').count() === 0 && await p.locator(mbox + ' [data-act="opp-met-go"]').count() === 1);
  await p.evaluate(() => { MET_CALC.push(...window.__calc); render(); });
  // Clavier
  await seedM('');
  await p.focus('.opp-li[data-oid="outcome"]');
  await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
  ok('Clavier : le bouton « Suivre… » est atteignable', await p.evaluate(() => document.activeElement.dataset.act === 'opp-met-pick'), await p.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));
  await p.keyboard.press('Enter');
  ok('Clavier : Entrée ouvre le menu, « Aucun » a le focus', await p.evaluate(() => document.activeElement.classList.contains('opp-mi')));
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown');
  const foc = await p.evaluate(() => document.activeElement.dataset.id);
  await p.keyboard.press('Enter');
  ok('Clavier : flèches puis Entrée lient l’indicateur visé, focus rendu à l’objectif', await metric() === foc && foc !== '' && await p.evaluate(() => document.activeElement.dataset.oid === 'outcome'), `${foc} ${await metric()}`);
  // oppClean sur valeurs abîmées
  const dm = await p.evaluate(() => [oppClean({ outcome: { text: 'o', metric: 'item:' + 'x'.repeat(200) } }).outcome.metric.length, oppClean({ outcome: { text: 'o', metric: 12 } }).outcome.metric, oppClean({ outcome: { text: 'o', metric: ['a'] } }).outcome.metric,
    oppClean({ outcome: { text: 'o', metric: null } }).outcome.metric, oppClean({ outcome: { text: 'o' } }).outcome.metric, oppClean({ outcome: { text: 'o', metric: '  lead ' } }).outcome.metric, oppClean(null).outcome.metric, oppClean({ outcome: { text: 'o', metric: 'a'.repeat(300) } }).outcome.text]);
  ok('oppClean : métrique de 80 caractères au plus, chaîne seulement, absente = vide, espaces retirés', dm[0] === 80 && dm[1] === '' && dm[2] === '' && dm[3] === '' && dm[4] === '' && dm[5] === 'lead' && dm[6] === '', JSON.stringify(dm));
  ok('pcDiff voit un changement d’indicateur lié', await p.evaluate(() => { const a = clone(S), b = clone(S); b.opp.outcome.metric = 'lead'; return JSON.stringify(pcDiff(a, b)).includes('plan d’exploration'); }));
  ok('Aucune donnée personnelle : la carte n’affiche ni assigné ni auteur', await seedM('item:ad').then(() => p.evaluate(() => !/assign|auteur|reporter/i.test(document.querySelector('.opp-metric').textContent))));
  await seedM('item:ad'); await p.evaluate(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
  await p.screenshot({ path: SHOT + '/44-indicateur-sombre.png' });
  await p.evaluate(() => { document.documentElement.removeAttribute('data-theme'); });

  // Aide « Comment ça marche ? » : parcours complet, avec et sans objectif
  for (const withGoal of [true, false]) {
    if (!withGoal) await p.evaluate(() => { S.opp.outcome.text = ''; S.opp.nodes = []; render(); });
    await p.click('#view .page-head-top > [data-act="opp-help"]');
    await p.waitForSelector('#opp-help');
    const tabs = await p.$$eval('#opp-help [role="tab"]', bs => bs.map(x => x.textContent.trim()));
    ok(`Aide du plan (${withGoal ? 'avec' : 'sans'} objectif) : parcours en 7 étapes + gestes du quotidien`, tabs.length === 8 && tabs[1].startsWith('1.') && tabs[6].startsWith('6.'), tabs.join(' | '));
    if (withGoal) {
      await p.locator('#opp-help [role="tab"]', { hasText: '5. Tester' }).click();
      ok('Aide du plan : l’étape Tests explique « + Test »', (await txt('#opp-help [role="tabpanel"]:not([hidden])')).includes('Nouvelle fiche'));
    }
    await p.keyboard.press('Escape');
    ok('Aide du plan : Échap la ferme', await p.locator('#opp-help').count() === 0);
  }

  const L = await log();
  ok('Aucune écriture vers Jira', !L.some(l => l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint') && L.filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucun appel à l’IA', !L.some(l => l.p.startsWith('/api/invest/') || l.p.startsWith('/api/ai')));
  ok('Aucune erreur JavaScript', errors.length === 0 && !(await p.evaluate(() => window.__xss)), errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 1500)); process.exit(1); });
