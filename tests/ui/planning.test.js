// Onglet Sprint planning (menu Sprint) : objectif du sprint (repris de Jira), capacité (vélocité × disponibilité),
// proposition de tickets dans l'ordre du backlog avec cumul et ligne de capacité, Definition of Ready, écarts avec le sprint Jira,
// engagement figé, copie du plan, sprint pas encore dans Jira, forme contrôlée au chargement. Variante « sprint » du faux serveur.
// Ajout d'un ticket par sa clé ou par recherche, retrait ; « Valider la séance » (confirmation, puis figement de l'objectif, de la disponibilité et des
// tickets, bandeau, « Rouvrir la séance… », « Mettre à jour Jira… ») met à jour le sprint Jira après aperçu et
// confirmation (seule écriture : /api/jira/sprint), Annuler n'envoie rien, sprint absent de Jira : avertissement sans appel.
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
  const tab = async t => { if (t === 'jira' || t === 'settings') { await p.click('#cfg-btn'); return p.click(`#cfg-nav [data-to="${t === 'jira' ? 'jira-cnx' : 'set-roadmap-et-story-map'}"]`); } const g = p.locator('nav.tabs .tab-group', { has: p.locator(`[data-tab="${t}"]`) }); if (await g.count()) await g.hover(); await p.locator(`nav.tabs button[data-tab="${t}"]`).click(); };
  const txt = async sel => (await p.textContent(sel)).replace(/\s+/g, ' ');
  const confirm = () => p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  const clip = async () => { await p.waitForTimeout(300); return p.evaluate(() => navigator.clipboard.readText()); };
  const plans = () => p.evaluate(() => S.scrum.plans);
  const rows = () => p.$$eval('#planning [data-pl-row]', l => l.map(x => x.dataset.plRow));
  const checked = () => p.$$eval('#planning [data-plkey]:checked', l => l.map(x => x.dataset.plkey));
  const jiraCalls = async () => (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf' || l.p === '/api/jira/sprint');
  const sprintCalls = async () => (await readLog()).filter(l => l.p === '/api/jira/sprint');
  const modalBtn = label => p.locator('.modal-back button', { hasText: label }).last().click();
  const addKey = async k => { await p.fill('#pl-add', k); await p.press('#pl-add', 'Enter'); await p.waitForTimeout(200); };

  // 1. Connexion, champs (story points, sprint) et lecture du backlog
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com');
  await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length === 49, null, { timeout: 15000 });
  const calls0 = (await jiraCalls()).length;

  // 2. Onglet dans le menu « Sprint »
  const menuTxt = await txt('nav.tabs .tab-group[data-group="sprint"] .tab-menu');
  ok('Menu « Sprint » : « Sprint planning » (libellé court Planning)', menuTxt.includes('Sprint planning')
    && await p.getAttribute('nav.tabs .tab-group[data-group="sprint"] button[data-tab="planning"]', 'data-short') === 'Planning', menuTxt);
  await tab('planning');
  await p.waitForSelector('#planning');
  ok('Titre du menu : libellé court de l’onglet ouvert', (await txt('nav.tabs .tab-group[data-group="sprint"] .tab-group-btn')).includes('Planning'));

  // 3. Sprint à venir par défaut, proposition reprise du sprint Jira, comparée à la capacité
  ok('Sprint par défaut : le premier à venir (Sprint 13)', await p.inputValue('#pl-sprint') === 'Sprint 13');
  const opts = await p.$$eval('#pl-sprint option', l => l.map(o => o.textContent));
  ok('Choix : sprints à venir puis en cours', JSON.stringify(opts) === '["Sprint 13 (à venir)","Sprint 14 (à venir)","Sprint 12 (en cours)"]', JSON.stringify(opts));
  ok('Aucune préparation enregistrée tant que rien n’est modifié', (await plans()).length === 0);
  const sum = await txt('#pl-sum');
  ok('Proposition par défaut : les 6 tickets du sprint Jira, 17 pts, trop chargé pour 12,7', sum.includes('6 tickets proposés · 17 pts') && sum.includes('12,7') && sum.includes('Trop chargé'), sum);
  ok('Tickets non estimés et pas prêts signalés', sum.includes('2 tickets non estimés') && sum.includes('3 tickets pas prêts') && sum.includes('PAY-106') && sum.includes('PAY-107') && sum.includes('PAY-200'), sum);
  ok('Capacité tirée de la vélocité, disponibilité 100 %', (await txt('#planning .pl-capbox')).includes('Capacité estimée : 12,7 points') && (await txt('#planning .pl-capbox')).includes('100 %'), await txt('#planning .pl-capbox'));
  const r0 = await rows();
  ok('Tickets du sprint Jira en haut dans l’ordre du backlog (105 à 109, 200), puis le reste du backlog dans l’ordre de Jira, sans les tickets d’un autre sprint (12, 14) ni terminés',
    JSON.stringify(r0.slice(0, 6)) === '["PAY-105","PAY-106","PAY-107","PAY-108","PAY-109","PAY-200"]' && r0.indexOf('PAY-110') === 6 && r0.indexOf('PAY-110') < r0.indexOf('PAY-111') && r0.indexOf('PAY-111') < r0.indexOf('PAY-112')
    && !r0.includes('PAY-113') && !r0.includes('PAY-103') && !r0.includes('PAY-100') && !r0.includes('PAY-125'), r0.join(','));
  ok('Cochés : les tickets du sprint Jira', JSON.stringify((await checked()).slice().sort()) === '["PAY-105","PAY-106","PAY-107","PAY-108","PAY-109","PAY-200"]', JSON.stringify(await checked()));
  // Le cumul suit l'ordre affiché (rang Jira dans le bloc du sprint)
  const disp = await p.$$eval('#planning tr.pl-ticket.on', l => l.map(x => [x.dataset.plRow, x.children[3].innerText.trim()]));
  ok('Proposés dans l’ordre du backlog Jira', JSON.stringify(disp.map(x => x[0])) === '["PAY-105","PAY-106","PAY-107","PAY-108","PAY-109","PAY-200"]', JSON.stringify(disp));
  ok('Cumul des points de la première à la dernière ligne affichée', JSON.stringify(disp.map(x => x[1])) === '["1","1","4","9","17","17"]', JSON.stringify(disp));
  const over = await p.$$eval('#planning tr.pl-over', l => l.map(x => x.dataset.plRow));
  ok('Ticket qui dépasse la capacité signalé sur sa ligne (PAY-109, cumul 17 > 12,7)', over[0] === 'PAY-109' && await p.locator('#planning tr.pl-over [title*="Capacité atteinte"]').count() >= 1, over.join(','));
  const casc = await p.$$eval('#planning .pl-table tbody tr', l => l.map(x => x.dataset.plGroup !== undefined ? 'G:' + x.dataset.plGroup : x.dataset.plRow));
  ok('Deux blocs : « Déjà dans le sprint Jira » puis « Backlog », chacun précède ses tickets', casc[0] === 'G:sprint' && casc[7] === 'G:backlog' && casc[8] === 'PAY-110', casc.join(','));
  ok('Raison « pas prêt » sur la ligne', (await txt('#planning [data-pl-row="PAY-107"]')).includes('bloqué par PAY-103'), await txt('#planning [data-pl-row="PAY-107"]'));
  ok('Pastille « Sprint Jira » sur les tickets déjà placés', await p.locator('#planning [data-pl-row="PAY-105"] .chip:has-text("Sprint Jira")').count() === 1 && await p.locator('#planning [data-pl-row="PAY-110"] .chip').count() === 0);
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
  ok('Disponibilité 80 % : capacité de 10,1', (await txt('#planning .pl-capbox')).includes('Capacité estimée : 10,1 points') && (await plans())[0].avail === 80, await txt('#planning .pl-capbox'));
  await p.click('[data-plkey="PAY-109"]'); await p.waitForTimeout(200);
  let s2 = await txt('#pl-sum');
  ok('PAY-109 décoché : 5 tickets, 9 pts, dans la capacité', s2.includes('5 tickets proposés · 9 pts') && s2.includes('Dans la capacité'), s2);
  ok('Écart avec Jira : dans le sprint Jira mais pas proposé', (await txt('#pl-notprop')).includes('PAY-109'));
  await p.click('[data-plkey="PAY-110"]'); await p.waitForTimeout(200);
  s2 = await txt('#pl-sum');
  ok('PAY-110 coché : 6 tickets, 10 pts ; à placer dans le sprint Jira', s2.includes('6 tickets proposés · 10 pts') && (await txt('#pl-toadd')).includes('PAY-110'), s2);
  ok('Proposition enregistrée dans l’ordre du backlog', JSON.stringify((await plans())[0].keys) === '["PAY-105","PAY-106","PAY-107","PAY-108","PAY-110","PAY-200"]', JSON.stringify((await plans())[0].keys));
  ok('Plus de ligne de capacité (12,8 non dépassée)', await p.locator('#planning tr.pl-cap').count() === 0);

  // 6. Engagement figé, copie du plan
  ok('Séance pas encore validée', (await txt('#pl-commit')).includes('pas encore validée') && await p.locator('#planning-banner').count() === 0);
  await p.click('[data-act="pl-commit"]'); await p.waitForSelector('.modal-back');
  const vc = await txt('.modal-back');
  ok('Valider : confirmation avec résumé, avertissements et ce qui sera figé', vc.includes('Valider la séance du Sprint 13 ?') && vc.includes('6 tickets, 10 pts · objectif « Payer sans contact en magasin » · disponibilité 80 %')
    && /Attention : \d tickets pas prêts \(DoR\)/.test(vc) && vc.includes('Attention : le sprint Jira diffère (1 à ajouter, 1 à retirer)') && !vc.includes('capacité dépassée') && !vc.includes('objectif non saisi')
    && vc.includes('Objectif, disponibilité et tickets seront figés. Vous pourrez rouvrir la séance.'), vc);
  await modalBtn('Annuler'); await p.waitForTimeout(200);
  ok('Annuler la confirmation : rien n’est figé', !(await plans())[0].committed && !(await plans())[0].validatedAt && (await sprintCalls()).length === 0);
  await p.click('[data-act="pl-commit"]'); await confirm(); await p.waitForSelector('#pl-sync');
  const prev = await txt('#pl-sync');
  ok('Figer : aperçu des écarts avec le sprint Jira (à ajouter, à retirer)', prev.includes('À ajouter au sprint Sprint 13 dans Jira') && prev.includes('PAY-110')
    && prev.includes('À retirer du sprint Sprint 13 (retour au backlog Jira)') && prev.includes('PAY-109') && prev.includes('Annuler n’envoie rien'), prev);
  await modalBtn('Annuler'); await p.waitForTimeout(200);
  ok('Annuler : rien n’est envoyé à Jira', (await sprintCalls()).length === 0 && await p.locator('#pl-sync').count() === 0);
  const c = (await plans())[0].committed;
  ok('Engagement figé : tickets, points, objectif, date du jour', c && c.items.map(x => x.key).join(',') === 'PAY-105,PAY-106,PAY-107,PAY-108,PAY-110,PAY-200' && c.items[0].sp === 1 && c.items[1].sp === null
    && c.goal === 'Payer sans contact en magasin' && /^\d{4}-\d{2}-\d{2}$/.test(c.at), JSON.stringify(c));
  const pv = (await plans())[0];
  ok('Séance validée : horodatage ISO, jamais rouverte', /^\d{4}-\d{2}-\d{2}T/.test(pv.validatedAt) && pv.reopenedAt === '', pv.validatedAt);
  const bn = await txt('#planning-banner');
  ok('Bandeau : « Séance validée le … », détail, figé, état du sprint Jira, boutons', /^Séance validée le \d{1,2} [^ ]+ \d{4} · 6 tickets, 10 pts · objectif « Payer sans contact en magasin »/.test(bn.replace(/^\S* ?/, ''))
    && bn.includes('Figé : rouvrez la séance pour modifier') && bn.includes('Sprint Jira : à mettre à jour (1 à ajouter, 1 à retirer)') && bn.includes('Mettre à jour Jira…') && bn.includes('Rouvrir la séance…'), bn);
  ok('Bandeau accessible : role="status", tabindex="-1", focus après la validation', await p.getAttribute('#planning-banner', 'role') === 'status' && await p.getAttribute('#planning-banner', 'tabindex') === '-1'
    && await p.locator('#planning-banner.okbox svg').count() === 1 && await p.evaluate(() => document.activeElement && document.activeElement.id === 'planning-banner'), JSON.stringify(await p.evaluate(() => [document.activeElement.id, document.activeElement.tagName, !!document.querySelector('#planning-banner')])));
  ok('Champs figés : lecture seule avec aria-readonly, cases désactivées', await p.getAttribute('#pl-goal', 'aria-readonly') === 'true' && await p.$eval('#pl-goal', e => e.readOnly)
    && await p.getAttribute('#pl-avail', 'aria-readonly') === 'true' && await p.$eval('#pl-avail', e => e.readOnly) && await p.locator('#planning [data-plkey]:not([disabled])').count() === 0 && await p.locator('#planning [data-plkey]').count() > 5);
  ok('Boutons retirés (pas grisés) : valider, repartir de Jira, effacer, ajouter, retirer, reprendre l’objectif ; Copier le plan reste', await p.locator('[data-act="pl-commit"], [data-act="pl-jira"], [data-act="pl-del"], [data-act="pl-add"], [data-act="pl-remove"], [data-act="pl-goal-jira"], #pl-add').count() === 0
    && await p.locator('[data-act="pl-copy"]').count() === 1);
  // Gardes : appelées directement (ACT, fonctions), rien ne change
  const snap0 = JSON.stringify(await plans());
  await p.evaluate(async () => {
    plToggle('PAY-105', false); plToggle('PAY-111', true); plAdd('PAY-111'); plFromJira(); plGoalJira(); await plDelete(); await plCommit();
    plChange({ dataset: { pl: 'avail' }, value: '50' }); plChange({ dataset: { pl: 'goal' }, value: 'x' }); plInput({ dataset: { pl: 'goal' }, value: 'autre objectif' });
    ACT['pl-remove']({ dataset: { key: 'PAY-105' } }); ACT['pl-add']({ dataset: { key: 'PAY-111' } }); ACT['pl-jira'](); ACT['pl-goal-jira'](); await ACT['pl-del'](); await ACT['pl-commit'](); plNew();
  });
  await p.evaluate(() => { const g = $('#pl-goal'); g.value = 'frappe'; g.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.waitForTimeout(600);
  ok('Gardes : plan inchangé (tickets, objectif, disponibilité, engagement, validation) malgré les appels directs', JSON.stringify(await plans()) === snap0 && (await plans()).length === 1, JSON.stringify(await plans()));
  await p.screenshot({ path: SHOT + '/04-validee.png', fullPage: true });
  // Réouverture : confirmation, engagement gardé, validation précédente affichée
  await p.click('[data-act="pl-reopen"]'); await p.waitForSelector('.modal-back');
  ok('Rouvrir : confirmation explicite', (await txt('.modal-back')).includes('Rouvrir la séance du Sprint 13, validée le') && (await txt('.modal-back')).includes('reste la référence'));
  await modalBtn('Annuler'); await p.waitForTimeout(200);
  ok('Annuler : la séance reste validée', JSON.stringify(await plans()) === snap0);
  await p.click('[data-act="pl-reopen"]'); await confirm(); await p.waitForTimeout(300);
  const po = (await plans())[0];
  ok('Rouverte : reopenedAt posé, validatedAt et engagement gardés', /^\d{4}-\d{2}-\d{2}T/.test(po.reopenedAt) && po.validatedAt === pv.validatedAt && po.committed.items.length === 6, JSON.stringify(po));
  const rb = await txt('#planning-banner');
  ok('Bandeau de réouverture : « rouverte le … », validation précédente gardée', rb.includes('Séance validée le') && rb.includes('rouverte le') && await p.locator('#planning-banner.okbox').count() === 0 && await p.getAttribute('#planning-banner', 'role') === 'status', rb);
  ok('Rouverte : le focus va sur le premier champ, champs modifiables, boutons de retour', await p.evaluate(() => document.activeElement.id) === 'pl-goal' && !(await p.$eval('#pl-goal', e => e.readOnly)) && !(await p.$eval('#pl-avail', e => e.readOnly))
    && await p.locator('[data-act="pl-commit"]').count() === 1 && await p.locator('[data-act="pl-del"]').count() === 1 && await p.locator('#pl-add').count() === 1 && (await txt('#pl-commit')).includes('reste la référence'));
  await p.click('[data-plkey="PAY-108"]'); await p.waitForTimeout(200);
  await p.click('[data-act="pl-commit"]'); await p.waitForSelector('.modal-back');
  ok('Valider à nouveau : même confirmation, 5 tickets', (await txt('.modal-back')).includes('Valider la séance du Sprint 13 ?') && (await txt('.modal-back')).includes('5 tickets,'));
  await confirm(); await p.waitForSelector('#pl-sync');
  ok('Nouvel aperçu : PAY-108 aussi à retirer', (await txt('#pl-sync')).includes('PAY-108'), await txt('#pl-sync'));
  await modalBtn('Annuler'); await p.waitForTimeout(200);
  ok('Nouvel engagement : 5 tickets (figé dans Prism malgré Annuler), de nouveau verrouillé', (await plans())[0].committed.items.length === 5 && (await sprintCalls()).length === 0 && !(await plans())[0].reopenedAt
    && (await plans())[0].validatedAt > pv.validatedAt && await p.locator('#planning-banner.okbox').count() === 1);
  await p.click('[data-act="pl-copy"]');
  const copied = await clip();
  ok('Plan copié : sprint, objectif, capacité, tickets, points d’attention', copied.includes('Sprint planning · Sprint 13') && copied.includes('Objectif : Payer sans contact en magasin')
    && copied.includes('Capacité estimée : 10,1 points') && copied.includes('PAY-110 Story 1 de Plafonds de paiement') && copied.includes('PAY-106 pas prêt') && copied.includes('À placer dans le sprint Jira : PAY-110'), copied.replace(/\n/g, ' | '));
  await p.screenshot({ path: SHOT + '/02-proposition.png', fullPage: true });

  // 7. Rechargement : la préparation est conservée
  await p.reload(); await p.waitForSelector('nav.tabs'); await tab('planning'); await p.waitForSelector('#planning');
  ok('Après rechargement : objectif, disponibilité et proposition conservés', await p.inputValue('#pl-goal') === 'Payer sans contact en magasin' && await p.inputValue('#pl-avail') === '80'
    && (await checked()).join(',') === 'PAY-105,PAY-106,PAY-107,PAY-200,PAY-110', (await checked()).join(','));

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
  await addKey('PAY-110');
  ok('Ajout par clé dans un sprint préparé dans Prism', JSON.stringify((await plans())[1].keys) === '["PAY-110"]', JSON.stringify((await plans())[1].keys));
  await p.click('[data-act="pl-commit"]'); await p.waitForSelector('.modal-back');
  ok('Objectif vide : simple avertissement', (await txt('.modal-back')).includes('objectif non saisi') && (await txt('.modal-back')).includes('Attention : objectif non saisi'));
  await confirm(); await p.waitForSelector('#pl-sync-none');
  ok('Sprint absent de Jira : séance validée, avertissement, aucun appel', (await txt('#pl-sync-none')).includes('Créez le sprint dans Jira, relisez le backlog, puis cliquez sur « Mettre à jour Jira… »')
    && (await plans())[1].committed && (await sprintCalls()).length === 0, await txt('#pl-sync-none'));
  await modalBtn('Fermer');
  ok('Bandeau : sprint absent des tickets lus signalé, pas de bouton de mise à jour', (await txt('#pl-jira-state')).includes('sprint absent des tickets lus'));
  await p.click('[data-act="pl-reopen"]'); await confirm(); await p.waitForTimeout(200);
  await p.click('[data-act="pl-del"]'); await confirm(); await p.waitForTimeout(200);
  ok('« Effacer la préparation » : le sprint disparaît du choix', (await plans()).length === 1 && !(await p.$$eval('#pl-sprint option', l => l.map(o => o.value))).includes('Sprint <i>15</i>'));

  // 9 bis. Retour au Sprint 13 : ajout d'un ticket hors candidats (par clé, par recherche), retrait, mise à jour du sprint Jira
  await p.selectOption('#pl-sprint', 'Sprint 13'); await p.waitForTimeout(200);
  ok('Sprint 13 toujours validé après le changement de sprint', await p.locator('#planning-banner.okbox').count() === 1 && await p.locator('#pl-add').count() === 0);
  await p.click('[data-act="pl-reopen"]'); await confirm(); await p.waitForTimeout(300);
  await addKey('pay-113');
  ok('Ajout par clé (en minuscules) d’un ticket d’un autre sprint', (await plans())[0].keys.includes('PAY-113') && (await checked()).includes('PAY-113')
    && (await txt('#planning [data-pl-row="PAY-113"]')).includes('Sprint 14'), await txt('#planning [data-pl-row="PAY-113"]'));
  ok('Champ vidé après l’ajout', await p.inputValue('#pl-add') === '');
  await addKey('PAY-999');
  ok('Clé inconnue : message clair', await p.waitForSelector('#toast div:has-text("PAY-999 introuvable")', { timeout: 3000 }).then(() => true, () => false) && !(await plans())[0].keys.includes('PAY-999'));
  await addKey('PAY-300');
  ok('Sous-tâche refusée : elle suit son ticket parent', await p.waitForSelector('#toast div:has-text("sous-tâche")', { timeout: 3000 }).then(() => true, () => false) && !(await plans())[0].keys.includes('PAY-300'));
  await p.fill('#pl-add', 'brut'); await p.waitForTimeout(150);
  ok('Recherche : titre échappé', (await txt('#pl-add-res')).includes('Export <u>brut</u>') && await p.locator('#pl-add-res u').count() === 0, await txt('#pl-add-res'));
  await p.fill('#pl-add', 'plafonds'); await p.waitForTimeout(150);
  const found = await p.$$eval('#pl-add-res [data-act="pl-add"]', l => l.map(x => x.dataset.key));
  ok('Recherche par titre parmi les tickets lus, sans ceux déjà proposés', found.includes('PAY-12') && found.includes('PAY-111') && !found.includes('PAY-110') && !found.includes('PAY-113'), found.join(','));
  await p.click('#pl-add-res [data-act="pl-add"][data-key="PAY-12"]'); await p.waitForTimeout(200);
  ok('Ajout depuis la recherche d’un ticket d’un autre type (Feature)', (await plans())[0].keys.includes('PAY-12') && (await rows()).includes('PAY-12') && await p.locator('#pl-add-res [data-act]').count() === 0);
  await p.click('#planning [data-act="pl-remove"][data-key="PAY-12"]'); await p.waitForTimeout(200);
  ok('« Retirer » : le ticket sort de la proposition (et de la liste, hors candidats)', !(await plans())[0].keys.includes('PAY-12') && !(await rows()).includes('PAY-12'));
  ok('« Retirer » seulement sur les tickets proposés', await p.locator('#planning [data-pl-row="PAY-111"] [data-act="pl-remove"]').count() === 0 && await p.locator('#planning [data-pl-row="PAY-113"] [data-act="pl-remove"]').count() === 1);
  await p.click('[data-act="pl-commit"]'); await confirm(); await p.waitForSelector('#pl-sync');
  const prev2 = await txt('#pl-sync');
  ok('Aperçu : PAY-113 quitte le Sprint 14', prev2.includes('PAY-113') && prev2.includes('actuellement dans Sprint 14'), prev2);
  await p.screenshot({ path: SHOT + '/03-apercu-jira.png', fullPage: true });
  await modalBtn('Mettre à jour Jira'); await p.waitForSelector('#pl-sync-res');
  const sc = await sprintCalls();
  ok('Confirmer : un seul envoi, exactement les bonnes clés', sc.length === 1 && JSON.stringify(sc[0].body) === JSON.stringify({ sprintId: 13, add: ['PAY-110', 'PAY-113'], remove: ['PAY-108', 'PAY-109'] }), JSON.stringify(sc.map(x => x.body)));
  ok('Résultat : 4 tickets mis à jour, relecture conseillée', (await txt('#pl-sync-res')).includes('4 tickets mis à jour dans Jira') && (await txt('#pl-sync-res')).includes('Relisez le backlog'), await txt('#pl-sync-res'));
  await modalBtn('Fermer');
  const sp = await p.evaluate(() => ['PAY-108', 'PAY-109', 'PAY-110', 'PAY-113'].map(k => S.issues[k].sprints.filter(s => s.state !== 'closed').map(s => s.name).join('+')));
  ok('Sprints des tickets mis à jour dans Prism', JSON.stringify(sp) === '["","","Sprint 13","Sprint 13"]', JSON.stringify(sp));
  ok('Plus d’écart avec le sprint Jira', await p.locator('#pl-toadd').count() === 0 && await p.locator('#pl-notprop').count() === 0);
  await p.click('[data-act="pl-reopen"]'); await confirm(); await p.waitForTimeout(300);
  await addKey('PAY-201');
  await p.click('[data-act="pl-commit"]'); await confirm(); await p.waitForSelector('#pl-sync');
  await modalBtn('Mettre à jour Jira'); await p.waitForSelector('#pl-sync-res');
  const res2 = await txt('#pl-sync-res');
  ok('Refus de Jira : ticket non mis à jour, avec la raison', res2.includes('0 ticket mis à jour') && res2.includes('PAY-201') && res2.includes('permission')
    && !(await p.evaluate(() => S.issues['PAY-201'].sprints.some(s => s.name === 'Sprint 13'))) && (await txt('#pl-toadd')).includes('PAY-201'), res2);
  await modalBtn('Fermer');
  ok('Bandeau : le sprint Jira reste à mettre à jour (PAY-201 refusé), bouton de relance', (await txt('#pl-jira-state')).includes('à mettre à jour (1 à ajouter)') && await p.locator('[data-act="pl-sync"]').count() === 1);
  // Relance de la mise à jour Jira sans valider à nouveau : Annuler n'envoie rien, Mettre à jour envoie
  const nSc = (await sprintCalls()).length;
  await p.click('[data-act="pl-sync"]'); await p.waitForSelector('#pl-sync');
  ok('« Mettre à jour Jira… » : aperçu des écarts', (await txt('#pl-sync')).includes('PAY-201') && (await txt('#pl-sync')).includes('Annuler n’envoie rien'));
  await modalBtn('Annuler'); await p.waitForTimeout(200);
  ok('Annuler la relance : aucun envoi, séance toujours validée', (await sprintCalls()).length === nSc && await p.locator('#planning-banner.okbox').count() === 1);
  await p.click('[data-act="pl-sync"]'); await p.waitForSelector('#pl-sync'); await modalBtn('Mettre à jour Jira'); await p.waitForSelector('#pl-sync-res');
  const sc2 = await sprintCalls();
  ok('Relance confirmée : un seul envoi, la seule route /api/jira/sprint', sc2.length === nSc + 1 && JSON.stringify(sc2[sc2.length - 1].body) === JSON.stringify({ sprintId: 13, add: ['PAY-201'] }), JSON.stringify(sc2[sc2.length - 1].body));
  await modalBtn('Fermer');
  // Données anciennes : engagement sans validation = pas verrouillé, « Valider la séance » à la place de « Remplacer »
  await p.evaluate(() => { plEnsure('Sprint 14').committed = { at: todayS(), goal: '', items: [{ key: 'PAY-113', sp: 5 }] }; PL.sel = 'Sprint 14'; render(); });
  ok('Engagement sans validation (données anciennes) : pas verrouillé, bouton « Valider la séance », pas de bandeau', await p.locator('[data-act="pl-commit"]:has-text("Valider la séance")').count() === 1 && await p.locator('#planning-banner').count() === 0
    && await p.locator('#pl-add').count() === 1 && (await txt('#pl-commit')).includes('Engagement enregistré avant la validation de séance'), await txt('#pl-commit'));
  await p.evaluate(() => { S.scrum.plans = S.scrum.plans.filter(x => x.sprint !== 'Sprint 14'); PL.sel = 'Sprint 13'; render(); });
  await p.screenshot({ path: SHOT + '/05-sprint-jira-a-mettre-a-jour.png', fullPage: true });

  // 10. Aide « Comment ça marche ? »
  await p.click('[data-act="pl-help"]'); await p.waitForSelector('#pl-help-root');
  const help = await txt('#pl-help-root');
  ok('Aide : rôle du PO, capacité, proposition, engagement, Jira', ['Le rôle du PO', 'La capacité', 'La proposition', 'Valider la séance', 'Rouvrir la séance', 'Et Jira ?'].every(t => help.includes(t)), help.slice(0, 200));
  await p.keyboard.press('Escape');

  // 11. Forme contrôlée au chargement (état ancien, sauvegarde abîmée)
  const clean = await p.evaluate(() => {
    const a = scrumClean(undefined), b = scrumClean({ plans: [{ sprint: 'A', avail: 900, goal: 3, keys: ['X', 'X', 3, ''], committed: { at: 'mauvaise', items: [{ key: 'K', sp: '3' }, 5, { sp: 2 }] } },
      { sprint: 'A', goal: 'doublon' }, 'x', { sprint: '  ' }, { sprint: 'B', avail: 'abc', committed: [], validatedAt: '2026-11-09T10:00:00.000Z', reopenedAt: 'x'.repeat(90) }] });
    return { a, b };
  });
  ok('scrumClean : état sans événements de sprint', JSON.stringify(clean.a) === '{"plans":[],"reviews":[]}', JSON.stringify(clean.a));
  ok('scrumClean : préparations abîmées corrigées', JSON.stringify(clean.b) === JSON.stringify({ plans: [
    { sprint: 'A', goal: '', avail: 200, keys: ['X'], committed: { at: '', goal: '', items: [{ key: 'K', sp: 3 }] }, validatedAt: '', reopenedAt: '' },
    { sprint: 'B', goal: '', avail: 100, keys: [], committed: null, validatedAt: '2026-11-09T10:00:00.000Z', reopenedAt: 'x'.repeat(40) }], reviews: [] }), JSON.stringify(clean.b));

  // 12. Sans champ Sprint : message utile ; lecture seule
  await p.evaluate(() => { S.settings.jira.fields.sprint = ''; render(); });
  ok('Champ Sprint non associé : comment l’associer', (await txt('#view')).includes('Associez le champ « Sprint »'));
  await p.evaluate(() => { S.settings.jira.fields.sprint = 'customfield_10020'; render(); });
  const log = await jiraCalls(), w = l => !l.p.startsWith('/jira/');
  // Relectures avant l'aperçu (#204) : lecture seule, seulement les tickets concernés et ceux du sprint cible
  const extra = log.slice(calls0);
  ok('Aucune écriture Jira de plus que les trois envois confirmés', extra.filter(w).length === 3, `${extra.filter(w).length} écriture(s)`);
  ok('Autres requêtes : relectures ciblées en GET seulement', extra.filter(l => !w(l)).every(l => l.m === 'GET' && /^\/jira\/rest\/(api\/3\/search\/jql|agile\/1\.0\/sprint\/\d+\/issue)$/.test(l.p)), JSON.stringify(extra.filter(l => !w(l)).map(l => l.m + ' ' + l.p)));
  ok('Seule écriture : le sprint, par /api/jira/sprint', log.every(l => (l.m === 'GET' && l.p.startsWith('/jira/')) || (l.m === 'POST' && l.p === '/api/jira/sprint')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
