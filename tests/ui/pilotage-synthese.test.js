// Pilotage : synthèse en tête, segments (un seul tableau de bord à la fois), mesures sans données regroupées, question « ? »,
// menu « ⋯ » des cartes, et bloc « Les Epics livrées ont-elles tenu leur promesse ? ». Rien vers Jira ni l'IA ; mesures collectives.
// La date du jour est figée par le faux serveur (mercredi 2026-11-04).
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
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ').trim();
  const seg = id => p.evaluate(x => metSegSet(x), id);

  // Jeu : trois indicateurs saisis aux états différents (Technique), une valeur sans cible, rien d'autre (aucun ticket lu)
  const seed = keep => p.evaluate(keep => {
    loadState({ version: 2 });
    const it = o => ({ persp: 'tech', unit: '', dir: 'up', question: 'Question de ' + o.name + ' ?', target: null, threshold: null, scope: { type: 'product', key: '' }, impact: false, readings: [{ date: '2026-11-01', value: 10, note: '' }], archived: false, created: '2026-09-01', ...o });
    S.metrics.items = [it({ id: 'g', name: 'Mesure verte', target: 5, threshold: 2 }), it({ id: 'o', name: 'Mesure orange', target: 20, threshold: 5 }), it({ id: 'r', name: 'Mesure rouge', target: 50, threshold: 20 }),
      it({ id: 'n', name: 'Mesure sans cible' }), it({ id: 'v', name: '<img src=x onerror="window.__xss=1">', persp: 'value' })];
    try { if (!keep) localStorage.removeItem('opo-pilot-seg'); localStorage.setItem('opo-pilot-open', '{"tech":false}'); } catch {}
    invalidateModel(); go('pilot');
  }, !!keep);   // keep : conserve le segment mémorisé
  await seed();

  // ---- Synthèse
  ok('Première visite : la synthèse est le segment affiché, sans carte détaillée', await p.locator('#met-syn').count() === 1 && await p.locator('#pilot .met-card').count() === 0 && await p.getAttribute('#met-seg-syn', 'aria-selected') === 'true');
  ok('Synthèse : une ligne par perspective, dans l’ordre Prévisibilité, Équipe, Technique, Valeur', JSON.stringify(await p.$$eval('#met-syn .met-syn-row', l => l.map(r => r.dataset.persp))) === '["predict","team","tech","value"]');
  const tech = await txt('#met-syn [data-persp="tech"]');
  ok('Synthèse : compteur d’états en toutes lettres (hors seuil, à surveiller, dans la cible, sans cible, sans données)', /1 hors seuil/.test(tech) && /1 à surveiller/.test(tech) && /1 dans la cible/.test(tech) && /1 sans cible/.test(tech) && /sans données/.test(tech), tech);
  const techLis = await p.$$eval('#met-syn [data-persp="tech"] .met-syn-k li', l => l.map(x => x.textContent));
  ok('Synthèse : les mesures hors seuil et à surveiller passent avant les mesures clés (rouge d’abord, ni verte ni clé)', techLis.length === 2 && /Mesure rouge/.test(techLis[0]) && /Mesure orange/.test(techLis[1]) && !/Bugs ouverts|Mesure verte/.test(tech.split('Ouvrir')[0].replace(/^.*?sans données/, '')), techLis.join(' | '));
  const team = await txt('#met-syn [data-persp="team"]'), pred = await txt('#met-syn [data-persp="predict"]'), val = await txt('#met-syn [data-persp="value"]');
  ok('Synthèse : mesures clés des autres perspectives', /Engagé contre livré/.test(team) && /Stabilité de la vélocité/.test(team) && /Débit par sprint/.test(team) && /Écart de date des releases/.test(pred) && /Releases livrées à l’heure/.test(pred) && /Hypothèses tranchées/.test(val) && /Critères de succès atteints/.test(val), team + ' | ' + pred + ' | ' + val);
  ok('Synthèse : une mesure clé sans valeur dit « Données insuffisantes »', /Données insuffisantes/.test(pred));
  ok('Synthèse : texte d’un indicateur saisi échappé (jamais exécuté)', await world(() => window.__xss === undefined) && !(await p.innerHTML('#pilot')).includes('<img src=x'));
  ok('Synthèse : la ligne au signal rouge porte la classe « bad »', await p.locator('#met-syn .met-syn-row.bad[data-persp="tech"]').count() === 1);
  await p.click('#met-syn [data-act="met-seg"][data-seg="team"]');
  ok('Synthèse : « Ouvrir » affiche le segment de la perspective', await p.getAttribute('#met-seg-team', 'aria-selected') === 'true' && await p.locator('#pilot .met-zone[data-persp="team"]').count() === 1 && await p.locator('#met-syn').count() === 0);

  // ---- Segments : barre d'onglets
  ok('Barre de segments : tablist nommée, six onglets, onglet actif seul dans l’ordre de tabulation', await p.getAttribute('.met-segs', 'role') === 'tablist' && await p.getAttribute('.met-segs', 'aria-label') !== null
    && await p.locator('.met-segs [role="tab"]').count() === 6 && await p.$$eval('.met-segs [role="tab"]', l => l.filter(x => x.tabIndex === 0).map(x => x.dataset.seg).join()) === 'team');
  ok('Panneau lié à l’onglet actif (aria-controls, aria-labelledby)', await p.getAttribute('#met-seg-team', 'aria-controls') === 'met-panel' && await p.getAttribute('#met-panel', 'aria-labelledby') === 'met-seg-team' && await p.getAttribute('#met-panel', 'role') === 'tabpanel');
  const tabs = await p.$$eval('.met-segs [role="tab"]', l => l.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
  ok('Chaque segment de perspective porte son compteur d’états ; le segment au signal rouge est signalé en texte et par sa classe', /Technique 1 hors seuil · 1 à surveiller/.test(tabs.join(' | ')) && await p.locator('#met-seg-tech.has-bad').count() === 1 && await p.locator('#met-seg-team.has-bad').count() === 0, tabs.join(' | '));
  await p.focus('#met-seg-team'); await p.keyboard.press('ArrowRight');
  ok('Flèche droite : segment suivant (Technique), sélectionné et focalisé', await p.getAttribute('#met-seg-tech', 'aria-selected') === 'true' && await p.evaluate(() => document.activeElement.id) === 'met-seg-tech');
  await p.keyboard.press('End');
  ok('Fin : dernier segment (Outils)', await p.evaluate(() => document.activeElement.id) === 'met-seg-tools');
  await p.keyboard.press('ArrowRight');
  ok('Flèche droite sur le dernier : retour à la synthèse', await p.evaluate(() => document.activeElement.id) === 'met-seg-syn');
  await p.keyboard.press('ArrowLeft'); await p.keyboard.press('Home');
  ok('Flèche gauche : dernier segment ; Début : synthèse', await p.evaluate(() => document.activeElement.id) === 'met-seg-syn');

  // ---- Mémorisation du segment
  await seg('tech');
  await p.reload(); await p.waitForSelector('nav.tabs'); await seed(true);
  ok('Segment mémorisé au rechargement, hors de S', await p.getAttribute('#met-seg-tech', 'aria-selected') === 'true' && await world(() => localStorage.getItem('opo-pilot-seg') === 'tech' && !JSON.stringify(S).includes('opo-pilot')));
  ok('Ancienne clé de repli des zones : conservée, sans effet (Technique reste ouverte)', await world(() => localStorage.getItem('opo-pilot-open') === '{"tech":false}') && await p.locator('#pilot .met-zone[data-persp="tech"] .met-card').count() === 5 - 1);
  await world(() => { localStorage.setItem('opo-pilot-seg', 'n-importe-quoi'); go('pilot'); });
  ok('Valeur mémorisée invalide : retour à la synthèse', await p.getAttribute('#met-seg-syn', 'aria-selected') === 'true');
  await world(() => { localStorage.setItem('opo-pilot-seg', 'tech'); go('pilot'); });

  // ---- Cartes : question « ? », menu « ⋯ »
  const q = '#met-g';
  ok('Carte : la question de décision est derrière une icône « ? » (infobulle et libellé), masquée par défaut', await p.getAttribute(q + ' .met-qbtn', 'title') === 'Pour décider : Question de Mesure verte ?' && await p.getAttribute(q + ' .met-qbtn', 'aria-label') === 'Pour décider : Question de Mesure verte ?' && await p.isHidden(q + ' .met-q') && await p.getAttribute(q + ' .met-qbtn', 'aria-expanded') === 'false');
  await p.click(q + ' .met-qbtn');
  ok('« ? » : déplie la question, aria-expanded à jour, ré-appui la replie', await p.isVisible(q + ' .met-q') && await p.getAttribute(q + ' .met-qbtn', 'aria-expanded') === 'true' && /Question de Mesure verte/.test(await txt(q + ' .met-q')));
  await p.click(q + ' .met-qbtn');
  ok('« ? » : la question se replie', await p.isHidden(q + ' .met-q'));
  ok('Carte : Relever reste visible, Modifier et Archiver sont dans le menu « ⋯ » fermé', await p.isVisible(q + ' [data-act="met-read"]') && await p.isHidden(q + ' [data-act="met-edit-item"]') && await p.isHidden(q + ' [data-act="met-arch"]'));
  ok('Menu « ⋯ » : libellé accessible nommant la mesure', /Actions de « Mesure verte »/.test(await p.getAttribute(q + ' .met-more > summary', 'aria-label')));
  await p.click(q + ' .met-more > summary');
  ok('Menu « ⋯ » : s’ouvre au clic, actions visibles', await p.isVisible(q + ' [data-act="met-edit-item"]') && await p.isVisible(q + ' [data-act="met-arch"]'));
  await p.keyboard.press('Escape');
  ok('Menu « ⋯ » : Échap le ferme et rend le focus au bouton', await p.isHidden(q + ' [data-act="met-arch"]') && await world(() => document.activeElement.matches('#met-g .met-more > summary')));
  await p.click(q + ' .met-more > summary'); await p.click('#view .page-head-top h2');
  ok('Menu « ⋯ » : un clic ailleurs le ferme', await p.isHidden(q + ' [data-act="met-arch"]'));

  // ---- Mesures sans données regroupées, sur une ligne, avec « Pourquoi ? »
  await seg('team');
  ok('Sans données : aucune carte vide, une seule ligne compacte « Pourquoi ? » repliée', await p.locator('#pilot .met-card').count() === 0 && await p.locator('#pilot details.met-nodata').count() === 1 && await p.locator('#pilot details.met-nodata[open]').count() === 0 && /Pourquoi \?/.test(await txt('.met-nodata summary')));
  ok('Sans données : le résumé donne le nombre de mesures', /\d+ mesures sans données/.test(await txt('.met-nodata summary')), await txt('.met-nodata summary'));
  await p.click('.met-nodata summary');
  const nd = await txt('.met-nodata');
  ok('« Pourquoi ? » : chaque mesure avec sa raison et ses liens (Régler, Masquer, Repères)', /Lead time : Données insuffisantes/.test(nd) && await p.locator('.met-nodata li').count() === 9 && await p.locator('.met-nodata li [data-act="met-set"]').count() === 9 && await p.locator('.met-nodata li [data-act="met-hide"]').count() === 9 && await p.locator('.met-nodata li [data-act="met-help"]').count() === 9, nd.slice(0, 200));
  await p.click('#met-lead [data-act="met-set"]');
  ok('Régler depuis la ligne : la carte réapparaît avec son formulaire (cible, seuil)', await p.locator('#met-lead.met-card #met-t-lead').count() === 1);
  await p.click('#met-lead [data-act="met-cancel"]');
  await p.click('.met-nodata summary'); await p.click('#met-lead [data-act="met-hide"]');
  ok('Masquer depuis la ligne : la mesure disparaît et peut être rétablie', await p.locator('#met-lead').count() === 0 && await p.locator('#pilot [data-act="met-unhide"][data-id="lead"]').count() === 1);
  await p.click('#pilot [data-act="met-unhide"][data-id="lead"]');
  ok('Rétablir : la mesure revient', await p.locator('#met-lead').count() === 1);

  // ---- Segment Outils : comparer, Epics livrées
  await seg('tools');
  ok('Outils : comparer deux Epics, Epics livrées, journal des décisions, dans cet ordre', JSON.stringify(await p.$$eval('#met-panel > section', l => l.map(x => x.id))) === '["met-compare","met-impact","met-journal"]');
  ok('Outils : aucun segment de perspective ni carte', await p.locator('#pilot .met-card').count() === 0);

  // ---- Epics livrées : promesse tenue ?
  const epics = () => world(() => {
    loadState({ version: 2 });
    const mk = (key, summary, bv) => { S.issues[key] = { key, summary, type: 'Epic', level: 1, subtask: false, cat: 'done', status: 'Terminé', parent: '', created: '2026-09-01', resolved: '2026-10-20' }; S.order.push(key); S.local[key] = { bv, tc: 0, rr: 0, jd: 1 }; };
    mk('E-1', 'Paiement mobile', 10); mk('E-2', 'Parrainage', 9); mk('E-3', 'Export PDF', 8); mk('E-4', 'Thème sombre', 3); mk('E-5', 'Raccourcis clavier', 2); mk('E-6', '<b onmouseover="window.__xss2=1">Alertes</b>', 1);
    const it = (o) => ({ persp: 'value', unit: '%', dir: 'up', question: '', target: 50, threshold: 20, scope: { type: 'product', key: '' }, impact: false, readings: [], archived: false, created: '2026-09-01', ...o });
    const imp = (id, key, v) => it({ id, name: 'Impact ' + key, scope: { type: 'epic', key }, impact: true, readings: v === null ? [] : [{ date: '2026-10-28', value: v, note: '' }] });
    S.metrics.items = [imp('i1', 'E-1', 70), imp('i2', 'E-2', 5), imp('i3', 'E-5', 80), imp('i4', 'E-4', 35), imp('i6', 'E-6', null)];
    invalidateModel(); go('pilot');
  });
  await epics(); await seg('tools');
  const imp = await txt('#met-impact');
  ok('Titre en question, phrase d’explication du score WSJF (plus haut = plus prioritaire)', /Les Epics livrées ont-elles tenu leur promesse \?/.test(imp) && /plus le score est haut, plus elle était prioritaire/.test(imp), imp.slice(0, 250));
  ok('Colonnes : Epic livrée, Priorité prévue (WSJF), Résultat mesuré, Lecture', JSON.stringify(await p.$$eval('#met-impact thead th', l => l.map(x => x.textContent.trim()))) === '["Epic livrée","Priorité prévue (WSJF)","Résultat mesuré","Lecture"]');
  ok('Priorité prévue avec le rang parmi les Epics livrées notées', /10,00 \(1er sur 6\)/.test(imp) && /9,00 \(2e sur 6\)/.test(imp) && /1,00 \(6e sur 6\)/.test(imp), imp);
  const row = id => txt(`#met-impact tbody tr:has(th:has-text("${id}"))`);
  ok('Très prioritaire et dans la cible : « Pari gagné »', /Pari gagné/.test(await row('Paiement mobile')) && /70 %/.test(await row('Paiement mobile')) && /cible ≥ 50 %/.test(await row('Paiement mobile')) && /28\/10\/2026/.test(await row('Paiement mobile')));
  ok('Très prioritaire et hors seuil : « À revoir : très prioritaire, peu d’effet », avec l’état en texte', /À revoir : très prioritaire, peu d’effet/.test(await row('Parrainage')) && /Hors seuil/.test(await row('Parrainage')));
  ok('Peu prioritaire et dans la cible : « Meilleure que prévu »', /Meilleure que prévu/.test(await row('Raccourcis clavier')));
  ok('Résultat à surveiller (entre la cible et le seuil) : « Pas encore tranché : cible non atteinte », jamais « Sans écart notable »', /Pas encore tranché : cible non atteinte/.test(await row('Thème sombre')) && !/Sans écart notable/.test(await row('Thème sombre')));
  ok('Indicateur sans relevé : « À mesurer »', /À mesurer/.test(await row('Alertes')) && /aucun relevé/.test(await row('Alertes')));
  ok('Chaque lecture est une puce en texte (jamais la couleur seule)', await p.locator('#met-impact tbody .met-chip').count() >= 5 && (await p.$$eval('#met-impact tbody td:last-child .met-chip', l => l.every(x => x.textContent.trim().length > 3))));
  ok('Résumé : « Sur 6 Epics livrées, 4 ont un impact mesuré : 1 pari gagné, 1 à revoir, 1 meilleure que prévu, 1 sans verdict. »', /Sur 6 Epics livrées, 4 ont un impact mesuré : 1 pari gagné, 1 à revoir, 1 meilleure que prévu, 1 sans verdict\./.test(imp), imp);
  ok('Epic livrée sans indicateur d’impact : repliée sous « Sans indicateur d’impact (1) »', /Sans indicateur d’impact \(1\)/.test(imp) && /Export PDF/.test(imp) && await p.locator('#met-impact details.met-nodata').count() === 1 && await p.locator('#met-impact tbody tr').count() === 5);
  ok('Titre d’Epic échappé', await world(() => window.__xss2 === undefined) && (await p.innerHTML('#met-impact')).includes('&lt;b onmouseover'));
  await p.click('#met-impact h3 .met-qbtn'); await p.waitForSelector('#modal-root .disc-help-root');
  ok('« ? » du titre : ouvre l’aide sur l’indicateur d’impact', await p.locator('#met-help-p-comparer:not([hidden])').count() === 1);
  await p.keyboard.press('Escape');

  // Aucune Epic n'a d'indicateur d'impact : un message, le bouton « + Indicateur », les Epics repliées
  await world(() => { S.metrics.items = []; invalidateModel(); go('pilot'); });
  const none = await txt('#met-impact');
  ok('Aucun indicateur d’impact : un seul message avec le bouton « + Indicateur », pas de tableau, Epics repliées', /Aucune Epic livrée n’a d’indicateur d’impact/.test(none) && await p.locator('#met-impact table').count() === 0 && await p.locator('#met-impact [data-act="met-new"]').count() === 1 && /Sans indicateur d’impact \(6\)/.test(none) && !/Sur 6 Epics/.test(none), none);
  await p.click('#met-impact [data-act="met-new"]');
  ok('« + Indicateur » ouvre la création d’un indicateur', await p.locator('#modal-root #mi-name').count() === 1);
  await p.keyboard.press('Escape');
  // Trois Epics livrées notées au moins : sans elles, pas de lecture
  await world(() => { ['E-1', 'E-2', 'E-3', 'E-4', 'E-5', 'E-6'].forEach(k => { if (!['E-1', 'E-2'].includes(k)) delete S.local[k]; }); S.metrics.items = [{ id: 'i1', name: 'Impact E-1', persp: 'value', unit: '%', dir: 'up', question: '', target: 50, threshold: 20, scope: { type: 'epic', key: 'E-1' }, impact: true, readings: [{ date: '2026-10-28', value: 70, note: '' }], archived: false, created: '2026-09-01' }]; invalidateModel(); go('pilot'); });
  const few = await txt('#met-impact');
  ok('Moins de 3 Epics livrées notées : pas de verdict, la raison est dite', !/Pari gagné/.test(few) && /Pas de lecture/.test(few) && /Il faut 3 Epics livrées notées/.test(few), few);
  ok('Rien n’est stocké pour la lecture : S.metrics ne garde que ses clés habituelles', await world(() => JSON.stringify(Object.keys(S.metrics).sort()) === '["calc","decisions","items"]'));

  ok('Aucun débordement horizontal à 1366 px, segment après segment', await (async () => { for (const s of ['syn', 'predict', 'team', 'tech', 'value', 'tools']) { await seg(s); if (!await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)) return false; } return true; })());
  ok('Aucune requête Jira ni IA depuis l’onglet', !(await readLog()).some(l => l.p.startsWith('/jira/') || l.p.startsWith('/api/invest') || l.p === '/api/jira/wsjf'));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
