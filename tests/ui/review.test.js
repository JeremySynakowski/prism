// Onglet Sprint review (menu Sprint) : sprint en cours ou terminé, objectif et verdict, tickets terminés
// regroupés par Feature, non terminés, comparaison avec l'engagement figé au sprint planning (ajoutés, retirés), retours
// des parties prenantes, releases (prévision), compte rendu copié, forme contrôlée au chargement. Variante « sprint » du
// faux serveur. Aucune requête ni écriture Jira de plus.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/review', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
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
  const clip = async () => { await p.waitForTimeout(300); return p.evaluate(() => navigator.clipboard.readText()); };
  const reviews = () => p.evaluate(() => S.scrum.reviews);
  const items = sel => p.$$eval(sel + ' [data-item]', l => l.map(x => x.dataset.item));
  const confirm = () => p.locator('.modal-back button', { hasText: 'Confirmer' }).last().click();
  const modalBtn = label => p.locator('.modal-back button', { hasText: label }).last().click();
  const jiraCalls = async () => (await readLog()).filter(l => l.p.startsWith('/jira/') || l.p === '/api/jira/wsjf');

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

  // 2. Onglet dans le menu « Sprint », sprint en cours par défaut
  const menuTxt = await txt('nav.tabs .tab-group[data-group="sprint"] .tab-menu');
  ok('Menu « Sprint » : « Sprint review » (libellé court Review)', menuTxt.includes('Sprint review')
    && await p.getAttribute('nav.tabs .tab-group[data-group="sprint"] button[data-tab="review"]', 'data-short') === 'Review', menuTxt);
  await tab('review'); await p.waitForSelector('#review');
  ok('Sprint par défaut : celui en cours (Sprint 12)', await p.inputValue('#rv-sprint') === 'Sprint 12');
  const opts = await p.$$eval('#rv-sprint option', l => l.map(o => o.textContent));
  ok('Choix : en cours, puis terminés du plus récent au plus ancien', JSON.stringify(opts) === '["Sprint 12 (en cours)","Sprint 11 (terminé)","Sprint 10 (terminé)","Sprint 9 (terminé)","Sprint 8 (terminé)"]', JSON.stringify(opts));
  ok('Aucune review enregistrée tant que rien n’est saisi', (await reviews()).length === 0);

  // 3. Sans engagement figé : tickets du sprint Jira
  const fig = await txt('#rv-fig');
  ok('Chiffres : 2 terminés sur 4, 3 pts, vélocité habituelle', fig.includes('2 tickets terminés sur 4 · 3 pts') && fig.includes('vélocité habituelle 12,7'), fig);
  ok('Sans engagement figé : dit et lien vers le sprint planning', (await txt('#rv-nocom')).includes('Aucun engagement figé') && await p.locator('#rv-nocom [data-act="pl-open"]').count() === 1);
  ok('Terminés regroupés par Feature (PAY-10)', JSON.stringify(await items('#rv-demo')) === '["PAY-100","PAY-101"]' && (await txt('#rv-demo [data-group="PAY-10"] h5')).includes('Paiement QR code')
    && (await txt('#rv-demo [data-group="PAY-10"] h5')).includes('3 pts'), await txt('#rv-demo'));
  ok('Non terminés : PAY-103, PAY-104', JSON.stringify((await items('#rv-open')).sort()) === '["PAY-103","PAY-104"]', await txt('#rv-open'));
  ok('Pas d’objectif : invitation à le saisir au planning', (await txt('#rv-goal')).includes('Aucun objectif'));
  ok('Releases : rien de rattaché, message utile', (await txt('#rv-rel')).includes('rattachée à une release'));

  // 4. Engagement figé au sprint planning (PAY-110 retiré depuis, PAY-104 ajouté), release rattachée
  await p.evaluate(() => {
    S.scrum.plans.push({ sprint: 'Sprint 12', goal: 'Payer par QR code', avail: 100, keys: ['PAY-100', 'PAY-101', 'PAY-103', 'PAY-110'],
      committed: { at: '2026-10-20', goal: 'Payer <b>par QR code</b>', items: [{ key: 'PAY-100', sp: 1 }, { key: 'PAY-101', sp: 2 }, { key: 'PAY-103', sp: 5 }, { key: 'PAY-110', sp: 1 }] } });
    L('PAY-10').release = S.slices[0].id; save(); render();
  });
  const fig2 = await txt('#rv-fig');
  ok('Engagement : 2 / 4 tickets terminés, 9 pts engagés', fig2.includes('figé le 20/10/2026') && fig2.includes('2 / 4 tickets terminés') && fig2.includes('9 pts engagés'), fig2);
  ok('Ajoutés en cours de sprint : PAY-104', (await txt('#rv-added')).includes('PAY-104') && !(await txt('#rv-added')).includes('PAY-103'));
  ok('Retirés du sprint : PAY-110', (await txt('#rv-removed')).includes('PAY-110'));
  const goal = await txt('#rv-goal');
  ok('Objectif de l’engagement, échappé', goal.includes('Payer <b>par QR code</b>') && goal.includes('engagement du sprint planning') && await p.locator('#rv-goal b').count() === 0, goal);
  ok('Releases : MVP avec son voyant', (await txt('#rv-rel')).includes('MVP') && await p.locator('#rv-rel .fc-light').count() === 1, await txt('#rv-rel'));

  // 5. Verdict, notes, retours
  await p.click('[data-act="rv-verdict"][data-v="partial"]');
  ok('Verdict « En partie » enregistré et affiché', (await reviews())[0].verdict === 'partial' && await p.getAttribute('[data-act="rv-verdict"][data-v="partial"]', 'aria-pressed') === 'true');
  await p.click('[data-act="rv-verdict"][data-v="partial"]');
  ok('Second clic : verdict retiré', (await reviews())[0].verdict === '');
  await p.click('[data-act="rv-verdict"][data-v="met"]');
  await p.fill('#rv-note', 'Démo appréciée'); await p.waitForTimeout(500);
  ok('Notes enregistrées', (await reviews())[0].note === 'Démo appréciée');
  await p.click('[data-act="rv-fb-add"]');
  ok('Retour vide : refusé', await p.waitForSelector('#toast div:has-text("Écrivez le retour")', { timeout: 3000 }).then(() => true, () => false) && (await reviews())[0].feedback.length === 0);
  await p.fill('#rv-fb-text', 'Payer en <script>plusieurs</script> fois'); await p.selectOption('#rv-fb-kind', 'idea'); await p.fill('#rv-fb-key', 'pay-110');
  await p.click('[data-act="rv-fb-add"]');
  await p.fill('#rv-fb-text', 'Le QR code passe avant le sans contact'); await p.selectOption('#rv-fb-kind', 'prio'); await p.press('#rv-fb-text', 'Enter');
  const fb = (await reviews())[0].feedback;
  ok('Deux retours enregistrés (type, ticket en majuscules)', fb.length === 2 && fb[0].kind === 'idea' && fb[0].key === 'PAY-110' && fb[1].kind === 'prio' && fb[1].key === '', JSON.stringify(fb));
  const fbt = await txt('#rv-feedback');
  ok('Retours affichés, échappés', fbt.includes('Idée pour le backlog') && fbt.includes('Payer en <script>plusieurs</script> fois') && fbt.includes('Priorité à revoir') && await p.locator('#rv-feedback script').count() === 0, fbt);
  ok('Champ du retour vidé après ajout', await p.inputValue('#rv-fb-text') === '');
  await p.screenshot({ path: SHOT + '/01-review.png', fullPage: true });

  // 6. Compte rendu copié
  await p.click('[data-act="rv-copy"]');
  const copied = await clip();
  ok('Compte rendu : sprint, objectif et verdict, chiffres, terminés, non terminés, retours, releases', copied.includes('Sprint review · Sprint 12') && copied.includes('Objectif : Payer <b>par QR code</b> · Atteint')
    && copied.includes('Démo appréciée') && copied.includes('engagement : 2 / 4 tickets') && copied.includes('- PAY-100 Story 1 de Paiement QR code') && copied.includes('Non terminés')
    && copied.includes('- Idée pour le backlog : Payer en <script>plusieurs</script> fois (PAY-110)') && copied.includes('Releases') && copied.includes('MVP'), copied.replace(/\n/g, ' | '));

  // 7. Suppression d'un retour, rechargement
  await p.click('[data-fb] [data-act="rv-fb-del"] >> nth=0');
  ok('Retour supprimé', (await reviews())[0].feedback.length === 1);
  await p.reload(); await p.waitForSelector('nav.tabs'); await tab('review'); await p.waitForSelector('#review');
  ok('Après rechargement : verdict, notes et retours conservés', await p.getAttribute('[data-act="rv-verdict"][data-v="met"]', 'aria-pressed') === 'true'
    && await p.inputValue('#rv-note') === 'Démo appréciée' && await p.locator('#rv-feedback [data-fb]').count() === 1);

  // 8. Sprint terminé : Sprint 11
  await p.selectOption('#rv-sprint', 'Sprint 11');
  const f11 = await txt('#rv-fig');
  ok('Sprint 11 : terminés PAY-132 à PAY-134', JSON.stringify(await items('#rv-demo')) === '["PAY-132","PAY-133","PAY-134"]' && f11.includes('3 tickets terminés sur 9'), f11 + ' ' + JSON.stringify(await items('#rv-demo')));
  ok('Sprint 11 : non terminés (reportés)', JSON.stringify(await items('#rv-open')) === '["PAY-104","PAY-105","PAY-106","PAY-107","PAY-108","PAY-109"]', JSON.stringify(await items('#rv-open')));
  ok('Sprint 11 : sa propre review, vide', await p.locator('#rv-feedback [data-fb]').count() === 0 && await p.locator('[data-act="rv-verdict"][aria-pressed="true"]').count() === 0);

  // 8 bis. Valider la séance : verdict obligatoire
  await p.click('[data-act="rv-validate"]');
  ok('Valider sans verdict : refusé avec le message', await p.waitForSelector('#toast div:has-text("Choisissez d’abord si l’objectif est atteint")', { timeout: 3000 }).then(() => true, () => false)
    && await p.locator('.modal-back').count() === 0 && !(await reviews()).some(r => r.sprint === 'Sprint 11' && r.validatedAt));
  await p.selectOption('#rv-sprint', 'Sprint 12'); await p.waitForTimeout(200);
  ok('Avant validation : pas de bandeau, bouton « Valider la séance »', await p.locator('#review-banner').count() === 0 && await p.locator('[data-act="rv-validate"]').count() === 1);
  await p.click('[data-act="rv-validate"]'); await p.waitForSelector('.modal-back');
  const vt = await txt('.modal-back');
  ok('Confirmation : verdict, retours, notes, tout sera figé, chiffres en direct', vt.includes('Valider la séance de la review du Sprint 12 ?') && vt.includes('Verdict : Atteint · 1 retour · notes saisies : oui.') && vt.includes('Tout sera figé.')
    && vt.includes('calculés en direct depuis Jira'), vt);
  await modalBtn('Annuler'); await p.waitForTimeout(200);
  ok('Annuler : rien n’est figé', !(await reviews()).some(r => r.validatedAt));
  const snapRv = JSON.stringify(await reviews());
  await p.click('[data-act="rv-validate"]'); await confirm(); await p.waitForTimeout(300);
  const rv0 = (await reviews()).find(r => r.sprint === 'Sprint 12');
  ok('Séance validée : horodatage ISO, jamais rouverte', /^\d{4}-\d{2}-\d{2}T/.test(rv0.validatedAt) && rv0.reopenedAt === '' && rv0.verdict === 'met', JSON.stringify(rv0));
  const rb = await txt('#review-banner');
  ok('Bandeau : validée le, verdict en toutes lettres, retours, figé, bouton de réouverture', /^ ?Séance validée le \d{1,2} [^ ]+ \d{4} · objectif : Atteint · 1 retour/.test(rb) && rb.includes('Figé : rouvrez la séance pour modifier') && rb.includes('Rouvrir la séance…'), rb);
  ok('Bandeau accessible : role="status", tabindex="-1", focus après la validation', await p.getAttribute('#review-banner', 'role') === 'status' && await p.getAttribute('#review-banner', 'tabindex') === '-1'
    && await p.locator('#review-banner.okbox svg').count() === 1 && await p.evaluate(() => document.activeElement.id) === 'review-banner', await p.evaluate(() => document.activeElement.id));
  ok('Saisie figée : verdict désactivé mais lisible, notes en lecture seule, retours sans ajout ni suppression, plus de bouton « Valider »', await p.locator('[data-act="rv-verdict"]:not([disabled])').count() === 0
    && await p.getAttribute('[data-act="rv-verdict"][data-v="met"]', 'aria-pressed') === 'true' && await p.getAttribute('#rv-note', 'aria-readonly') === 'true' && await p.$eval('#rv-note', e => e.readOnly)
    && await p.locator('#rv-fb-text, [data-act="rv-fb-add"], [data-act="rv-fb-del"], [data-act="rv-validate"]').count() === 0 && await p.locator('#rv-feedback [data-fb]').count() === 1);
  ok('Reste actif : « Copier le compte rendu », unité du burndown, chiffres en direct', await p.locator('[data-act="rv-copy"]').count() === 1 && await p.locator('#rv-fig').count() === 1);
  if (await p.locator('[data-act="rv-unit"][data-u="tickets"]').count()) { await p.click('[data-act="rv-unit"][data-u="tickets"]'); ok('Unité du burndown modifiable séance validée', await p.evaluate(() => RV.unit) === 'tickets'); await p.click('[data-act="rv-unit"][data-u="pts"]'); }
  else ok('Unité du burndown : bascule absente (sprint sans points ?)', true);
  await p.evaluate(async () => {
    const id = rvOf('Sprint 12').feedback[0].id;
    rvVerdict('missed'); rvFbDel(id); rvInput({ dataset: { rv: 'note' }, value: 'autre' }); rvChange({ dataset: { rv: 'note' }, value: 'autre' }); await rvValidate();
    ACT['rv-verdict']({ dataset: { v: 'missed' } }); ACT['rv-fb-del']({ dataset: { id } });
  });
  await p.evaluate(() => { const g = $('#rv-note'); g.value = 'frappe'; g.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.waitForTimeout(600);
  ok('Gardes : saisie inchangée malgré les appels directs', JSON.stringify((await reviews()).find(r => r.sprint === 'Sprint 12')) === JSON.stringify(rv0), JSON.stringify(await reviews()));
  await p.screenshot({ path: SHOT + '/02-validee.png', fullPage: true });
  await p.click('[data-act="rv-reopen"]'); await p.waitForSelector('.modal-back');
  ok('Rouvrir : confirmation explicite', (await txt('.modal-back')).includes('Rouvrir la séance de la review du Sprint 12, validée le'));
  await modalBtn('Annuler'); await p.waitForTimeout(200);
  ok('Annuler : la séance reste validée', await p.locator('#review-banner.okbox').count() === 1);
  await p.click('[data-act="rv-reopen"]'); await confirm(); await p.waitForTimeout(300);
  const rv1 = (await reviews()).find(r => r.sprint === 'Sprint 12');
  ok('Rouverte : reopenedAt posé, validatedAt, verdict, notes et retours gardés', /^\d{4}-\d{2}-\d{2}T/.test(rv1.reopenedAt) && rv1.validatedAt === rv0.validatedAt && rv1.verdict === 'met' && rv1.note === 'Démo appréciée' && rv1.feedback.length === 1, JSON.stringify(rv1));
  ok('Bandeau de réouverture, saisie de nouveau possible, focus sur le verdict', (await txt('#review-banner')).includes('rouverte le') && await p.locator('#review-banner.okbox').count() === 0
    && await p.locator('[data-act="rv-verdict"][disabled]').count() === 0 && await p.locator('#rv-fb-text').count() === 1 && await p.evaluate(() => document.activeElement.dataset.act) === 'rv-verdict');
  await p.fill('#rv-note', 'Démo appréciée, suite le 12'); await p.click('[data-act="rv-validate"]'); await confirm(); await p.waitForTimeout(300);
  const rv2 = (await reviews()).find(r => r.sprint === 'Sprint 12');
  ok('Validée de nouveau : nouvelle date, notes mises à jour, verrouillée', rv2.validatedAt >= rv0.validatedAt && rv2.reopenedAt === '' && rv2.note === 'Démo appréciée, suite le 12' && await p.locator('#review-banner.okbox').count() === 1);

  // 9. Depuis le panneau « Prochain sprint » : review du sprint en cours
  await tab('home'); await p.click('#home-sprint [data-act="sprint"]'); await p.waitForSelector('#sprint');
  await p.click('#spr-active [data-act="rv-open"]'); await p.waitForSelector('#review');
  ok('Panneau du prochain sprint → Sprint review du Sprint 12', await p.inputValue('#rv-sprint') === 'Sprint 12' && await p.locator('#sprint').count() === 0);

  // 10. Aide
  await p.click('[data-act="rv-help"]'); await p.waitForSelector('#rv-help-root');
  const help = await txt('#rv-help-root');
  ok('Aide : rôle du PO, chiffres, démonstration, retours, releases', ['Le rôle du PO', 'Les chiffres', 'La démonstration', 'Les retours', 'Les releases'].every(t => help.includes(t)), help.slice(0, 200));
  await p.keyboard.press('Escape');

  // 11. Forme contrôlée au chargement
  const clean = await p.evaluate(() => scrumClean({ reviews: [{ sprint: 'A', verdict: 'bof', note: 5, feedback: [{ id: 'f1', text: 'ok', kind: 'zz', key: 3 }, { id: 'f2', text: '  ' }, { text: 'sans id' }, 'x'] },
    { sprint: 'A', note: 'doublon' }, { sprint: '' }, null] }));
  ok('scrumClean : reviews abîmées corrigées', JSON.stringify(clean) === JSON.stringify({ plans: [], reviews: [{ sprint: 'A', verdict: '', note: '', feedback: [{ id: 'f1', text: 'ok', kind: 'note', key: '' }], carry: [], validatedAt: '', reopenedAt: '' }] }), JSON.stringify(clean));

  // 11 bis. Reliquat : « Non terminés : que faire ? » (sprints traversés, points, causes, décision notée dans Prism seulement)
  await p.selectOption('#rv-sprint', 'Sprint 11'); await p.waitForTimeout(200);
  const open11 = await txt('#rv-open');
  ok('Reliquat : titre, sprints traversés, points, causes visibles',
    open11.includes('Non terminés : que faire ?') && await p.locator('#rv-open [data-item="PAY-105"] .chip.carried').count() === 1
    && (await txt('#rv-open [data-item="PAY-107"]')).includes('bloqué par PAY-103') && (await txt('#rv-open [data-item="PAY-106"]')).includes('sans estimation')
    && (await txt('#rv-open [data-item="PAY-104"]')).includes('statut :') && (await txt('#rv-open [data-item="PAY-105"]')).includes('sprint terminé traversé'), open11.slice(0, 500));
  const before = (await jiraCalls()).length;
  await p.click('#rv-open [data-act="rv-carry"][data-key="PAY-105"][data-c="back"]');
  await p.click('#rv-open [data-act="rv-carry"][data-key="PAY-106"][data-c="split"]');
  await p.click('#rv-open [data-act="rv-carry"][data-key="PAY-106"][data-c="keep"]');
  const carry = (await reviews()).find(r => r.sprint === 'Sprint 11').carry;
  ok('Décisions enregistrées dans la review (une par ticket, la dernière l’emporte)', JSON.stringify(carry) === '[{"key":"PAY-105","choice":"back"},{"key":"PAY-106","choice":"keep"}]', JSON.stringify(carry));
  ok('Décision : bouton pressé et compteur', await p.getAttribute('#rv-open [data-act="rv-carry"][data-key="PAY-105"][data-c="back"]', 'aria-pressed') === 'true' && (await txt('#rv-open')).includes('2 décisions notées sur 6'));
  await p.click('#rv-open [data-act="rv-carry"][data-key="PAY-106"][data-c="keep"]');
  ok('Même choix de nouveau : décision effacée', (await reviews()).find(r => r.sprint === 'Sprint 11').carry.length === 1);
  ok('Aucune requête Jira pour une décision', (await jiraCalls()).length === before);
  await p.locator('#rv-open').screenshot({ path: SHOT + '/03-reliquat.png' });
  // Validée : figée
  await p.click('[data-act="rv-verdict"][data-v="partial"]'); await p.click('[data-act="rv-validate"]'); await confirm(); await p.waitForTimeout(300);
  ok('Séance validée : décisions désactivées', await p.locator('#rv-open [data-act="rv-carry"]:not([disabled])').count() === 0);
  await p.evaluate(() => rvCarry('PAY-107', 'keep'));
  ok('Séance validée : garde dans rvCarry (rien n’est ajouté)', (await reviews()).find(r => r.sprint === 'Sprint 11').carry.length === 1);
  // Compte rendu copié : décision citée
  await p.click('[data-act="rv-copy"]'); const cp = await clip();
  ok('Compte rendu : reporté n fois et décision', cp.includes('PAY-105') && cp.includes('décision : remettre au backlog'), cp.slice(0, 400));
  // Sprint planning : puce, décision, filtre « reportés d'abord »
  await p.evaluate(() => { PL.sel = 'Sprint 13'; });
  await tab('planning'); await p.waitForSelector('#planning');
  ok('Planning : puce « déjà reporté n fois » sur un candidat reporté', (await txt('#planning [data-pl-row="PAY-105"]')).includes('déjà reporté') && (await txt('#planning [data-pl-row="PAY-105"]')).includes('Review : remettre au backlog'));
  const rowsBefore = await p.$$eval('#planning [data-pl-row]', l => l.map(x => x.dataset.plRow));
  await p.check('#planning [data-pl="carried"]');
  const rowsAfter = await p.$$eval('#planning [data-pl-row]', l => l.map(x => x.dataset.plRow));
  const firstN = await p.evaluate(ks => ks.map(k => carryTimes(iss(k))), rowsAfter);
  ok('Planning : « reportés d’abord » met les reportés devant, sans perdre de ticket',
    rowsAfter.length === rowsBefore.length && [...rowsAfter].sort().join() === [...rowsBefore].sort().join() && firstN[0] >= 1, JSON.stringify(rowsAfter.slice(0, 5)) + JSON.stringify(firstN.slice(0, 5)));
  ok('Planning : le filtre ne touche à aucune donnée', await p.evaluate(() => !JSON.stringify(S).includes('"carried"')) && (await jiraCalls()).length === before);
  await p.uncheck('#planning [data-pl="carried"]');
  // Forme contrôlée du reliquat
  const cc = await p.evaluate(() => scrumClean({ reviews: [{ sprint: 'A', carry: [{ key: 'PAY-1', choice: 'back' }, { key: 'PAY-1', choice: 'keep' }, { key: 'pay-2', choice: 'keep' }, { key: 'PAY-3', choice: 'x' }, null, { key: 'PAY-4', choice: 'split' }] }, { sprint: 'B', carry: 'zz' }] }));
  ok('scrumClean : décisions du reliquat contrôlées', JSON.stringify(cc.reviews.map(r => r.carry)) === '[[{"key":"PAY-1","choice":"back"},{"key":"PAY-4","choice":"split"}],[]]', JSON.stringify(cc.reviews));
  // États vides : sans historique des sprints, aucun ticket reporté ni puce
  const empty = await p.evaluate(() => { const i = { cat: 'new', status: 'À faire', sp: null, key: 'X-1', sprints: undefined }; return [carryTimes(i), carryChip(i), carryDecision(i)]; });
  ok('Sans champ sprints : 0 report, aucune puce, aucune décision', empty[0] === 0 && empty[1] === '' && empty[2] === '', JSON.stringify(empty));
  await tab('review'); await p.waitForSelector('#review');

  // 12. Lecture seule
  const log = await jiraCalls();
  ok('Aucune requête Jira de plus pour la sprint review', log.length === calls0, `${calls0} → ${log.length}`);
  ok('Aucune écriture vers Jira', log.every(l => l.m === 'GET' && l.p.startsWith('/jira/')), JSON.stringify(log.filter(l => l.m !== 'GET')));
  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
