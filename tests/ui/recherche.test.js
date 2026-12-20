// Recherche globale (palette de commandes, Ctrl + K) : ouverture, recherche sans casse ni accents, groupes et plafond, clavier et ARIA,
// focus piégé et rendu, ouverture de chaque type de résultat, récents, échappement, aucune donnée ajoutée à S, aucun appel réseau.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/recherche', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const log = async () => (await fetch(ORIGIN + '/__test/log')).json();
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const world = fn => p.evaluate(fn);
  const open = async () => { await p.keyboard.press('Control+k'); await p.waitForSelector('#pal-q'); };
  const type = async t => { await p.fill('#pal-q', t); };
  const opts = () => p.$$eval('#pal-list [role="option"]', os => os.map(o => o.querySelector('.pal-t').textContent.replace(/\s+/g, ' ').trim()));
  const groups = () => p.$$eval('#pal-list [role="group"] .pal-gh', gs => gs.map(g => g.textContent.replace(/\s+/g, ' ').trim()));
  const closed = async () => (await p.locator('#pal-back').count()) === 0;
  const pick = async (q, text) => { await open(); await type(q); const o = p.locator('#pal-list [role="option"]', { hasText: text }).first(); await o.click(); };

  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');

  // Données saisies directement (aucun appel Jira) : tickets (dont 12 « Paiement » pour le plafond), fiches, plan, entretien, release, sprints, indicateur, décision, tâche, document
  await p.evaluate(() => {
    const iss = (k, summary, extra = {}) => Object.assign({ key: k, id: k.replace(/\D/g, ''), summary, type: 'Story', subtask: false, level: 0, status: 'À faire', cat: 'new', parent: '', fixVersions: [], labels: [], components: [], due: '', created: '', resolved: '', team: '', sp: 3, jw: {}, _links: [] }, extra);
    for (let n = 1; n <= 12; n++) S.issues['PAY-' + n] = iss('PAY-' + n, 'Paiement par carte, cas ' + n);
    S.issues['PAY-30'] = iss('PAY-30', '<img src=x onerror="window.__xss=1"> Écran d’accueil', { sprints: [{ name: 'Sprint 12', state: 'closed', start: '2026-10-05', end: '2026-10-16', goal: '', id: 12 }] });
    S.issues['PAY-31'] = iss('PAY-31', 'Notifications', { sprints: [{ name: 'Sprint 14', state: 'future', start: '', end: '', goal: '', id: 14 }] });
    S.order = Object.keys(S.issues);
    discNew(); const f1 = S.discovery.find(x => x.id === DISC.sel); f1.title = 'Parcours de paiement mobile';
    discNew(); const f2 = S.discovery.find(x => x.id === DISC.sel); f2.title = 'Estimation des frais de livraison';
    window.__f1 = f1.id; window.__f2 = f2.id;
    S.opp = oppClean({ plans: [{ id: 'p1', outcome: { text: 'Réduire les abandons de panier', metric: '' }, nodes: [
      { id: 'o1', kind: 'opp', parent: null, text: 'Frais de livraison découverts trop tard', order: 0 },
      { id: 'i1', kind: 'idea', parent: 'o1', text: 'Afficher les frais dès la fiche produit', order: 0, fiches: [f2.id] }] }] });
    S.interviews = itwClean([{ id: 'x1', date: '2026-11-20', who: 'P7', segment: 'Segment confidentiel', quotes: 'verbatim zébulon', pains: 'Le paiement échoue', needs: '', opps: '',
      themes: { 'pains|le paiement échoue': 'Échec de paiement' }, fiches: [], created: 1, updated: 1 }]);
    S.slices.push({ id: 'r9', name: 'Release Aurore', date: '2026-12-20', delivered: '' });
    S.metrics.items.push({ id: 'm1', name: 'Taux d’abandon du panier', persp: 'value', unit: '%', dir: 'down', question: '', target: null, threshold: null, scope: { type: 'product', key: '' }, impact: false, readings: [], archived: false, created: '2026-11-01' });
    S.metrics.decisions.push({ id: 'd1', metric: 'item:m1', text: 'Réduire la taille des lots de livraison', date: '2026-11-20', value: null, review: '' });
    S.todo.items.push({ id: 't1', text: 'Préparer la démo client', due: '', week: false, key: '', done: '', created: '2026-11-20' });
    S.docs.push({ id: 'dc1', name: 'Cahier des charges paiement.pdf', kind: 'pdf', size: 1, added: 1, key: null });
    render();
  });

  // 1. Bouton du bandeau et ouverture par Ctrl + K
  ok('Bouton de recherche dans le bandeau, avec nom accessible et raccourci annoncé', await p.getAttribute('#search-btn', 'aria-label') === 'Rechercher dans Prism' && /Ctrl \+ K/.test(await p.getAttribute('#search-btn', 'title')) && await p.getAttribute('#search-btn', 'aria-keyshortcuts') === 'Control+K');
  const keysBefore = await p.evaluate(() => Object.keys(localStorage).sort().join(','));
  await p.focus('#search-btn');
  await open();
  ok('Ctrl + K ouvre une boîte de dialogue modale', await p.getAttribute('.pal', 'role') === 'dialog' && await p.getAttribute('.pal', 'aria-modal') === 'true' && !!(await p.getAttribute('.pal', 'aria-label')));
  ok('Le focus est dans la saisie, un combobox lié à la liste de résultats', await p.evaluate(() => document.activeElement.id) === 'pal-q' && await p.getAttribute('#pal-q', 'role') === 'combobox' && await p.getAttribute('#pal-q', 'aria-controls') === 'pal-list' && await p.getAttribute('#pal-list', 'role') === 'listbox');
  ok('Sans saisie : accès rapide proposé, un premier choix sélectionné', (await groups()).join('|') === 'Accès rapide' && (await opts()).length === 6 && await p.getAttribute('#pal-o-0', 'aria-selected') === 'true' && await p.getAttribute('#pal-q', 'aria-activedescendant') === 'pal-o-0');
  await p.screenshot({ path: SHOT + '/vide.png' });

  // 2. Échap ferme et rend le focus à l'élément d'origine ; Ctrl + K rouvre, puis ferme
  await p.keyboard.press('Escape');
  ok('Échap ferme la recherche et rend le focus au bouton d’origine', await closed() && await p.evaluate(() => document.activeElement.id) === 'search-btn');
  await open(); await p.keyboard.press('Control+k');
  ok('Ctrl + K une seconde fois referme la boîte', await closed());
  await p.click('#search-btn'); await p.waitForSelector('#pal-q');
  ok('Le bouton du bandeau ouvre aussi la recherche', await p.evaluate(() => document.activeElement.id) === 'pal-q');

  // 3. Focus piégé : Tab reste entre la saisie et le bouton Fermer
  await p.keyboard.press('Tab');
  const f1 = await p.evaluate(() => document.activeElement.id); await p.keyboard.press('Tab');
  const f2 = await p.evaluate(() => document.activeElement.id); await p.keyboard.press('Shift+Tab');
  ok('Tab reste dans la boîte (saisie, Fermer, saisie), Maj + Tab revient en arrière', f1 === 'pal-x' && f2 === 'pal-q' && await p.evaluate(() => document.activeElement.id) === 'pal-x');
  await p.click('#pal-x');
  ok('Le bouton Fermer ferme la boîte', await closed());
  await open(); await p.mouse.click(5, 400);
  ok('Un clic hors de la boîte la ferme', await closed());

  // 4. Recherche : accents, casse, plusieurs mots
  await open(); await type('reglages');
  ok('« reglages » trouve la Configuration (sans accents)', (await opts()).some(t => t.startsWith('Configuration')) && (await groups())[0].startsWith('Onglets'), JSON.stringify(await groups()));
  await type('PLANNING');
  ok('Recherche insensible à la casse : « PLANNING » trouve Sprint planning', (await opts()).some(t => /Sprint planning/.test(t)));
  await type('sprint 12');
  ok('Plusieurs mots : « sprint 12 » trouve le sprint', (await opts()).some(t => t.startsWith('Sprint 12')) && (await groups()).includes('Sprints'));
  await type('zzzqq');
  ok('Sans résultat : phrase qui cite la saisie, annonce « Aucun résultat »', /Aucun résultat pour « zzzqq »/.test(await p.textContent('#pal-list')) && await p.textContent('#pal-live') === 'Aucun résultat');

  // 5. Groupes, plafond de 8, annonce du nombre
  await type('paiement');
  const g = await groups();
  ok('Résultats groupés par type, dans l’ordre', ['Tickets Jira', 'Fiches de cadrage', 'Entretiens', 'Décisions'].filter(x => g.some(y => y.startsWith(x))).length >= 2 && g.findIndex(x => x.startsWith('Tickets Jira')) < g.findIndex(x => x.startsWith('Fiches de cadrage')), g.join(' | '));
  ok('Au plus 8 tickets affichés, avec le total et « + 4 autres »', await p.locator('#pal-list [role="group"]:has(#pal-g-issue) [role="option"]').count() === 8 && /\(12\)/.test(g.find(x => x.startsWith('Tickets Jira')) || '') && /\+ 4 autres/.test(await p.textContent('#pal-list')));
  ok('Chaque groupe est un role="group" nommé par son titre', await p.$$eval('#pal-list [role="group"]', gs => gs.length > 1 && gs.every(x => document.getElementById(x.getAttribute('aria-labelledby')))));
  ok('Le nombre de résultats est annoncé', /^\d+ résultats? dans \d+ groupes?$/.test(await p.textContent('#pal-live')), await p.textContent('#pal-live'));
  await p.screenshot({ path: SHOT + '/resultats.png' });

  // 6. Clé de ticket, échappement
  await type('pay-5');
  ok('La clé d’un ticket (« pay-5 ») le place en premier', (await opts())[0].startsWith('PAY-5 '));
  await type('écran');
  ok('Un titre contenant du HTML est affiché comme texte, jamais interprété', (await opts()).some(t => t.includes('<img src=x')) && await p.locator('#pal-list img').count() === 0 && !(await world(() => window.__xss)));

  // 7. Entretiens : pseudonyme et thèmes seulement, jamais les propos ni le segment
  await type('échec');
  ok('Un thème d’entretien trouve l’entretien (pseudonyme), avec ses thèmes en sous-texte', (await opts()).some(t => t.startsWith('P7') && t.includes('Échec de paiement')));
  await type('zebulon');
  ok('Un mot présent seulement dans les propos ne trouve rien', (await opts()).length === 0);
  await type('confidentiel');
  ok('Le segment n’est pas indexé non plus', (await opts()).length === 0);
  await p.keyboard.press('Escape');

  // 8. Clavier : flèches (avec retour au début), Entrée ouvre
  await open(); await type('paiement');
  const n0 = (await opts()).length;
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown');
  ok('Flèche bas déplace la sélection et aria-activedescendant', await p.getAttribute('#pal-q', 'aria-activedescendant') === 'pal-o-2' && await p.getAttribute('#pal-o-2', 'aria-selected') === 'true' && await p.getAttribute('#pal-o-0', 'aria-selected') === 'false');
  await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowUp');
  ok('Flèche haut au début passe au dernier résultat', await p.getAttribute('#pal-q', 'aria-activedescendant') === 'pal-o-' + (n0 - 1));
  await type('pay-3'); await p.keyboard.press('Enter');
  ok('Entrée ouvre le résultat choisi (le ticket PAY-3 dans le tiroir) et ferme la boîte', await closed() && await world(() => drawerKey) === 'PAY-3');
  await world(() => { closeDrawer(); });

  // 9. Ouvrir chaque type de résultat
  await pick('mobile', 'Parcours de paiement mobile');
  ok('Fiche : ouvre la fiche de cadrage', await world(() => tab === 'discovery' && DISC.sel === window.__f1));
  await pick('P7', 'P7');
  ok('Entretien : ouvre l’entretien', await world(() => tab === 'interviews' && ITW.sel === 'x1'));
  await pick('frais dès', 'Afficher les frais dès la fiche produit');
  ok('Plan d’exploration : ouvre l’onglet sur l’idée', await world(() => tab === 'opportunities' && OPP_UI.cur === 'i1'));
  await pick('estimation', 'Test de l’idée');
  ok('Test du plan : ouvre le plan sur la ligne du test', await world(() => tab === 'opportunities' && OPP_UI.cur === 'fiche:' + window.__f2));
  await pick('aurore', 'Release Aurore');
  ok('Release : ouvre l’onglet Releases', await world(() => tab === 'releases'));
  await pick('sprint 12', 'Sprint 12');
  ok('Sprint terminé : ouvre sa review', await world(() => tab === 'review' && RV.sel === 'Sprint 12'));
  await pick('sprint 14', 'Sprint 14');
  ok('Sprint à venir : ouvre son planning', await world(() => tab === 'planning' && PL.sel === 'Sprint 14'));
  await pick('abandon', 'Taux d’abandon du panier');
  ok('Indicateur : ouvre Pilotage sur sa perspective', await world(() => tab === 'pilot' && localStorage.getItem('opo-pilot-seg') === 'value'));
  await pick('lots', 'Réduire la taille des lots');
  ok('Décision : ouvre le journal de Pilotage (Outils)', await world(() => tab === 'pilot' && localStorage.getItem('opo-pilot-seg') === 'tools'));
  await pick('démo', 'Préparer la démo client');
  ok('Tâche : ouvre l’Accueil', await world(() => tab === 'home'));
  await open(); await type('cahier');
  ok('Document : trouvé par son nom', (await opts()).some(t => t.startsWith('Cahier des charges paiement.pdf')) && (await groups()).includes('Documents'));
  await p.keyboard.press('Escape');
  const th = await world(() => themeNow());
  await pick('theme', 'Changer de thème');
  ok('Action « Changer de thème » : bascule le thème', await world(() => themeNow()) !== th);
  await pick('sante', 'Action · ouvre le panneau');
  ok('Action « Santé du backlog » : ouvre le panneau', await world(() => drawerKey === HEALTH), await world(() => String(drawerKey) + ' ' + tab + ' ' + !!document.querySelector('#pal-back')));
  await world(() => closeDrawer());
  await pick('cadrage', 'Fiches de cadrage');
  ok('Onglet : un résultat Onglets va à l’onglet', await world(() => tab === 'discovery'));

  // 10. Récents
  await open();
  const rec = await groups();
  ok('Sans saisie, les derniers éléments ouverts passent avant l’accès rapide', rec[0] === 'Récents' && rec[1] === 'Accès rapide', rec.join('|'));
  ok('Le plus récent en premier (l’onglet Fiches de cadrage)', (await opts())[0].startsWith('Fiches de cadrage'));
  await p.keyboard.press('Escape');

  // 11. Pas de conflit : boîte de dialogue ouverte, champ riche
  await world(() => { modal('Essai', '<div id="ce" contenteditable="true" tabindex="0">texte</div><input id="plain">', [{ label: 'Fermer' }]); });
  await p.keyboard.press('Control+k');
  ok('Ctrl + K n’ouvre pas la recherche par-dessus une boîte de dialogue', await closed());
  await world(() => $('#modal-root .modal-back')._close());
  await world(() => { const d = document.createElement('div'); d.id = 'ce2'; d.contentEditable = 'true'; d.tabIndex = 0; d.textContent = 'x'; document.body.appendChild(d); d.focus(); });
  await p.keyboard.press('Control+k');
  ok('Ctrl + K est laissé à un champ de texte enrichi (contenteditable)', await closed());
  await world(() => document.getElementById('ce2').remove());
  await world(() => { go('home'); }); await p.click('body', { position: { x: 400, y: 600 } });
  await p.keyboard.press('Control+Shift+k');
  ok('Ctrl + Maj + K ne fait rien', await closed());

  // 12. Rien ajouté aux données, aucun appel réseau, thème sombre et portable
  await world(() => { localStorage.removeItem('opo-palette-recent'); });
  const s0 = await p.evaluate(() => JSON.stringify(S));
  await open(); await type('paiement'); await p.keyboard.press('Escape');
  ok('L’état S (donc les sauvegardes) est inchangé par l’ouverture et la recherche', await p.evaluate(() => JSON.stringify(S)) === s0);
  const mid = await p.evaluate(() => JSON.stringify(Object.keys(S)));
  ok('Aucun champ de recherche ou d’index dans S', !/palette|recherche/i.test(mid));
  ok('Seule la clé des récents est ajoutée au localStorage', await p.evaluate(k => Object.keys(localStorage).filter(x => !k.split(',').includes(x)).every(x => ['opo-palette-recent', 'opo-pilot-seg', 'opo-theme', 'opo-opp-cur', 'opo-opp-open', 'opo-backup-since'].includes(x)), keysBefore));
  await world(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
  await open(); await type('paiement'); await p.screenshot({ path: SHOT + '/sombre.png' });
  const ov = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  ok('Pas de débordement horizontal à 1366 px (thème sombre)', !ov);
  await p.keyboard.press('Escape');
  await world(() => { document.documentElement.setAttribute('data-theme', 'light'); });

  const L = await log();
  ok('Aucun appel Jira ni IA, aucune écriture', !L.some(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint' || l.p.startsWith('/api/invest') || l.p.startsWith('/api/ai')), L.map(l => l.m + ' ' + l.p).join(', '));
  ok('Aucune erreur JavaScript', errors.length === 0 && !(await p.evaluate(() => window.__xss)), errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 1500)); process.exit(1); });
