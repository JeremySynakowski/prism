// Liste « À faire » de l'Accueil (socle et saisie manuelle) : dans le bandeau d'accueil, sous la date. Ajout (bouton, Entrée),
// Échap, échéances, retard avec « Demain » / « Semaine prochaine », cocher, tâches faites repliées puis purgées, suppression,
// plafond de 5 lignes, liste vide, sans backlog lu, échappement, clé de ticket cliquable, forme contrôlée au chargement,
// sauvegarde et synchronisation entre postes, focus et annonce. Personnelle : aucune requête vers Jira.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/afaire', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: 'sprint' }), headers: { 'Content-Type': 'application/json' } });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ').trim();
  const items = () => p.evaluate(() => S.todo.items);
  const rows = () => p.$$eval('#home-todo > .home-todo-list .home-todo-item', l => l.map(x => x.querySelector('label').textContent.trim()));
  const focusId = () => p.evaluate(() => document.activeElement && document.activeElement.id);
  const live = async () => { await p.waitForTimeout(150); return p.evaluate(() => $('#todo-live').textContent); };
  const toHome = () => p.click('nav.tabs button[data-tab="home"]');
  const jiraCalls = async () => (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint');

  // 1. Sans backlog lu : la liste est là, vide, avec le bouton d'ajout
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await toHome(); await p.waitForSelector('#home-todo');
  ok('Sans backlog lu : liste dans le bandeau d’accueil, sous la date', await p.locator('.home-head .home-hi #home-day ~ #home-todo').count() === 1);
  ok('Section nommée par son titre', await p.getAttribute('#home-todo', 'aria-labelledby') === 'home-todo-h' && (await txt('#home-todo-h')) === 'À faire');
  ok('Liste vide : message et bouton d’ajout', (await txt('#home-todo')).includes('Rien à faire pour l’instant : les rappels du sprint et des releases apparaîtront ici.')
    && await p.locator('#home-todo [data-act="td-open"]').count() === 1);
  ok('Saisie fermée par défaut', await p.locator('#home-todo-form').count() === 0 && await p.getAttribute('[data-act="td-open"]', 'aria-expanded') === 'false'
    && await p.getAttribute('[data-act="td-open"]', 'aria-controls') === 'home-todo-form');
  await p.click('[data-act="td-open"]');
  ok('Ouverture : formulaire, focus dans le texte', await p.locator('#home-todo-form').count() === 1 && await focusId() === 'td-text'
    && await p.getAttribute('[data-act="td-open"]', 'aria-expanded') === 'true');
  ok('Libellé du champ pour les lecteurs d’écran', (await txt('label[for="td-text"].sr-only')) === 'Nouvelle tâche');
  await p.fill('#td-text', 'Préparer la démo du comité');
  await p.press('#td-text', 'Enter');
  let it = await items();
  ok('Ajout par Entrée, échéance « Aujourd’hui » par défaut', it.length === 1 && it[0].text === 'Préparer la démo du comité' && it[0].due === await p.evaluate(() => todayS())
    && it[0].done === '' && it[0].key === '' && it[0].week === false && it[0].created === await p.evaluate(() => todayS()), JSON.stringify(it));
  ok('Après l’ajout : saisie vidée, focus dans le texte', await p.inputValue('#td-text') === '' && await focusId() === 'td-text');
  ok('Échéance affichée « aujourd’hui », compteur (1)', (await txt('#home-todo .home-todo-when')) === 'aujourd’hui' && (await txt('#home-todo-h')) === 'À faire (1)');
  ok('Annonce de l’ajout', (await live()).includes('Tâche ajoutée'));
  await p.press('#td-text', 'Escape');
  ok('Échap : saisie fermée, focus sur « + Ajouter une tâche »', await p.locator('#home-todo-form').count() === 0 && await p.evaluate(() => document.activeElement.dataset.act) === 'td-open');
  await p.click('#cfg-btn'); await p.click('#cfg-nav [data-to="jira-cnx"]');

  // 2. Backlog lu : la liste reste en tête, avec les tâches enregistrées
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length > 0, null, { timeout: 15000 });
  const calls0 = (await jiraCalls()).length;
  // Les rappels automatiques (sprint, releases) ont leur suite, rappels.test.js : ici, la liste des tâches saisies seule
  await p.evaluate(() => { TD_RULES.length = 0; });
  await toHome(); await p.waitForSelector('.home-board .home-kpi');
  ok('Backlog lu : la tâche est toujours là', JSON.stringify(await rows()) === '["Préparer la démo du comité"]', JSON.stringify(await rows()));

  // 3. Ajout par le bouton : échéances, ticket Jira, échappement
  await p.click('[data-act="td-open"]');
  await p.fill('#td-text', 'Relancer Julie <img src=x onerror="window.__x=1">');
  await p.selectOption('[data-td="due"]', 'week');
  await p.fill('#td-key', 'pay-10');
  await p.click('[data-act="td-add"]');
  it = await items();
  const t = await p.evaluate(() => todayS()), sunday = await p.evaluate(() => { const d = new Date(todayS() + 'T12:00:00'); return addDays(todayS(), 6 - (d.getDay() + 6) % 7); });
  ok('« Cette semaine » : échéance au dimanche, marquée semaine', it[1] && it[1].week === true && it[1].due === sunday && it[1].key === 'PAY-10', JSON.stringify(it[1]));
  ok('Texte saisi échappé (libellé et infobulle)', await p.evaluate(() => !window.__x) && await p.locator('#home-todo img').count() === 0
    && (await p.getAttribute('#home-todo .home-todo-item:nth-child(2) .home-todo-txt', 'title')).includes('<img'));
  ok('Clé du ticket cliquable, ouvre le ticket', await p.locator('#home-todo [data-act="open"][data-key="PAY-10"]').count() === 1);
  await p.fill('#td-text', 'Tâche au ticket invalide'); await p.fill('#td-key', 'pas une clé'); await p.click('[data-act="td-add"]');
  ok('Ticket au mauvais format : refusé', (await items()).length === 2 && await focusId() === 'td-key');
  await p.fill('#td-key', '');
  await p.selectOption('[data-td="due"]', 'date');
  ok('« Date… » : champ de date affiché', await p.locator('#td-date').isVisible());
  await p.click('[data-act="td-add"]');
  ok('Date manquante : refusée', (await items()).length === 2 && await focusId() === 'td-date');
  const in10 = await p.evaluate(() => addDays(todayS(), 10));
  await p.fill('#td-date', in10); await p.click('[data-act="td-add"]');
  ok('Date choisie : enregistrée', (await items())[2].due === in10 && (await items())[2].week === false);
  await p.selectOption('[data-td="due"]', 'none');
  await p.fill('#td-text', 'Lire le rapport d’accessibilité'); await p.click('[data-act="td-add"]');
  ok('Sans date', (await items())[3].due === '' && (await items())[3].week === false);
  await p.click('[data-act="td-cancel"]');
  ok('« Annuler » : saisie fermée, focus rendu au bouton', await p.locator('#home-todo-form').count() === 0 && await p.evaluate(() => document.activeElement.dataset.act) === 'td-open');
  await p.click('[data-act="open"][data-key="PAY-10"]');
  ok('Clic sur la clé : détail du ticket', (await p.locator('#drawer-root').textContent()).includes('PAY-10'));
  await p.keyboard.press('Escape');

  // 4. Retard : texte et icône, « Demain », « Semaine prochaine »
  await p.evaluate(() => { S.todo.items.push({ id: 'late1', text: 'Appeler le support', due: addDays(todayS(), -2), week: false, key: '', done: '', created: addDays(todayS(), -5) },
    { id: 'late2', text: 'Valider la charte', due: addDays(todayS(), -1), week: true, key: '', done: '', created: addDays(todayS(), -9) }); save(); render(); });
  const late = p.locator('#home-todo [data-td-id="late1"]');
  const lateWhen = (await late.locator('.home-todo-when').textContent()).trim();
  ok('En retard : « En retard · jj/mm », icône, classe late', lateWhen.startsWith('En retard · ') && await late.locator('.home-todo-when.late svg').count() === 1, lateWhen);
  ok('Tâches en retard en tête de liste', JSON.stringify((await rows()).slice(0, 2)) === '["Appeler le support","Valider la charte"]', JSON.stringify(await rows()));
  await late.locator('[data-act="td-move"][data-to="tomorrow"]').click();
  let l1 = (await items()).find(x => x.id === 'late1');
  ok('« Demain » : échéance au lendemain', l1.due === await p.evaluate(() => addDays(todayS(), 1)) && !l1.week, JSON.stringify(l1));
  ok('Après « Demain » : focus sur la ligne suivante, annonce', await focusId() === 'td-late2' && (await live()).includes('demain'), await focusId());
  await p.locator('#home-todo [data-td-id="late2"] [data-act="td-move"][data-to="week"]').click();
  const l2 = (await items()).find(x => x.id === 'late2'), nextSun = await p.evaluate(() => { const d = new Date(todayS() + 'T12:00:00'); return addDays(todayS(), 13 - (d.getDay() + 6) % 7); });
  ok('« Semaine prochaine » : dimanche de la semaine prochaine', l2.week === true && l2.due === nextSun, JSON.stringify(l2));
  ok('Affichée « semaine prochaine »', (await txt('#home-todo [data-td-id="late2"] .home-todo-when')) === 'semaine prochaine');
  ok('Plus de bouton de report hors retard', await p.locator('#home-todo [data-act="td-move"]').count() === 0);

  // 5. Cocher : barrée le jour même, focus et annonce
  const before = await rows();
  await p.locator('#home-todo label', { hasText: 'Préparer la démo du comité' }).click();
  it = await items();
  const demo = it.find(x => x.text === 'Préparer la démo du comité');
  ok('Cochée : faite aujourd’hui', demo.done === t, JSON.stringify(demo));
  ok('Faite : en fin de liste, donc au-delà des 5 premières lignes', !(await rows()).includes('Préparer la démo du comité') && (await txt('#home-todo [data-act="td-more"]')) === '+ 1 autre', JSON.stringify(await rows()));
  ok('Compteur : tâches non faites seulement', (await txt('#home-todo-h')) === 'À faire (5)', await txt('#home-todo-h'));
  const nextAfterDemo = before[before.indexOf('Préparer la démo du comité') + 1];
  ok('Focus sur la ligne suivante, annonce « faite »', (await p.evaluate(() => document.activeElement.labels && document.activeElement.labels[0].textContent.trim())) === nextAfterDemo && (await live()).includes('faite'));
  await p.click('[data-act="td-more"]');
  ok('Barrée dans la liste le jour même, en dernier', await p.locator(`#home-todo [data-td-id="${demo.id}"] s`).count() === 1 && (await rows()).slice(-1)[0] === 'Préparer la démo du comité', JSON.stringify(await rows()));
  await p.locator(`#td-${demo.id}`).uncheck();
  ok('Décochée : rouverte', (await items()).find(x => x.id === demo.id).done === '');
  await p.locator(`#td-${demo.id}`).check();
  await p.click('[data-act="td-more"]');

  // 6. Tâches faites les jours précédents : repliées ; plafond de 5 lignes et « + N autres »
  await p.evaluate(() => { S.todo.items.push({ id: 'old1', text: 'Faite il y a 3 jours', due: '', week: false, key: '', done: addDays(todayS(), -3), created: addDays(todayS(), -6) },
    { id: 'old2', text: 'Faite il y a 10 jours', due: '', week: false, key: '', done: addDays(todayS(), -10), created: addDays(todayS(), -12) }); save(); render(); });
  ok('Faites depuis 7 jours : dans « 1 tâche faite » repliée', (await txt('#home-todo details.home-todo-done summary')) === '1 tâche faite'
    && !(await p.getAttribute('#home-todo details.home-todo-done', 'open') !== null) && (await txt('#home-todo details.home-todo-done')).includes('Faite il y a 3 jours')
    && !(await txt('#home-todo')).includes('Faite il y a 10 jours'));
  await p.evaluate(() => { for (let k = 0; k < 4; k++) S.todo.items.push({ id: 'n' + k, text: 'Tâche ' + k, due: addDays(todayS(), 20 + k), week: false, key: '', done: '', created: todayS() }); save(); render(); });
  ok('Au plus 5 lignes puis « + N autres »', (await rows()).length === 5 && (await txt('#home-todo [data-act="td-more"]')) === '+ 5 autres', `${(await rows()).length} ${await txt('#home-todo .home-todo-foot')}`);
  await p.click('[data-act="td-more"]');
  ok('« + N autres » : toute la liste, puis « Réduire »', (await rows()).length === 10 && (await txt('#home-todo [data-act="td-more"]')) === 'Réduire la liste');
  await p.click('[data-act="td-more"]');
  await p.screenshot({ path: SHOT + '/afaire-plein.png' });

  // 7. Supprimer : focus suivant, annonce
  await p.click('#home-todo [data-td-id="late1"] [data-act="td-del"]');
  ok('Supprimée', !(await items()).some(x => x.id === 'late1') && (await live()).includes('supprimée'));
  ok('Après suppression : focus sur la ligne suivante', (await focusId() || '').startsWith('td-'), await focusId());
  ok('Bouton × nommé pour les lecteurs d’écran', (await p.getAttribute('#home-todo [data-td-id="late2"] [data-act="td-del"]', 'aria-label')) === 'Supprimer la tâche « Valider la charte »');
  await p.evaluate(() => { S.todo.items = S.todo.items.filter(x => x.id === 'late2'); save(); render(); });
  await p.click('#home-todo [data-td-id="late2"] [data-act="td-del"]');
  ok('Dernière tâche supprimée : focus sur le titre, liste vide', await focusId() === 'home-todo-h' && (await txt('#home-todo')).includes('Rien à faire pour l’instant'));

  // 8. Forme contrôlée au chargement, purge des tâches faites depuis plus de 30 jours
  const clean = await p.evaluate(() => todoClean({ items: [{ id: 'a', text: '  ok  ', due: 'x', week: true, key: 'pay-1', done: 3, created: '2026-01-01' }, { id: 'a', text: 'doublon' },
    { id: 'b<x>', text: 'id abîmé' }, { id: 'c', text: '  ' }, { text: 'sans id' }, null, 'x', { id: 'd', text: 'clé', key: 'PAY-12', due: '2026-01-02', week: 'oui' }], auto: [] }));
  ok('todoClean : forme abîmée corrigée', JSON.stringify(clean) === JSON.stringify({ items: [{ id: 'a', text: 'ok', due: '', week: false, key: '', done: '', created: '2026-01-01' },
    { id: 'd', text: 'clé', due: '2026-01-02', week: false, key: 'PAY-12', done: '', created: '' }], auto: {} }), JSON.stringify(clean));
  ok('todoClean : état ancien sans liste', JSON.stringify(await p.evaluate(() => todoClean(undefined))) === '{"items":[],"auto":{}}');
  await p.evaluate(() => { S.todo.items.push({ id: 'p1', text: 'Faite il y a 40 jours', due: '', week: false, key: '', done: addDays(todayS(), -40), created: addDays(todayS(), -45) },
    { id: 'p2', text: 'Ouverte', due: '', week: false, key: '', done: '', created: addDays(todayS(), -45) }); save(); });
  // Personnelle : aucune requête vers Jira pendant tout ce qui précède (le rechargement relit la session, pas la liste)
  const log = await jiraCalls();
  ok('Aucune requête Jira de plus pour la liste À faire', log.length === calls0, `${calls0} → ${log.length}`);
  await p.waitForTimeout(500); await p.reload(); await p.waitForSelector('#home-todo');
  ok('Au chargement : faites depuis plus de 30 jours purgées, les autres gardées', JSON.stringify((await items()).map(x => x.id)) === '["p2"]', JSON.stringify((await items()).map(x => x.id)));

  // 9. Sauvegarde et synchronisation entre postes
  const [bk] = await Promise.all([p.waitForEvent('download'), p.click('#sync-info').then(() => p.click('#status-pop [data-act="backup"]'))]);
  const backup = JSON.parse(fs.readFileSync(await bk.path(), 'utf8'));
  ok('Sauvegarde : la liste y est', backup.state.todo && backup.state.todo.items.some(x => x.id === 'p2'));
  const diff = await p.evaluate(() => { const o = clone(pcPart()); o.todo.items[0].text = 'autre'; return pcDiff(pcPart(), o); });
  ok('Synchronisation : différence de tâches décrite', diff.includes('1 tâche à faire'), JSON.stringify(diff));
  ok('Synchronisation : partie synchronisée avec la liste', await p.evaluate(() => !!pcPart().todo));
  ok('État vide pour la synchronisation : tient compte des tâches', await p.evaluate(() => { const keep = S; S = Object.assign(emptyState(), { todo: keep.todo }); const r = !pcEmpty(); S = keep; return r; }));

  ok('Aucune écriture vers Jira', (await readLog()).every(l => l.p !== '/api/jira/wsjf' && l.p !== '/api/jira/sprint' && (!l.p.startsWith('/jira/') || l.m === 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
