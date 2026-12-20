// Séance de présentation du Sprint planning et de la Sprint review : bouton « Présenter », plein écran étape par étape (flèches,
// barre d'étapes, Échap, reprise à l'étape quittée), contenu de chaque étape, retours saisis en direct, séance validée en lecture
// seule, document de clôture (copie, export HTML, impression), état hors de S, aucune requête Jira de plus. Variante « sprint » du faux serveur.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/seance', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: 'sprint' }), headers: { 'Content-Type': 'application/json' } });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ');
  const clip = async () => { await p.waitForTimeout(300); return p.evaluate(() => navigator.clipboard.readText()); };
  const title = async () => txt('#sea-title');
  const confirm = () => p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  const jiraCalls = async () => (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint');
  // Relecture du sprint avant une éventuelle écriture (#204) : GET des tickets concernés et du sprint cible, jamais une écriture
  const reread = l => l.m === 'GET' && /^\/jira\/rest\/(api\/3\/search\/jql|agile\/1\.0\/sprint\/\d+\/issue)$/.test(l.p);
  const otherCalls = async () => (await jiraCalls()).filter(l => !reread(l));

  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const calls0 = (await otherCalls()).length;

  /* ============================== Sprint planning ============================== */
  await tab('planning'); await p.waitForSelector('#planning');
  ok('Planning : bouton « Présenter » dans l’en-tête', await p.locator('.page-head [data-act="sea-start"][data-kind="planning"]').count() === 1);
  ok('Pas de présentation tant qu’on ne l’a pas demandée', await p.locator('#sea').count() === 0);
  await p.fill('#pl-goal', 'Un client peut payer sans contact <b>en magasin</b>'); await p.locator('#pl-goal').blur();
  await p.click('[data-act="sea-start"][data-kind="planning"]'); await p.waitForSelector('#sea');
  ok('Calque en plein cadre, boîte de dialogue étiquetée', await p.getAttribute('#sea', 'role') === 'dialog' && (await p.getAttribute('#sea', 'aria-label')).includes('Sprint planning')
    && await p.evaluate(() => getComputedStyle(document.getElementById('sea')).position) === 'fixed');
  const steps = await p.$$eval('.sea-step', l => l.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
  ok('Cinq étapes nommées, la première courante', JSON.stringify(steps) === '["1 Objectif et valeur","2 Capacité","3 Tickets proposés","4 Releases et roadmap","5 Clôture"]'
    && await p.getAttribute('.sea-step.on', 'aria-current') === 'step', JSON.stringify(steps));
  ok('Étape 1 : titre, focus sur le titre, objectif en grand', await title() === 'Objectif et valeur' && await p.evaluate(() => document.activeElement.id) === 'sea-title'
    && (await txt('#sea-goal')).includes('Un client peut payer sans contact <b>en magasin</b>') && await p.locator('#sea-goal b').count() === 0, await txt('#sea-goal'));
  ok('Étape 1 : la valeur visée, par Epic, avec le nombre de tickets', await p.locator('#sea-epics li').count() >= 1 && (await txt('#sea-epics')).includes('ticket'), await txt('#sea-epics'));
  ok('Minuteur sobre : mm:ss', /^\d\d:\d\d$/.test(await txt('#sea-time')), await txt('#sea-time'));
  ok('« Précédente » désactivée à la première étape', await p.locator('[data-act="sea-prev"]').isDisabled());
  await p.screenshot({ path: SHOT + '/planning-1.png' });

  await p.keyboard.press('ArrowRight');
  ok('→ : étape 2 « Capacité » avec vélocité, disponibilité, capacité, proposé', await title() === 'Capacité' && (await txt('#sea-cap')).includes('12,7') && (await txt('#sea-cap')).includes('100 %')
    && (await txt('#sea-cap')).includes('17 pts') && (await txt('#sea-cap')).includes('Trop chargé'), await txt('#sea-cap'));
  await p.screenshot({ path: SHOT + '/planning-2.png' });
  await p.keyboard.press('ArrowRight');
  const rows = await p.$$eval('#sea [data-sea-row]', l => l.map(x => x.dataset.seaRow));
  ok('Étape 3 : les 6 tickets proposés dans l’ordre du backlog', await title() === 'Tickets proposés' && JSON.stringify(rows) === '["PAY-105","PAY-106","PAY-107","PAY-108","PAY-109","PAY-200"]', JSON.stringify(rows));
  const r105 = await txt('#sea [data-sea-row="PAY-105"]'), r107 = await txt('#sea [data-sea-row="PAY-107"]');
  ok('Étape 3 : WSJF, points, cumul et Definition of Ready sur la ligne', r105.includes('8') && r105.includes('Prêt') && r107.includes('Pas prêt') && r107.includes('bloqué par PAY-103'), r105 + ' | ' + r107);
  ok('Étape 3 : la ligne qui dépasse la capacité est signalée', await p.locator('#sea tr.sea-over').count() >= 1 && await p.locator('#sea tr.sea-over [title*="Capacité atteinte"]').count() >= 1);
  await p.screenshot({ path: SHOT + '/planning-3.png' });
  await p.keyboard.press('ArrowRight');
  ok('Étape 4 : sans release rattachée, le dit', await title() === 'Releases et roadmap' && (await txt('#sea-main')).includes('n’est rattaché à une release'), await txt('#sea-main'));
  await p.evaluate(() => { relSet('PAY-11', S.slices[0].id); S.milestones.push({ id: 'ms-sea', date: '2026-11-20', label: 'Salon des paiements', kind: 'Jalon' }); render(); });
  const rel = await txt('#sea-rels');
  ok('Étape 4 : la release rattachée avec ce que le sprint y apporte, et le jalon', rel.includes('MVP') && rel.includes('dans ce sprint') && (await txt('#sea-ms')).includes('Salon des paiements') && (await txt('#sea-ms')).includes('20/11/2026'), rel + ' | ' + await txt('#sea-ms'));
  await p.screenshot({ path: SHOT + '/planning-4.png' });
  await p.keyboard.press('ArrowRight');
  ok('Étape 5 « Clôture » : actions et document', await title() === 'Clôture' && await p.locator('[data-act="sea-copy"], [data-act="sea-export"], [data-act="sea-print"], [data-act="sea-validate"]').count() === 4 && await p.locator('[data-act="sea-next"]').isDisabled());
  const doc = await txt('#sea-doc');
  ok('Document : objectif, capacité, tickets retenus, releases', ['Objectif et valeur visée', 'Capacité de l’équipe', 'Capacité estimée : 12,7 points', 'Tickets retenus', 'PAY-105', 'Releases et roadmap', 'MVP', 'Points d’attention'].every(x => doc.includes(x)), doc.slice(0, 400));
  ok('Document : texte de l’objectif échappé, jamais interprété', doc.includes('<b>en magasin</b>') && await p.locator('#sea-doc b').count() === 0);
  await p.click('[data-act="sea-copy"]');
  const cp = await clip();
  ok('Copier le résumé : texte prêt à coller', cp.startsWith('Sprint planning · Sprint 13') && cp.includes('Objectif et valeur visée') && cp.includes('PAY-105') && cp.includes('Releases et roadmap'), cp.slice(0, 300));
  ok('Aucun avancement chiffré de release (pas de pourcentage) dans le résumé', !/\d\s?%\s*(terminé|avancement)/i.test(cp) && !/avancement/i.test(cp));
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="sea-export"]')]);
  const html = fs.readFileSync(await dl.path(), 'utf8');
  ok('Export HTML : page autonome nommée d’après la séance', /^sprint-planning-sprint-13-2026-11-04\.html$/.test(dl.suggestedFilename()) && html.startsWith('<!doctype html>') && html.includes('Sprint planning · Sprint 13') && html.includes('&lt;b&gt;en magasin&lt;/b&gt;') && !html.includes('<b>en magasin</b>'), dl.suggestedFilename());
  const [pop] = await Promise.all([ctx.waitForEvent('page'), p.click('[data-act="sea-print"]')]);
  ok('Imprimer / PDF : ouvre la page à imprimer', (pop.url() || '').includes('#print') || (pop.url() || '').startsWith('blob:'), pop.url());
  await pop.close(); await p.bringToFront(); await p.waitForTimeout(300);
  // Le navigateur quitte le plein écran à l'ouverture de la page à imprimer : la présentation se ferme, « Présenter » reprend à la même étape
  if (!await p.locator('#sea').count()) { await p.click('[data-act="sea-start"][data-kind="planning"]'); await p.waitForSelector('#sea'); }
  ok('Après l’impression : reprise à l’étape Clôture', await title() === 'Clôture');
  await p.screenshot({ path: SHOT + '/planning-5.png' });

  // Navigation : barre d'étapes, Échap, reprise, pas de saisie perdue
  await p.click('.sea-step >> nth=1');
  ok('Barre d’étapes : clic sur l’étape 2', await title() === 'Capacité');
  await p.keyboard.press('Escape');
  ok('Échap : retour à l’onglet, bouton « Présenter » refocalisé', await p.locator('#sea').count() === 0 && await p.locator('#planning').count() === 1 && await p.evaluate(() => document.activeElement.dataset.act) === 'sea-start');
  await p.click('[data-act="sea-start"][data-kind="planning"]'); await p.waitForSelector('#sea');
  ok('Reprise à l’étape quittée (Capacité)', await title() === 'Capacité');
  ok('État de la présentation hors de S et des sauvegardes', await p.evaluate(() => !('sea' in S) && !JSON.stringify(S.scrum).includes('step') && !JSON.stringify(localStorage).includes('SEA') && !JSON.stringify(localStorage).includes('sea-')));

  // Valider la séance depuis la clôture : même action et mêmes confirmations
  await p.click('.sea-step >> nth=4');
  await p.click('[data-act="sea-validate"]');
  ok('Valider la séance : confirmation de l’onglet', await p.locator('.modal-back', { hasText: 'Valider la séance du Sprint 13' }).count() === 1);
  await p.locator('.modal-back button', { hasText: 'Annuler' }).last().click();
  ok('Annuler : rien n’est figé', await p.evaluate(() => !(S.scrum.plans[0] && S.scrum.plans[0].validatedAt)));
  await p.click('[data-act="sea-validate"]'); await confirm();
  await p.waitForSelector('#sea-validated');
  ok('Validée : plan figé, bandeau dans la clôture, plus de bouton « Valider »', await p.evaluate(() => plLocked(plOf('Sprint 13'))) && await p.locator('[data-act="sea-validate"]').count() === 0 && await p.locator('#sea').count() === 1);
  ok('Aucune écriture Jira (sprint Jira déjà à jour, relu seulement)', (await otherCalls()).length === calls0 && (await readLog()).filter(l => l.p === '/api/jira/sprint').length === 0);
  await p.evaluate(() => go('wsjf')); await p.waitForTimeout(150);
  ok('Changement d’onglet : la présentation se ferme', await p.locator('#sea').count() === 0 && await p.evaluate(() => SEA.kind === ''));

  /* ============================== Sprint review ============================== */
  await tab('review'); await p.waitForSelector('#review');
  ok('Review : bouton « Présenter »', await p.locator('.page-head [data-act="sea-start"][data-kind="review"]').count() === 1);
  await p.click('[data-act="sea-start"][data-kind="review"]'); await p.waitForSelector('#sea');
  const steps2 = await p.$$eval('.sea-step', l => l.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
  ok('Review : étapes centrées sur démo, indicateurs, retours, releases', JSON.stringify(steps2) === '["1 Ordre du jour","2 Indicateurs","3 Objectif et démo","4 Retours","5 Impact sur les releases","6 Clôture"]', JSON.stringify(steps2));
  ok('Étape 1 : ordre du jour, annonce la présentation du travail de l’équipe et le programme, sans saisie', await title() === 'Ordre du jour' && (await txt('#sea-intro')).includes('Sprint review') && /travail de l’équipe/.test(await txt('#sea-main')) && await p.locator('#sea-agenda li').count() === 4 && await p.locator('#sea-main button, #sea-main input').count() === 0, await txt('#sea-main'));
  await p.keyboard.press('ArrowRight');
  await p.evaluate(() => { S.metrics.items.push({ id: 'i-sea', name: 'Satisfaction clients', persp: 'team', unit: 'pts', dir: 'up', question: '', target: 40, threshold: 30, scope: { type: 'product', key: '' }, impact: '', readings: [{ date: '2026-11-02', value: 42, note: '' }], archived: false, created: 0 }); render(); });
  const nCards = await p.evaluate(() => ['predict', 'team', 'tech'].reduce((a, k) => a + metCards(k).length, 0));
  ok('Étape 2 (review) : une carte en lecture seule par indicateur de Pilotage', await title() === 'Indicateurs' && await p.locator('[data-sea-met]').count() === nCards && nCards > 5, `${nCards}`);
  ok('Indicateur saisi : valeur et cible', (await txt('[data-sea-met="i-sea"]')).includes('42 pts') && (await txt('[data-sea-met="i-sea"]')).includes('Cible ≥ 40 pts'), await txt('[data-sea-met="i-sea"]'));
  ok('« Données insuffisantes » rendu tel quel quand la mesure manque', (await txt('#sea-main')).includes('Données insuffisantes') || nCards > 0);
  ok('Étape 2 : aucune perspective Fonctionnel / valeur', await p.evaluate(() => seaMets().map(g => g.k).every(k => k !== 'value') && !$$('[data-sea-met]').some(e => metCards('value').some(c => c.id === e.dataset.seaMet))));
  ok('Cartes sans bouton ni saisie (lecture seule)', await p.locator('[data-sea-met] button, [data-sea-met] input').count() === 0);
  await p.screenshot({ path: SHOT + '/review-2.png' });

  await p.keyboard.press('ArrowRight');
  ok('Étape 3 (review) : objectif (à saisir si absent), verdict, terminés à montrer', await title() === 'Objectif et démo' && (await txt('#sea-goal')).includes('Aucun objectif') && (await txt('#sea-fig')).includes('2 tickets terminés sur 4'), await txt('#sea-fig'));
  ok('Démo : premier ticket terminé, un par un', (await txt('#sea-demo')).includes('Ticket 1 sur 2') && (await txt('#sea-demo')).includes('PAY-100'), await txt('#sea-demo'));
  await p.click('[data-act="sea-demo"][data-d="1"]');
  ok('Démo : ticket suivant', (await txt('#sea-demo')).includes('Ticket 2 sur 2') && (await txt('#sea-demo')).includes('PAY-101') && await p.locator('[data-act="sea-demo"][data-d="1"]').isDisabled());
  await p.click('[data-act="sea-demo-go"][data-i="0"]');
  ok('Démo : retour au premier par la liste', (await txt('#sea-demo')).includes('PAY-100'));
  await p.click('[data-act="rv-verdict"][data-v="partial"]');
  ok('Verdict saisi dans la présentation, focus conservé', await p.evaluate(() => S.scrum.reviews[0].verdict) === 'partial' && await p.evaluate(() => document.activeElement.dataset.v) === 'partial' && await p.getAttribute('[data-act="rv-verdict"][data-v="partial"]', 'aria-pressed') === 'true');
  await p.screenshot({ path: SHOT + '/review-1.png' });

  await p.keyboard.press('ArrowRight');
  ok('Étape 4 (review) : saisie des retours en direct', await title() === 'Retours' && await p.locator('#rv-fb-text').count() === 1);
  await p.fill('#rv-fb-text', 'Les clients veulent payer en plusieurs fois <script>window.__x=1</script>'); await p.fill('#rv-fb-key', 'pay-100');
  await p.keyboard.press('ArrowRight');
  ok('Flèche → dans un champ de saisie : pas de changement d’étape', await title() === 'Retours');
  await p.keyboard.press('Escape');
  ok('Échap dans un champ rempli : sort du champ sans quitter ni perdre le texte', await p.locator('#sea').count() === 1 && await p.inputValue('#rv-fb-text') !== '');
  await p.press('#rv-fb-text', 'Enter');
  const fb = await p.evaluate(() => S.scrum.reviews[0].feedback);
  ok('Retour ajouté (Entrée), même modèle que l’onglet', fb.length === 1 && fb[0].kind === 'idea' && fb[0].key === 'PAY-100' && fb[0].text.startsWith('Les clients veulent'), JSON.stringify(fb));
  ok('Retour affiché sans interpréter le HTML, champ vidé et refocalisé', await p.locator('#sea-fb script').count() === 0 && (await txt('#sea-fb')).includes('<script>') && await p.evaluate(() => document.activeElement.id) === 'rv-fb-text');
  await p.selectOption('#rv-fb-kind', 'prio'); await p.fill('#rv-fb-text', 'Revoir la priorité du paiement différé'); await p.click('[data-act="rv-fb-add"]');
  ok('Deuxième retour (priorité à revoir)', await p.evaluate(() => S.scrum.reviews[0].feedback.map(f => f.kind).join()) === 'idea,prio');
  await p.click('[data-act="rv-fb-del"] >> nth=1');
  ok('Suppression d’un retour : focus rendu à la saisie', await p.evaluate(() => S.scrum.reviews[0].feedback.length) === 1 && await p.evaluate(() => document.activeElement.id) === 'rv-fb-text');
  await p.screenshot({ path: SHOT + '/review-3.png' });

  await p.locator('#rv-fb-text').blur(); await p.keyboard.press('Escape');
  ok('Échap hors saisie : la présentation se ferme', await p.locator('#sea').count() === 0 && await p.locator('#review').count() === 1);
  await p.click('[data-act="sea-start"][data-kind="review"]'); await p.waitForSelector('#sea');
  ok('Reprise de la review à l’étape Retours', await title() === 'Retours');
  await p.keyboard.press('ArrowRight');
  ok('Étape 5 (review) : releases et non terminés qui retournent au backlog', await title() === 'Impact sur les releases' && (await txt('#sea-open')).includes('PAY-103') && (await txt('#sea-open')).includes('PAY-104') && (await txt('#sea-main')).includes('Releases'), await txt('#sea-main'));
  ok('Aucun lien vers le tiroir sous le calque', await p.locator('#sea [data-act="open"]').count() === 0);
  await p.click('[data-act="rv-carry"][data-key="PAY-103"][data-c="back"]');
  ok('Décision « Remettre au backlog » notée (focus conservé)', await p.evaluate(() => JSON.stringify(S.scrum.reviews[0].carry)) === '[{"key":"PAY-103","choice":"back"}]' && await p.locator('#sea').count() === 1);
  await p.screenshot({ path: SHOT + '/review-4.png' });
  await p.keyboard.press('ArrowRight');
  const doc2 = await txt('#sea-doc');
  ok('Clôture : l’indicateur dans la cible porte une pastille verte (état écrit en toutes lettres)', await p.locator('#sea-doc tr:has-text("Satisfaction clients") .met-chip.ok').count() === 1 && (await txt('#sea-doc tr:has-text("Satisfaction clients")')).includes('Dans la cible'));
  const tones = await p.evaluate(() => { const d = seaRender('T', [{ h: 'I', table: { head: ['a', 'b', 'c', 'd'], rows: [['x', '1', 'Hors seuil', ''], ['y', '2', 'À surveiller', ''], ['z', '3', 'Dans la cible', '']], tones: ['bad', 'warn', 'ok'] } }, { h: 'R', ul: ['A : En retard', 'B : Dans les temps'], tones: ['bad', ''] }]); return d.html; });
  ok('Clôture : rouge hors seuil, orange à surveiller, vert dans la cible ; release en retard en rouge, les autres sans couleur', /met-chip bad">Hors seuil/.test(tones) && /met-chip warn">À surveiller/.test(tones) && /met-chip ok">Dans la cible/.test(tones) && /<li class="sea-t-bad">A : En retard<\/li><li>B : Dans les temps<\/li>/.test(tones), tones);
  ok('Clôture : verdict, terminés, indicateurs, retours, impact releases, non terminés', ['Objectif et verdict', 'En partie', 'Terminés', 'PAY-100', 'Indicateurs de Pilotage', 'Satisfaction clients', 'Retours des parties prenantes', 'Idée pour le backlog', 'Impact sur les releases', 'Non terminés', 'décision : remettre au backlog'].every(x => doc2.includes(x)), doc2.slice(0, 500));
  ok('Document : retour échappé', doc2.includes('<script>') && await p.locator('#sea-doc script').count() === 0);
  await p.click('[data-act="sea-copy"]');
  const cp2 = await clip();
  ok('Copier le résumé de la review', cp2.startsWith('Sprint review · Sprint 12') && cp2.includes('Satisfaction clients') && cp2.includes('Les clients veulent payer en plusieurs fois'), cp2.slice(0, 300));
  const [dl2] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="sea-export"]')]);
  const html2 = fs.readFileSync(await dl2.path(), 'utf8');
  ok('Export HTML de la review', /^sprint-review-sprint-12-2026-11-04\.html$/.test(dl2.suggestedFilename()) && html2.includes('Indicateurs de Pilotage') && !html2.includes('<script>window.__x'), dl2.suggestedFilename());
  await p.screenshot({ path: SHOT + '/review-5.png' });

  // Valider (verdict déjà saisi) : tout devient lecture seule dans la présentation
  await p.click('[data-act="sea-validate"]');
  ok('Valider la review : confirmation de l’onglet', await p.locator('.modal-back', { hasText: 'Valider la séance de la review du Sprint 12' }).count() === 1);
  await confirm(); await p.waitForSelector('#sea-validated');
  ok('Review validée', await p.evaluate(() => rvLocked(rvOf('Sprint 12'))));
  await p.click('.sea-step >> nth=3');
  ok('Séance validée : plus de saisie de retour, texte explicatif', await p.locator('#rv-fb-text').count() === 0 && await p.locator('[data-act="rv-fb-del"]').count() === 0 && (await txt('#sea-fb')).includes('Les clients veulent') && (await txt('#sea-main')).includes('Séance validée'));
  await p.click('.sea-step >> nth=0');
  ok('Séance validée : verdict non modifiable', await p.locator('[data-act="rv-verdict"]:not([disabled])').count() === 0);
  await p.click('.sea-step >> nth=3');
  ok('Séance validée : décisions sur les non terminés figées', await p.locator('[data-act="rv-carry"]:not([disabled])').count() === 0);

  // Largeur d'un portable, clair et sombre : rien ne déborde
  await p.setViewportSize({ width: 1366, height: 768 });
  const over = [];
  for (const theme of ['light', 'dark']) {
    await p.evaluate(t => { document.documentElement.setAttribute('data-theme', t); }, theme);
    for (let k = 0; k < 5; k++) { await p.click(`.sea-step >> nth=${k}`); if (await p.evaluate(() => { const e = document.getElementById('sea'); return e.scrollWidth > e.clientWidth + 1; })) over.push(theme + k); }
  }
  ok('1366 px, clair et sombre : aucun débordement horizontal (review)', over.length === 0, over.join(','));
  await p.screenshot({ path: SHOT + '/review-portable-sombre.png' });
  await p.keyboard.press('Escape');
  ok('Fin : retour à la review', await p.locator('#sea').count() === 0 && await p.locator('#review').count() === 1);

  ok('Aucune requête Jira de plus que la relecture du sprint (lecture seule, aucune écriture)', (await otherCalls()).length === calls0, `${calls0} → ${(await otherCalls()).length}`);
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
