// Pilotage, livraison 1 : modèle S.metrics, réglages, lecture de l'historique Jira (cycle time).
// Jamais d'auteur ni d'assigné stocké ; Jira en lecture seule (GET uniquement).
const { chromium } = require('playwright');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  await p.goto(URL0); await p.waitForSelector('nav.tabs');

  // ---- Tâche 1 : modèle et réglages
  const m0 = await p.evaluate(() => { loadState({ version: 2 }); return { metrics: S.metrics, set: S.settings.pilotage, empty: pcEmpty() }; });
  ok('État ancien sans metrics : S.metrics vide', m0.metrics && Array.isArray(m0.metrics.items) && m0.metrics.items.length === 0 && Array.isArray(m0.metrics.decisions) && m0.metrics.decisions.length === 0 && Object.keys(m0.metrics.calc).length === 0);
  ok('Réglages par défaut du pilotage', m0.set.win === 90 && Array.isArray(m0.set.startStatuses) && m0.set.startStatuses.length === 0 && m0.set.bugRe === 'bug|anomalie|défaut|incident');
  ok('pcEmpty vrai sans metrics', m0.empty === true);

  const bad = await p.evaluate(() => {
    const big = 'x'.repeat(200);
    loadState({ version: 2,
      metrics: { items: 'non', decisions: [
        { id: 'd1', metric: 'cycle', text: 'ok', date: '2026-01-05', value: 4, review: '' },
        { id: 'd2', metric: 'disparu', text: 'pivot', date: '2026-01-06', value: null, review: '' },
        { id: 'd3', metric: 'cycle', text: '  ', date: '2026-01-07' }],
        calc: { cycle: { target: 5, threshold: 8, hidden: false }, lead: { target: 'abc', threshold: null, hidden: 'oui' } } },
      settings: { pilotage: { win: 5000, startStatuses: Array(30).fill(big), bugRe: '(' } } });
    return { m: S.metrics, set: S.settings.pilotage };
  });
  ok('metClean : items non tableau → vide', Array.isArray(bad.m.items) && bad.m.items.length === 0);
  ok('metClean : décision d’un indicateur inconnu conservée', bad.m.decisions.some(d => d.metric === 'disparu'));
  ok('metClean : décision sans texte rejetée', !bad.m.decisions.some(d => d.id === 'd3') && bad.m.decisions.every(d => d.text.trim()));
  ok('metClean : calc numérique contrôlé', bad.m.calc.cycle.target === 5 && bad.m.calc.cycle.threshold === 8 && bad.m.calc.lead.target === null && bad.m.calc.lead.hidden === false);
  ok('pilotClean : fenêtre bornée 30–365', bad.set.win === 365);
  ok('pilotClean : 20 statuts de 80 caractères au plus', bad.set.startStatuses.length === 20 && bad.set.startStatuses.every(s => s.length === 80));
  ok('pilotClean : motif invalide remplacé par le défaut', bad.set.bugRe === 'bug|anomalie|défaut|incident');

  const rt = await p.evaluate(() => {
    loadState({ version: 2 });
    S.metrics.calc.cycle = { target: 4, threshold: 7, hidden: true };
    S.metrics.decisions.push({ id: 'd9', metric: 'cycle', text: 'arrêt', date: '2026-02-02', value: 3, review: '' });
    S.settings.pilotage.win = 60;
    const part = JSON.parse(JSON.stringify(pcPart()));
    const keep = { empty: pcEmpty() };
    loadState({ version: 2, ...part });
    return { keep, calc: S.metrics.calc.cycle, dec: S.metrics.decisions.length, win: S.settings.pilotage.win, diff: pcDiff(pcPart(), { ...part, metrics: { items: [], decisions: [], calc: {} } }) };
  });
  ok('Sauvegarde puis restauration : metrics et réglages conservés', rt.calc.target === 4 && rt.calc.hidden === true && rt.dec === 1 && rt.win === 60);
  ok('pcEmpty faux avec une décision ou un réglage', rt.keep.empty === false);
  ok('pcDiff signale la différence de metrics', rt.diff.some(l => /indicateur|mesure|Pilotage/i.test(l)), rt.diff.join(' | '));

  // ---- Tâche 2 : historique d'un ticket (fonctions pures)
  const h = await p.evaluate(() => {
    loadState({ version: 2 });
    const cat = n => ({ 'À faire': 'new', 'En cours': 'indeterminate', 'En revue': 'indeterminate', 'Terminé': 'done' }[n] || 'new');
    const st = (created, from, to, who = 'Camille Secrète') => ({ created, author: { displayName: who }, items: [{ field: 'status', fromString: from, toString: to }] });
    const histories = [
      st('2026-03-10T09:00:00.000+0100', 'En cours', 'Terminé'),
      st('2026-03-02T09:15:00.000+0100', 'À faire', 'En cours'),
      { created: '2026-03-03T10:00:00.000+0100', author: { displayName: 'Camille Secrète' }, items: [{ field: 'assignee', fromString: '', toString: 'Paul Caché' }] },
      st('2026-03-06T17:00:00.000+0100', 'Terminé', 'Inconnu'),
    ];
    const hist = histFromChangelog(histories, cat);
    const many = histFromChangelog(Array.from({ length: 30 }, (_, k) => st(`2026-01-${String(k % 28 + 1).padStart(2, '0')}T08:00:00.000+0100`, 'A', 'B')), cat);
    const tk = (o) => ({ key: 'P-1', level: 0, subtask: false, cat: 'done', status: 'Terminé', created: '2026-03-01', resolved: '2026-03-10', ...o });
    S.settings.pilotage.startStatuses = [];
    const reopened = tk({ hist: [['2026-03-02', 'indeterminate', 'En cours'], ['2026-03-05', 'done', 'Terminé'], ['2026-03-06', 'indeterminate', 'En cours'], ['2026-03-10', 'done', 'Terminé']] });
    const never = tk({ hist: [['2026-03-10', 'done', 'Terminé']] });
    const fri = tk({ created: '2026-03-02', resolved: '2026-03-09', hist: [['2026-03-06', 'indeterminate', 'En cours']] });   // vendredi 6 → lundi 9
    const bad = tk({ created: '2026-03-12', resolved: '2026-03-01', hist: [['2026-03-05', 'indeterminate', 'En cours']] });
    const open = tk({ cat: 'indeterminate', resolved: '', hist: [['2026-03-05', 'indeterminate', 'En cours']] });
    S.settings.pilotage.startStatuses = ['En revue'];
    const rev = tk({ hist: [['2026-03-02', 'indeterminate', 'En cours'], ['2026-03-04', 'indeterminate', 'En revue']] });
    const revStart = cycleStart(rev);
    S.settings.pilotage.startStatuses = [];
    const t = todayS();
    return { hist, many: many.length, json: JSON.stringify(hist), reopenedStart: cycleStart(reopened), reopenedDays: cycleDays(reopened), never: cycleStart(never), neverCycle: cycleDays(never), neverLead: leadDays(never),
      fri: cycleDays(fri), friLead: leadDays(fri), bad: cycleDays(bad), badLead: leadDays(bad), open: cycleDays(open), openLead: leadDays(open), revStart,
      needs: {
        openNoHist: histNeeds(tk({ cat: 'indeterminate', resolved: '', hist: undefined })),
        statusChanged: histNeeds(tk({ cat: 'indeterminate', resolved: '', hist: [], histStatus: 'À faire', status: 'En cours' })),
        resChanged: histNeeds(tk({ hist: [], histStatus: 'Terminé', histRes: '2026-03-09' })),
        upToDate: histNeeds(tk({ resolved: t, hist: [], histStatus: 'Terminé', histRes: t })),
        wrongCat: histNeeds(tk({ cat: 'indeterminate', resolved: '', status: 'En cours', hist: [['2026-10-01', 'new', 'En cours']], histStatus: 'En cours' })),
        goodCat: histNeeds(tk({ cat: 'indeterminate', resolved: '', status: 'En cours', hist: [['2026-10-01', 'indeterminate', 'En cours']], histStatus: 'En cours' })),
        catMap: [...statusCats([{ name: 'A', statusCategory: { key: 'new' } }]).entries()].join('|') + '#' + (() => { S.issues['Z-1'] = { key: 'Z-1', status: 'In Progress', cat: 'indeterminate' }; const m = statusCats([]); delete S.issues['Z-1']; return m.get('In Progress'); })(),
        doneRecent: histNeeds(tk({ resolved: addDays(t, -30), hist: undefined })),
        doneOld: histNeeds(tk({ resolved: addDays(t, -400), hist: undefined })),
        subtask: histNeeds(tk({ subtask: true, resolved: addDays(t, -1), hist: undefined })),
        epic: histNeeds(tk({ level: 1, resolved: addDays(t, -1), hist: undefined })),
      } };
  });
  ok('histFromChangelog : trié, statuts seulement, dates AAAA-MM-JJ',
    JSON.stringify(h.hist) === JSON.stringify([['2026-03-02', 'indeterminate', 'En cours'], ['2026-03-06', 'new', 'Inconnu'], ['2026-03-10', 'done', 'Terminé']]), JSON.stringify(h.hist));
  ok('histFromChangelog : aucun auteur ni assigné', !/Camille|Secrète|Paul|Caché|assignee/.test(h.json));
  ok('histFromChangelog : 20 entrées au plus', h.many === 20);
  ok('cycleStart : première entrée en cours, ticket rouvert gardé', h.reopenedStart === '2026-03-02' && h.reopenedDays === 6);
  ok('cycleStart : statut de départ réglé', h.revStart === '2026-03-04');
  ok('Ticket jamais en cours : exclu du cycle time, compté dans le lead time', h.never === '' && h.neverCycle === null && h.neverLead === 7);
  ok('cycleDays en jours ouvrés (vendredi → lundi = 1)', h.fri === 1 && h.friLead === 5);
  ok('Dates incohérentes : jamais négatif', h.bad === null && h.badLead === null);
  ok('Ticket ouvert : ni cycle ni lead', h.open === null && h.openLead === null);
  ok('histNeeds : ticket ouvert sans historique, statut ou résolution changés', h.needs.openNoHist && h.needs.statusChanged && h.needs.resChanged);
  ok('histNeeds : ticket en cours sans entrée « en cours » relu (catégorie inconnue lors de la lecture), sinon laissé', h.needs.wrongCat && !h.needs.goodCat);
  ok('statusCats : /status complété par la catégorie du statut actuel des tickets (projet géré par l’équipe)', h.needs.catMap === 'A,new#indeterminate', h.needs.catMap);
  ok('histNeeds : à jour, ancien, sous-tâche et Epic exclus', !h.needs.upToDate && !h.needs.doneOld && !h.needs.subtask && !h.needs.epic && h.needs.doneRecent);

  // ---- Tâche 3 : lecture de l'historique par le relais
  const reqs = []; p.on('request', r => { if (/\/jira\/rest\//.test(r.url())) reqs.push({ m: r.method(), u: decodeURIComponent(r.url().replace(/\+/g, ' ')) }); });
  const sync = async () => { await p.evaluate(() => jiraSync()); await p.waitForFunction(() => !jiraBusy && S.order.length > 0 && !histBusy, null, { timeout: 15000 }); };
  const expandKeys = () => reqs.filter(r => r.u.includes('expand=changelog')).flatMap(r => (r.u.match(/key in \(([^)]*)\)/) || [, ''])[1].split(',')).filter(Boolean);
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY');
  await sync();
  const a = await p.evaluate(() => ({ h102: S.issues['PAY-102'].hist, h100: S.issues['PAY-100'].hist, h101: S.issues['PAY-101'].hist, newH: S.issues['PAY-200'].hist, epic: S.issues['PAY-1'].hist,
    sub: S.issues['PAY-300'].hist, c102: cycleDays(S.issues['PAY-102']), st: S.issues['PAY-102'].histStatus, json: JSON.stringify(S) }));
  ok('Historique lu : états et catégories d’un ticket terminé', a.h102 && a.h102.length === 2 && a.h102[0][1] === 'indeterminate' && a.h102[1][1] === 'done' && a.h102[1][2] === 'Terminé' && a.c102 !== null, JSON.stringify(a.h102));
  ok('Historique tronqué : relu par le repli paginé', a.h100 && a.h100.length === 2 && reqs.some(r => /\/rest\/api\/3\/issue\/PAY-100\/changelog/.test(r.u)));
  ok('Lecture en échec : ticket sans historique, synchronisation menée à terme', a.h101 === undefined && await p.evaluate(() => !!S.lastSync && S.order.length > 10));
  ok('Échec signalé par un message', (await p.textContent('#toast')).includes('1 ticket sans historique lisible'), await p.textContent('#toast'));
  ok('Tickets non démarrés, Epics et sous-tâches non lus', a.newH === undefined && a.epic === undefined && a.sub === undefined);
  ok('histStatus mémorisé', a.st === 'Terminé');
  ok('Aucun auteur ni assigné dans S', !/Camille|Secrète|abc123|Paul|Caché/.test(a.json));
  ok('Lecture seule : tout est en GET', reqs.length > 0 && reqs.every(r => r.m === 'GET') && !(await readLog()).some(l => l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint'));
  ok('Aucun champ assignee demandé', !reqs.some(r => /assignee/i.test(r.u)));
  // Relecture : seulement ce qui manque ; un statut changé relance la lecture du ticket
  reqs.length = 0; await sync();
  const k2 = expandKeys();
  ok('Relecture : seul le ticket resté sans historique est relu', k2.length === 1 && k2[0] === 'PAY-101', k2.join(','));
  await p.evaluate(() => { S.issues['PAY-102'].histStatus = 'À faire'; jiraDirty = true; });
  reqs.length = 0; await sync();
  ok('Statut changé : le ticket est relu', expandKeys().includes('PAY-102'), expandKeys().join(','));

  // ---- Correctifs de la relecture finale
  // Le backlog lu est enregistré avant la lecture de l'historique (fermer l'onglet pendant celle-ci ne perd rien)
  let gate; const hold = new Promise(r => { gate = r; });
  await p.route(u => u.pathname.endsWith('/jira/rest/api/3/status'), async route => { await hold; route.continue(); });
  await p.evaluate(() => { S.issues['PAY-102'].histStatus = 'ancien'; });
  const running = p.evaluate(() => jiraSync());
  await p.waitForFunction(() => !!histBusy, null, { timeout: 15000 });
  const mid = await p.evaluate(() => ({ dirty: jiraDirty, busy: !!jiraBusy, n: S.order.length }));
  ok('Backlog enregistré avant la lecture de l’historique', mid.dirty === false && mid.n > 10, JSON.stringify(mid));
  gate(); await running; await p.unroute(u => true).catch(() => {});
  await p.waitForFunction(() => !jiraBusy && !histBusy);
  // Un lot de recherche en échec : ses tickets sont comptés, la synchronisation se termine, pas d'erreur générale
  await p.evaluate(() => { S.issues['PAY-102'].histStatus = 'ancien'; document.querySelector('#toast').innerHTML = ''; });
  await p.route(u => u.pathname.endsWith('/search/jql') && u.search.includes('expand'), route => route.fulfill({ status: 500, contentType: 'application/json', body: '{"errorMessages":["panne"]}' }));
  await sync();
  const tt = await p.textContent('#toast');
  ok('Lot de recherche en échec : tickets comptés « sans historique lisible », pas d’erreur générale', /tickets sans historique lisible/.test(tt) && !/Historique des statuts non lu/.test(tt), tt);
  // Lecture automatique : pas de message répété pour des tickets qui restent illisibles
  await p.evaluate(() => { document.querySelector('#toast').innerHTML = ''; });
  await p.evaluate(() => jiraSync(true)); await p.waitForFunction(() => !jiraBusy && !histBusy);
  ok('Lecture automatique : aucun message d’historique illisible', !/sans historique lisible/.test(await p.textContent('#toast')));
  await p.unroute(() => true).catch(() => {});

  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
