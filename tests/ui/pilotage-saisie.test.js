// Pilotage, étape 2 : indicateurs saisis (modèle, relevés, création, CSV, comparaison d'Epics, impact des Epics livrées).
// Rien vers Jira ni l'IA ; mesures collectives ; la date du jour est figée par le faux serveur (mercredi 2026-11-04).
const { chromium } = require('playwright');
const ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  await p.goto(URL0); await p.waitForSelector('nav.tabs');
  const world = fn => p.evaluate(fn);
  const seg = id => p.evaluate(x => metSegSet(x), id);   // segment du Pilotage affiché
  const menuClick = async (card, act) => { await p.click(card + ' .met-more > summary'); await p.click(card + ' .met-menu [data-act="' + act + '"]'); };   // action du menu « ⋯ » d'une carte

  // ---- Tâche 1 : modèle des indicateurs saisis
  const m1 = await world(() => {
    loadState({ version: 2, metrics: { items: [
      { id: 'a', name: '  Adoption  ', persp: 'value', unit: '%', dir: 'up', question: 'Q', target: 60, threshold: 30, scope: { type: 'product', key: '' }, impact: true,
        readings: [{ date: '2026-10-05', value: 40, note: 'n' }, { date: '2026-09-05', value: '35,5', note: '' }, { date: '2026-10-05', value: 45, note: 'remplace' }, { date: 'xx', value: 1 }, { date: '2026-10-06', value: 'abc' }, { date: '2026-10-07', value: 50, note: 'y'.repeat(400) }],
        archived: true, created: '2026-09-01' },
      { id: 'b', name: 'Incidents', persp: 'nimporte', unit: 'u'.repeat(50), dir: 'sideways', scope: { type: 'epic', key: 'PAY-1' }, impact: true, readings: 'non' },
      { id: 'c', name: '', persp: 'tech' }, { id: 'a', name: 'Doublon', persp: 'tech' }, 'x', null,
      { id: 'd', name: 'Release', persp: 'predict', scope: { type: 'planete', key: 'z' }, impact: true }],
      decisions: [], calc: {} } });
    return S.metrics.items;
  });
  const [ia, ib, id] = m1;
  ok('metClean : indicateurs sans nom, doublons et formes invalides écartés', m1.length === 3 && ia.id === 'a' && ib.id === 'b' && id.id === 'd', JSON.stringify(m1.map(x => x.id)));
  ok('metClean : nom nettoyé, cible et seuil numériques, archivé conservé', ia.name === 'Adoption' && ia.target === 60 && ia.threshold === 30 && ia.archived === true && ia.created === '2026-09-01');
  ok('metClean : relevés triés par date, un par jour (le dernier gagne), valeur décimale à virgule, invalides écartés, note limitée à 300',
    JSON.stringify(ia.readings.map(r => [r.date, r.value])) === '[["2026-09-05",35.5],["2026-10-05",45],["2026-10-07",50]]' && ia.readings[1].note === 'remplace' && ia.readings[2].note.length === 300, JSON.stringify(ia.readings));
  ok('metClean : perspective, sens, unité et relevés par défaut', ib.persp === 'value' && ib.dir === 'up' && ib.unit.length === 20 && Array.isArray(ib.readings) && ib.readings.length === 0);
  ok('metClean : impact seulement pour une Epic ; portée inconnue ramenée au produit', ia.impact === false && ib.impact === true && ib.scope.key === 'PAY-1' && id.scope.type === 'product' && id.impact === false);
  const m2 = await world(() => { loadState({ version: 2, metrics: { items: Array.from({ length: 130 }, (_, k) => ({ id: 'i' + k, name: 'N' + k, persp: 'tech' })), decisions: [], calc: {} } }); return S.metrics.items.length; });
  ok('metClean : 100 indicateurs au plus', m2 === 100);
  const m3 = await world(() => { loadState({ version: 2, metrics: { items: [{ id: 'e1', name: 'A', persp: 'value', scope: { type: 'epic', key: 'E-1' }, impact: true }, { id: 'e2', name: 'B', persp: 'value', scope: { type: 'epic', key: 'E-1' }, impact: true }], decisions: [], calc: {} } }); return S.metrics.items.map(x => x.impact); });
  ok('metClean : un seul indicateur d’impact par Epic', JSON.stringify(m3) === '[true,false]', JSON.stringify(m3));
  const rt = await world(() => { const part = JSON.parse(JSON.stringify(pcPart())); loadState({ version: 2, ...part }); return JSON.stringify(S.metrics.items.map(x => x.id)); });
  ok('Sauvegarde puis restauration des indicateurs', rt === '["e1","e2"]');

  // ---- Tâche 2 : cartes et relevés
  await world(() => {
    loadState({ version: 2 });
    S.issues['E-1'] = { key: 'E-1', summary: 'Payer avec son mobile', type: 'Epic', level: 1, subtask: false, cat: 'indeterminate', status: 'En cours', parent: '', created: '2026-09-01' }; S.order.push('E-1');
    const it = (o) => ({ name: 'X', persp: 'value', unit: '', dir: 'up', question: '', target: null, threshold: null, scope: { type: 'product', key: '' }, impact: false, readings: [], archived: false, created: '2026-09-01', ...o });
    S.metrics.items = [
      it({ id: 'ad', name: 'Adoption', unit: '%', question: 'Les clients utilisent-ils la fonction ?', target: 60, threshold: 30, readings: [{ date: '2026-09-05', value: 35, note: '' }, { date: '2026-10-05', value: 40, note: 'sondage' }, { date: '2026-10-20', value: 45, note: '' }] }),
      it({ id: 'nr', name: 'Satisfaction', persp: 'value', unit: '/10' }),
      it({ id: 'ep', name: 'Paiements mobiles', persp: 'value', scope: { type: 'epic', key: 'E-1' } }),
      it({ id: 'ab', name: 'Autre Epic', persp: 'tech', dir: 'down', scope: { type: 'epic', key: 'PAY-999' } }),
      it({ id: 'xs', name: '<img src=x onerror="window.__xss2=1">', persp: 'tech', note: '' }),
    ];
    go('pilot');
  });
  await seg('value');
  const c1 =(await p.textContent('#met-ad')).replace(/\s+/g, ' ');
  ok('Carte saisie : dernier relevé, date, nombre de relevés, question', /45 %/.test(c1) && /20\/10\/2026/.test(c1) && /3 relevés/.test(c1) && /Les clients utilisent-ils/.test(c1), c1);
  ok('Carte saisie : état d’après la cible et le seuil, tendance', /À surveiller/.test(c1) && await p.locator('#met-ad svg.met-spark').count() === 1 && /Cible ≥ 60 %/.test(c1));
  ok('Carte sans relevé : « Aucun relevé », jamais « Données insuffisantes »', /Aucun relevé/.test(await p.textContent('#met-nr')) && !/Données insuffisantes/.test(await p.textContent('#met-nr')));
  const inValue = await p.locator('.met-zone[data-persp="value"] #met-ad').count() === 1, epTxt = await p.textContent('#met-ep');
  await seg('tech');
  ok('Portée Epic : titre de l’Epic ; Epic absente du backlog lu signalée', /Payer avec son mobile/.test(epTxt) && /absente du backlog lu/.test(await p.textContent('#met-ab')));
  ok('Nom saisi échappé', await world(() => window.__xss2 === undefined) && (await p.innerHTML('#pilot')).includes('&lt;img'));
  ok('Les indicateurs saisis sont dans leur zone (valeur, technique)', inValue && await p.locator('.met-zone[data-persp="tech"] #met-ab').count() === 1);
  await seg('value');
  // Relever
  await p.click('#met-ad [data-act="met-read"]');
  await p.fill('#mr-d-ad', '2026-11-03'); await p.fill('#mr-v-ad', '52,5'); await p.fill('#mr-n-ad', 'après la campagne');
  await p.click('#met-ad [data-act="met-read-save"]');
  const r1 = await world(() => S.metrics.items[0].readings);
  ok('Relever : enregistré, trié, valeur à virgule', r1.length === 4 && r1[3].date === '2026-11-03' && r1[3].value === 52.5 && r1[3].note === 'après la campagne');
  ok('Relever : la carte montre le nouveau relevé', /52,5 %/.test(await p.textContent('#met-ad')) && /4 relevés/.test(await p.textContent('#met-ad')));
  await p.click('#met-ad [data-act="met-read"]'); await p.fill('#mr-d-ad', '2026-11-03'); await p.fill('#mr-v-ad', '55');
  await p.click('#met-ad [data-act="met-read-save"]');
  ok('Relever le même jour : remplace, ne double pas', await world(() => S.metrics.items[0].readings.length === 4 && S.metrics.items[0].readings[3].value === 55) && /remplacé/.test(await p.textContent('#toast')));
  await p.click('#met-ad [data-act="met-read"]'); await p.fill('#mr-d-ad', '2026-12-25'); await p.fill('#mr-v-ad', '60');
  await p.click('#met-ad [data-act="met-read-save"]');
  ok('Relever : date future refusée', await world(() => S.metrics.items[0].readings.length === 4) && /future|invalide/i.test(await p.textContent('#toast')));
  await p.fill('#mr-d-ad', '2026-11-04'); await p.fill('#mr-v-ad', 'abc');
  await p.click('#met-ad [data-act="met-read-save"]');
  ok('Relever : valeur non numérique refusée', await world(() => S.metrics.items[0].readings.length === 4) && /nombre/i.test(await p.textContent('#toast')));
  await p.click('#met-ad [data-act="met-cancel"]');
  // Supprimer un relevé
  await p.click('#met-ad .met-readings summary'); 
  await world(() => { document.querySelector('#toast').innerHTML = ''; });   // les messages d'erreur restent affichés et couvriraient le bouton
  await p.click('#met-ad [data-act="met-read-del"][data-date="2026-09-05"]');
  await p.click('#modal-root .btn.primary');
  ok('Supprimer un relevé : après confirmation', await world(() => S.metrics.items[0].readings.length === 3 && !S.metrics.items[0].readings.some(r => r.date === '2026-09-05')));
  ok('Aucun appel Jira ni IA', !(await readLog()).some(l => l.p.startsWith('/jira/') || l.p.startsWith('/api/invest')));

  // ---- Tâche 3 : création, modification, archivage, suppression
  await world(() => { S.metrics.items = []; go('pilot'); });
  await p.click('[data-act="met-new"]');
  ok('Catalogue de modèles : adoption, NPS, incidents, moral de l’équipe… et indicateur libre', await world(() => { const o = [...document.querySelectorAll('#mi-model option')].map(x => x.textContent); return ['Adoption', 'Satisfaction (NPS)', 'Incidents', 'Disponibilité', 'Moral de l’équipe', 'Absences', 'Indicateur libre'].every(t => o.some(x => x.includes(t))); }));
  await p.selectOption('#mi-model', 'nps');
  const pre = await world(() => ({ name: $('#mi-name').value, persp: $('#mi-persp').value, unit: $('#mi-unit').value, dir: $('#mi-dir').value, q: $('#mi-question').value }));
  ok('Un modèle pré-remplit nom, zone, unité, sens et question', pre.name === 'Satisfaction (NPS)' && pre.persp === 'value' && pre.unit === 'pts' && pre.dir === 'up' && pre.q.length > 10, JSON.stringify(pre));
  await p.fill('#mi-name', ''); await p.click('#modal-root .btn.primary');
  ok('Nom obligatoire : la fenêtre reste ouverte avec un message', await p.locator('#modal-root #mi-name').count() === 1 && /nom/i.test(await p.textContent('#toast')));
  await p.fill('#mi-name', 'NPS clients'); await p.fill('#mi-target', '30'); await p.fill('#mi-threshold', '50');
  await p.click('#modal-root .btn.primary');
  ok('Cible moins bonne que le seuil refusée', await p.locator('#modal-root #mi-name').count() === 1 && /meilleure/.test(await p.textContent('#toast')));
  await p.fill('#mi-threshold', '10'); await p.click('#modal-root .btn.primary');
  const n1 = await world(() => S.metrics.items.map(x => ({ name: x.name, persp: x.persp, t: x.target, h: x.threshold, scope: x.scope.type, created: x.created })));
  ok('Création : indicateur enregistré, carte dans sa zone', n1.length === 1 && n1[0].name === 'NPS clients' && n1[0].t === 30 && n1[0].h === 10 && n1[0].scope === 'product' && n1[0].created === '2026-11-04' && await p.locator('.met-zone[data-persp="value"] .met-card.manual').count() === 1, JSON.stringify(n1));
  await world(() => { document.querySelector('#toast').innerHTML = ''; });
  await p.click('[data-act="met-new"]'); await p.fill('#mi-name', 'nps clients'); await p.click('#modal-root .btn.primary');
  ok('Nom déjà pris refusé (sans tenir compte de la casse)', await world(() => S.metrics.items.length === 1) && /existe déjà/.test(await p.textContent('#toast')));
  await p.click('#modal-root .btn:not(.primary)');
  // Portée Epic et indicateur d'impact (un seul par Epic)
  await world(() => { S.issues['E-1'] = { key: 'E-1', summary: 'Payer avec son mobile', type: 'Epic', level: 1, subtask: false, cat: 'indeterminate', status: 'En cours', parent: '', created: '2026-09-01' }; S.order.push('E-1'); go('pilot'); });
  const mk = async (name, scope, key, impact) => {
    await world(() => { document.querySelector('#toast').innerHTML = ''; });
    await p.click('[data-act="met-new"]'); await p.fill('#mi-name', name); await p.selectOption('#mi-scope', scope);
    if (key) await p.selectOption('#mi-key', key);
    if (impact !== undefined) { if (impact) await p.check('#mi-impact'); }
    await p.click('#modal-root .btn.primary');
  };
  await mk('Adoption du paiement mobile', 'epic', 'E-1', true);
  await mk('Usage du paiement mobile', 'epic', 'E-1', true);
  const imp = await world(() => S.metrics.items.filter(x => x.scope.key === 'E-1').map(x => [x.name, x.impact]));
  ok('Portée Epic : options issues du backlog lu, un seul indicateur d’impact par Epic (le dernier désigné)', JSON.stringify(imp) === '[["Adoption du paiement mobile",false],["Usage du paiement mobile",true]]', JSON.stringify(imp));
  await world(() => { S.slices = [{ id: 'r1', name: 'MVP', date: '', delivered: '' }]; go('pilot'); });
  await mk('Incidents du MVP', 'release', 'r1');
  ok('Portée release : enregistrée, nom de la release affiché', await world(() => S.metrics.items.some(x => x.scope.type === 'release' && x.scope.key === 'r1')) && /Release MVP/.test(await p.textContent('#pilot')));
  await world(() => { document.querySelector('#toast').innerHTML = ''; });
  await p.click('[data-act="met-new"]'); await p.fill('#mi-name', 'Sans Epic'); await p.selectOption('#mi-scope', 'epic'); await p.selectOption('#mi-key', '');
  await p.click('#modal-root .btn.primary');
  ok('Portée Epic sans Epic choisie refusée', await world(() => !S.metrics.items.some(x => x.name === 'Sans Epic')) && /Epic|portée/i.test(await p.textContent('#toast')));
  await p.click('#modal-root .btn:not(.primary)');
  // Modifier : les relevés sont conservés
  await world(() => { const it = S.metrics.items.find(x => x.name === 'NPS clients'); it.readings = [{ date: '2026-10-01', value: 12, note: '' }]; go('pilot'); });
  const id0 = await world(() => S.metrics.items.find(x => x.name === 'NPS clients').id);
  await menuClick(`#met-${id0}`, 'met-edit-item');
  ok('Modifier : le formulaire reprend les valeurs', await world(() => $('#mi-name').value === 'NPS clients' && $('#mi-threshold').value === '10'));
  await p.fill('#mi-threshold', '5'); await p.click('#modal-root .btn.primary');
  ok('Modifier : changement enregistré, relevés conservés', await world(() => { const it = S.metrics.items.find(x => x.name === 'NPS clients'); return it.threshold === 5 && it.readings.length === 1; }));
  // Archiver / rétablir
  await menuClick(`#met-${id0}`, 'met-arch');
  ok('Archiver : la carte disparaît, la liste des archivés propose de la rétablir', await p.locator(`#met-${id0}`).count() === 0 && /1 indicateur archivé/.test(await p.textContent('#pilot')));
  await p.click(`#pilot [data-act="met-unarch"][data-id="${id0}"]`);
  ok('Rétablir : la carte revient', await p.locator(`#met-${id0}`).count() === 1 && await world(() => S.metrics.items.find(x => x.name === 'NPS clients').archived === false));
  // Supprimer
  await menuClick(`#met-${id0}`, 'met-edit-item'); await p.click('#modal-root .btn.danger');
  await p.click('#modal-root >> text=Confirmer');
  ok('Supprimer : après confirmation', await world(() => !S.metrics.items.some(x => x.name === 'NPS clients')));

  // ---- Tâche 4 : import et export CSV
  await world(() => {
    const it = (o) => ({ name: 'X', persp: 'value', unit: '', dir: 'up', question: '', target: null, threshold: null, scope: { type: 'product', key: '' }, impact: false, readings: [], archived: false, created: '2026-09-01', ...o });
    S.metrics.items = [it({ id: 'ad', name: 'Adoption', unit: '%', readings: [{ date: '2026-10-05', value: 40, note: '' }, { date: '2026-10-20', value: 45, note: '' }] }), it({ id: 'in', name: 'Incidents', persp: 'tech', dir: 'down' }), it({ id: 'vi', name: 'Vieux', archived: true })];
    go('pilot');
  });
  const csv = '﻿indicateur;date;valeur;note\r\nAdoption;2026-11-03;52,5;campagne\r\nadoption;04/11/2026;"55";"note; avec point-virgule"\r\nIncidents;2026-11-01;3;\r\nInconnu <b>;2026-11-01;1;\r\nAdoption;2026-12-25;60;\r\nAdoption;2026-11-02;abc;\r\nAdoption;31/02/2026;5;\r\nIncidents;2026-10-01;2;\r\nAdoption;2026-10-05;41;\r\n';
  const plan = await p.evaluate(t => { const r = metCsvPlan(t); return { add: r.add.map(x => [x.id, x.date, x.value, x.note, x.replace]), skipped: r.skipped.map(x => x.reason) }; }, csv);
  ok('CSV : BOM, fins de ligne Windows, guillemets, dates JJ/MM/AAAA, virgule décimale, nom sans tenir compte de la casse',
    plan.add.length === 5 && JSON.stringify(plan.add.find(x => x[1] === '2026-11-04')) === '["ad","2026-11-04",55,"note; avec point-virgule",false]' && plan.add.find(x => x[1] === '2026-11-03')[2] === 52.5, JSON.stringify(plan.add));
  ok('CSV : relevé d’une date déjà relevée marqué « remplacé »', JSON.stringify(plan.add.find(x => x[1] === '2026-10-05')) === '["ad","2026-10-05",41,"",true]');
  ok('CSV : lignes ignorées avec la raison (inconnu, futur, valeur, date)', plan.skipped.length === 4 && plan.skipped.some(r => /inconnu/.test(r)) && plan.skipped.some(r => /futur/.test(r)) && plan.skipped.some(r => /valeur/.test(r)) && plan.skipped.some(r => /date/.test(r)), JSON.stringify(plan.skipped));
  const comma = await p.evaluate(() => { const r = metCsvPlan('indicateur,date,valeur,note\nIncidents,2026-11-02,"4,5","a, b"\nIncidents;x'); return { add: r.add.map(x => [x.value, x.note]), n: r.skipped.length }; });
  ok('CSV : séparateur virgule détecté, ligne incomplète ignorée', JSON.stringify(comma.add) === '[[4.5,"a, b"]]' && comma.n === 1, JSON.stringify(comma));
  ok('CSV vide ou sans en-tête exploitable : aucun relevé', await p.evaluate(() => metCsvPlan('').add.length === 0 && metCsvPlan('n\'importe quoi').add.length === 0));
  // Import par l'interface : aperçu puis confirmation
  await p.setInputFiles('#file-met', { name: 'releves.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
  await p.waitForSelector('#modal-root .modal');
  const prev = (await p.textContent('#modal-root .modal')).replace(/\s+/g, ' ');
  ok('Aperçu : relevés ajoutés, remplacés et lignes ignorées, nom inconnu échappé', /4 relevés ajoutés/.test(prev) && /1 relevé remplacé/.test(prev) && /4 lignes ignorées/.test(prev) && (await p.innerHTML('#modal-root .modal')).includes('&lt;b&gt;'), prev);
  ok('Aperçu : rien n’est écrit avant la confirmation', await world(() => S.metrics.items[0].readings.length === 2));
  await p.click('#modal-root .btn.primary');
  const after = await world(() => ({ ad: S.metrics.items[0].readings.map(r => [r.date, r.value]), inc: S.metrics.items[1].readings.length, n: S.metrics.items.length }));
  ok('Import confirmé : relevés ajoutés et remplacés, aucun indicateur créé', JSON.stringify(after.ad) === '[["2026-10-05",41],["2026-10-20",45],["2026-11-03",52.5],["2026-11-04",55]]' && after.inc === 2 && after.n === 3, JSON.stringify(after));
  await p.setInputFiles('#file-met', { name: 'vide.csv', mimeType: 'text/csv', buffer: Buffer.from('indicateur;date;valeur\nZzz;2026-11-01;1\n', 'utf8') });
  await p.waitForSelector('#modal-root .modal');
  ok('Aperçu sans relevé valide : pas de bouton Importer', await p.locator('#modal-root .btn.primary').count() === 0);
  await p.click('#modal-root .btn');
  // Export puis réimport identique
  await seg('tools');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="met-csv-export"]')]);
  const exp = require('fs').readFileSync(await dl.path(), 'utf8');
  ok('Export : en-tête, séparateur ;, virgule décimale, notes entre guillemets si besoin', exp.startsWith('﻿indicateur;date;valeur;note') && /Adoption;2026-11-03;52,5;/.test(exp) && /^Incidents;2026-10-01;2;$/m.test(exp.replace(/\r/g, '')), exp.slice(0, 200));
  const before = await world(() => JSON.stringify(S.metrics.items.map(x => x.readings)));
  await p.setInputFiles('#file-met', { name: 'r.csv', mimeType: 'text/csv', buffer: Buffer.from(exp, 'utf8') });
  await p.waitForSelector('#modal-root .modal'); await p.click('#modal-root .btn.primary');
  ok('Export puis réimport : mêmes relevés', await world(() => JSON.stringify(S.metrics.items.map(x => x.readings))) === before);
  ok('Aucun appel Jira ni IA', !(await readLog()).some(l => l.p.startsWith('/jira/') || l.p.startsWith('/api/invest')));

  // ---- Tâche 5 : comparaison de deux Epics et impact des Epics livrées
  await world(() => {
    loadState({ version: 2 });
    const mk = (key, o) => { S.issues[key] = { key, summary: key, type: 'Story', level: 0, subtask: false, cat: 'new', status: 'À faire', parent: '', created: '2026-10-01', resolved: '', ...o }; S.order.push(key); };
    mk('E-1', { type: 'Epic', level: 1, summary: 'Payer avec son mobile', cat: 'done', status: 'Terminé' });
    mk('E-2', { type: 'Epic', level: 1, summary: '<img src=x onerror="window.__xss3=1">', cat: 'indeterminate', status: 'En cours' });
    mk('E-3', { type: 'Epic', level: 1, summary: 'Gérer ses litiges', cat: 'done', status: 'Terminé' });
    [['2026-10-01', '2026-10-05', '2026-10-09'], ['2026-10-05', '2026-10-06', '2026-10-08'], ['2026-10-12', '2026-10-12', '2026-10-16'], ['2026-10-12', '2026-10-13', '2026-10-14']].forEach(([c, st, r], k) =>
      mk('S-' + k, { parent: 'E-1', cat: 'done', status: 'Terminé', sp: 3, created: c, resolved: r, hist: [[st, 'indeterminate', 'En cours'], [r, 'done', 'Terminé']] }));
    mk('S-4', { parent: 'E-1', sp: 5 });
    mk('S-5', { parent: 'E-2', cat: 'done', status: 'Terminé', sp: 2, created: '2026-10-01', resolved: '2026-10-05', hist: [['2026-10-02', 'indeterminate', 'En cours']] });
    mk('S-6', { parent: 'E-2' });
    S.local['E-1'] = { bv: 8, tc: 3, rr: 2, jd: 5 }; S.local['E-2'] = { bv: 5, tc: 1, rr: 1, jd: 7 };
    const it = (o) => ({ persp: 'value', unit: '', dir: 'up', question: '', target: null, threshold: null, readings: [], archived: false, created: '2026-09-01', impact: false, ...o });
    S.metrics.items = [it({ id: 'ad', name: 'Adoption', unit: '%', target: 60, threshold: 30, scope: { type: 'epic', key: 'E-1' }, impact: true, readings: [{ date: '2026-10-20', value: 45, note: '' }] }),
      it({ id: 'sa', name: 'Satisfaction', unit: '/5', scope: { type: 'epic', key: 'E-1' }, readings: [{ date: '2026-10-21', value: 4, note: '' }] })];
    invalidateModel(); go('pilot');
  });
  await seg('tools');   // comparaison et Epics livrées : segment « Outils »
  ok('Comparaison : sans choix, une invitation', /Choisissez deux Epics/.test(await p.textContent('#met-compare')));
  await p.selectOption('#met-cmp-a', 'E-1'); await p.selectOption('#met-cmp-b', 'E-1');
  ok('Même Epic deux fois : message, pas de tableau', /deux Epics différentes/.test(await p.textContent('#met-compare')) && await p.locator('#met-compare table').count() === 0);
  await p.selectOption('#met-cmp-b', 'E-2');
  const cmp = (await p.textContent('#met-compare')).replace(/\s+/g, ' ');
  const sc = await world(() => [scoreText('E-1'), scoreText('E-2')]);
  ok('Comparaison : WSJF prévu des deux Epics', cmp.includes(sc[0]) && cmp.includes(sc[1]) && sc[0] !== '', cmp.slice(0, 300));
  ok('Comparaison : avancement en tickets et points', /4 \/ 5 tickets/.test(cmp) && /12 \/ 17 pts/.test(cmp) && /1 \/ 2 tickets/.test(cmp), cmp);
  ok('Comparaison : lead time et cycle time du périmètre, « Données insuffisantes » sous 3 tickets', /3 j/.test(cmp) && /2 j/.test(cmp) && /Données insuffisantes/.test(cmp), cmp);
  ok('Comparaison : indicateurs rattachés avec valeur et état, indicateur d’impact repéré', /Adoption : 45 %/.test(cmp) && /À surveiller/.test(cmp) && /Satisfaction : 4\/5/.test(cmp) && /impact/.test(cmp) && /Aucun indicateur rattaché/.test(cmp), cmp);
  ok('Comparaison : titre d’Epic échappé', await world(() => window.__xss3 === undefined) && (await p.innerHTML('#met-compare')).includes('&lt;img'));
  // Epics livrées : WSJF prévu et impact constaté
  const del = (await p.textContent('#met-impact')).replace(/\s+/g, ' ');
  ok('Epics livrées : priorité prévue (WSJF), dernier relevé de l’indicateur d’impact face à sa cible', /Payer avec son mobile/.test(del) && /Priorité prévue \(WSJF\)/.test(del) && /Résultat mesuré/.test(del) && /45 %/.test(del) && /À surveiller/.test(del) && /cible ≥ 60 %/.test(del) && /20\/10\/2026/.test(del), del);
  ok('Epic livrée sans indicateur d’impact : repliée sous « Sans indicateur d’impact (1) » ; Epic non livrée absente', /Sans indicateur d’impact \(1\)/.test(del) && /Gérer ses litiges/.test(del) && !/E-2/.test(del) && await p.locator('#met-impact table th[scope="row"]').count() === 1);
  ok('Une seule Epic livrée notée : pas de rang, lecture « Pas de lecture » avec la raison', !/sur 1\)/.test(del) && /Pas de lecture/.test(del) && /Il faut 3 Epics livrées notées/.test(del), del);
  ok('Résumé factuel des impacts mesurés', /Sur 2 Epics livrées, 1 a un impact mesuré : 1 sans verdict\./.test(del), del);
  const noDone = await world(() => { S.issues['E-1'].cat = 'new'; S.issues['E-3'].cat = 'new'; invalidateModel(); go('pilot'); return document.querySelector('#met-impact').textContent; });
  ok('Aucune Epic livrée : état vide explicite', /Aucune Epic ou Feature livrée/.test(noDone));

  // ---- Correctifs de la relecture finale
  await world(() => { loadState({ version: 2 }); S.slices = [{ id: 'r1', name: 'MVP', date: '', delivered: '' }]; go('pilot'); });
  await p.click('[data-act="met-new"]');
  await p.selectOption('#mi-scope', 'product');
  ok('Case « indicateur d’impact » masquée hors portée Epic', !(await p.locator('#mi-impactrow').isVisible()));
  await p.selectOption('#mi-scope', 'release');
  ok('Case « indicateur d’impact » masquée pour une release', !(await p.locator('#mi-impactrow').isVisible()));
  await p.selectOption('#mi-scope', 'epic');
  ok('Case « indicateur d’impact » visible pour une Epic', await p.locator('#mi-impactrow').isVisible());
  await p.fill('#mi-name', 'Cible folle'); await p.fill('#mi-target', 'Infinity'); await p.selectOption('#mi-scope', 'product');
  await p.click('#modal-root .btn.primary');
  ok('Cible « Infinity » refusée', await world(() => !S.metrics.items.some(x => x.name === 'Cible folle')) && /nombres/.test(await p.textContent('#toast')));
  await p.click('#modal-root .btn:not(.primary)');
  // Limite de 1 000 relevés : jamais d'abandon silencieux
  await world(() => {
    const it = (o) => ({ persp: 'tech', unit: '', dir: 'up', question: '', target: null, threshold: null, scope: { type: 'product', key: '' }, impact: false, archived: false, created: '2026-09-01', ...o });
    const days = Array.from({ length: 1000 }, (_, k) => new Date(Date.UTC(2023, 0, 1 + k)).toISOString().slice(0, 10));
    S.metrics.items = [it({ id: 'full', name: 'Disponibilité', readings: days.map(d => ({ date: d, value: 99, note: '' })) }), it({ id: 'dup1', name: 'Dispo', readings: [] })];
    document.querySelector('#toast').innerHTML = ''; go('pilot');
  });
  await seg('tech');
  await p.click('#met-full [data-act="met-read"]'); await p.fill('#mr-d-full', '2026-11-04'); await p.fill('#mr-v-full', '98');
  await p.click('#met-full [data-act="met-read-save"]');
  ok('1 000 relevés : un nouveau relevé est refusé avec un message, rien n’est perdu', await world(() => S.metrics.items[0].readings.length === 1000 && S.metrics.items[0].readings[0].date === '2023-01-01') && /1\s000/.test(await p.textContent('#toast')));
  const lim = await p.evaluate(() => { const r = metCsvPlan('indicateur;date;valeur\nDisponibilité;2026-11-04;98\nDisponibilité;2023-01-01;97\nDispo;2026-11-04;1'); return { add: r.add.map(x => [x.name, x.date]), sk: r.skipped.map(x => x.reason) }; });
  ok('CSV : un indicateur qui dépasserait 1 000 relevés est écarté avec la raison ; un relevé remplacé ne compte pas en plus', JSON.stringify(lim.add) === '[["Dispo","2026-11-04"]]' && lim.sk.some(x => /1\s000/.test(x)), JSON.stringify(lim));
  const lim2 = await p.evaluate(() => metCsvPlan('indicateur;date;valeur\nDisponibilité;2023-01-01;97').add.length);
  ok('CSV : remplacer un relevé existant reste possible à 1 000', lim2 === 1);
  // CSV enregistré par Excel en Windows-1252
  await world(() => { S.metrics.items = [{ id: 'rt', name: 'Rétention', persp: 'value', unit: '%', dir: 'up', question: '', target: null, threshold: null, scope: { type: 'product', key: '' }, impact: false, readings: [], archived: false, created: '2026-09-01' }]; go('pilot'); });
  await p.setInputFiles('#file-met', { name: 'excel.csv', mimeType: 'text/csv', buffer: Buffer.from('indicateur;date;valeur;note\r\nRétention;01/11/2026;41,5;après la campagne\r\n', 'latin1') });
  await p.waitForSelector('#modal-root .modal'); await p.click('#modal-root .btn.primary');
  ok('CSV en Windows-1252 (Excel) : accents lus correctement', await world(() => S.metrics.items[0].readings.length === 1 && S.metrics.items[0].readings[0].note === 'après la campagne' && S.metrics.items[0].readings[0].value === 41.5));
  // Guillemet jamais fermé : la fin du fichier n'est pas avalée en silence
  const uq = await p.evaluate(() => { const r = metCsvPlan('indicateur;date;valeur;note\nRétention;2026-11-01;3;"Lancement\nRétention;2026-11-02;4;'); return { add: r.add.length, sk: r.skipped.map(x => x.reason) }; });
  ok('CSV : guillemet non fermé signalé, ligne concernée ignorée', uq.add === 0 && uq.sk.some(x => /guillemet/.test(x)), JSON.stringify(uq));
  // Noms uniques au chargement, release supprimée modifiable
  const dn = await world(() => { loadState({ version: 2, metrics: { items: [{ id: 'a', name: 'Adoption', persp: 'value' }, { id: 'b', name: 'adoption ', persp: 'tech' }, { id: 'c', name: 'Usage', persp: 'value', scope: { type: 'release', key: 'zz' } }], decisions: [], calc: {} } }); return S.metrics.items.map(x => x.id); });
  ok('Noms uniques au chargement (sans tenir compte de la casse)', JSON.stringify(dn) === '["a","c"]', JSON.stringify(dn));
  await world(() => { go('pilot'); });
  await seg('value');
  await menuClick('#met-c', 'met-edit-item');
  ok('Release supprimée : l’indicateur reste modifiable sans le rattacher ailleurs', await world(() => $('#mi-key').selectedOptions[0].textContent.includes('Release supprimée')));
  await p.fill('#mi-threshold', '5'); await p.click('#modal-root .btn.primary');
  ok('Modifier un indicateur dont la release a disparu : enregistré', await world(() => S.metrics.items.find(x => x.id === 'c').threshold === 5 && S.metrics.items.find(x => x.id === 'c').scope.key === 'zz'));

  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
