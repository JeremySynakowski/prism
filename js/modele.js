/* Prism — Modèle Jira et données locales : WSJF, hiérarchie, avancement, dépendances. */
'use strict';

/* =====================================================================
   Modèle Jira + données locales
   ===================================================================== */
const iss = k => S.issues[k];
const L = k => (S.local[k] = S.local[k] || {});
const LV = k => S.local[k] || {};
const ordered = () => S.order.map(iss).filter(Boolean);
function wsjf(k) {
  const l = LV(k), js = num(l.js), parts = [l.bv, l.tc, l.rr].map(num);
  if (!js || parts.every(p => p === null)) return null;
  return parts.reduce((a, p) => a + (p || 0), 0) / js;
}
function scoreHTML(k) {
  const s = wsjf(k);
  if (s === null) return '<span class="muted">–</span>';
  return `<span class="${s >= 5 ? 'sc-high' : s >= 2 ? 'sc-mid' : 'sc-low'}">${fr1(s)}</span>`;
}
function typesPresent() {
  const m = new Map();
  Object.values(S.issues).forEach(i => { if (!i.subtask && !m.has(i.type)) m.set(i.type, i.level); });
  return [...m.entries()].map(([name, level]) => ({ name, level })).sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
}
const lvlClass = i => i.level >= 2 ? 'lvl2' : i.level === 1 ? 'lvl1' : '';
const typeBadge = i => `<span class="type ${lvlClass(i)}">${esc(i.type)}</span>`;
const stBadge = i => `<span class="st ${esc(i.cat)}">${esc(i.status)}</span>`;
// Hiérarchie et avancement recalculés une fois par rendu (invalidateModel)
let childrenCache = null, progressCache = new Map();
function invalidateModel() { childrenCache = null; progressCache = new Map(); }
function children() {
  if (childrenCache) return childrenCache;
  const m = {};
  ordered().forEach(i => { if (i.parent) (m[i.parent] = m[i.parent] || []).push(i); });
  return (childrenCache = m);
}
function leaves(k, seen = new Set()) {
  const out = [];
  (children()[k] || []).forEach(c => {
    if (seen.has(c.key)) return; seen.add(c.key);
    if (c.subtask) return;
    if (c.level <= 0) out.push(c); else out.push(...leaves(c.key, seen));
  });
  return out;
}
function progress(k) {
  if (progressCache.has(k)) return progressCache.get(k);
  const lv = leaves(k);
  const done = lv.filter(i => i.cat === 'done').length;
  const p = lv.length ? { done, total: lv.length, pct: Math.round(done / lv.length * 100) } : null;
  progressCache.set(k, p);
  return p;
}
function jiraUrl(k) { return S.settings.jira.site ? `${S.settings.jira.site}/browse/${encodeURIComponent(k)}` : ''; }
function edgesAll() {
  const out = [], seen = new Set();
  const add = (a, b, src) => { const id = a + '>' + b; if (a !== b && !seen.has(id) && iss(a) && iss(b)) { seen.add(id); out.push({ from: a, to: b, src }); } };
  Object.values(S.issues).forEach(i => (i.blocks || []).forEach(b => add(i.key, b, 'jira')));
  Object.entries(S.local).forEach(([k, l]) => (l.deps || []).forEach(d => add(d, k, 'local')));
  return out;
}
