// Accessibilité transverse : fenêtres modales (focus, piège à focus, nom accessible), noms des champs, navigation du bandeau.
const { chromium } = require('playwright');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); await p.mouse.move(5, 700); };
  const active = () => p.evaluate(() => { const a = document.activeElement; return { tag: a.tagName, id: a.id, text: (a.textContent || '').trim().slice(0, 40), mark: a.dataset ? a.dataset.mark || '' : '' }; });
  const backs = () => p.locator('#modal-root .modal-back').count();

  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');

  /* ---------------------------- Fenêtres modales (#202) ---------------------------- */
  // Déclencheur repérable dans la page, puis une confirmation
  await p.evaluate(() => { const t = $('#view button, #view a[href], #view input'); t.dataset.mark = 'declencheur'; t.focus(); window.__conf = confirmBox('Supprimer ?'); });
  ok('Confirmation : une seule fenêtre ouverte', await backs() === 1);
  ok('Confirmation : nom accessible = titre de la fenêtre', await p.getByRole('dialog', { name: 'Confirmation' }).count() === 1);
  let a = await active();
  ok('Confirmation : le focus initial est sur « Annuler », pas sur « Confirmer »', a.text === 'Annuler', JSON.stringify(a));
  ok('Confirmation : la page dessous est inerte (bandeau, contenu, tiroir)', await p.evaluate(() => ['header.top', '#view', '#drawer-root'].every(s => $(s).inert)));
  await p.keyboard.press('Tab'); a = await active();
  ok('Tab : passe à « Confirmer »', a.text === 'Confirmer', JSON.stringify(a));
  await p.keyboard.press('Tab'); a = await active();
  ok('Tab depuis le dernier bouton : revient à « Annuler » (boucle)', a.text === 'Annuler', JSON.stringify(a));
  await p.keyboard.press('Shift+Tab'); a = await active();
  ok('Maj+Tab depuis le premier bouton : va au dernier (boucle)', a.text === 'Confirmer', JSON.stringify(a));
  for (let i = 0; i < 6; i++) await p.keyboard.press('Tab');
  ok('Six Tab : le focus reste dans la fenêtre', await p.evaluate(() => !!document.activeElement.closest('.modal')));
  await p.keyboard.press('Escape');
  ok('Échap : la fenêtre se ferme et la confirmation vaut « non »', await backs() === 0 && await p.evaluate(() => window.__conf) === false);
  a = await active();
  ok('Échap : le focus revient au déclencheur', a.mark === 'declencheur', JSON.stringify(a));
  ok('Fermée : la page redevient active', await p.evaluate(() => ['header.top', '#view', '#drawer-root'].every(s => !$(s).inert)));

  // Entrée sur le focus initial n'engage pas l'action
  await p.evaluate(() => { window.__conf = confirmBox('Effacer ?'); });
  await p.keyboard.press('Enter');
  ok('Entrée juste après l’ouverture : « Annuler », rien n’est confirmé', await backs() === 0 && await p.evaluate(() => window.__conf) === false);

  // Clic sur le fond : ferme toujours
  await p.evaluate(() => { window.__conf = confirmBox('Fond ?'); });
  await p.mouse.click(5, 5);
  ok('Clic sur le fond : la fenêtre se ferme', await backs() === 0 && await p.evaluate(() => window.__conf) === false);

  // Fenêtre à formulaire : le focus va au premier champ (ajout d'une équipe, Réglages)
  await tab('settings'); await p.click('#cfg-nav [data-to="team-panel"]');
  const add = p.locator('#view [data-act="team-add"]');
  await add.focus(); await add.press('Enter');
  await p.waitForSelector('#modal-root .modal');
  a = await active();
  ok('Formulaire : le focus est sur le premier champ', a.tag === 'INPUT' || a.tag === 'SELECT' || a.tag === 'TEXTAREA', JSON.stringify(a));
  ok('Formulaire : nom accessible « Ajouter une équipe »', await p.getByRole('dialog', { name: 'Ajouter une équipe' }).count() === 1);
  await p.keyboard.press('Escape');
  ok('Formulaire fermé : le focus revient au bouton « Ajouter une équipe »', await p.evaluate(() => document.activeElement.dataset.act) === 'team-add');

  // Deux fenêtres empilées : seule celle du dessus est atteignable ; à sa fermeture, le focus revient dans celle du dessous
  await p.evaluate(() => { modal('Fenêtre du dessous', '<button type="button" class="btn" id="a11y-open2">Ouvrir la suivante</button>'); });
  ok('Fenêtre sans champ : le focus va à son bouton « Fermer »', (await active()).text === 'Fermer');
  await p.focus('#a11y-open2');
  await p.evaluate(() => { window.__conf = confirmBox('Dessus ?'); });
  ok('Empilées : la fenêtre du dessous est inerte', await p.evaluate(() => $$('#modal-root .modal-back')[0].inert && !$$('#modal-root .modal-back')[1].inert));
  for (let i = 0; i < 4; i++) await p.keyboard.press('Tab');
  ok('Empilées : Tab reste dans la fenêtre du dessus', await p.evaluate(() => document.activeElement.closest('.modal-back') === $$('#modal-root .modal-back')[1]));
  await p.keyboard.press('Escape'); a = await active();
  ok('Empilées : Échap ferme celle du dessus et rend le focus à celle du dessous', await backs() === 1 && a.id === 'a11y-open2', JSON.stringify(a));
  ok('Empilées : la fenêtre restante redevient active', await p.evaluate(() => !$('#modal-root .modal-back').inert && $('#view').inert));
  await p.keyboard.press('Escape');
  ok('Dernière fenêtre fermée', await backs() === 0);

  // Déclencheur disparu entre-temps : le focus va au contenu principal, pas au corps du document
  await p.evaluate(() => { const t = document.createElement('button'); t.id = 'a11y-tmp'; t.textContent = 'temp'; $('#view').appendChild(t); t.focus(); confirmBox('Disparu ?'); t.remove(); });
  await p.keyboard.press('Escape'); await p.waitForTimeout(50);
  a = await active();
  ok('Déclencheur disparu : le focus va au contenu principal', a.tag === 'MAIN' && a.id === 'view', JSON.stringify(a));

  // Toutes les fenêtres de Prism passent par modal() : une fenêtre d'aide en profite aussi
  ok('Aucune fenêtre sans nom accessible', await p.evaluate(() => { const r = modal('Aide', '<p>Texte</p>'); const okName = !!r.querySelector('[role="dialog"][aria-labelledby]') && document.getElementById(r.querySelector('[role="dialog"]').getAttribute('aria-labelledby')).textContent === 'Aide'; r._close(); return okName; }));

  /* ------------------------- Noms accessibles des champs (#203) ------------------------- */
  // Nom calculé comme le navigateur : aria-labelledby, aria-label, puis libellés associés (for / imbrication)
  const unnamed = () => p.evaluate(() => {
    const vis = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[hidden]');
    const name = el => {
      const by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => (document.getElementById(id) || {}).textContent || '').join(' ').trim();
      return by || (el.getAttribute('aria-label') || '').trim() || [...(el.labels || [])].map(l => l.textContent).join(' ').trim();
    };
    return $$('input:not([type="hidden"]), select, textarea').filter(el => vis(el) && !name(el))
      .map(el => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${[...el.attributes].filter(a => a.name.startsWith('data-')).map(a => `[${a.name}=${a.value}]`).join('')}`);
  });
  const synced = async fn => { await fn(); await p.waitForFunction(() => !jiraBusy, null, { timeout: 15000 }); };
  await tab('jira');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY');
  await synced(() => p.locator('.panel [data-act="jira-sync"]').click());
  await p.click('#cfg-nav [data-to="jira-fields"]'); await synced(() => p.locator('#view [data-act="jira-fields"]').click());
  const tabs = await p.$$eval('nav.tabs button[data-tab]', l => l.map(x => x.dataset.tab));
  const missing = [];
  for (const t of tabs) { await tab(t); await p.waitForTimeout(100); (await unnamed()).forEach(x => missing.push(`${t}: ${x}`)); }
  await tab('jira');   // Configuration : une section affichée à la fois, chacune contrôlée
  for (const id of await p.$$eval('#cfg-nav a[data-to]', l => l.map(a => a.dataset.to))) { await p.click(`#cfg-nav [data-to="${id}"]`); (await unnamed()).forEach(x => missing.push(`config ${id}: ${x}`)); }
  ok('Tous les onglets : aucun champ visible sans nom accessible', !missing.length, missing.join(' | '));
  // Tiroir du détail d'un ticket (dates de roadmap, objectif, release) : un ticket de chaque niveau
  const keys = await p.evaluate(() => { const l = S.order.map(k => S.issues[k]).filter(Boolean); return [...new Set(l.map(i => i.level))].map(v => l.find(i => i.level === v).key); });
  const inDrawer = [];
  for (const k of keys) { await p.evaluate(k => openDrawer(k), k); (await unnamed()).forEach(x => inDrawer.push(`${k}: ${x}`)); }
  await p.evaluate(() => closeDrawer());
  ok(`Tiroir (${keys.length} niveaux de ticket) : aucun champ sans nom accessible`, keys.length > 1 && !inDrawer.length, inDrawer.join(' | '));
  // Un libellé visible relié : le nom est le libellé, et un clic sur le libellé place le focus dans le champ
  await tab('jira'); await p.click('#cfg-nav [data-to="jira-fields"]');
  const sp = p.locator('#view label.f', { hasText: /^Story points$/ });
  ok('Jira : « Story points » nomme sa liste', await p.getByRole('combobox', { name: 'Story points', exact: true }).count() === 1);
  await sp.click();
  ok('Jira : un clic sur le libellé place le focus dans la liste', await p.evaluate(() => document.activeElement.tagName === 'SELECT' && document.activeElement.labels[0].textContent === 'Story points'));
  await tab('settings'); await p.click('#cfg-nav [data-to="fc-settings"]');
  ok('Réglages : « Vélocité utilisée » nomme sa liste', await p.getByRole('combobox', { name: 'Vélocité utilisée' }).count() === 1);
  /* -------------------- Configuration : menu latéral, une section affichée à la fois (#250, d'après le sommaire #207) -------------------- */
  const nav = () => p.$$eval('#cfg-nav a', l => l.map(a => a.dataset.to));
  const navIds = await nav();
  const secIds = await p.$$eval('#view section.set-sec', l => l.map(x => x.id));
  ok('Configuration : un lien du menu latéral par section, généré depuis les sections', navIds.length === secIds.length && navIds.length >= 10 && secIds.every(id => navIds.includes(id)), navIds.join(','));
  ok('Configuration : groupes « Jira », « Équipe » et « Ce poste », dans cet ordre', JSON.stringify(await p.$$eval('#cfg-nav .cfg-grp-lbl', l => l.map(x => x.textContent))) === '["Jira","Équipe","Ce poste"]');
  ok('Configuration : « Ce poste » regroupe Équipes, Synchronisation entre postes et Données', JSON.stringify(await p.$$eval('#cfg-nav ul[aria-labelledby="cfg-grp-poste"] a', l => l.map(a => a.dataset.to))) === '["team-panel","pc-panel","set-donnees"]');
  ok('Configuration : menu nommé « Sections de la configuration »', await p.getByRole('navigation', { name: 'Sections de la configuration' }).count() === 1);
  ok('Configuration, une seule équipe : le menu propose d’ajouter une équipe', await p.locator('#cfg-nav a[data-to="team-panel"]').textContent() === 'Équipes : ajouter une équipe');
  ok('Configuration : titre « Configuration »', (await p.textContent('#view .page-head h2')).trim() === 'Configuration');
  ok('Configuration : une seule section affichée, signalée dans le menu', await p.locator('#view section.set-sec:visible').count() === 1 && await p.locator('#cfg-nav a[aria-current="true"]').count() === 1);
  await p.focus('#cfg-nav a[data-to="set-donnees"]'); await p.keyboard.press('Enter');
  const go = await p.evaluate(() => ({ focus: document.activeElement === $('#set-donnees-h'), shown: !$('#set-donnees').hidden, n: $$('#view section.set-sec:not([hidden])').length,
    cur: $('#cfg-nav a[aria-current]').dataset.to, top: scrollY === 0 }));
  ok('Entrée sur « Données » : seule section affichée, focus sur son titre, signalée dans le menu', go.focus && go.shown && go.n === 1 && go.cur === 'set-donnees' && go.top, JSON.stringify(go));
  await p.evaluate(() => { S.jmode = { ...(S.jmode || {}), mode: 'kanban', from: 'board' }; render(); });
  const kTxt = await p.textContent('#cfg-nav');
  ok('Kanban : menu latéral sans « sprint », avec la section « Équipe Kanban »', !/sprint/i.test(kTxt) && (await nav()).includes('kb-settings') && !(await nav()).includes('fc-settings'), kTxt);
  await p.evaluate(() => { S.jmode = { ...(S.jmode || {}), mode: 'scrum' }; render(); });
  // Bouton de fermeture des notifications d'erreur : cible de 24 × 24 px au moins
  await p.evaluate(() => toast('Erreur de test', 'err'));
  const x = await p.locator('#toast .toast-close').last().boundingBox();
  ok('Notification : « × » d’au moins 24 × 24 px', x && x.width >= 24 && x.height >= 24, JSON.stringify(x));
  await p.evaluate(() => { $('#toast').innerHTML = ''; });

  /* -------------------- Bandeau : onglet courant et menus au clavier (#205) -------------------- */
  const focused = () => p.evaluate(() => { const a = document.activeElement; return a.dataset.tab || (a.classList.contains('tab-group-btn') ? 'titre:' + a.parentElement.dataset.group : a.tagName); });
  const menuOpen = g => p.locator(`nav.tabs .tab-group[data-group="${g}"] .tab-menu`).isVisible();
  const expanded = g => p.getAttribute(`nav.tabs .tab-group[data-group="${g}"] .tab-group-btn`, 'aria-expanded');
  const current = () => p.$$eval('nav.tabs [aria-current]', l => l.map(x => `${x.dataset.tab}=${x.getAttribute('aria-current')}`).join(','));
  await tab('home');
  ok('Onglet courant : Accueil seul porte aria-current="page"', await current() === 'home=page', await current());
  await p.focus('nav.tabs .tab-group[data-group="discovery"] .tab-group-btn');
  await p.keyboard.press('ArrowDown');
  ok('Flèche bas sur « Discovery » : menu ouvert, focus sur la première entrée', await focused() === 'discovery' && await menuOpen('discovery') && await expanded('discovery') === 'true', await focused());
  await p.keyboard.press('ArrowDown');
  ok('Flèche bas : entrée suivante', await focused() === 'interviews', await focused());
  await p.keyboard.press('End');
  ok('Fin : dernière entrée', await focused() === 'experiences', await focused());
  await p.keyboard.press('ArrowDown');
  ok('Flèche bas sur la dernière : revient à la première', await focused() === 'discovery', await focused());
  await p.keyboard.press('ArrowUp');
  ok('Flèche haut sur la première : va à la dernière', await focused() === 'experiences', await focused());
  await p.keyboard.press('Home');
  ok('Début : première entrée', await focused() === 'discovery', await focused());
  await p.keyboard.press('Escape');
  ok('Échap : menu fermé, focus rendu au titre', await focused() === 'titre:discovery' && !(await menuOpen('discovery')) && await expanded('discovery') === 'false', await focused());
  await p.keyboard.press('ArrowRight');
  ok('Flèche droite sur un titre : titre du menu suivant', await focused() === 'titre:backlog', await focused());
  await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft');
  ok('Flèche gauche : élément précédent du bandeau (Accueil)', await focused() === 'home', await focused());
  await p.focus('nav.tabs .tab-group[data-group="backlog"] .tab-group-btn');
  await p.keyboard.press('ArrowUp');
  ok('Flèche haut sur un titre : ouvre sur la dernière entrée', await focused() === 'refinement', await focused());
  await p.keyboard.press('ArrowRight');
  ok('Flèche droite depuis une entrée : ouvre le menu suivant sur sa première entrée', await focused() === 'roadmap' && await menuOpen('roadmap') && !(await menuOpen('backlog')), await focused());
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter');
  await p.mouse.move(5, 700);
  ok('Entrée sur une entrée : l’onglet s’ouvre et porte seul aria-current', await p.evaluate(() => tab) === 'storymap' && await current() === 'storymap=page', await current());
  const rname = await p.evaluate(() => { const b = $('nav.tabs [data-group="roadmap"] .tab-group-btn'); return b.textContent.replace(/\s+/g, ' ').trim(); });
  ok('Titre du menu courant : annonce le groupe complet et le sous-onglet, à 1366 px', await p.getByRole('button', { name: /Roadmap & releases.*Story map/ }).count() === 1, rname);
  await p.focus('nav.tabs .tab-group[data-group="sprint"] .tab-group-btn'); await p.keyboard.press(' ');
  ok('Espace sur un titre : ouvre le menu sur sa première entrée', await focused() === 'planning', await focused());
  await p.keyboard.press('Enter'); await p.mouse.move(5, 700);
  ok('Sprint : le titre annonce « Sprint · Planning »', await p.getByRole('button', { name: /^Sprint · Planning/ }).count() === 1 && await current() === 'planning=page');
  // Souris : le menu reste ouvert un instant quand le curseur sort, puis se ferme
  await p.hover('nav.tabs .tab-group[data-group="discovery"] .tab-group-btn');
  ok('Survol : le menu s’ouvre', await menuOpen('discovery'));
  await p.mouse.move(5, 700);
  const still = await menuOpen('discovery');
  await p.waitForTimeout(400);
  ok('Survol : le menu reste ouvert juste après la sortie du curseur, puis se ferme', still && !(await menuOpen('discovery')));
  // Équipe Kanban : « Flux », sans sprint planning ; les flèches sautent l'entrée cachée
  await p.evaluate(() => { S.jmode = { ...(S.jmode || {}), mode: 'kanban', from: 'board' }; tab = 'suivi'; render(); });
  await p.focus('nav.tabs .tab-group[data-group="sprint"] .tab-group-btn'); await p.keyboard.press('ArrowDown');
  const k1 = await focused(); await p.keyboard.press('ArrowDown'); const k2 = await focused(); await p.keyboard.press('ArrowDown'); const k3 = await focused();
  ok('Kanban : les flèches parcourent Suivi et Revue, sans le planning caché', k1 === 'suivi' && k2 === 'review' && k3 === 'suivi', [k1, k2, k3].join(','));
  await p.keyboard.press('Escape');
  ok('Kanban : le titre annonce « Flux » et le sous-onglet courant', await p.getByRole('button', { name: /^Flux · / }).count() === 1 && await current() === 'suivi=page', await current());
  await p.evaluate(() => { S.jmode = { ...(S.jmode || {}), mode: 'scrum' }; tab = 'home'; render(); });

  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
