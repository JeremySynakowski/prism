/* Prism — Onglet Refinement (menu Discovery) : séances de refinement et Example Mapping par User Story. */
'use strict';

/* =====================================================================
   Example Mapping : composant générique (cartes règles / exemples / questions)
   Il travaille sur un objet { rules: [{ id, text, examples: [{ id, text }] }], questions: [{ id, text, answer, done }] }.
   Son conteneur porte data-mk, l'identifiant de son propriétaire, que mapOwner() traduit en objet
   (ici : la clé Jira d'une Story, voir refMap). Mode « big » : grandes cartes, pour la projection.
   ===================================================================== */
const mapRules = m => Array.isArray(m && m.rules) ? m.rules : [];
const mapExs = r => Array.isArray(r && r.examples) ? r.examples : [];
const mapQuestions = m => Array.isArray(m && m.questions) ? m.questions : [];
const mapOpenQs = m => mapQuestions(m).filter(q => !q.done && String(q.text || '').trim());
const mapN = (n, w, w2 = '') => `${n} ${w}${n > 1 ? 's' : ''}${w2 ? ' ' + w2 + (n > 1 ? 's' : '') : ''}`;
function mapSum(m) {
  const rs = mapRules(m);
  return `${mapN(rs.length, 'règle')} · ${mapN(rs.reduce((a, r) => a + mapExs(r).length, 0), 'exemple')} · ${mapN(mapOpenQs(m).length, 'question', 'ouverte')}`;
}
const mapSumHTML = (m, mk) => `<b class="map-sum" data-mk="${esc(mk)}">${esc(mapSum(m))}</b>`;
// Propriétaire d'une carte : le conteneur [data-mk] le plus proche
const mapKeyOf = el => { const c = el.closest('[data-mk]'); return c ? c.dataset.mk : ''; };
const mapOwner = mk => refMap(mk, true);
const mapRuleOf = (m, id) => mapRules(m).find(r => r.id === id);
const mapQOf = (m, id) => mapQuestions(m).find(q => q.id === id);
function mapDone(m, mk, k, id) {
  m.updated = Date.now(); save(); render();
  if (!k) return;
  const t = $(`[data-mk="${CSS.escape(mk)}"] [data-map="${k}"][data-id="${CSS.escape(id)}"]`); if (t) t.focus();
}
function mapRuleAdd(a) {
  const mk = mapKeyOf(a), m = mapOwner(mk); if (!m) return;
  const r = { id: uid(), text: '', examples: [] };
  m.rules = mapRules(m); m.rules.push(r); mapDone(m, mk, 'rule', r.id);
}
function mapExAdd(a) {
  const mk = mapKeyOf(a), m = mapOwner(mk), r = mapRuleOf(m, a.dataset.rid); if (!r) return;
  const x = { id: uid(), text: '' };
  r.examples = mapExs(r); r.examples.push(x); mapDone(m, mk, 'ex', x.id);
}
function mapQAdd(a) {
  const mk = mapKeyOf(a), m = mapOwner(mk); if (!m) return;
  const q = { id: uid(), text: '', answer: '', done: false };
  m.questions = mapQuestions(m); m.questions.push(q); mapDone(m, mk, 'q', q.id);
}
async function mapRuleDel(a) {
  const mk = mapKeyOf(a), m = mapOwner(mk), i = mapRules(m).findIndex(r => r.id === a.dataset.id); if (i < 0) return;
  const r = m.rules[i], n = mapExs(r).length;
  if ((String(r.text || '').trim() || n) && !await confirmBox(`Supprimer la règle R${i + 1}${n ? ` et ses ${plural(n, 'exemple')}` : ''} ?`)) return;
  m.rules.splice(i, 1); mapDone(m, mk);
}
function mapExDel(a) {
  const mk = mapKeyOf(a), m = mapOwner(mk), r = mapRuleOf(m, a.dataset.rid); if (!r) return;
  r.examples = mapExs(r).filter(x => x.id !== a.dataset.id); mapDone(m, mk);
}
function mapQDel(a) {
  const mk = mapKeyOf(a), m = mapOwner(mk); if (!m) return;
  m.questions = mapQuestions(m).filter(q => q.id !== a.dataset.id); mapDone(m, mk);
}
// Texte : enregistré pendant la frappe, sans redessiner (le curseur reste en place)
function mapInput(el) {
  const mk = mapKeyOf(el), m = mapOwner(mk), k = el.dataset.map; if (!m || !['rule', 'ex', 'q', 'qa'].includes(k)) return;
  const it = k === 'rule' ? mapRuleOf(m, el.dataset.id) : k === 'ex' ? mapExs(mapRuleOf(m, el.dataset.rid)).find(x => x.id === el.dataset.id) : mapQOf(m, el.dataset.id);
  if (!it) return;
  it[k === 'qa' ? 'answer' : 'text'] = el.value; m.updated = Date.now(); saveSoon();
  if (el.tagName === 'TEXTAREA') mapFit(el);
  $$(`.map-sum[data-mk="${CSS.escape(mk)}"]`).forEach(s => { s.textContent = mapSum(m); });
}
function mapChange(el) {
  const mk = mapKeyOf(el), m = mapOwner(mk); if (!m) return;
  if (el.dataset.map !== 'qdone') return save();
  const q = mapQOf(m, el.dataset.id); if (!q) return;
  q.done = el.checked; mapDone(m, mk);
}
// Cartes à la hauteur de leur texte : rien n'est coupé à l'écran projeté
function mapFit(el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; }
function mapHTML(m, mk, big) {
  const rs = mapRules(m), qs = mapQuestions(m), A = x => `data-id="${esc(x.id)}"`;
  const card = (k, x, label, ph, more = '') => `<textarea class="f-input map-card ${k}" rows="2" data-map="${k}" ${A(x)}${more} aria-label="${esc(label)}" placeholder="${esc(ph)}">${esc(x.text || '')}</textarea>`;
  const rule = (r, i) => {
    const xs = mapExs(r), rid = ` data-rid="${esc(r.id)}"`;
    return `<div class="map-rule${xs.length ? '' : ' bare'}"><div class="map-head"><b class="map-num">R${i + 1}</b><span class="grow"></span>
      <button class="btn small danger" data-act="map-rule-del" ${A(r)} title="Supprimer cette règle et ses exemples">Supprimer</button></div>
      ${card('rule', r, `Règle R${i + 1}`, 'Une règle métier, ex. Le paiement en trois fois est réservé aux paniers d’au moins 100 €')}
      ${xs.map((x, j) => `<div class="map-ex">${card('ex', x, `Exemple ${j + 1} de la règle R${i + 1}`, 'Un cas concret, ex. Panier de 250 € : trois échéances de 83,33 €', rid)}
        <button class="btn small map-x" data-act="map-ex-del" ${A(x)}${rid} title="Supprimer cet exemple" aria-label="Supprimer cet exemple">×</button></div>`).join('')}
      ${xs.length ? '' : '<p class="map-bare">Aucun exemple : illustrez cette règle par un cas concret.</p>'}
      <button class="btn small" data-act="map-ex-add"${rid}>+ Exemple</button></div>`;
  };
  const q = (x, i) => `<div class="map-q${x.done ? ' done' : ''}">${card('q', x, `Question ${i + 1}`, 'Ce que personne ne sait en séance, ex. Que se passe-t-il si une échéance est refusée ?')}
    <input type="text" class="f-input map-qa" data-map="qa" ${A(x)} value="${esc(x.answer || '')}" aria-label="Réponse à la question ${i + 1}" placeholder="Réponse, une fois trouvée">
    <div class="map-head"><label class="chk"><input type="checkbox" data-map="qdone" ${A(x)} ${x.done ? 'checked' : ''}> Résolue</label><span class="grow"></span>
      <button class="btn small danger" data-act="map-q-del" ${A(x)} title="Supprimer cette question">Supprimer</button></div></div>`;
  return `<div class="ex-map${big ? ' big' : ''}" data-mk="${esc(mk)}">
    <div><h5>Règles et exemples</h5><div class="map-rules">${rs.map(rule).join('')}<button class="btn map-add" data-act="map-rule-add">+ Règle</button></div></div>
    <div class="map-qs"><h5>Questions</h5>${qs.map(q).join('')}<button class="btn" data-act="map-q-add">+ Question</button></div></div>`;
}
// Critères d'acceptation à coller dans Jira : règles numérotées et leurs exemples, puis les questions encore ouvertes
function mapCriteria(m) {
  const t = v => String(v || '').trim();
  const rules = mapRules(m).map(r => ({ text: t(r.text), exs: mapExs(r).map(x => t(x.text)).filter(Boolean) })).filter(r => r.text || r.exs.length);
  const qs = mapOpenQs(m).map(q => t(q.text));
  if (!rules.length && !qs.length) return null;
  const rt = (r, i) => `Règle ${i + 1} : ${r.text || '(sans libellé)'}`;
  const text = [rules.length ? 'Critères d’acceptation\n' + rules.map((r, i) => [rt(r, i), ...r.exs.map(x => '- Exemple : ' + x)].join('\n')).join('\n\n') : '',
    qs.length ? 'Questions ouvertes\n' + qs.map(x => '- ' + x).join('\n') : ''].filter(Boolean).join('\n\n');
  const html = (rules.length ? '<h3>Critères d’acceptation</h3>' + rules.map((r, i) => `<p><strong>${esc(rt(r, i))}</strong></p>${r.exs.length ? `<ul>${r.exs.map(x => `<li>Exemple : ${esc(x)}</li>`).join('')}</ul>` : ''}`).join('') : '')
    + (qs.length ? `<h3>Questions ouvertes</h3><ul>${qs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  return { text, html };
}

/* =====================================================================
   Séances de refinement (S.refinement)
   sessions : [{ id, date, title, items: [{ key, status }], created }] — ordre du jour = Stories par clé Jira
   maps     : { clé Jira: Example Mapping de la Story } — rangé par clé : une Story revue dans deux séances garde ses règles.
   Rien n'est écrit dans Jira : « Copier les critères d'acceptation » se colle à la main.
   ===================================================================== */
const REF_STATUS = [['', 'À affiner'], ['ready', 'Prête'], ['review', 'À revoir'], ['later', 'Reportée']];
const REF_RULES = ['estimate', 'orphan', 'blocked'];   // règles de santé du backlog qui disent qu'une Story n'est pas prête
const REF = { sel: null, cur: null, show: false, q: '', sug: true };   // séance affichée ; Story affichée (clé) ; mode présentation ; recherche ; suggestions dépliées
const refNS = n => `${n} ${n > 1 ? 'Stories' : 'Story'}`;
const refStatus = v => (REF_STATUS.find(s => s[0] === v) || REF_STATUS[0])[1];
const refSessions = () => S.refinement.sessions;
const refCur = () => refSessions().find(s => s.id === REF.sel) || refSessions()[0] || null;
const refItems = s => Array.isArray(s && s.items) ? s.items.filter(x => x && typeof x.key === 'string') : [];
const refEligible = i => !!i && !i.subtask && i.level === 0;
const refSorted = () => refSessions().slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (b.created || 0) - (a.created || 0));
const refName = s => (s.date ? frDate(s.date) : 'Date non fixée') + (String(s.title || '').trim() ? ' · ' + String(s.title).trim() : '');
function refMap(k, create) {
  const all = S.refinement.maps, m = all[k];
  if (m && typeof m === 'object') return m;
  if (!create || !k) return null;
  return (all[k] = { rules: [], questions: [] });
}
// Story affichée : celle choisie si elle est à l'ordre du jour, sinon la première
function refStoryKey(s) {
  const keys = refItems(s).map(x => x.key);
  return keys.includes(REF.cur) ? REF.cur : keys[0] || null;
}
const refItemOf = (s, k) => refItems(s).find(x => x.key === k);

function refNew() {
  const s = { id: uid(), date: todayS(), title: '', items: [], created: Date.now() };
  refSessions().unshift(s); REF.sel = s.id; REF.cur = null; save(); render();
  const t = $('[data-ref="title"]'); if (t) t.focus();
}
async function refDelete() {
  const s = refCur(); if (!s) return;
  if (!await confirmBox(`Supprimer la séance « ${refName(s)} » ?\nL’Example Mapping de ses Stories est conservé : il appartient à chaque Story et réapparaît dans une autre séance.`)) return;
  S.refinement.sessions = refSessions().filter(x => x !== s); REF.sel = null; REF.cur = null; save(); render();
}
function refAdd(k) {
  const s = refCur(); if (!s || !k) return;
  s.items = refItems(s);
  if (s.items.some(x => x.key === k)) return toast(`${k} est déjà à l’ordre du jour`, 'err');
  s.items.push({ key: k, status: '' }); REF.cur = k; REF.q = ''; save(); render();
  const q = $('[data-ref="q"]'); if (q) q.focus();
}
function refRemove(k) {
  const s = refCur(); if (!s) return;
  s.items = refItems(s).filter(x => x.key !== k); if (REF.cur === k) REF.cur = null; save(); render();
}
function refMove(k, d) {
  const s = refCur(); if (!s) return;
  const l = s.items = refItems(s), i = l.findIndex(x => x.key === k), j = i + d;
  if (i < 0 || j < 0 || j >= l.length) return;
  [l[i], l[j]] = [l[j], l[i]]; save(); render();
}
// Statut de la Story dans la séance ; un second clic sur le statut actif revient à « À affiner »
function refSetStatus(k, v) {
  const it = refItemOf(refCur(), k); if (!it) return;
  it.status = it.status === v ? '' : REF_STATUS.some(x => x[0] === v) ? v : ''; save(); render();
}
function refCopy(k) {
  const c = mapCriteria(refMap(k));
  if (!c) return toast('Aucune règle ni question à copier pour cette Story', 'err');
  copyRich(c.html, c.text).then(() => toast(`Critères d’acceptation de ${k} copiés : collez-les dans Jira`, 'ok')).catch(() => toast('Copie impossible', 'err'));
}

/* ---- Recherche et suggestions de Stories ---- */
const refNorm = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function refResults(s) {
  const q = refNorm(REF.q).trim(); if (!q) return [];
  const inAgenda = new Set(refItems(s).map(x => x.key));
  return ordered().filter(i => refEligible(i) && !inAgenda.has(i.key) && (refNorm(i.key).includes(q) || refNorm(i.summary).includes(q))).slice(0, 8);
}
// Clé saisie telle quelle, absente du backlog lu (hors de la requête JQL, par exemple) : proposée quand même
function refTypedKey(s) {
  const k = String(REF.q || '').trim().toUpperCase();
  return /^[A-Z][A-Z0-9_]*-\d+$/.test(k) && !iss(k) && !refItems(s).some(x => x.key === k) ? k : '';
}
function refResultsHTML(s) {
  if (!String(REF.q || '').trim()) return '';
  const r = refResults(s), k = refTypedKey(s);
  if (!r.length && !k) return '<p class="muted" style="margin:6px 0 0">Aucune Story trouvée (Stories et autres tickets de niveau Story du backlog lu, hors sous-tâches).</p>';
  return `<ul class="ref-found">${r.map(i => `<li><button class="link" data-act="ref-add" data-key="${esc(i.key)}">+ ${esc(i.key)}</button> ${esc(short(i.summary, 90))} ${stBadge(i)}</li>`).join('')}
    ${k ? `<li><button class="link" data-act="ref-add" data-key="${esc(k)}">+ ${esc(k)}</button> <span class="muted">absente du backlog lu</span></li>` : ''}</ul>`;
}
function refAddFirst() {
  const s = refCur(), r = refResults(s);
  if (r.length) refAdd(r[0].key); else if (refTypedKey(s)) refAdd(refTypedKey(s));
}
// Stories « pas prêtes » repérées par la santé du backlog (sans estimation, sans parent, bloquées), hors ordre du jour
function refSuggest(s) {
  if (!S.order.length) return [];
  const inAgenda = new Set(refItems(s).map(x => x.key)), out = new Map();
  healthReport().groups.filter(g => REF_RULES.includes(g.r.id)).forEach(({ r, items }) => items.forEach(({ i }) => {
    if (!refEligible(i) || i.cat === 'done' || inAgenda.has(i.key)) return;
    const o = out.get(i.key) || { i, why: [] }; o.why.push(r.label.toLowerCase()); out.set(i.key, o);
  }));
  return [...out.values()];
}
function refSuggestHTML(s) {
  const l = refSuggest(s); if (!l.length) return '';
  return `<details class="ref-suggest"${REF.sug ? ' open' : ''}><summary data-act="ref-sug"><b>Stories pas prêtes (${l.length})</b> <span class="muted">· repérées par la santé du backlog</span></summary>
    <ul class="ref-found">${l.slice(0, 12).map(({ i, why }) => `<li><button class="link" data-act="ref-add" data-key="${esc(i.key)}">+ ${esc(i.key)}</button> ${esc(short(i.summary, 80))} <span class="muted">· ${esc(why.join(', '))}</span></li>`).join('')}</ul>
    ${l.length > 12 ? `<p class="muted" style="margin:4px 0 0">… et ${plural(l.length - 12, 'autre')} : cherchez-les par leur clé ou leur titre.</p>` : ''}</details>`;
}

/* ---- Saisie ---- */
function refInput(el) {
  const k = el.dataset.ref;
  if (k === 'q') { REF.q = el.value; const r = $('#ref-results'); if (r) r.innerHTML = refResultsHTML(refCur()); return; }
  const s = refCur(); if (!s || k !== 'title') return;
  s.title = el.value; saveSoon();
  const t = $(`.disc-item[data-id="${CSS.escape(s.id)}"] .disc-t`); if (t) t.textContent = refName(s);
}
function refChange(el) {
  const s = refCur(), k = el.dataset.ref; if (!s) return;
  if (k === 'date') { s.date = isDate(el.value) ? el.value : ''; save(); render(); return; }
  if (k === 'title') save();
}

/* ---- Affichage d'une Story : clé, titre, statut Jira, lien vers Jira (Story absente du backlog lu : sa clé seule) ---- */
function refStoryHead(k, big) {
  const i = iss(k), url = jiraUrl(k);
  const link = url ? `<a class="btn small" href="${esc(url)}" target="_blank" rel="noopener">Ouvrir dans Jira ${ico('ext')}</a>` : '';
  return `<div class="ref-head${big ? ' big' : ''}"><div class="grow"><span class="ref-key">${esc(k)}</span>${i ? ` ${typeBadge(i)} ${stBadge(i)}` : ''}
    <h3 class="ref-title">${i ? esc(i.summary) : '<span class="muted">Story absente du backlog lu (supprimée, ou hors de la requête JQL) : son Example Mapping est conservé.</span>'}</h3></div>${link}</div>`;
}
function refStatusHTML(it) {
  return `<div class="ref-status" role="group" aria-label="Statut de la Story dans la séance"><span class="muted">Dans la séance :</span>
    ${REF_STATUS.slice(1).map(([v, l]) => `<button class="btn small ref-st-${v}" data-act="ref-status" data-key="${esc(it.key)}" data-v="${v}" aria-pressed="${it.status === v}">${esc(l)}</button>`).join('')}</div>`;
}
const refBadge = it => `<span class="ref-st ref-st-${esc(it.status || 'todo')}">${esc(refStatus(it.status))}</span>`;

function refAgendaHTML(s, cur) {
  const l = refItems(s);
  if (!l.length) return '<p class="muted" style="margin:0">Ordre du jour vide : ajoutez les Stories à affiner, par leur clé ou leur titre.</p>';
  return `<ol class="ref-agenda">${l.map((it, n) => {
    const i = iss(it.key), m = refMap(it.key);
    return `<li class="ref-item${it.key === cur ? ' on' : ''}"><span class="ref-n">${n + 1}</span>
      <button class="ref-pick" data-act="ref-pick" data-key="${esc(it.key)}"><b>${esc(it.key)}</b> ${i ? esc(short(i.summary, 80)) : '<span class="muted">absente du backlog lu</span>'}</button>
      ${i ? stBadge(i) : ''} ${refBadge(it)} <small class="muted map-sum" data-mk="${esc(it.key)}">${esc(mapSum(m))}</small>
      <span class="ref-tools"><button class="btn small" data-act="ref-move" data-key="${esc(it.key)}" data-d="-1" ${n ? '' : 'disabled'} title="Monter" aria-label="Monter ${esc(it.key)}">${ico('up')}</button><button class="btn small" data-act="ref-move" data-key="${esc(it.key)}" data-d="1" ${n < l.length - 1 ? '' : 'disabled'} title="Descendre" aria-label="Descendre ${esc(it.key)}">${ico('down')}</button><button class="btn small danger" data-act="ref-remove" data-key="${esc(it.key)}" title="Retirer de l’ordre du jour (l’Example Mapping de la Story est conservé)" aria-label="Retirer ${esc(it.key)}">×</button></span></li>`;
  }).join('')}</ol>`;
}
function refStoryHTML(s, k) {
  if (!k) return '';
  const it = refItemOf(s, k), m = refMap(k);
  return `<section class="panel ref-story" id="ref-story">${refStoryHead(k)}
    <div class="toolbar">${refStatusHTML(it)}<span class="grow"></span>${mapSumHTML(m, k)}
      <button class="btn" data-act="ref-copy" data-key="${esc(k)}" title="Copier les règles, leurs exemples et les questions ouvertes, à coller dans la Story dans Jira">Copier les critères d’acceptation</button></div>
    <p class="muted" style="margin:0 0 4px">Avec l’équipe (PO, développeur, testeur) : les règles métier de la Story, des exemples concrets sous chaque règle et les questions auxquelles personne ne sait répondre. Une règle sans exemple est souvent mal comprise ; beaucoup de questions ouvertes : la Story n’est pas prête.</p>
    ${mapHTML(m, k)}</section>`;
}

/* ---- Mode présentation : la séance Story par Story, en plein écran et en grandes cartes ---- */
function refShowHTML(s) {
  const keys = refItems(s).map(x => x.key), k = refStoryKey(s), n = keys.indexOf(k), it = refItemOf(s, k), m = refMap(k);
  return `<div id="ref-show" class="ref-show" role="dialog" aria-modal="true" aria-label="Séance de refinement">
    <div class="show-head"><small>Refinement · ${esc(refName(s))} · Story ${n + 1} / ${keys.length}</small><span class="grow"></span>
      <button class="btn" data-act="ref-prev" ${n > 0 ? '' : 'disabled'}>${ico('left')} Précédente</button><button class="btn" data-act="ref-next" ${n < keys.length - 1 ? '' : 'disabled'}>Suivante ${ico('right')}</button>
      <button class="btn" data-act="ref-show-off">Quitter (Échap)</button></div>
    ${refStoryHead(k, true)}
    <div class="toolbar">${refStatusHTML(it)}<span class="grow"></span>${mapSumHTML(m, k)}</div>
    ${mapHTML(m, k, true)}</div>`;
}
function refShow() {
  const s = refCur(); if (!s || !refItems(s).length) return toast('Ajoutez d’abord des Stories à l’ordre du jour', 'err');
  REF.cur = refStoryKey(s); REF.show = true; render();
  const el = document.documentElement;   // plein écran du navigateur si possible ; sinon, le calque couvre la fenêtre
  if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().catch(() => {});
}
function refShowOff() {
  if (!REF.show) return;
  REF.show = false;
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  render();
}
function refStep(d) {
  const s = refCur(), keys = refItems(s).map(x => x.key), n = keys.indexOf(refStoryKey(s)) + d;
  if (n < 0 || n >= keys.length) return;
  REF.cur = keys[n]; render(); window.scrollTo(0, 0); const v = $('#ref-show'); if (v) v.scrollTop = 0;
}

/* ---- Rendu de l'onglet ---- */
function bindRefinement(v) { $$('textarea.map-card', v).forEach(mapFit); }
/* ---- Aide « Comment ça marche ? » de l'onglet (fenêtre à sommaire helpModal, discovery.js), contenu statique ---- */
const REF_HELP_BTN = '<button class="btn small disc-help-btn" data-act="ref-help" title="Préparer la séance, l’Example Mapping, le statut des Stories, présenter, copier les critères">Comment ça marche ?</button>';
const REF_HELP = () => [
  ['prep', 'Préparer la séance', `<p>« + Nouvelle séance », puis composez l’ordre du jour : ajoutez des Stories par leur clé ou leur titre. Prism suggère les Stories pas prêtes repérées par la santé du backlog. L’ordre se modifie à tout moment.</p>`],
  ['map', 'Example Mapping', `<p>Pour chaque Story, en séance avec le développeur et le testeur :</p>
    <dl class="disc-help-dl"><dt>Règles (bleu)</dt><dd>Les règles métier que la Story doit respecter.</dd>
    <dt>Exemples (vert)</dt><dd>Des cas concrets sous chaque règle ; une règle sans exemple est signalée.</dd>
    <dt>Questions (rouge)</dt><dd>Ce que personne ne sait encore : notez la réponse, puis cochez « Résolue ».</dd></dl>
    <p class="disc-help-tip">L’Example Mapping reste attaché à la Story : revue dans une autre séance, elle garde ses règles.</p>`],
  ['status', 'Statut et présentation', `<p>Donnez à chaque Story son statut dans la séance : « Prête », « À revoir » ou « Reportée ».</p>
    <p>« Présenter la séance » l’affiche en plein écran, Story par Story (flèches du clavier ; Échap pour sortir).</p>`],
  ['jira', 'Vers Jira', `<p>« Copier les critères d’acceptation » copie les règles, les exemples et les questions ouvertes, à coller à la main dans la Story Jira. Prism n’écrit rien dans Jira.</p>`],
];
function refHelp() { helpModal('ref-help', 'Refinement : comment ça marche', REF_HELP(), null, [{ label: 'Fermer' }]); }
function viewRefinement() {
  const s = refCur(); if (s) REF.sel = s.id;
  const k = s ? refStoryKey(s) : null;
  if (REF.show && k) return refShowHTML(s);
  REF.show = false;
  const intro = `Une séance de refinement (« Three Amigos » : PO, développeur, testeur) passe en revue les Stories de son ordre du jour. Pour chacune, l’Example Mapping pose ses règles métier, des exemples concrets sous chaque règle et les questions sans réponse. L’Example Mapping reste attaché à la Story : revue dans une autre séance, elle garde ses règles. Les séances restent dans ce navigateur (et dans les sauvegardes) ; rien n’est écrit dans Jira : les critères d’acceptation se copient puis se collent à la main.`;
  // « + Nouvelle séance » est dans la page (liste des séances, ou invitation si aucune), pas dans le bloc titre, pour ne pas l'afficher deux fois
  const head = pageHead({ title: 'Refinement', help: REF_HELP_BTN, sub: intro });
  if (!s) return head + '<section class="panel"><div class="empty">Aucune séance de refinement pour l’instant.<br><br><button class="btn primary" data-act="ref-new">+ Nouvelle séance</button></div></section>';
  const items = refItems(s), ready = items.filter(x => x.status === 'ready').length;
  return `${head}
  <div class="disc-grid">
    <section class="panel disc-list"><h3>Séances <span class="muted">(${refSessions().length})</span></h3>
      <div class="toolbar list-act"><button class="btn primary small" data-act="ref-new">+ Nouvelle séance</button></div>
      ${refSorted().map(x => `<button class="disc-item ${x === s ? 'on' : ''}" data-act="ref-sel" data-id="${esc(x.id)}"><span class="disc-t">${esc(refName(x))}</span>
        <span class="chips"><span class="chip">${refNS(refItems(x).length)}</span>${refItems(x).length ? `<span class="muted">${plural(refItems(x).filter(y => y.status === 'ready').length, 'prête')}</span>` : ''}</span></button>`).join('')}
    </section>
    <div>
      <section class="panel ref-session">
        <div class="grid2"><div><label class="f" for="ref-date">Date</label><input type="date" class="f-input" id="ref-date" data-ref="date" value="${esc(s.date || '')}"></div>
          <div><label class="f" for="ref-title">Titre</label><input type="text" class="f-input" id="ref-title" data-ref="title" value="${esc(s.title || '')}" placeholder="ex. Refinement du sprint 12"></div></div>
        <div class="toolbar" style="margin-top:12px"><h4 style="margin:0">Ordre du jour</h4><span class="muted">${refNS(items.length)}${items.length ? `, ${plural(ready, 'prête')}` : ''}</span><span class="grow"></span>
          <button class="btn" data-act="ref-show" ${items.length ? '' : 'disabled'} title="Afficher la séance en plein écran, Story par Story, pour la projeter (Échap pour sortir)">Présenter la séance</button>
          <button class="btn danger" data-act="ref-del">Supprimer la séance</button></div>
        ${refAgendaHTML(s, k)}
        <label class="f" for="ref-q">Ajouter une Story</label>
        <input type="search" class="f-input" id="ref-q" data-ref="q" value="${esc(REF.q)}" autocomplete="off" placeholder="${S.order.length ? 'Clé ou titre, ex. PAY-101 ou paiement (Entrée : ajoute la première)' : 'Clé de la Story, ex. PAY-101 (lisez le backlog dans l’onglet Jira pour chercher par titre)'}">
        <div id="ref-results">${refResultsHTML(s)}</div>
        ${refSuggestHTML(s)}
      </section>
      ${refStoryHTML(s, k)}
    </div>
  </div>`;
}
