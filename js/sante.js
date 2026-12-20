/* Prism — Santé du backlog : tickets à corriger (hygiène, Definition of Ready), regroupés par règle. */
'use strict';

/* ------------------------- Santé du backlog ------------------------- */
// Contrôles faits sur les tickets déjà lus dans Jira (aucun appel supplémentaire, aucune écriture).
// Chaque règle renvoie, pour un ticket, le détail du problème, ou une chaîne vide s'il n'y en a pas.
// Sous-tâches jamais contrôlées ; tickets terminés ignorés sauf quand la règle porte sur eux.
const HEALTH = '#health';
const isOpen = i => i.cat !== 'done';
// Fin propre d'un ticket (dates de l'outil, échéance ou date de version), sans l'enveloppe déduite des enfants
const ownEnd = i => LV(i.key).end || i.due || (i.fixVersions || []).map(v => v.date).filter(isDate).sort().pop() || '';
// Tickets reportés : sprints terminés traversés par un ticket encore ouvert (0 sans historique, ex. ticket lu avant cette version).
// Équipe Kanban : aucun (les anciens sprints d'une équipe passée de Scrum à Kanban restent dans i.sprints, jamais montrés)
const closedSprints = i => isOpen(i) && !isKanban() && Array.isArray(i.sprints) ? i.sprints.filter(s => s.state === 'closed') : [];
const minSprints = () => Math.max(1, +S.settings.health.sprints || 2);
const SPRINT_STATES = { active: 'en cours', closed: 'terminé', future: 'à venir' };
// Pastille « N sprints » (icône de reprise) (liste WSJF, tiroir), à partir du seuil réglé ; jamais en Kanban (closedSprints)
function carriedChip(i) {
  const n = closedSprints(i).length;
  return n >= minSprints() ? ` <span class="chip carried" title="${esc(`Encore ouvert après ${n} sprints terminés : story trop grosse ou bloquée ?`)}">${ico('sync')} ${n} sprints</span>` : '';
}
const keyList = l => l.slice(0, 3).map(x => x.key).join(', ') + (l.length > 3 ? '…' : '');
const HEALTH_RULES = [
  { id: 'orphan', label: 'Sans parent', hint: 'rattachez-les à une feature ou un epic',
    test: (i, c) => isOpen(i) && i.level < c.top && !i.parent ? 'aucun parent dans Jira' : '' },
  { id: 'estimate', label: 'Sans estimation', hint: 'stories et bugs sans story points',
    need: () => J().fields.sp ? '' : 'Associez le champ « Story points » (Configuration › Champs Jira utilisés) pour repérer les tickets sans estimation.',
    test: i => isOpen(i) && i.level <= 0 && (i.sp === null || i.sp === undefined) ? 'pas de story points' : '' },
  { id: 'wsjf', label: 'WSJF non noté', hint: 'types retenus dans l’onglet Priorisation WSJF ; taille en jours pour les epics / features',
    test: (i, c) => isOpen(i) && c.wtypes.has(i.type) && wsjf(i.key) === null
      ? 'à noter : ' + wsjfFieldsOf(i).filter(([f]) => num(LV(i.key)[f]) === null).map(([, , a]) => a).join(', ') : '' },
  { id: 'blocked', label: 'Bloqués par un ticket ouvert', hint: 'liens « bloque » de Jira et dépendances de l’outil',
    test: (i, c) => !isOpen(i) ? '' : (c.blockers[i.key] || []).map(e => `bloqué par ${e.from} (${iss(e.from).status}${e.src === 'local' ? ', dépendance de l’outil' : ''})`).join(' · ') },
  { id: 'parentDone', label: 'Parent terminé, enfants ouverts', hint: 'statut du parent ou des enfants à revoir',
    test: (i, c) => { const o = c.kids(i).filter(isOpen); return !isOpen(i) && o.length ? `${plural(o.length, 'enfant')} encore ouvert${sx(o.length)} : ${keyList(o)}` : ''; } },
  { id: 'kidsDone', label: 'Enfants terminés, parent ouvert', hint: 'le parent peut sans doute être clos',
    test: (i, c) => { const k = c.kids(i); return isOpen(i) && k.length && k.every(x => !isOpen(x)) ? `${plural(k.length, 'enfant')}, tous terminés` : ''; } },
  { id: 'dates', label: 'Fin après celle du parent', hint: 'feature qui finit après son epic',
    test: i => {
      const par = i.parent && iss(i.parent), e = ownEnd(i), pe = par ? ownEnd(par) : '';
      return isOpen(i) && i.level >= 1 && e && pe && e > pe ? `fin le ${frDate(e)}, après celle de ${par.key} (${frDate(pe)})` : '';
    } },
  { id: 'version', label: 'Version dépassée', hint: 'version dont la date est passée, ticket non terminé',
    test: (i, c) => isOpen(i) ? (i.fixVersions || []).filter(v => isDate(v.date) && v.date < c.today).map(v => `${v.name} prévue le ${frDate(v.date)}`).join(' · ') : '' },
  { id: 'old', label: 'Tickets anciens', hint: 'créés il y a longtemps et toujours ouverts',
    need: () => Object.values(S.issues).some(i => i.created) ? '' : 'Relisez le backlog (« Synchroniser ») pour connaître la date de création des tickets.',
    test: (i, c) => {
      const n = isDate(i.created) ? d2n(c.today) - d2n(i.created) : 0;
      return isOpen(i) && n > c.oldDays ? `créé le ${frDate(i.created)} (il y a ${n} jours)` : '';
    } },
  { id: 'carried', get label() { return `Reportés (${minSprints()} sprints ou plus)`; }, hint: 'encore ouverts après plusieurs sprints terminés : trop gros ou bloqués ?',
    need: () => !J().fields.sprint ? 'Associez le champ « Sprint » (Configuration › Champs Jira utilisés) pour repérer les tickets reportés de sprint en sprint.'
      : Object.values(S.issues).some(i => Array.isArray(i.sprints)) ? '' : 'Relisez le backlog (« Synchroniser ») pour connaître l’historique des sprints des tickets.',
    test: (i, c) => { const l = closedSprints(i); return l.length >= c.minSprints ? `${l.length} sprints terminés sans être fini : ${l.map(x => x.name).join(', ')}` : ''; } },
];
const healthOff = () => S.settings.health.off || [];
// Contexte des règles (aussi utilisé par la Definition of Ready du prochain sprint, sprint.js)
function healthCtx() {
  const kids = children(), list = ordered().filter(i => !i.subtask), blockers = {};
  edgesAll().forEach(e => { const b = iss(e.from); if (b && isOpen(b)) (blockers[e.to] = blockers[e.to] || []).push(e); });
  return { list, top: Math.max(0, ...list.map(i => i.level)), wtypes: new Set(wsjfTypes()), blockers, today: todayS(),
    oldDays: Math.max(1, +S.settings.health.oldDays || 90), minSprints: minSprints(), kids: i => (kids[i.key] || []).filter(x => !x.subtask) };
}
// Recalculé à chaque appel (bandeau, panneau) : quelques tests simples par ticket
// Règles en vigueur : une équipe Kanban n'a pas de sprints, donc pas de tickets « reportés »
const healthRules = () => HEALTH_RULES.filter(r => !(r.id === 'carried' && isKanban()));
function healthReport() {
  const c = healthCtx(), list = c.list;
  const keys = new Set(), groups = [], notes = [];
  healthRules().filter(r => !healthOff().includes(r.id)).forEach(r => {
    const need = r.need ? r.need() : '';
    if (need) return notes.push(need);
    const items = list.map(i => ({ i, detail: r.test(i, c) })).filter(x => x.detail);
    items.forEach(x => keys.add(x.i.key));
    if (items.length) groups.push({ r, items });
  });
  return { keys, groups, notes };
}
function paintHealth() {
  const el = $('#health-badge'); if (!el) return;
  el.hidden = !S.order.length;
  if (!S.order.length) return;
  const n = healthReport().keys.size;
  el.innerHTML = `${ico('health')} ${n > 99 ? '99+' : n}`;   // bandeau sur une ligne : au plus 3 caractères ; le nombre exact est dans l'infobulle
  el.classList.toggle('bad', n > 0);
  const what = n ? `${n} ticket${n > 1 ? 's' : ''} à corriger` : 'rien à signaler';
  el.title = `Santé du backlog : ${what}. Cliquez pour voir le détail (tickets sans parent, sans estimation, bloqués…).`;
  el.setAttribute('aria-label', `${n ? what : 'Rien à signaler'} (santé du backlog)`);
}
function openHealth() { drawerKey = HEALTH; drawerFrom = null; renderDrawer(); }
function healthHTML() {
  if (!S.order.length) return needJira();
  const h = healthReport(), n = h.keys.size;
  const head = `<p class="muted">${n ? `${n} ticket${n > 1 ? 's' : ''} à corriger` : 'Rien à signaler'} dans le backlog lu${S.lastSync ? ` le ${new Date(S.lastSync).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}. Les sous-tâches ne sont pas contrôlées.
    Corrigez dans Jira, puis relisez le backlog. Règles et ancienneté : <button class="link" data-act="health-settings">Configuration</button>.</p>`;
  const notes = h.notes.map(t => `<div class="hint">${esc(t)}</div>`).join('');
  const item = x => `<div class="chg-item"><div>${typeBadge(x.i)} <button class="link key" data-act="open" data-key="${esc(x.i.key)}">${esc(x.i.key)}</button> ${esc(x.i.summary)}</div><div class="muted">${esc(x.detail)}</div></div>`;
  const groups = h.groups.map(({ r, items }) => `<details data-rule="${r.id}" ${items.length <= 25 ? 'open' : ''}><summary><b>${esc(r.label)} (${items.length})</b> <span class="muted">· ${esc(r.hint)}</span></summary>${items.map(item).join('')}</details>`).join('');
  return head + notes + (groups || (n ? '' : '<p>Le backlog est en bonne santé selon les règles activées.</p>'));
}
function renderHealth() {
  $('#drawer-root').innerHTML = `
  <div class="drawer-back" data-act="close-drawer"></div>
  <aside class="drawer" id="health" role="dialog" aria-label="Santé du backlog">
    <header><h3>Santé du backlog</h3><button class="btn small" data-act="close-drawer">Fermer</button></header>
    <div class="body">${healthHTML()}</div>
  </aside>`;
}
