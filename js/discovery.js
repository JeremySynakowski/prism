/* Prism — Onglet Discovery : fiches de cadrage d’une opportunité, avant Jira. */
'use strict';

/* =====================================================================
   Fiches de cadrage (S.discovery) : problème, persona, job à accomplir,
   résultat visé, solution, comportements attendus, hors périmètre, critères de succès, statut,
   hypothèses (test cards), journal des décisions go/no-go et atelier d'affinage (Example Mapping).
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
const DISC = { sel: null, cut: null, learn: false, show: false };   // fiche affichée ; fiche envoyée au découpage INVEST ; filtre « ce qu'on a appris » ; mode présentation de l'atelier
const discStatus = v => (DISC_STATUS.find(s => s[0] === v) || DISC_STATUS[0])[1];
const discCur = () => S.discovery.find(f => f.id === DISC.sel) || S.discovery[0] || null;
const discOf = k => S.discovery.filter(f => k && f.jiraKey === k);
const discLines = s => String(s || '').split(/\r?\n/).map(x => x.trim().replace(/^[-•*]\s*/, '')).filter(Boolean);

function discNew() {
  const f = { id: uid(), title: '', problem: '', persona: '', job: { when: '', want: '', so: '' }, outcome: '', solution: '', behaviors: '', outOfScope: '', success: '',
    hypotheses: [], decisions: [], rules: [], questions: [], status: 'explore', jiraKey: '', analysisKey: '', created: Date.now(), updated: Date.now() };
  S.discovery.unshift(f); DISC.sel = f.id; save(); render();
  const t = $('[data-disc="title"]'); if (t) t.focus();
}
// « Quand…, je veux…, afin de… » : les mots déjà tapés par l'utilisateur ne sont pas doublés
function discJob(j) {
  const w = String(j.when || '').trim().replace(/^quand\s+/i, ''), v = String(j.want || '').trim().replace(/^je veux\s+/i, ''), a = String(j.so || '').trim().replace(/^afin (de |d[’'])\s*/i, '');
  const parts = [w && 'Quand ' + w, v && 'je veux ' + v, a && (/^[aeiouyéèêàâîôûh]/i.test(a) ? 'afin d’' : 'afin de ') + a].filter(Boolean);
  if (!parts.length) return '';
  const s = parts.join(', ').replace(/[\s.]+$/, '');
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}
// Sections de la description de Feature : [titre, texte] ou [titre, liste].
// Les hypothèses confirmées et les questions ouvertes de l'atelier ne vont que dans la copie pour Jira (withHyp),
// pas dans le texte du découpage INVEST ; les règles et exemples de l'atelier vont dans les deux.
function discSections(f, withHyp) {
  const conf = withHyp ? discHyps(f).filter(h => h.verdict === 'confirmed' && String(h.text || '').trim())
    .map(h => String(h.text).trim() + (String(h.result || '').trim() ? ` (${String(h.result).trim()})` : '')) : [];
  return [['Problème', f.problem], ['Persona', f.persona], ['Job à accomplir', discJob(f.job || {})], ['Résultat visé', f.outcome], ['Solution retenue', f.solution],
    ['Comportements attendus', discLines(f.behaviors)], ['Hors périmètre', discLines(f.outOfScope)], ['Critères de succès', discLines(f.success)],
    ['Règles métier et exemples', discMapLines(f)], ['Hypothèses confirmées', conf], ['Questions ouvertes', withHyp ? discOpenQs(f).map(q => String(q.text).trim()) : []]]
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
// Envoie le texte de la fiche au découpage INVEST (description libre) ; retrouve le découpage déjà fait
function discCut() {
  const f = discCur(); if (!f) return;
  if (!discSections(f).length) return toast('Complétez la fiche avant de la découper', 'err');
  if (IV.running) { toast('Une analyse est déjà en cours dans le Découpage INVEST', 'err'); return go('invest'); }
  const text = discHead(f) + '\n\n' + discText(f), prev = f.analysisKey && analysesOf(f.analysisKey);
  DISC.cut = { id: f.id, head: discHead(f) };
  IV.input = text; IV.picked = {}; ivResetUi();
  IV.cur = prev ? Object.assign({}, prev, { stories: prev.stories.map(upgradeStory) }) : null;
  const when = prev ? new Date(prev.savedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
  IV.msg = { kind: 'info', text: !prev ? `Texte de la fiche « ${f.title || 'Sans titre'} » repris en description libre : complétez-le si besoin, puis lancez « Générer les User Stories ».`
    : prev.input === text ? `Découpage de la fiche « ${f.title || 'Sans titre'} » du ${when}.`
    : `La fiche a changé depuis son découpage du ${when} : le texte ci-dessus est à jour, relancez « Générer les User Stories » pour refaire le découpage.` };
  go('invest');
}
// Appelée par le découpage INVEST à la fin d'une analyse : relie l'analyse à la fiche qui l'a lancée.
// Renvoie la phrase à ajouter au message de fin d'analyse ('' si l'analyse ne vient pas d'une fiche).
function discLinkAnalysis(input, key) {
  const c = DISC.cut; if (!c || !String(input || '').startsWith(c.head)) return '';
  const f = S.discovery.find(x => x.id === c.id); if (!f) return '';
  f.analysisKey = key; save();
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
  if (['when', 'want', 'so'].includes(k)) { f.job = f.job || {}; f.job[k] = el.value; const j = $('#disc-job'); if (j) j.textContent = discJob(f.job) || '—'; }
  else f[k] = el.value;
  f.updated = Date.now(); saveSoon();
  if (k === 'title') { const t = $(`.disc-item[data-id="${CSS.escape(f.id)}"] .disc-t`); if (t) t.textContent = f.title || 'Sans titre'; }
}
function discChange(el) {
  const f = discCur(), k = el.dataset.disc; if (!f) return;
  if (k === 'jiraKey') {
    f.jiraKey = el.value.trim().toUpperCase(); el.value = f.jiraKey; save();
    const j = $('#disc-jira'); if (j) j.innerHTML = discJiraHTML(f);
    const pth = $('.disc-path-wrap'); if (pth) pth.outerHTML = discPathHTML(f);
    const ch = $(`.disc-item[data-id="${CSS.escape(f.id)}"] .chips`); if (ch) ch.innerHTML = discChipsHTML(f);
    return;
  }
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
    hypotheses: discHyps(f).map(h => ({ id: h.id, ...Object.fromEntries(DISC_HYP_TEXT.map(k => [k, h[k] || ''])), type: h.type, importance: h.importance, evidence: h.evidence, verdict: h.verdict })),
    decisions: discDecs(f).map(d => ({ status: d.status, date: d.date || '', reason: d.reason || '', hyps: Array.isArray(d.hyps) ? d.hyps : [] })),
    rules: discRules(f).map(r => ({ text: r.text || '', examples: discExs(r).map(x => ({ text: x.text || '' })) })),
    questions: discQuestions(f).map(q => ({ text: q.text || '', answer: q.answer || '', done: !!q.done })) };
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
    return { id, ...Object.fromEntries(DISC_HYP_TEXT.map(k => [k, discStr(h[k])])), type: discOneOf(DISC_HYP_TYPES, h.type),
      importance: discOneOf(DISC_IMP, h.importance), evidence: discOneOf(DISC_EVI, h.evidence), verdict: discOneOf(DISC_VERDICTS, h.verdict) };
  });
  const decisions = discObjs(x.decisions).filter(d => d.status === 'valid' || d.status === 'drop').map(d => ({ id: uid(), status: d.status,
    date: typeof d.date === 'string' && isDate(d.date) ? d.date : '', reason: discStr(d.reason),
    hyps: (Array.isArray(d.hyps) ? d.hyps : []).filter(h => typeof h === 'string' && ids.has(h)).map(h => ids.get(h)), at: Date.now() }));
  return { id: uid(), ...Object.fromEntries(DISC_FIELDS.map(k => [k, discStr(x[k])])), job: { when: discStr(j.when), want: discStr(j.want), so: discStr(j.so) },
    hypotheses, decisions,
    rules: discObjs(x.rules).map(r => ({ id: uid(), text: discStr(r.text), examples: discObjs(r.examples).map(e => ({ id: uid(), text: discStr(e.text) })) })),
    questions: discObjs(x.questions).map(q => ({ id: uid(), text: discStr(q.text), answer: discStr(q.answer), done: q.done === true })),
    status: DISC_STATUS.some(s => s[0] === x.status) ? x.status : 'explore', jiraKey: /^[A-Z][A-Z0-9_]*-\d+$/.test(key) ? key : '',
    analysisKey: '', created: Date.now(), updated: Date.now() };
}
async function discImport(file) {
  const bad = 'Ce fichier n’est pas une fiche de cadrage exportée par Prism';
  let data; try { data = JSON.parse(await file.text()); } catch { return toast(bad, 'err'); }
  const list = data && data.app === 'outil-po' && data.type === 'fiche-cadrage' && Array.isArray(data.fiches) ? data.fiches.filter(x => x && typeof x === 'object') : [];
  if (!list.length) return toast(bad, 'err');
  const added = list.slice(0, 200).map(discClean);
  S.discovery.unshift(...added); DISC.sel = added[0].id; save(); render();
  toast(`${added.length} fiche(s) importée(s)`, 'ok');
}

/* ---- Hypothèses et expériences (test cards) ----
   « Nous pensons que… », type, importance × preuve, puis l'expérience : méthode, critère de succès
   défini avant le test, résultat observé et verdict. Une hypothèse tranchée (confirmée ou infirmée) compte comme prouvée. */
const DISC_HYP_TYPES = [['desir', 'Désirabilité'], ['viab', 'Viabilité'], ['faisa', 'Faisabilité'], ['usab', 'Utilisabilité']];
const DISC_IMP = [['low', 'Faible'], ['high', 'Forte']];
const DISC_EVI = [['weak', 'Faible'], ['strong', 'Solide']];
const DISC_VERDICTS = [['open', 'À tester'], ['confirmed', 'Confirmée'], ['refuted', 'Infirmée'], ['inconclusive', 'Non concluante']];
const DISC_HYP_TEXT = ['text', 'method', 'criterion', 'result'];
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

function discHypAdd() {
  const f = discCur(); if (!f) return;
  f.hypotheses = discHyps(f);
  f.hypotheses.push({ id: uid(), text: 'Nous pensons que ', type: 'desir', importance: 'low', evidence: 'weak', method: '', criterion: '', result: '', verdict: 'open' });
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
  if (DISC_HYP_TEXT.includes(k)) { h[k] = el.value; save(); }
}
const discOpts = (list, v) => list.map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${esc(l)}</option>`).join('');
function discHypHTML(f) {
  const hs = discHyps(f);
  if (!hs.length) return '<p class="muted" style="margin:0">Aucune hypothèse pour l’instant. Formulez ce qui doit être vrai pour que la solution marche (« Nous pensons que… »), puis testez d’abord les plus importantes et les moins prouvées.</p>';
  return hs.map((h, i) => {
    const id = `hyp-${i}`, sel = (k, label, list) => `<div><label class="f" for="${id}-${k}">${label}</label><select class="f-input" id="${id}-${k}" data-hyp="${k}" data-id="${esc(h.id)}">${discOpts(list, h[k])}</select></div>`;
    const inp = (k, label, ph) => `<div><label class="f" for="${id}-${k}">${label}</label><input type="text" class="f-input" id="${id}-${k}" data-hyp="${k}" data-id="${esc(h.id)}" value="${esc(h[k] || '')}" placeholder="${esc(ph)}"></div>`;
    return `<div class="disc-hyp v-${esc(h.verdict)}"><div class="disc-hyp-head"><b>H${i + 1}</b>
      <textarea class="f-input" rows="2" id="${id}-text" aria-label="Hypothèse H${i + 1}" data-hyp="text" data-id="${esc(h.id)}" placeholder="Nous pensons que…">${esc(h.text || '')}</textarea>
      <button class="btn small danger" data-act="disc-hyp-del" data-id="${esc(h.id)}" title="Supprimer cette hypothèse">Supprimer</button></div>
      <div class="grid4">${sel('type', 'Type', DISC_HYP_TYPES)}${sel('importance', 'Importance', DISC_IMP)}${sel('evidence', 'Preuve actuelle', DISC_EVI)}${sel('verdict', 'Verdict', DISC_VERDICTS)}</div>
      <div class="grid3">${inp('method', 'Expérience', 'ex. Smoke test, prototype, entretiens')}${inp('criterion', 'Critère de succès (défini avant)', 'ex. Au moins 3 % de clics')}${inp('result', 'Résultat observé', 'ex. 4,2 % de clics')}</div></div>`;
  }).join('');
}
function discMatrixHTML(f) {
  const hs = discHyps(f); if (!hs.length) return '';
  const cell = ([q, t, d]) => `<div class="disc-q q-${q}" data-q="${q}"><b>${esc(t)}</b><small>${esc(d)}</small><span>${hs.map((h, i) => discQuad(h) === q
    ? `<span class="disc-hc v-${esc(h.verdict)}" title="${esc(h.text || '')} · ${esc(discLabel(DISC_VERDICTS, h.verdict))}">H${i + 1}</span>` : '').join('')}</span></div>`;
  return `<div class="disc-mx" aria-label="Matrice importance × preuve"><span class="disc-mx-y">Importance ↑</span>${DISC_Q.map(cell).join('')}<span class="disc-mx-x">Preuve →</span></div>`;
}
function discRiskHTML(f) {
  const r = discRisks(f);
  return f.status === 'valid' && r.length ? `<div class="warnbox" id="disc-hyp-warn">Fiche « Validée » alors que ${r.length} hypothèse(s) importante(s) ne sont pas confirmées : ${r.join(', ')}. Rien n’est bloqué ; vérifiez qu’elles ne remettent pas la décision en cause.</div>` : '';
}

/* ---- Décision go/no-go : raison, date et hypothèses justificatives, notées au passage à Validée ou Abandonnée ---- */
function discDecide(f, v, el) {
  const hs = discHyps(f), r = discRisks(f), pre = h => v === 'valid' ? h.verdict === 'confirmed' : h.verdict === 'refuted';
  let done = false;
  const html = `<div id="disc-dec"><p>Fiche « ${esc(f.title || 'Sans titre')} » : passage au statut <b>${esc(discStatus(v))}</b>. Notez pourquoi, pour vous en souvenir et pour l’expliquer.</p>
    ${v === 'valid' && r.length ? `<div class="warnbox">${r.length} hypothèse(s) importante(s) non confirmée(s) : ${r.join(', ')}. Vous pouvez valider quand même : la décision sera notée.</div>` : ''}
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

/* ---- Atelier d'affinage (Example Mapping) ----
   En séance avec l'équipe (PO, développeur, testeur) : les règles métier de la solution, des exemples concrets
   sous chaque règle et les questions auxquelles personne ne sait répondre. Mode présentation pour projeter l'atelier.
   discRules, discQuestions et discOpenQs ne font que lire la fiche : un futur ordre du jour de séance peut les reprendre. */
const discRules = f => Array.isArray(f && f.rules) ? f.rules : [];
const discExs = r => Array.isArray(r && r.examples) ? r.examples : [];
const discQuestions = f => Array.isArray(f && f.questions) ? f.questions : [];
const discOpenQs = f => discQuestions(f).filter(q => !q.done && String(q.text || '').trim());
// « Règle : … » puis ses « Exemple : … », une ligne chacun (le moteur local n'en fait jamais une User Story à part)
const discMapLines = f => discRules(f).flatMap(r => [String(r.text || '').trim() && 'Règle : ' + String(r.text).trim(),
  ...discExs(r).map(x => String(x.text || '').trim() && 'Exemple : ' + String(x.text).trim())]).filter(Boolean);
const discN = (n, w, w2 = '') => `${n} ${w}${n > 1 ? 's' : ''}${w2 ? ' ' + w2 + (n > 1 ? 's' : '') : ''}`;
function discMapSum(f) {
  const rs = discRules(f);
  return `${discN(rs.length, 'règle')} · ${discN(rs.reduce((a, r) => a + discExs(r).length, 0), 'exemple')} · ${discN(discOpenQs(f).length, 'question', 'ouverte')}`;
}
const discRuleOf = id => discRules(discCur()).find(r => r.id === id);
const discQOf = id => discQuestions(discCur()).find(q => q.id === id);
function discMapDone(f, k, id) {
  f.updated = Date.now(); save(); render();
  if (k) { const t = $(`[data-map="${k}"][data-id="${CSS.escape(id)}"]`); if (t) t.focus(); }
}
function discRuleAdd() {
  const f = discCur(); if (!f) return;
  const r = { id: uid(), text: '', examples: [] };
  f.rules = discRules(f); f.rules.push(r); discMapDone(f, 'rule', r.id);
}
function discExAdd(rid) {
  const f = discCur(), r = discRuleOf(rid); if (!r) return;
  const x = { id: uid(), text: '' };
  r.examples = discExs(r); r.examples.push(x); discMapDone(f, 'ex', x.id);
}
function discQAdd() {
  const f = discCur(); if (!f) return;
  const q = { id: uid(), text: '', answer: '', done: false };
  f.questions = discQuestions(f); f.questions.push(q); discMapDone(f, 'q', q.id);
}
async function discRuleDel(id) {
  const f = discCur(), i = discRules(f).findIndex(r => r.id === id); if (i < 0) return;
  const r = f.rules[i], n = discExs(r).length;
  if ((String(r.text || '').trim() || n) && !await confirmBox(`Supprimer la règle R${i + 1}${n ? ` et ses ${n} exemple(s)` : ''} ?`)) return;
  f.rules.splice(i, 1); discMapDone(f);
}
function discExDel(rid, id) {
  const f = discCur(), r = discRuleOf(rid); if (!r) return;
  r.examples = discExs(r).filter(x => x.id !== id); discMapDone(f);
}
function discQDel(id) {
  const f = discCur(); if (!f) return;
  f.questions = discQuestions(f).filter(q => q.id !== id); discMapDone(f);
}
// Texte : enregistré pendant la frappe, sans redessiner (le curseur reste en place)
function discMapInput(el) {
  const f = discCur(), k = el.dataset.map; if (!f) return;
  const it = k === 'rule' ? discRuleOf(el.dataset.id) : k === 'ex' ? discExs(discRuleOf(el.dataset.rid)).find(x => x.id === el.dataset.id) : discQOf(el.dataset.id);
  if (!it || !['rule', 'ex', 'q', 'qa'].includes(k)) return;
  it[k === 'qa' ? 'answer' : 'text'] = el.value; f.updated = Date.now(); saveSoon();
  if (el.tagName === 'TEXTAREA') discFit(el);
  if (k !== 'q') return;
  const s = $('#disc-map-sum'), w = $('#disc-q-warn');
  if (s) s.textContent = discMapSum(f);
  if (w) w.outerHTML = discQWarnHTML(f);
}
// Avertissement non bloquant au passage à la Delivery (élément toujours présent, pour la mise à jour pendant la frappe)
function discQWarnHTML(f) {
  const n = discOpenQs(f).length;
  return n ? `<div class="warnbox" id="disc-q-warn">${n} question(s) de l’atelier restent ouvertes. Rien n’est bloqué ; elles sont reprises dans « Copier pour Jira ».</div>` : '<div id="disc-q-warn" hidden></div>';
}
// Cartes à la hauteur de leur texte : rien n'est coupé à l'écran projeté
function discFit(el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; }
function bindDiscovery(v) { $$('textarea.map-card', v).forEach(discFit); }
function discMapChange(el) {
  const f = discCur(); if (!f) return;
  if (el.dataset.map !== 'qdone') return save();
  const q = discQOf(el.dataset.id); if (!q) return;
  q.done = el.checked; discMapDone(f);
}
function discMapHTML(f, big) {
  const rs = discRules(f), qs = discQuestions(f), A = x => `data-id="${esc(x.id)}"`;
  const card = (k, x, label, ph, more = '') => `<textarea class="f-input map-card ${k}" rows="2" data-map="${k}" ${A(x)}${more} aria-label="${esc(label)}" placeholder="${esc(ph)}">${esc(x.text || '')}</textarea>`;
  const rule = (r, i) => {
    const xs = discExs(r), rid = ` data-rid="${esc(r.id)}"`;
    return `<div class="map-rule${xs.length ? '' : ' bare'}"><div class="map-head"><b class="map-num">R${i + 1}</b><span class="grow"></span>
      <button class="btn small danger" data-act="disc-rule-del" ${A(r)} title="Supprimer cette règle et ses exemples">Supprimer</button></div>
      ${card('rule', r, `Règle R${i + 1}`, 'Une règle métier, ex. Le paiement en trois fois est réservé aux paniers d’au moins 100 €')}
      ${xs.map((x, j) => `<div class="map-ex">${card('ex', x, `Exemple ${j + 1} de la règle R${i + 1}`, 'Un cas concret, ex. Panier de 250 € : trois échéances de 83,33 €', rid)}
        <button class="btn small map-x" data-act="disc-ex-del" ${A(x)}${rid} title="Supprimer cet exemple" aria-label="Supprimer cet exemple">×</button></div>`).join('')}
      ${xs.length ? '' : '<p class="map-bare">Aucun exemple : illustrez cette règle par un cas concret.</p>'}
      <button class="btn small" data-act="disc-ex-add"${rid}>+ Exemple</button></div>`;
  };
  const q = (x, i) => `<div class="map-q${x.done ? ' done' : ''}">${card('q', x, `Question ${i + 1}`, 'Ce que personne ne sait en séance, ex. Que se passe-t-il si une échéance est refusée ?')}
    <input type="text" class="f-input map-qa" data-map="qa" ${A(x)} value="${esc(x.answer || '')}" aria-label="Réponse à la question ${i + 1}" placeholder="Réponse, une fois trouvée">
    <div class="map-head"><label class="chk"><input type="checkbox" data-map="qdone" ${A(x)} ${x.done ? 'checked' : ''}> Résolue</label><span class="grow"></span>
      <button class="btn small danger" data-act="disc-q-del" ${A(x)} title="Supprimer cette question">Supprimer</button></div></div>`;
  return `<div class="disc-map${big ? ' big' : ''}">
    <div><h5>Règles et exemples</h5><div class="map-rules">${rs.map(rule).join('')}<button class="btn map-add" data-act="disc-rule-add">+ Règle</button></div></div>
    <div class="map-qs"><h5>Questions</h5>${qs.map(q).join('')}<button class="btn" data-act="disc-q-add">+ Question</button></div></div>`;
}
function discMapSectionHTML(f) {
  return `<h4>Atelier d’affinage (Example Mapping)</h4>
      <p class="muted" style="margin:0 0 8px" id="disc-map-help">En séance avec l’équipe (PO, développeur, testeur) : listez les règles métier de la solution, illustrez chacune par des exemples concrets et notez les questions auxquelles personne ne sait répondre. Une règle sans exemple est souvent mal comprise ; beaucoup de questions ouvertes : la fiche n’est pas prête. Les règles et exemples sont repris dans « Copier pour Jira » et dans le découpage en User Stories, les questions ouvertes dans « Copier pour Jira ».</p>
      <div class="toolbar"><b id="disc-map-sum">${esc(discMapSum(f))}</b><span class="grow"></span>
        <button class="btn" data-act="disc-show" title="Afficher l’atelier en plein écran pour le projeter en séance (Échap pour sortir)">Présenter l’atelier</button></div>
      ${discMapHTML(f)}`;
}
// Mode présentation : l'atelier seul, en grand, par-dessus tout l'écran (Échap ou « Quitter » pour sortir)
function discShowHTML(f) {
  return `<div id="disc-show" class="disc-show" role="dialog" aria-modal="true" aria-label="Atelier d’affinage">
    <div class="show-head"><div><small>Atelier d’affinage</small><h2>${esc(f.title || 'Sans titre')}</h2>${String(f.solution || '').trim() ? `<p>${esc(short(f.solution, 300))}</p>` : ''}</div>
      <span class="grow"></span><b id="disc-map-sum">${esc(discMapSum(f))}</b><button class="btn" data-act="disc-show-off">Quitter (Échap)</button></div>
    ${discMapHTML(f, true)}</div>`;
}
function discShow() {
  if (!discCur()) return;
  DISC.show = true; render();
  const el = document.documentElement;   // plein écran du navigateur si possible ; sinon, le calque couvre la fenêtre
  if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().catch(() => {});
}
function discShowOff() {
  if (!DISC.show) return;
  DISC.show = false;
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  render();
}

/* ---- Parcours de la fiche : ① Cadrer → ② Valider → ③ Créer dans Jira → ④ Découper ---- */
const DISC_STEPS = [['Cadrer', 'Problème, persona, résultat visé'], ['Valider', 'Statut « Validée »'],
  ['Créer dans Jira', 'Copier-coller, puis saisir la clé'], ['Découper en User Stories', 'Découpage INVEST rattaché']];
// Le découpage compte dès que sa clé est sur la fiche, même si l'analyse a été purgée depuis (30 au plus)
const discFacts = f => [false, f.status === 'valid', !!f.jiraKey, !!f.analysisKey];
// Étape la plus avancée réellement faite (1 à 4), 0 sans fiche
function discStep(f) {
  if (!f) return 0;
  const k = discFacts(f).lastIndexOf(true);
  return k < 0 ? 1 : k + 1;
}
// Ce qui manque à une fiche découpée pour terminer sa Discovery (critère strict : Validée, clé Jira, découpage)
const discMissing = f => [f.status !== 'valid' && 'statut « Validée »', !f.jiraKey && 'clé Jira du ticket ' + lvl1Label()].filter(Boolean);
const discDone = f => !!(f && f.analysisKey) && !discMissing(f).length;
// État de chaque étape : done (faite), todo (sautée alors qu'une suivante est faite : à compléter, non bloquant),
// on (prochaine étape à faire), '' (à venir). ① Cadrer est faite dès qu'une étape suivante l'est.
function discStepStates(f) {
  if (!f) return ['', '', '', ''];
  const n = discStep(f), facts = discFacts(f);
  return facts.map((x, i) => i === 0 ? (n > 1 ? 'done' : 'on') : x ? 'done' : i + 1 < n ? 'todo' : n > 1 && i === n ? 'on' : '');
}
function discPathHTML(f) {
  const st = discStepStates(f), an = f && f.analysisKey && analysesOf(f.analysisKey), miss = f ? discMissing(f) : [];
  const end = !f || !f.analysisKey ? ''
    : discDone(f) ? `<p class="disc-end ok" id="disc-end">Discovery terminée${an ? ` : découpage du ${new Date(an.savedAt).toLocaleDateString('fr-FR')}, ${an.stories.length} US` : ''}.</p>`
    : `<p class="disc-end" id="disc-end">Découpage fait ; reste à compléter : ${esc(miss.join(', '))}.</p>`;
  return `<div class="disc-path-wrap"><ol class="disc-path">${DISC_STEPS.map(([t, d], i) => `<li class="${st[i]}"><b>${st[i] === 'done' ? '✓' : '①②③④'[i]}</b> ${esc(t)}<small>${esc(st[i] === 'todo' ? 'À compléter : ' + d.charAt(0).toLowerCase() + d.slice(1) : d)}</small></li>`).join('')}</ol>${end}</div>`;
}
const discChipsHTML = x => `<span class="disc-st ${esc(x.status)}">${esc(discStatus(x.status))}</span>${discDone(x) ? `<span class="disc-st done" title="Validée, ticket ${esc(lvl1Label())} créé dans Jira et découpé en User Stories">Discovery terminée</span>` : ''}${x.jiraKey ? `<span class="chip">${esc(x.jiraKey)}</span>` : ''}`;

/* ---- Rendu de l'onglet ---- */
function viewDiscovery() {
  const f = discCur(); if (f) DISC.sel = f.id;
  if (DISC.show && f) return discShowHTML(f);
  DISC.show = false;
  const intro = `<p class="sub">Une fiche cadre une opportunité avant d’en faire un ticket : problème, persona, job à accomplir, résultat visé et critères de succès. Une fois l’opportunité validée, sa sortie est un ticket ${esc(lvl1Label())} dans Jira, que vous créez vous-même par copier-coller, puis son découpage en User Stories. Les fiches restent dans ce navigateur (et dans les sauvegardes) ; rien n’est envoyé à Jira.</p>${discPathHTML(f)}`;
  if (!f) return `<section class="panel"><h2>Discovery</h2>${intro}<div class="empty">Aucune fiche de cadrage pour l’instant.<br><br><button class="btn primary" data-act="disc-new">+ Nouvelle fiche</button> <button class="btn" data-act="disc-import">Importer une fiche</button></div></section>`;
  const an = f.analysisKey && analysesOf(f.analysisKey), j = f.job || {}, list = DISC.learn ? S.discovery.filter(x => x.status === 'drop') : S.discovery;
  const txt = (k, label, ph) => `<label class="f" for="disc-${k}">${esc(label)}</label><textarea class="f-input" rows="3" id="disc-${k}" data-disc="${k}" placeholder="${esc(ph)}">${esc(f[k] || '')}</textarea>`;
  const jobIn = (k, label, ph) => `<div><label class="f" for="disc-${k}">${label}</label><input type="text" class="f-input" id="disc-${k}" data-disc="${k}" value="${esc(j[k] || '')}" placeholder="${esc(ph)}"></div>`;
  return `
  <section class="panel"><div class="toolbar" style="justify-content:space-between;margin-bottom:4px"><h2 style="margin:0">Discovery</h2><span class="grow"></span><button class="btn" data-act="disc-import" title="Ajouter une fiche exportée depuis Prism (fichier .json)">Importer une fiche</button><button class="btn primary" data-act="disc-new">+ Nouvelle fiche</button></div>${intro}</section>
  <div class="disc-grid">
    <section class="panel disc-list"><h3>Fiches <span class="muted">(${S.discovery.length})</span></h3>
      <button class="btn small" data-act="disc-learn" aria-pressed="${DISC.learn}" title="N’afficher que les fiches abandonnées, avec la raison de l’abandon" style="margin-bottom:8px">Abandonnées : ce qu’on a appris</button>
      ${list.length ? list.map(x => `<button class="disc-item ${x === f ? 'on' : ''}" data-act="disc-sel" data-id="${esc(x.id)}"><span class="disc-t">${esc(x.title || 'Sans titre')}</span>
        <span class="chips">${discChipsHTML(x)}</span>${DISC.learn ? `<small class="disc-learn">Appris : ${esc(short(discLearned(x), 200))}</small>` : ''}</button>`).join('') : '<p class="muted">Aucune fiche abandonnée.</p>'}
    </section>
    <section class="panel disc-edit">
      <div class="grid2"><div><label class="f" for="disc-title">Titre de l’opportunité</label><input type="text" class="f-input" id="disc-title" data-disc="title" value="${esc(f.title)}" placeholder="ex. Paiement fractionné"></div>
        <div><label class="f" for="disc-status">Statut</label><select class="f-input" id="disc-status" data-disc="status">${DISC_STATUS.map(([v, l]) => `<option value="${v}" ${f.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
      ${txt(...DISC_TEXT[0])}${txt(...DISC_TEXT[1])}
      <h4>Job à accomplir</h4>
      <div class="grid3">${jobIn('when', 'Quand…', 'la situation')}${jobIn('want', 'je veux…', 'la motivation')}${jobIn('so', 'afin de…', 'le bénéfice attendu')}</div>
      <p class="muted" style="margin:6px 0 0" id="disc-job">${esc(discJob(j) || '—')}</p>
      ${txt(...DISC_TEXT[2])}${txt(...DISC_TEXT[3])}
      ${txt(...DISC_TEXT[6])}
      <p class="muted" style="margin:4px 0 0">Un comportement par ligne, avec un acteur et une action (« Le client doit pouvoir… », « Le système doit… ») : le découpage INVEST en fait des User Stories, même sans IA.</p>
      <div class="grid2"><div>${txt(...DISC_TEXT[4])}</div><div>${txt(...DISC_TEXT[5])}</div></div>
      <h4>Hypothèses et expériences</h4>
      <p class="muted" style="margin:0 0 8px">Ce qui doit être vrai pour que la solution marche. Pour chacune : son importance, la preuve dont vous disposez, puis l’expérience et son critère de succès, fixé avant de la lancer. Les hypothèses confirmées sont reprises dans « Copier pour Jira ».</p>
      <div id="disc-hyps">${discHypHTML(f)}</div>
      <div class="toolbar" style="margin-top:8px"><button class="btn" data-act="disc-hyp-add">+ Hypothèse</button></div>
      ${discMatrixHTML(f)}${discRiskHTML(f)}
      <h4>Décisions</h4>
      ${discDecHTML(f)}
      ${discMapSectionHTML(f)}
      <h4>Passage à la Delivery</h4>
      <p class="muted" style="margin:0 0 8px">Cette fiche deviendra un ticket ${esc(lvl1Label())} dans Jira : « Copier pour Jira » copie son titre et sa description, à coller dans un nouveau ticket ${esc(lvl1Label())} (Prism ne le crée pas), puis saisissez ci-dessous la clé de ce ticket.</p>
      ${f.status !== 'valid' ? `<div class="warnbox" id="disc-warn">Cette fiche n’est pas encore « Validée » (statut : ${esc(discStatus(f.status))}). Vous pouvez déjà la copier ou la découper, mais d’ordinaire on attend que l’opportunité soit validée.</div>` : ''}
      ${discQWarnHTML(f)}
      <div class="toolbar"><button class="btn primary" data-act="disc-copy" title="Copier une description de ticket ${esc(lvl1Label())} à coller dans Jira">Copier pour Jira</button>
        <button class="btn" data-act="disc-cut" title="Ouvrir le Découpage INVEST avec le texte de la fiche">✂ Découper en User Stories</button>
        ${an ? `<span class="muted">Découpage du ${new Date(an.savedAt).toLocaleDateString('fr-FR')} : ${an.stories.length} US, dont ${an.stories.filter(x => x.reviewStatus === 'accepted').length} acceptée(s)</span>` : ''}
        <span class="grow"></span><button class="btn" data-act="disc-export" title="Télécharger la fiche (fichier .json) pour la partager ou l’importer ailleurs">Exporter la fiche</button><button class="btn danger" data-act="disc-del">Supprimer la fiche</button></div>
      <div class="grid2" style="margin-top:8px"><div><label class="f" for="disc-jiraKey">Clé Jira du ticket ${esc(lvl1Label())}</label><input type="text" class="f-input" id="disc-jiraKey" data-disc="jiraKey" value="${esc(f.jiraKey || '')}" placeholder="ex. PAY-12"></div>
        <div id="disc-jira" style="align-self:end">${discJiraHTML(f)}</div></div>
    </section>
  </div>`;
}
