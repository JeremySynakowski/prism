// Onglet Sprint planning (menu Gestion du backlog) : objectif du sprint (repris de Jira), capacité (vélocité × disponibilité),
// proposition de tickets dans l'ordre du backlog avec cumul et ligne de capacité, Definition of Ready, écarts avec le sprint Jira,
// engagement figé, copie du plan, sprint pas encore dans Jira, forme contrôlée au chargement. Variante « sprint » du faux serveur.
// Aucune requête ni écriture Jira de plus.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/planning', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const readLog = async () => (await fetch(ORIGIN + '/__test/log')).json();
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: 'sprint' }), headers: { 'Content-Type': 'application/json' } });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const tab = async t => { const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ');
  const confirm = () => p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  const clip = async () => { await p.waitForTimeout(300); return p.evaluate(() => navigator.clipboard.readText()); };
  const plans = () => p.evaluate(() => S.scrum.plans);
  const rows = () => p.$$eval('#planning [data-pl-row]', l => l.map(x => x.dataset.plRow));
  const checked = () => p.$$eval('#planning [data-plkey]:checked', l => l.map(x => x.dataset.plkey));
  const jiraCalls = async () => (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf');

  // 1. Connexion, champs (story points, sprint) et lecture du backlog
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const calls0 = (await jiraCalls()).length;

  // 2. Onglet dans le menu « Gestion du backlog »
  const menuTxt = await txt('nav.tabs .tab-group[data-group="backlog"] .tab-menu');
  ok('Menu « Gestion du backlog » : « Sprint planning » (libellé court Planning)', menuTxt.includes('Sprint planning')
    && await p.getAttribute('nav.tabs .tab-group[data-group="backlog"] button[data-tab="planning"]', 'data-short') === 'Planning', menuTxt);
  await tab('planning');
  await p.waitForSelector('#planning');
  ok('Titre du menu : libellé court de l’onglet ouvert', (await txt('nav.tabs .tab-group[data-group="backlog"] .tab-group-btn')).includes('Planning'));

  // 3. Sprint à venir par défaut, proposition reprise du sprint Jira, comparée à la capacité
  ok('Sprint par défaut : le premier à venir (Sprint 13)', await p.inputValue('#pl-sprint') === 'Sprint 13');
  const opts = await p.$$eval('#pl-sprint option', l => l.map(o => o.textContent));
  ok('Choix : sprints à venir puis en cours', JSON.stringify(opts) === '["Sprint 13 (à venir)","Sprint 14 (à venir)","Sprint 12 (en cours)"]', JSON.stringify(opts));
  ok('Aucune préparation enregistrée tant que rien n’est modifié', (await plans()).length === 0);
  const sum = await txt('#pl-sum');
  ok('Proposition par défaut : les 6 tickets du sprint Jira, 17 pts, trop chargé pour 10 à 16', sum.includes('6 tickets proposés · 17 pts') && sum.includes('10 à 16') && sum.includes('Trop chargé'), sum);
  ok('Tickets non estimés et pas prêts signalés', sum.includes('2 tickets non estimés') && sum.includes('3 tickets pas prêts') && sum.includes('PAY-106') && sum.includes('PAY-107') && sum.includes('PAY-200'), sum);
  ok('Capacité tirée de la vélocité, disponibilité 100 %', (await txt('#planning .pl-capbox')).includes('Capacité estimée : 10 à 16 points') && (await txt('#planning .pl-capbox')).includes('100 %'), await txt('#planning .pl-capbox'));
  const r0 = await rows();
  ok('Candidats dans l’ordre du backlog, sans les tickets d’un autre sprint (12, 14) ni terminés', r0.indexOf('PAY-105') < r0.indexOf('PAY-109') && r0.indexOf('PAY-109') < r0.indexOf('PAY-110') && r0.indexOf('PAY-110') < r0.indexOf('PAY-200')
    && !r0.includes('PAY-113') && !r0.includes('PAY-103') && !r0.includes('PAY-100') && !r0.includes('PAY-125'), r0.join(','));
  ok('Cochés : les tickets du sprint Jira', JSON.stringify(await checked()) === '["PAY-105","PAY-106","PAY-107","PAY-108","PAY-109","PAY-200"]', JSON.stringify(await checked()));
  const capRow = await p.evaluate(() => { const r = document.querySelector('#planning tr.pl-cap'); return r && r.nextElementSibling ? r.nextElementSibling.dataset.plRow : ''; });
  ok('Ligne de capacité juste avant le ticket qui la dépasse (PAY-109, cumul 17)', capRow === 'PAY-109', capRow);
  ok('Raison « pas prêt » sur la ligne', (await txt('#planning [data-pl-row="PAY-107"]')).includes('bloqué par PAY-103'), await txt('#planning [data-pl-row="PAY-107"]'));
  ok('Pastille « Sprint Jira » sur les tickets déjà placés', await p.locator('#planning [data-pl-row="PAY-105"] .chip').count() === 1 && await p.locator('#planning [data-pl-row="PAY-110"] .chip').count() === 0);
  await p.screenshot({ path: SHOT + '/01-planning.png', fullPage: true });

  // 4. Objectif saisi dans Jira : affiché échappé, repris en un clic
  const jg = await txt('#pl-jira-goal');
  ok('Objectif de Jira affiché, échappé', jg.includes('Payer sans contact <b>en magasin</b>') && await p.locator('#pl-jira-goal b').count() === 0, jg);
  await p.click('[data-act="pl-goal-jira"]');
  ok('« Reprendre » : objectif du sprint rempli et préparation créée', await p.inputValue('#pl-goal') === 'Payer sans contact <b>en magasin</b>' && (await plans()).length === 1 && await p.locator('#pl-jira-goal').count() === 0);
  await p.fill('#pl-goal', 'Payer sans contact en magasin'); await p.waitForTimeout(500);
  ok('Objectif saisi enregistré', (await plans())[0].goal === 'Payer sans contact en magasin');

  // 5. Disponibilité, puis ajustement de la proposition
  await p.fill('#pl-avail', '80'); await p.locator('#pl-avail').blur(); await p.waitForTimeout(200);
  ok('Disponibilité 80 % : capacité de 8 à 12,8', (await txt('#planning .pl-capbox')).includes('8 à 12,8') && (await plans())[0].avail === 80, await txt('#planning .pl-capbox'));
  await p.click('[data-plkey="PAY-109"]'); await p.waitForTimeout(200);
  let s2 = await txt('#pl-sum');
  ok('PAY-109 décoché : 5 tickets, 9 pts, dans la fourchette', s2.includes('5 tickets proposés · 9 pts') && s2.includes('Dans la fourchette'), s2);
  ok('Écart avec Jira : dans le sprint Jira mais pas proposé', (await txt('#pl-notprop')).includes('PAY-109'));
  await p.click('[data-plkey="PAY-110"]'); await p.waitForTimeout(200);
  s2 = await txt('#pl-sum');
  ok('PAY-110 coché : 6 tickets, 10 pts ; à placer dans le sprint Jira', s2.includes('6 tickets proposés · 10 pts') && (await txt('#pl-toadd')).includes('PAY-110'), s2);
  ok('Proposition enregistrée dans l’ordre du backlog', JSON.stringify((await plans())[0].keys) === '["PAY-105","PAY-106","PAY-107","PAY-108","PAY-110","PAY-200"]', JSON.stringify((await plans())[0].keys));
  ok('Plus de ligne de capacité (12,8 non dépassée)', await p.locator('#planning tr.pl-cap').count() === 0);

  // 6. Engagement figé, copie du plan
  ok('Engagement pas encore figé', (await txt('#pl-commit')).includes('pas encore figé'));
  await p.click('[data-act="pl-commit"]'); await p.waitForTimeout(200);
  const c = (await plans())[0].committed;
  ok('Engagement figé : tickets, points, objectif, date du jour', c && c.items.map(x => x.key).join(',') === 'PAY-105,PAY-106,PAY-107,PAY-108,PAY-110,PAY-200' && c.items[0].sp === 1 && c.items[1].sp === null
    && c.goal === 'Payer sans contact en magasin' && /^\d{4}-\d{2}-\d{2}$/.test(c.at), JSON.stringify(c));
  ok('Engagement affiché', (await txt('#pl-commit')).includes('Engagement figé le') && (await txt('#pl-commit')).includes('6 tickets, 10 pts'), await txt('#pl-commit'));
  await p.click('[data-plkey="PAY-108"]'); await p.waitForTimeout(200);
  await p.click('[data-act="pl-commit"]'); await p.waitForSelector('.modal-back');
  ok('Figer à nouveau : confirmation demandée', (await txt('.modal-back')).includes('Remplacer l’engagement'));
  await confirm(); await p.waitForTimeout(200);
  ok('Nouvel engagement : 5 tickets', (await plans())[0].committed.items.length === 5);
  await p.click('[data-act="pl-copy"]');
  const copied = await clip();
  ok('Plan copié : sprint, objectif, capacité, tickets, points d’attention', copied.includes('Sprint planning · Sprint 13') && copied.includes('Objectif : Payer sans contact en magasin')
    && copied.includes('Capacité estimée : 8 à 12,8 points') && copied.includes('PAY-110 Story 1 de Plafonds de paiement') && copied.includes('PAY-106 pas prêt') && copied.includes('À placer dans le sprint Jira : PAY-110'), copied.replace(/\n/g, ' | '));
  await p.screenshot({ path: SHOT + '/02-proposition.png', fullPage: true });

  // 7. Rechargement : la préparation est conservée
  await p.reload(); await p.waitForSelector('nav.tabs'); await tab('planning'); await p.waitForSelector('#planning');
  ok('Après rechargement : objectif, disponibilité et proposition conservés', await p.inputValue('#pl-goal') === 'Payer sans contact en magasin' && await p.inputValue('#pl-avail') === '80'
    && (await checked()).join(',') === 'PAY-105,PAY-106,PAY-107,PAY-110,PAY-200', (await checked()).join(','));

  // 8. Depuis le panneau « Prochain sprint » : préparer le Sprint 14
  await tab('home'); await p.click('#home-sprint [data-act="sprint"]'); await p.waitForSelector('#sprint');
  await p.click('#sprint [data-sprint="Sprint 14"] [data-act="pl-open"]');
  await p.waitForSelector('#planning');
  ok('Panneau du prochain sprint → Sprint planning du Sprint 14', await p.inputValue('#pl-sprint') === 'Sprint 14' && await p.locator('#sprint').count() === 0
    && (await txt('#pl-sum')).includes('2 tickets proposés · 13 pts') && (await plans()).length === 1, await txt('#pl-sum'));
  ok('Sprint 14 : les tickets du Sprint 13 ne sont pas candidats', !(await rows()).includes('PAY-105') && (await rows()).includes('PAY-113'));

  // 9. Sprint pas encore dans les tickets lus : préparé sous son nom
  await p.fill('#pl-new', 'Sprint <i>15</i>'); await p.press('#pl-new', 'Enter'); await p.waitForTimeout(200);
  ok('Nouveau sprint préparé sous son nom (échappé)', await p.inputValue('#pl-sprint') === 'Sprint <i>15</i>' && (await plans()).length === 2 && await p.locator('#pl-sprint i').count() === 0
    && (await p.$$eval('#pl-sprint option', l => l.map(o => o.textContent))).includes('Sprint <i>15</i> (préparé dans Prism)'));
  ok('Nouveau sprint : proposition vide, tickets déjà dans un sprint exclus', (await checked()).length === 0 && !(await rows()).includes('PAY-200') && (await rows()).includes('PAY-110'), (await rows()).join(','));
  await p.click('[data-act="pl-commit"]');
  ok('Figer sans ticket : refusé', await p.waitForSelector('#toast div:has-text("Cochez d’abord")', { timeout: 3000 }).then(() => true, () => false) && !(await plans())[1].committed);
  await p.click('[data-act="pl-del"]'); await confirm(); await p.waitForTimeout(200);
  ok('« Effacer la préparation » : le sprint disparaît du choix', (await plans()).length === 1 && !(await p.$$eval('#pl-sprint option', l => l.map(o => o.value))).includes('Sprint <i>15</i>'));

  // 10. Aide « Comment ça marche ? »
  await p.click('[data-act="pl-help"]'); await p.waitForSelector('#pl-help-root');
  const help = await txt('#pl-help-root');
  ok('Aide : rôle du PO, capacité, proposition, engagement, Jira', ['Le rôle du PO', 'La capacité', 'La proposition', 'L’engagement', 'Et Jira ?'].every(t => help.includes(t)), help.slice(0, 200));
  await p.keyboard.press('Escape');

  // 11. Forme contrôlée au chargement (état ancien, sauvegarde abîmée)
  const clean = await p.evaluate(() => {
    const a = scrumClean(undefined), b = scrumClean({ plans: [{ sprint: 'A', avail: 900, goal: 3, keys: ['X', 'X', 3, ''], committed: { at: 'mauvaise', items: [{ key: 'K', sp: '3' }, 5, { sp: 2 }] } },
      { sprint: 'A', goal: 'doublon' }, 'x', { sprint: '  ' }, { sprint: 'B', avail: 'abc', committed: [] }] });
    return { a, b };
  });
  ok('scrumClean : état sans événements de sprint', JSON.stringify(clean.a) === '{"plans":[],"reviews":[]}', JSON.stringify(clean.a));
  ok('scrumClean : préparations abîmées corrigées', JSON.stringify(clean.b) === JSON.stringify({ plans: [
    { sprint: 'A', goal: '', avail: 200, keys: ['X'], committed: { at: '', goal: '', items: [{ key: 'K', sp: 3 }] } },
    { sprint: 'B', goal: '', avail: 100, keys: [], committed: null }], reviews: [] }), JSON.stringify(clean.b));

  // 12. Sans champ Sprint : message utile ; lecture seule
  await p.evaluate(() => { S.settings.jira.fields.sprint = ''; render(); });
  ok('Champ Sprint non associé : comment l’associer', (await txt('#view')).includes('Associez le champ « Sprint »'));
  await p.evaluate(() => { S.settings.jira.fields.sprint = 'customfield_10020'; render(); });
  const log = await jiraCalls();
  ok('Aucune requête Jira de plus pour le sprint planning', log.length === calls0, `${calls0} → ${log.length}`);
  ok('Aucune écriture vers Jira', log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
