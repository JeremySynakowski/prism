/* Prism — Onglet Plan d'exploration (menu Discovery ; nom interne : opportunités) : de l'objectif aux idées, en arbre. */
'use strict';

/* =====================================================================
   S.opp = { plans: [{ id, outcome: { text, metric }, nodes: [{ id, kind: 'opp' | 'idea', parent, text, interviews, fiches, order, created }] }] }
   (nœuds en tableau plat, forme contrôlée au chargement par oppClean, stockage.js ; l'ancienne forme { outcome, nodes } devient le premier plan).
   Plusieurs plans, un par objectif, sans plafond ; le plan affiché est mémorisé hors de S (localStorage `opo-opp-cur`, OPP_UI.plan, oppPlan()) et
   toutes les fonctions de l'arbre travaillent sur ce plan (oppNodes) ; ce qui touche aux fiches et aux entretiens regarde tous les plans (oppAll) :
   une fiche ne vérifie qu'une idée, tous plans confondus. Supprimer un plan détache ses tests (les fiches restent).
   Un objectif par plan (le changement que le PO veut obtenir), des « problèmes à résoudre » (kind 'opp' : ce que la Discovery
   appelle des opportunités), un seul niveau de sous-problème (parent = un problème de premier niveau) et des idées sous un
   problème (kind 'idea'). Une idée sans problème (parent null) ne vient que de données abîmées : elle reste visible, « Sans problème ».
   `outcome.metric` : indicateur de Pilotage qui suit l'objectif (facultatif) : '' | id d'un indicateur calculé (MET_CALC) | `item:<id>` d'un indicateur
   saisi (S.metrics.items). Lecture seule sous l'objectif (oppMetricHTML, mêmes cartes que Pilotage : metCards / metItemCard, metSpark, metState) ;
   « Données insuffisantes » rendu tel quel ; indicateur supprimé ou archivé : « introuvable », la valeur reste en place (jamais effacée en silence,
   il revient s'il est restauré). Mesures collectives, aucun appel à Jira ni à l'IA ; « Voir dans Pilotage » = homeMetGo.
   `interviews` d'un problème ou sous-problème : identifiants d'entretiens (S.interviews) qui l'étayent, liés à la main (menu « Lier un entretien »).
   Seul le pseudonyme (itwName) est affiché, jamais un propos d'entretien ; un identifiant disparu est ignoré à l'affichage, supprimer un
   entretien le retire de l'arbre (oppForgetItw, appelée par itwDelete). « + Problème depuis un thème d'entretien » (oppFromTheme) ne reprend
   que le libellé du thème et lie ses entretiens, sans doublon (texte normalisé).
   Alertes : oppAlerts(n), calculées à chaque rendu, jamais stockées, jamais bloquantes ; un élément créé depuis moins de OPP_GRACE jours se tait.
   `fiches` d'une idée : identifiants de fiches Discovery (S.discovery), ses tests. Une fiche = une hypothèse = un test ; elle
   n'appartient qu'à une seule idée (oppClean garde la première). L'arbre ne copie rien de la fiche : titre et état sont lus à
   l'affichage (oppTestState, d'après expGroup / discHypOpen) ; un identifiant disparu est ignoré. Détacher ne supprime jamais la fiche,
   supprimer une idée détache ses fiches, supprimer une fiche Discovery retire son identifiant (oppForget, appelée par discDelete).
   Les fiches abandonnées ne sont pas proposées au rattachement ; une fiche déjà rattachée puis abandonnée reste visible, étiquetée.
   Le repli des branches est mémorisé dans le localStorage `opo-opp-open` ({ id: false } = replié), jamais dans S.
   Rien n'est envoyé à Jira ni à l'IA. Arbre ARIA (role="tree", treeitem, aria-level, aria-expanded), un seul élément dans
   l'ordre de tabulation à la fois (OPP_UI.cur).
   ===================================================================== */
const OPP_MAX = 200, OPP_TXT = 300, OPP_STORE = 'opo-opp-open', OPP_CUR = 'opo-opp-cur', OPP_SELECT = 6, OPP_GRACE = 7 * 864e5;   // un élément plus récent ne déclenche aucune alerte (arbre naissant)
// edit : { mode: 'outcome' | 'add' | 'rename', id, parent, kind, n } (n : numéro de la saisie, ignore un blur tardif) ; menu : id du menu ⋯ ouvert ; move : sous-menu « Déplacer sous »
// test : sous-menu du bouton « + Test » ('root' : nouvelle fiche ou fiche existante, 'pick' : liste des fiches non rattachées) ; 'itw' : menu « Lier un entretien » d'un problème
// attn : n'afficher que les éléments à points d'attention ; mfocus : entretien du menu à refocaliser après une case cochée ; menu '@themes' : menu « depuis un thème »
const OPP_UI = { plan: undefined, pfocus: null, edit: null, menu: null, move: false, test: null, focus: null, cur: null, n: 0, attn: false, mfocus: null };
// Lignes TEST : identifiant d'élément « fiche:<id de la fiche> » (data-oid, OPP_UI.cur, OPP_UI.menu)
const OPP_TEST = 'fiche:', oppTid = id => OPP_TEST + id, oppIsT = id => typeof id === 'string' && id.startsWith(OPP_TEST), oppTidOf = id => id.slice(OPP_TEST.length);

/* ---- Plans : le plan courant (mémorisé hors de S) et tous les nœuds ---- */
function oppCurId() {
  if (OPP_UI.plan === undefined) { try { OPP_UI.plan = localStorage.getItem(OPP_CUR) || ''; } catch { OPP_UI.plan = ''; } }
  return OPP_UI.plan;
}
const oppPlan = () => S.opp.plans.find(p => p.id === oppCurId()) || S.opp.plans[0];   // un plan inconnu (supprimé, autre poste) : le premier
const oppNodes = () => oppPlan().nodes;
const oppAll = () => S.opp.plans.flatMap(p => p.nodes);
const oppPlanOfNode = id => S.opp.plans.find(p => p.nodes.some(n => n.id === id)) || null;
const oppPlanLabel = p => p.outcome.text || 'Nouveau plan (objectif à définir)';
function oppPlanStore(id) { OPP_UI.plan = id; try { localStorage.setItem(OPP_CUR, id); } catch {} }
const oppOf = id => oppAll().find(n => n.id === id) || null;
const oppSibIn = (nodes, parent, kind) => nodes.filter(n => n.kind === kind && (n.parent || null) === (parent || null)).sort((a, b) => a.order - b.order);
const oppSib = (parent, kind) => oppSibIn(oppNodes(), parent, kind);
// Enfants d'un problème : sous-problèmes d'abord, puis idées
const oppKids = id => id ? [...oppSib(id, 'opp'), ...oppSib(id, 'idea')] : [];
const oppTop = () => oppSib(null, 'opp');
const oppLevel = n => !n.parent ? 2 : 1 + oppLevel(oppOf(n.parent) || { parent: null });   // objectif = 1
const oppCount = k => oppNodes().filter(n => n.kind === k).length;
const oppIdeaTotal = () => oppAll().filter(n => n.kind === 'idea').length;   // idées de tous les plans (rattachement d'une fiche)

/* ---- Fiches Discovery rattachées aux idées ---- */
const oppFicheOf = id => S.discovery.find(f => f && f.id === id) || null;
const oppFiches = n => n.kind === 'idea' ? n.fiches.map(oppFicheOf).filter(Boolean) : [];   // fiches qui existent encore (ids disparus ignorés)
const oppIdeaOfFiche = id => oppAll().find(n => n.kind === 'idea' && n.fiches.includes(id)) || null;
const oppFree = () => S.discovery.filter(f => f && f.status !== 'drop' && !oppIdeaOfFiche(f.id));   // fiches non rattachées, abandonnées exclues
const oppNKids = n => oppKids(n.id).length + oppFiches(n).length;
const oppTests = () => oppNodes().reduce((a, n) => a + oppFiches(n).length, 0);
const oppTitle = f => String(f.title || '').trim() || 'Sans titre';
// État d'un test, lu sur la fiche : À tester / En cours / Appris (+ verdict), d'après la première hypothèse non vide
function oppTestState(f) {
  if (f.status === 'drop') return { cls: 'drop', pills: [['s-drop', 'Abandonnée']], text: 'Abandonnée', hid: null };
  const hs = discHyps(f).filter(h => !discHypBlank(h));
  if (!hs.length) return { cls: 'blank', pills: [['s-blank', 'Test Card à écrire']], text: 'Test Card à écrire', hid: null };
  const h = hs.find(discHypOpen) || hs[0], g = expGroup(h);
  if (g === 'done') { const v = discLabel(DISC_VERDICTS, h.verdict); return { cls: 'done', pills: [['s-done', 'Appris'], ['v-' + h.verdict, v]], text: 'Appris, ' + v.toLowerCase(), hid: h.id }; }
  const l = g === 'run' ? 'En cours' : 'À tester';
  return { cls: g, pills: [['s-' + g, l]], text: l, hid: h.id };
}
const oppPills = st => st.pills.map(([c, l]) => `<span class="opp-st ${esc(c)}">${esc(l)}</span>`).join('');
// Options (une par idée, groupées par problème, de tous les plans) pour rattacher une fiche à une idée ; `cur` : idée sélectionnée ; avec plusieurs plans, le groupe porte le nom du plan
function oppIdeaOptions(cur) {
  const opt = n => `<option value="${esc(n.id)}"${n.id === cur ? ' selected' : ''}>${esc(short(n.text, 90))}</option>`;
  const grp = (label, ideas) => ideas.length ? `<optgroup label="${esc(short(label, 110))}">${ideas.map(opt).join('')}</optgroup>` : '';
  const many = S.opp.plans.length > 1;
  return S.opp.plans.map(pl => {
    const pre = many ? short(oppPlanLabel(pl), 40) + ' › ' : '', sib = (par, k) => oppSibIn(pl.nodes, par, k);
    return sib(null, 'opp').map(p => grp(pre + p.text, sib(p.id, 'idea')) + sib(p.id, 'opp').map(sp => grp(pre + p.text + ' › ' + sp.text, sib(sp.id, 'idea'))).join('')).join('') + grp(pre + 'Sans problème', sib(null, 'idea'));
  }).join('');
}
// Rattache la fiche à l'idée (la déplace si elle était ailleurs) ; ideaId vide : la détache (la fiche n'est jamais supprimée)
function oppAttach(fid, ideaId) {
  if (!oppFicheOf(fid)) return false;
  const to = ideaId ? oppOf(ideaId) : null;
  if (ideaId && (!to || to.kind !== 'idea')) return false;
  if (oppIdeaOfFiche(fid) === to) return false;
  oppAll().forEach(n => { n.fiches = n.fiches.filter(i => i !== fid); });
  if (to) { to.fiches.push(fid); oppFoldSet(to.id, true); }
  save(); return true;
}
// Une fiche Discovery supprimée disparaît de l'arbre
function oppForget(fid) { oppAll().forEach(n => { n.fiches = n.fiches.filter(i => i !== fid); }); }
// « Nouvelle fiche » depuis une idée : la fiche naît rattachée, puis s'ouvre (discNew)
function oppNewFiche(ideaId) {
  const n = oppOf(ideaId); if (!n || n.kind !== 'idea') return;
  OPP_UI.menu = null; OPP_UI.test = null; discNew(n.id);
}
function oppOpenFiche(fid) { const f = oppFicheOf(fid); if (f) discOpen(f.id, oppTestState(f).hid); }
function oppDetach(fid) {
  const f = oppFicheOf(fid), from = oppIdeaOfFiche(fid); if (!f || !from) return;
  oppAttach(fid, ''); OPP_UI.menu = null; OPP_UI.test = null; OPP_UI.focus = from.id; OPP_UI.cur = from.id;
  toast(`« ${short(oppTitle(f), 50)} » est détachée de l’idée ; elle reste dans vos fiches, sous « Fiches non rattachées ».`); render();
}
// Changement du choix d'idée (liste du bloc « non rattachées » ou de la fiche Discovery)
// Ouvre le plan d'exploration sur le test d'une fiche (dans le plan de son idée)
function oppShow(fid) {
  const n = oppIdeaOfFiche(fid); if (!n) return;
  oppReveal(n, oppTid(fid));
}
// Ouvre le plan d'exploration sur un élément : bascule sur son plan, déplie ses ancêtres (et lui-même), met le focus sur focusId (par défaut le nœud)
function oppReveal(n, focusId) {
  const pl = oppPlanOfNode(n.id); if (pl && pl !== oppPlan()) { oppPlanStore(pl.id); OPP_UI.edit = null; OPP_UI.attn = false; }
  for (let q = n; q; q = q.parent ? oppOf(q.parent) : null) oppFoldSet(q.id, true);
  OPP_UI.focus = focusId || n.id; OPP_UI.cur = focusId || n.id; go('opportunities');
}
function oppIdeaChange(el) {
  const fid = el.dataset.oppIdea, f = oppFicheOf(fid); if (!f) return;
  const ok = oppAttach(fid, el.value), idea = el.value ? oppOf(el.value) : null;
  if (tab === 'opportunities') { const pl = idea && oppPlanOfNode(idea.id); if (ok && pl && pl !== oppPlan()) toast(`Fiche rattachée à l’idée « ${short(idea.text, 50)} » du plan « ${short(oppPlanLabel(pl), 50)} ».`); if (ok && idea) { OPP_UI.focus = oppTid(fid); OPP_UI.cur = oppTid(fid); } return render(); }
  if (ok) toast(idea ? `Fiche rattachée à l’idée « ${short(idea.text, 50)} ».` : 'Fiche détachée de son idée.');
  discIdeaPaint(f);
}

function oppFoldMap() { try { const o = JSON.parse(localStorage.getItem(OPP_STORE)); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } }
const oppIsOpen = id => oppFoldMap()[id] !== false;
function oppFoldSet(id, open) { const o = oppFoldMap(); if (open) delete o[id]; else o[id] = false; try { localStorage.setItem(OPP_STORE, JSON.stringify(o)); } catch {} }

/* ---- Entretiens liés, thèmes et alertes ---- */
const OPP_THEMES = '@themes', OPP_METRIC = '@metric';
const oppItws = n => n.kind === 'opp' ? n.interviews.map(itwOf).filter(Boolean).sort((a, b) => itwName(a).localeCompare(itwName(b), 'fr', { numeric: true })) : [];   // entretiens liés qui existent encore
const oppOfItw = id => oppAll().filter(n => n.interviews.includes(id));
function oppItwSet(id, itwId, on) {
  const n = oppOf(id); if (!n || n.kind !== 'opp' || !itwOf(itwId) || n.interviews.includes(itwId) === on) return false;
  n.interviews = on ? n.interviews.concat(itwId) : n.interviews.filter(i => i !== itwId); save(); return true;
}
// Un entretien supprimé disparaît de l'arbre
function oppForgetItw(id) { oppAll().forEach(n => { n.interviews = n.interviews.filter(i => i !== id); }); }
// Alertes d'un élément : [{ id, text }], calculées (jamais stockées). Un élément de moins de OPP_GRACE jours ne déclenche rien.
function oppAlerts(n, now = Date.now()) {
  if (!n || (n.created && now - n.created < OPP_GRACE)) return [];
  const out = [];
  if (n.kind === 'opp') {
    if (!oppItws(n).length) out.push({ id: 'no-itw', text: 'Aucun entretien ne l’étaye' });
    if (oppSib(n.id, 'idea').length === 1) out.push({ id: 'one-idea', text: 'Une seule idée : en cherchez-vous d’autres ?' });
  } else if (n.kind === 'idea' && !oppFiches(n).some(f => oppTestState(f).cls === 'done')) out.push({ id: 'untested', text: 'Pas encore testée' });
  return out;
}
const oppAttention = () => oppNodes().reduce((a, n) => a + oppAlerts(n).length, 0);
const oppHas = n => oppAlerts(n).length > 0 || oppKids(n.id).some(oppHas);   // l'élément ou un de ses descendants a un point d'attention
// Crée un problème depuis un thème d'entretien : seul le libellé du thème est repris, avec les liens vers ses entretiens ; sans doublon
function oppFromTheme(tid) {
  OPP_UI.menu = null; OPP_UI.test = null;
  const t = itwThemes().find(y => y.id === tid); if (!t) return render();
  const label = oppText(t.label), key = itwNorm(label);
  let n = oppNodes().find(x => x.kind === 'opp' && itwNorm(x.text) === key), made = false;
  if (!n) { n = oppAdd(null, 'opp', label); if (!n) return render(); made = true; }
  const before = n.interviews.length;
  t.itws.forEach(x => { if (!n.interviews.includes(x.id)) n.interviews.push(x.id); });
  const added = n.interviews.length - before; if (added) save();
  for (let q = n.parent ? oppOf(n.parent) : null; q; q = q.parent ? oppOf(q.parent) : null) oppFoldSet(q.id, true);
  OPP_UI.attn = false; OPP_UI.focus = n.id; OPP_UI.cur = n.id;
  toast(made ? `Problème « ${short(n.text, 50)} » créé, ${plural(added, 'entretien')} lié${added > 1 ? 's' : ''}.`
    : `Ce problème existe déjà dans le plan d’exploration : ${added ? `${plural(added, 'entretien')} lié${added > 1 ? 's' : ''} en plus.` : 'ses entretiens y sont déjà liés.'}`, made || added ? 'ok' : undefined);
  render();
}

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
  if (oppNodes().length >= OPP_MAX) { toast(`Ce plan d’exploration a atteint ses ${OPP_MAX} éléments : supprimez-en avant d’en ajouter.`, 'err'); return null; }
  if (!oppCanHold(parent, kind)) return null;
  const sib = oppSib(parent || null, kind);
  const n = { id: uid(), kind, parent: parent || null, text, interviews: [], fiches: [], order: sib.length ? sib[sib.length - 1].order + 1 : 0, created: Date.now() };
  oppNodes().push(n); if (parent) oppFoldSet(parent, true);
  save(); return n;
}
function oppRename(id, text) {
  text = oppText(text); if (!text) return false;
  if (id === 'outcome') { const oc = oppPlan().outcome; if (oc.text !== text) { oc.text = text; save(); } return true; }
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
  const nf = oppFiches(n).length;
  if (!await confirmBox(`Supprimer ${n.kind === 'idea' ? 'l’idée' : n.parent ? 'le sous-problème' : 'le problème'} « ${n.text} » ?${nf ? `\n${nf > 1 ? `Ses ${nf} tests seront détachés` : 'Son test sera détaché'} : ${nf > 1 ? 'les fiches ne sont pas supprimées et retournent' : 'la fiche n’est pas supprimée et retourne'} dans les fiches non rattachées.` : ''}`)) return oppAfter(id);
  const sib = oppKids(n.parent), at = sib.indexOf(n), next = sib[at + 1] || sib[at - 1];
  oppPlan().nodes = oppNodes().filter(x => x !== n);
  OPP_UI.menu = null; OPP_UI.focus = next ? next.id : (n.parent || 'outcome'); OPP_UI.cur = OPP_UI.focus;
  save(); render();
}

/* ---- Saisie en place ---- */
function oppEdit(edit) { OPP_UI.edit = edit ? Object.assign({ n: ++OPP_UI.n }, edit) : null; OPP_UI.menu = null; OPP_UI.move = false; OPP_UI.test = null; render(); }
// Valide la saisie de l'élément `el` ; `chain` : rouvre la saisie pour en ajouter un autre (Entrée), pas au blur
function oppCommit(el, chain) {
  const e = OPP_UI.edit, v = el.value; if (!e) return;
  if (e.mode === 'outcome') {
    const t = oppText(v);
    if (!t) { if (chain) toast('Écrivez l’objectif avant de valider.'); return; }
    const first = !oppPlan().outcome.text && !oppNodes().length;
    oppPlan().outcome.text = t; save(); OPP_UI.edit = null; OPP_UI.focus = 'outcome'; OPP_UI.cur = 'outcome';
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
const OPP_TIPS = { test: 'Un test : la fiche de Discovery qui vérifie l’idée (une hypothèse, ce qu’on mesure, ce qu’on en apprend).', opp: 'Un problème à résoudre : un obstacle, un besoin non satisfait ou une douleur observée. En Discovery, on parle aussi d’« opportunité ».', sub: 'Un sous-problème : une partie du problème au-dessus, plus précise.', idea: 'Une idée de solution, à vérifier par un test avant de la construire.' };
const oppKindLabel = n => n.kind === 'idea' ? 'Idée' : n.parent ? 'Sous-problème' : 'Problème';
const oppKindCls = n => n.kind === 'idea' ? 'idea' : n.parent ? 'sub' : 'opp';
function oppCountTxt(n) {
  const ns = oppSib(n.id, 'opp').length, ni = oppSib(n.id, 'idea').length, nt = oppFiches(n).length;
  return [ns ? plural(ns, 'sous-problème') : '', ni ? plural(ni, 'idée') : '', nt ? plural(nt, 'test') : ''].filter(Boolean).join(' · ');
}
const oppIn = (mode, ph, label, val = '') => `<span class="opp-edit"><input type="text" class="f-input opp-in" maxlength="${OPP_TXT}" data-opp-in="${mode}" data-n="${OPP_UI.edit.n}" value="${esc(val)}" placeholder="${esc(ph)}" aria-label="${esc(label)}" autocomplete="off"><span class="opp-hint muted">Entrée pour valider · Échap pour annuler</span></span>`;
const oppMi = (id, act, label, extra = '', cls = '') => `<button type="button" role="menuitem" class="opp-mi${cls}" tabindex="-1" data-act="${act}" data-id="${esc(id)}" ${extra}>${label}</button>`;
// Menu du bouton « + Test » d'une idée : nouvelle fiche ou fiche existante (liste des fiches non rattachées)
function oppTestAddMenuHTML(n) {
  const mi = (act, label, extra = '', cls = '') => oppMi(n.id, act, label, extra, cls);
  if (OPP_UI.test === 'pick') {
    const free = oppFree();
    return `<div class="opp-menu" role="menu" aria-label="Rattacher une fiche existante"><p class="opp-mt">Rattacher une fiche…</p>
      ${free.map(f => oppMi(f.id, 'opp-attach', `${esc(short(oppTitle(f), 70))} <span class="opp-mi-st">${oppPills(oppTestState(f))}</span>`, `data-to="${esc(n.id)}" title="${esc(oppTitle(f))}"`)).join('') || '<p class="opp-mn muted">Toutes vos fiches sont déjà rattachées à une idée.</p>'}${mi('opp-test-back', '‹ Retour')}</div>`;
  }
  const nf = oppFree().length;
  return `<div class="opp-menu" role="menu" aria-label="Ajouter un test à « ${esc(short(n.text, 50))} »"><p class="opp-mt">Un test vérifie l’idée</p>
    ${mi('opp-newfiche', 'Nouvelle fiche')}${mi('opp-pickfiche', `Rattacher une fiche existante…${nf ? ` <span class="muted">(${nf})</span>` : ''}`)}</div>`;
}
// Menu ⋯ d'une ligne TEST
const oppTestMenuHTML = f => `<div class="opp-menu" role="menu" aria-label="Actions sur le test « ${esc(short(oppTitle(f), 50))} »">${oppMi(f.id, 'opp-open', 'Ouvrir la fiche')}${oppMi(f.id, 'opp-detach', 'Détacher de l’idée')}</div>`;
// Menu « Lier un entretien » : pseudonymes seulement, une case par entretien
function oppItwMenuHTML(n) {
  const list = itwSorted();
  return `<div class="opp-menu" role="menu" aria-label="Entretiens liés à « ${esc(short(n.text, 50))} »"><p class="opp-mt">Entretiens qui étayent ce problème</p>
    ${list.map(x => { const on = n.interviews.includes(x.id); return `<button type="button" role="menuitemcheckbox" aria-checked="${on}" class="opp-mi opp-mi-chk" tabindex="-1" data-act="opp-itw-tog" data-id="${esc(n.id)}" data-itw="${esc(x.id)}"><span class="opp-ck" aria-hidden="true">${on ? ico('check') : ''}</span>${esc(itwLabel(x))}</button>`; }).join('')
      || '<p class="opp-mn muted">Aucun entretien saisi pour l’instant.</p>'}
    ${list.length ? oppMi(n.id, 'opp-menu-close', 'Terminé') : oppMi(n.id, 'opp-itw-go', 'Aller aux entretiens')}</div>`;
}
// Menu « + Problème depuis un thème d'entretien »
function oppThemeMenuHTML() {
  const ts = itwThemes();
  return `<div class="opp-menu left" role="menu" aria-label="Thèmes d’entretien"><p class="opp-mt">Un thème devient un problème</p>
    ${ts.map(t => oppMi(t.id, 'opp-theme', `${esc(short(t.label, 70))} <span class="muted">· ${esc(plural(t.who.length, 'participant'))}</span>`, `title="${esc(t.label)}"`)).join('')}</div>`;
}
function oppMenuHTML(n) {
  if (OPP_UI.test === 'itw') return oppItwMenuHTML(n);
  if (OPP_UI.test) return oppTestAddMenuHTML(n);
  const id = esc(n.id), mi = (act, label, extra = '', cls = '') => oppMi(n.id, act, label, extra, cls);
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
// Deuxième ligne d'un élément : entretiens liés (problèmes) et points d'attention
function oppMetaHTML(n, tab0) {
  const al = oppAlerts(n); let h = '';
  if (n.kind === 'opp') {
    const its = oppItws(n), menu = OPP_UI.menu === n.id && OPP_UI.test === 'itw';
    h += `<span class="opp-meta-l">Entretiens</span>${its.map(x => `<button type="button" class="opp-chip" tabindex="${tab0}" data-act="opp-itw-off" data-id="${esc(n.id)}" data-itw="${esc(x.id)}" title="Retirer ${esc(itwName(x))} de ce problème" aria-label="${esc('Retirer ' + itwName(x) + ' de « ' + n.text + ' »')}">${esc(itwName(x))}<span aria-hidden="true">${ico('x')}</span></button>`).join('')}
      <span class="opp-menu-wrap"><button type="button" class="opp-b opp-lk" tabindex="${tab0}" data-act="opp-itw-open" data-id="${esc(n.id)}" aria-haspopup="menu" aria-expanded="${menu}" title="Choisir les entretiens qui étayent ce problème (pseudonymes seulement)" aria-label="${esc('Lier un entretien à « ' + n.text + ' »')}">+ Lier un entretien</button>${menu ? oppItwMenuHTML(n) : ''}</span>`;
  }
  h += al.map(a => `<span class="opp-alert" data-alert="${a.id}">${ico('warn')}${esc(a.text)}</span>`).join('');
  return h ? `<div class="opp-meta">${h}</div>` : '';
}
function oppNodeHTML(n) {
  const attn = oppAttnOn(), allKids = oppKids(n.id), nk = allKids.length + oppFiches(n).length, kids = attn ? allKids.filter(oppHas) : allKids, tests = attn ? [] : oppFiches(n), open = attn || oppIsOpen(n.id), ed = OPP_UI.edit, tab0 = OPP_UI.cur === n.id ? 0 : -1, id = esc(n.id);
  const renaming = ed && ed.mode === 'rename' && ed.id === n.id, adding = ed && ed.mode === 'add' && ed.parent === n.id;
  const cls = oppKindCls(n), tip = OPP_TIPS[cls];
  const btn = (act, label, aria, extra = '') => `<button type="button" class="opp-b" tabindex="${tab0}" data-act="${act}" data-id="${id}" ${extra} aria-label="${esc(aria)}">${label}</button>`;
  const menu = OPP_UI.menu === n.id, tmenu = menu && OPP_UI.test;
  const acts = n.kind === 'opp' ? `${btn('opp-add', '+ Idée', `Ajouter une idée sous « ${n.text} »`, 'data-kind="idea"')}${!n.parent ? btn('opp-add', '+ Sous-problème', `Ajouter un sous-problème sous « ${n.text} »`, 'data-kind="opp"') : ''}`
    : `<span class="opp-menu-wrap">${btn('opp-test', '+ Test', `Ajouter un test à l’idée « ${n.text} »`, `aria-haspopup="menu" aria-expanded="${!!tmenu}" title="Vérifier l’idée : nouvelle fiche ou fiche existante"`)}${tmenu ? oppMenuHTML(n) : ''}</span>`;
  const row = `<div class="opp-row k-${cls}">
    ${nk ? `<button type="button" class="opp-tg" tabindex="${tab0}" data-act="opp-toggle" data-id="${id}" aria-label="${open ? 'Replier' : 'Déplier'} « ${esc(short(n.text, 50))} »" aria-hidden="false">${ico('caret')}</button>` : '<span class="opp-tg-sp"></span>'}
    <span class="opp-badge b-${cls}" title="${esc(tip)}">${oppKindLabel(n)}</span>
    ${renaming ? oppIn('rename', 'Texte', `Nouveau texte de « ${n.text} »`, n.text) : `<span class="opp-txt">${esc(n.text)}</span>`}
    ${!renaming && !n.parent && n.kind === 'idea' ? '<span class="opp-orph" title="Cette idée n’est rattachée à aucun problème : choisissez « Déplacer sous… » dans le menu ⋯.">Sans problème</span>' : ''}
    ${!renaming && nk ? `<span class="opp-n muted">${esc(oppCountTxt(n))}</span>` : ''}
    ${renaming ? '' : `<span class="opp-act">${acts}<span class="opp-menu-wrap">${btn('opp-menu', '⋯', `Actions sur « ${n.text} »`, `aria-haspopup="menu" aria-expanded="${menu}" title="Renommer, déplacer, supprimer…"`)}${menu && !tmenu ? oppMenuHTML(n) : ''}</span></span>`}
  </div>${oppMetaHTML(n, tab0)}`;
  const group = (nk && open) || adding ? `<ul class="opp-group" role="group">${open ? kids.map(oppNodeHTML).join('') + tests.map(f => oppTestHTML(f, n)).join('') : ''}${adding ? oppAddHTML(n.id, ed.kind) : ''}</ul>` : '';
  return `<li class="opp-li k-${cls}" role="treeitem" aria-level="${oppLevel(n)}"${nk ? ` aria-expanded="${open}"` : ''} data-oid="${id}" tabindex="${tab0}" aria-label="${esc(oppKindLabel(n) + ' : ' + n.text)}">${row}${group}</li>`;
}
// Ligne TEST : une fiche Discovery rattachée à l'idée ; le clic ouvre la fiche sur sa Test Card (ou sa Learning Card si le verdict est rendu)
function oppTestHTML(f, idea) {
  const st = oppTestState(f), tid = oppTid(f.id), tab0 = OPP_UI.cur === tid ? 0 : -1, title = oppTitle(f), menu = OPP_UI.menu === tid;
  return `<li class="opp-li k-test" role="treeitem" aria-level="${oppLevel(idea) + 1}" data-oid="${esc(tid)}" tabindex="${tab0}" aria-label="${esc('Test : ' + title + ', ' + st.text)}"><div class="opp-row k-test">
    <span class="opp-tg-sp"></span><span class="opp-badge b-test" title="${esc(OPP_TIPS.test)}">Test</span>
    <button type="button" class="opp-txt opp-link" tabindex="${tab0}" data-act="opp-open" data-id="${esc(f.id)}" title="Ouvrir la fiche « ${esc(title)} »">${esc(title)}</button>${oppPills(st)}
    <span class="opp-act"><span class="opp-menu-wrap"><button type="button" class="opp-b" tabindex="${tab0}" data-act="opp-menu" data-id="${esc(tid)}" aria-haspopup="menu" aria-expanded="${menu}" aria-label="${esc('Actions sur le test « ' + title + ' »')}" title="Ouvrir la fiche, détacher de l’idée">⋯</button>${menu ? oppTestMenuHTML(f) : ''}</span></span>
  </div></li>`;
}
// Fiches de Discovery qui ne sont encore rattachées à aucune idée (migration en douceur : rien n'est modifié sur elles)
function oppFreeHTML() {
  const free = oppFree(); if (!free.length) return '';
  const ideas = oppIdeaTotal();
  return `<section class="panel opp-free" id="opp-free"><h3>Fiches non rattachées <span class="muted">(${free.length})</span></h3>
    <p class="muted">Ces fiches de Discovery ne vérifient encore aucune idée du plan d’exploration.${ideas ? ' Choisissez l’idée qu’elles testent.' : ' Ajoutez d’abord une idée au plan d’exploration pour pouvoir les rattacher.'}</p>
    <ul class="opp-free-list">${free.map(f => `<li class="opp-free-row"><button type="button" class="opp-txt opp-link" data-act="opp-open" data-id="${esc(f.id)}" title="Ouvrir la fiche">${esc(oppTitle(f))}</button>${oppPills(oppTestState(f))}
      ${ideas ? `<select class="f-input opp-sel" data-opp-idea="${esc(f.id)}" aria-label="${esc('Rattacher « ' + oppTitle(f) + ' » à une idée')}"><option value="" selected>Rattacher à une idée…</option>${oppIdeaOptions('')}</select>` : ''}</li>`).join('')}</ul></section>`;
}
// Ligne de saisie d'un nouvel élément (au bout de son groupe)
function oppAddHTML(parent, kind) {
  const idea = kind === 'idea', sub = !idea && parent;
  const word = idea ? 'Idée' : sub ? 'Sous-problème' : 'Problème', c = idea ? 'idea' : sub ? 'sub' : 'opp';
  const ph = idea ? 'Décrivez l’idée de solution…' : sub ? 'Décrivez le sous-problème…' : 'Décrivez le problème à résoudre…';
  return `<li class="opp-li opp-new" role="none"><div class="opp-row k-${c}"><span class="opp-tg-sp"></span><span class="opp-badge b-${c}">${word}</span>${oppIn('add', ph, `Nouveau : ${word.toLowerCase()}`)}</div></li>`;
}
// Bas de l'arbre : ajouter un problème, ou en créer un depuis un thème d'entretien (désactivé, avec explication, sans thème)
function oppAddRowHTML() {
  const ts = itwThemes(), menu = OPP_UI.menu === OPP_THEMES;
  return `<li class="opp-addli" role="none"><button type="button" class="opp-addbtn" data-act="opp-add" data-kind="opp">+ ${oppNodes().length ? 'Ajouter un problème' : 'Ajouter un premier problème'}</button>
    <span class="opp-menu-wrap"><button type="button" class="opp-addbtn opp-addtheme" data-act="opp-theme-open" aria-haspopup="menu" aria-expanded="${menu}"${ts.length ? '' : ' aria-disabled="true"'} title="${ts.length ? 'Créer un problème à partir d’un thème de vos entretiens (seul le libellé du thème est repris)' : 'Aucun thème d’entretien pour l’instant'}">+ Problème depuis un thème d’entretien</button>${menu && ts.length ? oppThemeMenuHTML() : ''}</span>
    ${ts.length ? '' : '<span class="opp-addhint muted">Aucun thème pour l’instant : classez les lignes de vos entretiens dans « Entretiens › Synthèse ».</span>'}</li>`;
}
function oppGoalHTML() {
  const ed = OPP_UI.edit, o = oppPlan().outcome, editing = ed && ed.mode === 'rename' && ed.id === 'outcome';
  return `<div class="opp-row opp-goal"><span class="opp-tg-sp"></span><span class="opp-badge b-goal">Objectif</span>
    ${editing ? oppIn('rename', 'Le changement que vous voulez obtenir', 'Objectif', o.text) : `<span class="opp-txt">${esc(o.text)}</span>
    <span class="opp-act"><button type="button" class="opp-b" tabindex="${OPP_UI.cur === 'outcome' ? 0 : -1}" data-act="opp-edit" data-id="outcome" aria-label="Modifier l’objectif">Modifier</button></span>`}</div>${editing ? '' : oppMetricHTML()}`;
}
// Indicateur de Pilotage de l'objectif : carte d'un indicateur calculé ou saisi non archivé, ou null (aucun, supprimé, archivé)
function oppMetCard(m) {
  if (!m) return null;
  if (m.startsWith('item:')) { const it = S.metrics.items.find(x => x.id === m.slice(5) && !x.archived); return it ? metItemCard(it) : null; }
  const d = MET_CALC.find(x => x.id === m);
  return d ? metCards(d.persp, true).find(c => c.id === m && c.kind !== 'manual') || null : null;
}
// Choix proposés, groupés par perspective (calculés, dans l'ordre de Pilotage) puis « Mes indicateurs » (saisis non archivés)
function oppMetGroups() {
  const g = MET_PERSP.map(([k, l]) => ({ label: l, items: metCalcOn().filter(m => m.persp === k).map(m => ['' + m.id, m.label]) }));
  g.push({ label: 'Mes indicateurs (saisis)', items: S.metrics.items.filter(x => !x.archived).map(x => ['item:' + x.id, x.name]) });
  return g.filter(x => x.items.length);
}
// Menu de choix (même mécanique que les autres menus du plan : flèches, Entrée, Échap) : « Aucun », puis les indicateurs par perspective
function oppMetMenuHTML(groups, cur, found) {
  const mi = (v, l) => oppMi(v, 'opp-met-set', esc(l) + (v && v === cur ? ' <span class="muted">· actuel</span>' : ''), v === cur ? 'aria-current="true"' : '');
  return `<div class="opp-menu left" role="menu" aria-label="Indicateur de Pilotage de l’objectif">${mi('', 'Aucun')}
    ${cur && !found ? mi(cur, 'Indicateur introuvable') : ''}${groups.map(x => `<p class="opp-mn" role="presentation">${esc(x.label)}</p>${x.items.map(([v, l]) => mi(v, l)).join('')}`).join('')}</div>`;
}
function oppMetCardHTML(c) {
  const st = c.setting, op = c.dir === 'up' ? '≥' : '≤', fmt = v => c.kind === 'manual' ? metFmtVal(v, c.item.unit) : metFr(v) + metUnit(c);
  const none = c.kind === 'manual' ? 'Aucun relevé' : 'Données insuffisantes';
  const sub = c.res ? c.res.sub : (c.why || (c.kind === 'manual' ? 'Saisissez un premier relevé dans Pilotage.' : metNoneTxt()));
  const target = st.target !== null || st.threshold !== null ? `<span class="muted">${st.target !== null ? `Cible ${op} ${esc(fmt(st.target))}` : ''}${st.target !== null && st.threshold !== null ? ' · ' : ''}${st.threshold !== null ? `seuil ${esc(fmt(st.threshold))}` : ''}</span>` : '';
  return `<div class="opp-mcard ${c.state}"><span class="opp-mname">${esc(c.label)}${c.state ? ` <span class="met-chip ${c.state}">${MET_STATE[c.state]}</span>` : ''}</span>
    ${c.res ? `<span class="opp-mv">${esc(c.res.value)}</span>${metSpark(c.res.series)}` : `<span class="opp-mv none muted">${none}</span>`}
    <span class="opp-msub muted">${esc(sub)}</span>${target}</div>`;
}
// Sous l'objectif : lien facultatif vers un indicateur de Pilotage (lecture seule, rien n'est calculé ni stocké ici)
function oppMetricHTML() {
  const cur = oppPlan().outcome.metric, groups = oppMetGroups(), c = oppMetCard(cur), t0 = OPP_UI.cur === 'outcome' ? 0 : -1, open = OPP_UI.menu === OPP_METRIC;
  const b = (act, txt, extra = '') => `<button type="button" class="opp-b" tabindex="${t0}" data-act="${act}"${extra}>${txt}</button>`;
  const pick = (txt, cls) => `<span class="opp-menu-wrap"><button type="button" class="${cls}" tabindex="${t0}" data-act="opp-met-pick" aria-haspopup="menu" aria-expanded="${open}">${txt}</button>${open ? oppMetMenuHTML(groups, cur, !!c) : ''}</span>`;
  let h;
  if (cur && c) h = `<span class="opp-meta-l">Indicateur suivi</span>${oppMetCardHTML(c)}<span class="opp-mbtns">${b('opp-met-go', 'Voir dans Pilotage')}${pick('Changer', 'opp-b')}${b('opp-met-off', 'Délier')}</span>`;
  else if (cur) h = `<span class="opp-meta-l">Indicateur suivi</span><span class="opp-mgone">${ico('warn')} Indicateur introuvable : supprimé ou archivé dans Pilotage. Il reste lié et réapparaîtra s’il est restauré.</span><span class="opp-mbtns">${pick('Changer', 'opp-b')}${b('opp-met-off', 'Délier')}</span>`;
  else if (!groups.length) h = `<span class="opp-meta-l">Indicateur de Pilotage</span><span class="muted">Aucun indicateur disponible pour l’instant : créez-en un dans Pilotage, puis revenez le lier à votre objectif.</span><span class="opp-mbtns">${b('opp-met-go', 'Ouvrir Pilotage')}</span>`;
  else h = `${pick('+ Suivre avec un indicateur de Pilotage', 'opp-addbtn')}<span class="muted">facultatif : voir l’objectif évoluer au même endroit que vos autres mesures</span>`;
  return `<div class="opp-meta opp-metric">${h}</div>`;
}
// Lier ou délier : '' = aucun ; une valeur abîmée est ramenée à une chaîne de 80 caractères au plus (comme oppClean)
function oppMetSet(v) {
  v = typeof v === 'string' ? v.trim().slice(0, 80) : '';
  OPP_UI.menu = null; OPP_UI.focus = 'outcome'; OPP_UI.cur = 'outcome';
  const oc = oppPlan().outcome, was = oc.metric;
  if (was !== v) { oc.metric = v; save(); toast(v ? 'Indicateur lié à l’objectif' : 'Indicateur délié de l’objectif'); }
  render();
}
function oppMetPick() { if (OPP_UI.menu === OPP_METRIC) return oppMenuClose(true); OPP_UI.menu = OPP_METRIC; OPP_UI.move = false; OPP_UI.test = null; OPP_UI.cur = 'outcome'; render(); }
function oppMetGo() { const c = oppMetCard(oppPlan().outcome.metric); homeMetGo(c ? c.persp : 'syn'); }
function oppHeroHTML(pa = '') {
  return `<section class="panel opp-hero"${pa}>
    <div class="opp-hero-ico">${ico('idea')}</div>
    <h3>Commencez par votre objectif</h3>
    <p>Quel changement voulez-vous obtenir pour vos utilisateurs ou pour le produit ?<br><span class="muted">Par exemple : « Réduire de moitié les abandons de panier d’ici la fin du trimestre ».</span></p>
    <div class="opp-hero-in"><input type="text" class="f-input opp-in" maxlength="${OPP_TXT}" data-opp-in="outcome" data-n="${OPP_UI.edit.n}" placeholder="Le changement que vous voulez obtenir" aria-label="Objectif" autocomplete="off"><button type="button" class="btn primary" data-act="opp-goal">Définir l’objectif</button></div>
    <ol class="opp-steps" aria-label="Les étapes"><li><b>1</b> Votre objectif</li><li><b>2</b> Les problèmes à résoudre pour y arriver</li><li><b>3</b> Les idées, puis les tests</li></ol>
  </section>`;
}
/* ---- Aide « Comment ça marche ? » de l'onglet (fenêtre à sommaire helpModal, discovery.js), contenu statique ---- */
const OPP_HELP_BTN = '<button class="btn small disc-help-btn" data-act="opp-help" title="Un parcours complet : objectif, problèmes, entretiens, idées, tests, points d’attention">Comment ça marche ?</button>';
const OPP_HELP = () => [
  ['why', 'À quoi ça sert', `<p>Relier ce que vous voulez changer aux problèmes à résoudre, aux idées de solution et aux tests qui les vérifient. Le plan montre d’un coup d’œil <b>où vous avez des preuves</b> et <b>où vous avancez à l’intuition</b>.</p>
    <p>Il se lit de haut en bas : <b>Objectif</b> → <b>Problèmes</b> (et sous-problèmes) → <b>Idées</b> → <b>Tests</b>.</p>`],
  ['goal', '1. Poser l’objectif', `<p>Écrivez <b>un seul</b> changement visé par plan, côté utilisateur ou métier : « Réduire les abandons de panier ». Entrée ou « Définir l’objectif » valide ; vous pourrez le renommer ensuite.</p>
    <p>Plusieurs objectifs à explorer ? « + Nouveau plan » en crée un autre, avec ses propres problèmes, idées et tests. Le nom d’un plan est son objectif ; changez de plan par ses onglets (flèches gauche et droite au clavier), sans limite de nombre. Votre dernier plan consulté s’ouvre au retour.</p>
    <p>Facultatif : « + Suivre avec un indicateur de Pilotage » affiche sous l’objectif la valeur, la tendance et la cible d’une mesure, pour savoir si le changement se produit.</p>`],
  ['problems', '2. Lister les problèmes', `<p>Un problème est un obstacle, un besoin non satisfait ou une douleur observée qui empêche d’atteindre l’objectif. Ajoutez-les avec « + Problème ». Un problème peut avoir <b>un niveau</b> de sous-problèmes, plus précis.</p>
    <p class="disc-help-tip">Formulez le problème, pas la solution : « Les clients ne retrouvent pas leur panier » plutôt que « Ajouter un bouton Panier ».</p>`],
  ['evidence', '3. Étayer par les entretiens', `<p>Sur un problème, « + Lier un entretien » rattache les entretiens qui l’étayent (pseudonyme et date seulement, jamais un propos). Retirez un lien d’un clic sur sa puce.</p>
    <p>Si vous avez classé vos entretiens par thème (Entretiens › Synthèse), « + Problème depuis un thème d’entretien » en crée un d’un coup, déjà relié.</p>`],
  ['ideas', '4. Imaginer des idées', `<p>Sous chaque problème, ajoutez des idées de solution. Cherchez-en <b>plusieurs</b> : une seule idée est un signal que vous n’avez peut-être pas assez exploré.</p>`],
  ['tests', '5. Tester avant de construire', `<p>Sous chaque idée, « + Test » : <b>Nouvelle fiche</b> (une fiche Discovery naît rattachée à l’idée et s’ouvre sur sa Test Card) ou <b>Rattacher une fiche existante</b>.</p>
    <p>Chaque ligne TEST affiche l’état de la fiche : À tester, En cours, Appris et verdict. Un clic l’ouvre. Une fiche ne vérifie qu’une idée. La détacher ne la supprime jamais.</p>`],
  ['attention', '6. Suivre les points d’attention', `<p>Le compteur « n points d’attention » signale, sans jamais bloquer : un problème sans entretien, un problème qui n’a qu’une idée, une idée sans test terminé. Cliquez dessus pour ne voir que ce qui est concerné.</p>
    <p>Un élément créé depuis moins de 7 jours ne signale rien : l’arbre a le temps de naître.</p>`],
  ['thread', '7. Suivre le fil rouge', `<p>« Fil rouge », à côté de « Plan », déroule le même plan <b>de l’objectif à la mesure</b> : pour chaque test, la fiche, le ticket Jira, le découpage, la release, le bilan après livraison et l’impact. Chaque élément s’ouvre dans l’onglet concerné.</p>
    <p>Ce qui manque est dit simplement (« pas de ticket Jira », « pas de bilan »), sans rien bloquer : c’est un état des lieux, pas un reproche.</p>`],
  ['tips', 'Au quotidien', `<dl class="disc-help-dl"><dt>Saisir, renommer</dt><dd>Saisie en place : Entrée valide, Échap annule.</dd>
    <dt>Réorganiser</dt><dd>Menu ⋯ : renommer, monter, descendre, déplacer sous…, supprimer (après confirmation).</dd>
    <dt>Au clavier</dt><dd>Flèches pour parcourir et déplier, Entrée ou F2 pour renommer, Suppr, Alt + flèches pour déplacer, Maj + F10 pour le menu.</dd>
    <dt>Plusieurs plans</dt><dd>Les onglets en haut de page : un plan par objectif. « Supprimer ce plan » demande confirmation ; ses tests sont détachés, jamais les fiches.</dd>
    <dt>Fiches non rattachées</dt><dd>En bas du plan : les fiches Discovery encore libres, à ranger sous une idée de n’importe quel plan. Une fiche ne vérifie qu’une idée, tous plans confondus.</dd></dl>
    <p>Le plan reste dans ce navigateur (sauvegardes et synchronisation entre postes comprises). Rien n’est envoyé à Jira ni à l’IA.</p>`],
];
function oppHelp(start) { helpModal('opp-help', 'Plan d’exploration : comment ça marche', OPP_HELP(), start, [{ label: 'Fermer' }]); }
/* ---- Plans : sélecteur, création, suppression ---- */
// Onglets (liste de choix au-delà de OPP_SELECT plans) ; rien à choisir avec un seul plan (son objectif est affiché dessous), et rien du tout tant qu'il est sans objectif
function oppPlansHTML() {
  const pl = S.opp.plans, cur = oppPlan();
  if (pl.length === 1 && !cur.outcome.text) return '';
  const lab = p => short(oppPlanLabel(p), 48);
  const pick = pl.length === 1 ? ''
    : pl.length > OPP_SELECT
    ? `<label class="f opp-plan-lab" for="opp-plan-sel">Plan</label><select class="f-input opp-plan-sel" id="opp-plan-sel" data-opp-plan>${pl.map(p => `<option value="${esc(p.id)}"${p === cur ? ' selected' : ''}>${esc(lab(p))}</option>`).join('')}</select>`
    : `<div class="opp-ptabs" role="tablist" aria-label="Plans d’exploration">${pl.map(p => `<button type="button" role="tab" class="opp-ptab" id="opp-ptab-${esc(p.id)}" aria-selected="${p === cur}" aria-controls="opp-pview" tabindex="${p === cur ? 0 : -1}" data-act="opp-plan-sel" data-id="${esc(p.id)}" data-plan-tab="${esc(p.id)}" title="${esc(oppPlanLabel(p))}">${esc(lab(p))}</button>`).join('')}</div>`;
  return `<div class="opp-plans">${pick}<button type="button" class="btn small" data-act="opp-plan-new" title="Un autre objectif, avec ses problèmes, ses idées et ses tests">+ Nouveau plan</button><span class="grow"></span>
    <button type="button" class="btn small danger" data-act="opp-plan-del" title="Supprimer ce plan : ses tests sont détachés, les fiches ne sont jamais supprimées">Supprimer ce plan</button></div>`;
}
function oppPlanSel(id, focus) {
  if (!S.opp.plans.some(p => p.id === id)) return;
  oppPlanStore(id); OPP_UI.edit = null; OPP_UI.menu = null; OPP_UI.move = false; OPP_UI.test = null; OPP_UI.attn = false; OPP_UI.cur = null; OPP_UI.focus = null; OPP_UI.pfocus = focus ? id : null;
  render();
}
function oppPlanNew() { const p = { id: uid(), outcome: { text: '', metric: '' }, nodes: [] }; S.opp.plans.push(p); save(); oppPlanSel(p.id); }
async function oppPlanDel() {
  const p = oppPlan(), np = p.nodes.filter(n => n.kind === 'opp').length, ni = p.nodes.filter(n => n.kind === 'idea').length, nt = p.nodes.reduce((a, n) => a + oppFiches(n).length, 0);
  const has = np || ni;
  if (!await confirmBox(`Supprimer le plan « ${oppPlanLabel(p)} » ?${has ? `\nSes ${[np ? plural(np, 'problème') : '', ni ? plural(ni, 'idée') : ''].filter(Boolean).join(' et ')} seront supprimés.` : ''}${nt ? `\n${nt > 1 ? `Ses ${nt} tests seront détachés` : 'Son test sera détaché'} : ${nt > 1 ? 'les fiches ne sont pas supprimées et retournent' : 'la fiche n’est pas supprimée et retourne'} dans les fiches non rattachées.` : ''}`)) return;
  const i = S.opp.plans.indexOf(p); S.opp.plans = S.opp.plans.filter(x => x !== p);
  if (!S.opp.plans.length) S.opp.plans.push({ id: uid(), outcome: { text: '', metric: '' }, nodes: [] });
  OPP_UI.attn = false; save(); oppPlanSel(S.opp.plans[Math.min(i, S.opp.plans.length - 1)].id, true);
  toast(`Plan « ${short(oppPlanLabel(p), 50)} » supprimé.`);
}
function viewOpportunities() {
  const head = pageHead({ title: 'Plan d’exploration', help: OPP_HELP_BTN, extra: oppPlansHTML(), sub: 'De l’objectif aux tests : ce que vous voulez changer, les problèmes à résoudre pour y arriver, les idées, et comment vous les vérifiez.' });
  const o = oppPlan().outcome, nn = oppNodes().length, many = S.opp.plans.length > 1;
  const pa = many ? ` id="opp-pview" role="tabpanel" aria-labelledby="opp-ptab-${esc(oppPlan().id)}"` : '';
  if (!o.text) { if (!OPP_UI.edit || OPP_UI.edit.mode !== 'outcome') OPP_UI.edit = { mode: 'outcome', n: ++OPP_UI.n }; return head + oppHeroHTML(pa); }
  if (OPP_UI.edit && OPP_UI.edit.mode === 'outcome') OPP_UI.edit = null;
  if (oppViewGet() === 'thread') return head + frSegHTML() + frHTML(pa) + discWaitingHTML('opp-disc-wait');
  const ed = OPP_UI.edit, tops = oppTop(), orphans = oppSib(null, 'idea'), adding = ed && ed.mode === 'add' && !ed.parent;
  if (!OPP_UI.cur || (OPP_UI.cur !== 'outcome' && !oppOf(OPP_UI.cur) && !(oppIsT(OPP_UI.cur) && oppFicheOf(oppTidOf(OPP_UI.cur)) && oppIdeaOfFiche(oppTidOf(OPP_UI.cur))))) OPP_UI.cur = 'outcome';
  const np = oppCount('opp'), ni = oppCount('idea'), nt = oppTests(), na = oppAttention();
  if (!na) OPP_UI.attn = false;
  const on = oppAttnOn(), shown = list => on ? list.filter(oppHas) : list;
  const attnBtn = na ? `<button type="button" class="opp-attn${on ? ' on' : ''}" data-act="opp-attn" aria-pressed="${on}" title="${on ? 'Revenir à tout le plan d’exploration' : 'Ne montrer que ce qui demande votre attention'}">${ico('warn')}${na} point${na > 1 ? 's' : ''} d’attention${on ? ' · tout afficher' : ''}</button>` : '';
  const bar = !nn ? '' : `<div class="opp-bar"><span class="muted">${np || ni ? `${plural(np, 'problème')} · ${plural(ni, 'idée')} · ${plural(nt, 'test')}` : ''}</span>${attnBtn}<span class="grow"></span>
    ${nn ? '<button type="button" class="btn small" data-act="opp-fold" data-v="0">Tout replier</button><button type="button" class="btn small" data-act="opp-fold" data-v="1">Tout déplier</button>' : ''}</div>`;
  const empty = !nn ? `<li class="opp-empty" role="none"><b>Quels problèmes vous empêchent d’atteindre cet objectif ?</b><span class="muted">Un obstacle, un besoin non satisfait, une douleur observée en entretien. Ajoutez-en un, vous pourrez en ajouter d’autres ensuite.</span></li>` : '';
  const group = `<ul class="opp-group" role="group">${empty}${shown(tops).map(oppNodeHTML).join('')}${shown(orphans).map(oppNodeHTML).join('')}${adding ? oppAddHTML(null, 'opp') : oppAddRowHTML()}</ul>`;
  const goal = `<li class="opp-li k-goal" role="treeitem" aria-level="1" aria-expanded="true" data-oid="outcome" tabindex="${OPP_UI.cur === 'outcome' ? 0 : -1}" aria-label="${esc('Objectif : ' + o.text)}">${oppGoalHTML()}${group}</li>`;
  return `${head}${frSegHTML()}<section class="panel opp-panel"${pa}>${bar}<ul class="opp-tree" role="tree" aria-label="De l’objectif aux idées">${goal}</ul>
    <p class="opp-keys muted">Au clavier : flèches haut et bas pour parcourir, flèches droite et gauche pour déplier et replier, Entrée pour renommer (sur un test : pour ouvrir sa fiche), Suppr pour supprimer (sur un test : pour le détacher), Alt + flèche haut ou bas pour déplacer, Maj + F10 pour le menu ⋯.</p></section>${oppFreeHTML()}${discWaitingHTML('opp-disc-wait')}`;
}
function bindOpportunities(v) {
  const inp = $('[data-opp-in]', v), pf = OPP_UI.pfocus && ($(`[data-plan-tab="${CSS.escape(OPP_UI.pfocus)}"]`, v) || $('#opp-plan-sel', v));
  OPP_UI.pfocus = null;
  if (oppViewGet() === 'thread') { if (pf) pf.focus(); else frBind(v); return; }
  if (OPP_UI.vfocus) frBind(v);
  else if (pf) pf.focus();
  else if (inp) { inp.focus(); inp.select(); inp.scrollIntoView({ block: 'nearest' }); }
  else if (OPP_UI.menu) { const m = (OPP_UI.mfocus && $(`.opp-mi[data-itw="${CSS.escape(OPP_UI.mfocus)}"]`, v)) || $('.opp-mi[aria-current]', v) || $('.opp-mi:not([disabled])', v); if (m) m.focus(); OPP_UI.mfocus = null; }
  else if (OPP_UI.focus) { const li = $(`.opp-li[data-oid="${CSS.escape(OPP_UI.focus)}"]`, v); if (li) li.focus(); }
  OPP_UI.focus = null;
}

/* ---- Actions et clavier ---- */
const oppAttnOn = () => OPP_UI.attn && oppAttention() > 0;
function oppToggle(id) { oppFoldSet(id, !oppIsOpen(id)); OPP_UI.focus = id; OPP_UI.cur = id; render(); }
function oppFoldAll(open) { oppNodes().forEach(n => { if (oppNKids(n)) oppFoldSet(n.id, open); }); render(); }
function oppMenuOpen(id, move) { OPP_UI.menu = id; OPP_UI.move = !!move; OPP_UI.test = null; OPP_UI.cur = id; render(); }
function oppMenuClose(focus) { OPP_UI.menu = null; OPP_UI.move = false; OPP_UI.test = null; if (focus && OPP_UI.cur) OPP_UI.focus = OPP_UI.cur; render(); }
function oppAfter(id) { OPP_UI.menu = null; OPP_UI.move = false; OPP_UI.test = null; OPP_UI.focus = id; OPP_UI.cur = id; render(); }
function oppAddAt(parent, kind) { OPP_UI.cur = parent || OPP_UI.cur; oppEdit({ mode: 'add', parent: parent || null, kind }); }
// « + Test » : ouvre (ou ferme) le petit menu de l'idée
function oppTestMenu(id) { if (OPP_UI.menu === id && OPP_UI.test) return oppMenuClose(true); OPP_UI.menu = id; OPP_UI.move = false; OPP_UI.test = 'root'; OPP_UI.cur = id; render(); }
function oppItwOpen(id) { if (OPP_UI.menu === id && OPP_UI.test === 'itw') return oppMenuClose(true); OPP_UI.menu = id; OPP_UI.move = false; OPP_UI.test = 'itw'; OPP_UI.cur = id; render(); }
function oppItwTog(id, itwId) {
  const n = oppOf(id); if (!n) return;
  oppItwSet(id, itwId, !n.interviews.includes(itwId)); OPP_UI.mfocus = itwId; render();
}
function oppItwOff(id, itwId) { if (oppItwSet(id, itwId, false)) { OPP_UI.focus = id; OPP_UI.cur = id; render(); } }
function oppThemeOpen() {
  if (!itwThemes().length) return toast('Aucun thème d’entretien pour l’instant : classez d’abord les lignes de vos entretiens par thème (Entretiens › Synthèse).');
  if (OPP_UI.menu === OPP_THEMES) return oppMenuClose(true);
  OPP_UI.menu = OPP_THEMES; OPP_UI.move = false; OPP_UI.test = null; render();
}
function oppAttnToggle() { OPP_UI.attn = !OPP_UI.attn; render(); }
function oppDo(act, id, to) {
  if (act === 'opp-newfiche') return oppNewFiche(id);
  if (act === 'opp-pickfiche') { OPP_UI.test = 'pick'; return render(); }
  if (act === 'opp-test-back') { OPP_UI.test = 'root'; return render(); }
  if (act === 'opp-attach') { const f = oppFicheOf(id); if (!f || !oppAttach(id, to)) { toast('Ce rattachement n’est pas possible.', 'err'); return oppAfter(to); } OPP_UI.menu = null; OPP_UI.test = null; OPP_UI.focus = oppTid(id); OPP_UI.cur = oppTid(id); return render(); }
  if (act === 'opp-m-rename' || act === 'opp-edit') return oppEdit({ mode: 'rename', id });
  if (act === 'opp-m-addidea') return oppAddAt(id, 'idea');
  if (act === 'opp-m-addsub') return oppAddAt(id, 'opp');
  if (act === 'opp-m-up' || act === 'opp-m-down') { oppStep(id, act === 'opp-m-up' ? -1 : 1); return oppAfter(id); }
  if (act === 'opp-m-move') return oppMenuOpen(id, true);
  if (act === 'opp-m-back') return oppMenuOpen(id, false);
  if (act === 'opp-moveto') { if (!oppMoveTo(id, to)) toast('Ce déplacement n’est pas possible.', 'err'); return oppAfter(id); }
  if (act === 'opp-m-del') { OPP_UI.menu = null; OPP_UI.move = false; OPP_UI.test = null; return oppDelete(id); }
}
function oppRove(id) {
  $$('.opp-li[data-oid]').forEach(li => { li.tabIndex = -1; $$(':scope > .opp-row button, :scope > .opp-meta button', li).forEach(b => { b.tabIndex = -1; }); });
  const li = $(`.opp-li[data-oid="${CSS.escape(id)}"]`); if (!li) return;
  li.tabIndex = 0; $$(':scope > .opp-row button:not(.opp-mi), :scope > .opp-meta button:not(.opp-mi)', li).forEach(b => { b.tabIndex = 0; }); OPP_UI.cur = id;
}
function oppFocusIn(e) { const li = e.target.closest && e.target.closest('.opp-li[data-oid]'); if (li && !e.target.closest('.opp-menu')) oppRove(li.dataset.oid); }
function oppClickAway(e) { if (OPP_UI.menu && !e.target.closest('.opp-menu, [data-act="opp-menu"], [data-act="opp-test"], [data-act="opp-itw-open"], [data-act="opp-theme-open"], [data-act="opp-met-pick"]')) { OPP_UI.menu = null; OPP_UI.move = false; OPP_UI.test = null; render(); } }
function oppKey(e) {
  if (tab !== 'opportunities' || e.defaultPrevented) return false;
  const t = e.target, k = e.key;
  if (t.dataset && t.dataset.oppIn) {
    if (k === 'Enter') { e.preventDefault(); oppCommit(t, true); return true; }
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); if (OPP_UI.edit && OPP_UI.edit.mode === 'outcome') { t.value = ''; return true; } oppCancel(); return true; }
    return false;
  }
  if (t.dataset && t.dataset.planTab) {   // onglets des plans : flèches gauche et droite, Début, Fin (le plan s'affiche aussitôt)
    const ids = S.opp.plans.map(p => p.id), i = ids.indexOf(t.dataset.planTab), n = ids.length;
    const j = k === 'ArrowRight' ? (i + 1) % n : k === 'ArrowLeft' ? (i - 1 + n) % n : k === 'Home' ? 0 : k === 'End' ? n - 1 : -1;
    if (j < 0) return false;
    e.preventDefault(); oppPlanSel(ids[j], true); return true;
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
  if (k === 'ArrowRight' && n && oppNKids(n)) { eat(); if (!oppIsOpen(id)) oppToggle(id); else foc($('.opp-li[data-oid]', t.querySelector(':scope > .opp-group'))); return true; }
  if (k === 'ArrowLeft') {
    eat();
    if (n && oppNKids(n) && oppIsOpen(id)) oppToggle(id);
    else if (n || oppIsT(id)) foc(t.parentElement.closest('.opp-li[data-oid]'));
    return true;
  }
  if (oppIsT(id)) {
    const fid = oppTidOf(id);
    if (k === 'Enter' || k === 'F2') { eat(); oppOpenFiche(fid); return true; }
    if (k === 'Delete') { eat(); oppDetach(fid); return true; }
    if (k === 'ContextMenu' || (k === 'F10' && e.shiftKey)) { eat(); oppMenuOpen(id); return true; }
    return false;
  }
  if (k === 'Enter' || k === 'F2') { eat(); oppEdit({ mode: 'rename', id }); return true; }
  if (n && k === 'Delete') { eat(); oppDelete(id); return true; }
  if (n && e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) { eat(); if (oppStep(id, k === 'ArrowUp' ? -1 : 1)) oppAfter(id); else toast(k === 'ArrowUp' ? 'Déjà en premier.' : 'Déjà en dernier.'); return true; }
  if (n && (k === 'ContextMenu' || (k === 'F10' && e.shiftKey))) { eat(); oppMenuOpen(id); return true; }
  return false;
}
