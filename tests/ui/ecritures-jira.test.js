// Les deux écritures vers Jira face aux échecs et aux gros volumes (variante « sprint-gros » du faux serveur, échecs forcés
// par la route de test POST /__test/fail). Envoi WSJF : lots de 10, lot refusé en entier (les suivants partent quand même),
// session expirée (arrêt, tickets restants listés, session marquée expirée), serveur trop ancien (404 : consigne de redémarrage).
// Mise à jour du sprint : lots de 50 par liste, session expirée (« Mettre à jour Jira… » reste proposé), 404, erreur réseau ;
// la copie locale des sprints ne change que pour les tickets réellement déplacés. Corps strictement { updates } et
// { sprintId, add, remove }.
const { chromium } = require('playwright');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const post = (path, body) => fetch(ORIGIN + path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const fail = (path, status, after = 0) => post('/__test/fail', { path, status, after });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const range = (a, n) => Array.from({ length: n }, (_, j) => `PAY-${a + j}`);
(async () => {
  await post('/__test/jira', { variant: 'sprint-gros' });
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ');
  const modalBtn = label => p.locator('.modal-back button', { hasText: label }).last().click();
  const lastModal = async () => (await p.locator('.modal').last().textContent()).replace(/\s+/g, ' ');
  const closeModals = async () => { while (await p.locator('.modal-back').count()) { await p.keyboard.press('Escape'); await p.waitForTimeout(100); } };
  const calls = async path => (await readLog()).filter(l => l.p === path);
  const login = async () => {
    await tab('jira'); await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
    await p.waitForSelector('.okbox:has-text("Connecté à")');
  };

  // 1. Connexion, champs (« Business Value » pour les notes WSJF, sprint, story points), lecture du backlog (229 tickets)
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.evaluate(() => { Object.assign(S.settings.jira.fields, { bv: 'customfield_10050', ws: '' }); save(); });
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 229, null, { timeout: 20000 });
  ok('Champs utilisés : Business Value, Sprint', await p.evaluate(() => S.settings.jira.fields.bv === 'customfield_10050' && S.settings.jira.fields.sprint === 'customfield_10020'));

  // 2. Envoi WSJF : 25 tickets notés dans Prism (PAY-600 à PAY-624, sans note dans Jira) → 3 lots de 10, 10 et 5
  const W = '/api/jira/wsjf', wk = range(600, 25);
  const note = v => p.evaluate(([ks, v]) => { ks.forEach(k => { L(k).bv = v; }); save(); render(); }, [wk, v]);
  const pending = () => p.evaluate(() => wsjfPending().map(x => x.i.key));
  const pushWsjf = async () => {
    await tab('wsjf'); await p.click('[data-act="wsjf-push"]');
    await modalBtn('Écrire dans Jira'); await p.waitForSelector('.modal header:has-text("Envoi vers Jira terminé")', { timeout: 15000 });
    return lastModal();
  };
  await note(5);
  ok('25 tickets à envoyer', JSON.stringify(await pending()) === JSON.stringify(wk), JSON.stringify(await pending()));
  // Lot 2 refusé en entier (erreur du serveur) : ses tickets sont listés avec la raison, le lot 3 part quand même
  await fail(W, 500, 1);
  let res = await pushWsjf(), sent = await calls(W);
  const lots = sent.map(l => l.body.updates.map(u => u.key));
  ok('25 tickets : 3 envois de 10, 10 et 5 tickets', JSON.stringify(lots.map(l => l.length)) === '[10,10,5]' && JSON.stringify(lots.flat()) === JSON.stringify(wk), JSON.stringify(lots));
  ok('Corps strictement { updates }, un nombre par ticket', sent.every(l => JSON.stringify(Object.keys(l.body)) === '["updates"]'
    && l.body.updates.every(u => JSON.stringify(u.fields) === '{"customfield_10050":5}')), JSON.stringify(sent[0].body.updates[0]));
  ok('Lot refusé en entier : 15 mis à jour, les 10 du lot listés avec la raison', res.includes('15 tickets mis à jour') && res.includes('10 tickets non mis à jour')
    && lots[1].every(k => res.includes(`${k} : Jira ne répond pas`)) && !lots[0].some(k => res.includes(`${k} :`)), res.slice(0, 400));
  await modalBtn('Fermer');
  ok('Seuls les tickets du lot refusé restent à envoyer', JSON.stringify(await pending()) === JSON.stringify(lots[1]), JSON.stringify(await pending()));

  // Session expirée au deuxième lot : arrêt, les lots suivants ne partent pas, tous les tickets restants listés, session marquée expirée
  await note(8);
  const n0 = (await calls(W)).length;
  await fail(W, 401, 1);
  res = await pushWsjf(); sent = (await calls(W)).slice(n0);
  ok('Session expirée au lot 2 : 2 envois seulement (le lot 3 ne part pas)', sent.length === 2, sent.length + ' envoi(s)');
  const first = sent[0].body.updates.map(u => u.key), rest = wk.filter(k => !first.includes(k));
  ok('Session expirée : 10 mis à jour, les 15 autres listés avec la consigne de connexion', res.includes('10 tickets mis à jour') && res.includes('15 tickets non mis à jour')
    && rest.every(k => res.includes(`${k} : Connectez-vous à Jira`)), res.slice(0, 400));
  ok('Session marquée expirée dans Prism', await p.evaluate(() => jiraSess.authenticated === false));
  await modalBtn('Fermer');
  ok('Seuls les tickets non envoyés restent à envoyer', JSON.stringify(await pending()) === JSON.stringify(rest));
  await p.click('[data-act="wsjf-push"]');
  ok('Nouvel envoi sans session : retour à l’onglet Jira, rien n’est envoyé', (await p.textContent('#toast')).includes('Connectez-vous à Jira')
    && await p.locator('#jira-token').count() === 1 && (await calls(W)).length === n0 + 2);
  await login();

  // Serveur démarré avant la mise à jour de Prism (route inconnue, 404) : consigne de redémarrage, aucun ticket dit mis à jour
  await fail(W, 404);
  res = await pushWsjf();
  ok('404 : consigne de redémarrage, un seul envoi, aucun ticket mis à jour', res.includes('relancez « Lancer-Prism.cmd »') && res.includes('0 ticket mis à jour')
    && !res.includes('route inconnue') && (await calls(W)).length === n0 + 3, res.slice(0, 300));
  await modalBtn('Fermer');
  ok('404 : rien n’est marqué envoyé', JSON.stringify(await pending()) === JSON.stringify(rest));
  res = await pushWsjf();
  ok('Reprise : les 15 restants envoyés en 2 lots', res.includes('15 tickets mis à jour') && (await calls(W)).length === n0 + 5 && !(await pending()).length, res.slice(0, 200));
  await modalBtn('Fermer');

  // 3. Mise à jour du sprint : 120 tickets à ajouter au Sprint 13 (PAY-600 à PAY-719), 60 à retirer (PAY-800 à PAY-859)
  const SP = '/api/jira/sprint', addK = range(600, 120), remK = range(800, 60);
  const inS13 = k => p.evaluate(k => (S.issues[k].sprints || []).some(s => s.name === 'Sprint 13'), k);
  const setPlan = (on, off) => p.evaluate(([on, off]) => { const pl = plEnsure('Sprint 13'); pl.keys = [...new Set([...pl.keys, ...on])].filter(k => !off.includes(k)); save(); render(); }, [on, off]);
  const commit = async () => { await p.click('[data-act="pl-commit"]'); await modalBtn('Confirmer'); await p.waitForSelector('#pl-sync'); };
  const sendSprint = async () => { await modalBtn('Mettre à jour Jira'); await p.waitForSelector('#pl-sync-res', { timeout: 15000 }); return txt('#pl-sync-res'); };
  await tab('planning'); await p.waitForSelector('#planning');
  ok('Sprint 13 choisi', await p.inputValue('#pl-sprint') === 'Sprint 13');
  await setPlan(addK, remK);
  await commit();
  const prev = await txt('#pl-sync');
  ok('Aperçu : 120 à ajouter, 60 à retirer', prev.includes('À ajouter au sprint Sprint 13 dans Jira (120)') && prev.includes('(retour au backlog Jira) (60)'), prev.slice(0, 200));
  res = await sendSprint(); sent = await calls(SP);
  const sz = sent.map(l => [(l.body.add || []).length, (l.body.remove || []).length]);
  ok('3 envois : 50 + 50, 50 + 10, 20 + 0 (50 au plus par liste)', JSON.stringify(sz) === '[[50,50],[50,10],[20,0]]', JSON.stringify(sz));
  ok('Listes envoyées complètes et dans l’ordre', JSON.stringify(sent.flatMap(l => l.body.add || [])) === JSON.stringify(addK) && JSON.stringify(sent.flatMap(l => l.body.remove || [])) === JSON.stringify(remK));
  ok('Corps strictement { sprintId, add, remove }, liste vide omise', sent.every(l => l.body.sprintId === 13 && Object.keys(l.body).every(k => ['sprintId', 'add', 'remove'].includes(k)))
    && JSON.stringify(Object.keys(sent[2].body)) === '["sprintId","add"]', JSON.stringify(sent.map(l => Object.keys(l.body))));
  ok('Résultat : 180 tickets mis à jour', res.includes('180 tickets mis à jour dans Jira') && !res.includes('non mis à jour'), res.slice(0, 200));
  ok('Copie locale : ajoutés dans le Sprint 13, retirés hors du sprint', await inS13('PAY-600') && await inS13('PAY-719') && !await inS13('PAY-800') && !await inS13('PAY-859'));
  await modalBtn('Fermer');
  ok('Bandeau : sprint Jira à jour', (await txt('#pl-jira-state')).includes('à jour') && await p.locator('[data-act="pl-sync"]').count() === 0, await txt('#pl-jira-state'));

  // Session expirée au deuxième envoi : message clair, seuls les tickets du premier envoi déplacés, « Mettre à jour Jira… » reste proposé
  await p.click('[data-act="pl-reopen"]'); await modalBtn('Confirmer'); await p.waitForTimeout(200);
  const back = range(660, 60);   // 60 tickets ajoutés renvoyés au backlog, les 60 retirés remis dans le sprint
  await setPlan(remK, back);
  await commit();
  const s0 = (await calls(SP)).length;
  await fail(SP, 401, 1);
  res = await sendSprint(); sent = (await calls(SP)).slice(s0);
  ok('Session expirée au 2e envoi : 2 envois, message de connexion', sent.length === 2 && res.includes('Session Jira absente ou expirée') && res.includes('relancez « Mettre à jour Jira… »')
    && res.includes('100 tickets mis à jour') && res.includes('20 tickets non mis à jour'), res.slice(0, 300));
  ok('Copie locale : seuls les tickets du 1er envoi ont changé', await inS13('PAY-800') && await inS13('PAY-849') && !await inS13('PAY-850') && !await inS13('PAY-859')
    && !await inS13('PAY-660') && !await inS13('PAY-709') && await inS13('PAY-710') && await inS13('PAY-719'));
  ok('Session marquée expirée dans Prism', await p.evaluate(() => jiraSess.authenticated === false));
  await modalBtn('Fermer');
  ok('Bandeau : 10 à ajouter, 10 à retirer, « Mettre à jour Jira… » proposé', (await txt('#pl-jira-state')).includes('à mettre à jour (10 à ajouter, 10 à retirer)') && await p.locator('[data-act="pl-sync"]').count() === 1, await txt('#pl-jira-state'));
  await p.click('[data-act="pl-sync"]'); await p.waitForSelector('#pl-sync-none');
  ok('Relance sans session : consigne de connexion, aucun envoi', (await txt('#pl-sync-none')).includes('Connectez-vous à Jira') && (await calls(SP)).length === s0 + 2);
  await modalBtn('Fermer');
  await login(); await tab('planning'); await p.waitForSelector('#planning');

  // Serveur trop ancien (404) puis erreur réseau : rien n'est déplacé, la relance reste possible
  await fail(SP, 404);
  await p.click('[data-act="pl-sync"]'); await p.waitForSelector('#pl-sync');
  res = await sendSprint();
  ok('404 : consigne de redémarrage, aucun ticket mis à jour', res.includes('relancez « Lancer-Prism.cmd »') && res.includes('0 ticket mis à jour') && !res.includes('route inconnue')
    && (await calls(SP)).length === s0 + 3, res.slice(0, 300));
  await modalBtn('Fermer');
  await fail(SP, 0);
  await p.click('[data-act="pl-sync"]'); await p.waitForSelector('#pl-sync');
  res = await sendSprint();
  ok('Erreur réseau : 20 tickets non mis à jour, avec une raison', res.includes('0 ticket mis à jour') && res.includes('20 tickets non mis à jour') && (await calls(SP)).length === s0 + 4, res.slice(0, 300));
  ok('Copie locale inchangée après 404 et erreur réseau', !await inS13('PAY-850') && await inS13('PAY-719'));
  await modalBtn('Fermer');
  ok('Bandeau : toujours 10 à ajouter, 10 à retirer', (await txt('#pl-jira-state')).includes('(10 à ajouter, 10 à retirer)'));
  await p.click('[data-act="pl-sync"]'); await p.waitForSelector('#pl-sync');
  res = await sendSprint(); sent = (await calls(SP)).slice(-1);
  ok('Reprise : un envoi de 10 + 10, sprint Jira à jour', res.includes('20 tickets mis à jour') && JSON.stringify(sent[0].body) === JSON.stringify({ sprintId: 13, add: range(850, 10), remove: range(710, 10) }), JSON.stringify(sent[0].body));
  await modalBtn('Fermer');
  ok('Bandeau final : sprint Jira à jour', (await txt('#pl-jira-state')).includes('à jour') && await p.locator('[data-act="pl-sync"]').count() === 0);

  // 4. Relecture des tickets dans Jira avant l'aperçu (#204) : un collègue modifie Jira après la lecture du backlog
  const set = f => post('/__test/set', f);
  const gets = async from => (await readLog()).slice(from).filter(l => l.p.startsWith('/jira/'));
  const jqlKeys = l => { const m = new URLSearchParams(l.q).get('jql').match(/^key in \((.*)\)$/); return m ? m[1].split(',') : null; };
  await tab('wsjf');
  await p.evaluate(() => { L('PAY-600').bv = 13; L('PAY-602').bv = 21; save(); render(); });
  // PAY-600 : 8 → 3 dans Jira (notre note 13 écrase 3, pas 8) ; PAY-601 : 8 → 20 dans Jira (notre note 8 diffère maintenant) ;
  // PAY-602 : 8 → 21 dans Jira (même valeur que notre note : plus rien à envoyer)
  await set({ 'PAY-600': { customfield_10050: 3 }, 'PAY-601': { customfield_10050: 20 }, 'PAY-602': { customfield_10050: 21 } });
  let l0 = (await readLog()).length, w0 = (await calls(W)).length;
  await p.click('[data-act="wsjf-push"]'); await p.waitForSelector('#wsjf-reread');
  let prevW = await lastModal();
  const rowOf = k => p.locator('.modal').last().locator('tr', { has: p.locator('td.key', { hasText: new RegExp(`^${k}$`) }) });
  ok('WSJF relu : l’ancienne valeur est celle de Jira maintenant', (await rowOf('PAY-600').textContent()).includes('Valeur métier : 3 → 13')
    && (await rowOf('PAY-601').textContent()).includes('Valeur métier : 20 → 8'), prevW.slice(0, 300));
  ok('WSJF relu : valeur déjà dans Jira, ticket absent de l’aperçu', await rowOf('PAY-602').count() === 0);
  ok('WSJF relu : tickets modifiés dans Jira signalés', await rowOf('PAY-600').getAttribute('data-changed') !== null && await rowOf('PAY-601').getAttribute('data-changed') !== null
    && await p.locator('.modal tr[data-changed]').count() === 2 && (await rowOf('PAY-600').textContent()).includes('modifié dans Jira depuis votre lecture'));
  ok('WSJF relu : heure de la relecture et nombre de tickets modifiés', /relues dans Jira à \d\d:\d\d · 2 tickets modifiés/.test(await txt('#wsjf-reread')), await txt('#wsjf-reread'));
  let g = await gets(l0);
  ok('Relecture : lecture seule, search/jql par lots de 50 clés au plus', g.length >= 2 && g.every(l => l.m === 'GET' && l.p === '/jira/rest/api/3/search/jql' && jqlKeys(l) && jqlKeys(l).length <= 50)
    && g.flatMap(jqlKeys).includes('PAY-600'), g.map(l => (jqlKeys(l) || []).length).join(','));
  ok('Copie locale mise à jour par la relecture', await p.evaluate(() => S.issues['PAY-600'].jw.bv === 3 && S.issues['PAY-602'].jw.bv === 21));
  await modalBtn('Annuler');
  ok('Annuler après la relecture : rien n’est écrit', (await calls(W)).length === w0);
  // Relecture en échec (réseau) : rien n'est écrit, pas d'« écrire quand même » ; « Réessayer » relit puis ouvre l'aperçu
  await fail('/jira/rest/api/3/search/jql', 0);
  await p.click('[data-act="wsjf-push"]'); await p.waitForSelector('#jira-reread-err');
  ok('Relecture en échec : écriture bloquée, message clair, aucun envoi', (await txt('#jira-reread-err')).includes('rien n’a été écrit') && (await calls(W)).length === w0
    && await p.locator('.modal-back button', { hasText: 'Écrire' }).count() === 0);
  await modalBtn('Réessayer'); await p.waitForSelector('#wsjf-reread');
  res = await (async () => { await modalBtn('Écrire dans Jira'); await p.waitForSelector('.modal header:has-text("Envoi vers Jira terminé")', { timeout: 15000 }); return lastModal(); })();
  sent = (await calls(W)).slice(w0).flatMap(l => l.body.updates);
  ok('Réessayer : envoi des valeurs relues (PAY-600 et PAY-601, pas PAY-602)', JSON.stringify(sent.map(u => u.key).sort()) === '["PAY-600","PAY-601"]'
    && JSON.stringify(sent.find(u => u.key === 'PAY-600').fields) === '{"customfield_10050":13}' && Object.keys((await calls(W)).slice(-1)[0].body).join() === 'updates', JSON.stringify(sent));
  await modalBtn('Fermer');
  // Session expirée pendant la relecture : rien n'est écrit, session marquée expirée
  await p.evaluate(() => { L('PAY-603').bv = 2; save(); render(); });
  await fail('/jira/rest/api/3/search/jql', 401); w0 = (await calls(W)).length;
  await p.click('[data-act="wsjf-push"]'); await p.waitForSelector('#jira-reread-err');
  ok('Session expirée à la relecture : écriture bloquée, consigne de connexion', (await txt('#jira-reread-err')).includes('Session Jira absente ou expirée') && (await calls(W)).length === w0
    && await p.evaluate(() => jiraSess.authenticated === false));
  await modalBtn('Fermer'); await login(); await tab('wsjf');
  await p.evaluate(() => { L('PAY-603').bv = 8; save(); render(); });
  // Jira déjà à jour d'après la relecture : « Rien à envoyer », avec l'heure
  await p.click('[data-act="wsjf-push"]'); await p.waitForFunction(() => /Rien à envoyer : Jira a déjà vos notes \(relu à/.test(document.querySelector('#toast').textContent));
  ok('Rien à envoyer, d’après Jira relu', (await calls(W)).length === w0);

  // Sprint : l'équipe a déplacé des tickets dans Jira depuis la lecture du backlog
  await tab('planning'); await p.waitForSelector('#planning');
  await p.click('[data-act="pl-reopen"]'); await modalBtn('Confirmer'); await p.waitForTimeout(200);
  await setPlan(['PAY-700', 'PAY-701'], ['PAY-802', 'PAY-803']);
  const S13 = { id: 13, name: 'Sprint 13', state: 'future' }, S14 = { id: 14, name: 'Sprint 14', state: 'future' };
  // PAY-700 déjà placé dans le Sprint 13, PAY-802 déplacé dans le Sprint 14, PAY-660 (pas proposé) ajouté au Sprint 13 par l'équipe
  await set({ 'PAY-700': { customfield_10020: [S13] }, 'PAY-802': { customfield_10020: [S14] }, 'PAY-660': { customfield_10020: [S13] } });
  l0 = (await readLog()).length; const s1 = (await calls(SP)).length;
  await commit();
  const pv = await txt('#pl-sync'), list = h => p.locator('#pl-sync h4', { hasText: h }).locator('xpath=following-sibling::ul[1]');
  const keysOf = async h => (await list(h).locator('li b').allTextContents()).sort().join(',');
  ok('Sprint relu : à ajouter d’après Jira à jour (PAY-700 déjà placé)', await keysOf('À ajouter') === 'PAY-701', await keysOf('À ajouter'));
  ok('Sprint relu : à retirer d’après Jira à jour (PAY-802 déjà ailleurs, PAY-660 ajouté par l’équipe)', await keysOf('À retirer') === 'PAY-660,PAY-803', await keysOf('À retirer'));
  ok('Sprint relu : tickets déjà réglés par l’équipe cités, ticket modifié signalé', (await txt('#pl-uptodate')).includes('PAY-700') && (await txt('#pl-uptodate')).includes('PAY-802')
    && await p.locator('#pl-sync li[data-changed]', { hasText: 'PAY-660' }).count() === 1, pv.slice(0, 400));
  ok('Sprint relu : heure de la relecture', /relue dans Jira à \d\d:\d\d/.test(await txt('#pl-reread')));
  g = await gets(l0);
  ok('Relecture du sprint : GET des tickets concernés et du sprint cible seulement', g.length >= 2 && g.every(l => l.m === 'GET')
    && g.some(l => l.p === '/jira/rest/agile/1.0/sprint/13/issue') && g.every(l => l.p === '/jira/rest/agile/1.0/sprint/13/issue' || (l.p === '/jira/rest/api/3/search/jql' && jqlKeys(l).length <= 50)), g.map(l => l.p).join(' '));
  await modalBtn('Annuler');
  ok('Annuler : rien n’est écrit', (await calls(SP)).length === s1);
  // Relecture du sprint cible en échec : rien n'est écrit ; « Réessayer » ouvre l'aperçu
  await fail('/jira/rest/agile/1.0/sprint/13/issue', 500);
  await p.click('[data-act="pl-sync"]'); await p.waitForSelector('#jira-reread-err');
  ok('Relecture du sprint en échec : écriture bloquée', (await txt('#jira-reread-err')).includes('rien n’a été écrit') && (await calls(SP)).length === s1);
  await modalBtn('Réessayer'); await p.waitForSelector('#pl-sync');
  res = await sendSprint(); sent = (await calls(SP)).slice(s1);
  ok('Réessayer : envoi d’après Jira relu, même corps strict', sent.length === 1 && sent[0].body.sprintId === 13 && JSON.stringify(sent[0].body.add) === '["PAY-701"]'
    && JSON.stringify([...sent[0].body.remove].sort()) === '["PAY-660","PAY-803"]' && Object.keys(sent[0].body).join() === 'sprintId,add,remove', JSON.stringify(sent[0] && sent[0].body));
  await modalBtn('Fermer');
  await p.click('[data-act="pl-reopen"]').catch(() => {});
  if (await p.locator('.modal-back').count()) await modalBtn('Annuler');

  // 5. Seules écritures : les deux routes ; aucune autre méthode que GET sur le relais
  const log = await readLog();
  ok('Seules écritures : /api/jira/wsjf et /api/jira/sprint', log.filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET')
    && log.filter(l => l.m === 'POST' && l.p.startsWith('/api/jira/')).every(l => ['/api/jira/wsjf', '/api/jira/sprint', '/api/jira/login', '/api/jira/session'].includes(l.p)));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await closeModals();
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
