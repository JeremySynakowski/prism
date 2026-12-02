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
  ok('Menu Discovery : Cadrage, Entretiens, Opportunités, Expériences dans cet ordre', (await p.$$eval('nav.tabs .tab-group[data-group="discovery"] button[data-tab]', bs => bs.map(x => x.dataset.tab).join(','))) === 'discovery,interviews,opportunities,experiences');
  ok('Entrée « Opportunités » : libellé et libellé court', (await p.textContent('nav.tabs button[data-tab="opportunities"]')).trim() === 'Opportunités' && await p.getAttribute('nav.tabs button[data-tab="opportunities"]', 'data-short') === 'Opportunités');
  ok('État de départ : S.opp vide', await p.evaluate(() => S.opp.outcome.text === '' && S.opp.nodes.length === 0));
  await tab('opportunities');
  ok('Titre du menu : « Discovery · Opportunités »', (await txt('nav.tabs .tab-group[data-group="discovery"] .tab-group-btn')).includes('Opportunités'));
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
  ok('Synchronisation : la différence est annoncée', diff.some(t => t.includes('arbre')), JSON.stringify(diff));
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

  const L = await log();
  ok('Aucune écriture vers Jira', !L.some(l => l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint') && L.filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucun appel à l’IA', !L.some(l => l.p.startsWith('/api/invest/') || l.p.startsWith('/api/ai')));
  ok('Aucune erreur JavaScript', errors.length === 0 && !(await p.evaluate(() => window.__xss)), errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 1500)); process.exit(1); });
