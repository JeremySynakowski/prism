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
  const tab = async t => { const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); await p.mouse.move(5, 700); };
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
  await tab('settings');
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

  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
