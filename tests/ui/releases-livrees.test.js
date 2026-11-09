// Releases livrées (onglet Releases, story map) : affichage dérivé, sans nouvelle donnée. Une release clôturée (date de livraison
// saisie) passe dans la section « Livrées (n) », repliée par défaut (choix mémorisé sur le poste : localStorage « opo-rel-hist »),
// de la plus récente à la plus ancienne, une ligne compacte chacune (sans avancement chiffré) ; une clôturée dont une Epic / Feature
// a été rouverte reste dans la liste principale ; les menus de rattachement ne la proposent plus (sauf pour le ticket qui y est
// déjà) ; « Rouvrir… » (confirmation) efface la date de livraison ; la story map replie ses livrées de la même façon.
// Aucune écriture vers Jira.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/releases-livrees', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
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
  const tab = async t => { const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const iso = k => p.evaluate(k => addDays(todayS(), k), k);
  const day = k => p.evaluate(k => frDate(addDays(todayS(), k)), k);
  const exp = () => p.getAttribute('[data-act="rel-hist"]', 'aria-expanded');
  const histNames = () => p.$$eval('#fc-hist tr.fc-relhist td[data-c="name"] b', e => e.map(x => x.textContent.trim()));
  const mainNames = () => p.$$eval('#forecast tbody:not(#fc-hist) tr.fc-rel td[data-c="name"] b', e => e.map(x => x.textContent.trim()));
  const opts = sel => p.$$eval(sel + ' option', o => o.map(x => x.value));
  const reload = async () => { await p.reload(); await p.waitForFunction(() => typeof S !== 'undefined' && S.order.length === 49); };

  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await tab('jira');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });

  // Données de démonstration : trois livrées (Alpha -30, Bravo -12, Charlie -2), Delta ouverte, Echo clôturée mais rouverte
  await p.evaluate(() => {
    const d = k => addDays(todayS(), k);
    S.slices = [
      { id: 'alpha', name: 'Alpha', date: d(-33), delivered: d(-30) },
      { id: 'bravo', name: 'Bravo', date: d(-10), delivered: d(-12) },
      { id: 'charlie', name: 'Charlie', date: '', delivered: d(-2) },
      { id: 'delta', name: 'Delta', date: d(20), delivered: '' },
      { id: 'echo', name: 'Echo', date: d(-25), delivered: d(-20) },
    ];
    // Features livrées : elles et leurs stories sont terminées (sinon « rouvertes après livraison »)
    const fin = new Set(['PAY-10', 'PAY-12', 'PAY-15']);
    for (let n = 0; n < 3; n++) Object.values(S.issues).forEach(i => { if (fin.has(i.parent)) fin.add(i.key); });
    fin.forEach(k => { S.issues[k].cat = 'done'; });
    L('PAY-10').release = 'alpha'; L('PAY-12').release = 'bravo'; L('PAY-15').release = 'charlie'; L('PAY-13').release = 'delta'; L('PAY-11').release = 'echo';
    S.issues['PAY-11'].cat = 'indeterminate';
    jiraDirty = true; invalidateModel(); save(); render();
  });
  await tab('releases');
  await p.waitForSelector('#forecast');

  // 1. Repliée par défaut, compteur, résumé, liste principale
  const btn = p.locator('[data-act="rel-hist"]');
  ok('Section « Livrées (3) » : vrai bouton, repliée, aria-expanded et aria-controls', await btn.evaluate(e => e.tagName) === 'BUTTON' && (await btn.textContent()).includes('Livrées (3)')
    && await exp() === 'false' && await btn.getAttribute('aria-controls') === 'fc-hist' && await p.locator('#fc-hist').count() === 1);
  ok('Lignes livrées masquées par l’attribut hidden', await p.locator('#fc-hist').getAttribute('hidden') !== null && !(await p.locator('#fc-hist tr').first().isVisible()));
  ok('Liste principale : la release ouverte et celle rouverte après livraison', JSON.stringify(await mainNames()) === JSON.stringify(['Delta', 'Echo']), JSON.stringify(await mainNames()));
  const sum = (await p.textContent('#fc-histsum')).replace(/\s+/g, ' ').trim();
  ok('Résumé : « 2 en cours · 3 livrées · dernière livrée le … », sans chiffre d’avancement', sum === `2 en cours · 3 livrées · dernière livrée le ${await day(-2)}`, sum);
  await p.locator('#forecast').screenshot({ path: SHOT + '/01-repliee.png' });

  // 2. Clavier : Entrée déplie, le focus reste, Espace replie
  await btn.focus(); await p.keyboard.press('Enter');
  ok('Entrée déplie la section, le focus reste sur le bouton', await exp() === 'true' && await p.locator('#fc-hist').isVisible() && await p.evaluate(() => document.activeElement && document.activeElement.dataset.act) === 'rel-hist');
  ok('Du plus récent livré au plus ancien', JSON.stringify(await histNames()) === JSON.stringify(['Charlie', 'Bravo', 'Alpha']), JSON.stringify(await histNames()));
  const al = (await p.textContent('#fc-hist tr[data-fc="s:alpha"]')).replace(/\s+/g, ' ');
  const ch = (await p.textContent('#fc-hist tr[data-fc="s:charlie"]')).replace(/\s+/g, ' ');
  ok('Ligne compacte : « Livrée le … », écart en jours ouvrés d’après la date saisie, nombre d’Epics / Features',
    al.includes(`Livrée le ${await day(-30)}`) && /\d+ jours? ouvrés? (de retard|d’avance), d’après la date saisie/.test(al) && al.includes('1 Epic / Feature'), al);
  ok('Sans date prévue : écart non calculé, dit', ch.includes('sans date prévue'), ch);
  ok('Livrée : aucun ticket ni point, pas d’avancement chiffré', !/ticket|\bpts?\b|\d+ ?%/.test(al + ch), al);
  const hi = await p.$$eval('#fc-hist tr.fc-histitem', l => l.map(x => [x.dataset.fchist, x.previousElementSibling && x.previousElementSibling.dataset.fc || '']));
  ok('Livrée : ses Epics / Features visibles dès la section dépliée (type, clé, titre), sous leur release, sans le caret', hi.length >= 1 && hi.every(x => x[0]) && await p.locator('#fc-hist tr.fc-histitem').first().isVisible()
    && (await p.textContent('#fc-hist tr[data-fc="s:alpha"] + tr.fc-histitem')).includes('PAY-10'), JSON.stringify(hi));
  ok('Livrée : sous-lignes masquées tant que le caret est replié', await p.locator('#fc-hist tr[data-fcitem]').count() === 0);
  await p.locator('#forecast').screenshot({ path: SHOT + '/02-depliee.png' });
  await p.keyboard.press('Space');
  ok('Espace replie la section, le focus reste', await exp() === 'false' && !(await p.locator('#fc-hist').isVisible()) && await p.evaluate(() => document.activeElement && document.activeElement.dataset.act) === 'rel-hist');

  // 3. Mémoire sur le poste : localStorage, pas dans S
  await btn.click();
  ok('Repli mémorisé dans localStorage (opo-rel-hist), jamais dans S', await p.evaluate(() => localStorage.getItem('opo-rel-hist')) === 'ouvert' && !(await p.evaluate(() => JSON.stringify(S))).includes('opo-rel-hist'));
  await reload(); await tab('releases');
  ok('Après rechargement : section toujours dépliée', await exp() === 'true' && await p.locator('#fc-hist').isVisible());
  await btn.click(); await reload(); await tab('releases');
  ok('Repliée puis rechargement : repliée', await exp() === 'false' && !(await p.locator('#fc-hist').isVisible()));
  await btn.click();

  // 4. Caret : sous-lignes et burnup
  await p.click('#fc-hist [data-act="rel-burn"][data-id="alpha"]');
  ok('Caret d’une livrée : burnup et Epic / Feature rattachée', await p.locator('#fc-hist tr.fc-burn[data-burn="alpha"]').count() === 1 && await p.locator('#fc-hist tr[data-fcitem="PAY-10"]').isVisible());
  await p.click('#fc-hist [data-act="rel-burn"][data-id="alpha"]');

  // 5. Listes de rattachement
  const sel13 = await opts('#forecast select[data-fcrel="PAY-13"]');
  ok('Menu de rattachement : releases ouvertes seulement (ni Alpha, Charlie ni Echo, clôturées)', sel13.includes('delta') && !['alpha', 'charlie', 'echo'].some(x => sel13.includes(x)), JSON.stringify(sel13));
  await p.click('#fc-hist [data-act="rel-burn"][data-id="alpha"]');
  const sel10 = await opts('#fc-hist select[data-fcrel="PAY-10"]');
  ok('Sous-ligne d’une livrée : sa release actuelle reste dans le menu', sel10.includes('alpha') && !sel10.includes('charlie'), JSON.stringify(sel10));
  await p.click('#fc-hist [data-act="rel-burn"][data-id="alpha"]');
  await p.evaluate(() => openDrawer('PAY-13'));
  const dr13 = await opts('.drawer select[data-lrel]');
  ok('Détail du ticket : releases livrées non proposées', dr13.includes('delta') && !dr13.includes('alpha') && !dr13.includes('charlie'), JSON.stringify(dr13));
  await p.click('.drawer header [data-act="close-drawer"]');
  await p.evaluate(() => openDrawer('PAY-10'));
  const dr10 = await p.evaluate(() => { const s = document.querySelector('.drawer select[data-lrel]'); return [s.value, [...s.options].map(o => o.value)]; });
  ok('Détail d’un ticket livré : sa release actuelle reste choisie', dr10[0] === 'alpha' && dr10[1].includes('alpha'), JSON.stringify(dr10));
  await p.click('.drawer header [data-act="close-drawer"]');
  await tab('roadmap');
  const rm13 = await opts('select[data-rmrel="PAY-13"]');
  ok('Frise : même liste de choix, la frise elle-même inchangée', rm13.includes('delta') && !rm13.includes('alpha') && await p.locator('.tl-canvas .ms.rel', { hasText: 'Alpha' }).count() === 1, JSON.stringify(rm13));
  await tab('releases');

  // 6. Rouvrir… : confirmation, la release revient dans les ouvertes
  if (await exp() !== 'true') await btn.click();
  await p.click('#fc-hist [data-act="rel-reopen"][data-id="bravo"]');
  ok('Rouvrir… : fenêtre de confirmation', await p.locator('.modal footer button', { hasText: 'Confirmer' }).count() === 1 && (await p.textContent('.modal')).includes('Bravo'));
  await p.locator('.modal footer button', { hasText: 'Annuler' }).click();
  ok('Annuler : release toujours livrée', (await p.evaluate(() => relById('bravo').delivered)) === await iso(-12));
  await p.click('#fc-hist [data-act="rel-reopen"][data-id="bravo"]');
  await p.locator('.modal footer button', { hasText: 'Confirmer' }).click();
  ok('Confirmer : date de livraison effacée, release dans la liste principale, 2 livrées', await p.evaluate(() => relById('bravo').delivered) === '' && (await mainNames()).includes('Bravo')
    && !(await histNames()).includes('Bravo') && (await btn.textContent()).includes('Livrées (2)'), JSON.stringify([await mainNames(), await histNames()]));
  ok('Rouverte : annoncée, « Clôturer » proposé si elle a de quoi l’être', (await p.textContent('#toast')).includes('release rouverte'));

  // 7. Story map : livrées repliées sous « Livrées (n) », même mémoire que l'onglet Releases (clé opo-rel-hist)
  await p.evaluate(() => localStorage.setItem('opo-rel-hist', 'ferme'));
  await reload(); await tab('storymap');
  const hs = p.locator('details.sm-hist');
  ok('Story map : livrées repliées par défaut sous « Livrées (3) » (Alpha, Charlie, Echo)', await hs.count() === 1 && await hs.evaluate(e => e.open) === false && (await hs.locator(':scope > summary').textContent()).includes('Livrées (3)'));
  await hs.locator(':scope > summary').click();
  ok('Story map : dépliée au clic, détail des releases livrées, choix mémorisé', await hs.evaluate(e => e.open) === true && await p.locator('details.sm-hist .sm-done-rel').count() === 3
    && await p.evaluate(() => localStorage.getItem('opo-rel-hist')) === 'ouvert');
  await reload(); await tab('storymap');
  ok('Story map : dépliée mémorisée au rechargement', await p.locator('details.sm-hist').evaluate(e => e.open) === true);
  await p.screenshot({ path: SHOT + '/03-storymap.png' });
  await tab('releases');
  ok('Même mémoire que l’onglet Releases : section dépliée aussi', await exp() === 'true');
  await tab('storymap');
  await p.locator('details.sm-hist > summary').click();
  ok('Story map : repliée mémorisée', await p.evaluate(() => localStorage.getItem('opo-rel-hist')) === 'ferme');

  // 8. Cas limites : aucune livrée, aucune en cours
  await tab('releases');
  await p.evaluate(() => { S.slices.forEach(s => { s.delivered = ''; }); invalidateModel(); save(); render(); });
  ok('Aucune livrée : ni section ni résumé', await p.locator('[data-act="rel-hist"]').count() === 0 && await p.locator('#fc-histsum').count() === 0 && await p.locator('#fc-hist').count() === 0);
  await p.evaluate(() => { S.slices = S.slices.slice(0, 3); S.slices.forEach((s, n) => { s.delivered = addDays(todayS(), -2 - n); }); L('PAY-11').release = ''; invalidateModel(); save(); render(); });
  ok('Plus aucune release en cours : message clair, section des livrées gardée', (await p.textContent('#forecast')).includes('Aucune release en cours : toutes sont livrées.') && await p.locator('[data-act="rel-hist"]').count() === 1);
  await p.locator('[data-act="rel-hist"]').click();
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.locator('#forecast').screenshot({ path: SHOT + '/04-sombre.png' });
  await p.emulateMedia({ colorScheme: 'light' });

  // 9. Lecture seule
  const log = (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint');
  ok('Aucune écriture vers Jira', log.length > 0 && log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
