// Équipes : un espace de données complet par équipe (stockage, liste du bandeau, ajout, renommage, suppression),
// sauvegarde et synchronisation entre postes par équipe (un fichier par équipe, registre des équipes fusionné).
const { chromium } = require('playwright');
const fs = require('fs');
const D = __dirname, SHOT = D + '/captures/equipes', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const remote = async () => (await fetch(ORIGIN + '/__test/sync')).json();
const post = body => fetch(ORIGIN + '/__test/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const log = async () => (await fetch(ORIGIN + '/__test/log')).json();
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 12000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await wait(150); } return false; }
const todo = (id, text) => ({ id, text, due: '', week: false, key: '', done: '', created: '2026-12-01' });
const fileOf = (state, rev, name = 'POSTE-A') => ({ app: 'outil-po', kind: 'synchro', version: 2, rev, parentRev: null, device: { id: 'poste-a', name },
  savedAt: '2026-12-01T10:00:00.000Z', exported: '2026-12-01T10:00:00.000Z', state });

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const ready = () => p.waitForFunction(() => typeof S !== 'undefined' && S && typeof TEAM === 'string' && document.querySelector('#view').children.length > 0, null, { timeout: 15000 });
  // Action qui recharge la page (changement d'équipe) : attendre le rechargement puis le démarrage de Prism
  const reloading = async fn => { await Promise.all([p.waitForEvent('load', { timeout: 15000 }), fn()]); await ready(); await wait(300); };
  const st = () => p.evaluate(() => ({ team: TEAM, teams: TEAMS, order: S.order.length, todo: S.todo.items.map(x => x.text), site: S.settings.jira.site, project: S.settings.jira.project }));
  const keys = () => p.evaluate(() => new Promise(res => { const r = indexedDB.open('outil-po'); r.onsuccess = () => { const q = r.result.transaction('state').objectStore('state').getAllKeys(); q.onsuccess = () => { res(q.result); r.result.close(); }; }; }));
  const addTodo = (id, text) => p.evaluate(([id, text]) => { S.todo.items.push({ id, text, due: '', week: false, key: '', done: '', created: todayS() }); save(); render(); }, [id, text]);
  const options = () => p.$$eval('#team-sel option', o => o.filter(x => !x.value.startsWith('@')).map(x => x.textContent));
  const tick = () => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const modalBtn = name => p.locator('.modal-back footer button', { hasText: name });

  // 0. Équipe d'origine : connexion Jira et backlog lu
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  await addTodo('ta', 'Tâche de l’équipe Scrum');

  // 1. Une seule équipe : rien dans le bandeau, une ligne dans Réglages
  ok('Une seule équipe : pas de liste d’équipes dans le bandeau', await p.locator('#team-sw').isHidden());
  await p.keyboard.press('Control+k'); await p.fill('#pal-q', 'ensemble');
  ok('Une seule équipe : pas de vue d’ensemble dans la palette', !(await p.textContent('#pal-list')).includes('Vue d’ensemble des équipes'));
  await p.keyboard.press('Escape');
  await tab('settings'); await p.click('#cfg-nav [data-to="team-panel"]');
  const panel = await p.textContent('#team-panel');
  ok('Réglages : section « Équipes » avec l’équipe affichée, sans « Supprimer »', panel.includes('Mon équipe') && panel.includes('affichée') && await p.locator('#team-panel [data-act="team-del"]').count() === 0, panel.slice(0, 120));
  ok('Une seule équipe : aucune clé d’équipe dans la base', !(await keys()).some(k => k.includes('@')), JSON.stringify(await keys()));

  // 2. Ajout d'une équipe : nom refusé vide ou identique, puis espace vide ouvert (même site Jira)
  await p.click('#cfg-nav [data-to="team-panel"]'); await p.click('[data-act="team-add"]');
  ok('Ajout : nom de l’équipe actuelle proposé d’après le projet Jira', await p.inputValue('#team-cur-name') === 'PAY');
  await modalBtn('Ajouter et ouvrir').click();
  ok('Ajout : nom vide refusé', await p.locator('#toast div:has-text("Indiquez le nom")').count() > 0 && await p.locator('#team-new-name').count() === 1);
  await p.fill('#team-new-name', 'pay'); await modalBtn('Ajouter et ouvrir').click();
  ok('Ajout : deux équipes de même nom refusées', await p.locator('#toast div:has-text("noms différents")').count() > 0);
  await p.fill('#team-cur-name', 'Équipe Scrum'); await p.fill('#team-new-name', 'Équipe Kanban');
  await reloading(() => modalBtn('Ajouter et ouvrir').click());
  let s = await st();
  const idK = s.team;
  ok('Nouvelle équipe ouverte après rechargement', /^[a-z0-9]{1,24}$/.test(idK) && s.teams.filter(t => !t.deleted).length === 2, JSON.stringify(s.teams));
  ok('Nouvelle équipe : espace vide (ni tickets ni tâches), même site Jira, projet à indiquer', s.order === 0 && s.todo.length === 0 && s.site === 'https://monentreprise.atlassian.net' && s.project === '', JSON.stringify(s));
  ok('Bandeau : liste des deux équipes, la nouvelle choisie', await p.locator('#team-sw').isVisible() && JSON.stringify(await options()) === JSON.stringify(['Équipe Scrum', 'Équipe Kanban'])
    && await p.inputValue('#team-sel') === idK);
  ok('Base : état de la nouvelle équipe sous main@<id> et jira@<id>, l’équipe d’origine sous main / jira', (await keys()).includes('main@' + idK) && (await keys()).includes('jira@' + idK) && (await keys()).includes('main'));
  await p.screenshot({ path: SHOT + '/01-nouvelle-equipe.png' });
  await tab('settings');
  ok('Deux équipes : le groupe « Équipe » du menu latéral rappelle l’équipe réglée', (await p.textContent('#cfg-grp-team')).trim() === 'Équipe « Équipe Kanban »', await p.textContent('#cfg-grp-team'));
  ok('Deux équipes : le menu latéral mène à « Équipes » sans invitation à en ajouter', await p.locator('#cfg-nav a[data-to="team-panel"]').textContent() === 'Équipes');
  await addTodo('tk', 'Tâche de l’équipe Kanban');

  // 3. Retour à l'équipe d'origine : chaque équipe garde ses données
  await reloading(() => p.selectOption('#team-sel', ''));
  s = await st();
  ok('Retour à l’équipe d’origine : ses tickets et sa tâche, pas celle de l’autre équipe', s.team === '' && s.order === 49 && JSON.stringify(s.todo) === JSON.stringify(['Tâche de l’équipe Scrum']), JSON.stringify(s.todo));
  ok('Équipe affichée mémorisée sur ce poste', await p.evaluate(() => localStorage.getItem('opo-team-cur')) === '');

  // 3b. Sélecteur : « ＋ Ajouter une équipe… » en dernière entrée (clavier compris), annuler laisse l'équipe affichée
  const allOpts = () => p.$$eval('#team-sel option', o => o.map(x => x.textContent));
  const lastOpt = (await allOpts()).slice(-1)[0];
  ok('Sélecteur : « ＋ Ajouter une équipe… » en dernière entrée, après les équipes', lastOpt === '＋ Ajouter une équipe…' && (await allOpts()).length === 4, JSON.stringify(await allOpts()));
  const teamsBefore = await p.evaluate(() => teamsLive().length);
  await p.focus('#team-sel'); await p.keyboard.press('End');
  await p.waitForSelector('.modal-back .modal, .modal-back');
  ok('Sélecteur : l’entrée d’ajout, choisie au clavier, ouvre la fenêtre d’ajout', (await p.textContent('.modal-back')).includes('Ajouter une équipe') && await p.locator('#team-new-name').count() === 1);
  ok('Sélecteur : l’équipe affichée reste sélectionnée pendant la fenêtre', await p.inputValue('#team-sel') === '');
  await modalBtn('Annuler').click();
  ok('Annuler : rien n’est créé, le sélecteur reste sur l’équipe affichée', await p.evaluate(() => teamsLive().length) === teamsBefore && await p.inputValue('#team-sel') === '' && await p.evaluate(() => TEAM) === '' && await p.locator('.modal-back').count() === 0);

  // 3b bis. Sélecteur : « Vue d'ensemble des équipes… » après les équipes ; elle reste la sélection tant qu'on est sur la page
  ok('Sélecteur : « Vue d’ensemble des équipes… » après les équipes, avant l’ajout', (await allOpts())[2] === 'Vue d’ensemble des équipes…', JSON.stringify(await allOpts()));
  await p.selectOption('#team-sel', '@vue');
  await p.waitForSelector('#team-cards', { timeout: 3000 }).catch(() => {});
  ok('Vue d’ensemble : ouvre la page « Équipes », sans changer d’équipe', await p.evaluate(() => tab === 'teams' && TEAM === ''));
  ok('Vue d’ensemble : le sélecteur la montre comme sélection', await p.inputValue('#team-sel') === '@vue');
  await p.selectOption('#team-sel', '@ajouter');
  await modalBtn('Annuler').click();
  ok('Vue d’ensemble : annuler un ajout laisse la vue sélectionnée', await p.inputValue('#team-sel') === '@vue' && await p.evaluate(() => tab === 'teams'));
  await p.selectOption('#team-sel', '');
  ok('Vue d’ensemble : choisir l’équipe affichée mène à son Accueil', await p.evaluate(() => tab === 'home' && TEAM === '') && await p.inputValue('#team-sel') === '');
  await p.selectOption('#team-sel', '@vue');
  await reloading(() => p.selectOption('#team-sel', idK));
  ok('Vue d’ensemble : choisir une autre équipe mène à son Accueil, même sans backlog lu', await p.evaluate(id => TEAM === id && tab === 'home', idK) && await p.inputValue('#team-sel') === idK, await p.evaluate(() => TEAM + ' / ' + tab));
  await reloading(() => p.selectOption('#team-sel', ''));
  await p.keyboard.press('Control+k'); await p.fill('#pal-q', 'ensemble');
  ok('Palette : « Vue d’ensemble des équipes »', (await p.textContent('#pal-list')).includes('Vue d’ensemble des équipes'));
  await p.keyboard.press('Enter');
  ok('Palette : la commande ouvre la page « Équipes », sélecteur compris', await p.evaluate(() => tab === 'teams') && await p.inputValue('#team-sel') === '@vue');
  await p.evaluate(() => go('home'));
  ok('Vue quittée : le sélecteur revient sur l’équipe affichée', await p.inputValue('#team-sel') === '');

  // 3c. Palette (Ctrl + K) : « Changer d'équipe : <nom> » pour chaque autre équipe, jamais pour l'équipe affichée
  await p.keyboard.press('Control+k');
  await p.fill('#pal-q', 'changer equipe');
  const palRows = await p.$$eval('#pal-list .pal-o', o => o.map(x => x.textContent));
  ok('Palette : « Changer d’équipe » pour l’autre équipe seulement', palRows.length === 1 && palRows[0].includes('Changer d’équipe : Équipe Kanban'), JSON.stringify(palRows));
  await reloading(() => p.keyboard.press('Enter'));
  ok('Palette : bascule sur l’équipe choisie, comme le sélecteur', (await st()).team === idK && await p.evaluate(() => localStorage.getItem('opo-team-cur')) === idK);
  await p.keyboard.press('Control+k'); await p.fill('#pal-q', 'changer equipe');
  ok('Palette : l’équipe affichée n’est plus proposée, l’autre l’est', (await p.$$eval('#pal-list .pal-o', o => o.map(x => x.textContent))).join('|').includes('Équipe Scrum') && !(await p.textContent('#pal-list')).includes('Équipe Kanban'));
  await p.keyboard.press('Escape');
  await reloading(() => p.selectOption('#team-sel', ''));

  // 3d. Page « Équipes » : un résumé par équipe vivante, lu dans l'état enregistré, sans Jira ni écriture
  await p.evaluate(async () => {
    const st = clone(S); st.jmode = { mode: 'kanban', from: 'board', at: Date.now() }; st.settings.kanban.wip = 3;
    const { issues, order, ...user } = st;
    await DB.putMany('state', [[teamKey('main', 'zflux'), user], [teamKey('jira', 'zflux'), { issues, order }]]);
    await DB.put('state', teamKey('main', 'zbad'), 'abîmé');   // état abîmé
    const lu = Object.assign({}, user, { jmode: clone(S.jmode), lastSync: '2026-12-09T08:00:00.000Z' });   // Jira lu, aucun ticket
    await DB.putMany('state', [[teamKey('main', 'zzlu'), lu], [teamKey('jira', 'zzlu'), { issues: {}, order: [] }]]);
    TEAMS.push({ id: 'zzlu', name: 'Équipe Zzz lue', at: Date.now() });
    const sc = clone(S), sprint = { id: 12, name: 'Sprint 12', state: 'active', start: '2026-10-28', end: '2026-11-10' };
    sc.boardSprints = [];
    sc.order.map(k => sc.issues[k]).filter(i => !i.subtask && i.level <= 0).slice(0, 6).forEach(i => { i.sprints = [sprint]; });
    const { issues: scI, order: scO, ...scU } = sc;
    await DB.putMany('state', [[teamKey('main', 'zscrum'), scU], [teamKey('jira', 'zscrum'), { issues: scI, order: scO }]]);
    TEAMS.push({ id: 'zscrum', name: 'Équipe Sprint daté', at: Date.now() });
    TEAMS.push({ id: 'zflux', name: 'Équipe Zéro flux', at: Date.now() }, { id: 'zbad', name: 'Équipe abîmée', at: Date.now() }, { id: 'zvide', name: 'Équipe sans état', at: Date.now() });   // registre en mémoire seulement
  });
  const snap = () => p.evaluate(() => JSON.stringify(S));
  const stateBefore = await snap(), jiraCalls = async () => (await log()).filter(l => String(l.p).startsWith('/jira/')).length, callsBefore = await jiraCalls();
  const mainBefore = await p.evaluate(() => DB.get('state', 'main').then(m => m.savedAt));
  await p.evaluate(() => go('teams'));
  await p.waitForSelector('#team-cards');
  const names = await p.$$eval('#team-cards h3', h => h.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
  ok('Équipes : une ligne par équipe lisible, l’affichée d’abord puis par nom, l’illisible ignorée', JSON.stringify(names) === JSON.stringify(['Équipe Scrum Affichée', 'Équipe Kanban', 'Équipe Sprint daté', 'Équipe Zéro flux', 'Équipe Zzz lue']), JSON.stringify(names));
  const card = id => p.locator(`#team-cards li[data-team="${id}"]`);
  const cs = await card('').textContent();
  ok('Équipes : carte Scrum (équipe affichée, état en mémoire) : sprint, À faire, santé, lecture de Jira', cs.includes('Sprint en cours') && cs.includes('À faire') && cs.includes('Santé du backlog') && cs.includes('Dernière lecture de Jira') && !cs.includes('Jamais lu') && await card('').locator('[data-act="team-go"]').count() === 0, cs);
  const cd = await card('zscrum').textContent();
  ok('Équipes : carte Scrum : jours ouvrés restants et tickets terminés sur le total', /Sprint 12 · 4 jours ouvrés restants/.test(cd) && /\d+ sur 6 tickets terminés?/.test(cd), cd);
  const decales = await p.$$eval('#team-cards .team-fig', l => l.filter(f => Math.abs(f.querySelector('dt').getBoundingClientRect().top - f.querySelector('dd').getBoundingClientRect().top) > 4).map(f => f.textContent));
  ok('Équipes : chaque valeur reste en face de son libellé', !decales.length, JSON.stringify(decales));
  const cl = await card('zzlu').textContent();
  ok('Équipes : Jira lu sans aucun ticket : dit tel quel, sans inviter à connecter Jira', cl.includes('Aucun ticket') && !cl.includes('Pas encore lu') && !cl.includes('Jamais lu') && !cl.includes('Santé du backlog'), cl);
  const cf = await card('zflux').textContent(), cfh = await card('zflux').innerHTML();
  ok('Équipes : carte d’une autre équipe lue dans son état enregistré, en Kanban (flux, limite, débit)', cf.includes('Travail en cours') && cf.includes('limite de 3') && cf.includes('Débit') && cf.includes('Dernière lecture de Jira'), cf);
  ok('Équipes : aucun « sprint » sur la carte d’une équipe Kanban (texte, title, aria-label)', !/sprint/i.test(cfh), cfh.slice(0, 200));
  const ck = await card(idK).textContent();
  ok('Équipes : équipe sans backlog lu : état vide clair, « Jamais lu », pas de zéros trompeurs', ck.includes('Pas encore lu') && ck.includes('Jamais lu') && !ck.includes('Santé du backlog'), ck);
  ok('Équipes : aucun nom d’une personne, seulement des chiffres d’équipe', !/assign|par personne|responsable/i.test(await p.textContent('#team-cards')));
  ok('Équipes : aucune requête vers Jira, S inchangé, rien d’écrit', await jiraCalls() === callsBefore && await snap() === stateBefore && await p.evaluate(() => DB.get('state', 'main').then(m => m.savedAt)) === mainBefore);
  ok('Équipes : l’état affiché est bien rétabli (équipe d’origine, 49 tickets)', await p.evaluate(() => TEAM === '' && S.order.length === 49 && S.jmode.mode === 'scrum'));
  await p.screenshot({ path: SHOT + '/03-page-equipes.png' });
  await p.evaluate(async () => { TEAMS = TEAMS.filter(t => !['zflux', 'zbad', 'zvide', 'zzlu', 'zscrum'].includes(t.id)); await DB.del('state', teamKey('main', 'zscrum')); await DB.del('state', teamKey('jira', 'zscrum')); await DB.del('state', teamKey('main', 'zzlu')); await DB.del('state', teamKey('jira', 'zzlu')); await DB.del('state', teamKey('main', 'zflux')); await DB.del('state', teamKey('jira', 'zflux')); await DB.del('state', teamKey('main', 'zbad')); go('home'); });
  // 3e. « Ouvrir » depuis une carte : arrivée sur l'Accueil, même sans backlog lu ; au rechargement suivant, arrivée habituelle
  await p.evaluate(() => go('teams'));
  await p.waitForSelector('#team-cards');
  await p.focus(`#team-cards li[data-team="${idK}"] [data-act="team-go"]`);
  await reloading(() => p.keyboard.press('Enter'));
  ok('Carte « Ouvrir » : équipe affichée et arrivée sur l’Accueil', await p.evaluate(id => TEAM === id && tab === 'home', idK), await p.evaluate(() => TEAM + ' / ' + tab));
  await reloading(() => p.reload());
  ok('Rechargement suivant : arrivée habituelle (Configuration, Connexion, tant que le backlog n’est pas lu)', await p.evaluate(() => tab === 'config' && CFG.sec === 'jira-cnx'), await p.evaluate(() => tab));
  await reloading(() => p.selectOption('#team-sel', ''));
  await reloading(() => p.selectOption('#team-sel', idK));
  s = await st();
  ok('Et inversement', s.team === idK && s.order === 0 && JSON.stringify(s.todo) === JSON.stringify(['Tâche de l’équipe Kanban']));
  ok('Rechargement : l’équipe affichée reste', await (async () => { await reloading(() => p.reload()); return (await st()).team === idK; })());

  // 4. Renommer : nom unique, liste du bandeau à jour
  await tab('settings');
  await p.click('#cfg-nav [data-to="team-panel"]'); await p.click(`#team-panel [data-act="team-ren"][data-team="${idK}"]`);
  await p.fill('#team-ren-name', 'équipe scrum'); await modalBtn('Enregistrer').click();
  ok('Renommer : nom déjà pris refusé', await p.locator('#toast div:has-text("s’appelle déjà")').count() > 0);
  await p.fill('#team-ren-name', 'Équipe Flux'); await modalBtn('Enregistrer').click();
  ok('Renommer : liste du bandeau et Réglages à jour', await until(async () => JSON.stringify(await options()) === JSON.stringify(['Équipe Scrum', 'Équipe Flux']) && (await p.textContent('#team-panel')).includes('Équipe Flux')));
  ok('Équipe affichée : ni « Ouvrir » ni « Supprimer »', await p.locator(`#team-panel [data-team="${idK}"][data-act="team-del"]`).count() === 0 && await p.locator('#team-panel [data-act="team-del"][data-team=""]').count() === 1);

  // 5. Sauvegarde de l'équipe affichée : son état seulement, nom de l'équipe dans le fichier
  await p.click('#cfg-nav [data-to="set-donnees"]');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('#view [data-act="backup"]').click()]);
  const bk = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  ok('Sauvegarde : équipe affichée seulement, nommée', /prism-sauvegarde-equipe-flux-/.test(dl.suggestedFilename()) && bk.team === 'Équipe Flux' && bk.state.todo.items.length === 1 && bk.state.todo.items[0].id === 'tk', dl.suggestedFilename());

  // 6. Synchronisation entre postes : un fichier par équipe, registre des équipes recopié
  await p.click('#cfg-nav [data-to="pc-panel"]'); await p.fill('#pc-folder', 'C:\\Users\\po\\OneDrive\\Prism'); await p.click('[data-act="pc-folder"]');
  ok('Synchro : fichier de l’équipe affichée (paramètre team) et registre écrits',
    await until(async () => { const r = await remote(); return r.tfiles[idK] && r.teams && r.teams.teams.length === 2; }));
  let r = await remote();
  ok('Synchro : fichier de l’équipe avec ses données seulement', r.tfiles[idK].state.todo.items[0].id === 'tk' && !r.file, JSON.stringify(Object.keys(r.tfiles)));
  ok('Synchro : registre sans données d’équipe (identifiant, nom, date)', r.teams.teams.every(t => Object.keys(t).every(k => ['id', 'name', 'at', 'deleted', 'by'].includes(k))) && r.teams.teams.find(t => t.id === idK).name === 'Équipe Flux');
  ok('Synchro : appels de l’équipe affichée avec ?team=', (await log()).filter(l => l.p === '/api/sync/state' && l.m === 'POST').every(l => l.q === 'team=' + idK));
  await reloading(() => p.selectOption('#team-sel', ''));
  ok('Synchro : l’équipe d’origine écrit prism-synchro.json, sans paramètre', await until(async () => { const x = await remote(); return x.file && x.file.state.todo.items[0].id === 'ta'; }));
  ok('Version connue par équipe sur ce poste', await p.evaluate(id => !!localStorage.getItem('opo-sync-base') && !!localStorage.getItem('opo-sync-base@' + id), idK));

  // 7. Une équipe ajoutée sur un autre poste : elle apparaît, et s'ouvre avec ses données
  r = await remote();
  await post({ file: fileOf({ todo: { items: [todo('tc', 'Tâche de l’équipe C')], auto: {} }, settings: { jira: { project: 'CCC' } } }, 'rev-c-1'), team: 'equipec' });
  await post({ teams: [...r.teams.teams, { id: 'equipec', name: 'Équipe C', at: Date.now() }] });
  await tick();
  ok('Équipe ajoutée sur un autre poste : apparaît dans le bandeau', await until(async () => (await options()).includes('Équipe C')), JSON.stringify(await options()));
  await reloading(() => p.selectOption('#team-sel', 'equipec'));
  ok('Équipe ajoutée ailleurs : ses données reprises du dossier', await until(async () => { const x = await st(); return x.team === 'equipec' && x.todo[0] === 'Tâche de l’équipe C' && x.project === 'CCC'; }), JSON.stringify(await st()));

  // 8. Suppression d'une autre équipe : confirmation, données effacées de ce poste, suppression recopiée
  await tab('settings');
  await p.click('#cfg-nav [data-to="team-panel"]'); await p.click(`#team-panel [data-act="team-del"][data-team="${idK}"]`);
  ok('Suppression : confirmation qui propose la sauvegarde, la copie de 30 jours et la portée sur les autres postes', (await p.textContent('.modal-back')).includes('30 jours')
    && (await p.textContent('.modal-back')).includes('les documents importés sur ces postes y seront effacés') && await modalBtn('Exporter sa sauvegarde').count() === 1);
  await modalBtn('Supprimer l’équipe').click();
  ok('Suppression : équipe retirée du bandeau et de la base', await until(async () => JSON.stringify(await options()) === JSON.stringify(['Équipe Scrum', 'Équipe C']))
    && !(await keys()).includes('main@' + idK) && await p.evaluate(id => !localStorage.getItem('opo-sync-base@' + id), idK));
  ok('Suppression recopiée dans le registre du dossier', await until(async () => { const x = await remote(); const t = x.teams.teams.find(y => y.id === idK); return t && t.deleted > 0; }));
  ok('Suppression : copie restaurable dans Réglages > Équipes', await until(async () => (await p.locator('#team-trash').count()) === 1 && (await p.textContent('#team-trash')).includes('Équipe Flux')));

  // 9. L'équipe affichée supprimée sur un autre poste : copie de secours (document de ce poste et saisie pas encore enregistrée
  // comprise), retour à une équipe qui existe, message avec le poste et la date, puis restauration
  await p.evaluate(async () => { await DB.put('files', 'docC', new Blob(['contenu du poste'], { type: 'text/plain' })); S.docs.push({ id: 'docC', name: 'notes-c.txt', kind: 'txt', size: 16, added: todayS(), key: null }); save(); });
  await wait(500);
  r = await remote();
  await post({ teams: r.teams.teams.map(t => t.id === 'equipec' ? Object.assign({}, t, { deleted: Date.now() + 1000, at: Date.now() + 1000, by: 'POSTE-B' }) : t) });
  await p.evaluate(() => { S.todo.items.push({ id: 'tc2', text: 'Saisie pas encore enregistrée', due: '', week: false, key: '', done: '', created: todayS() }); saveSoon(); });
  await reloading(() => tick());
  s = await st();
  ok('Équipe affichée supprimée ailleurs : Prism rouvre l’équipe d’origine', s.team === '' && s.order === 49 && await p.locator('#team-sw').isHidden(), JSON.stringify(s.teams));
  ok('Ses données effacées de ce poste (seule reste la copie de secours)', !(await keys()).some(k => k.includes('@') && !k.startsWith('trash@')) && await p.evaluate(async () => !(await DB.get('files', 'docC'))), JSON.stringify(await keys()));
  await p.waitForSelector('#trash-msg-equipec', { timeout: 5000 }).catch(() => {});
  const msg = await p.locator('#trash-msg-equipec').count() ? await p.textContent('#trash-msg-equipec') : '';
  ok('Message : équipe, poste qui a supprimé, copie gardée 30 jours, Restaurer et Exporter', msg.includes('Équipe C') && msg.includes('POSTE-B') && msg.includes('30 jours')
    && await p.locator('#trash-msg-equipec [data-act="trash-restore"]').count() === 1 && await p.locator('#trash-msg-equipec [data-act="trash-export"]').count() === 1, msg);
  await p.screenshot({ path: SHOT + '/02-supprimee-ailleurs.png' });
  const [dlc] = await Promise.all([p.waitForEvent('download'), p.click('#trash-msg-equipec [data-act="trash-export"]')]);
  const bkc = JSON.parse(fs.readFileSync(await dlc.path(), 'utf8'));
  ok('Exporter : sauvegarde ordinaire de la copie, documents et saisie non enregistrée compris', bkc.app === 'outil-po' && bkc.team === 'Équipe C' && bkc.state.todo.items.some(x => x.id === 'tc2') && !!bkc.files.docC, dlc.suggestedFilename());
  await p.click('#trash-msg-equipec [data-act="trash-restore"]');
  await p.locator('.modal-back footer button.primary').last().click();
  ok('Restaurer : l’équipe revient dans le bandeau, le message disparaît', await until(async () => (await options()).includes('Équipe C')) && await p.locator('#trash-msg-equipec').count() === 0);
  ok('Restaurer : registre du dossier réécrit (équipe de nouveau présente)', await until(async () => { const x = await remote(); const t = x.teams.teams.find(y => y.id === 'equipec'); return t && !t.deleted; }));
  await reloading(() => p.selectOption('#team-sel', 'equipec'));
  ok('Restaurer : données revenues, saisie non synchronisée comprise, document de ce poste présent', await until(async () => { const x = await st(); return x.team === 'equipec' && x.todo.includes('Saisie pas encore enregistrée') && x.todo.includes('Tâche de l’équipe C'); })
    && await p.evaluate(async () => !!(await DB.get('files', 'docC')) && S.docs.some(d => d.id === 'docC')), JSON.stringify(await st()));
  ok('Restaurer : la version de ce poste est recopiée dans le dossier', await until(async () => { const x = await remote(); return x.tfiles.equipec && x.tfiles.equipec.state.todo.items.some(y => y.id === 'tc2'); }));
  // Purge : copie de plus de 30 jours effacée au démarrage
  await p.evaluate(async id => { const x = await DB.get('state', 'trash@' + id); x.deletedAt = Date.now() - 31 * 864e5; await DB.put('state', 'trash@' + id, x); }, idK);
  await reloading(() => p.reload());
  ok('Purge : copie de plus de 30 jours effacée', await until(async () => !(await keys()).includes('trash@' + idK)), JSON.stringify(await keys()));
  await reloading(() => p.selectOption('#team-sel', ''));

  // 10. Serveur lancé avant la mise à jour : la route des équipes n'existe pas (404 « Route inconnue »)
  await p.route('**/api/sync/teams', r => r.fulfill({ status: 404, contentType: 'application/json', body: '{"ok":false,"error":"Route inconnue"}' }));
  await p.evaluate(() => pcCheck(true));
  const msg404 = await p.evaluate(() => PC.msg);
  ok('Serveur à redémarrer : consigne claire au lieu de « Route inconnue »', msg404.includes('relancez « Lancer-Prism.cmd »') && !msg404.includes('Route inconnue'), msg404);
  await p.unroute('**/api/sync/teams');

  // 11. Ajouter depuis le sélecteur : l'équipe est créée et ouverte, comme depuis Réglages
  await p.selectOption('#team-sel', '@ajouter');
  await p.fill('#team-new-name', 'Équipe Sélecteur');
  await reloading(() => modalBtn('Ajouter et ouvrir').click());
  s = await st();
  ok('Ajout depuis le sélecteur : équipe créée, ouverte, espace vide', s.teams.some(t => t.name === 'Équipe Sélecteur' && !t.deleted) && s.team !== '' && s.order === 0, JSON.stringify(s.teams));
  ok('Ajout depuis le sélecteur : la nouvelle équipe est choisie, l’entrée d’ajout reste la dernière', await p.inputValue('#team-sel') === s.team && (await p.$$eval('#team-sel option', o => o.slice(-1)[0].textContent)) === '＋ Ajouter une équipe…');

  // 12. Vue d'ensemble ouverte : une équipe supprimée sur un autre poste en disparaît après la synchronisation du registre
  await p.selectOption('#team-sel', '@vue');
  await p.waitForSelector('#team-cards li[data-team="equipec"]', { timeout: 5000 });
  r = await remote();
  await post({ teams: r.teams.teams.map(t => t.id === 'equipec' ? Object.assign({}, t, { deleted: Date.now() + 1000, at: Date.now() + 1000, by: 'POSTE-B' }) : t) });
  await tick();
  ok('Équipe supprimée ailleurs : sa carte disparaît de la vue d’ensemble', await until(async () => await p.locator('#team-cards li[data-team="equipec"]').count() === 0 && await p.locator('#team-cards li').count() > 0));
  ok('Équipe supprimée ailleurs : retirée du sélecteur, la vue reste sélectionnée', !(await options()).includes('Équipe C') && await p.inputValue('#team-sel') === '@vue' && await p.evaluate(() => tab === 'teams'));

  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n'));
  const fail = R.filter(x => x.startsWith('FAIL')).length;
  console.log(`\n${R.length - fail}/${R.length} réussis`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
