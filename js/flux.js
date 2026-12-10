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
// Catégorie de chaque nom de statut : ceux de /rest/api/3/status (statuts globaux seulement : ceux d'un projet géré par l'équipe n'y sont pas),
// complétés puis corrigés par le statut actuel des tickets lus, dont la catégorie vient de Jira avec le ticket
function statusCats(list) {
  const m = new Map((Array.isArray(list) ? list : []).map(x => [x.name, x.statusCategory && x.statusCategory.key]));
  Object.values(S.issues).forEach(i => { if (i && i.status && i.cat) m.set(i.status, i.cat); });
  return m;
}
// Cet historique est-il à lire (ou à relire) ? Stories, bugs et tâches seulement : en cours, ou terminés depuis moins d'un an
// (un ticket pas encore démarré n'a rien à mesurer ; il sera lu quand il démarrera, son statut ayant changé)
function histNeeds(i) {
  if (!i || i.subtask || (i.level || 0) !== 0 || i.cat === 'new') return false;
  if (i.cat === 'done' && !(isDate(i.resolved) && i.resolved >= addDays(todayS(), -HIST_WINDOW))) return false;
  if (!Array.isArray(i.hist) || i.histStatus !== i.status || (i.histRes || '') !== (i.resolved || '')) return true;
  // En cours sans aucune entrée « en cours » dans l'historique lu : lecture faite avec une catégorie de statut inconnue (projet géré par l'équipe),
  // ou ticket créé directement en cours ; on relit, c'est peu coûteux et l'ancien historique se corrige tout seul
  return i.cat === 'indeterminate' && !i.hist.some(x => x[1] === 'indeterminate');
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
    const cats = statusCats(await jira('/rest/api/3/status'));
    const catOf = n => cats.get(n) || 'new';
    for (let n = 0; n < todo.length; n += 50) {
      const part = todo.slice(n, n + 50), done = new Set();
      let next = null;
      do {
        const q = new URLSearchParams({ jql: `key in (${part.map(i => i.key).join(',')})`, fields: 'status', expand: 'changelog', maxResults: '50' });
        if (next) q.set('nextPageToken', next);
        let d;
        try { d = await jira('/rest/api/3/search/jql?' + q.toString()); } catch (e) { if (/Jira 401/.test(e.message)) throw e; break; }   // un lot en échec ne bloque pas les suivants (ses tickets sont comptés plus bas) ; session expirée : tout s'arrête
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

/* ---------------- Mesures de flux (calculées sur les tickets lus, rien n'est stocké) ---------------- */
// Minimums pour afficher un indicateur (Réglages > Pilotage, `minTickets` : 5 par défaut ; `minSmall` : 3 par défaut, pour les sprints, releases,
// fiches et les tickets d'un périmètre Epic ou release). Jamais sous 2 : pilotClean (stockage.js) borne les deux.
const fluxMin = () => S.settings.pilotage.minTickets, fluxMinSmall = () => S.settings.pilotage.minSmall;

// Percentile au rang le plus proche (p de 0 à 100) ; null sans valeur
function percentile(values, p) {
  const v = values.filter(x => typeof x === 'number' && isFinite(x)).sort((a, b) => a - b);
  return v.length ? v[Math.max(1, Math.ceil(p / 100 * v.length)) - 1] : null;
}
// Stories, bugs et tâches (ni sous-tâches ni Epics / Features), dans l'ordre du backlog
const flowWork = () => ordered().filter(i => !i.subtask && (i.level || 0) === 0);
// Tickets terminés dans les `win` derniers jours (date de résolution) ; scope : { type: 'epic' | 'release', key } pour un périmètre
function flowIssues(win, scope) {
  const from = addDays(todayS(), -win);
  let list = flowWork().filter(i => i.cat === 'done' && isDate(i.resolved) && i.resolved >= from);
  if (scope && scope.type === 'epic') { const in_ = new Set(leaves(scope.key).map(i => i.key)); list = list.filter(i => in_.has(i.key)); }
  else if (scope && scope.type === 'release') list = list.filter(i => { const r = relModel().of.get(i.key); return r && r.id === scope.key; });
  return list;
}
// Moyenne arrondie à une décimale (la valeur affichée est celle comparée à la cible) ; null sans valeur
const average = v => v.length ? Math.round(v.reduce((a, x) => a + x, 0) / v.length * 10) / 10 : null;
// { n, lead: { avg, p85, pts }, cycle: { avg, p85, pts, excluded } } ; pts : [{ key, day (résolution), days }] ; null sous le seuil
function flowStats(win, scope) {
  const items = flowIssues(win, scope);
  if (items.length < (scope ? fluxMinSmall() : fluxMin())) return null;
  const pts = f => items.map(i => ({ key: i.key, day: i.resolved, days: f(i) })).filter(x => x.days !== null);
  const sum = l => ({ avg: average(l.map(x => x.days)), p85: percentile(l.map(x => x.days), 85), pts: l });
  const lead = sum(pts(leadDays)), cycle = sum(pts(cycleDays));
  return { n: items.length, lead, cycle: { ...cycle, excluded: items.length - cycle.pts.length } };
}
// Jour où le ticket est entré dans sa période de travail actuelle : début de la dernière série d'entrées « en cours » de l'historique
// (un ticket remis à faire puis repris repart de la reprise) ; '' si l'historique n'en montre aucune
function wipStart(i) {
  const names = ((S.settings.pilotage || {}).startStatuses || []).filter(Boolean), h = Array.isArray(i.hist) ? i.hist : [];
  const on = x => names.length ? names.includes(x[2]) : x[1] === 'indeterminate';
  let k = h.length; while (k > 0 && on(h[k - 1])) k--;
  return k < h.length ? h[k][0] : '';
}
// Début du travail d'une Epic / Feature : le premier de ses tickets (stories, bugs, tâches, à tous les niveaux sous elle) passé en cours ; '' si aucun
// n'a d'historique lisible (l'historique des statuts n'est lu que pour les tickets, pas pour les Epics elles-mêmes)
const featureStart = i => leaves(i.key).map(cycleStart).filter(isDate).sort()[0] || '';
// Flow time : jours ouvrés du début du travail à la clôture Jira, des Epics / Features terminées dans les `win` derniers jours
// { n, unknown (terminées sans début lisible ou aux dates contradictoires), p50, p85, pts: [{ key, day (clôture), days }] } trié par clôture ; null sans aucune
function flowTimeStats(win) {
  const from = addDays(todayS(), -win), pts = []; let unknown = 0;
  ordered().filter(i => !i.subtask && i.level >= 1 && i.cat === 'done' && isDate(i.resolved) && i.resolved >= from).forEach(i => {
    const a = featureStart(i);
    if (a && i.resolved >= a) pts.push({ key: i.key, day: i.resolved, days: workDays(a, i.resolved) }); else unknown++;
  });
  pts.sort((x, y) => x.day.localeCompare(y.day) || x.key.localeCompare(y.key));
  const d = pts.map(x => x.days);
  return { n: pts.length, unknown, p50: percentile(d, 50), p85: percentile(d, 85), pts };
}
// Travail en cours : { n, ages (jours calendaires depuis l'entrée dans la période de travail actuelle ; jamais la création : un ticket
// sans début lisible n'est pas compté), unknown (tickets sans début lisible), p85 }
function wipStats() {
  const open = flowWork().filter(i => i.cat === 'indeterminate'), t = todayS();
  // Âge en jours ouvrés (comme le cycle time auquel on le compare), du plus ancien au plus récent
  const rows = open.map(i => ({ key: i.key, summary: i.summary || '', start: wipStart(i) })).filter(x => isDate(x.start))
    .map(x => ({ ...x, age: workDays(x.start, t) })).sort((a, b) => b.age - a.age || a.key.localeCompare(b.key, 'fr', { numeric: true }));
  const ages = rows.map(x => x.age);
  return { n: open.length, ages, rows, unknown: open.length - rows.length, max: ages.length ? ages[0] : null, p85: percentile(ages, 85) };
}
// Tickets en cours plus vieux que le 85e percentile du cycle time de la fenêtre `win` ; ref null sans cycle time mesurable
function wipOver(w, win) {
  const f = flowStats(win), ref = f && f.cycle.pts.length >= fluxMin() ? f.cycle.p85 : null;
  return { ref, over: ref === null ? [] : w.rows.filter(x => x.age > ref) };
}
// Stabilité de la vélocité : coefficient de variation (écart type ÷ moyenne) des 6 derniers sprints terminés ; null sous 3 sprints
function velocityStability() {
  const v = fcHistory().slice(-6).map(x => x.pts), mean = v.reduce((a, x) => a + x, 0) / (v.length || 1);
  if (v.length < fluxMinSmall() || !mean) return null;
  return { cv: Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / v.length) / mean, n: v.length };
}

// Type « Bug » : nom de type reconnu par le motif des Réglages (S.settings.pilotage.bugRe, sans tenir compte de la casse)
function isBug(i) {
  let re; try { re = new RegExp(S.settings.pilotage.bugRe, 'i'); } catch { return false; }
  return re.test(String((i && i.type) || ''));
}
