/* Prism — Onglet Roadmap : frise chronologique, vue en colonnes, jalons, export. */
'use strict';

/* ------------------------------ Roadmap ------------------------------ */
const SIDE = 330, HEAD_H = 48, MS_H = 34, GROUP_H = 30, ROW_H = 36;
// Pixels par jour : minimum lisible de chaque échelle. La frise s'étire pour remplir la largeur de son cadre (tlAvail,
// mesurée à l'affichage et au redimensionnement de la fenêtre) ; elle ne défile que si la période l'exige.
const PPD = { month: 4, quarter: 1.6, pi: 2.4 };
let tlAvail = 0;
function rmTypes() { const t = S.settings.roadmap.types; return t || typesPresent().filter(x => x.level >= 1).map(x => x.name); }
function roadmapIssues() {
  const rm = S.settings.roadmap, types = rmTypes();
  return ordered().filter(i => types.includes(i.type) && (rm.showDone || i.cat !== 'done'));
}
/* Dates d'une ligne de la frise. Début : seulement celui placé sur la roadmap (barre glissée ou étirée, détail du
   ticket : L(clé).start), jamais lu dans Jira. Fin : celle placée sur la roadmap, sinon l'échéance Jira, sinon la date
   de sa version. Une seule date connue : repère (pt) à cette date, sans barre ni durée inventée ; s = e = cette date
   pour le placement, ptAt dit laquelle des deux est connue ('e' : fin, 's' : début). */
function itemDates(i, seen = new Set()) {
  const l = LV(i.key);
  const vd = (i.fixVersions || []).map(v => v.date).filter(isDate).sort().pop() || '';
  let s = l.start || '', e = l.end || i.due || vd || '', rollup = false, est = false, ns = false, pt = false, ptAt = '';
  // Sans dates propres : on reprend l'enveloppe des enfants datés (ex. un epic d'après ses features) ;
  // estimée si tous ces enfants le sont
  if (!s && !e && i.level >= 1 && !seen.has(i.key)) {
    seen.add(i.key);
    const kids = (children()[i.key] || []).filter(c => !c.subtask && c.level >= 1).map(c => itemDates(c, seen)).filter(d => d.s && d.e);
    if (kids.length) { s = kids.map(d => d.s).sort()[0]; e = kids.map(d => d.e).sort().pop(); rollup = true; est = kids.every(d => d.est); }
  }
  // Toujours sans dates : position estimée d'après sa release et la vélocité (relEstimates, prevision.js), sauf si ses
  // travaux n'ont pas démarré (ns : pas de barre, mention « Travaux non démarrés » sur sa ligne)
  if (!s && !e) { const x = relEstimates().get(i.key); if (x && x.ns) ns = true; else if (x) { s = x.s; e = x.e; est = true; } }
  // Enveloppe réduite à un jour (enfants qui n'ont qu'une échéance) : repère aussi
  if (rollup && s && s === e) { pt = true; ptAt = 'e'; }
  if (s && !e) { e = s; pt = true; ptAt = 's'; }
  if (e && !s) { s = e; pt = true; ptAt = 'e'; }
  if (s && e && e < s) e = s;
  return { s, e, ovr: !!(l.start || l.end), rollup, est, ns, pt, ptAt };
}
const parentLabel = k => iss(k) ? `${k} · ${iss(k).summary}` : k;
function groupOf(i, shown) {
  const g = S.settings.roadmap.group;
  // Un epic sans parent ouvre son propre groupe, en tête de ses features
  if (g === 'parent') return i.parent ? parentLabel(i.parent) : (shown && shown.has(i.key) ? parentLabel(i.key) : '');
  if (g === 'team') return i.team || '';
  if (g === 'component') return (i.components || [])[0] || '';
  if (g === 'label') return (i.labels || [])[0] || '';
  if (g === 'objective') return LV(i.key).objective || '';
  if (g === 'type') return i.type;
  if (g === 'release') { const r = relModel().of.get(i.key); return r ? r.id : ''; }
  return 'all';
}
const NONE_LABEL = { release: 'Sans release', parent: '(sans parent)', team: '(sans équipe)', component: '(sans composant)', label: '(sans label)', objective: '(sans objectif)' };
function segments(lo, hi, kind) {
  const out = [];
  if (kind === 'pi') {
    const p = S.settings.pi, len = Math.max(1, +p.weeks || 10) * 7;
    const p0 = isDate(p.start) ? p.start : monthStart(todayS());
    let idx = Math.floor((d2n(lo) - d2n(p0)) / len);
    for (;;) {
      const s = addDays(p0, idx * len), e = addDays(s, len - 1);
      if (s > hi) break;
      out.push({ s: s < lo ? lo : s, e: e > hi ? hi : e, label: `PI ${(+p.first || 1) + idx}` });
      idx++;
    }
    return out;
  }
  let s = kind === 'year' ? lo.slice(0, 4) + '-01-01' : kind === 'quarter' ? addMonths(monthStart(lo), -((+lo.slice(5, 7) - 1) % 3)) : monthStart(lo);
  while (s <= hi) {
    const nx = kind === 'year' ? addMonths(s, 12) : kind === 'quarter' ? addMonths(s, 3) : addMonths(s, 1);
    const e = addDays(nx, -1);
    const m = +s.slice(5, 7);
    const label = kind === 'year' ? s.slice(0, 4) : kind === 'quarter' ? `T${Math.floor((m - 1) / 3) + 1} ${s.slice(0, 4)}` : MONTHS[m - 1];
    out.push({ s: s < lo ? lo : s, e: e > hi ? hi : e, label });
    s = nx;
  }
  return out;
}
// Étiquettes des jalons et d'« Aujourd'hui » : réparties sur autant de lignes que nécessaire pour
// ne jamais se chevaucher (largeur mesurée du texte), la bande « Jalons » s'agrandit d'autant
const MS_LANE = 18, MS_PAD = 8;
let msCtx = null;
function labelWidth(text) {
  try {
    if (!msCtx) { msCtx = document.createElement('canvas').getContext('2d'); msCtx.font = `700 11px ${getComputedStyle(document.body).fontFamily}`; }
    return msCtx.measureText(text).width;
  } catch { return text.length * 6.6; }
}
function msLayout(lo, hi, X) {
  const t = todayS();
  const marks = S.milestones.filter(ms => isDate(ms.date) && ms.date >= lo && ms.date <= hi)
    .map(ms => ({ ms, x0: X(ms.date) - 5, w: 15 + labelWidth(ms.label) }));   // losange (11 px) + écart, puis le texte
  // Release datée : son jalon, à sa date prévue (release clôturée : à sa date de livraison)
  S.slices.forEach(r => { const d = relMarkDate(r); if (isDate(d) && d >= lo && d <= hi) marks.push({ rel: r, date: d, x0: X(d) - 5, w: 15 + labelWidth((relClosed(r) ? '✓ ' : '') + r.name) }); });
  if (t >= lo && t <= hi) marks.push({ today: true, x0: X(t), w: 11 + labelWidth('Aujourd’hui') * 10 / 11 });
  marks.sort((a, b) => a.x0 - b.x0 || (a.today ? -1 : 1));
  const ends = [];
  marks.forEach(mk => {
    let lane = ends.findIndex(e => e + 8 <= mk.x0);
    if (lane < 0) { lane = ends.length; ends.push(0); }
    ends[lane] = mk.x0 + mk.w; mk.lane = lane;
  });
  return { marks, msH: Math.max(MS_H, MS_PAD + Math.max(1, ends.length) * MS_LANE) };
}
function tlModel(avail = 0) {
  const rm = S.settings.roadmap;
  const dated = [], undated = [];
  // Travaux non démarrés (ns) : la ligne reste sur la frise, sans barre
  roadmapIssues().forEach(i => { const d = itemDates(i); (d.s && d.e || d.ns ? dated : undated).push({ i, ...d }); });
  const pts = [...dated.flatMap(r => [r.s, r.e]), ...S.milestones.map(m => m.date), ...S.slices.map(relMarkDate)].filter(isDate).sort();
  let lo = isDate(rm.from + '-01') ? rm.from + '-01' : (pts[0] || addDays(todayS(), -30));
  let hi = isDate(rm.to + '-01') ? monthEnd(rm.to + '-01') : (pts[pts.length - 1] || addDays(todayS(), 300));
  if (!rm.from) lo = monthStart(addDays(lo, -12));
  if (!rm.to) hi = monthEnd(addDays(hi, 12));
  if (d2n(hi) - d2n(lo) < 90) hi = monthEnd(addDays(lo, 90));
  if (d2n(hi) - d2n(lo) > 1900) hi = addDays(lo, 1900);
  const n0 = d2n(lo), days = d2n(hi) - n0 + 1, ppd = Math.max(PPD[rm.scale] || 4, avail / days), W = Math.round(days * ppd);
  const X = s => (d2n(s) - n0) * ppd;
  const inRange = dated.filter(r => r.ns || (r.e >= lo && r.s <= hi));
  const parents = new Set(inRange.map(r => r.i.parent).filter(Boolean));
  const gmap = new Map();
  inRange.forEach(r => { const g = groupOf(r.i, parents) || '￿'; if (!gmap.has(g)) gmap.set(g, []); gmap.get(g).push(r); });
  // Par release : dans l'ordre des releases, « Sans release » à la fin, lignes dans l'ordre chronologique (début, puis
  // ordre du backlog ; travaux non démarrés sans dates à la fin)
  const byRel = rm.group === 'release', rank = new Map(S.slices.map((s, n) => [s.id, n])), bpos = new Map(S.order.map((k, n) => [k, n]));
  const names = [...gmap.keys()].sort(byRel ? (a, b) => (rank.has(a) ? rank.get(a) : 1e9) - (rank.has(b) ? rank.get(b) : 1e9) : (a, b) => a.localeCompare(b, 'fr'));
  const relName = r => r.name + (relClosed(r) ? ` · ✓ Terminée, livrée le ${frDate(r.delivered)}` : relDate(r) ? ` · ${frDate(relDate(r))}` : '');
  const gName = g => g === '￿' ? NONE_LABEL[rm.group] || '—' : byRel && relById(g) ? relName(relById(g)) : g;
  const { marks, msH } = msLayout(lo, hi, X);
  let y = msH; const rows = [], groups = [];
  names.forEach(g => {
    if (rm.group !== 'none') { groups.push({ name: gName(g), y, done: byRel && relClosed(relById(g)) }); y += GROUP_H; }
    gmap.get(g).sort(byRel ? (a, b) => (a.s || '9999').localeCompare(b.s || '9999') || bpos.get(a.i.key) - bpos.get(b.i.key) : (a, b) => (parentLabel(b.i.key) === g) - (parentLabel(a.i.key) === g) || a.s.localeCompare(b.s))
      .forEach(r => { rows.push({ ...r, y }); y += ROW_H; });
  });
  const pos = new Map(rows.map(r => [r.i.key, r]));
  const edges = rm.deps ? edgesAll().filter(e => pos.has(e.from) && pos.has(e.to) && !pos.get(e.from).ns && !pos.get(e.to).ns).map(e => ({ ...e, a: pos.get(e.from), b: pos.get(e.to) })) : [];
  return { lo, hi, n0, ppd, W, H: y + 10, X, rows, groups, undated, edges, outside: dated.length - inRange.length, marks, msH };
}
function tlHTML(m, interactive) {
  const rm = S.settings.roadmap, simple = rm.simple;
  const tier1 = segments(m.lo, m.hi, rm.scale === 'pi' ? 'pi' : 'year');
  const tier2 = segments(m.lo, m.hi, rm.scale === 'quarter' ? 'quarter' : 'month');
  const wOf = (s, e) => (d2n(e) - d2n(s) + 1) * m.ppd;
  const top = HEAD_H, H = HEAD_H + m.H;
  let c = '';
  tier1.forEach(g => { c += `<div class="seg1" style="left:${m.X(g.s)}px;width:${wOf(g.s, g.e)}px">${esc(g.label)}</div>`; });
  tier2.forEach(g => { c += `<div class="seg2" style="left:${m.X(g.s)}px;width:${wOf(g.s, g.e)}px">${esc(g.label)}</div><div class="vl" style="left:${m.X(g.s)}px;top:${top}px;height:${m.H}px"></div>`; });
  m.groups.forEach(g => { c += `<div class="band${g.done ? ' done' : ''}" style="top:${top + g.y}px;height:${GROUP_H}px"></div>`; });
  m.rows.forEach(r => { c += `<div class="rowline" style="top:${top + r.y + ROW_H - 1}px"></div>`; });
  const laneY = lane => 4 + lane * MS_LANE;
  m.marks.forEach(mk => {
    if (mk.today) { c += `<div class="today" style="left:${mk.x0}px;top:${top}px;height:${m.H}px"><span style="top:${laneY(mk.lane) + 1}px">Aujourd’hui</span></div>`; return; }
    if (mk.rel) {
      const tag = interactive ? 'button' : 'div';
      const done = relClosed(mk.rel) ? ' done' : '';
      c += `<div class="msl rel${done}" style="left:${mk.x0 + 5}px;top:${top + 4}px;height:${m.H - 4}px"></div>`;
      c += `<${tag} class="ms rel${done}" ${interactive ? `data-act="rel-edit" data-id="${esc(mk.rel.id)}"` : ''} style="left:${mk.x0}px;top:${top + laneY(mk.lane)}px" title="${esc(relClosed(mk.rel) ? `Release terminée · Livrée le ${frDate(mk.date)}` : 'Release · ' + frDate(mk.date))}">${done ? '✓ ' : ''}${esc(mk.rel.name)}</${tag}>`;
      return;
    }
    const ms = mk.ms, x = mk.x0 + 5;
    c += `<div class="msl" style="left:${x}px;top:${top + 4}px;height:${m.H - 4}px"></div>`;
    c += `<${interactive ? 'button' : 'div'} class="ms" ${interactive ? `data-act="ms-edit" data-ms="${ms.id}"` : ''} style="left:${mk.x0}px;top:${top + laneY(mk.lane)}px" title="${esc(ms.kind + ' · ' + frDate(ms.date))}">${esc(ms.label)}</${interactive ? 'button' : 'div'}>`;
  });
  // Travaux non démarrés : mention discrète à la place de la barre, à partir d'aujourd'hui (bornée à la période)
  const t = todayS(), nsX = m.X(t < m.lo ? m.lo : t > m.hi ? m.hi : t);
  m.rows.forEach(r => {
    if (r.ns) {
      c += `<div class="tl-ns" data-ns="${esc(r.i.key)}" style="left:${Math.max(0, Math.min(nsX + 6, m.W - 170))}px;top:${top + r.y + 6}px;height:${ROW_H - 12}px"
        title="${esc(`${r.i.key} · ${r.i.summary}\nAucune story en cours ou terminée : pas de date estimée tant que les travaux n’ont pas démarré`)}">Travaux non démarrés</div>`;
      return;
    }
    // Terminée (statut Jira terminé, ou toutes ses stories terminées : relItemDone) : en vert, avec une coche ✓
    const dn = relItemDone(r.i), cat = dn ? 'done' : r.i.cat, ck = dn ? '<b class="tl-ck" aria-label="Terminée">✓</b> ' : '';
    if (r.pt) {
      const tip = r.ptAt === 'e' ? `Fin le ${frDate(r.e)} (échéance Jira ou date de version), pas de début${interactive ? ' : tirez vers la gauche pour placer le début' : ''}`
        : `Début le ${frDate(r.s)}, pas de fin${interactive ? ' : tirez vers la droite pour placer la fin' : ''}`;
      c += `<div class="bar pt ${esc(cat)} ${interactive ? 'edit' : ''}" ${interactive ? `data-bar="${esc(r.i.key)}"` : ''} data-pt="${r.ptAt}"
        style="left:${m.X(r.s) + m.ppd / 2 - 8}px;top:${top + r.y + 7}px;width:16px;height:${ROW_H - 14}px" title="${esc(`${r.i.key} · ${r.i.summary}${dn ? ' · terminée' : ''}\n${tip}`)}"><span>${ck}${esc(r.i.summary)}</span></div>`;
      return;
    }
    const p = progress(r.i.key), w = Math.max(wOf(r.s, r.e), 8);
    const label = esc(simple ? r.i.summary : `${r.i.summary}`);
    const rel = r.est && relModel().of.get(r.i.key), estTip = r.est ? `\nDates estimées${rel ? ` (release ${relById(rel.id).name})` : ''} : pas de dates dans Jira, position d’après la vélocité de la prévision` : '';
    c += `<div class="bar ${esc(cat)} ${w < 90 ? 'narrow' : ''} ${r.est ? 'est' : ''} ${interactive ? 'edit' : ''} ${interactive && r.ovr ? 'ovr' : ''}" ${interactive ? `data-bar="${esc(r.i.key)}"` : ''}
      style="left:${m.X(r.s)}px;top:${top + r.y + 6}px;width:${w}px;height:${ROW_H - 12}px" title="${esc(`${r.i.key} · ${r.i.summary}${dn ? ' · terminée' : ''}\n${frDate(r.s)} → ${frDate(r.e)}${estTip}${p ? `\nAvancement : ${p.done}/${p.total} (${p.pct} %)` : ''}`)}">
      ${p && !simple ? `<i style="width:${p.pct}%"></i>` : ''}<span>${ck}${label}</span>${interactive ? '<b class="h l"></b><b class="h r"></b>' : ''}</div>`;
  });
  if (m.edges.length) {
    const paths = m.edges.map(e => {
      const x1 = m.X(e.a.e) + m.ppd, y1 = e.a.y + ROW_H / 2, x2 = m.X(e.b.s), y2 = e.b.y + ROW_H / 2;
      const bad = e.b.s <= e.a.e;
      const dx = Math.max(24, Math.abs(x2 - x1) / 2);
      return `<path d="M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}" stroke="${bad ? 'var(--danger)' : 'var(--muted)'}" ${e.src === 'local' ? 'stroke-dasharray="5 4"' : ''} marker-end="url(#${bad ? 'arr-bad' : 'arr'})"><title>${esc(`${e.from} bloque ${e.to}${bad ? ' — conflit : démarre avant la fin du prérequis' : ''}`)}</title></path>`;
    }).join('');
    c += `<svg class="deps" width="${m.W}" height="${m.H}" style="top:${top}px"><defs>
      <marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--muted)"/></marker>
      <marker id="arr-bad" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--danger)"/></marker></defs>${paths}</svg>`;
  }
  let left = `<div class="r hd" style="height:${HEAD_H}px">${simple ? '' : 'Élément'}</div><div class="r" style="height:${m.msH}px"><span class="muted">Jalons</span></div>`;
  [...m.groups.map(g => ({ g, y: g.y })), ...m.rows.map(r => ({ r, y: r.y }))].sort((a, b) => a.y - b.y).forEach(({ g, r }) => {
    if (g) { left += `<div class="r g${g.done ? ' done' : ''}" style="height:${GROUP_H}px" title="${esc(g.name)}"><span class="lbl">${esc(g.name)}</span></div>`; return; }
    const p = progress(r.i.key);
    // Titre coupé (colonne étroite) : complet en infobulle, sur la ligne et sur le titre ; la clé n'est jamais coupée
    const tip = esc(simple ? r.i.summary : `${r.i.key} · ${r.i.summary}`);
    // Terminée : coche ✓ et, dessous, sa date de clôture Jira (ou « À clôturer dans Jira »)
    const line = `${relItemDone(r.i) ? '<b class="tl-ck" title="Terminée">✓</b>' : ''}${simple ? '' : `<span class="key">${esc(r.i.key)}</span>`}<span class="lbl" title="${esc(r.i.summary)}">${esc(r.i.summary)}</span>`;
    const info = relDoneInfo(r.i), txt = info ? `<span class="tl-txt"><span class="tl-line">${line}</span>${info}</span>` : line;
    const menu = interactive && !simple && r.i.level >= 1 ? relSelectHTML(r.i, `class="rm-rel" data-rmrel="${esc(r.i.key)}"`, true) : '';
    left += `<div class="r" style="height:${ROW_H}px" title="${tip}">${interactive ? `<button class="link" data-act="open" data-key="${esc(r.i.key)}" title="${tip}" style="display:flex;gap:6px;overflow:hidden;min-width:0">${txt}</button>` : txt}${p && !simple ? `<span class="pct">${p.pct} %</span>` : ''}${menu}</div>`;
  });
  return `<div class="tl-wrap"><div class="tl-left" style="width:${SIDE}px">${left}</div>
    <div class="tl-scroll" ${interactive ? 'id="tl-scroll"' : ''}><div class="tl-canvas" style="width:${m.W}px;height:${H}px">${c}</div></div></div>`;
}
function legendHTML() {
  return `<div class="tl-legend"><span><i style="background:var(--st-new)"></i>À faire</span><span><i style="background:var(--st-ind)"></i>En cours</span><span><i style="background:var(--st-done)"></i><b class="tl-ck">✓</b> Terminé (statut Jira, ou toutes ses stories terminées)</span>
    <span><i class="lg-est"></i>Estimée (sans dates Jira, travaux démarrés)</span>
    <span><b class="lg-pt">◆</b> Échéance sans début (tirez vers la gauche pour placer le début)</span>
    <span><i style="background:var(--ms);width:10px;height:10px;transform:rotate(45deg)"></i>Jalon</span><span><i style="background:var(--accent);width:10px;height:10px;transform:rotate(45deg)"></i>Release</span><span><i style="background:var(--today);width:3px"></i>Aujourd’hui</span>
    ${S.settings.roadmap.deps ? '<span>→ Dépendance (pointillés : ajoutée dans l’outil, rouge : conflit de dates)</span>' : ''}</div>`;
}
function boardHTML() {
  const rm = S.settings.roadmap, items = roadmapIssues();
  const card = i => {
    const p = progress(i.key), s = wsjf(i.key);
    return `<div class="card" draggable="true" data-card="${esc(i.key)}">
      <div class="m">${typeBadge(i)}<span class="key">${rm.simple ? '' : esc(i.key)}</span></div>
      <div class="t"><button class="link" data-act="open" data-key="${esc(i.key)}">${esc(i.summary)}</button></div>
      ${p && !rm.simple ? `<div class="prog" title="${p.done}/${p.total}"><i style="width:${p.pct}%"></i></div>` : ''}
      <div class="m" style="margin-top:4px"><span>${LV(i.key).objective ? `<span class="chip">${esc(LV(i.key).objective)}</span>` : ''}</span><span>${s !== null && !rm.simple ? 'WSJF ' + scoreText(i.key) : ''}</span></div></div>`;
  };
  const h = i => { const v = LV(i.key).horizon; return (v === null || v === undefined || v >= rm.columns.length) ? null : v; };
  const pool = items.filter(i => h(i) === null);
  return `<div class="board">
    <div class="col pool" data-col="pool"><h3>À planifier <span class="muted">${pool.length}</span></h3>${pool.map(card).join('') || '<p class="muted">Rien à planifier.</p>'}</div>
    ${rm.columns.map((c, n) => { const list = items.filter(i => h(i) === n); return `<div class="col" data-col="${n}"><h3>${esc(c)} <span class="muted">${list.length}</span></h3>${list.map(card).join('')}</div>`; }).join('')}
  </div>`;
}
/* Classement à côté de la frise : un niveau de la hiérarchie (epics, features ou stories), dans
   l'ordre Jira ou WSJF (rankList et workGroups, comme l'onglet WSJF). Affichage seulement : rien n'est écrit dans Jira. */
function rankLevels() {
  const m = new Map();
  Object.values(S.issues).forEach(i => {
    if (i.subtask) return;
    const t = m.get(i.level) || new Map(); t.set(i.type, (t.get(i.type) || 0) + 1); m.set(i.level, t);
  });
  // Libellé : les types du niveau, du plus fréquent au moins fréquent (ex. « Story / Bug »)
  return [...m.entries()].sort((a, b) => b[0] - a[0])
    .map(([level, t]) => ({ level, label: [...t.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr')).map(x => x[0]).join(' / ') }));
}
function rankLevel() {
  const lv = rankLevels(), cur = S.settings.roadmap.rank.level;
  return lv.some(x => x.level === cur) ? cur : (lv[0] ? lv[0].level : 0);
}
const dShort = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(2, 4)}` : '';
function rankHTML() {
  const rk = S.settings.roadmap.rank, level = rankLevel(), wsjfOrder = rk.sort === 'wsjf';
  const items = ordered().filter(i => !i.subtask && i.level === level && (rk.showDone || i.cat !== 'done'));
  // Scores comparables seulement au sein d'une famille (comme l'onglet WSJF) : Epics / Features
  // classées ensemble, Stories / Tâches classées à l'intérieur de leur parent
  const big = items.filter(i => famOf(i) === 'big'), work = items.filter(i => famOf(i) !== 'big');
  const groups = [...(big.length ? [{ grp: null, ...rankList(big, rk.sort) }] : []), ...(work.length ? workGroups(work, rk.sort) : [])];
  const prog = level >= 1, cols = prog ? 7 : 6;
  const rows = groups.map(g => (g.grp === null ? '' : grpHead(g.grp, g.list.length, cols)) + g.list.map(i => {
    const jr = g.jiraRank.get(i.key), d = itemDates(i), p = prog ? progress(i.key) : null;
    const dates = d.s && d.e ? `<span ${d.est ? 'class="muted" title="Dates estimées d’après la release et la vélocité"' : d.rollup ? 'class="muted" title="Dates déduites des enfants"' : ''}>${dShort(d.s)} → ${dShort(d.e)}</span>` : '<span class="muted" title="Sans dates">–</span>';
    // Type visible d'un coup d'œil : badge coloré et liseré de la même couleur à gauche de la ligne
    return `<tr data-tc="${typeClass(i)}"${grpAttr(g)}>
      <td>${wsjfOrder ? wRankHTML(jr, g.wRank.get(i.key)) : `<span class="muted">${jr}</span>`}</td>
      <td class="key"><button class="link key" data-act="open" data-key="${esc(i.key)}">${esc(i.key)}</button></td>
      <td>${typeBadge(i)} ${esc(i.summary)}</td>
      <td>${stBadge(i)}</td>
      <td class="score" data-score="${esc(i.key)}">${scoreHTML(i.key)}</td>
      <td class="dates">${dates}</td>
      ${prog ? `<td class="pct" ${p ? `title="${p.done}/${p.total}"` : ''}>${p ? `${p.pct} %` : '<span class="muted">–</span>'}</td>` : ''}
    </tr>`;
  }).join('')).join('');
  return `<aside class="rm-rank" id="rm-rank" aria-label="Classement">
    <h3>Classement <span class="muted">${items.length}</span></h3>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="Niveau">
        ${rankLevels().map(x => `<button class="${x.level === level ? 'on' : ''}" data-act="rm-rank-set" data-k="level" data-v="${x.level}" title="${esc(x.label)}">${esc(short(x.label, 28))}</button>`).join('')}
      </div>
      <div class="seg" role="group" aria-label="Ordre">
        <button class="${wsjfOrder ? '' : 'on'}" data-act="rm-rank-set" data-k="sort" data-v="jira">Ordre Jira</button>
        <button class="${wsjfOrder ? 'on' : ''}" data-act="rm-rank-set" data-k="sort" data-v="wsjf">Ordre WSJF</button>
      </div>
      <label class="chk"><input type="checkbox" data-rmrank="showDone" ${rk.showDone ? 'checked' : ''}> Inclure les tickets terminés</label>
    </div>
    <div class="tablewrap"><table class="grid">
      <thead><tr><th title="${wsjfOrder ? 'Rang selon le score WSJF, et écart avec le rang Jira' : 'Rang dans le backlog Jira'}">${wsjfOrder ? 'Rang WSJF' : 'Rang Jira'}</th><th>Clé</th><th>Résumé</th><th>Statut</th><th>WSJF</th><th title="Dates sur la roadmap">Dates</th>${prog ? '<th title="Stories terminées">Avanc.</th>' : ''}</tr></thead>
      <tbody>${rows || `<tr><td colspan="${prog ? 7 : 6}" class="empty">Aucun ticket à ce niveau.</td></tr>`}</tbody>
    </table></div>
    <p class="muted" style="margin:8px 0 0">${work.length ? 'Stories / Tâches classées à l’intérieur de leur parent. ' : ''}Cliquez sur une clé pour modifier ses notes WSJF ou ses dates. L’ordre du backlog Jira n’est jamais modifié.</p>
  </aside>`;
}
// Après une modification dans le tiroir : le classement suit sans redessiner la frise
function paintRank() { const el = $('#rm-rank'); if (el) { invalidateModel(); el.outerHTML = rankHTML(); } }
/* ---- Barre d'outils : menus déroulants (« Affichage ▾ », « Exporter ▾ », ▾ des jalons) ----
   <details> natifs, comme ailleurs dans Prism ; un seul ouvert à la fois, fermés par un clic à côté, par Échap ou par le
   choix d'une action. Leur état survit au rendu (un réglage de « Affichage » redessine la page sans refermer le menu). */
const RM_MENU = {};
function rmMenuHTML(name, summary, body, attrs = '', cls = '') {
  return `<details class="rm-menu ${cls}" data-menu="${name}"${RM_MENU[name] ? ' open' : ''}><summary class="btn" ${attrs}>${summary}</summary><div class="rm-pop">${body}</div></details>`;
}
function rmMenusClose(keep) {
  $$('details.rm-menu[open]').forEach(d => { if (d !== keep) { d.open = false; RM_MENU[d.dataset.menu] = false; } });
}
document.addEventListener('click', e => {
  const d = e.target.closest('details.rm-menu');
  rmMenusClose(d && !e.target.closest('.rm-pop [data-act]') ? d : null);
});
document.addEventListener('keydown', e => {
  const d = e.key === 'Escape' && $('details.rm-menu[open]');
  if (!d) return;
  e.stopImmediatePropagation(); rmMenusClose(); $('summary', d).focus();
}, true);
// Réglages moins fréquents : période, dépendances, terminés, vue parties prenantes, types ; le nombre de réglages
// différents de ceux par défaut s'affiche sur le bouton
function rmDisplayHTML(rm, types, tl) {
  const byDefault = typesPresent().filter(x => x.level >= 1).map(x => x.name), same = (a, b) => [...a].sort().join('\n') === [...b].sort().join('\n');
  const n = [tl && (rm.from || rm.to), tl && !rm.deps, !rm.showDone, rm.simple, !same(types, byDefault)].filter(Boolean).length;
  const body = `${tl ? `<div class="rm-row"><span class="muted">Période</span>
      <label class="chk">Du <input type="month" data-rmsel="from" value="${esc(rm.from)}"></label>
      <label class="chk">au <input type="month" data-rmsel="to" value="${esc(rm.to)}"></label></div>` : ''}
    <div class="rm-row">${tl ? `<label class="chk"><input type="checkbox" data-rmopt="deps" ${rm.deps ? 'checked' : ''}> Dépendances</label>` : ''}
      <label class="chk"><input type="checkbox" data-rmopt="showDone" ${rm.showDone ? 'checked' : ''}> Afficher les terminés</label>
      <label class="chk" title="Masque les clés, l’avancement et les scores : idéal pour les parties prenantes"><input type="checkbox" data-rmopt="simple" ${rm.simple ? 'checked' : ''}> Vue parties prenantes</label></div>
    <div class="rm-row chips"><span class="muted">Types affichés :</span>
      ${typesPresent().map(t => `<label class="chk"><input type="checkbox" data-rmtype="${esc(t.name)}" ${types.includes(t.name) ? 'checked' : ''}> ${typeBadge({ type: t.name, level: t.level })}</label>`).join('')}</div>`;
  return rmMenuHTML('display', `Affichage${n ? ` <span class="rm-n">${n}</span>` : ''} ▾`, body,
    `title="${esc(`${tl ? 'Période, dépendances, ' : ''}tickets terminés, vue parties prenantes, types affichés${n ? ` · ${n} réglage(s) modifié(s)` : ''}`)}"`, 'rm-display');
}

/* ---- Aide « Comment ça marche » (fenêtre générique helpModal de discovery.js) ----
   Même composant et mêmes classes (disc-help-*, action disc-help-sec) que l'aide de la fiche de cadrage et du WSJF.
   Contenu statique ; les libellés repris sont ceux de l'onglet : les garder alignés. */
const rmHelpBtn = sec => `<button type="button" class="btn small disc-help-btn" data-act="rm-help"${sec ? ` data-sec="${sec}"` : ''} title="Les vues, les dates, les releases, les jalons, l’export…">Comment ça marche ?</button>`;
function rmHelpSections() {
  const tip = html => `<p class="disc-help-tip">${html}</p>`;
  return [
    ['views', 'Les deux vues', `<dl class="disc-help-dl"><dt>Chronologie</dt><dd>Une frise : une ligne par Epic / Feature, une barre de sa date de début à sa date de fin, sur une échelle « Mois », « Trimestres » ou « PI » (cadence des PI dans Réglages). Le trait rouge marque « Aujourd’hui » ; le pourcentage à côté du titre, la part des stories terminées.</dd>
      <dt>Maintenant / Ensuite / Plus tard</dt><dd>Des colonnes, sans dates : glissez les cartes de « À planifier » vers une colonne, ou d’une colonne à l’autre. Près du haut ou du bas de la fenêtre, la page défile toute seule.</dd></dl>
      <p>Le bouton « Classement » ajoute, à côté de l’une ou l’autre vue, le classement des epics, features ou stories dans l’ordre Jira ou WSJF.</p>
      ${tip('<b>Rien n’est écrit dans Jira</b> depuis la roadmap : dates ajustées, jalons, releases et colonnes restent dans Prism (sauvegardes et synchronisation entre postes comprises).')}`, 'Lire la roadmap'],
    ['dates', 'Dates Jira et dates Prism', `<p>La <b>fin</b> d’une barre vient de Jira : la « Date d’échéance », sinon la date de sa version. Le <b>début</b> n’est jamais lu dans Jira : c’est vous qui le placez sur la roadmap. Une Epic sans dates prend l’enveloppe de ses Features datées.</p>
      <p>Une seule date connue (l’échéance, sans début placé) : un <b>repère</b> ◆ à cette date, sans barre. Tirez-le vers la gauche pour placer le début : la barre apparaît, et sa fin suit toujours l’échéance Jira. Vous pouvez aussi saisir le début dans le détail du ticket (« Début sur la roadmap »). Une date ajustée dans Prism (en glissant la barre, ou dans le détail : « Début sur la roadmap », « Fin sur la roadmap ») prend le pas sur Jira ; le symbole ✎ la signale au bout de la barre.</p>
      ${tip('<b>Revenir à Jira :</b> dans le détail du ticket, « Revenir aux dates Jira ». Une date modifiée dans Jira ne remplace pas une date ajustée dans Prism tant que vous ne revenez pas aux dates Jira.')}`, 'Lire la roadmap'],
    ['est', 'Barres estimées', `<p>Une barre <b>hachurée</b> est une estimation : l’Epic / Feature n’a pas de dates dans Jira, mais elle est rattachée à une release. Prism la place d’après la vélocité de la prévision de release et ses points restants ; les releases s’enchaînent dans leur ordre.</p>
      <p>Il faut des stories estimées, une vélocité connue et au moins une story en cours ou terminée. Tant qu’aucune n’a démarré, la ligne reste sur la frise avec la mention « Travaux non démarrés », sans barre. Le survol de la barre dit pourquoi ses dates sont estimées.</p>
      ${tip('Glisser une barre estimée la fixe : ses dates deviennent des dates Prism (✎) et ne suivent plus la vélocité.')}`, 'Lire la roadmap'],
    ['deps', 'Dépendances', `<p>Les flèches relient un prérequis au ticket qu’il bloque :</p>
      <ul class="disc-help-ul"><li><b>trait plein</b> : lien « bloque » lu dans Jira ;</li><li><b>pointillés</b> : dépendance ajoutée dans Prism, depuis le détail du ticket (« Ajouter : dépend de… ») ;</li>
      <li><b>en rouge</b> : conflit de dates, le ticket démarre avant la fin de son prérequis.</li></ul>
      <p>Pour les masquer : « Affichage ▾ », case « Dépendances ».</p>`, 'Lire la roadmap'],
    ['groups', 'Regroupements', `<p>« Regrouper par » range les lignes en bandeaux : ${GROUPS.map(([, l]) => `« ${esc(l)} »`).join(', ')}.</p>
      <p>Par release (le choix par défaut) : un bandeau par release, dans leur ordre, puis « Sans release » ; dans un bandeau, les lignes sont rangées par date de début. « Objectif (outil) » reprend le champ « Objectif / thème » du détail du ticket.</p>`, 'Lire la roadmap'],
    ['drag', 'Déplacer et étirer', `<ul class="disc-help-ul"><li><b>Glisser le milieu d’une barre</b> la déplace : même durée, nouvelles dates.</li>
      <li><b>Tirer un bord</b> change seulement le début (bord gauche) ou la fin (bord droit).</li>
      <li><b>Un clic sans glisser</b> ouvre le détail du ticket, comme un clic sur son titre dans la colonne de gauche.</li></ul>
      <p>Les nouvelles dates s’affichent pendant le glisser et sont gardées dans Prism (✎).</p>`, 'Planifier'],
    ['undated', 'Sans dates', `<p>Sous la frise, « Sans dates » liste les Epics / Features sans aucune date (ni dans Jira, ni dans Prism, ni estimée). Trois façons de les placer :</p>
      <ul class="disc-help-ul"><li><b>« Placer sur la frise »</b> : une barre de 8 semaines à partir d’aujourd’hui, à déplacer et étirer ensuite ;</li>
      <li><b>le menu « Release »</b> de la ligne : rattachée à une release, elle reçoit une barre estimée dès que ses travaux ont démarré ;</li>
      <li><b>des dates dans Jira</b>, puis une nouvelle lecture du backlog.</li></ul>`, 'Planifier'],
    ['releases', 'Releases et jalons', `<p><b>Releases</b> (MVP, Release 2…) : créées avec « Gérer les releases » (panneau « Prévision de release » ou story map). Rattachez-y une Epic / Feature avec le menu « Release » au bout de sa ligne (« ↳ MVP » : release héritée de son Epic), dans son détail ou dans le tableau de prévision. Une release datée s’affiche en jalon ; un clic dessus change son nom, sa date prévue et sa date de livraison.</p>
      <p><b>Clôturer une release</b> : elle n’est jamais terminée toute seule. Une fois toutes ses Epics / Features terminées, saisissez sa <b>date de livraison</b> (« Clôturer » dans la prévision, « Gérer les releases » ou la fenêtre de son jalon) : elle passe à « Terminée », son jalon se place à cette date ; seule une Epic / Feature terminée peut encore y être rattachée, après confirmation, pour corriger une fausse manipulation. Effacer la date de livraison la rouvre.</p>
      <p>Une Epic / Feature <b>terminée</b> (statut Jira terminé, ou toutes ses stories terminées) garde sa release : son menu « Release » est inactif (« Terminée : rattachement figé »).</p>
      <p><b>Jalons</b> : « + Jalon » (date, libellé, type : ${MS_KINDS.map(esc).join(', ')}) ; un clic sur un jalon le modifie ou le supprime. Le ▾ à côté de « + Jalon » propose « Versions Jira → jalons » : un jalon par version Jira ayant une date de livraison.</p>
      ${tip('Un jalon qui porte le nom d’une release devient sa date prévue : pas de doublon.')}`, 'Planifier'],
    ['forecast', 'Prévision de release', `<p>Le bouton « Prévision de release » ouvre, sous la roadmap, le panneau qui répond à « tient-on la release ? » : pour chaque release et chacune de ses Epics / Features, la date probable d’après la vélocité, comparée à la date prévue, avec un voyant.</p>
      <p>Date prévue d’une Epic / Feature : son champ « Date d’échéance » dans Jira. S’il est vide, une alerte demande de le renseigner dans Jira (puis relisez le backlog) ; la date prévue de sa release sert en attendant.</p>
      <p>Toutes ses Epics / Features terminées, une release est « <b>Prête à clôturer</b> » : « Clôturer » demande sa date de livraison. « Clôturer » reste inactif tant qu’une de ses Epics / Features est ouverte (l’infobulle dit combien). Clôturée, elle affiche « Livrée le … » et « Terminée » ; un ticket rouvert dans Jira après la livraison est signalé (« ${ico('warn')} Rouverte après livraison »), sans rouvrir la release. Les Epics / Features terminées ont leur ligne sur fond vert. Sur la frise, une release clôturée a son jalon et son bandeau en vert, avec « ✓ Terminée » ; une Epic / Feature terminée a sa barre (ou son repère) en vert et une coche ✓, sur la frise et dans la colonne de gauche, avec dessous sa date de clôture Jira (« Clôturée le … », champ « Résolu »), ou « À clôturer dans Jira » si seules ses stories sont terminées.</p>
      <p>Le détail du calcul est dans le panneau lui-même (« Comment c’est calculé ? »). Le même calcul place les barres estimées de la frise.</p>`, 'Planifier'],
    ['simple', 'Vue parties prenantes', `<p>« Affichage ▾ », case « Vue parties prenantes » : la roadmap masque les clés Jira, l’avancement, les scores et les menus « Release ». Il reste les titres, les barres et les jalons.</p>
      <p>Pour une réunion, un écran partagé, ou avant d’exporter et d’imprimer : l’export reprend cette vue.</p>`, 'Partager'],
    ['export', 'Export et impression', `<p>« Exporter ▾ » :</p>
      <ul class="disc-help-ul"><li><b>« Exporter en HTML »</b> : une page autonome (roadmap-date.html), lisible sans Prism, à envoyer ou à archiver ;</li>
      <li><b>« Imprimer / PDF »</b> : ouvre la roadmap dans une nouvelle fenêtre et lance l’impression ; choisissez « Enregistrer au format PDF » pour un PDF. Autorisez les fenêtres pop-up si rien ne s’ouvre.</li></ul>
      <p>Les deux reprennent ce qui est affiché : vue, échelle, période, regroupement, types et vue parties prenantes, sans les menus ni le classement.</p>`, 'Partager'],
    ['errors', 'Erreurs courantes', `<ul class="disc-help-ul"><li><b>Croire que glisser une barre modifie Jira</b> : non, la date reste dans Prism (✎). Prévenez l’équipe, ou reportez-la dans Jira vous-même.</li>
      <li><b>Oublier une date ajustée</b> : elle prend le pas sur Jira. Repérez le ✎ et utilisez « Revenir aux dates Jira ».</li>
      <li><b>Chercher un ticket absent</b> : type décoché, ticket terminé masqué ou période trop courte dans « Affichage ▾ », ou ticket dans « Sans dates ». Sous la frise, « n élément(s) hors de la période affichée » le signale.</li>
      <li><b>Attendre une barre estimée</b> sans stories estimées, sans vélocité ou sans aucune story démarrée.</li>
      <li><b>Exporter la vue complète</b> pour des parties prenantes : cochez d’abord « Vue parties prenantes ».</li>
      <li><b>Laisser une période figée</b> (« Du… au… ») : les nouveaux tickets peuvent en sortir. Videz-la pour revenir à la période automatique.</li></ul>`, 'Repères'],
  ];
}
function rmHelp(start) { helpModal('rm-help', 'Roadmap : comment ça marche', rmHelpSections(), start); }
function viewRoadmap() {
  if (!S.order.length) return pageNeedJira({ title: 'Roadmap', help: rmHelpBtn(''), sub: 'Planifiez vos Epics et Features dans le temps, par release et par jalon.' });
  const rm = S.settings.roadmap, types = rmTypes();
  let body;
  if (rm.view === 'timeline') {
    const m = lastModel = tlModel(tlAvail);
    body = (m.rows.length ? tlHTML(m, true) : `<div class="empty">Aucun élément daté dans la période.${m.undated.length ? ' Planifiez les éléments ci-dessous.' : ''}</div>`) + legendHTML() +
      (m.outside ? `<p class="muted">${m.outside} élément(s) hors de la période affichée.</p>` : '') +
      (m.undated.length ? `<div id="rm-undated"><h3 style="margin-top:18px">Sans dates <span class="muted">(${m.undated.length})</span></h3>
        <p class="sub">À placer sur la frise, ou à rattacher à une release pour une barre estimée. ${rmHelpBtn('undated')}</p>
        <div class="tablewrap"><table class="grid"><tbody>${m.undated.map(r => `<tr><td>${typeBadge(r.i)}</td><td class="key">${esc(r.i.key)}</td>
          <td><button class="link" data-act="open" data-key="${esc(r.i.key)}">${esc(r.i.summary)}</button></td><td>${stBadge(r.i)}</td>
          <td>${r.i.level >= 1 ? relSelectHTML(r.i, `class="rm-rel" data-rmrel="${esc(r.i.key)}"`, true) : ''}</td>
          <td style="text-align:right"><button class="btn small" data-act="tl-place" data-key="${esc(r.i.key)}">Placer sur la frise</button></td></tr>`).join('')}</tbody></table></div></div>` : '');
  } else body = boardHTML();
  const tl = rm.view === 'timeline';
  // En-tête : titre modifiable, actions de la roadmap, aide ; puis, dans la carte, la rangée d'affichage (vue, échelle, regroupement)
  const head = pageHead({ topClass: 'rm-tb',
    titleHtml: `<h2 class="page-head-title"><input type="text" data-rm="title" value="${esc(rm.title)}" aria-label="Titre de la roadmap" title="Titre de la roadmap (repris à l’export) : cliquez pour le modifier"></h2>`,
    actions: `<span class="rm-btns" role="group" aria-label="Jalons"><button class="btn" data-act="ms-new">+ Jalon</button>${rmMenuHTML('ms', '▾',
        '<button class="rm-item" data-act="ms-versions" title="Créer un jalon pour chaque version Jira ayant une date de livraison">Versions Jira → jalons</button>',
        'title="Autres actions sur les jalons" aria-label="Autres actions sur les jalons"', 'right')}</span>
      <button class="btn" data-act="fc-toggle" aria-pressed="${S.settings.forecast.show ? 'true' : 'false'}" title="Date probable de chaque release et version Jira, d’après la vélocité (cliquez de nouveau pour la masquer)">${S.settings.forecast.show ? '✓ ' : ''}Prévision de release</button>
      <button class="btn" data-act="rm-rank" aria-pressed="${rm.rank.show ? 'true' : 'false'}" title="Classe les epics ou les stories, dans l’ordre Jira ou WSJF, à côté de la roadmap (cliquez de nouveau pour le masquer)">${rm.rank.show ? '✓ ' : ''}Classement</button>
      ${rmMenuHTML('export', 'Exporter ▾',
        '<button class="rm-item" data-act="rm-export" title="Page HTML autonome, à envoyer ou à archiver">Exporter en HTML</button><button class="rm-item" data-act="rm-print" title="Ouvre l’impression : choisissez « Enregistrer au format PDF » pour un PDF">Imprimer / PDF</button>',
        'title="Exporter la roadmap affichée en HTML, l’imprimer ou l’enregistrer en PDF"', 'right')}`,
    help: rmHelpBtn(tl ? '' : 'views'),
    sub: `<span class="rm-hint">${tl ? 'Glissez ou étirez une barre pour changer ses dates.' : 'Glissez les cartes entre les colonnes.'}</span>` });
  return `${head}
  <section class="panel">
    <div class="toolbar rm-tb">
      <div class="seg" role="group" aria-label="Vue">
        <button class="${tl ? 'on' : ''}" data-act="rm-set" data-k="view" data-v="timeline">Chronologie</button>
        <button class="${tl ? '' : 'on'}" data-act="rm-set" data-k="view" data-v="board">Maintenant / Ensuite / Plus tard</button>
      </div>
      ${tl ? `
      <div class="seg" role="group" aria-label="Échelle">
        ${[['month', 'Mois'], ['quarter', 'Trimestres'], ['pi', 'PI']].map(([v, l]) => `<button class="${rm.scale === v ? 'on' : ''}" data-act="rm-set" data-k="scale" data-v="${v}">${l}</button>`).join('')}
      </div>
      <label class="chk">Regrouper par <select data-rmsel="group">${GROUPS.map(([v, l]) => `<option value="${v}" ${rm.group === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
      ${rmDisplayHTML(rm, types, tl)}
    </div>
    ${rm.rank.show ? `<div class="rm-split"><div class="rm-main">${body}</div>${rankHTML()}</div>` : body}
  </section>
  ${S.settings.forecast.show ? forecastHTML() : ''}`;
}
function bindRoadmap(v) {
  $$('details.rm-menu', v).forEach(d => d.addEventListener('toggle', () => { RM_MENU[d.dataset.menu] = d.open; }));
  const sc = $('#tl-scroll', v);
  if (sc) {
    // Largeur du cadre changée (premier affichage, fenêtre, panneau « Classement ») : frise recalculée pour le remplir
    // (la même date reste au bord gauche)
    if (Math.abs(sc.clientWidth - tlAvail) > 1) {
      const ppd0 = lastModel.ppd; tlAvail = sc.clientWidth; render();
      if (tlScroll !== null && lastModel.ppd !== ppd0) { tlScroll = tlScroll * lastModel.ppd / ppd0; const sc2 = $('#tl-scroll'); if (sc2) sc2.scrollLeft = tlScroll; }
      return;
    }
    if (tlScroll === null) { const t = todayS(); tlScroll = lastModel && t >= lastModel.lo && t <= lastModel.hi ? Math.max(0, lastModel.X(t) - sc.clientWidth * 0.35) : 0; }
    sc.scrollLeft = tlScroll;
    sc.addEventListener('scroll', () => { tlScroll = sc.scrollLeft; });
    sc.addEventListener('pointerdown', e => {
      const bar = e.target.closest('.bar[data-bar]'); if (!bar || e.button !== 0) return;
      e.preventDefault();
      const key = bar.dataset.bar, m = lastModel, r = m.rows.find(x => x.i.key === key);
      // Repère (une seule date) : il s'étire du côté de la date manquante
      const mode = r.pt ? (r.ptAt === 'e' ? 'l' : 'r') : e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'm';
      const x0 = e.clientX, left0 = r.pt ? m.X(r.s) : parseFloat(bar.style.left), w0 = r.pt ? m.ppd : parseFloat(bar.style.width), len = d2n(r.e) - d2n(r.s);
      let ds = 0, de = 0, moved = false;
      bar.setPointerCapture(e.pointerId);
      const mv = ev => {
        const dd = Math.round((ev.clientX - x0) / m.ppd);
        if (Math.abs(ev.clientX - x0) > 3) { moved = true; bar.classList.remove('pt', 'narrow'); }   // le repère devient une barre pendant le geste
        if (mode === 'm') { ds = de = dd; } else if (mode === 'l') { ds = Math.min(dd, len); de = 0; } else { de = Math.max(dd, -len); ds = 0; }
        bar.style.left = (left0 + ds * m.ppd) + 'px';
        bar.style.width = Math.max(8, w0 + (de - ds) * m.ppd) + 'px';
        bar.title = `${frDate(addDays(r.s, ds))} → ${frDate(addDays(r.e, de))}`;
      };
      const up = () => {
        bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up);
        if (!moved) return openDrawer(key);
        // Seul le bord tiré est enregistré dans Prism : la fin venue de Jira (échéance, version) reste suivie ; dates
        // déduites (enfants, estimation) : les deux sont fixées
        const l = L(key), ns = addDays(r.s, ds), ne = addDays(r.e, de);
        if (mode !== 'r' || l.start || !r.pt) l.start = ns;
        if (mode !== 'l' || l.end || r.rollup || r.est) l.end = ne;
        save(); render(); toast(`${key} : ${frDate(ns)} → ${frDate(ne)}`, 'ok');
      };
      bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up);
    });
  }
  let dragKey = null;
  $$('[data-card]', v).forEach(c => c.addEventListener('dragstart', e => { dragKey = c.dataset.card; e.dataTransfer.setData('text/plain', dragKey); dragScroll($('.board', v)); }));
  $$('.board [data-col]', v).forEach(col => {
    col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('drag-over'); });
    col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
    col.addEventListener('drop', e => {
      e.preventDefault(); col.classList.remove('drag-over');
      if (!dragKey) return;
      L(dragKey).horizon = col.dataset.col === 'pool' ? null : +col.dataset.col;
      save(); render();
    });
  });
}

function roadmapExport() {
  const rm = S.settings.roadmap;
  let inner;
  if (rm.view === 'timeline') { const m = tlModel(); inner = (m.rows.length ? tlHTML(m, false) : '<p>Aucun élément daté.</p>') + legendHTML(); }
  else inner = boardHTML().replace(/draggable="true"/g, '').replace(/<button class="link"[^>]*>(.*?)<\/button>/g, '$1');
  return exportDoc(rm.title, inner);
}
function msModal(ms) {
  const isNew = !ms;
  ms = ms || { id: uid(), date: todayS(), label: '', kind: 'Release' };
  const m = modal(isNew ? 'Nouveau jalon' : 'Modifier le jalon', `
    <div class="grid3"><div><label class="f">Date</label><input type="date" class="f-input" id="ms-date" value="${esc(ms.date)}"></div>
    <div><label class="f">Libellé</label><input type="text" class="f-input" id="ms-label" value="${esc(ms.label)}" placeholder="ex. Release 2.0"></div>
    <div><label class="f">Type</label><select class="f-input" id="ms-kind">${MS_KINDS.map(k => `<option ${ms.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></div></div>`, [
    ...(isNew ? [] : [{ label: 'Supprimer', cls: 'danger', act: () => { S.milestones = S.milestones.filter(x => x.id !== ms.id); save(); render(); } }]),
    { label: 'Annuler' },
    { label: 'Enregistrer', cls: 'primary', act: () => {
      const date = $('#ms-date', m).value, label = $('#ms-label', m).value.trim();
      if (!isDate(date) || !label) { toast('Indiquez une date et un libellé', 'err'); return false; }
      // Nom d'une release : c'est sa date prévue (pas de jalon en double)
      const rel = relByName(label);
      if (rel) {
        rel.date = date; S.milestones = S.milestones.filter(x => x.id !== ms.id);
        save(); render(); toast(`Date prévue de la release ${rel.name} : ${frDate(date)}`, 'ok'); return;
      }
      Object.assign(ms, { date, label, kind: $('#ms-kind', m).value });
      if (isNew) S.milestones.push(ms);
      save(); render();
    } },
  ]);
}
function versionsToMilestones() {
  const vs = new Map();
  Object.values(S.issues).forEach(i => (i.fixVersions || []).forEach(v => { if (isDate(v.date)) vs.set(v.name, v.date); }));
  let n = 0;
  vs.forEach((date, name) => {
    if (relByName(name)) return;   // release du même nom : la date de la version est déjà son jalon
    const ex = S.milestones.find(m => m.fromVersion === name);
    if (ex) { ex.date = date; return; }
    S.milestones.push({ id: uid(), date, label: name, kind: 'Release', fromVersion: name }); n++;
  });
  save(); render();
  toast(vs.size ? `${n} jalon(s) créé(s) depuis les versions Jira` : 'Aucune version Jira avec date de livraison', vs.size ? 'ok' : 'err');
}
