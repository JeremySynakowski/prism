/* Prism — Onglet Story map : activités, étapes, stories et tranches de release. */
'use strict';

/* ----------------------------- Story map ----------------------------- */
function smLevels() {
  const sm = S.settings.storymap, tp = typesPresent();
  const maxL = Math.max(0, ...tp.map(t => t.level));
  let act = sm.act, step = sm.step;
  if (!act) act = tp.filter(t => t.level === maxL && maxL >= 1).map(t => t.name);
  if (!step) step = maxL >= 2 ? tp.filter(t => t.level === maxL - 1).map(t => t.name) : [];
  return { act, step, maxL };
}
function smModel() {
  const sm = S.settings.storymap, { act, step } = smLevels(), ch = children();
  const isAct = i => act.includes(i.type), isStep = i => step.includes(i.type) && !isAct(i);
  const isStory = i => !i.subtask && !isAct(i) && !isStep(i);
  const vis = i => sm.showDone || i.cat !== 'done';
  let acts = ordered().filter(isAct);
  if (sm.filter) acts = acts.filter(a => a.key === sm.filter);
  const cols = [], heads = [], placed = new Set();
  acts.forEach(a => {
    const kids = ch[a.key] || [];
    const steps = kids.filter(isStep), direct = kids.filter(isStory);
    const span = steps.map(s => { const st = (ch[s.key] || []).filter(isStory); st.forEach(x => placed.add(x.key)); return { act: a, step: s, stories: st.filter(vis) }; });
    direct.forEach(x => placed.add(x.key));
    if (direct.length || !steps.length) span.push({ act: a, step: null, stories: direct.filter(vis) });
    heads.push({ a, n: span.length }); cols.push(...span);
  });
  if (!sm.filter) {
    const orphans = ordered().filter(i => isStory(i) && !placed.has(i.key) && !(i.parent && iss(i.parent) && isStory(iss(i.parent))));
    if (orphans.length) { heads.push({ a: null, n: 1 }); cols.push({ act: null, step: null, stories: orphans.filter(vis), orphan: true }); }
  }
  const ids = new Set(S.slices.map(s => s.id));
  const sliceOf = k => { const s = LV(k).slice; return s && ids.has(s) ? s : ''; };
  const lanes = [...S.slices.map(s => ({ id: s.id, name: s.name })), { id: '', name: 'À découper (backlog)' }];
  return { cols, heads, lanes, sliceOf, act, step };
}
function smHTML(m, interactive) {
  const simple = S.settings.storymap.simple;
  const sp = k => num((iss(k) || {}).sp);
  let h = '<table class="sm"><thead><tr>';
  m.heads.forEach(({ a, n }) => {
    const p = a && progress(a.key);
    h += `<th colspan="${n}"><div class="sm-act">${a ? `<div class="t">${interactive ? `<button class="link" data-act="open" data-key="${esc(a.key)}">${esc(a.summary)}</button>` : esc(a.summary)}</div>
      <div class="m"><span>${simple ? '' : esc(a.key)}</span><span>${p && !simple ? `${p.done}/${p.total} terminées` : ''}</span></div>${p && !simple ? `<div class="prog" style="margin-top:4px"><i style="width:${p.pct}%"></i></div>` : ''}`
      : '<div class="t">Stories non rattachées</div><div class="m">sans epic ni feature</div>'}</div></th>`;
  });
  h += '</tr><tr>';
  m.cols.forEach(c => {
    h += `<th>${c.step ? `<div class="sm-step"><div class="t">${interactive ? `<button class="link" data-act="open" data-key="${esc(c.step.key)}">${esc(c.step.summary)}</button>` : esc(c.step.summary)}</div><div class="m"><span>${simple ? '' : esc(c.step.key)}</span><span>${simple ? '' : esc(c.step.status)}</span></div></div>`
      : `<div class="sm-step none">${c.orphan ? '—' : m.step.length ? 'Sans feature' : 'Stories'}</div>`}</th>`;
  });
  h += '</tr></thead>';
  m.lanes.forEach(lane => {
    const all = m.cols.flatMap(c => c.stories.filter(s => m.sliceOf(s.key) === lane.id));
    const pts = all.reduce((a, s) => a + (sp(s.key) || 0), 0);
    h += `<tbody class="sm-lane"><tr><td class="lane-h" colspan="${m.cols.length}"><span class="lane-name">${esc(lane.name)}</span><span class="lane-meta">${all.length} story(s)${pts ? ` · ${pts} pts` : ''}</span></td></tr><tr>`;
    m.cols.forEach((c, ci) => {
      const cards = c.stories.filter(s => m.sliceOf(s.key) === lane.id).map(s => {
        const w = wsjf(s.key);
        return `<div class="scard ${s.cat === 'done' ? 'done' : ''}" ${interactive ? `draggable="true" data-story="${esc(s.key)}" data-ci="${ci}"` : ''}>
          <div>${interactive ? `<button class="link" data-act="open" data-key="${esc(s.key)}" style="font-weight:500">${esc(s.summary)}</button>` : esc(s.summary)}</div>
          <div class="m"><span>${simple ? '' : `<span class="key">${esc(s.key)}</span>`}</span><span>${stBadge(s)}</span>${!simple && (sp(s.key) || w !== null) ? `<span>${sp(s.key) ? sp(s.key) + ' pts' : ''}${w !== null ? ' · W ' + fr1(w) : ''}</span>` : ''}</div></div>`;
      }).join('');
      h += `<td class="cell" ${interactive ? `data-cell="${ci}" data-lane="${esc(lane.id)}"` : ''}>${cards}</td>`;
    });
    h += '</tr></tbody>';
  });
  return h + '</table>';
}
function viewStorymap() {
  if (!S.order.length) return `<section class="panel"><h2>Story map</h2>${needJira()}</section>`;
  const sm = S.settings.storymap, m = smModel(), tp = typesPresent();
  const { act, step } = m;
  const acts = ordered().filter(i => act.includes(i.type));
  const typeSel = (k, cur) => `<select data-smtypes="${k}" multiple size="${Math.min(4, tp.length)}" style="min-width:160px">${tp.map(t => `<option value="${esc(t.name)}" ${cur.includes(t.name) ? 'selected' : ''}>${esc(t.name)} (niv. ${t.level})</option>`).join('')}</select>`;
  return `
  <section class="panel">
    <div class="toolbar">
      <h2 style="margin:0">Story map</h2>
      <select data-smsel="filter" aria-label="Activité"><option value="">Toutes les activités (${acts.length})</option>${acts.map(a => `<option value="${esc(a.key)}" ${sm.filter === a.key ? 'selected' : ''}>${esc(a.key + ' · ' + short(a.summary, 50))}</option>`).join('')}</select>
      <label class="chk"><input type="checkbox" data-smopt="showDone" ${sm.showDone ? 'checked' : ''}> Afficher les terminées</label>
      <label class="chk"><input type="checkbox" data-smopt="simple" ${sm.simple ? 'checked' : ''}> Vue parties prenantes</label>
      <span class="grow"></span>
      <button class="btn" data-act="sm-slices">Gérer les tranches</button>
      <button class="btn" data-act="sm-versions" title="Une tranche par version Jira ; les stories sans tranche y sont rangées">Tranches depuis les versions Jira</button>
      <button class="btn" data-act="sm-export">Exporter en HTML</button>
      <button class="btn primary" data-act="sm-print">Imprimer / PDF</button>
    </div>
    <details style="margin-bottom:12px"><summary class="muted" style="cursor:pointer">Structure : <b>${esc(act.join(', ') || '—')}</b> → <b>${esc(step.join(', ') || '—')}</b> → stories (modifier)</summary>
      <div class="toolbar" style="margin-top:8px;align-items:flex-start">
        <div><label class="f">Activités (1re ligne)</label>${typeSel('act', act)}</div>
        <div><label class="f">Étapes (2e ligne)</label>${typeSel('step', step)}</div>
        <div><p class="muted" style="max-width:420px">Par défaut, l’outil suit la hiérarchie Jira : niveau le plus haut = activités, niveau suivant = étapes, niveau 0 = stories. Ctrl+clic pour sélectionner plusieurs types.</p>
        <button class="btn small" data-act="sm-auto">Revenir à la détection automatique</button></div>
      </div></details>
    ${!step.length ? `<div class="hint">Votre Jira n’a que deux niveaux (${esc(act.join(', '))} → stories). Pour une story map à trois niveaux, il faut un niveau « Feature » au-dessus des stories dans la hiérarchie Jira. Vous pouvez aussi choisir les types manuellement ci-dessus.</div>` : ''}
    <p class="sub">Glissez les stories d’une tranche à l’autre (MVP, Release 2…). Le rattachement à une feature se modifie dans Jira.</p>
    ${m.cols.length ? `<div class="sm-scroll">${smHTML(m, true)}</div>` : '<div class="empty">Aucune activité trouvée avec cette structure.</div>'}
  </section>`;
}
function bindStorymap(v) {
  let drag = null;
  $$('[data-story]', v).forEach(c => c.addEventListener('dragstart', e => { drag = { key: c.dataset.story, ci: c.dataset.ci }; e.dataTransfer.setData('text/plain', drag.key); }));
  $$('[data-cell]', v).forEach(td => {
    td.addEventListener('dragover', e => { e.preventDefault(); td.classList.add('drag-over'); });
    td.addEventListener('dragleave', () => td.classList.remove('drag-over'));
    td.addEventListener('drop', e => {
      e.preventDefault(); td.classList.remove('drag-over');
      if (!drag) return;
      if (td.dataset.cell !== drag.ci) return toast('Le rattachement à une feature ou un epic se modifie dans Jira', 'err');
      L(drag.key).slice = td.dataset.lane || null; save(); render();
    });
  });
}
function storymapExport() { return exportDoc('Story map', smHTML(smModel(), false)); }
function slicesModal() {
  const rows = () => S.slices.map((s, n) => `<div class="slice-row" data-sid="${s.id}"><input type="text" class="f-input" value="${esc(s.name)}" data-slicename="${s.id}">
    <button class="btn small" data-sl="up" ${n === 0 ? 'disabled' : ''}>▲</button><button class="btn small" data-sl="down" ${n === S.slices.length - 1 ? 'disabled' : ''}>▼</button>
    <button class="btn small danger" data-sl="del">Supprimer</button></div>`).join('');
  const m = modal('Tranches de release', `<p class="muted">De haut en bas : de la plus prioritaire (MVP) à la plus lointaine. Les stories d’une tranche supprimée retournent dans « À découper ».</p>
    <div id="sl-list">${rows()}</div><button class="btn small" id="sl-add">+ Ajouter une tranche</button>`, [{ label: 'Fermer', cls: 'primary' }], () => { save(); render(); });
  const refresh = () => { $('#sl-list', m).innerHTML = rows(); };
  $('#sl-add', m).onclick = () => { S.slices.push({ id: uid(), name: `Release ${S.slices.length + 1}` }); refresh(); };
  m.addEventListener('input', e => { const id = e.target.dataset.slicename; if (id) S.slices.find(s => s.id === id).name = e.target.value; });
  m.addEventListener('click', e => {
    const b = e.target.closest('[data-sl]'); if (!b) return;
    const id = b.closest('[data-sid]').dataset.sid, n = S.slices.findIndex(s => s.id === id);
    if (b.dataset.sl === 'del') S.slices.splice(n, 1);
    if (b.dataset.sl === 'up' && n > 0) S.slices.splice(n - 1, 0, S.slices.splice(n, 1)[0]);
    if (b.dataset.sl === 'down' && n < S.slices.length - 1) S.slices.splice(n + 1, 0, S.slices.splice(n, 1)[0]);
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
    l.slice = S.slices.find(s => s.name === v.name).id; moved++;
  });
  save(); render(); toast(`${names.size} tranche(s) depuis les versions · ${moved} story(s) rangée(s)`, 'ok');
}
