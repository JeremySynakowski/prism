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
// Cet historique est-il à lire (ou à relire) ? Stories, bugs et tâches seulement : ouverts, ou terminés depuis moins d'un an
function histNeeds(i) {
  if (!i || i.subtask || (i.level || 0) !== 0) return false;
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
