/* Prism — Onglet Préparation (menu Backlog) : le backlog est-il prêt pour les prochains sprints ? */
'use strict';

/* =====================================================================
   Préparation du backlog : les tickets de travail ouverts (stories, bugs, tâches, hors sous-tâches et Epics / Features),
   déjà dans Jira et pas dans un sprint en cours, rangés dans quatre colonnes selon l'état de leur préparation, puis
   l'autonomie du backlog (points prêts ÷ vélocité moyenne, en sprints). Une seule colonne par ticket, le premier critère
   vrai l'emporte : À cadrer (sans parent) → Trop gros (au-dessus du seuil de points, ou reporté) → À affiner
   (non estimé, dernière séance de refinement à revoir ou sans critère d'acceptation, bloqué, WSJF non noté) → Prêt
   (Definition of Ready remplie). « Bloqué » est une pastille, jamais une colonne. Calculé sur les tickets déjà lus et
   les séances de refinement : lecture seule, aucune requête ni écriture Jira.
   ===================================================================== */
const PREP = { more: {} };   // pages de cartes affichées en plus, par colonne
const PREP_PAGE = 15;
const PREP_COLS = [
  ['frame', 'À cadrer', 'sans parent dans Jira'],
  ['split', 'Trop gros', 'à découper avant d’entrer dans un sprint'],
  ['refine', 'À affiner', 'estimation, séance de refinement, blocage'],
  ['ready', 'Prêt', 'Definition of Ready remplie'],
];
const prepMax = () => S.settings.prep.maxSp, prepMin = () => S.settings.prep.minAutonomy;
// Réglages : forme contrôlée au chargement (seuil de points d'un ticket « trop gros », autonomie minimale en sprints)
function prepClean(p) {
  const o = p && typeof p === 'object' && !Array.isArray(p) ? p : {}, n = (v, d, min) => typeof v === 'number' && isFinite(v) && v >= min ? v : d;
  return { maxSp: n(o.maxSp, 13, 0.5), minAutonomy: n(o.minAutonomy, 2, 0) };
}
// Dernier passage du ticket en séance de refinement (la plus récente qui l'a à son ordre du jour) : { status, date } ou null
function prepRefStatus(k) {
  const s = refSorted().find(x => refItemOf(x, k));
  return s ? { status: refItemOf(s, k).status || '', date: isDate(s.date) ? s.date : '' } : null;
}
const prepSprintOf = i => ((i.sprints || []).filter(s => s.state === 'future')[0] || {}).name || '';
const prepPts = l => l.reduce((a, c) => a + (num(c.i.sp) || 0), 0);
/* Modèle : { need: true } sans backlog lu, sinon { cols: { frame, split, refine, ready : [{ i, why, sp, blocked, never, sprint, rel }] },
   pts: { colonne: points }, vel, sprints (points prêts ÷ vélocité moyenne, null sans vélocité), low (sous le seuil d'autonomie), unest (prêts non estimés), max } */
function prepModel() {
  if (!S.order.length) return { need: true };
  const c = healthCtx(), rules = sprintRules(), t = (id, i) => { const r = rules.find(x => x.id === id); return r ? r.test(i, c) : ''; };
  const max = prepMax(), today = todayS(), anySession = refSessions().length > 0, of = relModel().of;
  const cols = { frame: [], split: [], refine: [], ready: [] };
  ordered().filter(i => sprWork(i) && isOpen(i) && !(i.sprints || []).some(s => s.state === 'active')).forEach(i => {
    const sp = num(i.sp), st = prepRefStatus(i.key), blocked = t('blocked', i), r = of.get(i.key);
    const card = { i, why: '', sp, blocked, never: anySession && !st, sprint: prepSprintOf(i), rel: r ? relById(r.id).name : '' };
    const parent = t('orphan', i), carried = closedSprints(i);
    if (parent) { card.why = parent; return cols.frame.push(card); }
    const big = [];
    if (sp !== null && sp > max) big.push(`${fcPts(sp)} pts, au-dessus de ${fcPts(max)}`);
    if (carried.length >= minSprints()) big.push(`reporté : ${plural(carried.length, 'sprint terminé', 'sprints terminés')}`);
    if (big.length) { card.why = big.join(' · '); return cols.split.push(card); }
    const ref = [], est = t('estimate', i), wsjfTxt = t('wsjf', i);
    if (est) ref.push(est);
    if (st && st.status !== 'ready') ref.push(`dernière séance${st.date ? ` (${frDate(st.date)})` : ''} : ${refStatus(st.status).toLowerCase()}`);
    if (st && st.date && st.date < today && !mapCriteria(refMap(i.key))) ref.push(`séance du ${frDate(st.date)} sans critère d’acceptation`);
    if (blocked) ref.push(blocked);
    if (wsjfTxt) ref.push(wsjfTxt);
    if (ref.length) { card.why = ref.join(' · '); return cols.refine.push(card); }
    card.why = st && st.status === 'ready' ? `Definition of Ready remplie, validée en séance${st.date ? ` du ${frDate(st.date)}` : ''}` : 'Definition of Ready remplie';
    cols.ready.push(card);
  });
  const pts = {}; Object.keys(cols).forEach(k => { pts[k] = prepPts(cols[k]); });
  // Équipe Kanban : tickets prêts ÷ débit (tickets par semaine), en semaines
  const vel = fcVelocity(), sprints = vel.src && vel.avg > 0 ? (isKanban() ? cols.ready.length : pts.ready) / vel.avg : null;
  return { cols, pts, vel, sprints, low: sprints !== null && sprints < prepMin(), unest: cols.ready.filter(x => x.sp === null).length, max };
}
const prepSprintsTxt = n => `${fcPts(Math.round(n * 10) / 10)} ${isKanban() ? 'semaine' : 'sprint'}${n >= 2 ? 's' : ''}`;
function prepCard(x) {
  const i = x.i, meta = [x.sp !== null ? sprPt(x.sp) : 'non estimé', x.sprint ? esc(x.sprint) : '', x.rel ? esc(x.rel) : ''].filter(Boolean).join(' · ');
  return `<li class="prep-card" data-item="${esc(i.key)}"><div class="prep-top">${typeBadge(i)} <button class="link key" data-act="open" data-key="${esc(i.key)}">${esc(i.key)}</button>
    ${x.blocked ? `<span class="chip carried" title="${esc(x.blocked)}">bloqué</span>` : ''}${x.never ? '<span class="chip prep-never" title="Ce ticket n’a encore jamais été à l’ordre du jour d’une séance de refinement">jamais présenté</span>' : ''}</div>
    <div class="prep-title">${esc(i.summary)}</div><div class="prep-why muted">${esc(x.why)}</div><div class="prep-meta muted">${meta}</div></li>`;
}
function prepColHTML(id, label, hint, m) {
  const l = m.cols[id], n = 1 + (PREP.more[id] || 0), shown = Math.min(l.length, PREP_PAGE * n), hid = l.length - shown;
  return `<section class="prep-col" id="prep-${id}" aria-labelledby="prep-${id}-h"><h3 id="prep-${id}-h">${label} <span class="prep-n">${l.length}</span></h3>
    <p class="prep-sum muted">${sprPt(m.pts[id])} · ${esc(hint)}</p>
    ${l.length ? `<ul class="prep-list">${l.slice(0, shown).map(prepCard).join('')}</ul>` : '<p class="prep-empty muted">Aucun ticket.</p>'}
    ${hid > 0 ? `<button class="btn small" data-act="prep-more" data-col="${id}">Voir les ${Math.min(PREP_PAGE, hid)} suivantes</button> <span class="muted">(${hid} de plus)</span>` : ''}</section>`;
}
function prepAutoHTML(m) {
  if (isKanban()) return kbPrepAutoHTML(m);
  const pr = m.pts.ready, un = m.unest ? ` <span class="muted">· ${plural(m.unest, 'ticket prêt non estimé', 'tickets prêts non estimés')}</span>` : '';
  let body;
  if (m.sprints === null) body = `<p id="prep-auto-v"><b>${sprPt(pr)} prêts</b>${un}</p><p class="muted">Vélocité inconnue : l’autonomie en sprints ne peut pas être calculée. Saisissez-la dans <button class="link" data-act="fc-settings">Configuration</button> (prévision de release).</p>`;
  else if (!pr) body = `<p id="prep-auto-v"><b>Aucun point prêt</b>${un}</p><p class="muted">${m.cols.ready.length ? 'Les tickets prêts n’ont pas de story points : estimez-les pour mesurer l’autonomie.' : 'Aucun ticket n’est prêt pour un sprint.'}</p>`;
  else body = `<p id="prep-auto-v"><b>${prepSprintsTxt(m.sprints)} d’avance</b> <span class="muted">· ${sprPt(pr)} prêts pour une vélocité moyenne de ${sprVel(m.vel)} pts par sprint</span>${un}</p>
    ${homeBar(m.sprints / Math.max(prepMin() * 2, 1) * 100, m.low ? 'warn' : 'rel', `${prepSprintsTxt(m.sprints)} d’avance, minimum souhaité ${fcPts(prepMin())} (milieu de la barre)`)}`;
  const alert = m.low ? `<p class="prep-alert" id="prep-alert" role="status">${ico('bell')} Moins de ${prepSprintsTxt(prepMin())} de travail prêt : affinez de quoi remplir les prochains sprints.</p>` : '';
  return `<section class="panel" id="prep-auto"><h3>Autonomie du backlog</h3>${body}${alert}</section>`;
}
const prepHead = () => ({ title: 'Préparation du backlog',
  sub: `Quels tickets sont prêts pour ${isKanban() ? 'les prochaines semaines' : 'les prochains sprints'}, lesquels restent à cadrer, à découper ou à affiner. Calculé sur le dernier backlog lu, sans requête Jira.` });
function viewPrep() {
  const m = prepModel();
  if (m.need) return pageNeedJira(prepHead());
  const need = sprintNeed();
  return pageHead(prepHead()) + (need ? `<section class="panel"><div class="hint">${esc(need)}</div></section>` : '') + prepAutoHTML(m)
    + `<div class="prep-board" id="prep">${PREP_COLS.map(([id, label, hint]) => prepColHTML(id, label, id === 'split' && isKanban() ? 'à découper avant d’être commencé' : hint, m)).join('')}</div>`;
}
