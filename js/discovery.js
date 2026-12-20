/* Prism — Onglet Discovery : fiches de cadrage d’une opportunité, avant Jira. */
'use strict';

/* =====================================================================
   Une fiche = une hypothèse (S.discovery) : elle s'ouvre sur sa Test Card (« Nous pensons que… », comment la vérifier,
   ce qu'on mesurera, à quel résultat on aura raison), puis sa Learning Card (ce qu'on a observé, appris, et la suite),
   deux onglets de la fiche (modèle de Strategyzer). Le reste du cadrage (problème, persona, job, résultat visé,
   solution, comportements attendus, hors périmètre, critères de succès, clé Jira) est dans la section repliée
   « Cadrage du problème » (au-dessus des cartes) et « Cadrage de la solution » (sous la Learning Card) : ils alimentent « Copier pour Jira » et le texte envoyé au découpage INVEST.
   Une fiche ancienne peut porter plusieurs hypothèses (f.hypotheses) : un sélecteur H1, H2… les rend toutes lisibles,
   rien n'est perdu. Le type, l'importance et la preuve des hypothèses ne s'affichent plus mais restent dans les données.
   Entretiens cités en preuve (entretiens.js), décision go/no-go, bilan après livraison (étape 5 « Mesurer »,
   quand le ticket Jira lié est terminé dans le backlog lu).
   L'Example Mapping se fait par User Story, en séance de refinement (onglet Refinement, refinement.js).
   Rien n'est écrit dans Jira : la Feature se crée à la main (« Copier pour Jira »).
   ===================================================================== */
const DISC_STATUS = [['explore', 'À explorer'], ['test', 'En test'], ['valid', 'Validée'], ['drop', 'Abandonnée']];
const DISC_TEXT = [
  ['problem', 'Énoncé du problème', 'Quel problème rencontrent les utilisateurs ? Qu’observez-vous aujourd’hui ?'],
  ['persona', 'Persona', 'Pour qui ? ex. Client particulier, achat ponctuel'],
  ['outcome', 'Résultat visé', 'Quel changement mesurable attendez-vous ?'],
  ['solution', 'Solution retenue', 'La piste choisie pour répondre au problème'],
  ['outOfScope', 'Hors périmètre (un point par ligne)', 'Ce que cette idée ne traite pas'],
  ['success', 'Critères de succès (un par ligne)', 'Définis à l’avance : ex. Taux d’abandon < 20 %'],
  // Capacités de la solution, formulées avec un acteur et une action : c'est ce que le découpage INVEST
  // (y compris le moteur local, sans IA) transforme en User Stories
  ['behaviors', 'Comportements attendus (un par ligne)', 'Ce que l’utilisateur pourra faire, ex. :\nLe client doit pouvoir choisir le nombre d’échéances\nLe système doit afficher l’échéancier avant la validation'],
];
// Infobulle de chaque champ de la fiche : la question à se poser, en une phrase
const DISC_FIELD_TIPS = {
  title: 'Ce que vous voulez vérifier, en quelques mots.',
  status: 'Où en est la décision : à explorer, en test, validée (on construit) ou abandonnée (on garde ce qu’on a appris) ?',
  name: 'Comment appeler ce test, pour le retrouver dans l’onglet Expériences ?',
  end: 'Quand rendrez-vous le verdict ? Passé cette date sans verdict, Prism vous le signale.',
  owner: 'Qui mène ce test ?',
  start: 'Quand le test a-t-il commencé ? Il apparaît alors « En cours » dans l’onglet Expériences.',
  text: 'Quelle croyance doit être vraie pour que l’idée vaille la peine ? Une seule affirmation, précise et réfutable.',
  method: 'Quelle expérience, la plus simple et la moins chère possible, permettra de vérifier l’hypothèse ?',
  metric: 'Quel chiffre relèverez-vous pendant le test ?',
  criterion: 'Quel résultat chiffré, fixé avant de lancer le test, vous fera dire que vous aviez raison ?',
  result: 'Qu’avez-vous constaté, chiffres à l’appui ?',
  learned: 'Qu’avez-vous appris, faits à l’appui, que vous ne saviez pas avant le test ?',
  next: 'Que décidez-vous de faire, de changer ou de tester ensuite ?',
  learnedOn: 'Quel jour avez-vous tiré cet enseignement ?',
  problem: 'Que vivent les utilisateurs aujourd’hui, faits à l’appui, sans parler de solution ?',
  persona: 'Pour qui, précisément : qui est concerné, et qui ne l’est pas ?',
  when: 'Dans quelle situation la personne se trouve-t-elle ?',
  want: 'Que cherche-t-elle à faire, indépendamment de votre produit ?',
  so: 'Quel bénéfice en attend-elle ?',
  outcome: 'Quel changement mesurable attendez-vous, chez les utilisateurs ou pour l’entreprise ?',
  solution: 'Quelle piste retenez-vous pour atteindre le résultat visé, et pourquoi celle-ci ?',
  behaviors: 'Qui pourra faire quoi ? Un comportement par ligne, avec un acteur et une action.',
  outOfScope: 'Qu’est-ce que cette idée ne traitera pas, pour couper court aux discussions plus tard ?',
  success: 'Quel chiffre, mesuré après la livraison, vous dira que le résultat visé est atteint ?',
  jiraKey: 'Quelle est la clé du ticket créé dans Jira à partir de cette fiche (ex. PAY-12) ?',
};
// fiche affichée ; fiche envoyée au découpage INVEST ; filtre de la liste (all, test, learned) ; carte affichée (test, learn) ;
// hypothèse affichée (fiche ancienne à plusieurs hypothèses) ; blocs « Cadrage du problème » (ctx) et « Cadrage de la solution » (prep) dépliés
const DISC = { sel: null, cut: null, list: 'all', tab: 'test', hyp: null, ctx: false, prep: false, cards: true };   // ctx : « Cadrage du problème » ; prep : « Cadrage de la solution » ; cards : partie des cartes (Test Card, Learning Card), dépliée par défaut
const discStatus = v => (DISC_STATUS.find(s => s[0] === v) || DISC_STATUS[0])[1];
const discCur = () => S.discovery.find(f => f.id === DISC.sel) || S.discovery[0] || null;
const discOf = k => S.discovery.filter(f => k && discKey(f) === k);
const discLines = s => String(s || '').split(/\r?\n/).map(x => x.trim().replace(/^[-•*]\s*/, '')).filter(Boolean);

// ideaId : idée de l'arbre d'opportunités à laquelle rattacher la fiche (depuis « + Test » de l'onglet Opportunités) ; la fiche s'ouvre alors
function discNew(ideaId) {
  const f = { id: uid(), title: '', problem: '', persona: '', job: { when: '', want: '', so: '' }, outcome: '', solution: '', behaviors: '', outOfScope: '', success: '',
    hypotheses: [], decisions: [], status: 'explore', jiraKey: '', analysisKey: '', created: Date.now(), updated: Date.now() };
  S.discovery.unshift(f); DISC.sel = f.id; DISC.hyp = null; DISC.tab = 'test'; DISC.cards = true;
  const idea = ideaId ? oppOf(ideaId) : null; if (idea && idea.kind === 'idea') idea.fiches.push(f.id);
  save(); if (idea) { drawerKey = null; drawerFrom = null; $('#drawer-root').innerHTML = ''; go('discovery'); } else render();
  const t = $('[data-disc="title"]'); if (t) t.focus();
}
// « Quand…, je veux…, afin de… » : les mots déjà tapés par l'utilisateur ne sont pas doublés
// Sous « Job à accomplir » tant que les trois champs sont vides (à la place d'un tiret isolé)
const DISC_JOB_EMPTY = 'La phrase s’affichera ici dès que vous remplirez « Quand », « Je veux » ou « Afin de ».';
function discJob(j) {
  const w = String(j.when || '').trim().replace(/^quand\s+/i, ''), v = String(j.want || '').trim().replace(/^je veux\s+/i, ''), a = String(j.so || '').trim().replace(/^afin (de |d[’'])\s*/i, '');
  const parts = [w && 'Quand ' + w, v && 'je veux ' + v, a && (/^[aeiouyéèêàâîôûh]/i.test(a) ? 'afin d’' : 'afin de ') + a].filter(Boolean);
  if (!parts.length) return '';
  const s = parts.join(', ').replace(/[\s.]+$/, '');
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}
// Sections de la description de Feature : [titre, texte] ou [titre, liste].
// Les hypothèses confirmées ne vont que dans la copie pour Jira (withHyp), pas dans le texte du découpage INVEST.
// Champs « rules » / « questions » d'une fiche enregistrée avec l'ancien atelier d'affinage : ignorés (gardés tels quels).
function discSections(f, withHyp) {
  const conf = withHyp ? discHyps(f).filter(h => h.verdict === 'confirmed' && String(h.text || '').trim())
    .map(h => String(h.text).trim() + (String(h.result || '').trim() ? ` (${String(h.result).trim()})` : '')
      + (String(h.learned || '').trim() ? ` — Appris : ${String(h.learned).trim()}` : '') + (String(h.next || '').trim() ? ` — Suite : ${String(h.next).trim()}` : '')) : [];
  return [['Problème', f.problem], ['Persona', f.persona], ['Job à accomplir', discJob(f.job || {})], ['Résultat visé', f.outcome], ['Solution retenue', f.solution],
    ['Comportements attendus', discLines(f.behaviors)], ['Hors périmètre', discLines(f.outOfScope)], ['Critères de succès', discLines(f.success)], ['Hypothèses confirmées', conf]]
    .filter(([, v]) => Array.isArray(v) ? v.length : String(v || '').trim());
}
const discText = (f, withHyp) => discSections(f, withHyp).map(([t, v]) => `${t}\n${Array.isArray(v) ? v.map(x => '- ' + x).join('\n') : String(v).trim()}`).join('\n\n');
const discHtml = (f, withHyp) => discSections(f, withHyp).map(([t, v]) => `<h3>${esc(t)}</h3>${Array.isArray(v) ? `<ul>${v.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${esc(String(v).trim()).replace(/\n/g, '<br>')}</p>`}`).join('');
// Copie pour Jira : le titre de la fiche (résumé de la Feature) en première ligne, puis la description
const discTitle = f => String(f.title || '').trim();
const discCopyText = f => (discTitle(f) ? discTitle(f) + '\n\n' : '') + discText(f, true);
const discCopyHtml = f => (discTitle(f) ? `<h2>${esc(discTitle(f))}</h2>` : '') + discHtml(f, true);
const discHead = f => lvl1Label() + ' : ' + (String(f.title || '').trim() || 'Sans titre');

function discCopy() {
  const f = discCur(); if (!f) return;
  if (!discSections(f, true).length) return toast('La fiche est vide : rien à copier', 'err');
  copyRich(discCopyHtml(f), discCopyText(f)).then(() => toast(`Titre et description du ticket ${lvl1Label()} copiés : collez-les dans Jira`, 'ok')).catch(() => toast('Copie impossible', 'err'));
}
// Envoie le texte de la fiche au découpage INVEST ; retrouve le découpage déjà fait.
// Avec une clé Jira sur la fiche, la saisie commence par cette clé (le ticket est alors lu dans Jira, son titre s'affiche) ; sans clé, c'est le titre de la fiche qui sert de titre.
/* Clé Jira de la fiche : saisie normalisée (espaces retirés, majuscules) ; seule une clé de la forme d'une clé de ticket (PAY-12) est liée.
   Une saisie invalide reste dans f.jiraKey pour être corrigée, mais rien ne s'en sert : frise, bilan, fil rouge, rappels lisent discKey(). */
const DISC_KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;
const discKeyNorm = v => String(v == null ? '' : v).replace(/\s+/g, '').toUpperCase();
const discKey = f => { const k = discKeyNorm(f && f.jiraKey); return DISC_KEY_RE.test(k) ? k : ''; };
const discKeyBad = f => !!discKeyNorm(f && f.jiraKey) && !discKey(f);
// Autres fiches non abandonnées liées au même ticket (signalé, jamais bloqué : un ticket peut nourrir deux hypothèses)
const discDupes = f => { const k = discKey(f); return k ? S.discovery.filter(x => x && x !== f && x.status !== 'drop' && discKey(x) === k) : []; };
const discHeads = f => [discKey(f) ? discKey(f) + ' · ' + discHead(f) : '', discHead(f)].filter(Boolean);   // débuts possibles du texte envoyé au découpage
function discCut() {
  const f = discCur(); if (!f) return;
  if (!discSections(f).length) { DISC.prep = true; render(); const t = $('#disc-behaviors'); if (t) t.focus(); return toast('Rien à découper : renseignez le contexte de la fiche (au moins les comportements attendus)', 'err'); }
  if (IV.running) { toast('Une analyse est déjà en cours dans le Découpage INVEST', 'err'); return go('invest'); }
  const head = discHeads(f)[0], text = head + '\n\n' + discText(f), pk = discCutKey(f), prev = pk && analysesOf(pk);
  DISC.cut = { id: f.id, head };
  IV.input = text; IV.picked = {}; ivResetUi();
  IV.cur = prev ? Object.assign({}, prev, { stories: prev.stories.map(upgradeStory), ficheId: f.id }) : null;
  const when = prev ? new Date(prev.savedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
  IV.msg = { kind: 'info', text: !prev ? `Texte de la fiche « ${f.title || 'Sans titre'} » repris${discKey(f) ? ` avec sa clé Jira ${discKey(f)}` : ' en description libre'} : complétez-le si besoin, puis lancez « Générer les User Stories ».`
    : prev.input === text ? `Découpage de la fiche « ${f.title || 'Sans titre'} » du ${when}.`
    : `La fiche a changé depuis son découpage du ${when} : le texte ci-dessus est à jour, relancez « Générer les User Stories » pour refaire le découpage.` };
  go('invest');
}
// Appelée par le découpage INVEST à la fin d'une analyse : relie l'analyse à la fiche qui l'a lancée, par l'identifiant de la fiche
// (jamais par une clé « libre »), et donne à une saisie libre le titre de la fiche. Enregistre l'analyse.
// Renvoie la phrase à ajouter au message de fin d'analyse ('' si l'analyse ne vient pas d'une fiche).
function discLinkAnalysis(input, key) {
  const c = DISC.cut; if (!c || !String(input || '').startsWith(c.head) || !IV.cur) return '';
  const f = S.discovery.find(x => x.id === c.id); if (!f) return '';
  IV.cur.ficheId = f.id;
  const r = IV.cur.result = IV.cur.result || {};
  if (!r.title || r.title === 'Feature saisie libre') r.title = f.title || 'Sans titre';
  f.analysisKey = key; saveAnalysis();
  const t = f.title || 'Sans titre', miss = discMissing(f);
  return miss.length ? `Découpage rattaché à la fiche « ${t} » ; reste à compléter : ${miss.join(', ')}.` : `Fiche « ${t} » : Discovery terminée.`;
}
// Ouvre une fiche sur sa Test Card (ou sur la Learning Card d'une hypothèse déjà tranchée, hid : hypothèse précise)
function discSel(id, hid) {
  DISC.sel = id; DISC.hyp = hid || null; DISC.tab = 'test'; DISC.cards = true;
  const f = S.discovery.find(x => x.id === id), h = f && hid && discHyps(f).find(x => x.id === hid);
  if (h && !discHypOpen(h)) DISC.tab = 'learn';
  render();
}
function discOpen(id, hid) { drawerKey = null; drawerFrom = null; $('#drawer-root').innerHTML = ''; DISC.sel = id; DISC.hyp = hid || null; DISC.tab = 'test'; DISC.cards = true; const f = S.discovery.find(x => x.id === id), h = f && hid && discHyps(f).find(x => x.id === hid); if (h && !discHypOpen(h)) DISC.tab = 'learn'; go('discovery'); }
async function discDelete() {
  const f = discCur(); if (!f) return;
  if (!await confirmBox(`Supprimer la fiche « ${f.title || 'Sans titre'} » ?\nLe découpage INVEST éventuel reste dans les analyses enregistrées.`)) return;
  S.discovery = S.discovery.filter(x => x !== f); oppForget(f.id); DISC.sel = null; DISC.hyp = null; save(); render();
}
// Saisie : enregistrée pendant la frappe, sans redessiner l'onglet (le curseur reste en place)
function discInput(el) {
  const f = discCur(), k = el.dataset.disc; if (!f || k === 'status') return;   // statut : à « change » (décision éventuelle)
  if (['when', 'want', 'so'].includes(k)) { f.job = f.job || {}; f.job[k] = el.value; const j = $('#disc-job'); if (j) j.textContent = discJob(f.job) || DISC_JOB_EMPTY; }
  else { if (k === 'success') discRevFollow(f, f.success, el.value); f[k] = el.value; }
  f.updated = Date.now(); saveSoon(); discCutPaint(f); discCtxPaint(f);
  if (k === 'title') { const t = $(`.disc-item[data-id="${CSS.escape(f.id)}"] .disc-t`); if (t) t.textContent = f.title || 'Sans titre'; }
}
function discChange(el) {
  const f = discCur(), k = el.dataset.disc; if (!f) return;
  if (k === 'jiraKey') {
    discKeySet(f, el.value); el.value = f.jiraKey; discCtxPaint(f);
    discKeyPaint(f); discRevPaint(f);
    return;
  }
  if (k === 'success') { save(); discRevPaint(f); return; }   // critères de succès : le bilan suit
  if (k === 'status') {
    // Validée ou Abandonnée : la décision se note (raison, date, hypothèses) ; Annuler remet l'ancien statut
    if (['valid', 'drop'].includes(el.value) && el.value !== f.status) return discDecide(f, el.value, el);
    f.status = el.value; save(); render(); return;
  }
  save();
}
/* ---- Lier la fiche à un ticket du backlog lu (issue #197) ----
   Liste construite sur les tickets déjà lus (S.issues de l'équipe affichée) : aucun appel réseau, rien n'est écrit dans Jira.
   Tickets du niveau Feature de l'équipe (type de lvl1Label(), niveau 1) ; à défaut, tous les tickets sans parent.
   Le choix passe par discKeySet, comme la saisie à la main : mêmes contrôles de forme et de doublon. */
const DISC_PICK_MAX = 60;
function discKeySet(f, v) { f.jiraKey = discKeyNorm(v); f.updated = Date.now(); save(); }
const discBacklogRead = () => Object.keys(S.issues || {}).length > 0;
function discPickList() {
  const all = Object.values(S.issues || {}).filter(i => i && i.key && !i.subtask), l1 = lvl1Label();
  const lvl = all.filter(i => i.level === 1 && i.type === l1), list = lvl.length ? lvl : all.filter(i => !i.parent);
  const num = k => +String(k).split('-').pop() || 0;
  return list.map(i => ({ i, fiches: discOf(i.key).filter(x => x.status !== 'drop') }))
    .sort((a, b) => !!a.fiches.length - !!b.fiches.length || num(b.i.key) - num(a.i.key) || a.i.key.localeCompare(b.i.key));
}
const discPickNorm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function discPickRows(f, q) {
  const n = discPickNorm(q).trim(), all = discPickList();
  const hit = !n ? all : all.filter(x => discPickNorm(x.i.key + ' ' + x.i.summary).includes(n));
  const rows = hit.slice(0, DISC_PICK_MAX).map(({ i, fiches }) => { const other = fiches.filter(x => x !== f), mine = discKey(f) === i.key;
    return `<li><button type="button" class="disc-pick-i${mine ? ' on' : ''}" data-key="${esc(i.key)}"${mine ? ' aria-current="true"' : ''}>${typeBadge(i)} <b>${esc(i.key)}</b> · ${esc(short(i.summary, 90))} ${stBadge(i)}${mine ? ' <span class="muted">(clé actuelle)</span>' : ''}${other.length ? ` <span class="disc-pick-has">déjà liée à ${other.map(x => `« ${esc(x.title || 'Sans titre')} »`).join(', ')}</span>` : ''}</button></li>`; }).join('');
  const free = hit.filter(x => !x.fiches.length).length;
  const cnt = !hit.length ? (n ? 'Aucun ticket ne correspond à la recherche.' : `Aucun ticket ${lvl1Label()} dans le backlog lu.`)
    : `${plural(hit.length, 'ticket')}${n ? ' trouvé' + sx(hit.length) : ''}, dont ${free} sans fiche${hit.length > DISC_PICK_MAX ? ` : les ${DISC_PICK_MAX} premiers affichés, précisez la recherche` : ''}.`;
  return { rows, cnt };
}
function discPick() {
  const f = discCur(); if (!f) return;
  if (!discBacklogRead()) return toast('Le backlog n’a pas encore été lu : synchronisez-le (Configuration), ou saisissez la clé à la main.', 'err');
  const lab = lvl1Label();
  const m = modal(`Lier la fiche à un ticket ${lab}`, `<p class="muted" style="margin:0 0 8px">Tickets ${esc(lab)} du backlog lu, ceux sans fiche d’abord. Le choix remplit la clé de la fiche, comme une saisie à la main ; rien n’est écrit dans Jira.</p>
    <label class="f" for="disc-pick-q">Chercher par clé ou par titre</label><input type="search" class="f-input" id="disc-pick-q" autocomplete="off" placeholder="ex. PAY-12 ou paiement">
    <p class="muted" id="disc-pick-n" aria-live="polite" style="margin:6px 0"></p><ul class="disc-pick" id="disc-pick-list" aria-label="Tickets ${esc(lab)}"></ul>`, [{ label: 'Annuler' }]);
  m.classList.add('disc-pick-modal');
  const q = $('#disc-pick-q', m), paint = () => { const r = discPickRows(f, q.value); $('#disc-pick-list', m).innerHTML = r.rows; $('#disc-pick-n', m).textContent = r.cnt; };
  q.addEventListener('input', paint);
  $('#disc-pick-list', m).addEventListener('click', e => {
    const b = e.target.closest('.disc-pick-i'); if (!b) return;
    const was = discKey(f); discKeySet(f, b.dataset.key); m._close(); render();
    toast(was === b.dataset.key ? `Clé ${b.dataset.key} inchangée` : `Fiche liée à ${b.dataset.key}`, 'ok');
  });
  paint(); q.focus();
}
function discUnlink() {
  const f = discCur(); if (!f || !discKeyNorm(f.jiraKey)) return;
  const was = discKeyNorm(f.jiraKey); discKeySet(f, ''); render(); toast(`Fiche déliée de ${was}`, 'ok');
}
function discKeyActHTML(f) {
  const ok = discBacklogRead();
  return `<button type="button" class="btn small" data-act="disc-pick"${ok ? ` title="Choisir le ticket ${esc(lvl1Label())} dans le backlog lu (lecture seule)"` : ' aria-disabled="true" title="Le backlog n’a pas encore été lu : synchronisez-le, ou saisissez la clé à la main"'}>Lier à un ticket du backlog…</button>${discKeyNorm(f.jiraKey) ? ' <button type="button" class="btn small" data-act="disc-unlink" title="Retirer la clé Jira de la fiche (rien n’est modifié dans Jira)">Délier</button>' : ''}`;
}
// « Prête pour le backlog » : rubriques de la description encore vides sur une fiche validée (calculé, jamais bloquant)
const DISC_READY = [['solution', 'solution retenue'], ['behaviors', 'comportements attendus'], ['outOfScope', 'hors périmètre'], ['success', 'critères de succès']];
const discReadyMiss = f => DISC_READY.filter(([k]) => !String(f[k] || '').trim()).map(([, l]) => l);
function discReadyHTML(f) {
  if (!f || f.status !== 'valid' || discDone(f)) return '';
  const miss = discReadyMiss(f);
  return miss.length ? `<p class="disc-ready" id="disc-ready">${ico('warn')} <b>Pas encore prête pour le backlog</b> : il manque ${esc(miss.join(', '))}. Vous pouvez tout de même copier ou découper.</p>`
    : `<p class="disc-ready ok" id="disc-ready">${ico('check')} <b>Prête pour le backlog</b> : les quatre rubriques de la description sont renseignées.</p>`;
}
// Fiches validées qui attendent encore leur ticket (Accueil, Plan d'exploration) : liens directs vers chacune
const discWaiting = () => S.discovery.filter(f => f && f.status === 'valid' && !discKey(f));
function discWaitingHTML(id) {
  const l = discWaiting(); if (!l.length) return '';
  const n = l.length, shown = l.slice(0, 5);
  return `<p class="disc-wait" id="${esc(id)}">${ico('info')} ${n > 1 ? `${n} fiches validées attendent leur` : '1 fiche validée attend son'} ticket ${esc(lvl1Label())} : ${shown.map(f => `<button type="button" class="link" data-act="disc-open" data-id="${esc(f.id)}">« ${esc(f.title || 'Sans titre')} »</button>`).join(', ')}${n > shown.length ? ` et ${n - shown.length} autre${n - shown.length > 1 ? 's' : ''}` : ''}.</p>`;
}
// Champ de la clé : invalide signalé à l'aide technique, message sous le champ (zone annoncée)
function discKeyPaint(f) {
  const j = $('#disc-jira'); if (j) j.innerHTML = discJiraHTML(f);
  const a = $('#disc-key-act'); if (a) a.innerHTML = discKeyActHTML(f);
  const el = $('#disc-jiraKey'); if (el) { if (discKeyBad(f)) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); }
}
function discJiraHTML(f) {
  const raw = discKeyNorm(f.jiraKey), k = discKey(f);
  if (raw && !k) return `<span class="disc-key-err">${ico('warn')} « ${esc(raw)} » n’a pas la forme d’une clé Jira : projet en majuscules, tiret, numéro (ex. PAY-12). Elle n’est pas liée à la fiche tant qu’elle n’est pas corrigée.</span>`;
  if (!raw) return `<span class="muted">Créez le ticket ${esc(lvl1Label())} dans Jira (« Copier pour Jira »), puis saisissez sa clé : son détail affichera un lien vers cette fiche.</span>`;
  const i = iss(k), dup = discDupes(f);
  const main = i ? `<button class="link" data-act="open" data-key="${esc(i.key)}">${typeBadge(i)} ${esc(i.key)} · ${esc(i.summary)}</button> ${stBadge(i)}`
    : `<span class="muted">${esc(k)} n’est pas dans le backlog synchronisé : vérifiez la clé, ou synchronisez le backlog.</span>`;
  return main + (!dup.length ? '' : `<p class="disc-key-dup">${ico('warn')} ${esc(k)} est déjà ${dup.length > 1 ? `liée à ${dup.length} autres fiches` : 'liée à une autre fiche'} : ${dup.map(x => `<button type="button" class="link" data-act="disc-open" data-id="${esc(x.id)}" title="Ouvrir cette fiche">« ${esc(x.title || 'Sans titre')} »</button>`).join(', ')}. Gardez-la si le même ticket répond aux deux hypothèses.</p>`);
}

/* ---- Export et import de fiches (fichier JSON à partager) ----
   Seuls les champs de la fiche voyagent : ni identifiant, ni lien vers un découpage de ce poste.
   À l'import, chaque fiche est ajoutée (jamais écrasée) et ses valeurs sont contrôlées. */
const DISC_FIELDS = ['title', 'problem', 'persona', 'outcome', 'solution', 'behaviors', 'outOfScope', 'success'];
const discSlug = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'fiche';
function discExport() {
  const f = discCur(); if (!f) return;
  const j = f.job || {};
  const out = { ...Object.fromEntries(DISC_FIELDS.map(k => [k, f[k] || ''])), job: { when: j.when || '', want: j.want || '', so: j.so || '' }, status: f.status || 'explore', jiraKey: discKey(f),
    hypotheses: discHyps(f).map(h => ({ id: h.id, ...Object.fromEntries(DISC_HYP_TEXT.map(k => [k, h[k] || ''])), ...Object.fromEntries(DISC_HYP_DATES.map(k => [k, isDate(h[k]) ? h[k] : ''])), type: h.type, importance: h.importance, evidence: h.evidence, cost: discLevel(DISC_COST, h.cost), reliab: discLevel(DISC_RELIAB, h.reliab), verdict: h.verdict })),
    decisions: discDecs(f).map(d => ({ status: d.status, date: d.date || '', reason: d.reason || '', hyps: Array.isArray(d.hyps) ? d.hyps : [] })), review: discRev(f) };
  download(new Blob([JSON.stringify({ app: 'outil-po', type: 'fiche-cadrage', version: 1, exported: new Date().toISOString(), fiches: [out] }, null, 2)], { type: 'application/json' }),
    `fiche-cadrage-${discSlug(f.title)}.json`);
  toast('Fiche exportée', 'ok');
}
const discStr = v => typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 20000) : '';
const discObjs = v => (Array.isArray(v) ? v : []).filter(o => o && typeof o === 'object' && !Array.isArray(o)).slice(0, 100);
const discOneOf = (list, v) => list.some(s => s[0] === v) ? v : list[0][0];   // valeur connue, sinon la première de la liste
function discClean(x) {
  const j = x.job && typeof x.job === 'object' ? x.job : {}, key = discKeyNorm(discStr(x.jiraKey));
  // Hypothèses : nouveaux identifiants ; les décisions gardent leurs liens vers les hypothèses du même fichier
  const ids = new Map();
  const hypotheses = discObjs(x.hypotheses).map(h => {
    const id = uid(); if (typeof h.id === 'string') ids.set(h.id, id);
    return { id, ...Object.fromEntries(DISC_HYP_TEXT.map(k => [k, discStr(h[k])])), ...Object.fromEntries(DISC_HYP_DATES.map(k => [k, isDate(h[k]) ? h[k] : ''])), type: discOneOf(DISC_HYP_TYPES, h.type),
      importance: discOneOf(DISC_IMP, h.importance), evidence: discOneOf(DISC_EVI, h.evidence), cost: discLevel(DISC_COST, h.cost), reliab: discLevel(DISC_RELIAB, h.reliab), verdict: discOneOf(DISC_VERDICTS, h.verdict) };
  });
  const decisions = discObjs(x.decisions).filter(d => d.status === 'valid' || d.status === 'drop').map(d => ({ id: uid(), status: d.status,
    date: typeof d.date === 'string' && isDate(d.date) ? d.date : '', reason: discStr(d.reason),
    hyps: (Array.isArray(d.hyps) ? d.hyps : []).filter(h => typeof h === 'string' && ids.has(h)).map(h => ids.get(h)), at: Date.now() }));
  return { id: uid(), ...Object.fromEntries(DISC_FIELDS.map(k => [k, discStr(x[k])])), job: { when: discStr(j.when), want: discStr(j.want), so: discStr(j.so) },
    hypotheses, decisions, review: discRev(x), status: DISC_STATUS.some(s => s[0] === x.status) ? x.status : 'explore', jiraKey: DISC_KEY_RE.test(key) ? key : '',
    analysisKey: '', created: Date.now(), updated: Date.now() };
}
async function discImport(file) {
  const bad = 'Ce fichier n’est pas une fiche de cadrage exportée par Prism';
  let data; try { data = JSON.parse(await file.text()); } catch { return toast(bad, 'err'); }
  const list = data && data.app === 'outil-po' && data.type === 'fiche-cadrage' && Array.isArray(data.fiches) ? data.fiches.filter(x => x && typeof x === 'object') : [];
  if (!list.length) return toast(bad, 'err');
  const added = list.slice(0, 200).map(discClean);
  S.discovery.unshift(...added); DISC.sel = added[0].id; save(); render();
  toast(`${plural(added.length, 'fiche')} importée${sx(added.length)}`, 'ok');
}

/* Fiches au chargement de l'état (démarrage, restauration, reprise d'une synchronisation) : forme contrôlée sans rien perdre.
   Entrées qui ne sont pas des objets écartées (comptées dans bad.n) ; champ texte présent mais mal typé ramené à du texte
   (nombre gardé en texte, sauf clé Jira et date ; sinon '') ; job, hypothèses, décisions, bilan et listes d'identifiants ramenés à leur forme ; statut inconnu → « À explorer ».
   Identifiants de fiches et d'hypothèses uniques sur l'ensemble des fiches : le premier garde le sien (les liens qui le désignent
   continuent de viser cette fiche ou cette hypothèse), les suivants en reçoivent un nouveau. Une donnée saine n'est pas modifiée
   (champ absent laissé absent, aucune troncature) et la remise en forme est stable : appliquée deux fois, elle ne change plus rien. */
function discLoadClean(v, bad) {
  const o = x => x && typeof x === 'object' && !Array.isArray(x);
  // num : un nombre se lit comme du texte (titre, champ saisi) ; sans num (clé Jira, date), seule une chaîne est gardée
  const txt = (r, k, num = true) => { if (k in r && typeof r[k] !== 'string') r[k] = num && typeof r[k] === 'number' ? String(r[k]) : ''; };
  const objs = x => { const a = Array.isArray(x) ? x : [], k = a.filter(o); bad.n += a.length - k.length; return k; };
  const strs = x => (Array.isArray(x) ? x : []).filter(s => typeof s === 'string');
  const fresh = (seen, id) => { id = typeof id === 'string' && id ? id : typeof id === 'number' ? String(id) : ''; if (!id || seen.has(id)) id = uid(); seen.add(id); return id; };
  const seenF = new Set(), seenH = new Set();
  return objs(v).map(x => {
    const f = Object.assign({}, x, { id: fresh(seenF, x.id) });
    DISC_FIELDS.forEach(k => txt(f, k)); ['jiraKey', 'analysisKey'].forEach(k => txt(f, k, false));
    if ('job' in f) { f.job = Object.assign({}, o(f.job) ? f.job : {}); ['when', 'want', 'so'].forEach(k => txt(f.job, k)); }
    if (!DISC_STATUS.some(s => s[0] === f.status)) f.status = 'explore';
    if ('hypotheses' in f) f.hypotheses = objs(f.hypotheses).map(h => {
      const r = Object.assign({}, h, { id: fresh(seenH, h.id) });
      DISC_HYP_TEXT.forEach(k => txt(r, k)); DISC_HYP_DATES.forEach(k => txt(r, k, false));
      if ('interviews' in r) r.interviews = strs(r.interviews);
      return r;
    });
    if ('decisions' in f) f.decisions = objs(f.decisions).map(d => { const r = Object.assign({}, d); txt(r, 'reason'); ['status', 'date'].forEach(k => txt(r, k, false)); if ('hyps' in r) r.hyps = strs(r.hyps); return r; });
    if ('review' in f) f.review = objs(f.review);
    return f;
  });
}

/* ---- Hypothèse de la fiche : Test Card puis Learning Card ----
   Test Card : nom du test, échéance, responsable, « Nous pensons que… », « Pour le vérifier, nous allons… » (coût et fiabilité
   des données), « Et nous mesurerons… », « Nous aurons raison si… » (fixé avant le test). Learning Card : « Nous avons observé… »,
   « Nous en avons appris que… », « Donc, nous allons… », date de l'apprentissage et verdict. Le type, l'importance et la preuve
   (fiches anciennes) ne s'affichent plus mais restent dans les données et dans l'export. */
const DISC_HYP_TYPES = [['desir', 'Désirabilité'], ['viab', 'Viabilité'], ['faisa', 'Faisabilité'], ['usab', 'Utilisabilité']];
const DISC_IMP = [['low', 'Faible'], ['high', 'Forte']];
const DISC_EVI = [['weak', 'Faible'], ['strong', 'Solide']];
const DISC_COST = [['low', 'Faible'], ['mid', 'Moyen'], ['high', 'Élevé']];
const DISC_RELIAB = [['low', 'Faible'], ['mid', 'Moyenne'], ['high', 'Forte']];
const DISC_VERDICTS = [['open', 'À tester'], ['confirmed', 'Confirmée'], ['refuted', 'Infirmée'], ['inconclusive', 'Non concluante']];
// name, owner, metric : Test Card ; learned / next : Learning Card ; tous absents des fiches anciennes
const DISC_HYP_TEXT = ['text', 'method', 'criterion', 'result', 'learned', 'next', 'name', 'owner', 'metric'];
// Début et fin prévue du test (AAAA-MM-JJ) : un test est « en cours » dès qu'il a un début (experiences.js) ; learnedOn : jour de l'apprentissage
const DISC_HYP_DATES = ['start', 'end', 'learnedOn'];
const discHyps = f => Array.isArray(f && f.hypotheses) ? f.hypotheses.filter(h => h && typeof h === 'object') : [];
const discDecs = f => Array.isArray(f && f.decisions) ? f.decisions : [];
const discLabel = (list, v) => (list.find(s => s[0] === v) || list[0])[1];
const discLevel = (list, v) => list.some(s => s[0] === v) ? v : '';   // valeur connue, sinon vide (coût, fiabilité : optionnels)
const discHypOf = id => { const f = discCur(); return f && discHyps(f).find(h => h.id === id); };
// Hypothèse affichée : celle choisie dans la fiche, sinon la première
function discHypCur(f) { const hs = discHyps(f); return hs.find(h => h.id === DISC.hyp) || hs[0] || null; }
function discHypNew() {
  return { id: uid(), text: '', type: 'desir', importance: 'low', evidence: 'weak', name: '', owner: '', method: '', cost: '', reliab: '', metric: '', criterion: '', result: '', learned: '', next: '',
    start: '', end: '', learnedOn: '', verdict: 'open' };
}
// Test lancé (début saisi) dont le verdict reste à rendre ; alertes : lancé sans critère, fin prévue passée
const discHypOpen = h => !h.verdict || h.verdict === 'open';
const discHypRunning = h => discHypOpen(h) && isDate(h.start);
const discHypLate = h => discHypOpen(h) && isDate(h.end) && h.end < todayS();
// Hypothèse vide (la Test Card d'une fiche neuve, pas encore remplie) : ni reprise dans les tableaux ni comptée
const discHypBlank = h => discHypOpen(h) && !DISC_HYP_TEXT.some(k => String(h[k] || '').trim()) && !DISC_HYP_DATES.some(k => isDate(h[k]));
// Test Card écrite, sans verdict : l'alerte non bloquante d'une fiche validée
const discNoVerdict = f => discHyps(f).filter(h => discHypOpen(h) && String(h.text || '').trim()).length;
const discNoVerdictTxt = n => `${n} Test Card${n > 1 ? 's' : ''} sans verdict`;
/* Apprentissage sans suite (calcul pur, jamais stocké, jamais bloquant) : verdict rendu depuis au moins DISC_NOFOLLOW jours ouvrés
   (date de l'apprentissage `learnedOn` : sans elle, rien), fiche ni abandonnée ni validée, aucune décision sur la fiche, et aucune suite :
   ni autre Test Card à tester dans la fiche, ni autre fiche non abandonnée sur la même idée du plan d'exploration qui reste à tester
   (Test Card vide ou fiche sans hypothèse comprises : la fiche créée par « Nouvelle hypothèse depuis cet apprentissage » compte),
   ni autre apprentissage plus récent. Renvoie l'âge en jours ouvrés, sinon null. */
const DISC_NOFOLLOW = 5;
const discFicheOf = h => S.discovery.find(f => f && discHyps(f).includes(h)) || null;
function discHypNoFollow(h, f) {
  f = f || discFicheOf(h);
  if (!f || f.status === 'drop' || f.status === 'valid' || discHypOpen(h) || !isDate(h.learnedOn) || discDecs(f).length) return null;
  const age = workDays(h.learnedOn, todayS()); if (age < DISC_NOFOLLOW) return null;
  const later = x => discHypOpen(x) || (isDate(x.learnedOn) && x.learnedOn > h.learnedOn);
  if (discHyps(f).some(x => x !== h && later(x))) return null;
  const idea = typeof oppIdeaOfFiche === 'function' ? oppIdeaOfFiche(f.id) : null;
  if (idea && idea.fiches.some(id => { const g = S.discovery.find(y => y && y.id === id); if (!g || g === f || g.status === 'drop') return false;
    const hs = discHyps(g); return !hs.length || hs.some(later); })) return null;
  return age;
}
// Texte sans contenu d'hypothèse ni d'entretien : l'étiquette Hn et le verdict
function discNoFollowTxt(h, f) {
  const age = discHypNoFollow(h, f); if (age === null) return '';
  const n = discHyps(f || discFicheOf(h)).indexOf(h) + 1, v = { confirmed: 'confirmée', refuted: 'infirmée' }[h.verdict] || 'non concluante';
  return `H${n} ${v} il y a ${age} jour${age > 1 ? 's' : ''} ouvré${age > 1 ? 's' : ''}, sans suite : testez une autre hypothèse, prenez une décision sur la fiche ou abandonnez-la`;
}
function discHypAlerts(h, f) {
  return [discHypRunning(h) && !String(h.criterion || '').trim() && 'Test lancé sans critère de réussite : fixez-le avant de regarder les résultats',
    discHypLate(h) && `Date de fin passée sans verdict (fin prévue le ${frDate(h.end)}) : rendez le verdict ou prolongez le test`,
    discNoFollowTxt(h, f)].filter(Boolean);
}
// Nouvelle fiche rattachée à la même idée du plan, titrée par la seule « décision » (next) de la Learning Card : jamais de propos d'entretien
function discNextFrom(fid, hid) {
  const f = S.discovery.find(x => x.id === fid), h = f && discHyps(f).find(x => x.id === hid); if (!h) return;
  const idea = oppIdeaOfFiche(f.id);
  discNew(idea ? idea.id : undefined);
  const g = S.discovery[0]; g.title = String(h.next || '').trim().slice(0, 200); save();
  discOpen(g.id); const t = $('[data-disc="title"]'); if (t) t.focus();
}
const discHypAlertsHTML = h => discHypAlerts(h).map(t => `<p class="disc-hyp-alert">${ico('warn')} ${esc(t)}</p>`).join('');
function discHypAlertPaint(h) { const el = $(`[data-alerts="${CSS.escape(h.id)}"]`); if (el) el.innerHTML = discHypAlertsHTML(h); }

// Hypothèse ajoutée à la fiche (une fiche en porte une ; les anciennes en ont parfois plusieurs, voir le sélecteur)
function discHypAdd() {
  const f = discCur(); if (!f) return;
  const h = discHypNew(); f.hypotheses = discHyps(f).concat(h);
  f.updated = Date.now(); DISC.hyp = h.id; DISC.tab = 'test'; DISC.cards = true; save(); render();
  const t = $('[data-hyp="text"]'); if (t) t.focus();
}
async function discHypDel(id) {
  const f = discCur(), i = discHyps(f).findIndex(h => h.id === id); if (i < 0) return;
  if (!await confirmBox(`Supprimer l’hypothèse H${i + 1}, sa Test Card et sa Learning Card ?`)) return;
  f.hypotheses = discHyps(f).filter(h => h.id !== id); DISC.hyp = null; f.updated = Date.now(); save(); render();
}
function discHypSel(id) { DISC.hyp = id; render(); }
// Texte : enregistré pendant la frappe, sans redessiner (le texte de l'hypothèse est repris en citation dans la Learning Card)
function discHypInput(el) {
  const h = discHypOf(el.dataset.id), k = el.dataset.hyp; if (!h || !DISC_HYP_TEXT.includes(k)) return;
  h[k] = el.value; discCur().updated = Date.now(); saveSoon();
  if (k === 'text') { const q = $('#disc-quote'); if (q) q.innerHTML = discQuoteHTML(h); }
}
function discHypChange(el) {
  const h = discHypOf(el.dataset.id), k = el.dataset.hyp; if (!h) return;
  if (k === 'cite') { if (el.value) itwCite(discCur(), h, el.value); return; }   // entretien cité en preuve (entretiens.js)
  if (DISC_HYP_DATES.includes(k)) {
    const v = isDate(el.value) ? el.value : '', o = Object.assign({}, h, { [k]: v });
    if (k !== 'learnedOn' && isDate(o.start) && isDate(o.end) && o.end < o.start) { el.value = h[k] || ''; discDatePaint(el); return toast('La fin prévue ne peut pas être avant le début du test', 'err'); }
    h[k] = v; discCur().updated = Date.now(); save(); discDatePaint(el); discHypAlertPaint(h); discTestSumPaint(h); discChipsPaint(discCur()); return;
  }
  if (DISC_HYP_TEXT.includes(k)) { h[k] = el.value; save(); if (k === 'criterion') discHypAlertPaint(h); }
}
// Boutons Faible / Moyen / Élevé (coût, fiabilité) et verdict : un second clic sur le choix actif l'enlève
function discSeg(a) {
  const f = discCur(), h = discHypOf(a.dataset.id), k = a.dataset.k, v = a.dataset.v; if (!f || !h || !['cost', 'reliab', 'verdict'].includes(k)) return;
  const was = h[k] === v;
  if (k === 'verdict') {
    h.verdict = was ? 'open' : discOneOf(DISC_VERDICTS, v);
    if (!discHypOpen(h) && !isDate(h.learnedOn)) h.learnedOn = todayS();
  } else h[k] = was ? '' : discLevel(k === 'cost' ? DISC_COST : DISC_RELIAB, v);
  f.updated = Date.now(); save(); render();
  const b = $(`[data-act="disc-seg"][data-k="${k}"][data-v="${v}"][data-id="${CSS.escape(h.id)}"]`); if (b) b.focus();
}
function discTestSum(h) {
  return isDate(h.start) ? `Test lancé le ${frDate(h.start)}${isDate(h.end) ? ` · fin prévue le ${frDate(h.end)}` : ''}` : isDate(h.end) ? `Pas encore lancé · fin prévue le ${frDate(h.end)}` : 'Pas encore lancé';
}
function discTestSumPaint(h) { const el = $('#disc-test-sum'); if (el) el.textContent = discTestSum(h); }
// Date en toutes lettres sous le champ : le sélecteur natif affiche MM/JJ/AAAA selon le navigateur, ce qui prête à confusion avec « 03/12/2026 »
const discDateWords = v => isDate(v) ? new Date(v + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
function discDatePaint(el) { const w = $('#' + CSS.escape(el.id + '-w')); if (w) w.textContent = discDateWords(el.value); }
const discQuoteHTML = h => String(h.text || '').trim() ? esc(h.text) : '<span class="muted">Écrivez d’abord l’hypothèse dans la Test Card.</span>';

// Cartes : Test Card (avant le test) puis Learning Card (après), en deux onglets
function discCardsHTML(f, h, i) {
  const id = `hyp-${i}`, hid = esc(h.id), hs = discHyps(f);
  const tip = k => DISC_FIELD_TIPS[k] ? ` title="${esc(DISC_FIELD_TIPS[k])}"` : '';
  const meta = (k, label, type, ph) => `<div><label class="f" for="${id}-${k}"${tip(k)}>${label}</label><input type="${type}" class="f-input" id="${id}-${k}" data-hyp="${k}" data-id="${hid}" value="${esc(type === 'date' ? (isDate(h[k]) ? h[k] : '') : h[k] || '')}"${ph ? ` placeholder="${esc(ph)}"` : ''}${tip(k)}${type === 'date' ? ` aria-describedby="${id}-${k}-w"` : ''}>${type === 'date' ? `<small class="f-date" id="${id}-${k}-w">${esc(discDateWords(h[k]))}</small>` : ''}</div>`;
  const step = (n, k, label, hint, ph, rows = 2) => `<div class="tc-step"><b>${n}</b><label for="${id}-${k}"${tip(k)}>${label}<small>${hint}</small></label><textarea class="f-input" rows="${rows}" id="${id}-${k}" data-hyp="${k}" data-id="${hid}" placeholder="${esc(ph)}"${tip(k)}>${esc(h[k] || '')}</textarea></div>`;
  const seg = (k, label, list, cls) => `<span class="tc-seg"><span id="${id}-${k}-l">${label}</span><span class="tc-seg3" role="group" aria-labelledby="${id}-${k}-l">${list.map(([v, l]) =>
    `<button type="button" class="${h[k] === v ? 'on' : ''}${cls ? ' ' + cls + v : ''}" data-act="disc-seg" data-k="${k}" data-v="${v}" data-id="${hid}" aria-pressed="${h[k] === v}">${esc(l)}</button>`).join('')}</span></span>`;
  const selector = hs.length > 1 ? `<div class="tc-hsel" role="group" aria-label="Hypothèse de la fiche"><span class="muted">Hypothèse</span><span class="seg">${hs.map((x, j) =>
    `<button type="button" class="${x === h ? 'on' : ''}" data-act="disc-hyp-sel" data-id="${esc(x.id)}" aria-pressed="${x === h}" title="${esc(short(x.text || 'Hypothèse sans texte', 120))} · ${esc(discLabel(DISC_VERDICTS, x.verdict))}">H${j + 1}</button>`).join('')}</span></div>` : '';
  const tabs = `<div class="tc-bar"><div class="tc-tabs disc-tabs" role="tablist" aria-label="Test Card et Learning Card">
    <button type="button" role="tab" id="disc-tab-test" aria-controls="disc-panel-test" aria-selected="${DISC.tab === 'test'}" tabindex="${DISC.tab === 'test' ? 0 : -1}" data-act="disc-tab" data-card="test">1 · Test Card</button>
    <button type="button" role="tab" id="disc-tab-learn" aria-controls="disc-panel-learn" aria-selected="${DISC.tab === 'learn'}" tabindex="${DISC.tab === 'learn' ? 0 : -1}" data-act="disc-tab" data-card="learn">2 · Learning Card</button></div>${selector}<span class="grow"></span><span class="muted tc-auto">Enregistré automatiquement</span></div>`;
  const test = `<section role="tabpanel" class="tc-card disc-hyp v-${esc(h.verdict || 'open')}" id="disc-panel-test" aria-labelledby="disc-tab-test"${DISC.tab === 'test' ? '' : ' hidden'}>
    <h3>Test Card <span class="muted">· avant le test</span></h3>
    <div class="tc-meta">${meta('name', 'Nom du test', 'text', 'ex. Smoke test du badge « vérifié »')}${meta('end', 'Échéance', 'date')}${meta('owner', 'Responsable', 'text')}${meta('start', 'Début du test', 'date')}</div>
    ${step(1, 'text', 'Nous pensons que…', 'l’hypothèse', 'ex. un badge « vérifié » sur le compte d’un influenceur augmentera le nombre de fans inscrits', 3)}
    ${itwHypHTML(h, i)}
    ${step(2, 'method', 'Pour le vérifier, nous allons…', 'l’expérience', 'ex. proposer à 100 invités une inscription avec badge, à 100 autres sans badge')}
    <div class="tc-step tc-segs"><span></span><div>${seg('cost', 'Coût', DISC_COST)}${seg('reliab', 'Fiabilité des données', DISC_RELIAB)}</div></div>
    ${step(3, 'metric', 'Et nous mesurerons…', 'la mesure', 'ex. le nombre d’inscrits dans chacun des deux groupes')}
    ${step(4, 'criterion', 'Nous aurons raison si…', 'le critère, fixé avant le test', 'ex. il y a au moins deux fois plus d’inscrits avec le badge')}
    <div class="disc-hyp-alerts" data-alerts="${hid}">${discHypAlertsHTML(h)}</div>
    <div class="tc-foot"><span class="muted" id="disc-test-sum">${esc(discTestSum(h))}</span><span class="grow"></span>
      <details class="tc-more"><summary class="btn small" aria-label="Plus d’actions sur cette hypothèse" title="Ajouter une autre hypothèse ou supprimer celle-ci">Plus…</summary>
        <div class="tc-more-pop"><button type="button" class="btn small" data-act="disc-hyp-add" title="Ajouter une autre hypothèse à cette fiche">+ Autre hypothèse</button>
          <button type="button" class="btn danger small" data-act="disc-hyp-del" data-id="${hid}" title="Supprimer cette hypothèse, sa Test Card et sa Learning Card">Supprimer l’hypothèse</button></div></details>
      <button type="button" class="btn primary" data-act="disc-tab" data-card="learn" data-focus="1">J’ai les résultats : passer à la Learning Card</button></div></section>`;
  const dec = discDecHTML(f), n = discNoVerdict(f);
  const learn = `<section role="tabpanel" class="tc-card learn disc-learn-panel" id="disc-panel-learn" aria-labelledby="disc-tab-learn"${DISC.tab === 'learn' ? '' : ' hidden'}>
    <h3>Learning Card <span class="muted">· après le test</span></h3>
    ${String(h.criterion || '').trim() ? `<div class="tc-crit-box" id="disc-crit"><b>Critère fixé avant le test</b><span>${esc(h.criterion)}</span></div>` : '<p class="tc-hint tc-crit"><span class="muted">Aucun critère n’a été fixé dans la Test Card.</span></p>'}
    <div class="tc-step"><b>1</b><label>Nous pensions que…<small>repris de la Test Card, non modifiable</small></label><p class="tc-quote" id="disc-quote">${discQuoteHTML(h)}</p></div>
    ${step(2, 'result', 'Nous avons observé…', 'les faits', 'ex. 5 inscrits sur 100 avec le badge, contre 4 sur 100 sans')}
    ${step(3, 'learned', 'Nous en avons appris que…', 'l’enseignement', 'ex. le badge coûte trop cher pour l’effet obtenu')}
    ${step(4, 'next', 'Donc, nous allons…', 'la décision', 'ex. chercher la vraie cause du peu de partage des offres')}
    <div class="tc-meta tc-meta2 tc-verdict"><div>${seg('verdict', 'Votre verdict', DISC_VERDICTS.slice(1), 'v-')}</div>${meta('learnedOn', 'Date de l’apprentissage', 'date')}</div>
    ${discSuggestHTML(f, h)}
    <div id="disc-hyp-warn-wrap">${f.status === 'valid' && n ? `<div class="warnbox" id="disc-hyp-warn">Fiche « Validée » avec ${esc(discNoVerdictTxt(n))}. Rien n’est bloqué ; vérifiez qu’elles ne remettent pas la décision en cause.</div>` : ''}</div>
    <h4 class="disc-h4">Décision</h4>${dec}</section>`;
  return `${tabs}${test}${learn}`;
}
// Verdict « Confirmée » rendu, plus aucune Test Card sans verdict, fiche ni validée ni abandonnée : proposition (non automatique) de passer la fiche à « Validée »
const discSuggest = (f, h) => !!h && h.verdict === 'confirmed' && !['valid', 'drop'].includes(f.status) && discNoVerdict(f) === 0;
const discSuggestHTML = (f, h) => !discSuggest(f, h) ? '' : `<div class="tc-sugg" id="disc-suggest"><span>${ico('check')} Hypothèse confirmée : la fiche peut passer à « Validée ».</span><button type="button" class="btn small" data-act="disc-validate" title="Passer la fiche à « Validée » : la raison de la décision vous sera demandée">Passer à « Validée »…</button></div>`;
function discValidate() { const f = discCur(); if (f && f.status !== 'valid') discDecide(f, 'valid', $('#disc-status')); }
// Le découpage a besoin de contexte : bouton marqué indisponible (aria-disabled, donc toujours focalisable) avec la raison en infobulle ; le clic l'explique
const discCanCut = f => discSections(f).length > 0;
const DISC_CUT_TIP = 'Ouvrir le Découpage INVEST avec le texte de la fiche';
const DISC_CUT_NO = 'Renseignez d’abord le contexte de la fiche (au moins les comportements attendus) : le découpage en a besoin';
const discCutAttrs = f => ` title="${esc(discCanCut(f) ? DISC_CUT_TIP : DISC_CUT_NO)}"${discCanCut(f) ? '' : ' aria-disabled="true"'}`;
function discCutPaint(f) { $$('[data-act="disc-cut"]').forEach(b => { const ok = discCanCut(f); b.title = ok ? DISC_CUT_TIP : DISC_CUT_NO; if (ok) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); }); }
/* ---- Contexte en deux blocs : « Cadrage du problème » (avant le test) et « Cadrage de la solution » (après la Learning Card, suivi de « Copier pour Jira ») ---- */
const discFrame = f => [f.problem, f.persona, discJob(f.job || {}), f.outcome].filter(x => String(x || '').trim()).length;
const discPrepFilled = f => [f.behaviors, f.solution, f.outOfScope, f.success, discKey(f)].filter(x => String(x || '').trim()).length;
const discFrameSum = f => { const n = discFrame(f), first = String(f.problem || '').trim().split(/\r?\n/)[0];
  return n ? `<b>${n} sur 4</b> rubriques${first ? ' · ' + esc(short(first, 90)) : ''}` : 'rien de saisi : le problème, pour qui, ce qu’il cherche à faire, le résultat visé'; };
const discPrepSum = f => { const n = discPrepFilled(f), b = String(f.behaviors || '').trim();
  return `<b>${n} sur 5</b> rubriques · ${b ? 'prêt à découper' : 'comportements attendus à saisir : le découpage en tire les User Stories'}`; };
// Résumé de la partie des cartes, visible quand elle est repliée : nombre d'hypothèses, tranchées, verdict de la sélection
function discCardsSum(f) {
  const hs = discHyps(f).filter(h => !discHypBlank(h));
  if (!hs.length) return 'aucune Test Card';
  const done = hs.filter(h => !discHypOpen(h)).length;
  return `<b>${plural(hs.length, 'hypothèse')}</b> · ${done ? plural(done, 'tranchée') : 'aucune tranchée'}`;
}
function discCtxPaint(f) { const k = $('#disc-cards-sum'); if (k) k.innerHTML = discCardsSum(f); const a = $('#disc-ctx-sum'), b = $('#disc-prep-sum'); if (a) a.innerHTML = discFrameSum(f); if (b) b.innerHTML = discPrepSum(f); const c = $('#disc-copyinfo'); if (c) c.innerHTML = discCopyInfo(f); const r = $('#disc-ready'); if (r) r.outerHTML = discReadyHTML(f) || '<span id="disc-ready" hidden></span>'; }
// Avertissement « pas encore validée » et bandeau d'action : « Découper (INVEST)… » et « Copier pour Jira » (sous la Learning Card, ou sous l'invitation d'une fiche sans Test Card)
// Discovery terminée (ticket créé et découpé) : plus de bouton « Copier pour Jira », il ne reste que le résumé de la description
function discBandHTML(f, quiet) {
  const done = discDone(f);
  return `${f.status !== 'valid' && !quiet && !done ? `<p class="muted" id="disc-warn" style="margin:8px 0 0">Cette fiche n’est pas encore « Validée » (statut : ${esc(discStatus(f.status))}) : vous pouvez déjà la copier ou la découper, mais d’ordinaire on attend que l’idée soit validée.</p>` : ''}
    ${discReadyHTML(f)}<div class="tc-cta"><p id="disc-copyinfo">${discCopyInfo(f)}</p>${done ? '' : `<button type="button" class="btn" data-act="disc-copy" title="Copier une description de ticket ${esc(lvl1Label())} à coller dans Jira">Copier pour Jira</button>`}</div>`;
}
// Sous « Cadrage de la solution » : ce que contiendra la copie (les quatre rubriques de la description ; la clé Jira n'en fait pas partie)
function discCopyInfo(f) {
  const n = [f.behaviors, f.solution, f.outOfScope, f.success].filter(x => String(x || '').trim()).length;
  const an = discCutKey(f) && analysesOf(discCutKey(f));
  const cut = an ? ` · Découpage du ${new Date(an.savedAt).toLocaleDateString('fr-FR')} : ${an.stories.length} US, dont ${plural(an.stories.filter(x => x.reviewStatus === 'accepted').length, 'acceptée')}` : '';   // rien à dire tant qu'il n'y a pas de découpage
  return (n ? `Description du ticket : <b>${n} sur 4</b> rubriques renseignées` : 'Description encore vide : renseignez d’abord « Cadrage de la solution »') + cut;
}
// Changement de carte : les deux sont dans la page (rien n'est redessiné, la saisie reste en place)
function discTab(k, how) {
  if (!['test', 'learn'].includes(k)) return;
  DISC.tab = k; DISC.cards = true; { const d = $('#disc-cards'); if (d) d.open = true; }
  $$('.disc-tabs [role="tab"]').forEach(b => { const on = b.dataset.card === k; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
  const p = $('#disc-panel-test'), l = $('#disc-panel-learn'); if (p) p.hidden = k !== 'test'; if (l) l.hidden = k !== 'learn';
  if (how === 'tab') { const t = $('#disc-tab-' + k); if (t) t.focus(); }
  if (how === 'field') { const t = $(k === 'learn' ? '#disc-panel-learn [data-hyp="result"]' : '#disc-panel-test [data-hyp="text"]'); if (t) t.focus(); }
}
// Menu « Plus… » du pied de la Test Card : se ferme au clic ailleurs et sur Échap
document.addEventListener('click', e => { $$('.tc-more[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; }); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') $$('.tc-more[open]').forEach(d => { d.open = false; const sm = $('summary', d); if (sm) sm.focus(); }); });
// Clavier : flèches gauche / droite (et début / fin) passent d'une carte à l'autre
document.addEventListener('keydown', e => {
  const t = e.target.closest && e.target.closest('.disc-tabs [role="tab"]'); if (!t || e.altKey || e.ctrlKey || e.metaKey) return;
  const k = { ArrowRight: 'learn', ArrowLeft: 'test', Home: 'test', End: 'learn' }[e.key]; if (!k) return;
  e.preventDefault(); discTab(k, 'tab');
});
// Les blocs « Cadrage du problème » et « Cadrage de la solution » gardent leur état (déplié ou non) d'un affichage à l'autre : « toggle » ne remonte pas, d'où la phase de capture
document.addEventListener('toggle', e => { if (e.target && e.target.id === 'disc-ctx') DISC.ctx = e.target.open; if (e.target && e.target.id === 'disc-prep') DISC.prep = e.target.open; if (e.target && e.target.id === 'disc-cards') DISC.cards = e.target.open; }, true);

/* ---- Aide « Test Card et Learning Card » : une seule fenêtre à sommaire, contenu statique (rien vers Jira ni vers l'IA) ----
   Les libellés repris ici sont ceux des cartes : les garder alignés. */
const discHelpEx = (good, text) => `<p class="disc-help-ex ${good ? 'good' : 'bad'}"><b>${good ? ico('check') + ' Bon' : ico('x') + ' À éviter'}</b> ${text}</p>`;
const DISC_HELP_BTN = '<button class="btn disc-help-btn" data-act="disc-guide" title="Comprendre la Test Card et la Learning Card, avec un exemple">Comment ça marche ?</button>';
function discHelpSections() {
  const T = esc(lvl1Label()), ex = discHelpEx, tip = html => `<p class="disc-help-tip">${html}</p>`;
  return [
    ['why', 'Pourquoi', `<p>Avant de construire, on vérifie que l’idée tient debout. Une fiche Discovery porte <b>une hypothèse</b> : ce que vous croyez vrai sans l’avoir prouvé. Deux cartes la suivent :</p>
      <ol class="disc-help-ul"><li><b>Test Card</b> : avant le test, ce que vous pensez, comment vous le vérifiez, ce que vous mesurez, et le résultat qui vous donnera raison.</li>
      <li><b>Learning Card</b> : après le test, ce que vous avez observé, appris, et ce que vous décidez.</li></ol>
      <p>Une hypothèse fausse coûte quelques jours en Discovery, et ${isKanban() ? 'des semaines de développement' : 'des sprints entiers'} après la livraison. La fiche reste dans ce navigateur et dans vos sauvegardes : rien ne part vers Jira.</p>
      ${tip('<b>Le but :</b> arriver à « Découper (INVEST)… » ou « Copier pour Jira » avec une idée dont on a vérifié l’hypothèse la plus risquée.')}`],
    ['path', 'Parcours complet', `<p>De l’idée au ticket livré, une fiche suit le même chemin. La frise en haut de l’onglet en montre les cinq étapes ; rien n’est bloquant, une étape sautée est seulement signalée « à compléter ».</p>
      <dl class="disc-help-dl"><dt>Repérer le sujet</dt><dd>« + Nouvelle fiche », puis un <b>titre</b> (ce que vous voulez vérifier) ; statut « À explorer ». Une fiche peut aussi naître d’un thème de l’onglet Entretiens : seul son libellé est repris, jamais les propos.</dd>
      <dt>Cadrer le problème <span class="muted">(facultatif, avant le test)</span></dt><dd>Bloc « Cadrage du problème » : le problème, le persona, ce qu’il cherche à faire (« Quand… je veux… afin de… »), le résultat visé, les entretiens rattachés. Rien d’obligatoire pour tester une hypothèse.</dd>
      <dt>${stepNo(1)} Tester</dt><dd>« + Écrire la Test Card » : l’hypothèse, l’expérience, la mesure et le critère <b>fixé avant</b>. Saisissez le <b>début du test</b> : il passe « En cours » dans l’onglet Expériences. Le test fini, « J’ai les résultats » ouvre la Learning Card : ce que vous avez observé et appris, la décision, puis le <b>verdict</b> (Confirmée, Infirmée, Non concluante). Étape faite dès qu’une Test Card a son verdict.</dd>
      <dt>${stepNo(2)} Valider</dt><dd>Le statut « Validée » (ou « Abandonnée ») ouvre la fenêtre « Décision » : raison obligatoire, date. Un verdict « Confirmée » le propose, mais rien n’est validé tout seul. Une infirmation mène plutôt à une nouvelle fiche, ou à l’abandon.</dd>
      <dt>Cadrer la solution <span class="muted">(entre « Valider » et « Créer dans Jira »)</span></dt><dd>Bloc « Cadrage de la solution » : la <b>solution retenue</b>, puis les <b>comportements attendus</b> (un par ligne, acteur et action : c’est ce que le découpage transforme en User Stories), le hors périmètre et les critères de succès. Un résumé « N sur 5 rubriques » suit la saisie.</dd>
      <dt>${stepNo(3)} Créer dans Jira</dt><dd>« Copier pour Jira » copie le titre et la description du ticket ${T} (avec les hypothèses confirmées). Collez-les dans un nouveau ticket : <b>Prism n’en crée aucun</b>. Saisissez ensuite sa clé Jira dans « Cadrage de la solution ».</dd>
      <dt>${stepNo(4)} Découper</dt><dd>« Découper » (en-tête de la fiche) envoie le contexte au Découpage INVEST, qui propose des User Stories. Une fois les Stories acceptées, « Terminer le découpage » fige le résultat et l’étape passe au vert.</dd>
      <dt>${stepNo(5)} Mesurer</dt><dd>Quand le ticket est terminé dans Jira, un <b>bilan</b> apparaît : pour chaque critère de succès, la valeur mesurée, un verdict (atteint, partiel, non atteint) et une date. La puce « Bilan fait » marque une fiche dont chaque critère est jugé.</dd></dl>
      ${tip('<b>Discovery terminée</b> : fiche « Validée », clé Jira saisie et découpage terminé : la frise est alors entièrement verte. La ligne sous la frise dit ce qui manque tant que ce n’est pas le cas.')}`],
    ['test', 'Test Card', `<p>En haut : le <b>nom du test</b>, son <b>échéance</b>, le <b>responsable</b> et le <b>début du test</b> (le test passe alors « En cours » dans l’onglet Expériences). Puis quatre phrases à compléter :</p>
      <dl class="disc-help-dl"><dt>${stepNo(1)} Nous pensons que…</dt><dd>L’hypothèse : une affirmation précise et réfutable.</dd>
      <dt>${stepNo(2)} Pour le vérifier, nous allons…</dt><dd>L’expérience la plus simple possible. Le <b>coût</b> et la <b>fiabilité des données</b> (Faible, Moyen, Élevé) sont facultatifs : ils aident à choisir entre deux tests.</dd>
      <dt>${stepNo(3)} Et nous mesurerons…</dt><dd>Le chiffre que vous relèverez.</dd>
      <dt>${stepNo(4)} Nous aurons raison si…</dt><dd>Le seuil, <b>écrit avant</b> de lancer le test.</dd></dl>
      ${ex(true, '« Nous aurons raison s’il y a au moins deux fois plus d’inscrits avec le badge que sans. »')}
      ${ex(false, '« Nous aurons raison si les gens aiment le badge. » Aucun chiffre : n’importe quel résultat passera pour un succès.')}
      ${tip('<b>Pourquoi fixer le critère avant ?</b> Sinon, le biais de confirmation fait trouver que 1,8 %, « c’est pas mal ». Prism ne verrouille pas ce champ : il vous alerte si le test est lancé sans critère, ou si sa date de fin est passée sans verdict.')}`],
    ['learn', 'Learning Card', `<p>Quand le test est fini, « J’ai les résultats : passer à la Learning Card ». L’hypothèse y est reprise en citation, non modifiable.</p>
      <dl class="disc-help-dl"><dt>${stepNo(2)} Nous avons observé…</dt><dd>Les faits, chiffres à l’appui, à comparer au critère affiché au-dessus.</dd>
      <dt>${stepNo(3)} Nous en avons appris que…</dt><dd>Ce que vous ne saviez pas avant le test.</dd>
      <dt>${stepNo(4)} Donc, nous allons…</dt><dd>La décision : continuer, changer, tester autre chose, abandonner.</dd>
      <dt>Verdict et date</dt><dd><span class="disc-hc v-confirmed">Confirmée</span><span class="disc-hc v-refuted">Infirmée</span><span class="disc-hc v-inconclusive">Non concluante</span> La date du jour est proposée au premier verdict.</dd></dl>
      ${ex(true, '« Nous avons observé 5 inscrits sur 100 avec le badge contre 4 sur 100 sans. Nous en avons appris que le badge coûte trop cher pour l’effet obtenu. Donc nous allons chercher la vraie cause du peu de partage des offres. »')}
      ${ex(false, '« Nous avons appris que ça marche. » Aucun fait, aucune décision.')}`],
    ['example', 'Exemple', `<p>Fiche « Badge vérifié » : une plateforme veut que des influenceurs invitent leurs fans à s’inscrire.</p>
      <div class="disc-help-case"><b>Test Card.</b> Test « Badge vérifié », échéance le 12/12, responsable Camille.<br>
      <b>Nous pensons que</b> un badge « vérifié » sur le compte de l’influenceur augmentera le nombre de fans inscrits.<br>
      <b>Pour le vérifier, nous allons</b> inviter 100 fans avec badge et 100 sans, via un seul influenceur. Coût Moyen, fiabilité Forte.<br>
      <b>Et nous mesurerons</b> le nombre d’inscrits dans chaque groupe.<br>
      <b>Nous aurons raison si</b> il y a au moins deux fois plus d’inscrits avec le badge.</div>
      <div class="disc-help-case"><b>Learning Card.</b> <b>Nous avons observé</b> 5 inscrits sur 100 avec badge, contre 4 sur 100 sans.<br>
      <b>Nous en avons appris que</b> le badge coûte trop cher pour l’effet obtenu. Verdict <span class="disc-hc v-refuted">Infirmée</span>.<br>
      <b>Donc, nous allons</b> chercher la vraie cause du peu de partage des offres : une nouvelle fiche.</div>
      <p>Si le verdict avait été « Confirmée » : « Découper (INVEST)… », ou « Copier pour Jira » puis la clé du ticket.</p>`],
    ['next', 'Après la Learning Card', `<ul class="disc-help-ul"><li><b>Statut de la fiche</b> (en haut) : « Validée » ou « Abandonnée » ouvre la fenêtre « Décision » (raison obligatoire, date). Le bloc « Décision » de la Learning Card montre la dernière.</li>
      <li><b>Découper (INVEST)…</b> ouvre le Découpage INVEST avec le texte du <b>contexte</b> de la fiche ; sans contexte il n’y a rien à découper : renseignez, dans « Cadrage de la solution », au moins les comportements attendus.</li>
      <li><b>Copier pour Jira</b> copie le titre et la description du ticket ${T} (contexte, plus les hypothèses confirmées avec leur résultat et leur enseignement). Prism ne crée aucun ticket : collez dans Jira, puis saisissez la clé dans « Cadrage de la solution ».</li>
      <li><b>Discovery terminée</b> : fiche « Validée », clé Jira saisie et découpage terminé. La frise en haut de l’onglet suit ces étapes. Le bouton « Copier pour Jira » disparaît alors (le ticket existe) ; la description reste affichée sous « Cadrage de la solution ».</li>
      <li><b>Bilan</b> : quand le ticket est terminé dans Jira, un bilan des critères de succès apparaît sous « Cadrage de la solution ».</li></ul>
      ${tip('<b>IA :</b> avec l’IA, le texte envoyé au découpage part chez le fournisseur d’IA configuré : n’y mettez pas de données personnelles. Le moteur local, lui, reste sur votre poste.')}`],
    ['context', 'Problème et solution', `<p>Deux blocs repliés, avec un résumé d’une ligne. <b>Cadrage du problème</b>, au-dessus des cartes : problème, persona, « Quand… je veux… afin de… », résultat visé, entretiens rattachés. <b>Cadrage de la solution</b>, sous la Learning Card, suivi de « Copier pour Jira » : <b>solution retenue</b>, puis <b>comportements attendus</b> (un par ligne, avec un acteur et une action : le découpage INVEST, même le moteur local, en tire des User Stories), hors périmètre, critères de succès et clé Jira.</p>
      <p>Les <b>critères de succès</b> de la fiche se mesurent après la livraison (bilan) ; le <b>critère de la Test Card</b> se vérifie pendant la Discovery, sur le test.</p>`],
    ['multi', 'Plusieurs hypothèses', `<p>Une fiche = une hypothèse. Les fiches créées avant ce modèle peuvent en porter plusieurs : un sélecteur « H1, H2… » apparaît alors au-dessus des cartes, et chacune garde sa Test Card et sa Learning Card, rien n’est perdu. « + Autre hypothèse » en ajoute une à la fiche. Le type, l’importance et la preuve de ces anciennes hypothèses ne s’affichent plus mais restent dans la fiche et dans son export.</p>`],
    ['data', 'Entretiens, export, données', `<p>« Étayée par… » sous l’hypothèse cite les entretiens (onglet Entretiens) qui la soutiennent. Un entretien ne part jamais vers Jira ni vers l’IA, ni dans l’export de la fiche.</p>
      <p>« Exporter la fiche » (bas de la fiche) télécharge un fichier .json avec les hypothèses, la décision et le bilan ; « Importer une fiche » en ajoute une, sans jamais en écraser. Les fiches sont aussi dans les sauvegardes et la synchronisation entre postes.</p>`],
    ['errors', 'Erreurs courantes', `<ul class="disc-help-ul"><li><b>Écrire une solution au lieu d’une croyance</b> : « Nous pensons qu’il faut un bouton… » ne se teste pas ; dites ce que le bouton changera.</li>
      <li><b>Remplir le critère après le test</b>, ou sans chiffre.</li>
      <li><b>Deux affirmations dans une hypothèse</b> : si le test réussit à moitié, vous ne saurez pas laquelle est vraie. Faites deux fiches.</li>
      <li><b>Un enseignement sans décision</b> : « Donc, nous allons… » est ce qui fait avancer.</li>
      <li><b>Des noms de clients dans la fiche</b> : un découpage avec l’IA les enverrait au fournisseur d’IA.</li></ul>`],
  ];
}
function discHelp(start) { helpModal('disc-help', 'Test Card et Learning Card : comment ça marche', discHelpSections(), start, [{ label: 'Fermer' }]); }

/* ---- Fenêtre d'aide générique (toutes les aides « Comment ça marche ? ») ----
   sections = [[clé, titre, html, groupe?]] : sommaire en pastilles (rangées par groupe s'il y en a), une section à la fois,
   « Suivant », section de départ. Contenu statique ; une seule aide ouverte à la fois. */
function helpModal(id, title, sections, start, buttons) {
  $$('#modal-root .disc-help-root').forEach(r => { const b = r.closest('.modal-back'); if (b && b._close) b._close(); });
  const cur = sections.some(s => s[0] === start) ? start : sections[0][0];
  const tab = ([k, t]) => `<button type="button" role="tab" class="disc-help-tab" id="${id}-t-${k}" data-act="disc-help-sec" data-sec="${k}" aria-controls="${id}-p-${k}" aria-selected="${k === cur}">${esc(t)}</button>`;
  const groups = [...new Set(sections.map(s => s[3]).filter(Boolean))];
  const nav = groups.length ? groups.map(g => `<div class="disc-help-grp"><span class="disc-help-gt" aria-hidden="true">${esc(g)}</span><span class="disc-help-pills">${sections.filter(s => s[3] === g).map(tab).join('')}</span></div>`).join('')
    : sections.map(tab).join('');
  const panels = sections.map(([k, t, html], i) => {
    const next = sections[i + 1];
    return `<section role="tabpanel" class="disc-help-sec" id="${id}-p-${k}" data-sec="${k}" aria-labelledby="${id}-t-${k}"${k === cur ? '' : ' hidden'}><h3>${esc(t)}</h3>${html}
      ${next ? `<p class="disc-help-next">${goBtn('Suivant : ' + next[1], `data-act="disc-help-sec" data-sec="${next[0]}"`, 'small')}</p>` : ''}</section>`;
  }).join('');
  const root = modal(title, `<div id="${id}" class="disc-help-root"><nav class="disc-help-nav${groups.length ? ' grp' : ''}" role="tablist" aria-label="Sommaire de l’aide">${nav}</nav>${panels}</div>`, buttons);
  $('.modal', root).classList.add('disc-help-modal');
  if (start) helpShow($('#' + id), cur);   // ouverte sur une section précise : son onglet du sommaire prend le focus
}
function helpShow(root, k) {
  if (!root || !$$('[role="tabpanel"]', root).some(s => s.dataset.sec === k)) return;
  $$('[role="tab"]', root).forEach(b => b.setAttribute('aria-selected', String(b.dataset.sec === k)));
  $$('[role="tabpanel"]', root).forEach(s => { s.hidden = s.dataset.sec !== k; });
  const t = $$('[role="tab"]', root).find(b => b.dataset.sec === k); if (t) t.focus({ preventScroll: true });
  // Haut de la section : en haut de la fenêtre si le sommaire reste affiché (collant), sinon juste sous le sommaire (petit écran)
  const body = root.closest('.body'), nav = $('[role="tablist"]', root), sec = $$('[role="tabpanel"]', root).find(s => !s.hidden);
  if (body) body.scrollTop = nav && getComputedStyle(nav).position !== 'sticky' ? sec.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 8 : 0;
}

/* ---- Décision go/no-go : raison et date, notées au passage à Validée ou Abandonnée ----
   Le journal garde toutes les décisions (données conservées) ; la fiche n'affiche que la dernière. */
function discDecide(f, v, el) {
  const hs = discHyps(f), n = discNoVerdict(f), pre = h => v === 'valid' ? h.verdict === 'confirmed' : h.verdict === 'refuted';
  let done = false;
  const html = `<div id="disc-dec"><p>Fiche « ${esc(f.title || 'Sans titre')} » : passage au statut <b>${esc(discStatus(v))}</b>. Notez pourquoi, pour vous en souvenir et pour l’expliquer.</p>
    ${v === 'valid' && n ? `<div class="warnbox">${esc(discNoVerdictTxt(n))}. Vous pouvez valider quand même : la décision sera notée.</div>` : ''}
    <label class="f" for="disc-dec-reason">Raison de la décision</label><textarea class="f-input" rows="3" id="disc-dec-reason" placeholder="${v === 'valid' ? 'ex. Test concluant : 4,2 % de clics pour 3 % attendus' : 'ex. Pas de besoin confirmé en entretien'}"></textarea>
    <label class="f" for="disc-dec-date">Date</label><input type="date" class="f-input" id="disc-dec-date" value="${todayS()}" style="max-width:200px">
    ${hs.length > 1 ? `<label class="f">Hypothèses qui justifient la décision</label>${hs.map((h, i) => `<label class="disc-dec-h"><input type="checkbox" data-dhyp="${esc(h.id)}" ${pre(h) ? 'checked' : ''}> H${i + 1} · ${esc(short(h.text, 90))} <span class="disc-hc v-${esc(h.verdict)}">${esc(discLabel(DISC_VERDICTS, h.verdict))}</span></label>`).join('')}` : ''}</div>`;
  modal('Décision : ' + discStatus(v), html, [
    { label: 'Annuler' },
    { label: 'Enregistrer la décision', cls: 'primary', act: () => {
      const reason = $('#disc-dec-reason').value.trim(), date = $('#disc-dec-date').value;
      if (!reason) { toast('Indiquez la raison de la décision', 'err'); $('#disc-dec-reason').focus(); return false; }
      done = true;
      // Une seule hypothèse : elle justifie la décision si son verdict va dans le même sens
      const hyps = hs.length > 1 ? $$('#disc-dec [data-dhyp]').filter(c => c.checked).map(c => c.dataset.dhyp) : hs.filter(pre).map(h => h.id);
      f.decisions = discDecs(f);
      f.decisions.unshift({ id: uid(), status: v, date: isDate(date) ? date : todayS(), reason: reason.slice(0, 20000), hyps, at: Date.now() });
      f.status = v; f.updated = Date.now(); save(); render();
    } },
  ], () => { if (!done && el.isConnected) el.value = f.status; });
  setTimeout(() => { const t = $('#disc-dec-reason'); if (t) t.focus(); });
}
// Bloc « Décision » : la dernière décision seulement, les précédentes restent dans la fiche
function discDecHTML(f) {
  const ds = discDecs(f), hs = discHyps(f);
  if (!ds.length) return '<div id="disc-decisions"><p class="muted" style="margin:0">Aucune décision notée : passer la fiche à « Validée » ou « Abandonnée » vous demandera la raison.</p></div>';
  const d = ds[0], hyp = id => { const i = hs.findIndex(h => h.id === id); return i < 0 ? '(hypothèse supprimée)' : `H${i + 1} « ${short(hs[i].text, 70)} »`; };
  return `<div id="disc-decisions"><ul class="disc-dec"><li><span class="disc-st ${esc(d.status)}">${esc(discStatus(d.status))}</span> <b>${esc(frDate(d.date) || 'Date non notée')}</b> — <span class="disc-dec-r">${esc(d.reason || '')}</span>
    ${hs.length > 1 && Array.isArray(d.hyps) && d.hyps.length ? `<small>Hypothèses : ${esc(d.hyps.map(hyp).join(' ; '))}</small>` : ''}</li></ul>
    ${ds.length > 1 ? `<p class="muted" style="margin:4px 0 0">${plural(ds.length - 1, 'décision')} plus ancienne${ds.length > 2 ? 's' : ''} conservée${ds.length > 2 ? 's' : ''} dans la fiche.</p>` : ''}</div>`;
}
// Ce qu'une fiche a appris : la raison de sa dernière décision d'abandon, sinon l'enseignement d'une hypothèse tranchée
function discLearned(f) {
  const d = discDecs(f).find(x => x.status === 'drop');
  if (d && d.reason) return d.reason;
  const h = discHyps(f).find(x => !discHypOpen(x) && String(x.learned || '').trim());
  return h ? String(h.learned).trim() : d ? 'Raison non notée' : '';
}
/* ---- Parcours de la fiche : 1. Tester → 2. Valider → 3. Créer dans Jira → 4. Découper ---- */
const DISC_STEPS = [['Tester', 'Test Card, puis Learning Card'], ['Valider', 'Statut « Validée »'],
  ['Créer dans Jira', 'Copier-coller, puis saisir la clé'], ['Découper', 'Découpage INVEST terminé (figé)']];
// Le découpage compte quand le PO l'a terminé (« Terminer le découpage », invest-termine.js) : l'historique des découpages terminés garde la trace même si l'analyse est purgée depuis (30 au plus). Lancé seulement ou rouvert : pas fait.
// Découpage d'une fiche : l'entrée terminée (et non rouverte) qui lui est rattachée (ivFicheOf, invest-termine.js : identifiant de la fiche d'abord, jamais une clé « libre » partagée).
const discClosedFor = f => !f ? null : (S.invClosed || []).find(c => !c.reopenedAt && ivFicheOf(c.featureKey, c.ficheId) === f) || null;
// Clé de l'analyse d'une fiche : celle de son découpage terminé, sinon l'analyse qui porte son identifiant, sinon la clé mémorisée sur la fiche (sauf si l'analyse est celle d'une autre fiche).
function discCutKey(f) {
  if (!f) return '';
  const c = discClosedFor(f); if (c) return c.featureKey;
  const mine = Object.values(S.analyses).find(x => x && x.ficheId === f.id); if (mine) return mine.featureKey;
  const an = f.analysisKey && S.analyses[f.analysisKey];
  return an && an.ficheId && an.ficheId !== f.id ? '' : f.analysisKey || '';
}
const discCutDone = f => !!discClosedFor(f);
// Test Cards réelles (non vides) : « Tester » est faite quand l'une a son verdict ; une fiche ancienne ou importée sans Test Card n'a rien à compléter de ce côté
const discReal = f => discHyps(f).filter(h => !discHypBlank(h));
const discTested = f => discReal(f).some(h => !discHypOpen(h));
const discFacts = f => [discTested(f), f.status === 'valid', !!discKey(f), discCutDone(f)];
// Étape 1 effective : faite par un verdict, ou rien à compléter (aucune Test Card réelle) alors qu'une étape suivante est faite
const discFact0 = f => { const x = discFacts(f); return x[0] || (x.slice(1).some(Boolean) && !discReal(f).length); };
// Étape la plus avancée réellement faite (1 à 4), 0 sans fiche
function discStep(f) {
  if (!f) return 0;
  const x = discFacts(f); x[0] = discFact0(f);
  const k = x.lastIndexOf(true);
  return k < 0 ? 1 : k + 1;
}
// Ce qui manque à une fiche découpée pour terminer sa Discovery (critère strict : Validée, clé Jira, découpage)
const discMissing = f => [f.status !== 'valid' && 'statut « Validée »', !discKey(f) && (discKeyBad(f) ? 'clé Jira à corriger' : 'clé Jira du ticket ' + lvl1Label()), !discCutDone(f) && 'découpage à terminer'].filter(Boolean);
const discDone = f => !!discCutKey(f) && !discMissing(f).length;
// État de chaque étape : done (faite), todo (sautée ou inachevée alors qu'une suivante est faite : à compléter, non bloquant),
// on (prochaine étape à faire), '' (à venir). Tester est faite dès qu'une Test Card a son verdict ; un test sans verdict reste « à compléter » si la suite est déjà engagée.
function discStepStates(f) {
  if (!f) return ['', '', '', ''];
  const x = discFacts(f), e0 = discFact0(f), later = x.slice(1).some(Boolean), last = Math.max(e0 ? 0 : -1, x.lastIndexOf(true));
  return x.map((v, i) => i === 0 ? (e0 ? 'done' : later ? 'todo' : 'on') : v ? 'done' : i < last ? 'todo' : i === last + 1 ? 'on' : '');
}
// Texte d'état de chaque étape : ce qui est fait ou ce qui reste à faire (jamais la seule couleur)
function discStepNote(f, i, st) {
  const hs = discReal(f), tested = hs.filter(h => !discHypOpen(h)), run = hs.find(discHypRunning) || hs.find(h => discHypOpen(h));
  const when = h => isDate(h.end) ? ` jusqu’au ${frDate(h.end)}` : '';
  if (i === 0) return tested.length ? (hs.length > 1 ? `${tested.length} hypothèse${tested.length > 1 ? 's' : ''} tranchée${tested.length > 1 ? 's' : ''} sur ${hs.length}` : 'Verdict : ' + discLabel(DISC_VERDICTS, tested[0].verdict))
    : !hs.length ? 'Test Card à écrire' : discHypRunning(run) ? 'Test en cours' + when(run) : 'Test à lancer';
  if (i === 1) return f.status === 'valid' ? 'Fiche validée' : 'Statut : ' + discStatus(f.status);
  if (i === 2) return discKey(f) ? 'Ticket ' + discKey(f) : discKeyBad(f) ? 'Clé Jira à corriger' : 'Copier-coller, puis saisir la clé';
  return discCutDone(f) ? 'Découpage terminé et figé' : discCutKey(f) ? 'Découpage lancé, à terminer' : 'Pas encore découpée';
}
function discPathHTML(f) {
  const st = discStepStates(f), an = f && discCutKey(f) && analysesOf(discCutKey(f)), miss = f ? discMissing(f) : [];
  const end = !f || !discCutKey(f) ? ''
    : discDone(f) ? `<p class="disc-end ok" id="disc-end">Discovery terminée${an ? ` : découpage du ${new Date(an.savedAt).toLocaleDateString('fr-FR')}, ${an.stories.length} US` : ''}.</p>`
    : `<p class="disc-end" id="disc-end">Découpage ${discCutDone(f) ? 'terminé' : 'lancé'} ; reste à compléter : ${esc(miss.join(', '))}.</p>`;
  // 5. Mesurer : toujours présente (cinq colonnes fixes), grisée tant que le ticket lié n'est pas livré ; prochaine étape si aucune autre n'est en cours
  const m = discMeasure(f), m5 = !m ? '' : discRevDone(f) ? 'done' : st.includes('on') ? '' : 'on';
  const STATE = { done: 'faite', todo: 'à compléter', on: 'prochaine étape', '': 'à venir' };
  // Fiche affichée : chaque étape est un bouton qui mène à sa partie de la fiche (DISC_STEP_PART) ; l'état est écrit en toutes lettres, pas seulement coloré
  const step = (i, cls, num, t, d, note) => { const in_ = `<b>${num}</b> ${esc(t)}<small>${esc(d)}</small>`;
    const aria = `Étape ${i + 1}, ${t} : ${note}. ${d}. Aller à la partie de la fiche`;
    return `<li class="${cls}"${cls === 'on' ? ' aria-current="step"' : ''}>${f ? `<button type="button" class="disc-step" data-act="disc-go" data-part="${DISC_STEP_PART[i]}" title="Aller à la partie de la fiche : ${esc(t)}" aria-label="${esc(aria)}">${in_}</button>` : in_}</li>`; };
  const four = DISC_STEPS.map(([t, d0], i) => { const d = !f ? d0 : (st[i] === 'todo' ? 'À compléter : ' + discStepNote(f, i, st[i]).replace(/^./, c => c.toLowerCase()) : discStepNote(f, i, st[i]));
    return step(i, st[i], st[i] === 'done' ? ico('check', 'Faite') : stepNo(i + 1), t, d, STATE[st[i]]); }).join('');
  const fifth = m ? step(4, m5, m5 === 'done' ? ico('check', 'Faite') : stepNo(5), DISC_STEP5[0], m5 === 'done' ? 'Bilan fait' : DISC_STEP5[1], STATE[m5])
    : `<li class="idle"><b>${stepNo(5)}</b> ${esc(DISC_STEP5[0])}<small>Après la livraison du ticket</small></li>`;
  return `<div class="disc-path-wrap"><ol class="disc-path n5">${four}${fifth}</ol>${end}</div>`;
}
// État de la fiche en une puce : Abandonnée, Bilan fait, Discovery terminée, Validée, Appris (toutes les hypothèses tranchées), Test en cours, À tester, À cadrer (rien d'écrit)
function discState(f) {
  const hs = discHyps(f).filter(h => !discHypBlank(h));
  if (f.status === 'drop') return ['drop', 'Abandonnée', 'Abandonnée : on garde ce qu’on a appris'];
  if (discMeasure(f) && discRevDone(f)) return ['bilan', 'Bilan fait', 'Ticket livré : chaque critère de succès a son verdict'];
  if (discDone(f)) return ['done', 'Discovery terminée', `Validée, ticket ${lvl1Label()} créé dans Jira et découpé en User Stories`];
  if (f.status === 'valid') return ['valid', 'Validée', 'Fiche validée'];
  if (hs.length && hs.every(h => !discHypOpen(h))) return ['learned', 'Appris', 'Toutes les hypothèses ont leur verdict'];
  if (hs.some(discHypRunning)) return ['test', 'Test en cours', 'Un test est lancé, verdict à rendre'];
  return hs.length ? ['explore', 'À tester', 'Test Card écrite, pas encore lancée'] : ['explore', 'À cadrer', 'Aucune Test Card écrite'];
}
// Fiche « à tester » ou « apprise » (filtre de la liste)
function discPhase(f) {
  const hs = discHyps(f).filter(h => !discHypBlank(h));
  return f.status === 'drop' || f.status === 'valid' || (hs.length && hs.every(h => !discHypOpen(h))) ? 'learned' : 'test';
}
// Une seule puce d'état par fiche ; la clé Jira et le nombre d'entretiens restent du texte discret
const discChipsHTML = x => { const [c, l, t] = discState(x); return `<span class="disc-st ${esc(c)}" title="${esc(t)}">${esc(l)}</span>${discKey(x) ? `<span class="muted disc-key">${esc(discKey(x))}</span>` : ''}${discItwChip(x)}`; };
function discChipsPaint(f) { const ch = $(`.disc-item[data-id="${CSS.escape(f.id)}"] .chips`); if (ch) ch.innerHTML = discChipsHTML(f); }
/* ---- 5. Mesurer : bilan après livraison ----
   Quand le ticket Jira lié à la fiche est terminé dans le backlog lu (lecture seule : rien n'est écrit dans Jira),
   chaque critère de succès reçoit la valeur mesurée, un verdict et une date (f.review = [{ crit, value, verdict, date }]).
   La mesure suit son critère : à chaque frappe dans les critères de succès (discRevFollow), un critère identique garde sa mesure,
   et un critère retouché la reprend par sa position tant que le nombre de critères ne change pas. Une mesure dont le critère
   a disparu reste affichée « Critère retiré » jusqu'à ce que le PO l'efface (discRevDrop) : jamais de perte silencieuse.
   Pas de bilan « à la main » sans ticket livré : la mesure n'a de sens qu'après la livraison. Un bilan déjà commencé
   reste affiché si le ticket n'est plus lu (ses mesures ne sont jamais cachées). */
const DISC_REV = [['', '—'], ['met', 'Atteint'], ['partial', 'Partiel'], ['missed', 'Non atteint']];
const DISC_STEP5 = ['Mesurer', 'Bilan des critères de succès'];
const discOpts = (list, v) => list.map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${esc(l)}</option>`).join('');
// Bilan de la fiche, forme contrôlée : fiche d'avant le bilan (sans review), sauvegarde, synchro ou fichier importé abîmés
function discRev(f) {
  const o = x => x && typeof x === 'object' && !Array.isArray(x);
  return (Array.isArray(f && f.review) ? f.review : []).filter(r => o(r) && typeof r.crit === 'string' && r.crit.trim()).slice(0, 200)
    .map(r => ({ crit: r.crit.trim().slice(0, 20000), value: discStr(r.value), verdict: discOneOf(DISC_REV, r.verdict), date: isDate(r.date) ? r.date : '' }));
}
const discRevOf = (f, c) => discRev(f).find(r => r.crit === c) || { crit: c, value: '', verdict: '', date: '' };
// Ticket lié terminé dans le backlog lu
const discShipped = f => { const k = f && discKey(f), i = k && iss(k); return !!(i && i.cat === 'done'); };
const discRevBegun = f => discRev(f).some(r => r.value.trim() || r.verdict);
const discMeasure = f => !!(f && discKey(f)) && (discShipped(f) || discRevBegun(f));
// Bilan fait : au moins un critère, et chacun a son verdict
const discRevDone = f => { const c = discLines(f && f.success); return c.length > 0 && c.every(x => discRevOf(f, x).verdict); };
function discRevEntry(f, crit) {
  f.review = discRev(f);
  let r = f.review.find(x => x.crit === crit);
  if (!r) { r = { crit, value: '', verdict: '', date: '' }; f.review.push(r); }
  return r;
}
// Les critères de succès changent (before → after) : chaque mesure suit son critère. Identique : rien à faire ; retouché à la même
// position (même nombre de critères) : la mesure prend le nouveau texte ; disparu : la mesure saisie reste (orpheline), une entrée vide s'en va.
function discRevFollow(f, before, after) {
  const was = discLines(before), now = discLines(after);
  if (!Array.isArray(f.review) || !f.review.length || was.join('\n') === now.join('\n')) return;
  const rev = discRev(f), has = c => rev.some(r => r.crit === c);
  if (was.length === now.length) was.forEach((c, i) => {
    const n = now[i]; if (c === n || has(n) || now.includes(c)) return;
    const r = rev.find(x => x.crit === c); if (r) r.crit = n;
  });
  f.review = rev.filter(r => now.includes(r.crit) || r.value.trim() || r.verdict);
}
// Mesures orphelines : critère retiré des critères de succès, valeur ou verdict saisis
const discRevOrphans = f => { const c = discLines(f && f.success); return discRev(f).filter(r => !c.includes(r.crit) && (r.value.trim() || r.verdict)); };
function discRevDrop(crit) {
  const f = discCur(); if (!f || typeof crit !== 'string') return;
  f.review = discRev(f).filter(r => r.crit !== crit); f.updated = Date.now(); save(); discRevPaint(f);
  toast('Mesure effacée', 'ok');
}
// Valeur mesurée : enregistrée pendant la frappe ; verdict : date du jour proposée, frise et pastilles redessinées
function discRevInput(el) {
  const f = discCur(); if (!f || el.dataset.bil !== 'value' || !el.dataset.crit) return;
  discRevEntry(f, el.dataset.crit).value = el.value.slice(0, 20000); f.updated = Date.now(); saveSoon();
}
function discRevChange(el) {
  const f = discCur(), k = el.dataset.bil; if (!f || !el.dataset.crit) return;
  const r = discRevEntry(f, el.dataset.crit);
  if (k === 'value') r.value = el.value.slice(0, 20000);
  else if (k === 'date') r.date = isDate(el.value) ? el.value : '';
  else if (k === 'verdict') {
    r.verdict = discOneOf(DISC_REV, el.value);
    if (r.verdict && !r.date) r.date = todayS();
    f.updated = Date.now(); save(); discRevPaint(f); return;
  }
  f.updated = Date.now(); save();
}
// Redessine ce qui dépend du bilan, sans redessiner l'onglet : frise, pastille de la fiche, section du bilan
function discRevPaint(f) {
  const pth = $('.disc-path-wrap'); if (pth) pth.outerHTML = discPathHTML(f);
  discChipsPaint(f);
  const rv = $('#disc-rev'); if (rv) rv.innerHTML = discRevHTML(f);
}
function discRevSum(f, crits) {
  const n = v => crits.filter(c => discRevOf(f, c).verdict === v).length, judged = crits.filter(c => discRevOf(f, c).verdict).length;
  const parts = [['met', 'atteint'], ['partial', 'partiel'], ['missed', 'non atteint']].map(([v, l]) => [n(v), l]).filter(([k]) => k).map(([k, l]) => `${k} ${l}${k > 1 ? 's' : ''}`);
  return judged === crits.length ? `Bilan fait : ${parts.join(', ')}.` : !judged ? `Bilan à faire : ${crits.length} critère${crits.length > 1 ? 's' : ''} à juger.` : `Bilan en cours : ${judged} critère${judged > 1 ? 's' : ''} sur ${crits.length} jugé${judged > 1 ? 's' : ''}${parts.length ? ` (${parts.join(', ')})` : ''}.`;
}
function discRevHTML(f) {
  if (!discMeasure(f)) return '';
  const k = discKey(f), i = iss(k), what = `${i ? i.type : lvl1Label()} ${k}`, crits = discLines(f.success);
  const state = !i ? 'n’est pas dans le backlog lu' : i.cat === 'done' ? 'est terminé dans Jira' : 'n’est plus terminé dans Jira';
  const head = `<h4 class="disc-h4">${stepNo(5)} Mesurer : bilan après livraison</h4><p class="muted" style="margin:0 0 8px">Le ticket ${esc(what)} ${state}. Pour chaque critère de succès fixé pendant la Discovery, notez la valeur mesurée et votre verdict. Le bilan reste dans Prism : rien n’est écrit dans Jira.</p>`;
  const orph = discRevOrphans(f), orphHTML = !orph.length ? '' : `<p class="muted disc-bil-orph-h">Mesures dont le critère a été retiré des critères de succès : gardées tant que vous ne les effacez pas.</p>`
    + orph.map(r => `<div class="disc-bil disc-bil-orph v-${esc(r.verdict || 'none')}"><span class="disc-bil-c"><b>Critère retiré</b> · ${esc(r.crit)}</span><span>${esc(r.value.trim() || '—')}</span><span>${esc(discLabel(DISC_REV, r.verdict))}</span>
      <span>${r.date ? esc(frDate(r.date)) + ' ' : ''}<button type="button" class="btn small" data-act="disc-rev-drop" data-crit="${esc(r.crit)}" title="Effacer la mesure de ce critère retiré">Effacer</button></span></div>`).join('');
  if (!crits.length) return `<div id="disc-bilan" data-anchor="review">${head}<p class="muted" style="margin:0">Aucun critère de succès sur cette fiche : ajoutez-en ci-dessus (un par ligne) pour faire le bilan.</p>${orphHTML}</div>`;
  const rows = crits.map((c, n) => {
    const r = discRevOf(f, c), a = `data-crit="${esc(c)}"`;
    return `<div class="disc-bil v-${esc(r.verdict || 'none')}"><span class="disc-bil-c">${esc(c)}</span>
      <input type="text" class="f-input" data-bil="value" ${a} value="${esc(r.value)}" placeholder="Valeur mesurée" aria-label="Valeur mesurée, critère ${n + 1}">
      <select class="f-input" data-bil="verdict" ${a} aria-label="Verdict, critère ${n + 1}">${discOpts(DISC_REV, r.verdict)}</select>
      <input type="date" class="f-input" data-bil="date" ${a} value="${esc(r.date)}" aria-label="Date de la mesure, critère ${n + 1}"></div>`;
  }).join('');
  return `<div id="disc-bilan" data-anchor="review">${head}<div class="disc-bil-h"><span>Critère de succès</span><span>Valeur mesurée</span><span>Verdict</span><span>Date</span></div>${rows}
    <p class="${discRevDone(f) ? 'disc-end ok' : 'muted'}" id="disc-bilan-sum" style="margin:6px 0 0">${esc(discRevSum(f, crits))}</p>${orphHTML}</div>`;
}
// Nombre d'entretiens rattachés à la fiche (onglet Entretiens)
const discItwChip = x => { const n = itwOfFiche(x).length; return n ? `<span class="chip itw-n" title="Entretiens rattachés à cette fiche">${n} entretien${n > 1 ? 's' : ''}</span>` : ''; };

/* ---- Aller à une partie de la fiche (étapes de la frise, rappels de l'Accueil, onglet Expériences) ----
   test, learn : l'une des deux cartes ; delivery : la clé Jira (dans « Cadrage de la solution », déplié) ; review : le bilan après livraison. */
const discTopH = () => { const h = $('header.top'); return h ? h.getBoundingClientRect().height : 0; };
function discGo(k) {
  if (k === 'test' || k === 'hyp' || k === 'problem') return discTab('test', 'field');
  if (k === 'learn') return discTab('learn', 'field');
  const el = k === 'review' ? $('#disc-rev') : k === 'delivery' ? $('#disc-jira-block') : null; if (!el) return;
  if (k === 'delivery') { DISC.prep = true; const d = $('#disc-prep'); if (d) d.open = true; }
  window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - discTopH() - 12);
}
const DISC_STEP_PART = ['test', 'learn', 'delivery', 'delivery', 'review'];   // 1. Tester … 5. Mesurer
function bindDiscovery() {}

/* ---- Rendu de l'onglet ---- */
const DISC_IMPORT_TIP = 'Ajouter une fiche exportée depuis Prism (fichier .json)';
const DISC_FILTERS = [['all', 'Toutes'], ['test', 'À tester'], ['learned', 'Appris']];
// Puce discrète : l'idée de l'arbre (et son problème) que la fiche vérifie
function discIdeaChip(f) {
  const n = oppIdeaOfFiche(f.id); if (!n) return '';
  const p = n.parent ? oppOf(n.parent) : null, pl = S.opp.plans.length > 1 ? oppPlanOfNode(n.id) : null;
  return `<small class="disc-idea-chip muted" title="${esc((pl ? 'Plan : ' + oppPlanLabel(pl) + ' · ' : '') + (p ? 'Problème : ' + p.text : 'Idée sans problème'))}">Idée : ${esc(short(n.text, 70))}</small>`;
}
// Après un changement d'idée depuis la fiche : liste et bouton « Voir dans l'arbre » (sans redessiner la fiche, le focus reste sur la liste)
function discIdeaPaint(f) {
  const l = $('#disc-fiches'); if (l) l.innerHTML = discListHTML();
  $$('#disc-idea-box [data-act="opp-show"], #disc-idea-box [data-act="fr-show"]').forEach(b => { b.hidden = !oppIdeaOfFiche(f.id); });
}
function discListHTML() {
  const list = S.discovery.filter(x => DISC.list === 'all' || discPhase(x) === DISC.list), f = discCur();
  const empty = DISC.list === 'test' ? 'Aucune fiche à tester : toutes ont leur verdict.' : 'Aucune fiche apprise pour l’instant : elles apparaissent ici dès qu’une Learning Card a son verdict, ou que la fiche est validée ou abandonnée.';
  return `<div class="seg disc-filter" role="group" aria-label="Filtrer les fiches">${DISC_FILTERS.map(([v, l]) => `<button type="button" class="${DISC.list === v ? 'on' : ''}" data-act="disc-filter" data-v="${v}" aria-pressed="${DISC.list === v}">${l}</button>`).join('')}</div>
    ${list.length ? list.map(x => `<button class="disc-item ${x === f ? 'on' : ''}" data-act="disc-sel" data-id="${esc(x.id)}"><span class="disc-t">${esc(x.title || 'Sans titre')}</span>
      <span class="chips">${discChipsHTML(x)}</span>${discIdeaChip(x)}${DISC.list === 'learned' && discLearned(x) ? `<small class="disc-learn">Appris : ${esc(short(discLearned(x), 200))}</small>` : ''}</button>`).join('') : `<p class="muted">${empty}</p>`}`;
}
function viewDiscovery() {
  const f = discCur(); if (f) DISC.sel = f.id;
  // Créer ou importer une fiche : dans la page (liste des fiches, ou invitation si aucune), pas dans le bloc titre, pour ne pas les montrer deux fois
  const head = pageHead({ title: 'Discovery', help: DISC_HELP_BTN, extra: discPathHTML(f),
    sub: `Formulez une hypothèse, testez-la, retenez ce que vous avez appris, puis préparez le ticket ${esc(lvl1Label())} de Jira.` });
  if (!f) return `${head}<section class="panel"><div class="empty"><b>Aucune fiche de cadrage pour l’instant.</b><br>Une fiche = une hypothèse à tester, puis ce que vous en avez appris.<br><br><button class="btn primary" data-act="disc-new">+ Nouvelle fiche</button> <button class="btn" data-act="disc-import" title="${DISC_IMPORT_TIP}">Importer une fiche</button></div></section>`;
  const h = discHypCur(f), j = f.job || {}, hs = discHyps(f);
  // Libellé d'un champ : infobulle (la question à se poser)
  const tt = k => DISC_FIELD_TIPS[k] ? ` title="${esc(DISC_FIELD_TIPS[k])}"` : '';
  const lab = (k, label) => `<div class="disc-lab"><label class="f" for="disc-${k}"${tt(k)}>${label}</label></div>`;
  const txt = (k, label, ph) => `${lab(k, esc(label))}<textarea class="f-input" rows="3" id="disc-${k}" data-disc="${k}" placeholder="${esc(ph)}"${tt(k)}>${esc(f[k] || '')}</textarea>`;
  const jobIn = (k, label, ph) => `<div><label class="f" for="disc-${k}"${tt(k)}>${label}</label><input type="text" class="f-input" id="disc-${k}" data-disc="${k}" value="${esc(j[k] || '')}" placeholder="${esc(ph)}"${tt(k)}></div>`;
  const cards = h ? discCardsHTML(f, h, hs.indexOf(h))
    : `<div class="empty" id="disc-nocard">Aucune Test Card sur cette fiche.<br><br><button class="btn primary" data-act="disc-hyp-add">+ Écrire la Test Card</button></div>`;
  const idea = oppIdeaOfFiche(f.id), noIdea = !oppIdeaTotal() && !idea;
  const ideaField = `<div class="disc-idea" id="disc-idea-box"><div><label class="f" for="disc-idea">Idée du plan d’exploration</label>
      <select class="f-input" id="disc-idea" data-opp-idea="${esc(f.id)}"${noIdea ? ' disabled' : ''}><option value="">${noIdea ? 'Aucune idée dans le plan d’exploration' : 'Aucune : fiche non rattachée'}</option>${oppIdeaOptions(idea ? idea.id : '')}</select></div>
      <button type="button" class="btn small" data-act="opp-show" data-id="${esc(f.id)}"${idea ? '' : ' hidden'} title="Ouvrir le plan d’exploration sur ce test">Voir dans le plan d’exploration</button>
      <button type="button" class="btn small" data-act="fr-show" data-id="${esc(f.id)}"${idea ? '' : ' hidden'} title="De l’objectif à la mesure : la suite de ce test (ticket, release, bilan)">Voir le fil rouge</button></div>
    <p class="muted disc-idea-help">${noIdea ? 'Ajoutez d’abord une idée dans le plan d’exploration : cette fiche pourra la vérifier.' : 'L’idée du plan d’exploration que cette fiche vérifie. Elle apparaît alors comme un test sous cette idée.'}</p>`;
  const cardsBlock = `<details class="disc-ctx disc-cards" id="disc-cards"${DISC.cards ? ' open' : ''}><summary><b>Test Card et Learning Card</b> <span class="muted" id="disc-cards-sum">${discCardsSum(f)}</span></summary>
      <div class="disc-cards-body">${cards}</div></details>`;
  const frame = `<details class="disc-ctx disc-frame" id="disc-ctx"${DISC.ctx ? ' open' : ''}><summary><b>Cadrage du problème</b> <span class="muted" id="disc-ctx-sum">${discFrameSum(f)}</span></summary>
        <p class="muted" style="margin:8px 0">À remplir quand vous en savez assez ; rien n’est obligatoire pour tester une hypothèse. Ces rubriques alimentent « Copier pour Jira » et le découpage.</p>
        ${ideaField}
        ${txt(...DISC_TEXT[0])}${txt(...DISC_TEXT[1])}
        <h4 class="disc-h4">Ce que la personne cherche à faire</h4>
        <div class="grid3">${jobIn('when', 'Quand…', 'la situation')}${jobIn('want', 'je veux…', 'la motivation')}${jobIn('so', 'afin de…', 'le bénéfice attendu')}</div>
        <p class="muted" style="margin:6px 0 0" id="disc-job">${esc(discJob(j) || DISC_JOB_EMPTY)}</p>
        ${txt(...DISC_TEXT[2])}
        <h4 class="disc-h4">Entretiens</h4>
        ${itwFicheHTML(f)}
      </details>`;
  // Sous la Learning Card : les rubriques du ticket (repliées), puis « Copier pour Jira » une fois la solution cadrée
  const band = h ? discBandHTML(f) : discCanCut(f) ? discBandHTML(f, true) : '';
  const prep = `<section class="disc-prep-wrap">
      <details class="disc-ctx disc-prep" id="disc-prep"${DISC.prep ? ' open' : ''}><summary><b>Cadrage de la solution</b> <span class="muted" id="disc-prep-sum">${discPrepSum(f)}</span></summary>
        <p class="muted" style="margin:8px 0">Ces rubriques forment la description du ticket ${esc(lvl1Label())} : « Copier pour Jira » les copie, et le Découpage INVEST en tire les User Stories. Le découpage a besoin de matière : renseignez au moins les comportements attendus.</p>
        ${txt(...DISC_TEXT[3])}
        ${txt(...DISC_TEXT[6])}
        <p class="muted" style="margin:4px 0 0">Un comportement par ligne, avec un acteur et une action (« Le client doit pouvoir… », « Le système doit… ») : le découpage INVEST en fait des User Stories, même sans IA.</p>
        <div class="grid2"><div>${txt(...DISC_TEXT[4])}</div><div>${txt(...DISC_TEXT[5])}</div></div>
        <h4 class="disc-h4" id="disc-jira-block">Clé Jira</h4>
        <p class="muted" style="margin:0 0 8px">« Copier pour Jira » copie le titre et la description à coller dans un nouveau ticket ${esc(lvl1Label())} (Prism ne le crée pas) ; saisissez ensuite sa clé.</p>
        <div class="grid2"><div><label class="f" for="disc-jiraKey"${tt('jiraKey')}>Clé Jira du ticket ${esc(lvl1Label())}</label><input type="text" class="f-input" id="disc-jiraKey" data-disc="jiraKey" value="${esc(f.jiraKey || '')}" placeholder="ex. PAY-12" aria-describedby="disc-jira"${discKeyBad(f) ? ' aria-invalid="true"' : ''}${tt('jiraKey')}></div>
          <div id="disc-jira" style="align-self:end" aria-live="polite">${discJiraHTML(f)}</div></div>
        <div class="toolbar disc-key-act" id="disc-key-act">${discKeyActHTML(f)}</div>
      </details>${band}</section>`;
  return `
  ${head}
  <div class="disc-grid">
    <section class="panel disc-list"><h3>Fiches <span class="muted">(${S.discovery.length})</span></h3>
      <div class="toolbar list-act"><button class="btn primary small" data-act="disc-new">+ Nouvelle fiche</button><button class="btn small" data-act="disc-import" title="${DISC_IMPORT_TIP}">Importer une fiche</button></div>
      <div id="disc-fiches">${discListHTML()}</div>
    </section>
    <section class="panel disc-edit">
      <div class="disc-head"><div class="disc-head-t">${lab('title', 'Titre de la fiche')}<input type="text" class="f-input" id="disc-title" data-disc="title" value="${esc(f.title)}" placeholder="ex. Paiement fractionné"${tt('title')}></div>
        <div>${lab('status', 'Statut')}<select class="f-input" id="disc-status" data-disc="status"${tt('status')}>${DISC_STATUS.map(([v, l]) => `<option value="${v}" ${f.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <button class="btn primary disc-cut-btn" data-act="disc-cut"${discCutAttrs(f)}>${ico('cut')} Découper</button></div>
      ${frame}
      ${cardsBlock}
      ${prep}
      <div id="disc-rev">${discRevHTML(f)}</div>
      <div class="toolbar disc-foot"><span class="grow"></span><button class="btn" data-act="disc-export" title="Télécharger la fiche (fichier .json) pour la partager ou l’importer ailleurs">Exporter la fiche</button><button class="btn danger" data-act="disc-del">Supprimer la fiche</button></div>
    </section>
  </div>`;
}
