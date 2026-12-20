// Story map et releases livrées : une release clôturée (date de livraison saisie) sort de la grille de travail. Ses stories
// (posées dans sa tranche, ou sans tranche sous une Epic / Feature qui y est rattachée) ne sont plus à placer : un bandeau
// replié « MVP · livrée le … · n stories » les résume, dépliable en lecture seule. Plus aucune modification depuis la
// story map (glisser-déposer, détail du ticket, renommage, date prévue, ordre, suppression, tranches depuis les versions),
// refusée dans le modèle. Effacer la date de livraison la remet dans la grille. Données inchangées, aucune écriture vers Jira.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/smlivree', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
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
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const st = () => p.evaluate(() => S);
  const iso = k => p.evaluate(k => addDays(todayS(), k), k);
  const day = k => p.evaluate(k => frDate(addDays(todayS(), k)), k);
  const slice = k => p.evaluate(k => (S.local[k] || {}).slice || '', k);
  const cards = () => p.$$eval('.sm [data-story]', l => l.map(e => e.dataset.story));
  const laneNames = () => p.$$eval('.sm .lane-name', l => l.map(e => e.textContent.trim()));

  // 1. Connexion, lecture du backlog (SAFe : PAY-1 → PAY-10, PAY-11, PAY-12)
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const [mvp, r2, r3] = await p.evaluate(() => S.slices.map(s => s.id));
  const kids = k => p.evaluate(k => Object.values(S.issues).filter(i => i.parent === k && !i.subtask).map(i => i.key).sort(), k);
  const s10 = await kids('PAY-10'), s12 = await kids('PAY-12');
  // Story map : stories de PAY-10 posées dans MVP sauf une (sans tranche, mais PAY-10 est rattachée à MVP) ;
  // une story de PAY-12 (ouverte) posée dans MVP, une autre dans Release 2
  const [inMvp, noSlice, open12, inR2] = [s10[0], s10[1], s12[0], s12[1]];
  await p.evaluate(([s10, noSlice, open12, inR2, mvp, r2]) => {
    s10.forEach(k => { if (k !== noSlice) L(k).slice = mvp; });
    L(open12).slice = mvp; L(inR2).slice = r2; S.settings.storymap.showDone = true; save(); render();
  }, [s10, noSlice, open12, inR2, mvp, r2]);
  await tab('storymap');
  ok('Release ouverte : sa tranche est dans la grille', (await laneNames()).includes('MVP') && await p.locator(`.sm td[data-lane="${mvp}"]`).count() > 0
    && (await cards()).includes(inMvp) && await p.locator('.sm-done-rel[data-smdone]').count() === 0);
  await p.screenshot({ path: SHOT + '/01-avant.png' });

  // 2. Clôture de MVP (PAY-10 rattachée et terminée)
  await p.evaluate(([mvp]) => {
    relSet('PAY-10', mvp);
    const all = new Set(['PAY-10']); Object.values(S.issues).forEach(i => { if (all.has(i.parent)) all.add(i.key); });
    all.forEach(k => { S.issues[k].cat = 'done'; }); jiraDirty = true; save(); render();
  }, [mvp]);
  ok('Clôture acceptée', await p.evaluate(([id, d]) => relSetDelivered(relById(id), d), [mvp, await iso(-2)]) === true);
  await p.evaluate(() => { save(); render(); });
  const before = JSON.stringify({ slices: (await st()).slices, local: Object.fromEntries(Object.entries((await st()).local).map(([k, v]) => [k, v.slice || ''])) });

  // 3. La tranche sort de la grille ; ses stories ne sont plus à placer
  ok('Release livrée : plus de tranche dans la grille (ni ligne ni cellule)', !(await laneNames()).includes('MVP') && await p.locator(`.sm td[data-lane="${mvp}"]`).count() === 0
    && (await laneNames()).includes('Release 2'), JSON.stringify(await laneNames()));
  const shown = await cards();
  ok('Ses stories ne sont plus dans la grille, ni dans « À découper »', !s10.some(k => shown.includes(k)) && !shown.includes(open12) && shown.includes(inR2), JSON.stringify(shown));
  const ban = p.locator(`.sm-done-rel[data-smdone="${mvp}"]`);
  const sum = (await ban.locator('summary').textContent()).replace(/\s+/g, ' ').trim();
  const n = s10.length + 1;
  ok('Bandeau replié « MVP · livrée le … · n stories »', await ban.count() === 1 && !(await ban.evaluate(e => e.open))
    && sum.startsWith('MVP') && !!await ban.locator('summary svg.ico').count() && sum.includes(`livrée le ${await day(-2)}`) && sum.includes(`${n} stories`), sum);
  ok('Bandeau : story pas terminée signalée', sum.includes('1 non terminée'), sum);
  const okColor = await p.evaluate(() => { const i = document.createElement('i'); i.style.color = 'var(--ok)'; document.body.appendChild(i); const c = getComputedStyle(i).color; i.remove(); return c; });
  ok('Bandeau en vert (comme sur la roadmap et l’Accueil)', await ban.locator('summary b').evaluate(e => getComputedStyle(e).color) === okColor);
  ok('Bandeau hors de la grille de travail', await p.locator('.sm .sm-done-rel').count() === 0 && await p.locator('.sm-scroll .sm-done-rel').count() === 0);
  await p.screenshot({ path: SHOT + '/02-apres-replie.png' });
  // Les releases livrées sont repliées sous « Livrées (n) » : on déplie d'abord cette section
  if (!await p.locator('details.sm-hist').evaluate(e => e.open)) await p.locator('details.sm-hist > summary').click();
  await ban.locator('summary').click();
  const list = await ban.locator('[data-smkey]').evaluateAll(l => l.map(e => e.dataset.smkey));
  ok('Déplié : stories de la release en lecture seule (ni glisser-déposer ni cellule)', [...s10, open12].every(k => list.includes(k)) && list.length === n
    && await ban.locator('[draggable], [data-story], [data-cell]').count() === 0 && (await ban.textContent()).includes('lecture seule'), JSON.stringify(list));
  await p.screenshot({ path: SHOT + '/03-apres-deplie-clair.png' });
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.screenshot({ path: SHOT + '/04-apres-deplie-sombre.png' });
  await p.emulateMedia({ colorScheme: 'light' });

  // 4. Refus dans le modèle : déplacement d'une story vers ou depuis une release livrée
  ok('Modèle : sortir une story d’une release livrée, refusé', await p.evaluate(([k, id]) => smSetSlice(k, id), [inMvp, r2]) === false && await slice(inMvp) === mvp
    && (await p.textContent('#toast')).includes('livrée'));
  ok('Modèle : y poser une story, refusé', await p.evaluate(([k, id]) => smSetSlice(k, id), [inR2, mvp]) === false && await slice(inR2) === r2);
  ok('Modèle : story sans tranche sous une Epic / Feature livrée, refusée', await p.evaluate(([k, id]) => smSetSlice(k, id), [noSlice, r2]) === false && await slice(noSlice) === '');
  ok('Modèle : déplacement entre releases ouvertes accepté', await p.evaluate(([k, id]) => smSetSlice(k, id), [inR2, r3]) === true && await slice(inR2) === r3);
  await p.evaluate(([k, id]) => { smSetSlice(k, id); save(); render(); }, [inR2, r2]);
  // Glisser-déposer : une cellule de la release livrée ajoutée à la main est refusée par le gestionnaire
  await p.evaluate(mvp => { const td = document.querySelector('.sm td[data-cell]'); td.dataset.lane = mvp; }, mvp);
  const target = await p.evaluate(mvp => { const td = document.querySelector(`.sm td[data-lane="${mvp}"]`); return td.dataset.cell; }, mvp);
  await p.locator(`.sm [data-story="${inR2}"]`).dragTo(p.locator(`.sm td[data-cell="${target}"][data-lane="${mvp}"]`));
  ok('Glisser-déposer vers une release livrée : refusé', await slice(inR2) === r2, `${target} → ${await slice(inR2)}`);
  await p.evaluate(() => render());
  // Détail du ticket : tranche figée pour une story livrée, release livrée non proposée aux autres
  await p.evaluate(k => openDrawer(k), inMvp);
  ok('Détail : « Release (story map) » inactive pour une story livrée', await p.locator('.drawer select[data-lslice]').isDisabled());
  await p.click('.drawer header [data-act="close-drawer"]');
  await p.evaluate(k => openDrawer(k), inR2);
  const opt = p.locator(`.drawer select[data-lslice] option[value="${mvp}"]`);
  ok('Détail : release livrée marquée « (livrée) » et inactive', await opt.isDisabled() && (await opt.textContent()).includes('(livrée)') && await p.locator('.drawer select[data-lslice]').isEnabled());
  await p.click('.drawer header [data-act="close-drawer"]');

  // 5. « Gérer les releases » : release livrée figée, sauf sa date de livraison (pour la rouvrir)
  await p.click('[data-act="sm-slices"]');
  const row = id => p.locator(`.modal [data-sid="${id}"]`);
  const dis = async (id, sel) => row(id).locator(sel).isDisabled();
  ok('Gérer les releases : nom, date prévue, ordre et suppression inactifs pour la release livrée', await dis(mvp, '[data-slicename]') && await dis(mvp, '[data-slicedate]')
    && await dis(mvp, '[data-sl="up"]') && await dis(mvp, '[data-sl="down"]') && await dis(mvp, '[data-sl="del"]') && !(await dis(mvp, '[data-slicedeliv]')));
  ok('Gérer les releases : explication sur la ligne livrée', (await row(mvp).textContent()).includes('Livrée'));
  ok('Gérer les releases : une release ouverte ne passe pas au-dessus d’une livrée', await dis(r2, '[data-sl="up"]') && !(await dis(r3, '[data-sl="up"]')) && !(await dis(r2, '[data-slicename]')));
  await row(r3).locator('[data-sl="up"]').click();
  ok('Ordre : les releases ouvertes s’échangent, la livrée garde sa place', JSON.stringify((await st()).slices.map(s => s.id)) === JSON.stringify([mvp, r3, r2]));
  await row(r3).locator('[data-sl="down"]').click();
  ok('Modèle : renommer, dater, déplacer ou supprimer une release livrée, refusé', await p.evaluate(id => [sliceRename(id, 'X'), sliceSetDate(id, '2030-01-01'), sliceMove(id, 1), sliceDel(id)], mvp).then(r => r.every(x => x === false))
    && (await st()).slices[0].name === 'MVP' && (await st()).slices[0].id === mvp && (await st()).slices.length === 3);
  ok('Modèle : une release ouverte ne passe pas au-dessus d’une livrée', await p.evaluate(id => sliceMove(id, -1), r2) === false && (await st()).slices[0].id === mvp);
  await p.click('.modal footer .btn');

  // 6. Export HTML : la release livrée résumée
  const dl = p.waitForEvent('download'); await p.click('[data-act="sm-export"]'); const smx = await dl;
  const html = fs.readFileSync(await smx.path(), 'utf8');
  ok('Export : bandeau de la release livrée, sans sa tranche dans la grille', /MVP<\/b> · livrée le/.test(html) && !html.includes(`data-lane="${mvp}"`) && !html.includes('data-story='));

  // 7. Données inchangées
  const after = JSON.stringify({ slices: (await st()).slices, local: Object.fromEntries(Object.entries((await st()).local).map(([k, v]) => [k, v.slice || ''])) });
  ok('Données inchangées (tranches et rattachements)', after === before);

  // 8. « Releases depuis les versions Jira » : jamais vers une release livrée
  const free = await p.evaluate(() => { const i = ordered().find(i => !i.subtask && i.level <= 0 && !L(i.key).slice && !smDoneRel(i.key)); S.issues[i.key].fixVersions = [{ name: 'MVP' }]; return i.key; });
  await p.click('[data-act="sm-versions"]');
  ok('Releases depuis les versions : aucune story rangée dans la release livrée', await slice(free) !== mvp && JSON.stringify((await st()).slices.slice(0, 3).map(s => s.id)) === JSON.stringify([mvp, r2, r3])
    && await slice(noSlice) === "" && await slice(inMvp) === mvp, await slice(free));

  // 9. Réouverture : la tranche revient dans la grille, modifiable
  await p.click('[data-act="sm-slices"]');
  await p.fill(`.modal [data-slicedeliv="${mvp}"]`, '');
  await p.locator(`.modal [data-slicedeliv="${mvp}"]`).dispatchEvent('input');
  await p.locator(`.modal [data-slicedeliv="${mvp}"]`).dispatchEvent('change');
  ok('Réouverture : ligne de nouveau modifiable dans la fenêtre', !(await dis(mvp, '[data-slicename]')) && !(await dis(mvp, '[data-sl="del"]')) && !(await dis(r2, '[data-sl="up"]')));
  await p.click('.modal footer .btn');
  // PAY-10, terminée, reste hors de la grille : elle passe dans la ligne de MVP des Epics / Features terminées (smterminee)
  ok('Réouverture : tranche de retour dans la grille ; Feature terminée dans la ligne de MVP', (await st()).slices[0].delivered === '' && (await laneNames()).includes('MVP')
    && await p.locator(`.sm-fin-rel[data-smfin="${mvp}"] [data-smitem="PAY-10"] [data-smkey="${inMvp}"]`).count() === 1
    && await p.locator(`.sm-fin-rel[data-smfin="${mvp}"] [data-smkey="${noSlice}"]`).count() === 1 && await p.locator('.sm-done-rel[data-smdone]').count() === 0);
  ok('Réouverture : déplacement de nouveau accepté', await p.evaluate(([k, id]) => smSetSlice(k, id), [inMvp, r2]) === true && await slice(inMvp) === r2);
  await p.screenshot({ path: SHOT + '/05-rouverte.png' });

  // 10. Lecture seule
  const log = (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint');
  ok('Aucune écriture vers Jira', log.length > 0 && log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
