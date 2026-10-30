/* Prism — Liste « À faire » de l'Accueil : tâches personnelles du PO, dans le bandeau d'accueil, sous la date. */
'use strict';

/* =====================================================================
   S.todo (forme contrôlée par todoClean, stockage.js) : tâches saisies à la main, avec une échéance (aujourd'hui, cette
   semaine, une date ou sans date) et un ticket Jira facultatif. Une tâche non faite dont l'échéance est passée reste
   affichée « En retard », avec « Demain » et « Semaine prochaine » : ni report ni effacement automatiques. Une tâche
   faite reste barrée le jour même, puis passe dans « N tâches faites » (7 derniers jours) ; purgée après 30 jours.
   Personnelle : enregistrée sous « main », synchronisée entre postes et dans les sauvegardes ; jamais envoyée à Jira
   ni à l'IA.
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
  const k = d2n(x.due) - d2n(t);
  return k === 0 ? 'aujourd’hui' : k === 1 ? `demain · ${tdShort(x.due)}` : tdShort(x.due);
}
// Non faites : en retard et plus proches d'abord, sans date à la fin ; à échéance égale, dans l'ordre de saisie
function tdOpen() {
  const all = S.todo.items;
  return all.filter(x => !x.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || all.indexOf(a) - all.indexOf(b));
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
function todoHTML() {
  const t = todayS(), open = tdOpen(), from = addDays(t, -TODO_DONE_DAYS);
  const today = S.todo.items.filter(x => x.done === t), past = S.todo.items.filter(x => x.done && x.done < t && x.done >= from).sort((a, b) => b.done.localeCompare(a.done));
  const rows = [...open, ...today], shown = TD.all ? rows : rows.slice(0, TODO_SHOW), more = rows.length - TODO_SHOW;
  const n = open.length;
  const list = rows.length ? `<ul class="home-todo-list">${shown.map(x => tdRow(x, t)).join('')}</ul>`
    : '<p class="home-todo-empty">Rien à faire pour l’instant : les rappels du sprint et des releases apparaîtront ici.</p>';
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
