/* Prism — Onglet Story map : activités, étapes, stories et releases. */
'use strict';

/* ----------------------------- Story map ----------------------------- */
/* Niveaux : 2 (activités → stories) ou 3 (activités → étapes → stories), au choix (levels ; null = automatique).
   Étapes : un niveau intermédiaire de Jira (Feature…), ou, s'il n'y en a pas, des étapes propres à Prism
   (S.smSteps[clé de l'activité] = [{ id, name }], étape d'une story dans L(clé).step) : rien n'est écrit dans Jira. */
function smLevels() {
  const sm = S.settings.storymap, tp = typesPresent();
  const maxL = Math.max(0, ...tp.map(t => t.level));
  let act = sm.act, step = sm.step;
  if (!act) act = tp.filter(t => t.level === maxL && maxL >= 1).map(t => t.name);
  if (!step) step = maxL >= 2 ? tp.filter(t => t.level === maxL - 1).map(t => t.name) : [];
  const jiraSteps = step.filter(t => !act.includes(t)).length > 0;
  const levels = sm.levels === 2 || sm.levels === 3 ? sm.levels : jiraSteps ? 3 : 2;
  return { act, step: levels === 3 ? step : [], stepTypes: step, maxL, levels, local: levels === 3 && !jiraSteps };
}
const smSteps = k => (S.smSteps && S.smSteps[k]) || [];
/* Releases livrées (date de livraison saisie : relClosed) : elles sortent de la grille de travail et ne se modifient plus
   depuis la story map. Leurs stories (posées dans leur tranche, ou sans tranche sous une Epic / Feature qui y est
   rattachée) ne sont plus à placer : un bandeau replié « MVP · livrée le … », coché, les résume, en lecture seule. Effacer
   la date de livraison rouvre la release et la remet dans la grille. Les données (S.slices, L(clé).slice) ne changent pas. */
const SM_LOCKED = 'release livrée : plus modifiable depuis la story map (effacez sa date de livraison pour la rouvrir)';
const smSliceId = k => { const s = LV(k).slice; return s && relById(s) ? s : ''; };
// Release livrée d'une story pour la story map : sa tranche, sinon (sans tranche) la release de son Epic / Feature ; '' sinon
function smDoneRel(k) {
  const s = smSliceId(k), r = s ? { id: s } : relModel().of.get(k);
  return r && relClosed(relById(r.id)) ? r.id : '';
}
// Raison du refus de poser la story k dans la tranche id ('' : À découper), ou ''
function smMoveBlock(k, id) {
  const from = smDoneRel(k), to = id && relById(id);
  if (from) return `${k} est dans ${relById(from).name}, ${SM_LOCKED}`;
  if (to && relClosed(to)) return `${to.name} : ${SM_LOCKED}`;
  return '';
}
// Change la tranche d'une story (glisser-déposer, détail du ticket) ; refusé vers ou depuis une release livrée
function smSetSlice(k, id) {
  const no = smMoveBlock(k, id);
  if (no) { toast(no, 'err'); return false; }
  L(k).slice = id && relById(id) ? id : null;
  return true;
}
function smModel() {
  const sm = S.settings.storymap, { act, step, levels, local } = smLevels(), ch = children();
  const isAct = i => act.includes(i.type), isStep = i => step.includes(i.type) && !isAct(i);
  // Avec des étapes Jira : stories = enfants directs ; sinon toutes les stories sous l'activité (niveaux intermédiaires traversés)
  const viaJira = step.length > 0;
  const isStory = viaJira ? i => !i.subtask && !isAct(i) && !isStep(i) : i => !i.subtask && i.level <= 0 && !isAct(i);
  const vis = i => sm.showDone || i.cat !== 'done';
  let acts = ordered().filter(isAct);
  if (sm.filter) acts = acts.filter(a => a.key === sm.filter);
  const cols = [], heads = [], placed = new Set();
  acts.forEach(a => {
    const span = [];
    if (viaJira) {
      const kids = ch[a.key] || [], steps = kids.filter(isStep), direct = kids.filter(isStory);
      steps.forEach(s => { const st = (ch[s.key] || []).filter(isStory); st.forEach(x => placed.add(x.key)); span.push({ act: a, step: s, all: st }); });
      direct.forEach(x => placed.add(x.key));
      if (direct.length || !steps.length) span.push({ act: a, step: null, all: direct });
    } else {
      const all = leaves(a.key).filter(isStory); all.forEach(x => placed.add(x.key));
      if (local) {
        const ls = smSteps(a.key), ids = new Set(ls.map(x => x.id)), stepOf = x => ids.has(LV(x.key).step) ? LV(x.key).step : '';
        ls.forEach(x => span.push({ act: a, lstep: x, all: all.filter(s => stepOf(s) === x.id) }));
        const rest = all.filter(s => !stepOf(s));
        if (rest.length || !ls.length) span.push({ act: a, lstep: null, all: rest });
      } else span.push({ act: a, step: null, all });
    }
    heads.push({ a, n: span.length }); cols.push(...span);
  });
  if (!sm.filter) {
    const orphans = ordered().filter(i => isStory(i) && !placed.has(i.key) && !(i.parent && iss(i.parent) && isStory(iss(i.parent))));
    if (orphans.length) { heads.push({ a: null, n: 1 }); cols.push({ act: null, step: null, all: orphans, orphan: true }); }
  }
  // Stories d'une release livrée : hors de la grille, résumées par release (done), terminées affichées ou non ;
  // groupées sous leur Feature (sinon leur Epic), lien cliquable
  const doneOf = new Map(cols.flatMap(c => c.all.map(s => [s.key, smDoneRel(s.key)])));
  cols.forEach(c => { c.stories = c.all.filter(s => vis(s) && !doneOf.get(s.key)); });
  const done = S.slices.filter(relClosed).map(r => ({ r, stories: cols.flatMap(c => c.all.filter(s => doneOf.get(s.key) === r.id).map(s => ({ s, act: c.step || c.act }))) }));
  // Epic / Feature terminée (relItemDone) : sa colonne sort de la grille ; elle est résumée dans la ligne de sa release (fin)
  const fin = smFinished(cols, doneOf);
  const kept = cols.filter(c => !c.fin);
  const heads2 = heads.map(h => ({ a: h.a, n: kept.filter(c => c.act === h.a && (h.a || c.orphan)).length })).filter(h => h.n);
  const lanes = [...S.slices.filter(s => !relClosed(s)).map(s => ({ id: s.id, name: s.name })), { id: '', name: 'À découper (backlog)' }];
  return { cols: kept, heads: heads2, lanes, done, fin, sliceOf: smSliceId, act, step, levels, local };
}
/* Epics / Features terminées : la colonne d'une Feature terminée (en 3 niveaux Jira), sinon de l'Epic terminée (2 niveaux,
   étapes Prism, stories directes) sort de la grille. Elle est rangée dans la ligne de sa release : celle qui lui est rattachée
   (ou à son Epic), sinon celle où sont posées la plupart de ses stories, sinon « sans release ». Une release livrée garde son
   propre bandeau (smDoneRel). Renvoie [{ r (release, null : sans release), items: [{ it, stories }] }] dans l'ordre des releases. */
function smFinished(cols, doneOf) {
  const by = new Map();
  cols.forEach(c => {
    const it = c.step ? (relItemDone(c.step) ? c.step : null) : c.act && relItemDone(c.act) ? c.act : null;
    if (!it) return;
    c.fin = true;
    const stories = c.all.filter(s => !doneOf.get(s.key));
    if (!stories.length && c.all.length) return;   // toutes dans une release livrée : déjà dans son bandeau
    const r = smFinRel(it, stories);
    if (r && relClosed(relById(r))) return;
    const g = by.get(r) || by.set(r, new Map()).get(r);
    const x = g.get(it.key) || g.set(it.key, { it, stories: [] }).get(it.key);
    x.stories.push(...stories);
  });
  return [...S.slices.map(s => s.id), ''].filter(id => by.has(id)).map(id => ({ r: id ? relById(id) : null, items: [...by.get(id).values()] }));
}
function smFinRel(it, stories) {
  const r = relModel().of.get(it.key); if (r && relById(r.id)) return r.id;
  const n = new Map(); stories.forEach(s => { const id = smSliceId(s.key); if (id) n.set(id, (n.get(id) || 0) + 1); });
  return [...n].sort((a, b) => b[1] - a[1]).map(x => x[0])[0] || '';
}
// Releases pliées dans la grille : réglage de l'affichage (S.settings.storymap.folded, identifiants de release, '' = backlog)
const smFoldList = () => { const f = S.settings.storymap.folded; return Array.isArray(f) ? f.filter(x => typeof x === 'string') : []; };
const smFolded = id => smFoldList().includes(id);
function smToggleFold(id) {
  const f = smFoldList().filter(x => x === '' || relById(x));
  S.settings.storymap.folded = f.includes(id) ? f.filter(x => x !== id) : [...f, id];
}
function smHTML(m, interactive) {
  const simple = S.settings.storymap.simple;
  const sp = k => num((iss(k) || {}).sp);
  let h = '<table class="sm"><thead><tr>';
  m.heads.forEach(({ a, n }) => {
    const p = a && progress(a.key);
    h += `<th colspan="${n}"><div class="sm-act">${a ? `<div class="t">${interactive ? `<button class="link" data-act="open" data-key="${esc(a.key)}">${esc(a.summary)}</button>` : esc(a.summary)}</div>
      <div class="m"><span>${simple ? '' : esc(a.key)}</span><span>${p && !simple ? `${p.done}/${p.total} terminées` : ''}</span></div>${p && !simple ? `<div class="prog" style="margin-top:4px"><i style="width:${p.pct}%"></i></div>` : ''}${interactive && m.local ? `<button class="btn small" style="margin-top:6px" data-act="sm-steps" data-key="${esc(a.key)}" title="Créer, renommer ou ordonner les étapes de cette activité (propres à Prism)">Étapes…</button>` : ''}`
      : '<div class="t">Stories non rattachées</div><div class="m">sans epic ni feature</div>'}</div></th>`;
  });
  h += '</tr><tr>';
  m.cols.forEach(c => {
    h += `<th>${c.step ? `<div class="sm-step"><div class="t">${interactive ? `<button class="link" data-act="open" data-key="${esc(c.step.key)}">${esc(c.step.summary)}</button>` : esc(c.step.summary)}</div><div class="m"><span>${simple ? '' : esc(c.step.key)}</span><span>${simple ? '' : esc(c.step.status)}</span></div></div>`
      : c.lstep ? `<div class="sm-step"><div class="t">${esc(c.lstep.name)}</div>${simple ? '' : '<div class="m"><span>étape Prism</span></div>'}</div>`
      : `<div class="sm-step none">${c.orphan ? '—' : m.local ? 'Sans étape' : m.step.length ? 'Sans feature' : 'Stories'}</div>`}</th>`;
  });
  h += '</tr></thead>';
  m.lanes.forEach(lane => {
    const all = m.cols.flatMap(c => c.stories.filter(s => m.sliceOf(s.key) === lane.id));
    const pts = all.reduce((a, s) => a + (sp(s.key) || 0), 0);
    // Release pliée (écran seulement : l'export et l'impression montrent tout) : son en-tête reste, ses cartes sont masquées
    const fold = interactive && smFolded(lane.id);
    const name = interactive ? `<button class="link sm-fold" data-act="sm-fold" data-fold="${esc(lane.id)}" aria-expanded="${!fold}" title="${fold ? 'Déplier' : 'Plier'} la release">${ico('caret')}<span class="lane-name">${esc(lane.name)}</span></button>` : `<span class="lane-name">${esc(lane.name)}</span>`;
    h += `<tbody class="sm-lane${all.length ? '' : ' sm-lane-empty'}${fold ? ' sm-lane-folded' : ''}"><tr><td class="lane-h" colspan="${m.cols.length}">${name}<span class="lane-meta">${plural(all.length, 'story', 'stories')}${pts ? ` · ${sprPt(pts)}` : ''}${fold ? ' · pliée' : !all.length && interactive ? ' · glissez des stories ici' : ''}</span></td></tr>`;
    if (fold) { h += '</tbody>'; return; }
    h += '<tr>';
    m.cols.forEach((c, ci) => {
      const cards = c.stories.filter(s => m.sliceOf(s.key) === lane.id).map(s => {
        const w = wsjf(s.key);
        return `<div class="scard ${s.cat === 'done' ? 'done' : ''}" ${interactive ? `draggable="true" data-story="${esc(s.key)}" data-ci="${ci}"` : ''}>
          <div>${interactive ? `<button class="link" data-act="open" data-key="${esc(s.key)}" style="font-weight:400">${esc(s.summary)}</button>` : esc(s.summary)}</div>
          <div class="m"><span>${simple ? '' : `<span class="key">${esc(s.key)}</span>`}</span><span>${stBadge(s)}</span>${!simple && (sp(s.key) || w !== null) ? `<span>${sp(s.key) ? sprPt(sp(s.key)) : ''}${w !== null ? ' · W ' + fr1(w) : ''}</span>` : ''}</div></div>`;
      }).join('');
      h += `<td class="cell" ${interactive ? `data-cell="${ci}" data-lane="${esc(lane.id)}" data-akey="${esc(c.act ? c.act.key : '')}"${m.local && c.act ? ` data-lstep="${esc(c.lstep ? c.lstep.id : '')}"` : ''}` : ''}>${cards}</td>`;
    });
    h += '</tr></tbody>';
  });
  return h + '</table>';
}
/* ---- Aide « Comment ça marche ? » de l'onglet (fenêtre à sommaire helpModal, discovery.js), contenu statique ---- */
const SM_HELP_BTN = '<button class="btn small disc-help-btn" data-act="sm-help" title="Lire la story map, les niveaux, les releases, l’export">Comment ça marche ?</button>';
const SM_HELP = () => [
  ['read', 'Lire la story map', `<p>De gauche à droite, le parcours de l’utilisateur ; de haut en bas, ce qu’on livre d’abord.</p>
    <dl class="disc-help-dl"><dt>1re ligne : les activités</dt><dd>Le niveau le plus haut de Jira (souvent les Epics).</dd>
    <dt>2e ligne : les étapes</dt><dd>En 3 niveaux, le niveau suivant (souvent les Features). Sans ce niveau dans Jira, des étapes propres à Prism.</dd>
    <dt>Dessous : les stories</dt><dd>Rangées par release, sous leur parent.</dd></dl>
    <p class="disc-help-tip">« Structure » (sous la barre d’outils) change les types de chaque ligne ; « 2 niveaux » retire la ligne des étapes.</p>`],
  ['slices', 'Les releases', `<p>Les releases (MVP, Release 2…) sont celles de la roadmap et de l’onglet Releases. « Gérer les releases » les crée, les renomme et les ordonne ; « Releases depuis les versions Jira » en crée une par version.</p>
    <p>Cliquez sur le nom d’une release pour la plier ou la déplier : pliée, elle ne montre que son nom et son total. L’export et l’impression montrent toutes les releases.</p>
    <p>Glissez une story d’une release à l’autre pour préparer le découpage des releases. Ce rangement reste dans Prism et ne change pas la prévision de release.</p>
    <p>Le rattachement d’une story à son parent se modifie dans Jira.</p>
    <p>Une Feature terminée (statut Jira terminé, ou toutes ses stories terminées) sort de la grille, comme une Epic terminée en 2 niveaux : un bandeau vert au-dessus la range dans sa release (celle qui lui est rattachée, sinon celle de la plupart de ses stories), avec ses stories en dessous. Seules les Epics / Features terminées y figurent ; cliquez sur leur nom pour ouvrir leur détail.</p>
    <p>Une release livrée (date de livraison saisie) sort de la grille : un bandeau vert la résume au-dessus, dépliable en lecture seule. Pour la modifier, rouvrez-la en effaçant sa date de livraison.</p>`],
  ['share', 'Partager', `<p>« Vue parties prenantes » allège les cartes pour une présentation. « Exporter en HTML » crée une page autonome à envoyer ; « Imprimer / PDF » ouvre l’impression (choisissez « Enregistrer au format PDF »).</p>`],
];
function smHelp() { helpModal('sm-help', 'Story map : comment ça marche', SM_HELP(), null, [{ label: 'Fermer' }]); }
const smStoryLi = (s, interactive) => { const sp = num((iss(s.key) || {}).sp) || 0;
  return `<li data-smkey="${esc(s.key)}">${interactive ? `<button class="link" data-act="open" data-key="${esc(s.key)}">${esc(s.summary)}</button>` : esc(s.summary)} <span class="key">${esc(s.key)}</span> ${stBadge(s)}${sp ? ` <span class="muted">${sprPt(sp)}</span>` : ''}</li>`; };
// Epic / Feature en tête de groupe dans un bandeau : lien vers son détail
const smItemHTML = (a, interactive) => `<span class="sm-done-item">${interactive ? `<button class="link" data-act="open" data-key="${esc(a.key)}">${esc(a.summary)}</button>` : esc(a.summary)} <span class="key">${esc(a.key)}</span></span>`;
// Epics / Features terminées d'une release ouverte (ou sans release) : une ligne repliée par release, dépliable
function smFinHTML(m, interactive) {
  return m.fin.map(({ r, items }) => {
    const all = items.flatMap(x => x.stories), pts = all.reduce((a, s) => a + (num((iss(s.key) || {}).sp) || 0), 0), open = all.filter(s => s.cat !== 'done').length;
    const pl = items.length > 1, types = [...new Set(items.map(x => x.it.type))].map(t => pl && !/[sxz]$/i.test(t) ? t + 's' : t).join(' / ');
    return `<details class="sm-done-rel sm-fin-rel" data-smfin="${esc(r ? r.id : '')}"><summary title="${esc(types)} terminée${pl ? 's' : ''}"><b>${ico('check')} ${esc(r ? r.name : 'Sans release')}</b> · ${items.length} ${esc(types)} terminée${pl ? 's' : ''} : ${items.map(x => esc(short(x.it.summary, 40))).join(', ')} · ${plural(all.length, 'story', 'stories')}${pts ? ` · ${sprPt(pts)}` : ''}${open ? ` · <span class="sm-done-open">${open} non terminée${open > 1 ? 's' : ''}</span>` : ''}</summary>
      <ul class="sm-done-list">${items.map(({ it, stories }) => `<li data-smitem="${esc(it.key)}">${smItemHTML(it, interactive)}${stories.length ? `<ul>${stories.map(s => smStoryLi(s, interactive)).join('')}</ul>` : '<p class="muted">Aucune story.</p>'}</li>`).join('')}</ul></details>`;
  }).join('');
}
// Releases livrées : une ligne repliée par release, en vert avec une coche (comme la roadmap et l'Accueil), dépliable en lecture seule
function smDoneHTML(m, interactive) {
  if (!m.done.length && !m.fin.length) return '';
  const sp = k => num((iss(k) || {}).sp) || 0;
  const doneRels = m.done.map(({ r, stories }) => {
    const n = stories.length, pts = stories.reduce((a, x) => a + sp(x.s.key), 0), open = stories.filter(x => x.s.cat !== 'done').length;
    const list = [...new Set(stories.map(x => x.act))].map(a => `<li>${a ? smItemHTML(a, interactive) : '<span class="muted">Stories non rattachées</span>'}<ul>${stories.filter(x => x.act === a).map(({ s }) => smStoryLi(s, interactive)).join('')}</ul></li>`).join('');
    return `<details class="sm-done-rel" data-smdone="${esc(r.id)}"><summary title="Release clôturée"><b>${ico('check')} ${esc(r.name)}</b> · livrée le ${frDate(r.delivered)} · ${n} stor${n > 1 ? 'ies' : 'y'}${pts ? ` · ${sprPt(pts)}` : ''}${open ? ` · <span class="sm-done-open">${open} non terminée${open > 1 ? 's' : ''}</span>` : ''}</summary>
      <p class="muted">Release livrée : en lecture seule, hors de la grille. Pour la modifier, rouvrez-la en effaçant sa date de livraison (« Gérer les releases »).</p>
      ${n ? `<ul class="sm-done-list">${list}</ul>` : '<p class="muted">Aucune story.</p>'}</details>`;
  }).join('');
  // Releases livrées : repliées sous « Livrées (n) » (même mémoire que l'onglet Releases, clé opo-rel-hist) ; dépliées dans l'export
  const hist = m.done.length ? `<details class="sm-hist"${!interactive || relHistIsOpen() ? ' open' : ''}><summary><b>Livrées (${m.done.length})</b></summary><div class="sm-done">${doneRels}</div></details>` : '';
  return `<div class="sm-done" role="group" aria-label="Releases livrées et Epics / Features terminées">${hist}${smFinHTML(m, interactive)}</div>`;
}
function viewStorymap() {
  if (!S.order.length) return pageNeedJira({ title: 'Story map', help: SM_HELP_BTN, sub: 'Le parcours de l’utilisateur, de gauche à droite, et ses stories rangées par release.' });
  const sm = S.settings.storymap, m = smModel(), tp = typesPresent();
  const { act, levels, local } = m, { stepTypes } = smLevels();
  const acts = ordered().filter(i => act.includes(i.type));
  const typeSel = (k, cur) => `<select data-smtypes="${k}" multiple size="${Math.min(4, tp.length)}" style="min-width:160px">${tp.map(t => `<option value="${esc(t.name)}" ${cur.includes(t.name) ? 'selected' : ''}>${esc(t.name)} (niv. ${t.level})</option>`).join('')}</select>`;
  return `${pageHead({ title: 'Story map', help: SM_HELP_BTN,
    actions: `<button class="btn" data-act="sm-slices">Gérer les releases</button>
      <button class="btn" data-act="sm-versions" title="Une release par version Jira ; les stories sans release y sont rangées">Releases depuis les versions Jira</button>
      <button class="btn" data-act="sm-export">Exporter en HTML</button>
      <button class="btn primary" data-act="sm-print">Imprimer / PDF</button>`,
    sub: `Glissez les stories d’une release à l’autre (MVP, Release 2…)${local ? ' et d’une étape à l’autre' : ''}. Le rattachement à ${local || levels === 2 ? 'une activité' : 'une feature'} se modifie dans Jira.` })}
  <section class="panel">
    <div class="toolbar">
      <select data-smsel="filter" aria-label="Activité"><option value="">Toutes les activités (${acts.length})</option>${acts.map(a => `<option value="${esc(a.key)}" ${sm.filter === a.key ? 'selected' : ''}>${esc(a.key + ' · ' + short(a.summary, 50))}</option>`).join('')}</select>
      <div class="seg" role="group" aria-label="Niveaux de la story map">${[2, 3].map(n => `<button class="${levels === n ? 'on' : ''}" data-act="sm-levels" data-v="${n}" title="${n === 2 ? 'Activités → stories' : 'Activités → étapes → stories'}">${n} niveaux</button>`).join('')}</div>
      <label class="chk"><input type="checkbox" data-smopt="showDone" ${sm.showDone ? 'checked' : ''}> Afficher les terminées</label>
      <label class="chk"><input type="checkbox" data-smopt="simple" ${sm.simple ? 'checked' : ''}> Vue parties prenantes</label>
    </div>
    <details style="margin-bottom:12px"><summary class="muted" style="cursor:pointer">Structure : <b>${esc(act.join(', ') || '—')}</b> → ${levels === 3 ? `<b>${local ? 'étapes Prism' : esc(m.step.join(', '))}</b> → ` : ''}stories (modifier)</summary>
      <div class="toolbar" style="margin-top:8px;align-items:flex-start">
        <div><label class="f">Activités (1re ligne)</label>${typeSel('act', act)}</div>
        ${levels === 3 ? `<div><label class="f">Étapes (2e ligne)</label>${typeSel('step', stepTypes)}<p class="muted" style="max-width:220px">Aucun type choisi : étapes propres à Prism.</p></div>` : ''}
        <div><p class="muted" style="max-width:420px">Par défaut, l’outil suit la hiérarchie Jira : niveau le plus haut = activités, niveau suivant = étapes (en 3 niveaux), niveau 0 = stories. Ctrl+clic pour sélectionner plusieurs types.</p>
        <button class="btn small" data-act="sm-auto">Revenir à la détection automatique</button></div>
      </div></details>
    ${local ? `<div class="hint">Pas de niveau Jira entre ${esc(act.join(', ') || 'les activités')} et les stories : les étapes sont propres à Prism (rien n’est écrit dans Jira). Créez-les avec « Étapes… » sur chaque activité, puis glissez-y les stories.</div>` : ''}
    ${smDoneHTML(m, true)}
    ${m.cols.length ? `<div class="sm-scroll">${smHTML(m, true)}</div>` : '<div class="empty">Aucune activité trouvée avec cette structure.</div>'}
  </section>`;
}
function bindStorymap(v) {
  let drag = null;
  $$('[data-story]', v).forEach(c => c.addEventListener('dragstart', e => { drag = { key: c.dataset.story, ci: c.dataset.ci, akey: c.closest('[data-cell]').dataset.akey }; e.dataTransfer.setData('text/plain', drag.key); dragScroll($('.sm-scroll', v)); }));
  $$('[data-cell]', v).forEach(td => {
    td.addEventListener('dragover', e => { e.preventDefault(); td.classList.add('drag-over'); });
    td.addEventListener('dragleave', () => td.classList.remove('drag-over'));
    td.addEventListener('drop', e => {
      e.preventDefault(); td.classList.remove('drag-over');
      if (!drag) return;
      // Release livrée (vers ou depuis) : refusé, comme dans smSetSlice
      const no = smMoveBlock(drag.key, td.dataset.lane || ''); if (no) return toast(no, 'err');
      const l = L(drag.key);
      if (td.dataset.cell !== drag.ci) {
        // Étapes Prism : une story change d'étape au sein de son activité
        if (td.dataset.lstep === undefined || !td.dataset.akey || td.dataset.akey !== drag.akey) return toast('Le rattachement à une feature ou un epic se modifie dans Jira', 'err');
        if (td.dataset.lstep) l.step = td.dataset.lstep; else delete l.step;
      }
      smSetSlice(drag.key, td.dataset.lane || ''); save(); render();
    });
  });
}
function storymapExport() { const m = smModel(); return exportDoc('Story map', smDoneHTML(m, false) + smHTML(m, false)); }
/* Tranches (« Gérer les releases ») : une release livrée garde son nom, sa date prévue et sa place, et ne se supprime pas ;
   seule sa date de livraison reste modifiable (l'effacer la rouvre). Chaque fonction renvoie false si elle refuse. */
const sliceOpen = id => { const s = relById(id); return s && !relClosed(s) ? s : null; };
const sliceRefuse = id => { const s = relById(id); if (s) toast(`${s.name} : ${SM_LOCKED}`, 'err'); return false; };
function sliceRename(id, name) { const s = sliceOpen(id); if (!s) return sliceRefuse(id); s.name = name; return true; }
function sliceSetDate(id, v) { const s = sliceOpen(id); if (!s) return sliceRefuse(id); s.date = isDate(v) ? v : ''; return true; }
function sliceDel(id) { if (!sliceOpen(id)) return sliceRefuse(id); S.slices.splice(S.slices.findIndex(s => s.id === id), 1); return true; }
// Place de la release ouverte la plus proche dans le sens dir (-1 : vers le haut, 1 : vers le bas), -1 s'il n'y en a pas
function sliceNext(n, dir) { for (let j = n + dir; j >= 0 && j < S.slices.length; j += dir) if (!relClosed(S.slices[j])) return j; return -1; }
// Monter / descendre : échange avec la release ouverte voisine, les livrées gardent leur place
function sliceMove(id, dir) {
  if (!sliceOpen(id)) return sliceRefuse(id);
  const n = S.slices.findIndex(s => s.id === id), j = sliceNext(n, dir);
  if (j < 0) return false;
  [S.slices[n], S.slices[j]] = [S.slices[j], S.slices[n]];
  return true;
}
function slicesModal() {
  // Date de livraison : la release est clôturée ; l'effacer la rouvre (avertissement dans la ligne, message à la fermeture)
  const was = new Map(S.slices.map(s => [s.id, relClosed(s)]));
  const reopen = (s, v) => !!was.get(s.id) && !isDate(v);
  const field = (label, html) => `<label class="sl-field"><span class="muted">${label}</span>${html}</label>`;
  const rows = () => S.slices.map(s => `<div class="slice-row" data-sid="${s.id}">${field('Nom', `<input type="text" class="f-input" value="${esc(s.name)}" data-slicename="${s.id}">`)}
    ${field('Date prévue', `<input type="date" class="f-input sl-date" value="${esc(s.date || '')}" data-slicedate="${s.id}" aria-label="${esc('Date prévue : ' + s.name)}" title="Date prévue (vide : celle de la version Jira du même nom)">`)}
    ${field('Date de livraison', `<input type="date" class="f-input sl-date" value="${esc(s.delivered || '')}" data-slicedeliv="${s.id}" aria-label="${esc('Date de livraison : ' + s.name)}" title="Saisie : la release est clôturée (« Terminée »)">`)}
    <button class="btn small" data-sl="up" title="Monter" aria-label="Monter">${ico('up')}</button><button class="btn small" data-sl="down" title="Descendre" aria-label="Descendre">${ico('down')}</button>
    <button class="btn small danger" data-sl="del">Supprimer</button>
    <p class="muted sl-locked" hidden>Livrée : nom, date prévue, place et suppression figés. Effacez la date de livraison pour la rouvrir.</p>
    <p class="warnbox sl-reopen" ${reopen(s, s.delivered) ? '' : 'hidden'}>${esc(REL_REOPEN)}</p></div>`).join('');
  // Release livrée : ligne figée sauf la date de livraison ; Monter / Descendre seulement vers une release ouverte. Mis à jour sans
  // redessiner les lignes (une date de livraison en cours de saisie garde le focus)
  const locks = () => $$('[data-sid]', m).forEach(row => {
    const n = S.slices.findIndex(s => s.id === row.dataset.sid), lock = relClosed(S.slices[n]);
    $$('[data-slicename], [data-slicedate], [data-sl="del"]', row).forEach(e => { e.disabled = lock; });
    $('[data-sl="up"]', row).disabled = lock || sliceNext(n, -1) < 0;
    $('[data-sl="down"]', row).disabled = lock || sliceNext(n, 1) < 0;
    $('.sl-locked', row).hidden = !lock;
  });
  const m = modal('Gérer les releases', `<p class="muted">De haut en bas : de la plus prioritaire (MVP) à la plus lointaine. Les stories d’une release supprimée retournent dans « À découper ».
    Date prévue : jalon de la roadmap et date cible de la prévision de release (vide : celle de la version Jira du même nom, s’il y en a une).
    Date de livraison : la release est clôturée (« Terminée ») ; son jalon passe à cette date ; seule une Epic / Feature terminée peut encore y être rattachée.</p>
    <div id="sl-list">${rows()}</div><button class="btn small" id="sl-add">+ Ajouter une release</button>`, [{ label: 'Fermer', cls: 'primary' }], () => {
    S.slices.forEach(s => {
      if (was.get(s.id) && !relClosed(s)) toast(`${s.name} : release rouverte`, 'ok');
      else if (was.has(s.id) && !was.get(s.id) && relClosed(s)) toast(relClosedTxt(s), 'ok');
    });
    save(); render();
  });
  const refresh = () => { $('#sl-list', m).innerHTML = rows(); locks(); };
  locks();
  $('#sl-add', m).onclick = () => { S.slices.push({ id: uid(), name: `Release ${S.slices.length + 1}`, date: '', delivered: '' }); refresh(); };
  const deliv = e => {
    const id = e.target.dataset.slicedeliv; if (!id) return;
    const s = S.slices.find(x => x.id === id), v = e.target.value;
    $('.sl-reopen', e.target.closest('[data-sid]')).hidden = !reopen(s, v);
    // Clôture refusée tant qu'une Epic / Feature rattachée est ouverte (message avec les clés) : champ vidé
    if (e.type === 'change' && !relSetDelivered(s, v, true)) e.target.value = s.delivered || '';
    if (e.type === 'change') locks();
  };
  m.addEventListener('change', e => { deliv(e); const id = e.target.dataset.slicedate; if (id && !sliceSetDate(id, e.target.value)) refresh(); });
  m.addEventListener('input', e => { deliv(e); const id = e.target.dataset.slicename; if (id && !sliceRename(id, e.target.value)) refresh(); });
  m.addEventListener('click', e => {
    const b = e.target.closest('[data-sl]'); if (!b) return;
    const id = b.closest('[data-sid]').dataset.sid, act = { del: () => sliceDel(id), up: () => sliceMove(id, -1), down: () => sliceMove(id, 1) }[b.dataset.sl];
    if (act) act();
    refresh();
  });
}
// Étapes Prism d'une activité (story map à 3 niveaux sans niveau intermédiaire dans Jira)
function stepsModal(k) {
  const a = iss(k); if (!a) return;
  const list = () => (S.smSteps = S.smSteps || {})[k] = S.smSteps[k] || [];
  const rows = () => list().map((s, n, all) => `<div class="slice-row" data-sid="${s.id}"><input type="text" class="f-input" value="${esc(s.name)}" data-stepname="${s.id}" aria-label="Nom de l’étape">
    <button class="btn small" data-st="up" ${n === 0 ? 'disabled' : ''} title="Monter" aria-label="Monter">${ico('up')}</button><button class="btn small" data-st="down" ${n === all.length - 1 ? 'disabled' : ''} title="Descendre" aria-label="Descendre">${ico('down')}</button>
    <button class="btn small danger" data-st="del">Supprimer</button></div>`).join('');
  const m = modal(`Étapes de ${a.key} · ${short(a.summary, 40)}`, `<p class="muted">De gauche à droite : les étapes du parcours utilisateur. Elles sont propres à Prism : rien n’est écrit dans Jira. Les stories d’une étape supprimée retournent dans « Sans étape ».</p>
    <div id="st-list">${rows()}</div><button class="btn small" id="st-add">+ Ajouter une étape</button>`, [{ label: 'Fermer', cls: 'primary' }], () => {
    if (!list().length) delete S.smSteps[k];
    save(); render();
  });
  const refresh = () => { $('#st-list', m).innerHTML = rows(); };
  $('#st-add', m).onclick = () => { list().push({ id: uid(), name: `Étape ${list().length + 1}` }); refresh(); const ins = $$('#st-list input', m); if (ins.length) ins[ins.length - 1].select(); };
  m.addEventListener('input', e => { const id = e.target.dataset.stepname; if (id) list().find(s => s.id === id).name = e.target.value; });
  m.addEventListener('click', e => {
    const b = e.target.closest('[data-st]'); if (!b) return;
    const ls = list(), id = b.closest('[data-sid]').dataset.sid, n = ls.findIndex(s => s.id === id);
    if (b.dataset.st === 'del') { ls.splice(n, 1); Object.values(S.local).forEach(l => { if (l.step === id) delete l.step; }); }
    if (b.dataset.st === 'up' && n > 0) ls.splice(n - 1, 0, ls.splice(n, 1)[0]);
    if (b.dataset.st === 'down' && n < ls.length - 1) ls.splice(n + 1, 0, ls.splice(n, 1)[0]);
    refresh();
  });
}
function slicesFromVersions() {
  const names = new Map();
  ordered().forEach(i => (i.fixVersions || []).forEach(v => { if (!names.has(v.name)) names.set(v.name, v.date || '9999'); }));
  if (!names.size) return toast('Aucune version Jira sur les tickets', 'err');
  [...names.entries()].sort((a, b) => a[1].localeCompare(b[1])).forEach(([n]) => { if (!S.slices.some(s => s.name === n)) S.slices.push({ id: uid(), name: n }); });
  let moved = 0;
  ordered().forEach(i => {
    const v = (i.fixVersions || [])[0]; if (!v || i.level > 0) return;
    const l = L(i.key); if (l.slice && S.slices.some(s => s.id === l.slice)) return;
    // Jamais vers (ni depuis) une release livrée
    const id = S.slices.find(s => s.name === v.name).id; if (smMoveBlock(i.key, id)) return;
    l.slice = id; moved++;
  });
  save(); render(); toast(`${plural(names.size, 'release')} depuis les versions · ${plural(moved, 'story', 'stories')} rangée${sx(moved)}`, 'ok');
}
