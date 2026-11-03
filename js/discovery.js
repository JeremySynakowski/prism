/* Prism — Onglet Discovery : fiches de cadrage d’une opportunité, avant Jira. */
'use strict';

/* =====================================================================
   Fiches de cadrage (S.discovery) : problème, persona, job à accomplir,
   résultat visé, solution, comportements attendus, hors périmètre, critères de succès, statut,
   hypothèses (test cards), entretiens cités en preuve (entretiens.js), journal des décisions go/no-go
   et bilan après livraison (étape 5 « Mesurer », quand le ticket Jira lié est terminé dans le backlog lu).
   L'Example Mapping se fait par User Story, en séance de refinement (onglet Refinement, refinement.js).
   Rien n'est écrit dans Jira : la Feature se crée à la main (« Copier pour Jira »).
   ===================================================================== */
const DISC_STATUS = [['explore', 'À explorer'], ['test', 'En test'], ['valid', 'Validée'], ['drop', 'Abandonnée']];
const DISC_TEXT = [
  ['problem', 'Énoncé du problème', 'Quel problème rencontrent les utilisateurs ? Qu’observez-vous aujourd’hui ?'],
  ['persona', 'Persona', 'Pour qui ? ex. Client particulier, achat ponctuel'],
  ['outcome', 'Résultat visé', 'Quel changement mesurable attendez-vous ?'],
  ['solution', 'Solution retenue', 'La piste choisie pour répondre au problème'],
  ['outOfScope', 'Hors périmètre (un point par ligne)', 'Ce que cette opportunité ne traite pas'],
  ['success', 'Critères de succès (un par ligne)', 'Définis à l’avance : ex. Taux d’abandon < 20 %'],
  // Capacités de la solution, formulées avec un acteur et une action : c'est ce que le découpage INVEST
  // (y compris le moteur local, sans IA) transforme en User Stories
  ['behaviors', 'Comportements attendus (un par ligne)', 'Ce que l’utilisateur pourra faire, ex. :\nLe client doit pouvoir choisir le nombre d’échéances\nLe système doit afficher l’échéancier avant la validation'],
];
// Infobulle de chaque champ de la fiche : la question à se poser, en une phrase
const DISC_FIELD_TIPS = {
  title: 'En quelques mots, quelle opportunité cette fiche explore-t-elle ?',
  status: 'Où en est la décision : à explorer, en test, validée (on construit) ou abandonnée (on garde ce qu’on a appris) ?',
  problem: 'Que vivent les utilisateurs aujourd’hui, faits à l’appui, sans parler de solution ?',
  persona: 'Pour qui, précisément : qui est concerné, et qui ne l’est pas ?',
  when: 'Dans quelle situation la personne se trouve-t-elle ?',
  want: 'Que cherche-t-elle à faire, indépendamment de votre produit ?',
  so: 'Quel bénéfice en attend-elle ?',
  outcome: 'Quel changement mesurable attendez-vous, chez les utilisateurs ou pour l’entreprise ?',
  solution: 'Quelle piste retenez-vous pour atteindre le résultat visé, et pourquoi celle-ci ?',
  behaviors: 'Qui pourra faire quoi ? Un comportement par ligne, avec un acteur et une action.',
  outOfScope: 'Qu’est-ce que cette opportunité ne traitera pas, pour couper court aux discussions plus tard ?',
  success: 'Quel chiffre, mesuré après la livraison, vous dira que le résultat visé est atteint ?',
  jiraKey: 'Quelle est la clé du ticket créé dans Jira à partir de cette fiche (ex. PAY-12) ?',
};
// Section du mode d'emploi ouverte par le « ? » d'un champ : [clé, titre]
const DISC_FIELD_HELP = { status: ['status', 'Statut et décisions'], problem: ['problem', 'Problème et persona'], persona: ['problem', 'Problème et persona'],
  outcome: ['outcome', 'Résultat visé'], solution: ['solution', 'Solution retenue'], behaviors: ['behaviors', 'Comportements et hors périmètre'],
  outOfScope: ['behaviors', 'Comportements et hors périmètre'], success: ['success', 'Critères de succès'] };
const DISC = { sel: null, cut: null, learn: false };   // fiche affichée ; fiche envoyée au découpage INVEST ; filtre « ce qu'on a appris »
const discStatus = v => (DISC_STATUS.find(s => s[0] === v) || DISC_STATUS[0])[1];
const discCur = () => S.discovery.find(f => f.id === DISC.sel) || S.discovery[0] || null;
const discOf = k => S.discovery.filter(f => k && f.jiraKey === k);
const discLines = s => String(s || '').split(/\r?\n/).map(x => x.trim().replace(/^[-•*]\s*/, '')).filter(Boolean);

function discNew() {
  const f = { id: uid(), title: '', problem: '', persona: '', job: { when: '', want: '', so: '' }, outcome: '', solution: '', behaviors: '', outOfScope: '', success: '',
    hypotheses: [], decisions: [], status: 'explore', jiraKey: '', analysisKey: '', created: Date.now(), updated: Date.now() };
  S.discovery.unshift(f); DISC.sel = f.id; save(); render();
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
const discKey = f => { const k = String(f.jiraKey || '').trim().toUpperCase(); return /^[A-Z][A-Z0-9_]*-\d+$/.test(k) ? k : ''; };
const discHeads = f => [discKey(f) ? discKey(f) + ' · ' + discHead(f) : '', discHead(f)].filter(Boolean);   // débuts possibles du texte envoyé au découpage
function discCut() {
  const f = discCur(); if (!f) return;
  if (!discSections(f).length) return toast('Complétez la fiche avant de la découper', 'err');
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
function discOpen(id) { DISC.sel = id; drawerKey = null; drawerFrom = null; $('#drawer-root').innerHTML = ''; go('discovery'); }
async function discDelete() {
  const f = discCur(); if (!f) return;
  if (!await confirmBox(`Supprimer la fiche « ${f.title || 'Sans titre'} » ?\nLe découpage INVEST éventuel reste dans les analyses enregistrées.`)) return;
  S.discovery = S.discovery.filter(x => x !== f); DISC.sel = null; save(); render();
}
// Saisie : enregistrée pendant la frappe, sans redessiner l'onglet (le curseur reste en place)
function discInput(el) {
  const f = discCur(), k = el.dataset.disc; if (!f || k === 'status') return;   // statut : à « change » (décision éventuelle)
  if (['when', 'want', 'so'].includes(k)) { f.job = f.job || {}; f.job[k] = el.value; const j = $('#disc-job'); if (j) j.textContent = discJob(f.job) || DISC_JOB_EMPTY; }
  else f[k] = el.value;
  f.updated = Date.now(); saveSoon();
  if (k === 'title') { const t = $(`.disc-item[data-id="${CSS.escape(f.id)}"] .disc-t`); if (t) t.textContent = f.title || 'Sans titre'; }
}
function discChange(el) {
  const f = discCur(), k = el.dataset.disc; if (!f) return;
  if (k === 'jiraKey') {
    f.jiraKey = el.value.trim().toUpperCase(); el.value = f.jiraKey; save();
    const j = $('#disc-jira'); if (j) j.innerHTML = discJiraHTML(f);
    discRevPaint(f);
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
function discJiraHTML(f) {
  if (!f.jiraKey) return `<span class="muted">Créez le ticket ${esc(lvl1Label())} dans Jira (« Copier pour Jira »), puis saisissez sa clé : son détail affichera un lien vers cette fiche.</span>`;
  const i = iss(f.jiraKey);
  return i ? `<button class="link" data-act="open" data-key="${esc(i.key)}">${typeBadge(i)} ${esc(i.key)} · ${esc(i.summary)}</button> ${stBadge(i)}`
    : `<span class="muted">${esc(f.jiraKey)} n’est pas dans le backlog synchronisé.</span>`;
}

/* ---- Export et import de fiches (fichier JSON à partager) ----
   Seuls les champs de la fiche voyagent : ni identifiant, ni lien vers un découpage de ce poste.
   À l'import, chaque fiche est ajoutée (jamais écrasée) et ses valeurs sont contrôlées. */
const DISC_FIELDS = ['title', 'problem', 'persona', 'outcome', 'solution', 'behaviors', 'outOfScope', 'success'];
const discSlug = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'fiche';
function discExport() {
  const f = discCur(); if (!f) return;
  const j = f.job || {};
  const out = { ...Object.fromEntries(DISC_FIELDS.map(k => [k, f[k] || ''])), job: { when: j.when || '', want: j.want || '', so: j.so || '' }, status: f.status || 'explore', jiraKey: f.jiraKey || '',
    hypotheses: discHyps(f).map(h => ({ id: h.id, ...Object.fromEntries(DISC_HYP_TEXT.map(k => [k, h[k] || ''])), ...Object.fromEntries(DISC_HYP_DATES.map(k => [k, isDate(h[k]) ? h[k] : ''])), type: h.type, importance: h.importance, evidence: h.evidence, verdict: h.verdict })),
    decisions: discDecs(f).map(d => ({ status: d.status, date: d.date || '', reason: d.reason || '', hyps: Array.isArray(d.hyps) ? d.hyps : [] })), review: discRev(f) };
  download(new Blob([JSON.stringify({ app: 'outil-po', type: 'fiche-cadrage', version: 1, exported: new Date().toISOString(), fiches: [out] }, null, 2)], { type: 'application/json' }),
    `fiche-cadrage-${discSlug(f.title)}.json`);
  toast('Fiche exportée', 'ok');
}
const discStr = v => typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 20000) : '';
const discObjs = v => (Array.isArray(v) ? v : []).filter(o => o && typeof o === 'object' && !Array.isArray(o)).slice(0, 100);
const discOneOf = (list, v) => list.some(s => s[0] === v) ? v : list[0][0];   // valeur connue, sinon la première de la liste
function discClean(x) {
  const j = x.job && typeof x.job === 'object' ? x.job : {}, key = discStr(x.jiraKey).trim().toUpperCase();
  // Hypothèses : nouveaux identifiants ; les décisions gardent leurs liens vers les hypothèses du même fichier
  const ids = new Map();
  const hypotheses = discObjs(x.hypotheses).map(h => {
    const id = uid(); if (typeof h.id === 'string') ids.set(h.id, id);
    return { id, ...Object.fromEntries(DISC_HYP_TEXT.map(k => [k, discStr(h[k])])), ...Object.fromEntries(DISC_HYP_DATES.map(k => [k, isDate(h[k]) ? h[k] : ''])), type: discOneOf(DISC_HYP_TYPES, h.type),
      importance: discOneOf(DISC_IMP, h.importance), evidence: discOneOf(DISC_EVI, h.evidence), verdict: discOneOf(DISC_VERDICTS, h.verdict) };
  });
  const decisions = discObjs(x.decisions).filter(d => d.status === 'valid' || d.status === 'drop').map(d => ({ id: uid(), status: d.status,
    date: typeof d.date === 'string' && isDate(d.date) ? d.date : '', reason: discStr(d.reason),
    hyps: (Array.isArray(d.hyps) ? d.hyps : []).filter(h => typeof h === 'string' && ids.has(h)).map(h => ids.get(h)), at: Date.now() }));
  return { id: uid(), ...Object.fromEntries(DISC_FIELDS.map(k => [k, discStr(x[k])])), job: { when: discStr(j.when), want: discStr(j.want), so: discStr(j.so) },
    hypotheses, decisions, review: discRev(x), status: DISC_STATUS.some(s => s[0] === x.status) ? x.status : 'explore', jiraKey: /^[A-Z][A-Z0-9_]*-\d+$/.test(key) ? key : '',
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

/* ---- Hypothèses et expériences (test cards) ----
   « Nous pensons que… », type, importance × preuve, puis l'expérience : méthode, critère de succès
   défini avant le test, résultat observé et verdict. Une hypothèse tranchée (confirmée ou infirmée) compte comme prouvée. */
const DISC_HYP_TYPES = [['desir', 'Désirabilité'], ['viab', 'Viabilité'], ['faisa', 'Faisabilité'], ['usab', 'Utilisabilité']];
const DISC_IMP = [['low', 'Faible'], ['high', 'Forte']];
const DISC_EVI = [['weak', 'Faible'], ['strong', 'Solide']];
const DISC_VERDICTS = [['open', 'À tester'], ['confirmed', 'Confirmée'], ['refuted', 'Infirmée'], ['inconclusive', 'Non concluante']];
// learned / next : learning card (« Nous avons appris… », « Donc nous allons… »), absente des fiches anciennes
const DISC_HYP_TEXT = ['text', 'method', 'criterion', 'result', 'learned', 'next'];
// Début et fin prévue de l'expérience (AAAA-MM-JJ) : une expérience est « en cours » dès qu'elle a un début (experiences.js)
const DISC_HYP_DATES = ['start', 'end'];
const DISC_Q = [['test', 'À tester d’abord', 'Importantes, peu de preuves'], ['known', 'Étayées', 'Importantes, preuves solides'],
  ['watch', 'À surveiller', 'Secondaires, peu de preuves'], ['minor', 'Secondaires', 'Secondaires, preuves solides']];
const discHyps = f => Array.isArray(f && f.hypotheses) ? f.hypotheses : [];
const discDecs = f => Array.isArray(f && f.decisions) ? f.decisions : [];
const discLabel = (list, v) => (list.find(s => s[0] === v) || list[0])[1];
const discQuad = h => {
  const proved = h.evidence === 'strong' || h.verdict === 'confirmed' || h.verdict === 'refuted';
  return h.importance === 'high' ? (proved ? 'known' : 'test') : (proved ? 'minor' : 'watch');
};
// Hypothèses importantes pas encore confirmées (H1, H2… dans l'ordre de la fiche)
const discRisks = f => discHyps(f).map((h, i) => h.importance === 'high' && h.verdict !== 'confirmed' ? 'H' + (i + 1) : '').filter(Boolean);
const discHypOf = id => { const f = discCur(); return f && discHyps(f).find(h => h.id === id); };
// Expérience lancée (début saisi) dont le verdict reste à rendre ; alertes : lancée sans critère, fin prévue passée
const discHypOpen = h => !h.verdict || h.verdict === 'open';
const discHypRunning = h => discHypOpen(h) && isDate(h.start);
const discHypLate = h => discHypOpen(h) && isDate(h.end) && h.end < todayS();
function discHypAlerts(h) {
  return [discHypRunning(h) && !String(h.criterion || '').trim() && 'Expérience lancée sans critère de succès : fixez-le avant de regarder les résultats',
    discHypLate(h) && `Date de fin passée sans verdict (fin prévue le ${frDate(h.end)}) : rendez le verdict ou prolongez l’expérience`].filter(Boolean);
}
const discHypAlertsHTML = h => discHypAlerts(h).map(t => `<p class="disc-hyp-alert">${ico('warn')} ${esc(t)}</p>`).join('');
function discHypAlertPaint(h) { const el = $(`[data-alerts="${CSS.escape(h.id)}"]`); if (el) el.innerHTML = discHypAlertsHTML(h); }

function discHypAdd() {
  const f = discCur(); if (!f) return;
  f.hypotheses = discHyps(f);
  f.hypotheses.push({ id: uid(), text: 'Nous pensons que ', type: 'desir', importance: 'low', evidence: 'weak', method: '', criterion: '', result: '', learned: '', next: '', start: '', end: '', verdict: 'open' });
  f.updated = Date.now(); save(); render();
  const t = $$('.disc-hyp [data-hyp="text"]').pop(); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
}
async function discHypDel(id) {
  const f = discCur(), i = discHyps(f).findIndex(h => h.id === id); if (i < 0) return;
  if (!await confirmBox(`Supprimer l’hypothèse H${i + 1} et son expérience ?`)) return;
  f.hypotheses.splice(i, 1); f.updated = Date.now(); save(); render();
}
// Texte : enregistré pendant la frappe, sans redessiner ; listes : redessinent la matrice et l'avertissement
function discHypInput(el) {
  const h = discHypOf(el.dataset.id); if (!h || !DISC_HYP_TEXT.includes(el.dataset.hyp)) return;
  h[el.dataset.hyp] = el.value; discCur().updated = Date.now(); saveSoon();
}
function discHypChange(el) {
  const h = discHypOf(el.dataset.id), k = el.dataset.hyp; if (!h) return;
  const lists = { type: DISC_HYP_TYPES, importance: DISC_IMP, evidence: DISC_EVI, verdict: DISC_VERDICTS };
  if (lists[k]) { h[k] = discOneOf(lists[k], el.value); discCur().updated = Date.now(); save(); render(); return; }
  if (k === 'cite') { if (el.value) itwCite(discCur(), h, el.value); return; }   // entretien cité en preuve (entretiens.js)
  if (DISC_HYP_DATES.includes(k)) {
    const v = isDate(el.value) ? el.value : '', o = Object.assign({}, h, { [k]: v });
    if (isDate(o.start) && isDate(o.end) && o.end < o.start) { el.value = h[k] || ''; return toast('La fin prévue ne peut pas être avant le début de l’expérience', 'err'); }
    h[k] = v; discCur().updated = Date.now(); save(); discHypAlertPaint(h); return;
  }
  if (DISC_HYP_TEXT.includes(k)) { h[k] = el.value; save(); if (k === 'criterion') discHypAlertPaint(h); }
}
const discOpts = (list, v) => list.map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${esc(l)}</option>`).join('');
function discHypHTML(f) {
  const hs = discHyps(f);
  if (!hs.length) return `<p class="muted" style="margin:0">Aucune hypothèse pour l’instant. Formulez ce qui doit être vrai pour que la solution marche (« Nous pensons que… »), puis testez d’abord les plus importantes et les moins prouvées.</p>`;
  // Infobulle : la question à se poser pour remplir le champ
  const tip = k => DISC_TIPS[k] ? ` title="${esc(DISC_TIPS[k])}"` : '';
  return hs.map((h, i) => {
    const id = `hyp-${i}`, sel = (k, label, list) => `<div><label class="f" for="${id}-${k}"${tip(k)}>${label}</label><select class="f-input" id="${id}-${k}" data-hyp="${k}" data-id="${esc(h.id)}"${tip(k)}>${discOpts(list, h[k])}</select></div>`;
    const inp = (k, label, ph) => `<div><label class="f" for="${id}-${k}"${tip(k)}>${label}</label><input type="text" class="f-input" id="${id}-${k}" data-hyp="${k}" data-id="${esc(h.id)}" value="${esc(h[k] || '')}" placeholder="${esc(ph)}"${tip(k)}></div>`;
    const day = (k, label) => `<div><label class="f" for="${id}-${k}"${tip(k)}>${label}</label><input type="date" class="f-input" id="${id}-${k}" data-hyp="${k}" data-id="${esc(h.id)}" value="${isDate(h[k]) ? h[k] : ''}"${tip(k)}></div>`;
    const area = (k, label, ph) => `<div><label class="f" for="${id}-${k}"${tip(k)}>${label}</label><textarea class="f-input" rows="2" id="${id}-${k}" data-hyp="${k}" data-id="${esc(h.id)}" placeholder="${esc(ph)}"${tip(k)}>${esc(h[k] || '')}</textarea></div>`;
    // Learning card : une fois l'hypothèse tranchée (ou déjà remplie)
    const learn = !discHypOpen(h) || String(h.learned || '').trim() || String(h.next || '').trim()
      ? `<div class="disc-learn-card"><b class="disc-learn-h">Learning card</b><div class="grid2">${area('learned', 'Nous avons appris…', 'ex. que les paniers de plus de 150 € cliquent deux fois plus')}${area('next', 'Donc nous allons…', 'ex. proposer le paiement en 3 fois dès 150 €')}</div></div>` : '';
    return `<div class="disc-hyp v-${esc(h.verdict)}"><div class="disc-hyp-head"><b>H${i + 1}</b>
      <textarea class="f-input" rows="2" id="${id}-text" aria-label="Hypothèse H${i + 1}" data-hyp="text" data-id="${esc(h.id)}" placeholder="Nous pensons que…">${esc(h.text || '')}</textarea>
      <button class="btn small danger" data-act="disc-hyp-del" data-id="${esc(h.id)}" title="Supprimer cette hypothèse">Supprimer</button></div>
      <div class="grid4">${sel('type', 'Type', DISC_HYP_TYPES)}${sel('importance', 'Importance', DISC_IMP)}${sel('evidence', 'Preuve actuelle', DISC_EVI)}${sel('verdict', 'Verdict', DISC_VERDICTS)}</div>
      <div class="grid3">${inp('method', 'Expérience', 'ex. Smoke test, prototype, entretiens')}${inp('criterion', 'Critère de succès (défini avant)', 'ex. Au moins 3 % de clics')}${inp('result', 'Résultat observé', 'ex. 4,2 % de clics')}</div>
      <div class="grid4 disc-hyp-dates">${day('start', 'Début de l’expérience')}${day('end', 'Fin prévue')}</div>
      <div class="disc-hyp-alerts" data-alerts="${esc(h.id)}">${discHypAlertsHTML(h)}</div>${learn}${itwHypHTML(h, i)}</div>`;
  }).join('');
}
/* ---- Aide « Comment ça marche » des hypothèses : fenêtre à sommaire, contenu statique (rien vers Jira ni vers l'IA) ----
   Les libellés repris ici sont ceux de la fiche (DISC_IMP, DISC_EVI, DISC_VERDICTS, DISC_Q) : les garder alignés. */
const DISC_HELP_BTN = '<button class="btn small disc-help-btn" data-act="disc-hyp-help" title="Expliquer les hypothèses, la matrice et les test cards">Comment ça marche ?</button>';
const DISC_TIPS = {
  importance: 'Si cette hypothèse est fausse, l’opportunité tombe-t-elle ? Oui : Forte. Elle serait seulement moins bonne : Faible.',
  evidence: 'Que savez-vous aujourd’hui, faits à l’appui ? Une intuition ou un avis interne, c’est Faible ; des données ou des entretiens qui convergent, c’est Solide.',
  criterion: 'Quel résultat chiffré, fixé avant de lancer le test, vous fera dire que l’hypothèse est confirmée ?',
  start: 'Quand l’expérience a-t-elle commencé ? Elle apparaît alors « En cours » dans l’onglet Expériences.',
  end: 'Quand comptez-vous rendre le verdict ? Passé cette date sans verdict, Prism vous le signale.',
  learned: 'Qu’avez-vous appris, faits à l’appui, que vous ne saviez pas avant le test ?',
  next: 'Que décidez-vous de faire, de changer ou de tester ensuite ?',
};
const discHelpEx = (good, text) => `<p class="disc-help-ex ${good ? 'good' : 'bad'}"><b>${good ? ico('check') + ' Bon' : ico('x') + ' À éviter'}</b> ${text}</p>`;
const DISC_HELP = [
  ['why', 'Pourquoi', `<p>Toute opportunité repose sur des choses que l’on croit vraies sans les avoir prouvées. On les écrit pour les tester <b>à petit coût, avant de construire</b> : une hypothèse fausse coûte quelques jours en Discovery, et des sprints entiers après la livraison.</p>
    <p>Dans Prism, une hypothèse, c’est « ce qui doit être vrai pour que la solution marche ». Chacune a sa <i>test card</i> : l’expérience qui la vérifie et son verdict.</p>
    <ol class="disc-help-ul"><li><b>Écrire</b> l’hypothèse (« + Hypothèse »).</li><li><b>La situer</b> : son importance et la preuve dont vous disposez la placent dans la matrice.</li>
    <li><b>Tester</b> d’abord les importantes peu prouvées, avec un critère de succès fixé avant.</li><li><b>Décider</b> : valider ou abandonner la fiche, hypothèses à l’appui.</li></ol>`],
  ['types', 'Types', `<p>Quatre risques à couvrir. Le type ne change aucun calcul : il sert seulement à vérifier qu’on n’en oublie aucun.</p>
    <dl class="disc-help-dl"><dt>Désirabilité</dt><dd>En veulent-ils ? <i>« Les paniers de plus de 150 € abandonnent faute de pouvoir étaler le paiement. »</i></dd>
    <dt>Viabilité</dt><dd>Est-ce rentable, ou acceptable pour l’entreprise ? <i>« La commission de 2,5 % est compensée par les ventes récupérées. »</i></dd>
    <dt>Faisabilité</dt><dd>Sait-on le construire ? <i>« L’API du prestataire gère l’échéancier sans développement. »</i></dd>
    <dt>Utilisabilité</dt><dd>Sauront-ils s’en servir ? <i>« Les clients comprennent l’échéancier sans appeler le support. »</i></dd></dl>`],
  ['write', 'Bien écrire', `<p>« + Hypothèse » ajoute une carte qui commence par « Nous pensons que ». Écrivez <b>une seule affirmation, précise et réfutable</b> : qui, quoi, quel effet.</p>
    ${discHelpEx(true, '« Nous pensons que les clients particuliers dont le panier dépasse 150 € abandonneront moins si on leur propose de payer en 3 fois. »')}
    ${discHelpEx(false, '« Nous pensons que le paiement fractionné est une bonne idée et que les clients l’aimeront. » Deux affirmations, aucune cible, aucun effet mesurable.')}
    <p class="disc-help-tip"><b>Astuce :</b> si vous ne savez pas dire quel résultat vous ferait renoncer, l’hypothèse n’est pas encore assez précise.</p>`],
  ['matrix', 'Matrice', `<p>Deux listes placent chaque hypothèse dans la matrice, sous les cartes :</p>
    <dl class="disc-help-dl"><dt>Importance (Faible / Forte)</dt><dd>${DISC_TIPS.importance}</dd>
    <dt>Preuve actuelle (Faible / Solide)</dt><dd>${DISC_TIPS.evidence}</dd></dl>
    <div class="disc-mx"><span class="disc-mx-y">Importance ${ico('down')}</span>${DISC_Q.map(([q, t, d]) => `<div class="disc-q q-${q}"><b>${esc(t)}</b><small>${esc(d)}</small></div>`).join('')}<span class="disc-mx-x">Preuve ${ico('right')}</span></div>
    <p>Commencez par la case <b>« À tester d’abord »</b> : c’est là que se cachent les risques. Un verdict « Confirmée » ou « Infirmée » compte comme une preuve et sort l’hypothèse de cette case ; « Non concluante », non.</p>`],
  ['card', 'Test card', `<p>Sous chaque hypothèse, la <i>test card</i> :</p>
    <dl class="disc-help-dl"><dt>Expérience</dt><dd>La méthode : smoke test, prototype, entretiens, analyse de données…</dd>
    <dt>Critère de succès (défini avant)</dt><dd>Un seuil chiffré, écrit avant de lancer le test.</dd>
    <dt>Résultat observé</dt><dd>Ce que le test a donné, chiffres à l’appui.</dd>
    <dt>Verdict</dt><dd><span class="disc-hc">À tester</span><span class="disc-hc v-confirmed">Confirmée</span><span class="disc-hc v-refuted">Infirmée</span><span class="disc-hc v-inconclusive">Non concluante</span> La carte prend la couleur du verdict.</dd></dl>
    ${discHelpEx(true, '« Au moins 3 % des paniers de plus de 150 € cliquent sur « Payer en 3 fois » en 2 semaines. »')}
    ${discHelpEx(false, '« Les clients cliquent sur le bouton. » Pas de seuil : n’importe quel résultat passera pour un succès.')}
    <p class="disc-help-tip"><b>Pourquoi fixer le critère avant ?</b> Sinon, le biais de confirmation fait trouver que 1,8 %, « c’est pas mal ». Prism ne verrouille pas ce champ : c’est une discipline.</p>`],
  ['exp', 'Expérience', `<p>L’expérience est le test qui tranche une hypothèse. Elle se suit sur la carte de l’hypothèse, en quatre temps :</p>
    <dl class="disc-help-dl"><dt>Préparer</dt><dd>« Expérience » : la méthode. « Critère de succès (défini avant) » : le seuil chiffré, écrit avant de commencer.</dd>
    <dt>Lancer</dt><dd>« Début de l’expérience » : elle passe « En cours ». « Fin prévue » : la date à laquelle vous rendrez le verdict.</dd>
    <dt>Trancher</dt><dd>« Résultat observé », puis « Verdict » : Confirmée, Infirmée ou Non concluante, en comparant le résultat au critère.</dd>
    <dt>Apprendre</dt><dd>Une fois le verdict rendu, la <i>learning card</i> apparaît : <b>« Nous avons appris… »</b> et <b>« Donc nous allons… »</b>. Pour une hypothèse confirmée, elle est reprise dans « Copier pour Jira ».</dd></dl>
    <p>Prism vous alerte quand une expérience est lancée <b>sans critère de succès</b>, ou quand sa <b>date de fin est passée sans verdict</b>. Rien n’est bloqué.</p>
    ${discHelpEx(true, '« Nous avons appris que les paniers de plus de 150 € cliquent deux fois plus. Donc nous allons proposer le paiement en 3 fois dès 150 €. »')}
    <p>L’<b>onglet Expériences</b> (menu Discovery) reprend les expériences de toutes les fiches, de la priorité au verdict. <button type="button" class="btn small" data-act="exp-help">Aide de l’onglet Expériences</button></p>`],
  ['itw', 'Entretiens', `<p>« + Citer un entretien », sous une hypothèse, la relie à un entretien de l’onglet Entretiens : la carte affiche « Étayée par P3, P7 » et l’entretien est rattaché à la fiche. Un clic sur un pseudonyme retire la citation.</p>
    <p>Citer un entretien <b>ne change pas</b> « Preuve actuelle » : passez-la vous-même à « Solide » quand les entretiens convergent.</p>`],
  ['effect', 'Effet sur la fiche', `<ul class="disc-help-ul"><li>Passer la fiche au statut <b>Validée</b> ou <b>Abandonnée</b> ouvre la fenêtre de décision : raison obligatoire, date, et les hypothèses qui la justifient (les confirmées sont cochées d’office pour une validation, les infirmées pour un abandon).</li>
    <li>Si une hypothèse d’importance « Forte » n’est pas confirmée, un avertissement s’affiche ; rien n’est bloqué.</li>
    <li>Les décisions s’ajoutent au journal « Décisions » ; « Abandonnées : ce qu’on a appris » retrouve les fiches abandonnées et leur raison.</li>
    <li>« Copier pour Jira » ajoute une section « Hypothèses confirmées », avec leur résultat observé et leur learning card.</li>
    <li>Le découpage en User Stories ne reçoit pas les hypothèses.</li></ul>`],
  ['example', 'Exemple', `<p>Fiche « Paiement fractionné » :</p>
    <div class="disc-help-case"><b>H1 · Désirabilité</b> · Importance Forte, Preuve Faible : « À tester d’abord ».<br>« Nous pensons que les clients dont le panier dépasse 150 € abandonneront moins si on leur propose de payer en 3 fois. »<br>
    P2 et P5 en parlent en entretien : on les cite, c’est un indice, pas encore une preuve.<br>
    Expérience : smoke test, un bouton factice « Payer en 3 fois » pendant 2 semaines. Critère : au moins 3 % de clics.<br>
    Résultat : 4,2 % sur 1 180 paniers. Verdict <span class="disc-hc v-confirmed">Confirmée</span></div>
    <div class="disc-help-case"><b>H2 · Viabilité</b> · « Nous pensons que les impayés resteront sous 1,5 %. » Les données du prestataire donnent 1,1 %. Verdict <span class="disc-hc v-confirmed">Confirmée</span></div>
    <p>La fiche passe à « Validée », H1 et H2 cochées dans la décision. Puis « Copier pour Jira », la clé du ticket, et le découpage en User Stories.</p>
    <p class="disc-help-tip"><b>Et si…</b> le smoke test n’avait donné que 0,8 % : H1 serait <span class="disc-hc v-refuted">Infirmée</span> et la fiche « Abandonnée », pour quelques jours de travail au lieu de plusieurs sprints.</p>`],
  ['errors', 'Erreurs courantes', `<ul class="disc-help-ul"><li><b>Laisser l’importance par défaut</b> : « Faible » envoie l’hypothèse dans « À surveiller », même si elle est cruciale.</li>
    <li><b>Écrire une solution au lieu d’une croyance</b> : « Nous pensons qu’il faut un bouton… » ne se teste pas ; dites ce que le bouton changera.</li>
    <li><b>Remplir le critère après le test</b>, ou sans chiffre.</li>
    <li><b>Confondre deux critères</b> : celui d’une hypothèse se vérifie pendant la Discovery ; les « Critères de succès » de la fiche se mesurent après la livraison (étape ${stepNo(5)} « Mesurer »).</li>
    <li><b>Valider la fiche</b> avec des hypothèses importantes encore « À tester ».</li></ul>`],
];
// Aide détaillée des hypothèses ; « Mode d’emploi de la fiche » ramène au mode d'emploi global, sur sa section Hypothèses
function discHelp() {
  helpModal('disc-help', 'Hypothèses : comment ça marche', DISC_HELP, null, [{ label: 'Mode d’emploi de la fiche', act: () => discGuide('hyp') }, { label: 'Fermer' }]);
}

/* ---- Fenêtre d'aide générique (aide des hypothèses, mode d'emploi de la fiche) ----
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

/* ---- Mode d'emploi de la fiche de cadrage : une section par partie, rangées par étape du parcours ----
   Contenu statique (rien vers Jira ni vers l'IA) ; les libellés repris sont ceux de la fiche : les garder alignés.
   Ouvert par « Comment ça marche ? » (en haut de l'onglet) ou par le « ? » d'une partie (discQm), directement sur sa section.
   Les hypothèses n'y ont qu'un résumé : leur aide détaillée (DISC_HELP) reste une fenêtre à part, reliée dans les deux sens. */
const discQm = (sec, what) => `<button type="button" class="disc-qm" data-act="disc-guide" data-sec="${sec}" title="Mode d’emploi : ${esc(what)}" aria-label="Mode d’emploi : ${esc(what)}">?</button>`;
const DISC_GUIDE_BTN = '<button class="btn disc-help-btn" data-act="disc-guide" title="Comprendre chaque partie de la fiche de cadrage, avec des exemples">Comment ça marche ?</button>';
function discGuideSections() {
  const T = esc(lvl1Label()), ex = discHelpEx, tip = html => `<p class="disc-help-tip">${html}</p>`, next = html => `<p><b>Et ensuite ?</b> ${html}</p>`;
  return [
    ['path', 'Parcours', `<p>Une fiche de cadrage décrit une opportunité <b>avant qu’elle n’existe dans Jira</b> : le problème, pour qui, le résultat visé, et ce qu’il faut prouver avant de construire. Elle reste dans ce navigateur et dans vos sauvegardes ; rien ne part vers Jira.</p>
      <p>La frise, en haut de l’onglet, montre où en est la fiche :</p>
      <ol class="disc-help-ul"><li><b>${stepNo(1)} Cadrer</b> : problème, persona, job, résultat visé, solution, critères de succès.</li>
      <li><b>${stepNo(2)} Valider</b> : tester les hypothèses, puis passer la fiche au statut « Validée ».</li>
      <li><b>${stepNo(3)} Créer dans Jira</b> : « Copier pour Jira », coller dans un nouveau ticket ${T}, puis saisir sa clé.</li>
      <li><b>${stepNo(4)} Découper en User Stories</b> : le découpage INVEST rattaché à la fiche.</li>
      <li><b>${stepNo(5)} Mesurer</b> : apparaît quand le ticket est terminé dans Jira ; c’est le bilan des critères de succès.</li></ol>
      <p>Une étape faite est verte ; une étape sautée est orange (« À compléter »), sans rien bloquer. Validée, clé Jira et découpage : la fiche porte la pastille « Discovery terminée ».</p>
      <p><b>Se repérer dans la fiche :</b> un clic sur une étape de la frise mène à la partie où elle se joue. La barre en haut de la fiche reste visible pendant le défilement : ses liens (Problème, Job… Delivery, Bilan) mènent à chaque partie, celle à l’écran est mise en évidence, et « Copier pour Jira » et « Découper » y restent à portée de main. Sur un petit écran, la liste des parties se déplie avec le bouton de gauche.</p>
      ${tip('<b>Quand ouvrir une fiche ?</b> Quand une idée, une demande ou un retour d’entretien représente plus que quelques jours de travail et que vous n’êtes pas sûr qu’il en vaille la peine. Une petite correction évidente va directement dans le backlog.')}`, 'Démarrer'],
    ['problem', 'Problème et persona', `<p><b>Énoncé du problème</b> : ce que vivent les utilisateurs aujourd’hui, constaté et chiffré si possible. Pas de solution dedans.</p>
      ${ex(true, '« Au-delà de 150 € de panier, 38 % des clients abandonnent sur la page de paiement ; 6 clients interrogés sur 8 citent le montant à régler en une fois. »')}
      ${ex(false, '« Il manque le paiement en 3 fois. » C’est une solution, pas un problème : elle ferme la porte aux autres pistes.')}
      <p><b>Persona</b> : pour qui, en une ligne, assez précis pour exclure quelqu’un : « Client particulier, achat ponctuel entre 150 € et 1 500 € » plutôt que « les clients ».</p>
      ${next('Problème et persona ouvrent la description copiée pour Jira et le texte envoyé au découpage INVEST.')}`, 'Cadrer'],
    ['job', 'Job à accomplir', `<p>Ce que la personne cherche à faire dans sa situation, indépendamment de votre produit. Trois champs : <b>Quand…</b> (la situation), <b>je veux…</b> (la motivation), <b>afin de…</b> (le bénéfice attendu). Prism assemble la phrase sous les champs, sans doubler « quand » ou « je veux » si vous les avez tapés.</p>
      ${ex(true, '« Quand je valide un panier important en fin de mois, je veux étaler mon paiement sans frais cachés, afin d’acheter maintenant sans déséquilibrer mon budget. »')}
      ${ex(false, '« Quand je suis sur la page de paiement, je veux cliquer sur « Payer en 3 fois »… » La solution est déjà dans le job : il n’y a plus rien à découvrir.')}
      ${next('Le job guide les hypothèses de désirabilité ; il figure dans la copie pour Jira et dans le découpage.')}`, 'Cadrer'],
    ['outcome', 'Résultat visé', `<p>Le changement <b>mesurable</b> attendu chez les utilisateurs ou pour l’entreprise, pas la livraison d’une fonctionnalité. Plusieurs solutions peuvent viser le même résultat.</p>
      ${ex(true, '« Réduire l’abandon au paiement des paniers de plus de 150 € de 38 % à 25 % en 3 mois. »')}
      ${ex(false, '« Livrer le paiement en 3 fois d’ici juin. » C’est un livrable : il peut être livré sans que rien ne change.')}
      ${next('Les critères de succès chiffrent ce résultat, et le bilan après livraison dira s’il est atteint.')}`, 'Cadrer'],
    ['solution', 'Solution retenue', `<p>La piste choisie pour atteindre le résultat visé, en une ou deux phrases. Elle peut changer tant que la fiche n’est pas validée : si une hypothèse est infirmée, revenez ici.</p>
      ${ex(true, '« Proposer le paiement en 3 ou 4 fois sans frais à l’étape de paiement, pour les paniers de 100 € à 2 000 €, via un partenaire de financement. »')}
      ${ex(false, '« Améliorer le tunnel de paiement. » Trop vague pour être testée ou découpée.')}
      ${tip('<b>Astuce :</b> comparez au moins deux pistes avant d’en retenir une. La fiche n’en garde qu’une ; les autres peuvent faire l’objet d’autres fiches.')}
      ${next('La solution se détaille en comportements attendus.')}`, 'Cadrer'],
    ['behaviors', 'Comportements et hors périmètre', `<p><b>Comportements attendus (un par ligne)</b> : ce que l’utilisateur ou le système pourra faire, avec un acteur et une action (« Le client doit pouvoir… », « Le système doit… »). Le découpage INVEST en fait des User Stories, même avec le moteur local, sans IA.</p>
      ${ex(true, '« Le système doit afficher l’échéancier, avec la date et le montant de chaque échéance, avant que le client valide sa commande. »')}
      ${ex(false, '« Échéancier, rappels, CGV. » Sans acteur ni action, le découpage n’en tire pas de User Story.')}
      <p><b>Hors périmètre (un point par ligne)</b> : ce que l’opportunité ne traite pas, pour couper court aux discussions plus tard. Par exemple « Paiement fractionné en magasin », « Paniers de moins de 100 € ».</p>
      ${next('Les deux listes partent dans la copie pour Jira et dans le texte du découpage.')}`, 'Cadrer'],
    ['success', 'Critères de succès', `<p>Un critère par ligne, chiffré et écrit <b>avant</b> de construire : comment saurez-vous, après la livraison, que le résultat visé est atteint ?</p>
      ${ex(true, '« Taux d’abandon au paiement des paniers de plus de 150 € inférieur à 25 % après 3 mois. »')}
      ${ex(false, '« Les clients sont satisfaits. » Aucun chiffre : n’importe quel bilan passera pour un succès.')}
      <dl class="disc-help-dl"><dt>À ne pas confondre avec le critère d’une hypothèse</dt>
      <dd>Le critère d’une hypothèse se vérifie <b>pendant la Discovery</b>, sur un test (« au moins 3 % de clics sur un bouton factice ») : il dit si l’hypothèse est confirmée.</dd>
      <dd>Les critères de succès de la fiche se mesurent <b>après la livraison</b>, sur le vrai produit : ils servent au bilan (${stepNo(5)} Mesurer).</dd></dl>
      ${next('Chaque ligne devient une ligne du bilan. Un critère réécrit repart vide dans le bilan.')}`, 'Cadrer'],
    ['itw', 'Entretiens', `<p>La liste des entretiens rattachés à la fiche. Un entretien est une synthèse d’une page sous pseudonyme (« P7 »), saisie dans l’onglet Entretiens (menu Discovery). « + Nouvel entretien pour cette fiche » en crée un déjà rattaché ; un clic sur un entretien l’ouvre.</p>
      <p>Citer un entretien en preuve d’une hypothèse (« + Citer un entretien ») le rattache aussi à la fiche ; la liste des fiches affiche leur nombre. La « Synthèse » de l’onglet Entretiens peut aussi créer une fiche à partir d’un thème.</p>
      ${tip('<b>Données personnelles :</b> un pseudonyme, ni nom ni coordonnées. Les entretiens restent dans le navigateur, les sauvegardes et la synchronisation entre postes ; ils ne partent jamais vers Jira ni vers l’IA, ni dans l’export de la fiche.')}`, 'Valider'],
    ['hyp', 'Hypothèses', `<p>Ce qui doit être vrai pour que la solution marche, formulé « Nous pensons que… ». Chaque hypothèse a un type, une importance et une preuve actuelle, qui la placent dans la matrice, puis sa <i>test card</i> : expérience, critère de succès défini avant, résultat observé, verdict.</p>
      <p>Testez d’abord la case « À tester d’abord » : les hypothèses importantes et peu prouvées. Les hypothèses confirmées partent dans « Copier pour Jira », pas dans le découpage.</p>
      <p>${goBtn('Ouvrir l’aide détaillée des hypothèses', 'data-act="disc-hyp-help"', 'small disc-help-btn')}</p>
      <p class="muted">Pourquoi, types, bien écrire, matrice, test card, entretiens, effet sur la fiche, exemple, erreurs courantes.</p>`, 'Valider'],
    ['status', 'Statut et décisions', `<dl class="disc-help-dl"><dt>À explorer</dt><dd>L’idée est cadrée ; rien n’est encore testé.</dd><dt>En test</dt><dd>Des expériences sont en cours.</dd>
      <dt>Validée</dt><dd>On construit : la fiche peut devenir un ticket ${T}.</dd><dt>Abandonnée</dt><dd>On ne construit pas, et on garde ce qu’on a appris.</dd></dl>
      <p>Passer à « Validée » ou « Abandonnée » ouvre la fenêtre « Décision » : raison obligatoire, date, et les hypothèses qui la justifient (cochées d’office). « Annuler » remet l’ancien statut. Une hypothèse importante non confirmée déclenche un avertissement, sans rien bloquer.</p>
      ${ex(true, '« Smoke test concluant : 4,2 % de clics pour 3 % attendus ; impayés à 1,1 % chez le prestataire. »')}
      ${ex(false, '« OK. » Dans trois mois, personne ne saura pourquoi la décision a été prise.')}
      ${next('Les décisions forment le journal « Décisions ». « Abandonnées : ce qu’on a appris », au-dessus de la liste des fiches, ne montre que les abandons et leur raison.')}`, 'Valider'],
    ['jira', 'Copier pour Jira', `<p>Prism ne crée aucun ticket : c’est vous qui le créez. « Copier pour Jira », dans la barre en haut de la fiche, copie le titre de la fiche (première ligne : le résumé du ticket) puis une description mise en forme : problème, persona, job, résultat visé, solution, comportements, hors périmètre, critères de succès et hypothèses confirmées avec leur résultat.</p>
      <ol class="disc-help-ul"><li>Créez un ticket ${T} dans Jira et collez.</li>
      <li>Saisissez sa clé dans « Clé Jira du ticket ${T} » (ex. PAY-12) : la fiche affiche le ticket et son statut, et le détail du ticket dans Prism affiche un lien « Cadrage Discovery ».</li></ol>
      <p>Tant que la fiche n’est pas « Validée », un avertissement le rappelle, sans empêcher la copie. Le nom du ticket (${T}) suit la hiérarchie lue dans Jira : le type juste au-dessus des Stories.</p>
      ${next(`La clé fait l’étape ${stepNo(3)} de la frise et, une fois le ticket terminé, ouvre le bilan ${stepNo(5)}.`)}`, 'Passer à Jira'],
    ['cut', 'Découpage INVEST', `<p>« Découper », dans la barre en haut de la fiche, ouvre le Découpage INVEST avec le texte de la fiche en description libre (sans les hypothèses ni les entretiens). Lancez « Générer les User Stories », avec l’IA configurée ou le moteur local.</p>
      <p>Une analyse menée à son terme est rattachée à la fiche : le bouton la retrouve et, si la fiche a changé, reprend le texte à jour pour relancer. Dans « Passage à la Delivery » : « Découpage du … : n US, dont n acceptées ».</p>
      ${tip('<b>IA :</b> avec l’IA, le texte de la fiche part chez le fournisseur d’IA configuré : n’y mettez pas de données personnelles. Le moteur local, lui, reste sur votre poste.')}
      ${next('Validée, clé Jira et découpage : « Discovery terminée ». Les User Stories se copient, ou s’exportent en CSV pour Jira, depuis le Découpage INVEST.')}`, 'Passer à Jira'],
    ['review', 'Bilan après livraison', `<p>Quand le ticket dont la clé est saisie est <b>terminé</b> dans le backlog lu, l’étape ${stepNo(5)} « Mesurer » apparaît sur la frise, et la section « Mesurer : bilan après livraison » sous la clé Jira. Pour chaque critère de succès : la valeur mesurée, le verdict (Atteint, Partiel, Non atteint) et la date, celle du jour étant proposée au premier verdict.</p>
      ${ex(true, 'Valeur mesurée « 27 % sur les 3 mois suivant la mise en ligne », verdict Partiel pour un objectif sous 25 %.')}
      ${ex(false, 'Verdict « Atteint » sans valeur mesurée : personne ne pourra vérifier sur quoi il repose.')}
      <p>Quand chaque critère a son verdict, la fiche porte la pastille « Bilan fait ». Sans clé, ou si le ticket n’est pas terminé, rien n’apparaît : le bilan n’a de sens qu’après la livraison. Rien n’est écrit dans Jira.</p>
      ${tip('<b>Non atteint ?</b> Ce n’est pas un échec de la fiche : c’est le point de départ d’une nouvelle opportunité, donc d’une nouvelle fiche.')}`, 'Passer à Jira'],
    ['export', 'Export et import', `<p>« Exporter la fiche » télécharge la fiche affichée (fichier .json), avec ses hypothèses, son journal des décisions et son bilan, pour la partager. « Importer une fiche » ajoute une fiche exportée depuis Prism : jamais d’écrasement (un réimport crée une copie), et le contenu est contrôlé.</p>
      <p>Ne voyagent pas : le lien vers le découpage, propre à votre poste, et les entretiens.</p>
      <p>Un exemple prêt à importer est fourni : <code>exemples\\fiche-cadrage-paiement-fractionne.json</code>.</p>
      ${tip('<b>Sauvegardes :</b> les fiches sont aussi dans les sauvegardes de Prism et dans la synchronisation entre postes, avec tout le reste.')}`, 'Repères'],
    ['example', 'Exemple complet', `<p>Fiche « Paiement fractionné », de bout en bout :</p>
      <div class="disc-help-case"><b>Problème</b> Au-delà de 150 € de panier, 38 % des clients abandonnent au paiement, contre 21 % en dessous ; 6 clients interrogés sur 8 citent le montant à régler en une fois.<br>
      <b>Persona</b> Client particulier, achat ponctuel d’équipement entre 150 € et 1 500 €, attentif à son budget mensuel.<br>
      <b>Job</b> Quand je valide un panier important en fin de mois, je veux étaler mon paiement sans frais cachés, afin d’acheter maintenant sans déséquilibrer mon budget.<br>
      <b>Résultat visé</b> Abandon au paiement des paniers de plus de 150 € de 38 % à 25 % en 3 mois, impayés sous 1,5 %.<br>
      <b>Solution retenue</b> Paiement en 3 ou 4 fois sans frais, via un partenaire de financement.<br>
      <b>Comportements</b> Le client doit pouvoir choisir de payer en 3 ou 4 fois… ; Le système doit afficher l’échéancier avant la validation…<br>
      <b>Hors périmètre</b> Paiement fractionné en magasin ; paniers de moins de 100 €.<br>
      <b>Critères de succès</b> Abandon inférieur à 25 % après 3 mois ; au moins 15 % des paniers éligibles payés en plusieurs fois ; impayés inférieurs à 1,5 %.</div>
      <ol class="disc-help-ul"><li>Entretiens P2 et P5 rattachés ; H1 (désirabilité) testée par un smoke test : 4,2 % de clics pour 3 % attendus, <span class="disc-hc v-confirmed">Confirmée</span>.</li>
      <li>Décision « Validée », raison et hypothèses notées.</li>
      <li>« Copier pour Jira », ticket ${T} créé, clé PAY-12 saisie ; « Découper en User Stories » : 6 US.</li>
      <li>Trois mois après la livraison de PAY-12 : bilan des trois critères, par exemple abandon à 27 %, Partiel.</li></ol>
      ${tip('<b>Pour l’essayer :</b> « Importer une fiche », puis <code>exemples\\fiche-cadrage-paiement-fractionne.json</code> (les champs de cadrage ; les hypothèses sont à ajouter).')}`, 'Repères'],
    ['errors', 'Erreurs courantes', `<ul class="disc-help-ul"><li><b>Écrire la solution dans le problème</b> : « Il manque le paiement en 3 fois » empêche d’explorer d’autres pistes.</li>
      <li><b>Un résultat visé qui est un livrable</b> : « Livrer X » au lieu de « Faire baisser Y ».</li>
      <li><b>Des critères de succès sans chiffre</b>, ou écrits après la livraison.</li>
      <li><b>Confondre les deux critères</b> : celui d’une hypothèse (pendant la Discovery) et ceux de la fiche (après la livraison).</li>
      <li><b>Des comportements sans acteur ni action</b> : le découpage en tire peu de User Stories.</li>
      <li><b>Valider sans raison</b>, ou avec des hypothèses importantes encore « À tester ».</li>
      <li><b>Oublier la clé Jira</b> : pas de lien vers la fiche, pas de bilan (étape ${stepNo(5)}).</li>
      <li><b>Des noms de clients dans la fiche</b> : un découpage avec l’IA les enverrait au fournisseur d’IA.</li></ul>`, 'Repères'],
  ];
}
function discGuide(start) { helpModal('disc-guide', 'Fiche de cadrage : mode d’emploi', discGuideSections(), start); }
function discMatrixHTML(f) {
  const hs = discHyps(f); if (!hs.length) return '';
  const cell = ([q, t, d]) => `<div class="disc-q q-${q}" data-q="${q}"><b>${esc(t)}</b><small>${esc(d)}</small><span>${hs.map((h, i) => discQuad(h) === q
    ? `<span class="disc-hc v-${esc(h.verdict)}" title="${esc(h.text || '')} · ${esc(discLabel(DISC_VERDICTS, h.verdict))}">H${i + 1}</span>` : '').join('')}</span></div>`;
  return `<div class="disc-mx" aria-label="Matrice importance × preuve"><span class="disc-mx-y">Importance ${ico('down')}</span>${DISC_Q.map(cell).join('')}<span class="disc-mx-x">Preuve ${ico('right')}</span></div>`;
}
function discRiskHTML(f) {
  const r = discRisks(f);
  return f.status === 'valid' && r.length ? `<div class="warnbox" id="disc-hyp-warn">Fiche « Validée » alors que ${plural(r.length, 'hypothèse')} importante${sx(r.length)} ne ${r.length > 1 ? 'sont pas confirmées' : 'est pas confirmée'} : ${r.join(', ')}. Rien n’est bloqué ; vérifiez qu’elles ne remettent pas la décision en cause.</div>` : '';
}

/* ---- Décision go/no-go : raison, date et hypothèses justificatives, notées au passage à Validée ou Abandonnée ---- */
function discDecide(f, v, el) {
  const hs = discHyps(f), r = discRisks(f), pre = h => v === 'valid' ? h.verdict === 'confirmed' : h.verdict === 'refuted';
  let done = false;
  const html = `<div id="disc-dec"><p>Fiche « ${esc(f.title || 'Sans titre')} » : passage au statut <b>${esc(discStatus(v))}</b>. Notez pourquoi, pour vous en souvenir et pour l’expliquer.</p>
    ${v === 'valid' && r.length ? `<div class="warnbox">${plural(r.length, 'hypothèse')} importante${sx(r.length)} non confirmée${sx(r.length)} : ${r.join(', ')}. Vous pouvez valider quand même : la décision sera notée.</div>` : ''}
    <label class="f" for="disc-dec-reason">Raison de la décision</label><textarea class="f-input" rows="3" id="disc-dec-reason" placeholder="${v === 'valid' ? 'ex. Smoke test concluant : 4,2 % de clics pour 3 % attendus' : 'ex. Pas de besoin confirmé en entretien'}"></textarea>
    <label class="f" for="disc-dec-date">Date</label><input type="date" class="f-input" id="disc-dec-date" value="${todayS()}" style="max-width:200px">
    ${hs.length ? `<label class="f">Hypothèses qui justifient la décision</label>${hs.map((h, i) => `<label class="disc-dec-h"><input type="checkbox" data-dhyp="${esc(h.id)}" ${pre(h) ? 'checked' : ''}> H${i + 1} · ${esc(short(h.text, 90))} <span class="disc-hc v-${esc(h.verdict)}">${esc(discLabel(DISC_VERDICTS, h.verdict))}</span></label>`).join('')}` : ''}</div>`;
  modal('Décision : ' + discStatus(v), html, [
    { label: 'Annuler' },
    { label: 'Enregistrer la décision', cls: 'primary', act: () => {
      const reason = $('#disc-dec-reason').value.trim(), date = $('#disc-dec-date').value;
      if (!reason) { toast('Indiquez la raison de la décision', 'err'); $('#disc-dec-reason').focus(); return false; }
      done = true;
      f.decisions = discDecs(f);
      f.decisions.unshift({ id: uid(), status: v, date: isDate(date) ? date : todayS(), reason: reason.slice(0, 20000), hyps: $$('#disc-dec [data-dhyp]').filter(c => c.checked).map(c => c.dataset.dhyp), at: Date.now() });
      f.status = v; f.updated = Date.now(); save(); render();
    } },
  ], () => { if (!done && el.isConnected) el.value = f.status; });
  setTimeout(() => { const t = $('#disc-dec-reason'); if (t) t.focus(); });
}
function discDecHTML(f) {
  const ds = discDecs(f), hs = discHyps(f);
  if (!ds.length) return '<div id="disc-decisions"><p class="muted" style="margin:0">Aucune décision notée : passer la fiche à « Validée » ou « Abandonnée » vous demandera la raison.</p></div>';
  const hyp = id => { const i = hs.findIndex(h => h.id === id); return i < 0 ? '(hypothèse supprimée)' : `H${i + 1} « ${short(hs[i].text, 70)} »`; };
  return `<div id="disc-decisions"><ul class="disc-dec">${ds.map(d => `<li><span class="disc-st ${esc(d.status)}">${esc(discStatus(d.status))}</span> <b>${esc(frDate(d.date) || 'Date non notée')}</b> — <span class="disc-dec-r">${esc(d.reason || '')}</span>
    ${Array.isArray(d.hyps) && d.hyps.length ? `<small>Hypothèses : ${esc(d.hyps.map(hyp).join(' ; '))}</small>` : ''}</li>`).join('')}</ul></div>`;
}
// Ce qu'une fiche abandonnée a appris : la raison de sa dernière décision d'abandon
const discLearned = f => { const d = discDecs(f).find(x => x.status === 'drop'); return d && d.reason ? d.reason : 'Raison non notée'; };

/* ---- Parcours de la fiche : 1. Cadrer → 2. Valider → 3. Créer dans Jira → 4. Découper ---- */
const DISC_STEPS = [['Cadrer', 'Problème, persona, résultat visé'], ['Valider', 'Statut « Validée »'],
  ['Créer dans Jira', 'Copier-coller, puis saisir la clé'], ['Découper en User Stories', 'Découpage INVEST terminé (figé)']];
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
const discFacts = f => [false, f.status === 'valid', !!f.jiraKey, discCutDone(f)];
// Étape la plus avancée réellement faite (1 à 4), 0 sans fiche
function discStep(f) {
  if (!f) return 0;
  const k = discFacts(f).lastIndexOf(true);
  return k < 0 ? 1 : k + 1;
}
// Ce qui manque à une fiche découpée pour terminer sa Discovery (critère strict : Validée, clé Jira, découpage)
const discMissing = f => [f.status !== 'valid' && 'statut « Validée »', !f.jiraKey && 'clé Jira du ticket ' + lvl1Label(), !discCutDone(f) && 'découpage à terminer'].filter(Boolean);
const discDone = f => !!discCutKey(f) && !discMissing(f).length;
// État de chaque étape : done (faite), todo (sautée alors qu'une suivante est faite : à compléter, non bloquant),
// on (prochaine étape à faire), '' (à venir). L'étape 1 (Cadrer) est faite dès qu'une étape suivante l'est.
function discStepStates(f) {
  if (!f) return ['', '', '', ''];
  const n = discStep(f), facts = discFacts(f);
  return facts.map((x, i) => i === 0 ? (n > 1 ? 'done' : 'on') : x ? 'done' : i + 1 < n ? 'todo' : n > 1 && i === n ? 'on' : '');
}
function discPathHTML(f) {
  const st = discStepStates(f), an = f && discCutKey(f) && analysesOf(discCutKey(f)), miss = f ? discMissing(f) : [];
  const end = !f || !discCutKey(f) ? ''
    : discDone(f) ? `<p class="disc-end ok" id="disc-end">Discovery terminée${an ? ` : découpage du ${new Date(an.savedAt).toLocaleDateString('fr-FR')}, ${an.stories.length} US` : ''}.</p>`
    : `<p class="disc-end" id="disc-end">Découpage ${discCutDone(f) ? 'terminé' : 'lancé'} ; reste à compléter : ${esc(miss.join(', '))}.</p>`;
  // 5. Mesurer : seulement quand le ticket lié est livré (ou le bilan commencé) ; prochaine étape si aucune autre n'est en cours
  const m = discMeasure(f), m5 = !m ? '' : discRevDone(f) ? 'done' : st.includes('on') ? '' : 'on';
  // Fiche affichée : chaque étape est un bouton qui mène à sa partie de la fiche (DISC_STEP_PART)
  const step = (i, cls, num, t, d) => { const in_ = `<b>${num}</b> ${esc(t)}<small>${esc(d)}</small>`;
    return `<li class="${cls}">${f ? `<button type="button" class="disc-step" data-act="disc-go" data-part="${DISC_STEP_PART[i]}" title="Aller à la partie de la fiche : ${esc(t)}">${in_}</button>` : in_}</li>`; };
  const fifth = m ? step(4, m5, m5 === 'done' ? ico('check', 'Faite') : stepNo(5), DISC_STEP5[0], m5 === 'done' ? 'Bilan fait' : DISC_STEP5[1]) : '';
  return `<div class="disc-path-wrap"><ol class="disc-path${m ? ' n5' : ''}">${DISC_STEPS.map(([t, d], i) => step(i, st[i], st[i] === 'done' ? ico('check', 'Faite') : stepNo(i + 1), t, st[i] === 'todo' ? 'À compléter : ' + d.charAt(0).toLowerCase() + d.slice(1) : d)).join('')}${fifth}</ol>${end}</div>`;
}
const discChipsHTML = x => `<span class="disc-st ${esc(x.status)}">${esc(discStatus(x.status))}</span>${discDone(x) ? `<span class="disc-st done" title="Validée, ticket ${esc(lvl1Label())} créé dans Jira et découpé en User Stories">Discovery terminée</span>` : ''}${discMeasure(x) && discRevDone(x) ? '<span class="disc-st bilan" title="Ticket livré : chaque critère de succès a son verdict">Bilan fait</span>' : ''}${x.jiraKey ? `<span class="chip">${esc(x.jiraKey)}</span>` : ''}${discItwChip(x)}`;

/* ---- 5. Mesurer : bilan après livraison ----
   Quand le ticket Jira lié à la fiche est terminé dans le backlog lu (lecture seule : rien n'est écrit dans Jira),
   chaque critère de succès reçoit la valeur mesurée, un verdict et une date. Le bilan est rangé par texte de critère
   (f.review = [{ crit, value, verdict, date }]) : un critère réécrit repart vide, un critère retiré garde sa mesure.
   Pas de bilan « à la main » sans ticket livré : la mesure n'a de sens qu'après la livraison. Un bilan déjà commencé
   reste affiché si le ticket n'est plus lu (ses mesures ne sont jamais cachées). */
const DISC_REV = [['', '—'], ['met', 'Atteint'], ['partial', 'Partiel'], ['missed', 'Non atteint']];
const DISC_STEP5 = ['Mesurer', 'Bilan des critères de succès'];
// Bilan de la fiche, forme contrôlée : fiche d'avant le bilan (sans review), sauvegarde, synchro ou fichier importé abîmés
function discRev(f) {
  const o = x => x && typeof x === 'object' && !Array.isArray(x);
  return (Array.isArray(f && f.review) ? f.review : []).filter(r => o(r) && typeof r.crit === 'string' && r.crit.trim()).slice(0, 200)
    .map(r => ({ crit: r.crit.trim().slice(0, 20000), value: discStr(r.value), verdict: discOneOf(DISC_REV, r.verdict), date: isDate(r.date) ? r.date : '' }));
}
const discRevOf = (f, c) => discRev(f).find(r => r.crit === c) || { crit: c, value: '', verdict: '', date: '' };
// Ticket lié terminé dans le backlog lu
const discShipped = f => { const i = f && f.jiraKey && iss(f.jiraKey); return !!(i && i.cat === 'done'); };
const discRevBegun = f => discRev(f).some(r => r.value.trim() || r.verdict);
const discMeasure = f => !!(f && f.jiraKey) && (discShipped(f) || discRevBegun(f));
// Bilan fait : au moins un critère, et chacun a son verdict
const discRevDone = f => { const c = discLines(f && f.success); return c.length > 0 && c.every(x => discRevOf(f, x).verdict); };
function discRevEntry(f, crit) {
  f.review = discRev(f);
  let r = f.review.find(x => x.crit === crit);
  if (!r) { r = { crit, value: '', verdict: '', date: '' }; f.review.push(r); }
  return r;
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
// Redessine ce qui dépend du bilan, sans redessiner l'onglet : frise, pastilles de la fiche, section du bilan
function discRevPaint(f) {
  const pth = $('.disc-path-wrap'); if (pth) pth.outerHTML = discPathHTML(f);
  const ch = $(`.disc-item[data-id="${CSS.escape(f.id)}"] .chips`); if (ch) ch.innerHTML = discChipsHTML(f);
  const rv = $('#disc-rev'); if (rv) rv.innerHTML = discRevHTML(f);
  const nl = $('#disc-nav-links'); if (nl) { nl.innerHTML = discNavLinks(f); discSpy(); }
}
function discRevSum(f, crits) {
  const n = v => crits.filter(c => discRevOf(f, c).verdict === v).length, judged = crits.filter(c => discRevOf(f, c).verdict).length;
  const parts = [['met', 'atteint'], ['partial', 'partiel'], ['missed', 'non atteint']].map(([v, l]) => [n(v), l]).filter(([k]) => k).map(([k, l]) => `${k} ${l}${k > 1 ? 's' : ''}`);
  return judged === crits.length ? `Bilan fait : ${parts.join(', ')}.` : !judged ? `Bilan à faire : ${crits.length} critère${crits.length > 1 ? 's' : ''} à juger.` : `Bilan en cours : ${judged} critère${judged > 1 ? 's' : ''} sur ${crits.length} jugé${judged > 1 ? 's' : ''}${parts.length ? ` (${parts.join(', ')})` : ''}.`;
}
function discRevHTML(f) {
  if (!discMeasure(f)) return '';
  const i = iss(f.jiraKey), what = `${i ? i.type : lvl1Label()} ${f.jiraKey}`, crits = discLines(f.success);
  const state = !i ? 'n’est pas dans le backlog lu' : i.cat === 'done' ? 'est terminé dans Jira' : 'n’est plus terminé dans Jira';
  const head = `<h4 class="disc-h4">${stepNo(5)} Mesurer : bilan après livraison ${discQm('review', 'Bilan après livraison')}</h4><p class="muted" style="margin:0 0 8px">Le ticket ${esc(what)} ${state}. Pour chaque critère de succès fixé pendant la Discovery, notez la valeur mesurée et votre verdict. Le bilan reste dans Prism : rien n’est écrit dans Jira.</p>`;
  if (!crits.length) return `<div id="disc-bilan" data-anchor="review">${head}<p class="muted" style="margin:0">Aucun critère de succès sur cette fiche : ajoutez-en ci-dessus (un par ligne) pour faire le bilan.</p></div>`;
  const rows = crits.map((c, n) => {
    const r = discRevOf(f, c), a = `data-crit="${esc(c)}"`;
    return `<div class="disc-bil v-${esc(r.verdict || 'none')}"><span class="disc-bil-c">${esc(c)}</span>
      <input type="text" class="f-input" data-bil="value" ${a} value="${esc(r.value)}" placeholder="Valeur mesurée" aria-label="Valeur mesurée, critère ${n + 1}">
      <select class="f-input" data-bil="verdict" ${a} aria-label="Verdict, critère ${n + 1}">${discOpts(DISC_REV, r.verdict)}</select>
      <input type="date" class="f-input" data-bil="date" ${a} value="${esc(r.date)}" aria-label="Date de la mesure, critère ${n + 1}"></div>`;
  }).join('');
  return `<div id="disc-bilan" data-anchor="review">${head}<div class="disc-bil-h"><span>Critère de succès</span><span>Valeur mesurée</span><span>Verdict</span><span>Date</span></div>${rows}
    <p class="${discRevDone(f) ? 'disc-end ok' : 'muted'}" id="disc-bilan-sum" style="margin:6px 0 0">${esc(discRevSum(f, crits))}</p></div>`;
}
// Nombre d'entretiens rattachés à la fiche (onglet Entretiens)
const discItwChip = x => { const n = itwOfFiche(x).length; return n ? `<span class="chip itw-n" title="Entretiens rattachés à cette fiche">${n} entretien${n > 1 ? 's' : ''}</span>` : ''; };

/* ---- Repères de la fiche : barre collante en haut de la fiche ----
   Une ligne sous le bandeau, plutôt qu'un sommaire latéral : la page a déjà deux colonnes (liste des fiches, fiche),
   et une barre garde toute la largeur aux champs. Elle porte les parties (la partie visible est mise en évidence)
   et les deux actions principales, « Copier pour Jira » et « Découper », rangées là seulement (pas de doublon en bas).
   Petit écran : la liste des parties se replie derrière un bouton qui affiche la partie visible.
   Chaque partie de la fiche porte data-anchor (le bouton qui y mène, data-part) ; les étapes de la frise y mènent aussi (DISC_STEP_PART). */
const DISC_PARTS = [['problem', 'Problème'], ['job', 'Job'], ['outcome', 'Résultat'], ['solution', 'Solution'], ['behaviors', 'Comportements'], ['success', 'Critères'],
  ['itw', 'Entretiens'], ['hyp', 'Hypothèses'], ['dec', 'Décisions'], ['delivery', 'Delivery'], ['review', 'Bilan']];
const DISC_STEP_PART = ['problem', 'hyp', 'delivery', 'delivery', 'review'];   // 1. Cadrer … 5. Mesurer
const DISC_NAV = { open: false, lock: null, lockY: 0 };   // liste dépliée (petit écran) ; partie choisie, en évidence jusqu'au prochain défilement
const discPart = k => `<span class="disc-anchor" data-anchor="${k}"></span>`;
const discNavLinks = f => DISC_PARTS.filter(([k]) => k !== 'review' || discMeasure(f))
  .map(([k, t]) => `<button type="button" class="disc-nav-a" data-act="disc-go" data-part="${k}">${esc(t)}</button>`).join('');
function discNavHTML(f) {
  const T = esc(lvl1Label());
  return `<nav class="disc-nav" aria-label="Parties de la fiche">
    <button type="button" class="disc-nav-tog" data-act="disc-nav-tog" aria-expanded="false" aria-controls="disc-nav-links" title="Aller à une autre partie de la fiche"><b class="disc-nav-cur">${esc(DISC_PARTS[0][1])}</b> ${ico('caret')}</button>
    <div class="disc-nav-links" id="disc-nav-links">${discNavLinks(f)}</div>
    <span class="disc-nav-acts"><button class="btn small primary" data-act="disc-copy" title="Copier une description de ticket ${T} à coller dans Jira">Copier pour Jira</button><button class="btn small" data-act="disc-cut" title="Ouvrir le Découpage INVEST avec le texte de la fiche">${ico('cut')} Découper<span class="disc-nav-long"> en User Stories</span></button></span></nav>`;
}
// Hauteur du bandeau (collant, sur plusieurs lignes en petit écran) : la barre se colle juste dessous
const discTopH = () => { const h = $('header.top'); return h ? h.getBoundingClientRect().height : 0; };
function discNavOpen(open) {
  const n = $('.disc-nav'); if (!n) return;
  DISC_NAV.open = open; n.classList.toggle('open', open); $('.disc-nav-tog', n).setAttribute('aria-expanded', String(open));
}
// Défile jusqu'à une partie : son haut arrive juste sous la barre
function discGo(k) {
  const el = $(`.disc-edit [data-anchor="${k}"]`), n = $('.disc-nav'); if (!el || !n) return;
  discNavOpen(false);
  window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - discTopH() - n.offsetHeight - 8);
  DISC_NAV.lock = k; DISC_NAV.lockY = window.scrollY;
  discSpy();
}
// Partie visible : la dernière dont le haut a passé le bas de la barre ; en bas de page, la dernière à l'écran.
// Une partie choisie dans la barre ou la frise reste en évidence jusqu'au défilement suivant (en bas de page, elle n'arrive pas en haut).
function discSpy() {
  const n = $('.disc-nav'); if (!n) return;
  n.style.top = discTopH() + 'px';
  const parts = $$('.disc-edit [data-anchor]'); if (!parts.length) return;
  const under = discTopH() + n.offsetHeight, line = under + 24, top = x => x.getBoundingClientRect().top;
  let cur = parts[0];
  parts.forEach(x => { if (top(x) <= line) cur = x; });
  if (window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) parts.forEach(x => { if (top(x) < window.innerHeight) cur = x; });
  const lk = DISC_NAV.lock && parts.find(x => x.dataset.anchor === DISC_NAV.lock);
  if (lk && Math.abs(window.scrollY - DISC_NAV.lockY) < 2) cur = lk; else DISC_NAV.lock = null;
  $$('.disc-nav-a', n).forEach(a => { const on = a.dataset.part === cur.dataset.anchor; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  const c = $('.disc-nav-cur', n), p = DISC_PARTS.find(x => x[0] === cur.dataset.anchor); if (c && p) c.textContent = p[1];
}
let discSpyQueued = false;
const discSpySoon = () => { if (discSpyQueued) return; discSpyQueued = true; requestAnimationFrame(() => { discSpyQueued = false; discSpy(); }); };
window.addEventListener('scroll', discSpySoon, { passive: true });
window.addEventListener('resize', discSpySoon);
function bindDiscovery() { DISC_NAV.open = false; DISC_NAV.lock = null; discSpy(); }

/* ---- Rendu de l'onglet ---- */
const DISC_IMPORT_TIP = 'Ajouter une fiche exportée depuis Prism (fichier .json)';
function viewDiscovery() {
  const f = discCur(); if (f) DISC.sel = f.id;
  // Créer ou importer une fiche : dans la page (liste des fiches, ou invitation si aucune), pas dans le bloc titre, pour ne pas les montrer deux fois
  const head = pageHead({ title: 'Discovery', help: DISC_GUIDE_BTN, extra: discPathHTML(f),
    sub: `Cadrez une opportunité et prouvez-la avant d’en faire un ticket ${esc(lvl1Label())} dans Jira.` });
  if (!f) return `${head}<section class="panel"><div class="empty">Aucune fiche de cadrage pour l’instant.<br><br><button class="btn primary" data-act="disc-new">+ Nouvelle fiche</button> <button class="btn" data-act="disc-import" title="${DISC_IMPORT_TIP}">Importer une fiche</button></div></section>`;
  const an = discCutKey(f) && analysesOf(discCutKey(f)), j = f.job || {}, list = DISC.learn ? S.discovery.filter(x => x.status === 'drop') : S.discovery;
  // Libellé d'un champ : infobulle (la question à se poser) et, pour une partie de la fiche, son « ? » vers le mode d'emploi
  const tt = k => DISC_FIELD_TIPS[k] ? ` title="${esc(DISC_FIELD_TIPS[k])}"` : '';
  const lab = (k, label) => `<div class="disc-lab"><label class="f" for="disc-${k}"${tt(k)}>${label}</label>${DISC_FIELD_HELP[k] ? discQm(...DISC_FIELD_HELP[k]) : ''}</div>`;
  const txt = (k, label, ph) => `${lab(k, esc(label))}<textarea class="f-input" rows="3" id="disc-${k}" data-disc="${k}" placeholder="${esc(ph)}"${tt(k)}>${esc(f[k] || '')}</textarea>`;
  const jobIn = (k, label, ph) => `<div><label class="f" for="disc-${k}"${tt(k)}>${label}</label><input type="text" class="f-input" id="disc-${k}" data-disc="${k}" value="${esc(j[k] || '')}" placeholder="${esc(ph)}"${tt(k)}></div>`;
  return `
  ${head}
  <div class="disc-grid">
    <section class="panel disc-list"><h3>Fiches <span class="muted">(${S.discovery.length})</span></h3>
      <div class="toolbar list-act"><button class="btn primary small" data-act="disc-new">+ Nouvelle fiche</button><button class="btn small" data-act="disc-import" title="${DISC_IMPORT_TIP}">Importer une fiche</button></div>
      <button class="btn small" data-act="disc-learn" aria-pressed="${DISC.learn}" title="N’afficher que les fiches abandonnées, avec la raison de l’abandon" style="margin-bottom:8px">Abandonnées : ce qu’on a appris</button>
      ${list.length ? list.map(x => `<button class="disc-item ${x === f ? 'on' : ''}" data-act="disc-sel" data-id="${esc(x.id)}"><span class="disc-t">${esc(x.title || 'Sans titre')}</span>
        <span class="chips">${discChipsHTML(x)}</span>${DISC.learn ? `<small class="disc-learn">Appris : ${esc(short(discLearned(x), 200))}</small>` : ''}</button>`).join('') : '<p class="muted">Aucune fiche abandonnée.</p>'}
    </section>
    <section class="panel disc-edit">
      ${discNavHTML(f)}
      <div class="grid2"><div>${lab('title', 'Titre de l’opportunité')}<input type="text" class="f-input" id="disc-title" data-disc="title" value="${esc(f.title)}" placeholder="ex. Paiement fractionné"${tt('title')}></div>
        <div>${lab('status', 'Statut')}<select class="f-input" id="disc-status" data-disc="status"${tt('status')}>${DISC_STATUS.map(([v, l]) => `<option value="${v}" ${f.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
      ${discPart('problem')}${txt(...DISC_TEXT[0])}${txt(...DISC_TEXT[1])}
      ${discPart('job')}<h4 class="disc-h4">Job à accomplir ${discQm('job', 'Job à accomplir')}</h4>
      <div class="grid3">${jobIn('when', 'Quand…', 'la situation')}${jobIn('want', 'je veux…', 'la motivation')}${jobIn('so', 'afin de…', 'le bénéfice attendu')}</div>
      <p class="muted" style="margin:6px 0 0" id="disc-job">${esc(discJob(j) || DISC_JOB_EMPTY)}</p>
      ${discPart('outcome')}${txt(...DISC_TEXT[2])}${discPart('solution')}${txt(...DISC_TEXT[3])}
      ${discPart('behaviors')}${txt(...DISC_TEXT[6])}
      <p class="muted" style="margin:4px 0 0">Un comportement par ligne, avec un acteur et une action (« Le client doit pouvoir… », « Le système doit… ») : le découpage INVEST en fait des User Stories, même sans IA.</p>
      <div class="grid2"><div>${txt(...DISC_TEXT[4])}</div><div>${discPart('success')}${txt(...DISC_TEXT[5])}</div></div>
      ${discPart('itw')}<h4 class="disc-h4">Entretiens ${discQm('itw', 'Entretiens')}</h4>
      ${itwFicheHTML(f)}
      ${discPart('hyp')}<h4 class="disc-h4">Hypothèses et expériences ${DISC_HELP_BTN}</h4>
      <p class="muted" style="margin:0 0 8px">Ce qui doit être vrai pour que la solution marche. Pour chacune : son importance, la preuve dont vous disposez, puis l’expérience et son critère de succès, fixé avant de la lancer. Citez les entretiens qui les étayent (onglet Entretiens). Les hypothèses confirmées sont reprises dans « Copier pour Jira ».</p>
      <div id="disc-hyps">${discHypHTML(f)}</div>
      <div class="toolbar" style="margin-top:8px"><button class="btn" data-act="disc-hyp-add">+ Hypothèse</button></div>
      ${discMatrixHTML(f)}${discRiskHTML(f)}
      ${discPart('dec')}<h4 class="disc-h4">Décisions ${discQm('status', 'Statut et décisions')}</h4>
      ${discDecHTML(f)}
      ${discPart('delivery')}<h4 class="disc-h4">Passage à la Delivery ${discQm('jira', 'Copier pour Jira')}</h4>
      <p class="muted" style="margin:0 0 8px">Cette fiche deviendra un ticket ${esc(lvl1Label())} dans Jira : « Copier pour Jira », en haut de la fiche, copie son titre et sa description, à coller dans un nouveau ticket ${esc(lvl1Label())} (Prism ne le crée pas), puis saisissez ci-dessous la clé de ce ticket.</p>
      ${f.status !== 'valid' ? `<div class="warnbox" id="disc-warn">Cette fiche n’est pas encore « Validée » (statut : ${esc(discStatus(f.status))}). Vous pouvez déjà la copier ou la découper, mais d’ordinaire on attend que l’opportunité soit validée.</div>` : ''}
      <div class="toolbar"><span class="muted">${an ? `Découpage du ${new Date(an.savedAt).toLocaleDateString('fr-FR')} : ${an.stories.length} US, dont ${plural(an.stories.filter(x => x.reviewStatus === 'accepted').length, 'acceptée')}` : 'Pas encore découpée en User Stories'}</span>${discQm('cut', 'Découpage INVEST')}
        <span class="grow"></span><button class="btn" data-act="disc-export" title="Télécharger la fiche (fichier .json) pour la partager ou l’importer ailleurs">Exporter la fiche</button><button class="btn danger" data-act="disc-del">Supprimer la fiche</button></div>
      <div class="grid2" style="margin-top:8px"><div><label class="f" for="disc-jiraKey"${tt('jiraKey')}>Clé Jira du ticket ${esc(lvl1Label())}</label><input type="text" class="f-input" id="disc-jiraKey" data-disc="jiraKey" value="${esc(f.jiraKey || '')}" placeholder="ex. PAY-12"${tt('jiraKey')}></div>
        <div id="disc-jira" style="align-self:end">${discJiraHTML(f)}</div></div>
      <div id="disc-rev">${discRevHTML(f)}</div>
    </section>
  </div>`;
}
