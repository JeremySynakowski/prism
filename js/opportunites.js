/* Prism — Onglet Opportunités (menu Discovery) : de l'objectif aux idées, en arbre. */
'use strict';

/* =====================================================================
   S.opp = { outcome: { text, metric }, nodes: [{ id, kind: 'opp' | 'idea', parent, text, interviews, fiches, order, created }] }
   (tableau plat, forme contrôlée au chargement par oppClean, stockage.js).
   Un seul objectif (le changement que le PO veut obtenir), des « problèmes à résoudre » (kind 'opp' : ce que la Discovery
   appelle des opportunités), un seul niveau de sous-problème (parent = un problème de premier niveau) et des idées sous un
   problème (kind 'idea'). Une idée sans problème (parent null) ne vient que de données abîmées : elle reste visible, « Sans problème ».
   `interviews`, `fiches` et `outcome.metric` sont dans le modèle mais pas encore dans l'interface.
   Le repli des branches est mémorisé dans le localStorage `opo-opp-open` ({ id: false } = replié), jamais dans S.
   Rien n'est envoyé à Jira ni à l'IA. Arbre ARIA (role="tree", treeitem, aria-level, aria-expanded), un seul élément dans
   l'ordre de tabulation à la fois (OPP_UI.cur).
   ===================================================================== */
const OPP_MAX = 200, OPP_TXT = 300, OPP_STORE = 'opo-opp-open';
// edit : { mode: 'outcome' | 'add' | 'rename', id, parent, kind, n } (n : numéro de la saisie, ignore un blur tardif) ; menu : id du menu ⋯ ouvert ; move : sous-menu « Déplacer sous »
const OPP_UI = { edit: null, menu: null, move: false, focus: null, cur: null, n: 0 };

const oppOf = id => S.opp.nodes.find(n => n.id === id) || null;
const oppSib = (parent, kind) => S.opp.nodes.filter(n => n.kind === kind && (n.parent || null) === (parent || null)).sort((a, b) => a.order - b.order);
// Enfants d'un problème : sous-problèmes d'abord, puis idées
const oppKids = id => id ? [...oppSib(id, 'opp'), ...oppSib(id, 'idea')] : [];
const oppTop = () => oppSib(null, 'opp');
const oppLevel = n => !n.parent ? 2 : 1 + oppLevel(oppOf(n.parent) || { parent: null });   // objectif = 1
const oppCount = k => S.opp.nodes.filter(n => n.kind === k).length;

function oppFoldMap() { try { const o = JSON.parse(localStorage.getItem(OPP_STORE)); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } }
const oppIsOpen = id => oppFoldMap()[id] !== false;
function oppFoldSet(id, open) { const o = oppFoldMap(); if (open) delete o[id]; else o[id] = false; try { localStorage.setItem(OPP_STORE, JSON.stringify(o)); } catch {} }

/* ---- Modifications (chacune : save() puis render() par l'appelant) ---- */
const oppText = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, OPP_TXT);
// Un problème se range au premier niveau ou sous un problème de premier niveau ; une idée sous un problème
function oppCanHold(parent, kind, self) {
  const p = parent ? oppOf(parent) : null;
  if (kind === 'idea') return !!p && p.kind === 'opp';
  return !p || (p.kind === 'opp' && !p.parent && !(self && p.id === self.id));
}
function oppAdd(parent, kind, text) {
  text = oppText(text); if (!text) return null;
  if (S.opp.nodes.length >= OPP_MAX) { toast(`L’arbre a atteint ses ${OPP_MAX} éléments : supprimez-en avant d’en ajouter.`, 'err'); return null; }
  if (!oppCanHold(parent, kind)) return null;
  const sib = oppSib(parent || null, kind);
  const n = { id: uid(), kind, parent: parent || null, text, interviews: [], fiches: [], order: sib.length ? sib[sib.length - 1].order + 1 : 0, created: Date.now() };
  S.opp.nodes.push(n); if (parent) oppFoldSet(parent, true);
  save(); return n;
}
function oppRename(id, text) {
  text = oppText(text); if (!text) return false;
  if (id === 'outcome') { if (S.opp.outcome.text !== text) { S.opp.outcome.text = text; save(); } return true; }
  const n = oppOf(id); if (!n) return false; if (n.text !== text) { n.text = text; save(); } return true; }
function oppStep(id, d) {
  const n = oppOf(id); if (!n) return false;
  const sib = oppSib(n.parent, n.kind), i = sib.indexOf(n), j = i + d;
  if (j < 0 || j >= sib.length) return false;
  sib.splice(i, 1); sib.splice(j, 0, n); sib.forEach((x, k) => { x.order = k; });
  save(); return true;
}
function oppMoveTo(id, parent) {
  const n = oppOf(id); parent = parent || null;
  if (!n || (n.parent || null) === parent || !oppCanHold(parent, n.kind, n)) return false;
  if (n.kind === 'opp' && parent && oppSib(n.id, 'opp').length) return false;   // un problème qui a des sous-problèmes reste au premier niveau
  const sib = oppSib(parent, n.kind); n.parent = parent; n.order = sib.length ? sib[sib.length - 1].order + 1 : 0;
  if (parent) oppFoldSet(parent, true);
  save(); return true;
}
async function oppDelete(id) {
  const n = oppOf(id); if (!n) return;
  const ni = oppSib(n.id, 'idea').length, ns = oppSib(n.id, 'opp').length;
  if (ni || ns) {
    const what = [ns ? plural(ns, 'sous-problème') : '', ni ? plural(ni, 'idée') : ''].filter(Boolean).join(' et ');
    toast(`« ${short(n.text, 50)} » a encore ${what} : déplacez-${ni + ns > 1 ? 'les' : 'le'} ou supprimez-${ni + ns > 1 ? 'les' : 'le'} d’abord, rien n’est supprimé.`, 'err'); return oppAfter(id);
  }
  if (!await confirmBox(`Supprimer ${n.kind === 'idea' ? 'l’idée' : n.parent ? 'le sous-problème' : 'le problème'} « ${n.text} » ?`)) return oppAfter(id);
  const sib = oppKids(n.parent), at = sib.indexOf(n), next = sib[at + 1] || sib[at - 1];
  S.opp.nodes = S.opp.nodes.filter(x => x !== n);
  OPP_UI.menu = null; OPP_UI.focus = next ? next.id : (n.parent || 'outcome'); OPP_UI.cur = OPP_UI.focus;
  save(); render();
}

/* ---- Saisie en place ---- */
function oppEdit(edit) { OPP_UI.edit = edit ? Object.assign({ n: ++OPP_UI.n }, edit) : null; OPP_UI.menu = null; OPP_UI.move = false; render(); }
// Valide la saisie de l'élément `el` ; `chain` : rouvre la saisie pour en ajouter un autre (Entrée), pas au blur
function oppCommit(el, chain) {
  const e = OPP_UI.edit, v = el.value; if (!e) return;
  if (e.mode === 'outcome') {
    const t = oppText(v);
    if (!t) { if (chain) toast('Écrivez l’objectif avant de valider.'); return; }
    const first = !S.opp.outcome.text && !S.opp.nodes.length;
    S.opp.outcome.text = t; save(); OPP_UI.edit = null; OPP_UI.focus = 'outcome'; OPP_UI.cur = 'outcome';
    if (first && chain) OPP_UI.edit = { mode: 'add', parent: null, kind: 'opp', n: ++OPP_UI.n };
    render(); return;
  }
  if (e.mode === 'rename') {
    OPP_UI.edit = null; oppRename(e.id, v); OPP_UI.focus = e.id; OPP_UI.cur = e.id; render(); return;
  }
  // Ajout
  const n = oppText(v) ? oppAdd(e.parent, e.kind, v) : null;
  if (n && chain) { OPP_UI.edit = { mode: 'add', parent: e.parent, kind: e.kind, n: ++OPP_UI.n }; OPP_UI.cur = n.id; }
  else { OPP_UI.edit = null; OPP_UI.focus = e.parent || 'outcome'; if (e.parent) OPP_UI.cur = e.parent; }
  render();
}
function oppCancel() {
  const e = OPP_UI.edit; if (!e) return;
  OPP_UI.edit = null; OPP_UI.focus = e.id || e.parent || 'outcome'; OPP_UI.cur = OPP_UI.focus; render();
}
// Perte de focus : le texte saisi est gardé (rien n'est perdu en silence) ; sans nouvelle vue si le focus va sur un bouton (son clic suit)
function oppBlur(e) {
  const el = e.target; if (!el.dataset || !el.dataset.oppIn || !OPP_UI.edit || +el.dataset.n !== OPP_UI.edit.n) return;
  const ed = OPP_UI.edit;
  if (ed.mode === 'outcome') return;   // l'invitation de départ reste ouverte : Entrée ou « Définir l’objectif » la valide
  if (!oppText(el.value)) { OPP_UI.edit = null; if (!e.relatedTarget) render(); return; }
  if (e.relatedTarget) {
    OPP_UI.edit = null;
    if (ed.mode === 'add') oppAdd(ed.parent, ed.kind, el.value); else oppRename(ed.id, el.value);
    return;
  }
  OPP_UI.focus = null; oppCommit(el, false);
}

/* ---- Rendu ---- */
const OPP_TIPS = { opp: 'Un problème à résoudre : un obstacle, un besoin non satisfait ou une douleur observée. En Discovery, on parle d’« opportunité ».', sub: 'Un sous-problème : une partie du problème au-dessus, plus précise.', idea: 'Une idée de solution, à vérifier par un test avant de la construire.' };
const oppKindLabel = n => n.kind === 'idea' ? 'Idée' : n.parent ? 'Sous-problème' : 'Problème';
const oppKindCls = n => n.kind === 'idea' ? 'idea' : n.parent ? 'sub' : 'opp';
function oppCountTxt(n) {
  const ns = oppSib(n.id, 'opp').length, ni = oppSib(n.id, 'idea').length;
  return [ns ? plural(ns, 'sous-problème') : '', ni ? plural(ni, 'idée') : ''].filter(Boolean).join(' · ');
}
const oppIn = (mode, ph, label, val = '') => `<span class="opp-edit"><input type="text" class="f-input opp-in" maxlength="${OPP_TXT}" data-opp-in="${mode}" data-n="${OPP_UI.edit.n}" value="${esc(val)}" placeholder="${esc(ph)}" aria-label="${esc(label)}" autocomplete="off"><span class="opp-hint muted">Entrée pour valider · Échap pour annuler</span></span>`;
function oppMenuHTML(n) {
  const id = esc(n.id), mi = (act, label, extra = '', cls = '') => `<button type="button" role="menuitem" class="opp-mi${cls}" tabindex="-1" data-act="${act}" data-id="${id}" ${extra}>${label}</button>`;
  if (OPP_UI.move) {
    const tops = oppTop().filter(p => p.id !== n.id && p.id !== n.parent);
    const list = [];
    if (n.kind === 'opp' && n.parent) list.push(mi('opp-moveto', 'Au premier niveau', 'data-to=""'));
    if (n.kind === 'idea') oppTop().forEach(p => [p, ...oppSib(p.id, 'opp')].filter(q => q.id !== n.parent).forEach(q => list.push(mi('opp-moveto', `${q.parent ? '↳ ' : ''}${esc(short(q.text, 60))}`, `data-to="${esc(q.id)}" title="${esc(q.text)}"`))));
    else if (!oppSib(n.id, 'opp').length) tops.forEach(p => list.push(mi('opp-moveto', `Sous « ${esc(short(p.text, 56))} »`, `data-to="${esc(p.id)}" title="${esc(p.text)}"`)));
    return `<div class="opp-menu" role="menu" aria-label="Déplacer sous…"><p class="opp-mt">Déplacer sous…</p>${list.join('') || `<p class="opp-mn muted">${n.kind === 'opp' && oppSib(n.id, 'opp').length ? 'Ce problème a des sous-problèmes : il reste au premier niveau.' : 'Aucun autre endroit possible.'}</p>`}${mi('opp-m-back', '‹ Retour')}</div>`;
  }
  const sib = oppSib(n.parent, n.kind), i = sib.indexOf(n);
  return `<div class="opp-menu" role="menu" aria-label="Actions sur « ${esc(short(n.text, 50))} »">
    ${mi('opp-m-rename', 'Renommer')}
    ${n.kind === 'opp' ? mi('opp-m-addidea', 'Ajouter une idée') : ''}${n.kind === 'opp' && !n.parent ? mi('opp-m-addsub', 'Ajouter un sous-problème') : ''}
    ${mi('opp-m-up', 'Monter', i <= 0 ? 'disabled' : '')}${mi('opp-m-down', 'Descendre', i >= sib.length - 1 ? 'disabled' : '')}${mi('opp-m-move', 'Déplacer sous…')}
    ${mi('opp-m-del', 'Supprimer', '', ' danger')}</div>`;
}
function oppNodeHTML(n) {
  const kids = oppKids(n.id), open = oppIsOpen(n.id), ed = OPP_UI.edit, tab0 = OPP_UI.cur === n.id ? 0 : -1, id = esc(n.id);
  const renaming = ed && ed.mode === 'rename' && ed.id === n.id, adding = ed && ed.mode === 'add' && ed.parent === n.id;
  const cls = oppKindCls(n), tip = OPP_TIPS[cls];
  const btn = (act, label, aria, extra = '') => `<button type="button" class="opp-b" tabindex="${tab0}" data-act="${act}" data-id="${id}" ${extra} aria-label="${esc(aria)}">${label}</button>`;
  const acts = n.kind === 'opp' ? `${btn('opp-add', '+ Idée', `Ajouter une idée sous « ${n.text} »`, 'data-kind="idea"')}${!n.parent ? btn('opp-add', '+ Sous-problème', `Ajouter un sous-problème sous « ${n.text} »`, 'data-kind="opp"') : ''}` : '';
  const menu = OPP_UI.menu === n.id;
  const row = `<div class="opp-row k-${cls}">
    ${kids.length ? `<button type="button" class="opp-tg" tabindex="${tab0}" data-act="opp-toggle" data-id="${id}" aria-label="${open ? 'Replier' : 'Déplier'} « ${esc(short(n.text, 50))} »" aria-hidden="false">${ico('caret')}</button>` : '<span class="opp-tg-sp"></span>'}
    <span class="opp-badge b-${cls}" title="${esc(tip)}">${oppKindLabel(n)}</span>
    ${renaming ? oppIn('rename', 'Texte', `Nouveau texte de « ${n.text} »`, n.text) : `<span class="opp-txt">${esc(n.text)}</span>`}
    ${!renaming && !n.parent && n.kind === 'idea' ? '<span class="opp-orph" title="Cette idée n’est rattachée à aucun problème : choisissez « Déplacer sous… » dans le menu ⋯.">Sans problème</span>' : ''}
    ${!renaming && kids.length ? `<span class="opp-n muted">${esc(oppCountTxt(n))}</span>` : ''}
    ${renaming ? '' : `<span class="opp-act">${acts}<span class="opp-menu-wrap">${btn('opp-menu', '⋯', `Actions sur « ${n.text} »`, `aria-haspopup="menu" aria-expanded="${menu}" title="Renommer, déplacer, supprimer…"`)}${menu ? oppMenuHTML(n) : ''}</span></span>`}
  </div>`;
  const group = (kids.length && open) || adding ? `<ul class="opp-group" role="group">${open ? kids.map(oppNodeHTML).join('') : ''}${adding ? oppAddHTML(n.id, ed.kind) : ''}</ul>` : '';
  return `<li class="opp-li k-${cls}" role="treeitem" aria-level="${oppLevel(n)}"${kids.length ? ` aria-expanded="${open}"` : ''} data-oid="${id}" tabindex="${tab0}" aria-label="${esc(oppKindLabel(n) + ' : ' + n.text)}">${row}${group}</li>`;
}
// Ligne de saisie d'un nouvel élément (au bout de son groupe)
function oppAddHTML(parent, kind) {
  const idea = kind === 'idea', sub = !idea && parent;
  const word = idea ? 'Idée' : sub ? 'Sous-problème' : 'Problème', c = idea ? 'idea' : sub ? 'sub' : 'opp';
  const ph = idea ? 'Décrivez l’idée de solution…' : sub ? 'Décrivez le sous-problème…' : 'Décrivez le problème à résoudre…';
  return `<li class="opp-li opp-new" role="none"><div class="opp-row k-${c}"><span class="opp-tg-sp"></span><span class="opp-badge b-${c}">${word}</span>${oppIn('add', ph, `Nouveau : ${word.toLowerCase()}`)}</div></li>`;
}
function oppGoalHTML() {
  const ed = OPP_UI.edit, o = S.opp.outcome, editing = ed && ed.mode === 'rename' && ed.id === 'outcome';
  return `<div class="opp-row opp-goal"><span class="opp-tg-sp"></span><span class="opp-badge b-goal">Objectif</span>
    ${editing ? oppIn('rename', 'Le changement que vous voulez obtenir', 'Objectif', o.text) : `<span class="opp-txt">${esc(o.text)}</span>
    <span class="opp-act"><button type="button" class="opp-b" tabindex="${OPP_UI.cur === 'outcome' ? 0 : -1}" data-act="opp-edit" data-id="outcome" aria-label="Modifier l’objectif">Modifier</button></span>`}</div>`;
}
function oppHeroHTML() {
  return `<section class="panel opp-hero">
    <div class="opp-hero-ico">${ico('idea')}</div>
    <h3>Commencez par votre objectif</h3>
    <p>Quel changement voulez-vous obtenir pour vos utilisateurs ou pour le produit ?<br><span class="muted">Par exemple : « Réduire de moitié les abandons de panier d’ici la fin du trimestre ».</span></p>
    <div class="opp-hero-in"><input type="text" class="f-input opp-in" maxlength="${OPP_TXT}" data-opp-in="outcome" data-n="${OPP_UI.edit.n}" placeholder="Le changement que vous voulez obtenir" aria-label="Objectif" autocomplete="off"><button type="button" class="btn primary" data-act="opp-goal">Définir l’objectif</button></div>
    <ol class="opp-steps" aria-label="Les étapes"><li><b>1</b> Votre objectif</li><li><b>2</b> Les problèmes à résoudre pour y arriver</li><li><b>3</b> Les idées, puis les tests</li></ol>
  </section>`;
}
function viewOpportunities() {
  const head = pageHead({ title: 'Opportunités', sub: 'De l’objectif aux tests : ce que vous voulez changer, les problèmes à résoudre pour y arriver, les idées, et comment vous les vérifiez.' });
  const o = S.opp.outcome;
  if (!o.text) { if (!OPP_UI.edit || OPP_UI.edit.mode !== 'outcome') OPP_UI.edit = { mode: 'outcome', n: ++OPP_UI.n }; return head + oppHeroHTML(); }
  if (OPP_UI.edit && OPP_UI.edit.mode === 'outcome') OPP_UI.edit = null;
  const ed = OPP_UI.edit, tops = oppTop(), orphans = oppSib(null, 'idea'), adding = ed && ed.mode === 'add' && !ed.parent;
  if (!OPP_UI.cur || (OPP_UI.cur !== 'outcome' && !oppOf(OPP_UI.cur))) OPP_UI.cur = 'outcome';
  const np = oppCount('opp'), ni = oppCount('idea');
  const bar = !S.opp.nodes.length ? '' : `<div class="opp-bar"><span class="muted">${np || ni ? `${plural(np, 'problème')} · ${plural(ni, 'idée')}` : ''}</span><span class="grow"></span>
    ${S.opp.nodes.length ? '<button type="button" class="btn small" data-act="opp-fold" data-v="0">Tout replier</button><button type="button" class="btn small" data-act="opp-fold" data-v="1">Tout déplier</button>' : ''}</div>`;
  const empty = !S.opp.nodes.length ? `<li class="opp-empty" role="none"><b>Quels problèmes vous empêchent d’atteindre cet objectif ?</b><span class="muted">Un obstacle, un besoin non satisfait, une douleur observée en entretien. Ajoutez-en un, vous pourrez en ajouter d’autres ensuite.</span></li>` : '';
  const group = `<ul class="opp-group" role="group">${empty}${tops.map(oppNodeHTML).join('')}${orphans.map(oppNodeHTML).join('')}${adding ? oppAddHTML(null, 'opp') : `<li class="opp-addli" role="none"><button type="button" class="opp-addbtn" data-act="opp-add" data-kind="opp">+ ${S.opp.nodes.length ? 'Ajouter un problème' : 'Ajouter un premier problème'}</button></li>`}</ul>`;
  const goal = `<li class="opp-li k-goal" role="treeitem" aria-level="1" aria-expanded="true" data-oid="outcome" tabindex="${OPP_UI.cur === 'outcome' ? 0 : -1}" aria-label="${esc('Objectif : ' + o.text)}">${oppGoalHTML()}${group}</li>`;
  return `${head}<section class="panel opp-panel">${bar}<ul class="opp-tree" role="tree" aria-label="De l’objectif aux idées">${goal}</ul>
    <p class="opp-keys muted">Au clavier : flèches haut et bas pour parcourir, flèches droite et gauche pour déplier et replier, Entrée pour renommer, Suppr pour supprimer, Alt + flèche haut ou bas pour déplacer, Maj + F10 pour le menu ⋯.</p></section>`;
}
function bindOpportunities(v) {
  const inp = $('[data-opp-in]', v);
  if (inp) { inp.focus(); inp.select(); inp.scrollIntoView({ block: 'nearest' }); }
  else if (OPP_UI.menu) { const m = $('.opp-mi:not([disabled])', v); if (m) m.focus(); }
  else if (OPP_UI.focus) { const li = $(`.opp-li[data-oid="${CSS.escape(OPP_UI.focus)}"]`, v); if (li) li.focus(); }
  OPP_UI.focus = null;
}

/* ---- Actions et clavier ---- */
function oppToggle(id) { oppFoldSet(id, !oppIsOpen(id)); OPP_UI.focus = id; OPP_UI.cur = id; render(); }
function oppFoldAll(open) { S.opp.nodes.forEach(n => { if (oppKids(n.id).length) oppFoldSet(n.id, open); }); render(); }
function oppMenuOpen(id, move) { OPP_UI.menu = id; OPP_UI.move = !!move; OPP_UI.cur = id; render(); }
function oppMenuClose(focus) { OPP_UI.menu = null; OPP_UI.move = false; if (focus && OPP_UI.cur) OPP_UI.focus = OPP_UI.cur; render(); }
function oppAfter(id) { OPP_UI.menu = null; OPP_UI.move = false; OPP_UI.focus = id; OPP_UI.cur = id; render(); }
function oppAddAt(parent, kind) { OPP_UI.cur = parent || OPP_UI.cur; oppEdit({ mode: 'add', parent: parent || null, kind }); }
function oppDo(act, id, to) {
  if (act === 'opp-m-rename' || act === 'opp-edit') return oppEdit({ mode: 'rename', id });
  if (act === 'opp-m-addidea') return oppAddAt(id, 'idea');
  if (act === 'opp-m-addsub') return oppAddAt(id, 'opp');
  if (act === 'opp-m-up' || act === 'opp-m-down') { oppStep(id, act === 'opp-m-up' ? -1 : 1); return oppAfter(id); }
  if (act === 'opp-m-move') return oppMenuOpen(id, true);
  if (act === 'opp-m-back') return oppMenuOpen(id, false);
  if (act === 'opp-moveto') { if (!oppMoveTo(id, to)) toast('Ce déplacement n’est pas possible.', 'err'); return oppAfter(id); }
  if (act === 'opp-m-del') { OPP_UI.menu = null; OPP_UI.move = false; return oppDelete(id); }
}
function oppRove(id) {
  $$('.opp-li[data-oid]').forEach(li => { li.tabIndex = -1; $$(':scope > .opp-row button', li).forEach(b => { b.tabIndex = -1; }); });
  const li = $(`.opp-li[data-oid="${CSS.escape(id)}"]`); if (!li) return;
  li.tabIndex = 0; $$(':scope > .opp-row button:not(.opp-mi)', li).forEach(b => { b.tabIndex = 0; }); OPP_UI.cur = id;
}
function oppFocusIn(e) { const li = e.target.closest && e.target.closest('.opp-li[data-oid]'); if (li && !e.target.closest('.opp-menu')) oppRove(li.dataset.oid); }
function oppClickAway(e) { if (OPP_UI.menu && !e.target.closest('.opp-menu, [data-act="opp-menu"]')) { OPP_UI.menu = null; OPP_UI.move = false; render(); } }
function oppKey(e) {
  if (tab !== 'opportunities' || e.defaultPrevented) return false;
  const t = e.target, k = e.key;
  if (t.dataset && t.dataset.oppIn) {
    if (k === 'Enter') { e.preventDefault(); oppCommit(t, true); return true; }
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); if (OPP_UI.edit && OPP_UI.edit.mode === 'outcome') { t.value = ''; return true; } oppCancel(); return true; }
    return false;
  }
  if (t.closest && t.closest('.opp-menu')) {
    const items = $$('.opp-mi:not([disabled])', t.closest('.opp-menu')), i = items.indexOf(t);
    if (k === 'Escape') { e.preventDefault(); oppMenuClose(true); return true; }
    if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); items[(i + (k === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); return true; }
    if (k === 'Tab') { oppMenuClose(true); return false; }
    return false;
  }
  if (!t.classList || !t.classList.contains('opp-li') || !t.dataset.oid) {
    if (k === 'Escape' && OPP_UI.menu) { e.preventDefault(); oppMenuClose(true); return true; }
    return false;
  }
  const id = t.dataset.oid, all = $$('.opp-li[data-oid]'), i = all.indexOf(t), n = id === 'outcome' ? null : oppOf(id), foc = x => { if (x) x.focus(); };
  const eat = () => { e.preventDefault(); return true; };
  if (k === 'ArrowDown' && !e.altKey) { eat(); return foc(all[i + 1]) || true; }
  if (k === 'ArrowUp' && !e.altKey) { eat(); return foc(all[i - 1]) || true; }
  if (k === 'Home') { eat(); return foc(all[0]) || true; }
  if (k === 'End') { eat(); return foc(all[all.length - 1]) || true; }
  if (k === 'ArrowRight' && n && oppKids(id).length) { eat(); if (!oppIsOpen(id)) oppToggle(id); else foc($('.opp-li[data-oid]', t.querySelector(':scope > .opp-group'))); return true; }
  if (k === 'ArrowLeft') {
    eat();
    if (n && oppKids(id).length && oppIsOpen(id)) oppToggle(id);
    else if (n) foc(t.parentElement.closest('.opp-li[data-oid]'));
    return true;
  }
  if (k === 'Enter' || k === 'F2') { eat(); oppEdit({ mode: 'rename', id }); return true; }
  if (n && k === 'Delete') { eat(); oppDelete(id); return true; }
  if (n && e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) { eat(); if (oppStep(id, k === 'ArrowUp' ? -1 : 1)) oppAfter(id); else toast(k === 'ArrowUp' ? 'Déjà en premier.' : 'Déjà en dernier.'); return true; }
  if (n && (k === 'ContextMenu' || (k === 'F10' && e.shiftKey))) { eat(); oppMenuOpen(id); return true; }
  return false;
}
