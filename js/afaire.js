/* Prism — Liste « À faire » de l'Accueil : tâches personnelles du PO, dans le bandeau d'accueil, sous la date. */
'use strict';

/* =====================================================================
   S.todo (forme contrôlée par todoClean, stockage.js) : tâches saisies à la main, avec une échéance (aujourd'hui, cette
   semaine, une date ou sans date) et un ticket Jira facultatif. Une tâche non faite dont l'échéance est passée reste
   affichée « En retard », avec « Demain » et « Semaine prochaine » : ni report ni effacement automatiques. Une tâche
   faite reste barrée le jour même, puis passe dans « N tâches faites » (7 derniers jours) ; purgée après 30 jours.
   Personnelle : enregistrée sous « main », synchronisée entre postes et dans les sauvegardes ; jamais envoyée à Jira
   ni à l'IA.
   Rappels automatiques : jamais stockés, recalculés à chaque affichage par TD_RULES (sprint planning, sprint review,
   refinement, releases, Discovery, décisions du Pilotage) à partir des tickets lus et de ce que le PO a saisi (sprintReport, plOf, rvOf, relRows…), avec des
   délais fixes. S.todo.auto ne garde que les décisions du PO sur une occurrence précise : 'règle|occurrence' → { done }
   (« C'est fait ») ou { until } (« Plus tard », jusqu'à cette date) ; une occurrence suivante (autre sprint) revient donc
   toute seule. Un rappel dont l'action est constatée dans les données reste affiché, barré, avec sa preuve, tant que
   sa fenêtre est ouverte. Aucune écriture vers Jira : « Préparer » ouvre l'écran concerné.
   ===================================================================== */
const TODO_SHOW = 5, TODO_DONE_DAYS = 7;
// État de l'affichage (non enregistré) : saisie ouverte et son brouillon, liste entière, tâches faites dépliées
const TD = { open: false, all: false, doneOpen: false, draft: null };
const tdDraft = () => TD.draft || (TD.draft = { text: '', due: 'today', date: '', key: '' });
// Dimanche de la semaine (lundi à dimanche) de la date d, k semaines plus tard
function tdWeekEnd(d, k = 0) { const dow = (new Date(d + 'T12:00:00').getDay() + 6) % 7; return addDays(d, 6 - dow + 7 * k); }
const tdShort = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const tdLate = (x, t) => !x.done && !!x.due && x.due < t;
function tdWhen(x, t) {
  if (x.done) return x.done === t ? '' : `faite le ${tdShort(x.done)}`;
  if (!x.due) return '';
  if (x.due < t) return `En retard · ${tdShort(x.due)}`;
  if (x.week) return x.due === tdWeekEnd(t) ? 'cette semaine' : x.due === tdWeekEnd(t, 1) ? 'semaine prochaine' : `semaine du ${tdShort(addDays(x.due, -6))}`;
  const k = daysUntil(x.due, t);
  return k === 0 ? 'aujourd’hui' : k === 1 ? `demain · ${tdShort(x.due)}` : tdShort(x.due);
}
// Non faites : en retard et plus proches d'abord, sans date à la fin ; à échéance égale, dans l'ordre de saisie
function tdOpen() {
  const all = S.todo.items;
  return all.filter(x => !x.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || all.indexOf(a) - all.indexOf(b));
}
/* ----------------------------- Rappels automatiques ----------------------------- */
const TD_PLAN_BEFORE = 2, TD_PLAN_AFTER = 1, TD_REVIEW_BEFORE = 1, TD_REVIEW_AFTER = 5, TD_REFINE_DAYS = 7, TD_REL_DAYS = 30;
// Discovery : fenêtres en jours écoulés (bornes comprises)
const TD_HLATE = [1, 30], TD_BILAN = [14, 120], TD_VALID = [7, 45];
// Pilotage : réévaluer une décision, de 2 jours ouvrés avant la date de réévaluation à 20 jours ouvrés après
const TD_DEC_BEFORE = 2, TD_DEC_AFTER = 20;
// Sauvegarde : rappel quand la dernière exportée date de 10 jours ouvrés ou plus (sans synchronisation entre postes)
const TD_BACKUP_DAYS = 10;
const tdDays = (d, t) => workDays(t, d);   // jours ouvrés de t à d (négatif : d est passée) ; tous les délais des rappels sont en jours ouvrés
// Date pivot J : début du prochain sprint ; les sprints à venir n'en ont souvent pas dans Jira, alors la fin du sprint en cours
function tdPivot(r) {
  const f = r.future[0], a = r.active[0];
  return f && isDate(f.start) ? f.start : a && isDate(a.end) ? a.end : '';
}
// Rappel : { id: 'règle|occurrence', text, sub, due, done (preuve, '' si à faire), go: { act, data, label } }
const tdRem = (rule, occ, o) => Object.assign({ id: `${rule}|${occ}`, sub: '', due: '', done: '', go: null }, o);
const tdGo = (act, label, data = {}) => ({ act, label, data });
const tdNotReady = n => n > 1 ? `${n} tickets pas prêts` : '1 ticket pas prêt';
const TD_RULES = [
  // R0 : sans dates de sprint dans Jira, les rappels de sprint ne peuvent pas se déclencher
  { id: 'dates', test: c => {
    const f = c.r.future[0], a = c.r.active[0];
    return (f || a) && !c.J ? tdRem('dates', f ? f.name : a.name, { text: 'Dates de sprint absentes dans Jira : les rappels du sprint planning et du refinement ne peuvent pas se déclencher',
      sub: 'Renseignez les dates du sprint dans Jira, puis relisez le backlog.' }) : null; } },
  // R1 : préparer le sprint planning, de J−2 à J+1 ; cochée quand l'engagement est figé
  { id: 'planning', test: c => {
    const f = c.r.future[0], k = c.J ? tdDays(c.J, c.t) : null;
    if (k === null || k > TD_PLAN_BEFORE || k < -TD_PLAN_AFTER) return null;
    if (!f) return tdRem('planning', `après ${c.r.active[0].name}`, { text: 'Créer le prochain sprint dans Jira, puis préparer le sprint planning', due: c.J,
      sub: 'Aucun sprint à venir dans les tickets lus.', go: tdGo('goto', 'Préparer', { tab: 'planning' }) });
    const p = plOf(f.name), goal = (p && p.goal) || (sprintIndex().get(f.name) || {}).goal;
    const sub = [f.notReady.length ? tdNotReady(f.notReady.length) : '', goal ? '' : 'objectif non saisi'].filter(Boolean).join(' · ');
    return tdRem('planning', f.name, { text: `Préparer le sprint planning du ${f.name}`, due: c.J, sub: plLocked(p) ? '' : sub,
      done: plLocked(p) ? `Séance validée le ${scrDate(p.validatedAt)}` : '', go: tdGo('pl-open', 'Préparer', { name: f.name }) }); } },
  // R2 : engagement figé mais sprint Jira différent : le planning propose la mise à jour (aperçu et confirmation, écriture existante)
  { id: 'jira-sprint', test: c => {
    if (isKanban()) return null;   // pas de sprint Jira à mettre à jour en Kanban
    const idx = sprintIndex();
    for (const p of S.scrum.plans.slice().reverse()) {
      const s = idx.get(p.sprint);
      if (!p.committed || !s || (s.state !== 'future' && s.state !== 'active')) continue;
      const m = plModel(s);
      if (!m.toAdd.length && !m.notProposed.length) continue;
      const sub = [m.toAdd.length ? `${m.toAdd.length} à ajouter au sprint` : '', m.notProposed.length ? `${m.notProposed.length} à renvoyer au backlog` : ''].filter(Boolean).join(' · ');
      return tdRem('jira-sprint', s.name, { text: `Mettre à jour le sprint Jira du ${s.name} après l’engagement`, sub, go: tdGo('pl-open', 'Ouvrir', { name: s.name }) });
    }
    return null; } },
  // R3 : sprint review, de la veille de la fin du sprint à 5 jours après ; cochée quand la séance est validée (verdict saisi seul : elle reste)
  { id: 'review', test: c => {
    const s = rvChoices().find(x => isDate(x.end) && tdDays(x.end, c.t) <= TD_REVIEW_BEFORE && tdDays(x.end, c.t) >= -TD_REVIEW_AFTER);
    if (!s) return null;
    const k = tdDays(s.end, c.t), rv = rvOf(s.name), v = rv && rv.verdict;
    if (s.kanban) {   // équipe Kanban : revue de la période (sans verdict)
      const lc = s.name.charAt(0).toLowerCase() + s.name.slice(1);
      return tdRem('review', s.name, { text: k >= 0 ? `Préparer la revue de la ${lc}` : `Valider la revue de la ${lc}`, due: s.end,
        sub: `Fin de la période le ${tdShort(s.end)}`, done: rvLocked(rv) ? `Séance validée le ${scrDate(rv.validatedAt)}` : '', go: tdGo('rv-open', k >= 0 ? 'Préparer' : 'Valider', { name: s.name }) });
    }
    return tdRem('review', s.name, { text: k >= 0 ? `Préparer la sprint review du ${s.name}` : `Valider la sprint review du ${s.name}`, due: s.end,
      sub: v ? 'Verdict saisi' : `Fin du sprint le ${tdShort(s.end)}`, done: rvLocked(rv) ? `Séance validée le ${scrDate(rv.validatedAt)}` : '', go: tdGo('rv-open', k >= 0 ? 'Préparer' : 'Valider', { name: s.name }) }); } },
  // R4 : des tickets du prochain sprint pas prêts, sprint planning dans 7 jours ou moins, et aucune séance de refinement datée d'ici là
  { id: 'refine', test: c => {
    const f = c.r.future[0], k = c.J ? tdDays(c.J, c.t) : -1;
    if (!f || !f.notReady.length || k < 0 || k > TD_REFINE_DAYS) return null;
    const ses = refSessions().filter(x => isDate(x.date) && x.date >= c.t && x.date <= c.J).sort((a, b) => a.date.localeCompare(b.date))[0];
    return tdRem('refine', f.name, { text: `Planifier une séance de refinement avant le ${f.name}`, due: c.J,
      sub: ses ? '' : `${tdNotReady(f.notReady.length)} · sprint planning le ${tdShort(c.J)}`,
      done: ses ? `Séance planifiée le ${tdShort(ses.date)}` : '', go: tdGo('goto', 'Planifier', { tab: 'refinement' }) }); } },
  // R5 : séance de refinement aujourd'hui ou demain sans aucune Story rattachée
  { id: 'agenda', test: c => {
    const s = refSessions().filter(x => (x.date === c.t || x.date === addDays(c.t, 1)) && !refItems(x).length).sort((a, b) => a.date.localeCompare(b.date))[0];
    return s ? tdRem('agenda', s.id, { text: `Aucune Story rattachée à la séance de refinement ${s.date === c.t ? 'd’aujourd’hui' : 'de demain'}`, due: s.date,
      sub: String(s.title || '').trim(), go: tdGo('td-ref', 'Préparer', { id: s.id }) }) : null; } },
  // R6 à R8 : releases ; jamais d'avancement chiffré (ni pourcentage, ni tickets, ni points) : nom, état et date seulement
  { id: 'rel-due', test: c => {
    const s = S.slices.filter(x => !relClosed(x) && isDate(relDate(x)) && relDate(x) < c.t && relItems(x.id).length).sort((a, b) => relDate(b).localeCompare(relDate(a)))[0];
    if (!s) return null;
    const row = c.rels().find(x => x.sc.rel === s);
    return tdRem('rel-due', s.id, { text: `Release « ${s.name} » échue le ${tdShort(relDate(s))}, pas encore clôturée`, due: relDate(s),
      sub: row && row.light === 'ready' ? 'Prête à clôturer' : 'Des Epics / Features restent à terminer', go: tdGo('goto', 'Voir', { tab: 'releases' }) }); } },
  { id: 'rel-late', test: c => tdRelRule(c, 'late', n => `Release « ${n} » en retard sur sa date`, 'La fin probable dépasse la date prévue de 2 jours ouvrés ou plus') },
  { id: 'rel-risk', test: c => tdRelRule(c, 'risk', n => `Release « ${n} » à risque pour sa date`, 'La fin probable tombe 1 jour ouvré après la date prévue') },
  // R9, R11 et R12 : Discovery ; jamais de contenu d'hypothèse ni d'entretien : l'étiquette Hn, le titre de la fiche, des dates
  // R9 : test dont la fin prévue est passée (1 à 30 jours), verdict toujours à rendre ; disparaît quand le verdict est rendu
  { id: 'hyp-late', test: c => {
    const x = tdHyps(c.t, TD_HLATE, 'end', h => discHypOpen(h) && isDate(h.end))[0];
    return x ? tdRem('hyp-late', `${x.h.id}|${x.h.end}`, { text: `Expérience ${x.n} de la fiche « ${x.name} » : fin prévue dépassée, verdict à rendre`, due: x.h.end,
      sub: `Fin prévue le ${tdShort(x.h.end)}`, go: tdGo('exp-open', 'Trancher', { id: x.f.id, hid: x.h.id }) }) : null; } },
  // R11 : ticket de la fiche livré depuis 14 à 120 jours (date de clôture Jira), bilan des critères de succès pas fait ; coché quand chaque critère a son verdict
  { id: 'bilan', test: c => {
    const l = S.discovery.filter(f => f && f.status !== 'drop' && f.jiraKey && discShipped(f) && discLines(f.success).length && tdIn(iss(f.jiraKey).resolved, c.t, TD_BILAN))
      .map(f => ({ f, done: discRevDone(f) })).sort((a, b) => a.done - b.done || iss(a.f.jiraKey).resolved.localeCompare(iss(b.f.jiraKey).resolved))[0];
    if (!l) return null;
    const f = l.f, n = discLines(f.success).length, j = discLines(f.success).filter(k => !discRevOf(f, k).verdict).length;
    return tdRem('bilan', `${f.id}|${f.jiraKey}`, { text: `Bilan à faire pour la fiche « ${tdName(f)} » : ${f.jiraKey} est livré`, sub: `${j > 1 ? j + ' critères' : '1 critère'} sur ${n} à juger`,
      done: l.done ? 'Bilan fait' : '', go: tdGo('td-disc', 'Mesurer', { id: f.id, part: 'review' }) }); } },
  // R12 : fiche validée depuis 7 à 45 jours (date de la décision) sans ticket Jira lié ; cochée quand la clé est saisie (aucune création dans Jira : le PO copie la fiche)
  { id: 'valid', test: c => {
    const l = S.discovery.filter(f => f && f.status === 'valid').map(f => ({ f, d: (discDecs(f).find(x => x.status === 'valid') || {}).date }))
      .filter(x => tdIn(x.d, c.t, TD_VALID)).map(x => Object.assign(x, { done: !!x.f.jiraKey })).sort((a, b) => a.done - b.done || a.d.localeCompare(b.d))[0];
    return l ? tdRem('valid', `${l.f.id}|${l.d}`, { text: `Fiche « ${tdName(l.f)} » validée le ${tdShort(l.d)} : créer le ticket dans Jira, puis le lier`,
      sub: 'Le bouton « Copier pour Jira » prépare la description', done: l.done ? `Ticket lié : ${l.f.jiraKey}` : '', go: tdGo('td-disc', 'Ouvrir', { id: l.f.id, part: 'delivery' }) }) : null; } },
  // R13 : Pilotage, décision du journal dont la date de réévaluation arrive ; cochée quand une nouvelle décision est notée sur la même mesure.
  // free : ne dépend pas du backlog lu (un indicateur saisi vit sans Jira). Clé d'occurrence = mesure + échéance.
  { id: 'met-review', free: true, test: c => {
    const l = S.metrics.decisions.filter(d => isDate(d.review) && tdDays(d.review, c.t) <= TD_DEC_BEFORE && -tdDays(d.review, c.t) <= TD_DEC_AFTER)
      .map(d => ({ d, n: metDecNext(d) })).sort((a, b) => !!a.n - !!b.n || a.d.review.localeCompare(b.d.review))[0];
    if (!l) return null;
    const d = l.d, live = metDecLive(d.metric), name = short(live ? live.label : 'Indicateur disparu', 60);
    return tdRem('met-review', `${d.metric}|${d.review}`, { text: `Réévaluer la décision sur « ${name} »`, due: d.review,
      sub: `Décision du ${tdShort(d.date)} : ${short(d.text, 80)}`, done: l.n ? `Nouvelle décision le ${tdShort(l.n.date)}` : '',
      go: tdGo('home-met', 'Réévaluer', { persp: metDecSeg(d.metric) }) }); } },
  // R14 : sans synchronisation entre postes, sauvegarde à exporter quand la dernière (ou, sans aucune, le premier jour où des données ont
  // été vues) date de TD_BACKUP_DAYS jours ouvrés ou plus. Clé d'occurrence = date de la dernière sauvegarde : le rappel revient après
  // chaque nouvel intervalle. free : ne dépend pas du backlog lu. Date propre au poste (stockage.js : backupAt, backupSince).
  { id: 'backup-old', free: true, test: c => {
    if (pcOn() || pcEmpty()) return null;
    const at = backupAt(), from = at || backupSince();
    if (workDays(from, c.t) < TD_BACKUP_DAYS) return null;
    return tdRem('backup-old', at || 'aucune', { text: 'Exporter une sauvegarde de vos données',
      sub: at ? `Dernière sauvegarde exportée le ${tdShort(at)} ; la synchronisation entre postes n’est pas activée` : 'Aucune sauvegarde exportée depuis ce poste ; la synchronisation entre postes n’est pas activée',
      go: tdGo('backup', 'Exporter') }); } },
];
// Date d (AAAA-MM-JJ) dont le nombre de jours écoulés est dans la fenêtre [min, max]
const tdIn = (d, t, w) => isDate(d) && -tdDays(d, t) >= w[0] && -tdDays(d, t) <= w[1];
const tdName = f => short(discTitle(f) || 'Sans titre', 60);
// Hypothèses des fiches non abandonnées dont la date du champ est dans la fenêtre, la plus ancienne d'abord : { f, h, n (H1…), name }
function tdHyps(t, w, field, test) {
  return expAll().filter(x => test(x.h) && tdIn(x.h[field], t, w)).map(x => ({ f: x.f, h: x.h, n: 'H' + (x.i + 1), name: tdName(x.f) }))
    .sort((a, b) => a.h[field].localeCompare(b.h[field]));
}
// Release au voyant « late » / « risk » dont la date tombe dans les 30 jours (échues : voir R6) : la plus proche seulement
function tdRelRule(c, light, text, sub) {
  const row = c.rels().filter(x => x.light === light && isDate(x.target) && tdDays(x.target, c.t) >= 0 && tdDays(x.target, c.t) <= TD_REL_DAYS)
    .sort((a, b) => a.target.localeCompare(b.target))[0];
  return row ? tdRem('rel-' + light, row.sc.rel.id, { text: `${text(row.sc.name)} du ${tdShort(row.target)}`, due: row.target, sub, go: tdGo('goto', 'Voir', { tab: 'releases' }) }) : null;
}
// Rappels du jour, après les décisions du PO : { open, done } (done : cochés tout seuls, ou par « C'est fait » aujourd'hui)
function tdAutos(t, r) {
  const out = { open: [], done: [] }, jira = S.order.length > 0;
  let rels = null;
  const c = { t, r: jira ? r || sprintReport() : { need: 'jira' }, rels: () => rels || (rels = relRows(fcVelocity(), t)) };
  if (c.r.need) c.r = { need: c.r.need, future: [], active: [] };
  c.J = c.r.need ? '' : tdPivot(c.r);
  TD_RULES.forEach(rule => {
    // Sans backlog lu, seules les règles « free » parlent ; sans sprints lisibles, s'y ajoutent les releases
    if (!rule.free && (!jira || (c.r.need && !rule.id.startsWith('rel-')))) return;
    let x = null;
    try { x = rule.test(c); } catch (e) { console.error('Rappel « ' + rule.id + ' » : ' + e.message); }
    if (!x) return;
    const d = S.todo.auto[x.id];
    if (x.done) return out.done.push(x);
    if (d && d.done) return d.done === t ? out.done.push(Object.assign(x, { done: 'Marqué fait aujourd’hui' })) : null;
    if (d && d.until && d.until > t) return null;
    out.open.push(x);
  });
  return out;
}
function tdAutoRow(x, t) {
  const id = esc(x.id), late = !x.done && !!x.due && x.due < t, when = x.due && !x.done ? tdWhen({ due: x.due, done: '' }, t) : '';
  const go = x.go ? goBtn(x.go.label, `data-act="${esc(x.go.act)}"${Object.keys(x.go.data).map(k => ` data-${k}="${esc(x.go.data[k])}"`).join('')}`, 'small') : '';
  const acts = x.done ? '' : `${go}<button class="btn small quiet" data-act="td-auto" data-id="${id}" data-do="done">C’est fait</button><button class="btn small quiet" data-act="td-auto" data-id="${id}" data-do="later">Plus tard</button>`;
  return `<li class="home-todo-item home-todo-mark auto${x.done ? ' done' : ''}" data-td-auto="${id}"><span class="home-todo-ico">${ico(x.done ? 'check' : 'bell')}</span>
    <span class="home-todo-txt"><span class="home-todo-main" title="${esc(x.text)}">${x.done ? `<s>${esc(x.text)}</s>` : esc(x.text)}</span>
      ${x.done || x.sub ? `<span class="home-todo-sub">${esc(x.done || x.sub)}</span>` : ''}</span>
    <span class="home-todo-when${late ? ' late' : ''}">${late ? ico('warn') + ' ' : ''}${esc(when)}</span>
    <span class="home-todo-acts">${acts}</span></li>`;
}
function tdRow(x, t) {
  const id = esc(x.id), late = tdLate(x, t), when = tdWhen(x, t);
  const key = !x.key ? '' : iss(x.key) ? `<button class="link key" data-act="open" data-key="${esc(x.key)}">${esc(x.key)}</button>`
    : `<span class="key" title="Pas dans le backlog lu">${esc(x.key)}</span>`;
  const move = late ? `<button class="btn small" data-act="td-move" data-id="${id}" data-to="tomorrow">Demain</button><button class="btn small" data-act="td-move" data-id="${id}" data-to="week">Semaine prochaine</button>` : '';
  return `<li class="home-todo-item${x.done ? ' done' : ''}" data-td-id="${id}"><input type="checkbox" id="td-${id}" data-td-check="${id}"${x.done ? ' checked' : ''}>
    <span class="home-todo-txt" title="${esc(x.text)}"><label for="td-${id}">${x.done ? `<s>${esc(x.text)}</s>` : esc(x.text)}</label>${key}</span>
    <span class="home-todo-when${late ? ' late' : ''}">${late ? ico('warn') + ' ' : ''}${esc(when)}</span>
    <span class="home-todo-acts">${move}<button class="btn small quiet" data-act="td-del" data-id="${id}" title="Supprimer" aria-label="Supprimer la tâche « ${esc(x.text)} »">${ico('x')}</button></span></li>`;
}
function tdForm() {
  const d = tdDraft(), opt = (v, l) => `<option value="${v}"${d.due === v ? ' selected' : ''}>${l}</option>`;
  return `<div class="home-todo-form" id="home-todo-form" role="group" aria-label="Nouvelle tâche">
    <label class="sr-only" for="td-text">Nouvelle tâche</label><input class="f-input td-text" id="td-text" data-td="text" maxlength="300" value="${esc(d.text)}" placeholder="Nouvelle tâche, par exemple « Relancer l’équipe juridique »">
    <select class="f-input td-due" data-td="due" aria-label="Échéance">${opt('today', 'Aujourd’hui')}${opt('week', 'Cette semaine')}${opt('date', 'Date…')}${opt('none', 'Sans date')}</select>
    <input type="date" class="f-input td-date" id="td-date" data-td="date" aria-label="Date d’échéance" min="${todayS()}" value="${esc(d.date)}"${d.due === 'date' ? '' : ' hidden'}>
    <input class="f-input td-key" id="td-key" data-td="key" maxlength="40" aria-label="Ticket Jira (facultatif)" placeholder="Ticket (facultatif)" value="${esc(d.key)}">
    <button class="btn small primary" data-act="td-add">Ajouter</button><button class="btn small quiet" data-act="td-cancel">Annuler</button></div>`;
}
// Carte « À faire », dans le bandeau d'accueil (homeHello, accueil.js)
function todoHTML(r) {
  const t = todayS(), tasks = tdOpen(), from = addDays(t, -TODO_DONE_DAYS), au = tdAutos(t, r);
  // À faire : en retard et plus proches d'abord ; à échéance égale, les rappels avant les tâches
  const open = [...au.open.map(x => ({ auto: x, due: x.due })), ...tasks.map(x => ({ task: x, due: x.due }))]
    .map((e, n) => Object.assign(e, { n })).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (!a.auto - !b.auto) || a.n - b.n);
  const today = [...S.todo.items.filter(x => x.done === t).map(x => ({ task: x })), ...au.done.map(x => ({ auto: x }))], past = S.todo.items.filter(x => x.done && x.done < t && x.done >= from).sort((a, b) => b.done.localeCompare(a.done));
  const rows = [...open, ...today], shown = TD.all ? rows : rows.slice(0, TODO_SHOW), more = rows.length - TODO_SHOW;
  const n = open.length, line = e => e.auto ? tdAutoRow(e.auto, t) : tdRow(e.task, t);
  const list = rows.length ? `<ul class="home-todo-list">${shown.map(line).join('')}</ul>`
    : `<p class="home-todo-empty">Rien à faire pour l’instant : les rappels ${isKanban() ? 'de la revue de période' : 'du sprint'} et des releases apparaîtront ici.</p>`;
  const moreBtn = more > 0 ? `<button class="link" data-act="td-more" aria-expanded="${TD.all}">${TD.all ? 'Réduire la liste' : `+ ${more} autre${more > 1 ? 's' : ''}`}</button>` : '';
  const done = past.length ? `<details class="home-todo-done"${TD.doneOpen ? ' open' : ''}><summary data-act="td-done">${plural(past.length, 'tâche')} faite${past.length > 1 ? 's' : ''}</summary>
    <ul class="home-todo-list">${past.map(x => tdRow(x, t)).join('')}</ul></details>` : '';
  return `<section class="home-todo" id="home-todo" aria-labelledby="home-todo-h">
    <div class="home-todo-head"><h3 id="home-todo-h" tabindex="-1">À faire${n ? ` <span class="muted">(${n})</span>` : ''}</h3>
      <button class="btn small" data-act="td-open" aria-expanded="${TD.open}" aria-controls="home-todo-form">+ Ajouter une tâche</button></div>
    ${TD.open ? tdForm() : ''}${list}${moreBtn || done ? `<div class="home-todo-foot">${moreBtn}${done}</div>` : ''}</section>`;
}

/* ------------------------------- Actions ------------------------------- */
// Annonce pour les lecteurs d'écran (zone aria-live de prism.html)
function tdSay(msg) { const z = $('#todo-live'); if (!z) return; z.textContent = ''; setTimeout(() => { z.textContent = msg; }, 30); }
const tdFind = id => S.todo.items.find(x => x.id === id);
/* Cocher, reporter ou supprimer la tâche id : fn la modifie et rend l'annonce ; puis focus sur la ligne suivante (ou précédente,
   pour la dernière), sinon sur le titre de la liste */
function tdAct(id, fn) {
  const x = tdFind(id);
  if (!x) return;
  const li = $(`#home-todo [data-td-id="${CSS.escape(id)}"]`), sib = li && (li.nextElementSibling || li.previousElementSibling), next = sib && sib.dataset.tdId;
  const msg = fn(x);
  save(); render(); tdSay(msg);
  const el = next && $(`#home-todo [data-td-id="${CSS.escape(next)}"] input[type="checkbox"]`);
  (el || $('#home-todo-h')).focus();
}
function todoToggleForm() {
  TD.open = !TD.open; render();
  if (TD.open) $('#td-text').focus(); else $('[data-act="td-open"]').focus();
}
function todoCancel() { TD.open = false; TD.draft = null; render(); $('[data-act="td-open"]').focus(); }
function todoAdd() {
  const d = tdDraft(), t = todayS(), text = d.text.replace(/\s+/g, ' ').trim(), key = d.key.trim().toUpperCase();
  if (!text) { toast('Indiquez la tâche à faire', 'err'); return $('#td-text').focus(); }
  if (d.due === 'date' && (!isDate(d.date) || d.date < t)) { toast('Choisissez une date d’échéance, aujourd’hui ou plus tard', 'err'); return $('#td-date').focus(); }
  if (key && !TODO_KEY.test(key)) { toast('Ticket Jira : indiquez une clé comme PAY-12, ou laissez vide', 'err'); return $('#td-key').focus(); }
  const due = d.due === 'today' ? t : d.due === 'week' ? tdWeekEnd(t) : d.due === 'date' ? d.date : '';
  S.todo.items.push({ id: uid(), text: text.slice(0, 300), due, week: d.due === 'week', key, done: '', created: t });
  TD.draft = { text: '', due: d.due, date: d.date, key: '' };   // l'échéance choisie reste pour la tâche suivante
  save(); render(); tdSay(`Tâche ajoutée : ${text}`);
  $('#td-text').focus();
}
function todoCheck(id, on) { tdAct(id, x => { x.done = on ? todayS() : ''; return `${on ? 'Tâche faite' : 'Tâche rouverte'} : ${x.text}`; }); }
function todoMove(id, to) {
  tdAct(id, x => {
    const t = todayS();
    Object.assign(x, to === 'week' ? { due: tdWeekEnd(t, 1), week: true } : { due: addDays(t, 1), week: false });
    return `Tâche reportée ${to === 'week' ? 'à la semaine prochaine' : 'à demain'} : ${x.text}`;
  });
}
function todoDel(id) { tdAct(id, x => { S.todo.items = S.todo.items.filter(y => y !== x); return `Tâche supprimée : ${x.text}`; }); }
function todoMore() { TD.all = !TD.all; render(); $('[data-act="td-more"]')?.focus(); }
function todoDoneToggle() { TD.doneOpen = !TD.doneOpen; render(); $('[data-act="td-done"]')?.focus(); }
// « C'est fait » (cette occurrence seulement) ou « Plus tard » (masquée jusqu'à demain) sur un rappel
function todoAuto(id, what) {
  const t = todayS();
  if (!/^[\w-]+\|/.test(id)) return;
  S.todo.auto[id] = what === 'done' ? { done: t } : { until: addDays(t, 1) };
  save(); render(); tdSay(what === 'done' ? 'Rappel marqué fait' : 'Rappel reporté à demain');
  $('#home-todo-h').focus();
}
// « Préparer » d'une séance de refinement : ouvre l'onglet Refinement sur cette séance
// Fiche de cadrage ouverte sur une de ses parties (bilan « review », livraison « delivery »)
function todoDisc(id, part) { discOpen(id); discGo(part); }
function todoRef(id) { REF.sel = id; REF.cur = null; go('refinement'); }
