/* Prism — Séance de présentation (Sprint planning et Sprint review) : plein écran, étape par étape, puis document de fin de séance. */
'use strict';

/* =====================================================================
   « Présenter » : le PO conduit la séance en plein écran, étape par étape (flèches gauche et droite, barre d'étapes, Échap pour quitter), comme le
   mode présentation du Refinement (refShow, refinement.js : plein écran du navigateur par fullscreenOn, calque .ref-show).
   Le Sprint planning reste centré sur la valeur et la planification (objectif et valeur visée, capacité, tickets proposés par
   valeur, releases et roadmap) ; la Sprint review sur le feedback et les indicateurs (objectif et démonstration, indicateurs
   de Pilotage, retours recueillis en direct, impact sur les releases). La dernière étape, « Clôture », produit le document de
   la séance : copie du résumé, page HTML autonome, impression / PDF.
   Tout est calculé sur les données de l'onglet (plModel, rvModel, relRows, metCards) : aucune donnée nouvelle dans S, aucun appel
   à Jira ni à l'IA. Les retours de la review saisis ici sont ceux de l'onglet (rvFbAdd). Séance validée (plLocked / rvLocked) :
   lecture seule. « Valider la séance » reste l'action existante (plCommit / rvValidate), sans changer ses confirmations.
   État de la présentation (SEA) : en mémoire seulement, jamais dans S ni dans les sauvegardes.
   ===================================================================== */
const SEA = { kind: '', step: 0, demo: 0, mem: {}, t0: 0, timer: 0 };   // 'planning' | 'review' ou '' ; étape ; ticket montré ; étape quittée par séance ; début et minuteur
const SEA_STEPS = {
  planning: [['goal', 'Objectif et valeur'], ['cap', 'Capacité'], ['tickets', 'Tickets proposés'], ['rel', 'Releases et roadmap'], ['end', 'Clôture']],
  review: [['intro', 'Ordre du jour'], ['met', 'Indicateurs'], ['demo', 'Objectif et démo'], ['fb', 'Retours'], ['rel', 'Impact sur les releases'], ['end', 'Clôture']],
};
const SEA_TITLE = { planning: 'Sprint planning', review: 'Sprint review' };
const seaSteps = () => SEA_STEPS[SEA.kind] || [];
const seaSprint = () => SEA.kind === 'planning' ? plCur() : SEA.kind === 'review' ? rvCur() : null;
const seaLocked = s => SEA.kind === 'planning' ? plLocked(plOf(s.name)) : rvLocked(rvOf(s.name));
const seaMemKey = (kind, s) => kind + '|' + (s ? s.name : '');
// Bouton « Présenter » de l'en-tête de l'onglet (seulement quand un sprint est affiché)
const seaBtn = (kind, on) => on ? `<button class="btn primary" data-act="sea-start" data-kind="${kind}" title="Présenter la séance en plein écran, étape par étape (flèches gauche et droite, Échap pour quitter)">Présenter</button>` : '';

/* ---- Navigation ---- */
function seaTick() {
  const el = $('#sea-time'); if (!el || !SEA.t0) return;
  const n = Math.max(0, Math.floor((Date.now() - SEA.t0) / 1000)), p = v => String(v).padStart(2, '0');
  el.textContent = n >= 3600 ? `${Math.floor(n / 3600)}:${p(Math.floor(n / 60) % 60)}:${p(n % 60)}` : `${p(Math.floor(n / 60))}:${p(n % 60)}`;
}
function seaFocusTitle() { const t = $('#sea-title'); if (t) t.focus({ preventScroll: true }); }
function seaStart(kind) {
  if (kind !== 'planning' && kind !== 'review') return;
  const s = kind === 'planning' ? plCur() : rvCur(); if (!s) return;
  SEA.kind = kind; SEA.step = Math.min(SEA.mem[seaMemKey(kind, s)] || 0, SEA_STEPS[kind].length - 1); SEA.demo = 0; SEA.t0 = Date.now();
  clearInterval(SEA.timer); SEA.timer = setInterval(seaTick, 1000);
  render(); fullscreenOn(); seaTick(); seaFocusTitle();
}
// Arrêt sans affichage : changement d'onglet pendant la présentation (render), ou sortie du plein écran
function seaReset() {
  if (!SEA.kind) return;
  const s = seaSprint(); if (s) SEA.mem[seaMemKey(SEA.kind, s)] = SEA.step;
  SEA.kind = ''; clearInterval(SEA.timer); SEA.timer = 0; SEA.t0 = 0;
}
function seaOff() {
  if (!SEA.kind) return;
  const kind = SEA.kind; seaReset(); fullscreenOff(); render();
  const b = $(`[data-act="sea-start"][data-kind="${kind}"]`); if (b) b.focus();
}
function seaGo(i) {
  const n = seaSteps().length; i = Math.max(0, Math.min(n - 1, Math.floor(i))); if (!SEA.kind || i === SEA.step) return;
  SEA.step = i; const s = seaSprint(); if (s) SEA.mem[seaMemKey(SEA.kind, s)] = i;
  render(); const v = $('#sea'); if (v) v.scrollTop = 0; seaTick(); seaFocusTitle();
}
const seaStep = d => seaGo(SEA.step + d);
function seaDemo(i) {
  const s = seaSprint(); if (!s || SEA.kind !== 'review') return;
  const n = rvModel(s).done.length; SEA.demo = Math.max(0, Math.min(n - 1, Math.floor(i)));
  render(); const b = $(`#sea [data-act="sea-demo-go"][data-i="${SEA.demo}"]`); if (b) b.focus();
}

/* ---- Document de fin de séance : sections neutres { h, p: [texte], ul: [texte], table: { head, rows } }, rendues en texte et en HTML ---- */
// Ton (ok, warn, bad) du k-ième élément d'une liste ou d'un tableau : jamais la couleur seule, le texte dit déjà l'état
const seaTone = (tones, k) => (tones && ['ok', 'warn', 'bad'].includes(tones[k])) ? tones[k] : '';
function seaRender(title, secs) {
  secs = secs.filter(x => (x.p && x.p.length) || (x.ul && x.ul.length) || (x.table && x.table.rows.length));
  const text = [title, ...secs.map(x => [x.h, ...(x.p || []), ...(x.ul || []).map(t => '- ' + t), ...(x.table ? x.table.rows.map(r => '- ' + r.join(' · ')) : [])].join('\n'))].join('\n\n');
  const html = secs.map(x => `<section class="sea-sec"><h3>${esc(x.h)}</h3>${(x.p || []).map(t => `<p>${esc(t)}</p>`).join('')}${x.ul && x.ul.length ? `<ul>${x.ul.map((t, k) => `<li${seaTone(x.tones, k) ? ` class="sea-t-${seaTone(x.tones, k)}"` : ''}>${esc(t)}</li>`).join('')}</ul>` : ''}${x.table && x.table.rows.length
    ? `<div class="tablewrap"><table class="grid"><thead><tr>${x.table.head.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${x.table.rows.map((r, k) => { const tn = seaTone(x.table.tones, k); return `<tr>${r.map((c, j) => `<td${tn && j === 1 ? ` class="sea-t-${tn}"` : ''}>${tn && j === 2 && c ? `<span class="met-chip ${tn}">${esc(c)}</span>` : esc(c)}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>` : ''}</section>`).join('');
  return { title, text, html };
}
const seaDates = s => s.start || s.end ? ` (${s.start ? frDate(s.start) : '?'} au ${s.end ? frDate(s.end) : '?'})` : '';
const seaTicket = i => `${i.key} ${i.summary}`;
// Epics / Features des tickets, avec leur nombre de tickets et leurs points : la valeur que le sprint apporte
function seaEpics(list) {
  return sprCascade(list).flatMap(g => g.epics).map(e => ({ f: e.f, n: e.l.length, pts: plSum(e.l) }));
}
const seaEpicTxt = e => `${e.f ? seaTicket(e.f) : 'Sans parent'} : ${plural(e.n, 'ticket')}, ${sprPt(e.pts)}`;
// Releases rattachées aux tickets du sprint : { rel, n, pts, row (prévision de la release ou undefined) }
function seaRelsOf(list) {
  const of = relModel().of, by = new Map(); let none = 0;
  list.forEach(i => { const r = of.get(i.key); if (!r) { none++; return; } const e = by.get(r.id) || { n: 0, pts: 0 }; e.n++; e.pts += num(i.sp) || 0; by.set(r.id, e); });
  const rows = J().fields.sp ? rvRels() : [];
  return { none, l: S.slices.filter(r => by.has(r.id)).map(r => Object.assign({ rel: r, row: rows.find(x => x.sc.rel.id === r.id) }, by.get(r.id))) };
}
const seaRelTxt = x => `${x.rel.name} : ${plural(x.n, 'ticket')} dans ce sprint (${sprPt(x.pts)})${x.row ? ' · ' + rvRelTxt(x.row) : ''}`;
// Jalons de la roadmap des 60 prochains jours (les releases sont dans leur propre section)
function seaMilestones() {
  const t = todayS(), hi = addDays(t, 60);
  return (S.milestones || []).filter(m => isDate(m.date) && m.date >= t && m.date <= hi).sort((a, b) => a.date.localeCompare(b.date));
}
const seaMsTxt = m => `${m.label} (${m.kind || 'Jalon'}) : ${frDate(m.date)}`;
const seaGoalOf = (m) => String((m.p && m.p.goal) || m.s.goal || '').trim();

function seaPlSecs(m) {
  const s = m.s, cap = m.cap, hi = cap.high, goal = seaGoalOf(m), len = sprTime(s, todayS()).len;
  const epics = seaEpics(m.sel.map(x => x.i)), rels = seaRelsOf(m.sel.map(x => x.i)), ms = seaMilestones();
  let cum = 0;
  const rows = m.sel.map((x, n) => {
    const i = x.i, sp = num(i.sp); cum += sp || 0;
    const ready = x.why.length ? 'Pas prêt : ' + x.why.map(w => `${w.r.label} (${w.d})`).join(', ') : 'Prêt';
    return [String(n + 1), seaTicket(i), scoreText(i.key) || '—', sp === null ? 'non estimé' : sprPt(sp), `${fcPts(cum)} pts${hi !== null && cum > hi ? ' (au-delà de la capacité)' : ''}`, ready];
  });
  const warn = [m.notReady.length ? `${plural(m.notReady.length, 'ticket')} pas prêt${m.notReady.length > 1 ? 's' : ''} (Definition of Ready) : ${m.notReady.map(x => x.i.key).join(', ')}` : '',
    m.verdict === 'over' ? 'Capacité dépassée' : '', m.unest ? `${plural(m.unest, 'ticket')} non estimé${m.unest > 1 ? 's' : ''} : la charge réelle est plus élevée` : '',
    goal ? '' : 'Objectif du sprint non défini'].filter(Boolean);
  return [
    { h: 'Objectif et valeur visée', p: [goal || 'Objectif à définir'], ul: epics.map(seaEpicTxt) },
    { h: 'Capacité de l’équipe', ul: [hi === null ? 'Capacité inconnue (pas de vélocité)' : `Vélocité moyenne : ${sprVel(cap.v)} points par sprint (${sprVelSrc(cap.v)})`, `Disponibilité de l’équipe : ${cap.avail} %`,
      ...(hi === null ? [] : [`Capacité estimée : ${fcPts(hi)} points`]), `Durée du sprint : ${plural(len, 'jour ouvré')}`,
      `Proposition : ${plural(m.sel.length, 'ticket')}, ${sprPt(m.pts)}${m.verdict ? ' · ' + SPR_VERDICT[m.verdict] : ''}`] },
    { h: 'Tickets retenus, dans l’ordre du backlog', table: { head: ['Rang', 'Ticket', 'WSJF', 'Points', 'Cumul', 'Prêt ?'], rows } },
    { h: 'Releases et roadmap', ul: [...rels.l.map(seaRelTxt), ...(rels.none ? [`${plural(rels.none, 'ticket')} sans release`] : []), ...ms.map(seaMsTxt)] },
    { h: 'Points d’attention', ul: warn },
  ];
}
// Indicateurs de Pilotage affichés en review : ceux des perspectives Prévisibilité, Équipe / flux et Technique / qualité qui ne sont pas masqués (jamais Fonctionnel / valeur) ; collectifs, jamais par personne
const SEA_PERSP = ['predict', 'team', 'tech'];
const seaMets = () => MET_PERSP.filter(([k]) => SEA_PERSP.includes(k)).map(([k, l]) => ({ k, l, cards: metCards(k) })).filter(g => g.cards.length);
const seaMetVal = c => c.res ? String(c.res.value) : c.kind === 'manual' ? 'Aucun relevé' : 'Données insuffisantes';
function seaMetTarget(c) {
  const st = c.setting, op = c.dir === 'up' ? '≥' : '≤', f = v => c.kind === 'manual' ? metFmtVal(v, c.item.unit) : metFr(v) + metUnit(c);
  return [st.target !== null ? `cible ${op} ${f(st.target)}` : '', st.threshold !== null ? `seuil ${f(st.threshold)}` : ''].filter(Boolean).join(', ');
}
function seaRvSecs(m) {
  const s = m.s, r = m.rev || {}, v = (RV_VERDICT.find(x => x[0] === r.verdict) || [])[1], line = i => `${seaTicket(i)}${num(i.sp) === null ? '' : ` (${sprPt(num(i.sp))})`}`;
  const rels = rvRels().map(x => `${x.sc.name} : ${rvRelTxt(x)}`);
  const open = carryModel(m.open).map(x => `${line(x.i)}${x.n ? ` · reporté ${x.n} fois` : ''}${rvDec(m, x.i) ? ` · décision : ${carryLabel(rvDec(m, x.i)).toLowerCase()}` : ' · à décider'}`);
  const mets = seaMets().flatMap(g => g.cards.map(c => [c.label, seaMetVal(c), c.state ? MET_STATE[c.state] : '', seaMetTarget(c)]));
  return [
    { h: 'Objectif et verdict', p: [`Objectif : ${m.goal || 'non défini'}${v ? ` · ${v}` : ' · verdict non saisi'}`, ...(String(r.note || '').trim() ? [String(r.note).trim()] : [])] },
    { h: 'Terminés', p: [`${plural(m.done.length, 'ticket')} terminé${m.done.length > 1 ? 's' : ''} sur ${m.items.length}, ${sprPt(m.pts)}${m.com ? ` · engagement : ${m.comDone} / ${plural(m.com.items.length, 'ticket')}, ${sprPt(m.comPts)}` : ''}`],
      ul: m.done.map(line) },
    { h: 'Indicateurs de Pilotage', table: { head: ['Indicateur', 'Valeur', 'État', 'Cible et seuil'], rows: mets, tones: seaMets().flatMap(g => g.cards.map(c => c.state || '')) } },
    { h: 'Retours des parties prenantes', ul: (r.feedback || []).map(f => `${rvKind(f.kind)} : ${f.text}${f.key ? ` (${f.key})` : ''}`) },
    { h: 'Ce que nous avons appris, nos décisions', ul: rvLearnLines(s) },
    { h: 'Impact sur les releases', ul: rels, tones: rvRels().map(x => x.light === 'late' ? 'bad' : '') },
    { h: 'Non terminés', ul: open },
  ];
}
function seaDoc() {
  const s = seaSprint(); if (!s) return null;
  if (SEA.kind === 'planning') return seaRender(`Sprint planning · ${s.name}${seaDates(s)}`, seaPlSecs(plModel(s)));
  return seaRender(`Sprint review · ${s.name}${seaDates(s)}`, seaRvSecs(rvModel(s)));
}
const seaFile = d => `${SEA.kind === 'planning' ? 'sprint-planning' : 'sprint-review'}-${String((seaSprint() || {}).name || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'sprint'}-${todayS()}`;
const seaPage = d => exportDoc(d.title, d.html, '.sea-sec{margin:0 0 16px} .sea-sec h3{margin:0 0 6px} .sea-sec ul{margin:4px 0 0;padding-left:20px}');
function seaCopy() {
  const d = seaDoc(); if (!d) return;
  copyRich(`<h3>${esc(d.title)}</h3>` + d.html, d.text).then(() => toast('Résumé de la séance copié : collez-le dans un courriel, Teams ou Confluence', 'ok')).catch(() => toast('Copie impossible', 'err'));
}
function seaExport() { const d = seaDoc(); if (d) { download(new Blob([seaPage(d)], { type: 'text/html' }), seaFile(d) + '.html'); toast('Document de la séance exporté', 'ok'); } }
function seaPrint() { const d = seaDoc(); if (d) printDoc(seaPage(d)); }
// « Valider la séance » : l'action existante de l'onglet, avec ses confirmations (plCommit, rvValidate)
function seaValidate() { return SEA.kind === 'planning' ? plCommit() : SEA.kind === 'review' ? rvValidate() : undefined; }

/* ---- Écran ---- */
const seaBig = (label, val, sub = '') => `<div class="sea-fig"><span class="sea-fig-l">${esc(label)}</span><b class="sea-fig-v">${val}</b>${sub ? `<span class="muted">${sub}</span>` : ''}</div>`;
function seaPlGoal(m) {
  const goal = seaGoalOf(m), epics = seaEpics(m.sel.map(x => x.i));
  return `<p class="sea-goal" id="sea-goal">${goal ? `« ${esc(goal)} »` : '<span class="muted">Objectif à définir : saisissez-le dans l’onglet Sprint planning.</span>'}</p>
    <h3>La valeur visée, par ${esc(lvl1Label())} ou Feature</h3>
    ${epics.length ? `<ul class="sea-list" id="sea-epics">${epics.map(e => `<li>${e.f ? `${typeBadge(e.f)} <b>${esc(e.f.key)}</b> ${esc(e.f.summary)}${LV(e.f.key).objective ? ` <span class="chip">${esc(LV(e.f.key).objective)}</span>` : ''}${scoreText(e.f.key) ? ` <span class="muted">· WSJF ${esc(scoreText(e.f.key))}</span>` : ''}` : 'Sans parent'}
      <span class="muted">· ${esc(plural(e.n, 'ticket'))}, ${esc(sprPt(e.pts))}</span></li>`).join('')}</ul>` : '<p class="muted">Aucun ticket proposé pour l’instant : cochez-les dans l’onglet Sprint planning.</p>'}`;
}
function seaPlCap(m) {
  const cap = m.cap, hi = cap.high, t = sprTime(m.s, todayS());
  return `<div class="sea-figs" id="sea-cap">${seaBig('Vélocité moyenne', cap.v.src ? `${esc(sprVel(cap.v))} pts` : 'inconnue', cap.v.src ? esc(sprVelSrc(cap.v)) : 'saisissez-la dans Réglages')}
    ${seaBig('Disponibilité', `${cap.avail} %`, 'absences, congés')}
    ${seaBig('Capacité estimée', hi === null ? 'inconnue' : `${esc(fcPts(hi))} pts`, `sprint de ${esc(plural(t.len, 'jour ouvré'))}`)}
    ${seaBig('Proposé', `${esc(fcPts(m.pts))} pts`, `${esc(plural(m.sel.length, 'ticket'))}${m.verdict ? ` · <span class="spr-v ${m.verdict}">${esc(SPR_VERDICT[m.verdict])}</span>` : ''}`)}</div>
    ${m.unest ? `<p class="muted">${esc(plural(m.unest, 'ticket'))} non estimé${m.unest > 1 ? 's' : ''} : la charge réelle est plus élevée.</p>` : ''}`;
}
function seaPlTickets(m) {
  if (!m.sel.length) return '<p class="muted">Aucun ticket proposé pour l’instant : cochez-les dans l’onglet Sprint planning.</p>';
  const hi = m.cap.high; let cum = 0;
  const rows = m.sel.map((x, n) => {
    const i = x.i, sp = num(i.sp); cum += sp || 0;
    const over = hi !== null && cum > hi;
    return `<tr data-sea-row="${esc(i.key)}" class="${over ? 'sea-over' : ''}"><td class="num">${n + 1}</td><td>${typeBadge(i)} <b>${esc(i.key)}</b> ${esc(short(i.summary, 90))}</td>
      <td class="num">${esc(scoreText(i.key) || '—')}</td><td class="num">${sp === null ? '<span class="muted">?</span>' : esc(fcPts(sp))}</td>
      <td class="num">${over ? `<span class="home-warn" title="Capacité atteinte : ce ticket risque de ne pas tenir dans le sprint">${ico('warn')}</span> ` : ''}${esc(fcPts(cum))}</td>
      <td>${x.why.length ? `<span class="home-warn">${ico('warn')} Pas prêt</span> <span class="muted">${esc(x.why.map(w => w.r.label + ' : ' + w.d).join(' · '))}</span>` : `<span class="home-ok">${ico('check')} Prêt</span>`}</td></tr>`;
  }).join('');
  return `<p class="sea-sum"><b>${esc(plural(m.sel.length, 'ticket'))} · ${esc(sprPt(m.pts))}</b>${hi === null ? '' : ` pour une capacité de ${esc(fcPts(hi))} pts`}${m.verdict ? ` : <span class="spr-v ${m.verdict}">${esc(SPR_VERDICT[m.verdict])}</span>` : ''}</p>
    <div class="tablewrap"><table class="grid sea-table"><thead><tr><th scope="col">Rang</th><th scope="col">Ticket</th><th scope="col" class="num">WSJF</th><th scope="col" class="num">Points</th><th scope="col" class="num">Cumul</th><th scope="col">Definition of Ready</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function seaRelBlock(list) {
  const rels = seaRelsOf(list), ms = seaMilestones();
  const card = x => `<li class="sea-rel" data-sea-rel="${esc(x.rel.id)}"><b>${esc(x.rel.name)}</b> ${x.row ? `<span class="fc-light ${esc(x.row.light)}">${esc(FC_LIGHTS[x.row.light])}</span>` : ''}
    <span class="muted">${esc(plural(x.n, 'ticket'))} dans ce sprint · ${esc(sprPt(x.pts))}${x.row ? ' · ' + esc(rvRelTxt(x.row).split(', ').slice(1).join(', ')) : ''}</span>
    ${x.row && x.row.items.length ? `<ul class="sea-sub">${x.row.items.map(e => `<li>${esc(seaTicket(e.i))} <span class="muted">· ${esc(FC_LIGHTS[e.light] || '')}</span></li>`).join('')}</ul>` : ''}</li>`;
  return `${rels.l.length ? `<ul class="sea-list" id="sea-rels">${rels.l.map(card).join('')}</ul>` : `<p class="muted">Aucun ticket du sprint n’est rattaché à une release${S.slices.length ? '' : ' (aucune release définie)'} : rattachez les ${esc(relBigLabel())} dans l’onglet Releases.</p>`}
    ${rels.none && rels.l.length ? `<p class="muted">${esc(plural(rels.none, 'ticket'))} sans release.</p>` : ''}
    ${ms.length ? `<h3>Jalons des 60 prochains jours</h3><ul class="sea-list" id="sea-ms">${ms.map(x => `<li>${esc(seaMsTxt(x))}</li>`).join('')}</ul>` : ''}`;
}
// Étape d'ouverture : annonce la présentation du travail de l'équipe et ce qui suit (aucune saisie, aucun chiffre)
function seaRvIntro(m) {
  const agenda = seaSteps().filter(([id]) => id !== 'intro' && id !== 'end').map(([, l]) => `<li>${esc(l)}</li>`).join('');
  return `<p class="sea-goal" id="sea-intro">Sprint review · ${esc(m.s.name)}${esc(seaDates(m.s))}</p>
    <p class="sea-sum">Présentation du travail de l’équipe sur ce sprint : ce qui a été réalisé, les mesures du produit, les retours des parties prenantes et ce que cela change pour les releases.</p>
    <h3>Au programme</h3><ol class="sea-list" id="sea-agenda">${agenda}</ol>`;
}
function seaRvDemo(m) {
  const r = m.rev || {}, lock = rvLocked(m.rev), n = m.done.length, i = Math.min(SEA.demo, Math.max(0, n - 1)), t = m.done[i];
  const verdict = `<div class="ref-status" role="group" aria-label="Objectif du sprint atteint ?"><span class="muted">Atteint ?</span>
    ${RV_VERDICT.map(([v, l]) => `<button class="btn rv-v-${v}" data-act="rv-verdict" data-v="${v}" aria-pressed="${r.verdict === v}"${lock ? ' disabled' : ''}>${esc(l)}</button>`).join('')}</div>`;
  const f = t ? fcFeat(t) : null;
  const card = t ? `<div class="sea-demo" id="sea-demo" aria-live="polite"><p class="muted">Ticket ${i + 1} sur ${n} à montrer</p>
      <p class="sea-demo-t">${typeBadge(t)} <b>${esc(t.key)}</b> ${esc(t.summary)}</p>
      <p class="muted">${num(t.sp) !== null ? esc(sprPt(num(t.sp))) : 'non estimé'}${f ? ` · ${esc(f.key)} ${esc(short(f.summary, 70))}` : ''}</p>
      <div class="toolbar"><button class="btn" data-act="sea-demo" data-d="-1"${i > 0 ? '' : ' disabled'}>${ico('left')} Ticket précédent</button><button class="btn" data-act="sea-demo" data-d="1"${i < n - 1 ? '' : ' disabled'}>Ticket suivant ${ico('right')}</button></div>
      ${n > 1 ? `<div class="sea-chips" role="group" aria-label="Tickets terminés">${m.done.map((x, k) => `<button class="btn small" data-act="sea-demo-go" data-i="${k}" aria-pressed="${k === i}">${esc(x.key)}</button>`).join('')}</div>` : ''}</div>`
    : '<p class="muted" id="sea-demo">Aucun ticket terminé dans ce sprint pour l’instant.</p>';
  const com = m.com ? `engagement : ${m.comDone} / ${plural(m.com.items.length, 'ticket')}` : 'aucun engagement figé au sprint planning';
  return `<p class="sea-goal" id="sea-goal">${m.goal ? `« ${esc(m.goal)} »` : '<span class="muted">Aucun objectif : saisissez-le au sprint planning.</span>'}</p>
    ${verdict}
    <p class="sea-sum" id="sea-fig"><b>${esc(plural(n, 'ticket'))} terminé${n > 1 ? 's' : ''} sur ${m.items.length} · ${esc(sprPt(m.pts))}</b> <span class="muted">· ${esc(com)}${m.added.length ? ` · ${esc(plural(m.added.length, 'ticket'))} ajouté${m.added.length > 1 ? 's' : ''} en cours de sprint` : ''}</span></p>
    <h3>À montrer</h3>${card}`;
}
function seaMetCardHTML(c) {
  const sub = c.res ? c.res.sub : (c.why || (c.kind === 'manual' ? 'Saisissez un premier relevé dans Pilotage.' : 'Pas assez de tickets ou de sprints lus pour une mesure fiable.')), tg = seaMetTarget(c);
  return `<article class="met-card sea-met ${esc(c.state)}" data-sea-met="${esc(c.id)}"><header><h4>${esc(c.label)}</h4>${c.state ? `<span class="met-chip ${esc(c.state)}">${esc(MET_STATE[c.state])}</span>` : ''}</header>
    ${c.res ? `<div class="met-v">${esc(c.res.value)}</div>${metSpark(c.res.series)}` : `<div class="met-v met-none muted">${esc(seaMetVal(c))}</div>`}
    <p class="met-sub muted">${esc(sub)}</p>${tg ? `<p class="met-target muted">${esc(tg[0].toUpperCase() + tg.slice(1))}</p>` : ''}</article>`;
}
function seaRvMet() {
  const g = seaMets();
  if (!g.length) return '<p class="muted">Aucun indicateur disponible : les mesures de l’équipe apparaissent après la lecture du backlog (onglet Pilotage).</p>';
  return `<p class="muted">Mesures collectives de l’équipe et du produit (onglet Pilotage), en lecture seule.</p>${g.map(x => `<h3>${esc(x.l)}</h3><div class="sea-mets">${x.cards.map(seaMetCardHTML).join('')}</div>`).join('')}`;
}
function seaRvFb(m) {
  return `<p class="muted">Notez les retours au fil de la séance : ils sont enregistrés dans la review du sprint, comme dans l’onglet.</p>${rvLocked(m.rev) ? '<p class="muted">Séance validée : les retours sont figés (rouvrez la séance dans l’onglet pour en ajouter).</p>' : ''}
    <div class="sea-fb" id="sea-fb">${seaNoLinks(rvFbHTML(m))}</div>`;
}
function seaRvRel(m) {
  return `<h3>Releases</h3>${seaNoLinks(rvRelHTML()).replace(/<p><button[^]*?<\/p>\s*$/, '')}
    <h3>Non terminés : retour au backlog <span class="muted">(${m.open.length + m.later.length})</span></h3><div id="sea-open">${seaNoLinks(rvOpenHTML(m))}</div>`;
}
function seaEnd(m) {
  const d = seaDoc(), lock = seaLocked(m.s);
  const p = SEA.kind === 'planning' ? m.p : m.rev;
  const valid = lock ? `<div class="okbox scr-banner" id="sea-validated" role="status">${ico('check')} <b>Séance validée le ${esc(scrDate(p.validatedAt))}</b> <span class="muted">· figée dans l’onglet</span></div>`
    : `<p class="muted">Le document reprend ce qui est affiché dans l’onglet. « Valider la séance » fige la saisie du PO${SEA.kind === 'planning' ? ' et propose de mettre à jour le sprint Jira, après aperçu et confirmation' : ' (verdict obligatoire)'} : même action et mêmes confirmations que dans l’onglet.</p>`;
  return `<div class="toolbar sea-actions"><button class="btn primary" data-act="sea-copy">Copier le résumé</button><button class="btn" data-act="sea-export">Exporter en HTML</button><button class="btn" data-act="sea-print">Imprimer / PDF</button>
      ${lock ? '' : '<button class="btn" data-act="sea-validate">Valider la séance…</button>'}</div>
    ${valid}<div class="sea-doc" id="sea-doc"><h3 class="sea-doc-t">${esc(d.title)}</h3>${d.html}</div>`;
}
function seaBody(m) {
  const id = seaSteps()[SEA.step][0];
  if (SEA.kind === 'planning') return { goal: seaPlGoal, cap: seaPlCap, tickets: seaPlTickets, rel: m => seaRelBlock(m.sel.map(x => x.i)), end: seaEnd }[id](m);
  return { intro: seaRvIntro, demo: seaRvDemo, met: seaRvMet, fb: seaRvFb, rel: seaRvRel, end: seaEnd }[id](m);
}
// Cadre : en-tête (séance, étape, minuteur, Précédente / Suivante / Quitter), barre d'étapes nommées, contenu de l'étape
function seaHTML(m) {
  const st = seaSteps(), n = st.length, cur = st[SEA.step];
  return `<div id="sea" class="ref-show sea" role="dialog" aria-modal="true" aria-label="${esc('Séance de présentation : ' + SEA_TITLE[SEA.kind])}">
    <div class="show-head"><small>${esc(SEA_TITLE[SEA.kind])} · ${esc(m.s.name)} · étape ${SEA.step + 1} / ${n}</small><span class="grow"></span>
      <span class="sea-time muted" title="Durée de la séance"><span class="sr-only">Durée de la séance : </span><span id="sea-time">00:00</span></span>
      <button class="btn" data-act="sea-prev"${SEA.step > 0 ? '' : ' disabled'}>${ico('left')} Précédente</button><button class="btn" data-act="sea-next"${SEA.step < n - 1 ? '' : ' disabled'}>Suivante ${ico('right')}</button>
      <button class="btn" data-act="sea-off">Quitter (Échap)</button></div>
    <nav class="sea-steps" aria-label="Étapes de la séance"><ol>${st.map(([id, l], k) => `<li><button class="sea-step${k === SEA.step ? ' on' : ''}" data-act="sea-goto" data-i="${k}"${k === SEA.step ? ' aria-current="step"' : ''}><span class="sea-n">${k + 1}</span> ${esc(l)}</button></li>`).join('')}</ol></nav>
    <section class="sea-main" id="sea-main" data-step="${esc(cur[0])}"><h2 id="sea-title" tabindex="-1">${esc(cur[1])}</h2>${seaBody(m)}</section></div>`;
}
// Les clés cliquables (tiroir d'un ticket) ne servent à rien sous le calque : elles deviennent du texte
const seaNoLinks = h => h.replace(/<button class="link key" data-act="open"[^>]*>([^<]*)<\/button>/g, '<b>$1</b>');
// viewPlanning et viewReview rendent seaHTML à la place de l'onglet tant que la présentation est ouverte
