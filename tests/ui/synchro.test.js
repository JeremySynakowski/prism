// Synchronisation entre postes : fichier écrit dans un dossier choisi (OneDrive), reprise automatique
// d'une version plus récente, conflits (choix de la version, copie de l'autre dans « conflits »).
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/synchro', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const log = async () => (await fetch(ORIGIN + '/__test/log')).json();
const remote = async () => (await fetch(ORIGIN + '/__test/sync')).json();
const setRemote = async (file, stale = false) => fetch(ORIGIN + '/__test/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file, stale }) });
const writes = async () => (await log()).filter(l => l.p === '/api/sync/state' && l.m === 'POST');
const syncCalls = async () => (await log()).filter(l => l.p.startsWith('/api/sync/')).length;
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 10000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await wait(150); } return false; }
// Version écrite par « un autre poste » à partir d'un état (en-tête d'abord, « state » en dernier, comme Prism)
const fromA = (state, rev, parentRev, name = 'POSTE-A') => ({ app: 'outil-po', kind: 'synchro', version: 2, rev, parentRev, device: { id: 'poste-a', name },
  savedAt: '2026-10-21T16:42:00.000Z', exported: '2026-10-21T16:42:00.000Z', state });

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const st = () => p.evaluate(() => S);
  const base = () => p.evaluate(() => JSON.parse(localStorage.getItem('opo-sync-base') || 'null'));
  const blur = () => p.evaluate(() => document.activeElement && document.activeElement.blur());
  const tick = () => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const note = async (k, f, v) => { await tab('wsjf'); await p.locator('tr', { has: p.locator('button.key', { hasText: new RegExp(`^${k}$`) }) }).locator(`select[data-wsjf="${f}"]`).selectOption(v); await blur(); };
  // Plusieurs notes saisies d'un coup dans la page : sous charge, des saisies une à une peuvent dépasser le délai d'écriture
  // Renvoie l'heure de la saisie, prise dans la page
  const notes = async (k, vals) => { await tab('wsjf'); return p.evaluate(([k, vals]) => { for (const [f, v] of Object.entries(vals)) {
    const el = document.querySelector(`select[data-wsjf="${f}"][data-key="${k}"]`); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); } return Date.now(); }, [k, vals]).then(async t => { await blur(); return t; }); };
  // Contrôle périodique (30 s) suspendu là où un contrôle de plus fausserait le scénario
  const tickOff = () => p.evaluate(() => { window.pcTickSuspendu = pcTick; pcTick = () => {}; });
  const tickOn = () => p.evaluate(() => { pcTick = pcTickSuspendu; });
  const dialog = () => p.locator('.modal-back', { has: p.locator('#pc-conflict') });
  const toastHas = t => p.waitForSelector(`#toast div:has-text("${t}")`, { timeout: 10000 }).then(() => true, () => false);

  // 0. Connexion Jira, lecture du backlog, clé IA mémorisée (rien de cela ne doit partir dans le fichier)
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.evaluate(() => localStorage.setItem('opo-ai-key', 'sk-secret-ia'));
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });

  // 1. Désactivée par défaut : rien n'est envoyé, réglage proposé avec OneDrive détecté
  ok('Désactivée par défaut : pas d’indicateur, aucun appel d’écriture', await p.locator('#pc-status').isHidden() && (await writes()).length === 0);
  await tab('settings'); await p.click('#cfg-nav [data-to="pc-panel"]');
  ok('Réglages : section « Synchronisation entre postes », OneDrive détecté, nom du poste par défaut',
    (await p.textContent('#pc-panel')).includes('Synchronisation entre postes') && (await p.textContent('#pc-panel')).includes('C:\\Users\\po\\OneDrive\\Prism')
    && await p.inputValue('[data-pc="name"]') === 'PC-TEST');
  await p.click('#cfg-nav [data-to="pc-panel"]'); await p.fill('#pc-folder', 'dossier-relatif'); await p.click('[data-act="pc-folder"]');
  ok('Chemin relatif refusé', await toastHas('chemin complet'));
  await p.fill('#pc-folder', 'C:\\inexistant'); await p.click('[data-act="pc-folder"]');
  ok('Dossier inexistant refusé', await toastHas('n’existe pas') && !(await remote()).folder);

  // 2. Activation : première écriture du fichier, sans tickets Jira, token ni clé IA
  await p.click('[data-act="pc-suggest"]');
  ok('Suggestion OneDrive reprise dans le champ', await p.inputValue('#pc-folder') === 'C:\\Users\\po\\OneDrive\\Prism');
  await p.click('[data-act="pc-folder"]');
  // Référence mémorisée par la page à la réception de la réponse, après l'écriture côté serveur : attendre les deux
  await until(async () => { const bs = await base(), x = await remote(); return (await writes()).length === 1 && !!bs && !!x.file && bs.rev === x.file.rev; });
  let w = await writes(), r = await remote(), f = r.file;
  ok('Activation : fichier écrit dans le dossier (premier poste)', r.folder === 'C:\\Users\\po\\OneDrive\\Prism' && f && f.app === 'outil-po' && f.kind === 'synchro' && w[0].expect === '', JSON.stringify(w.map(x => x.expect)));
  ok('Fichier : en-tête (version, poste) puis état', f.rev && f.parentRev === null && f.device.name === 'PC-TEST' && f.state.settings.jira.project === 'PAY' && Object.keys(f)[Object.keys(f).length - 1] === 'state');
  ok('Fichier : ni tickets Jira ni changements (relus sur chaque poste)', !('issues' in f.state) && !('order' in f.state) && !('lastSync' in f.state) && !('changes' in f.state));
  const raw = JSON.stringify(f);
  ok('Fichier : ni token Jira ni clé IA', !raw.includes('bon-token') && !raw.includes('sk-secret-ia'));
  ok('Base de ce poste mémorisée (version écrite)', ((await base()) || {}).rev === f.rev);
  ok('État « Postes » dans le panneau d’état du bandeau (pas de pastille sans action à mener)', await p.locator('#pc-status').isHidden() && (await p.textContent('#st-pc')).startsWith('Activée'), await p.textContent('#st-pc'));
  await p.screenshot({ path: SHOT + '/01-reglages.png', fullPage: true });

  // 3. Une modification : une seule écriture, après un court délai, à partir de la version connue
  // Mesuré dans la page, indépendamment de la charge de la machine : heure de la saisie et heure de chaque
  // écriture. Le contrôle périodique (30 s) est suspendu : tombant entre la saisie et la fin de
  // l'enregistrement, il écrirait aussitôt les données modifiées. Délai attendu : 3 s (PC_DELAY).
  const rev1 = f.rev;
  await tickOff();
  await p.evaluate(() => {
    window.pcEcritures = []; window.fetchOrigine = window.fetch;
    window.fetch = (u, o) => { if (String(u).includes('/api/sync/state') && o && o.method === 'POST') pcEcritures.push(Date.now()); return fetchOrigine(u, o); };
  });
  const tSaisie = await notes('PAY-13', { bv: '20', tc: '8' });
  await until(async () => (await writes()).length === 2); await wait(1200);
  const ecritures = await p.evaluate(() => { window.fetch = fetchOrigine; return pcEcritures; }); await tickOn();
  ok('Écriture différée (pas immédiate)', ecritures.length === 1 && ecritures[0] - tSaisie >= 3000, ecritures.map(t => t - tSaisie + ' ms').join(', '));
  w = await writes(); f = (await remote()).file;
  ok('Deux notes saisies : une seule écriture', w.length === 2, w.length + ' écritures');
  ok('Écriture conditionnelle : version attendue = version connue', w[1].expect === rev1 && f.parentRev === rev1 && f.state.local['PAY-13'].bv === 20 && f.state.local['PAY-13'].tc === 8);

  // 4. Rechargement sans modification : rien n'est réécrit
  await p.reload(); await p.waitForSelector('nav.tabs button.on, #cfg-btn.on'); await wait(4000);
  ok('Rechargement : aucune écriture inutile', (await writes()).length === 2 && (await p.textContent('#st-pc')).startsWith('Activée'));

  // 5. Version plus récente d'un autre poste, ce poste n'a rien modifié : reprise automatique
  let s = await st();
  const fiche = { id: 'fiche-a', title: 'Fiche du poste A', status: 'explore', problem: 'Abandons de panier' };
  await setRemote(fromA(Object.assign({}, f.state, { discovery: [fiche], local: Object.assign({}, f.state.local, { 'PAY-13': { bv: 8, tc: 8 } }) }), 'rev-a-1', f.rev));
  await tick();
  ok('Reprise automatique signalée : « Données reprises du poste POSTE-A »', await toastHas('Données reprises du poste POSTE-A'));
  s = await st();
  ok('Données du poste A reprises (fiche Discovery, note WSJF)', s.discovery.length === 1 && s.discovery[0].title === 'Fiche du poste A' && s.local['PAY-13'].bv === 8);
  ok('Tickets Jira de ce poste conservés', s.order.length === 49 && Object.keys(s.issues).length === 49 && s.lastSync);
  ok('Base = version reprise, rien réécrit', (await base()).rev === 'rev-a-1' && (await writes()).length === 2);
  await wait(4000);
  ok('Après la reprise : toujours rien réécrit', (await writes()).length === 2 && (await remote()).file.rev === 'rev-a-1');

  // 6. Modifications des deux côtés : dialogue de choix, rien n'est écrit en attendant
  f = (await remote()).file;
  await setRemote(fromA(Object.assign({}, f.state, { discovery: [Object.assign({}, fiche, { title: 'Fiche modifiée sur A' })] }), 'rev-a-2', 'rev-a-1'));
  await note('PAY-13', 'bv', '13');
  await dialog().waitFor({ timeout: 10000 });
  const dtxt = await p.textContent('#pc-conflict');
  ok('Conflit : dialogue avec le poste et les différences', dtxt.includes('POSTE-A') && dtxt.includes('1 ticket') && dtxt.includes('1 fiche'), dtxt);
  ok('Conflit : aucune écriture', (await writes()).length === 2 && (await remote()).file.rev === 'rev-a-2');
  await p.screenshot({ path: SHOT + '/02-conflit.png', fullPage: true });
  await dialog().locator('button', { hasText: 'Plus tard' }).click();
  ok('« Plus tard » : indicateur de conflit', (await p.getAttribute('#pc-status', 'class')).includes('conflict') && (await p.textContent('#pc-status')).includes('Conflit'));
  ok('Conflit : aussi dans le panneau d’état, avec l’action à mener', (await p.textContent('#st-pc')).startsWith('Conflit') && (await p.textContent('#st-pc-btn')) === 'Choisir la version à garder', await p.textContent('#st-pc-btn'));
  await note('PAY-14', 'bv', '5'); await wait(4000);
  ok('Conflit en attente : aucune écriture', (await writes()).length === 2);
  await p.screenshot({ path: SHOT + '/03-indicateur-conflit.png' });
  await p.click('#pc-status');
  await dialog().waitFor({ timeout: 5000 });
  const kept = toastHas('conflits/prism-POSTE-A-');   // message affiché quelques secondes : attendu dès le clic
  await dialog().locator('button', { hasText: 'Garder la version de ce poste' }).click();
  // Le fichier est écrit côté serveur avant que la page reçoive la réponse et mémorise la version de référence :
  // attendre les deux, sinon la vérification de la référence peut passer juste avant son écriture
  await until(async () => { const x = await remote(), bs = await base(); return x.conflicts.length === 1 && x.file.parentRev === 'rev-a-2' && !!bs && bs.rev === x.file.rev; });
  r = await remote(); f = r.file;
  const bs6 = await base();
  ok('Garder ce poste : version du poste A copiée dans « conflits »', r.conflicts.length === 1 && r.conflicts[0].rev === 'rev-a-2' && r.conflicts[0]._name.startsWith('prism-POSTE-A-'), r.conflicts.map(c => c._name).join());
  ok('Garder ce poste : fichier = version de ce poste', f.parentRev === 'rev-a-2' && f.state.local['PAY-13'].bv === 13 && f.state.local['PAY-14'].bv === 5 && f.state.discovery[0].title === 'Fiche du poste A',
    `${f.rev} ← ${f.parentRev} · PAY-13 ${JSON.stringify(f.state.local['PAY-13'])} · PAY-14 ${JSON.stringify(f.state.local['PAY-14'])} · fiche ${f.state.discovery[0] && f.state.discovery[0].title} · ${(await log()).filter(l => l.p.startsWith('/api/sync/') && l.m === 'POST').map(l => l.p).join(' ')}`);
  ok('Garder ce poste : version de référence = fichier écrit', !!bs6 && bs6.rev === f.rev, `référence ${bs6 && bs6.rev} · fichier ${f.rev}`);
  ok('Garder ce poste : message avec le nom de la copie', await kept);

  // 7. Prendre la version de l'autre poste : la version de ce poste est copiée dans « conflits »
  await setRemote(fromA(Object.assign({}, f.state, { discovery: [Object.assign({}, fiche, { title: 'Version A-3' })] }), 'rev-a-3', f.rev));
  await note('PAY-13', 'bv', '20');
  await dialog().waitFor({ timeout: 10000 });
  await dialog().locator('button', { hasText: 'Prendre la version de POSTE-A' }).click();
  await until(async () => (await remote()).conflicts.length === 2);
  await until(async () => (await st()).discovery[0].title === 'Version A-3');
  r = await remote(); s = await st();
  const mine = r.conflicts[1];
  ok('Prendre l’autre poste : version de ce poste copiée dans « conflits »', mine.device.name === 'PC-TEST' && mine.state.local['PAY-13'].bv === 20 && mine._name.startsWith('prism-PC-TEST-') && !('issues' in mine.state));
  ok('Prendre l’autre poste : données reprises, tickets conservés', s.discovery[0].title === 'Version A-3' && s.local['PAY-13'].bv === 13 && s.order.length === 49 && (await base()).rev === 'rev-a-3');

  // 8. Le fichier change entre la lecture de son en-tête et l'écriture (409) : dialogue de choix
  // L'en-tête périmé n'est servi qu'une fois : il doit l'être au contrôle déclenché par la saisie. Contrôle
  // périodique suspendu, et contrôle différé de l'étape 7 (après la reprise) terminé avant de le préparer.
  f = r.file;
  await tickOff(); await p.waitForFunction(() => !PC.timer && !PC.busy, null, { timeout: 10000 });
  await setRemote(fromA(Object.assign({}, f.state, { discovery: [Object.assign({}, fiche, { title: 'Version A-4' })] }), 'rev-a-4', 'rev-a-3'), true);
  const n409 = (await writes()).length;
  await note('PAY-13', 'bv', '8');
  await dialog().waitFor({ timeout: 10000 });
  w = await writes();
  ok('Écriture refusée (409) : dialogue de choix, fichier intact', w.length === n409 + 1 && w[w.length - 1].expect === 'rev-a-3' && (await remote()).file.rev === 'rev-a-4');
  await dialog().locator('button', { hasText: 'Prendre la version de POSTE-A' }).click();
  await until(async () => (await st()).discovery[0].title === 'Version A-4');
  ok('Après le 409 : version du poste A reprise, la mienne copiée', (await remote()).conflicts.length === 3 && (await base()).rev === 'rev-a-4');
  await tickOn();

  // 9. Nom de poste piégé et document ajouté sur l'autre poste : texte échappé, document « absent sur ce poste »
  f = (await remote()).file;
  const doc = { id: 'doc-poste-a', name: 'spec-poste-A.pdf', kind: 'pdf', size: 2048, added: Date.now() - 3600000, key: 'PAY-10' };
  await setRemote(fromA(Object.assign({}, f.state, { docs: [doc] }), 'rev-a-5', 'rev-a-4', '<img src=x onerror="window.pirate=1">'));
  await tick();
  await until(async () => (await base()).rev === 'rev-a-5');
  await wait(300);
  ok('Nom de poste piégé : affiché comme du texte', await p.locator('#toast img, #view img').count() === 0 && !(await p.evaluate(() => window.pirate)) && (await p.textContent('#toast')).includes('<img'));
  await tab('docs');
  await p.waitForSelector('text=absent sur ce poste');
  ok('Document de l’autre poste : « absent sur ce poste »', (await p.textContent('#view')).includes('spec-poste-A.pdf'));
  await p.locator('tr', { hasText: 'spec-poste-A.pdf' }).locator('[data-act="doc-download"]').click();
  ok('Document absent : téléchargement expliqué', await toastHas('absent sur ce poste'));
  await p.screenshot({ path: SHOT + '/04-document-absent.png', fullPage: true });

  // 10. Nom du poste modifiable : repris dans la prochaine écriture
  await tab('settings'); await p.click('#cfg-nav [data-to="pc-panel"]');
  await p.fill('[data-pc="name"]', 'Portable PO'); await blur();
  await note('PAY-14', 'bv', '8');
  await until(async () => (await remote()).file.parentRev === 'rev-a-5');
  ok('Nom du poste modifié : repris dans le fichier', (await remote()).file.device.name === 'Portable PO');

  // 11. « Restaurer une sauvegarde » accepte une copie du dossier « conflits » (tickets Jira conservés)
  const copy = (await remote()).conflicts[1];
  delete copy._name;
  fs.writeFileSync(SHOT + '/copie-conflit.json', JSON.stringify(copy));
  await tab('settings'); await p.click('#cfg-nav [data-to="pc-panel"]');
  await p.setInputFiles('#file-backup', SHOT + '/copie-conflit.json');
  await p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  await toastHas('Sauvegarde restaurée');
  s = await st();
  ok('Restauration d’une copie de synchronisation : données reprises, tickets conservés', s.discovery[0].title === 'Fiche du poste A' && s.local['PAY-13'].bv === 20 && s.order.length === 49);

  // 12. Désactivation : plus aucun appel
  await until(async () => (await remote()).file.state.local['PAY-13'].bv === 20);
  await tab('settings'); await p.click('#cfg-nav [data-to="pc-panel"]');
  await p.click('#cfg-nav [data-to="pc-panel"]'); await p.click('[data-act="pc-off"]');
  await p.waitForSelector('#pc-status', { state: 'hidden' });
  const nOff = await syncCalls();
  await note('PAY-13', 'bv', '1'); await tick(); await wait(4000);
  ok('Désactivée : plus aucun appel de synchronisation', await syncCalls() === nOff && !(await remote()).folder);

  ok('Aucune écriture vers Jira', !(await log()).some(l => l.p === '/api/jira/wsjf') && (await log()).filter(l => l.p.startsWith('/jira/')).every(l => l.m === 'GET'));
  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
