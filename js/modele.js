/* Prism — Modèle Jira et données locales : WSJF, hiérarchie, avancement, dépendances. */
'use strict';

/* =====================================================================
   Modèle Jira + données locales
   ===================================================================== */
const iss = k => S.issues[k];
const L = k => (S.local[k] = S.local[k] || {});
const LV = k => S.local[k] || {};
const ordered = () => S.order.map(iss).filter(Boolean);
/* Familles WSJF : « big » (Epics / Features, niveau Feature ou au-dessus, taille en jours « jd ») et
   « work » (Stories / Tâches, taille Fibonacci « js »). Un type peut changer de famille (Configuration). */
function famOfType(type, level) { const f = (S.settings.wsjf.famTypes || {})[type]; return f === 'big' || f === 'work' ? f : level >= 1 ? 'big' : 'work'; }
const famOf = i => famOfType(i.type, i.level);
const sizeKey = i => famOf(i) === 'big' ? 'jd' : 'js';
// Les quatre notes d'un ticket : la taille dépend de sa famille
const famFields = fam => WSJF_FIELDS.map(x => x[0] === 'js' && fam === 'big' ? WSJF_JD : x);
const wsjfFieldsOf = i => famFields(famOf(i));
function wsjf(k) {
  const i = iss(k), l = LV(k), js = num(l[i ? sizeKey(i) : 'js']), parts = [l.bv, l.tc, l.rr].map(num);
  if (!js || js <= 0 || parts.every(p => p === null)) return null;
  return parts.reduce((a, p) => a + (p || 0), 0) / js;
}
// Score arrondi : 2 décimales pour les gros éléments (taille en jours, scores petits), 1 sinon
const scoreDec = k => iss(k) && famOf(iss(k)) === 'big' ? 2 : 1;
const scoreRound = k => { const s = wsjf(k), m = 10 ** scoreDec(k); return s === null ? null : Math.round(s * m) / m; };
const scoreText = k => { const s = wsjf(k); return s === null ? '' : s.toFixed(scoreDec(k)).replace('.', ','); };
// Couleurs relatives à la famille : tiers supérieur, médian, inférieur des scores des tickets ouverts
let scaleCache = null;
function famScale(fam) {
  if (!scaleCache) {
    scaleCache = {};
    ['big', 'work'].forEach(f => {
      const all = Object.values(S.issues).filter(i => !i.subtask && famOf(i) === f), open = all.filter(i => i.cat !== 'done');
      let v = open.map(i => wsjf(i.key)).filter(x => x !== null);
      if (!v.length) v = all.map(i => wsjf(i.key)).filter(x => x !== null);
      v.sort((a, b) => a - b);
      scaleCache[f] = v.length ? [v[Math.floor(v.length / 3)], v[Math.floor(v.length * 2 / 3)]] : [Infinity, Infinity];
    });
  }
  return scaleCache[fam];
}
function scoreHTML(k) {
  const s = wsjf(k);
  if (s === null) return '<span class="muted">–</span>';
  const fam = iss(k) ? famOf(iss(k)) : 'work', [lo, hi] = famScale(fam);
  const [cls, t] = s >= hi ? ['sc-high', 'supérieur'] : s >= lo ? ['sc-mid', 'médian'] : ['sc-low', 'inférieur'];
  return `<span class="${cls}" title="Tiers ${t} des scores ${esc(FAMS[fam])}">${scoreText(k)}</span>`;
}
function typesPresent() {
  const m = new Map();
  Object.values(S.issues).forEach(i => { if (!i.subtask && !m.has(i.type)) m.set(i.type, i.level); });
  return [...m.entries()].map(([name, level]) => ({ name, level })).sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
}
// Libellé du ticket juste au-dessus des Stories (niveau 1), celui que la Discovery fait créer et que le découpage
// INVEST découpe : « Epic » dans un Jira à deux niveaux (Epic → Story), « Feature » en SAFe (Epic → Feature → Story).
// Plusieurs types au niveau 1 : le plus fréquent ; backlog pas encore lu ou sans niveau 1 : « Feature ».
// Nom venu de Jira : l'échapper avec esc() dans le HTML. Recalculé une fois par rendu (invalidateModel).
let lvl1Cache = null;
function lvl1Label() {
  if (lvl1Cache !== null) return lvl1Cache;
  const n = new Map(), lv = new Map(typesPresent().map(t => [t.name, t.level]));
  Object.values(S.issues || {}).forEach(i => { if (!i.subtask && lv.get(i.type) === 1) n.set(i.type, (n.get(i.type) || 0) + 1); });
  const best = [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return (lvl1Cache = String((best && best[0]) || '').trim() || 'Feature');
}
// Couleur du badge selon le type : Epics / Features (niveau Feature ou au-dessus) violet, Stories vert,
// Bugs rouge, Tâches et sous-tâches bleu ; les autres types (Enabler…) restent neutres
function typeClass(i) {
  const t = String(i.type || '');
  if (i.level >= 1) return 't-big';
  if (/bug|anomalie|défaut|incident/i.test(t)) return 't-bug';
  if (i.subtask || /t[aâ]che|task/i.test(t)) return 't-task';
  if (/stor|histoire|^us$/i.test(t)) return 't-story';
  return '';
}
const typeBadge = i => `<span class="type ${typeClass(i)}">${esc(i.type)}</span>`;
const stBadge = i => `<span class="st ${esc(i.cat)}">${esc(i.status)}</span>`;
// Hiérarchie et avancement recalculés une fois par rendu (invalidateModel)
let childrenCache = null, progressCache = new Map();
function invalidateModel() { childrenCache = null; progressCache = new Map(); scaleCache = null; lvl1Cache = null; relCache = null; }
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
