/* Prism — Flux : historique des statuts des tickets (lecture seule) et mesures de délai (lead time, cycle time).
   hist d'un ticket : [[date, catégorie de statut, nom du statut]], seulement les changements de statut, dates et noms
   (jamais d'auteur ni d'assigné : les mesures sont collectives). Aucun appel à l'IA, aucune écriture vers Jira. */
'use strict';

const HIST_MAX = 20;       // entrées gardées par ticket (les plus anciennes : le début du travail s'y trouve)
const HIST_WINDOW = 365;   // jours : seuls les tickets terminés depuis moins longtemps, ou encore ouverts, ont besoin de leur historique

// Historique de Jira (changelog.histories) → [[date, cat, statut]] trié par date ; catOf donne la catégorie d'un nom de statut
function histFromChangelog(histories, catOf) {
  const out = [];
  (Array.isArray(histories) ? histories : []).forEach(h => {
    const day = String((h && h.created) || '').slice(0, 10);
    if (!isDate(day)) return;
    ((h && h.items) || []).forEach(it => {
      if (!it || it.field !== 'status' || typeof it.toString !== 'string' || !it.toString) return;
      out.push([day, catOf(it.toString) || 'new', it.toString.slice(0, 80)]);
    });
  });
  return out.sort((a, b) => a[0].localeCompare(b[0])).slice(0, HIST_MAX);
}
// Cet historique est-il à lire (ou à relire) ? Stories, bugs et tâches seulement : en cours, ou terminés depuis moins d'un an
// (un ticket pas encore démarré n'a rien à mesurer ; il sera lu quand il démarrera, son statut ayant changé)
function histNeeds(i) {
  if (!i || i.subtask || (i.level || 0) !== 0 || i.cat === 'new') return false;
  if (i.cat === 'done' && !(isDate(i.resolved) && i.resolved >= addDays(todayS(), -HIST_WINDOW))) return false;
  return !Array.isArray(i.hist) || i.histStatus !== i.status || (i.histRes || '') !== (i.resolved || '');
}
// Jour où le travail a commencé : première entrée dans un statut de départ réglé, sinon dans la catégorie « en cours » ; '' si jamais
function cycleStart(i) {
  const names = ((S.settings.pilotage || {}).startStatuses || []).filter(Boolean);
  const e = (Array.isArray(i.hist) ? i.hist : []).find(x => names.length ? names.includes(x[2]) : x[1] === 'indeterminate');
  return e ? e[0] : '';
}
// Jours ouvrés du début du travail à la résolution ; null sans début, sans résolution, ou si les dates se contredisent
function cycleDays(i) {
  const a = cycleStart(i);
  return a && isDate(i.resolved) && i.resolved >= a ? workDays(a, i.resolved) : null;
}
// Jours ouvrés de la création à la résolution ; null si l'une manque ou si elles se contredisent
function leadDays(i) {
  return isDate(i.created) && isDate(i.resolved) && i.resolved >= i.created ? workDays(i.created, i.resolved) : null;
}

// Lecture en cours : { n: tickets lus, total } ou null (bandeau du haut, voir syncLabel)
let histBusy = null;
/* Lit l'historique des statuts des tickets qui en ont besoin (GET seulement : /rest/api/3/status, puis la recherche avec
   expand=changelog par lots de 50 clés, et /rest/api/3/issue/{clé}/changelog quand la recherche ne renvoie pas tout).
   Un ticket illisible est compté dans « failed » et n'arrête rien. Retourne { read, failed }. */
async function histSync() {
  const todo = Object.values(S.issues).filter(histNeeds);
  if (!todo.length) return { read: 0, failed: 0 };
  histBusy = { n: 0, total: todo.length }; paintSync();
  let read = 0, failed = 0;
  try {
    const cats = new Map((await jira('/rest/api/3/status') || []).map(x => [x.name, x.statusCategory && x.statusCategory.key]));
    const catOf = n => cats.get(n) || 'new';
    for (let n = 0; n < todo.length; n += 50) {
      const part = todo.slice(n, n + 50), done = new Set();
      let next = null;
      do {
        const q = new URLSearchParams({ jql: `key in (${part.map(i => i.key).join(',')})`, fields: 'status', expand: 'changelog', maxResults: '50' });
        if (next) q.set('nextPageToken', next);
        const d = await jira('/rest/api/3/search/jql?' + q.toString());
        for (const x of d.issues || []) {
          const i = S.issues[x.key]; if (!i) continue;
          const c = x.changelog || {};
          let hs = Array.isArray(c.histories) ? c.histories.slice() : [];
          if (typeof c.total === 'number' && c.total > hs.length) {
            try {
              hs = [];
              for (let at = 0; ; ) {
                const r = await jira(`/rest/api/3/issue/${encodeURIComponent(x.key)}/changelog?startAt=${at}&maxResults=100`);
                const v = (r && r.values) || [];
                hs.push(...v); at += v.length;
                if (!v.length || r.isLast || at >= (r.total || 0)) break;
              }
            } catch { histBusy.n++; continue; }
          }
          i.hist = histFromChangelog(hs, catOf); i.histStatus = i.status; i.histRes = i.resolved || ''; read++; done.add(x.key);
          histBusy.n++;
        }
        next = d.isLast ? null : d.nextPageToken;
      } while (next);
      failed += part.filter(i => !done.has(i.key)).length;   // illisible (repli en échec) ou absent de la réponse
      paintSync();
    }
    jiraDirty = true;
  } finally { histBusy = null; paintSync(); }
  return { read, failed };
}
