/* Prism — Équipe Kanban : périodes de revue, débit, suivi du flux, revue de période, prêt à tirer. */
'use strict';

/* =====================================================================
   Une équipe Kanban (mode lu dans Jira, jiraMode, jira.js) ne travaille pas en sprints : pas de sprint planning (onglet masqué),
   pas d'engagement ni de vélocité. Le temps est découpé en périodes de N semaines (réglage S.settings.kanban, comme Halo), qui
   servent de rendez-vous de revue ; le débit (tickets terminés par semaine, date de clôture Jira) remplace la vélocité, la limite
   de travail en cours remplace la capacité. Tout est calculé sur les tickets déjà lus : aucune requête ni écriture Jira de plus.
   Vocabulaire : jamais « sprint » à l'écran pour une équipe Kanban (VOC, commun.js) ; les identifiants internes restent.
   ===================================================================== */
const KB_WEEKS = [1, 2, 3, 4, 6], KB_ANCHOR = '2024-01-01';   // lundi de départ par défaut : le même découpage sur chaque poste
const KB_THRU_WEEKS = 8;   // semaines complètes du débit
const KB = () => S.settings.kanban;
// Mode lu dans Jira : forme contrôlée (absent des données anciennes : Scrum)
function jmodeClean(o) {
  const x = o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  return { mode: x.mode === 'kanban' ? 'kanban' : 'scrum', from: ['board', 'sprints'].includes(x.from) ? x.from : '', at: Number.isFinite(+x.at) ? +x.at : 0 };
}
// Réglages des périodes : durée (1, 2, 3, 4 ou 6 semaines), lundi de départ ('' : KB_ANCHOR) qui n'est pas dans le futur
// (sinon aucune période en cours), limite de travail en cours (0 : aucune)
const kbIsMonday = s => ((d2n(s) + 3) % 7 + 7) % 7 === 0;
function kbClean(k) {
  const o = k && typeof k === 'object' && !Array.isArray(k) ? k : {}, w = Math.round(+o.weeks);
  const start = isDate(o.start) && isWorkDay(o.start) && kbIsMonday(o.start) && o.start <= todayS() ? o.start : '';
  return { weeks: KB_WEEKS.includes(w) ? w : 2, start, wip: Math.max(0, Math.min(999, Math.round(+o.wip) || 0)) };
}
const kbMonday = s => addDays(s, -(((d2n(s) + 3) % 7 + 7) % 7));
const kbShort = s => { const d = new Date(s + 'T12:00:00'); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
/* Une période : { name, id (-AAAAMMJJ du premier jour), state, start, end (dernier jour ouvré), last (dernier jour), goal: '', kanban: true }.
   name sert de clé à la revue de période (S.scrum.reviews[].sprint) : il ne dépend que des dates. La revue garde aussi ses dates
   (from : premier jour, to : dernier jour ouvré) : un changement de durée ou de premier jour la rattache à la nouvelle période
   qui contient from (kbRelinkPlan). */
function kbMake(start, weeks, t) {
  const last = addDays(start, weeks * 7 - 1);
  let end = last; while (!isWorkDay(end) && end > start) end = addDays(end, -1);
  return { name: `Période du ${kbShort(start)} au ${kbShort(end)} ${end.slice(0, 4)}`, id: '-' + start.replace(/-/g, ''),
    state: t > last ? 'closed' : t < start ? 'future' : 'active', start, end, last, goal: '', kanban: true };
}
// Période en cours puis les précédentes (count au plus), du plus récent au plus ancien ; k : réglages (ceux de l'équipe par défaut)
function kbPeriods(count = 12, t = todayS(), k = KB()) {
  const start = k.start || KB_ANCHOR, len = k.weeks * 7, n = Math.max(0, Math.floor((d2n(t) - d2n(start)) / len)), out = [];
  for (let i = n; i >= 0 && out.length < count; i--) out.push(kbMake(addDays(start, i * len), k.weeks, t));
  return out;
}
const kbCur = (t = todayS()) => kbPeriods(1, t)[0];

/* ---- Revues de période et changement de réglages ----
   Dates d'une revue d'après son nom « Période du 3 nov. au 14 nov. 2026 » (revues notées avant que les dates soient gardées) :
   { from, to } ou null si le nom ne suit pas ce format (revue d'une équipe Scrum : sprint review, jamais touchée). */
function kbNameDates(name) {
  const m = /^Période du (\d{1,2}) (\S+) au (\d{1,2}) (\S+) (\d{4})$/.exec(String(name || ''));
  if (!m) return null;
  const mi = MONTHS.indexOf(m[2]), mj = MONTHS.indexOf(m[4]), y = +m[5];
  if (mi < 0 || mj < 0) return null;
  const d = (yy, mo, dd) => `${yy}-${String(mo + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  const from = d(mi > mj ? y - 1 : y, mi, +m[1]), to = d(y, mj, +m[3]);
  return isDate(from) && isDate(to) && from <= to ? { from, to } : null;
}
const kbIsReview = r => !!(r && r.from);   // revue de période (dates gardées), pas une sprint review
/* Plan de rattachement des revues de période pour les réglages k (fonction pure, rien n'est modifié) :
   chaque revue va à la période (réglages k) qui contient son premier jour ; une seule revue par période : celle dont la période
   d'origine est la plus récente (la revue en cours de saisie l'emporte sur une revue plus ancienne déjà validée). Les autres, et celles dont la période n'est plus
   parmi les périodes affichées, vont dans « Revues d'anciennes périodes » : jamais supprimées, leur nom est seulement rendu unique.
   Seul le nom (clé) change : notes, retours et validation restent ; une revue validée le reste.
   → { names: Map(revue → nouveau nom), moved (revues rattachées à une autre période affichée, ou qui y reviennent), orphans
   (revues affichées aujourd'hui qui passeront dans les anciennes périodes), locked (revues validées rattachées à une autre période) } ;
   cur : réglages actuels (ceux de l'équipe par défaut) */
function kbRelinkPlan(k, t = todayS(), reviews = rvReviews(), cur = KB()) {
  const kr = reviews.filter(kbIsReview), start = k.start || KB_ANCHOR, len = k.weeks * 7;
  const shown = new Set(kbPeriods(12, t, k).map(p => p.name)), now = new Set(kbPeriods(12, t, cur).map(p => p.name)), groups = new Map();
  kr.forEach(r => {
    const i = Math.floor((d2n(r.from) - d2n(start)) / len); if (i < 0) return;
    const name = kbMake(addDays(start, i * len), k.weeks, t).name; (groups.get(name) || groups.set(name, []).get(name)).push(r);
  });
  const names = new Map(), taken = new Set(reviews.filter(r => !kbIsReview(r)).map(r => r.sprint));
  groups.forEach((l, name) => {
    const w = l.slice().sort((a, b) => b.from.localeCompare(a.from))[0];
    names.set(w, name); taken.add(name);
  });
  kr.filter(r => !names.has(r)).forEach(r => {   // anciennes périodes : nom gardé s'il ne désigne aucune période affichée
    const base = r.sprint.replace(/ \(ancienne revue(?: \d+)?\)$/, '').slice(0, 100);
    let name = r.sprint, n = 1;
    while (taken.has(name) || shown.has(name)) name = `${base} (ancienne revue${++n > 2 ? ' ' + (n - 1) : ''})`;
    names.set(r, name); taken.add(name);
  });
  let moved = 0, orphans = 0, locked = 0;
  names.forEach((name, r) => {
    if (shown.has(name) && (name !== r.sprint || !now.has(r.sprint))) { moved++; if (rvLocked(r)) locked++; }
    if (!shown.has(name) && now.has(r.sprint)) orphans++;
  });
  return { names, moved, orphans, locked };
}
// Chargement : un premier jour futur (accepté par les versions précédentes) est écarté par kbClean ; les revues de période
// suivent sans confirmation (rien n'est supprimé, celles sans place vont dans les anciennes périodes). S.scrum doit être chargé.
function kbLoad(raw) {
  const k = kbClean(raw);
  if (raw && isDate(raw.start) && raw.start > todayS() && S.scrum && Array.isArray(S.scrum.reviews))
    kbRelinkPlan(k, todayS(), S.scrum.reviews, Object.assign({}, k, { start: raw.start })).names.forEach((n, r) => { r.sprint = n; });
  return k;
}
// Revues des périodes qui ne sont plus affichées (anciens réglages, périodes trop anciennes), de la plus récente à la plus ancienne
function kbOldReviews() {
  const shown = new Set(kbPeriods().map(p => p.name));
  return rvReviews().filter(r => kbIsReview(r) && !shown.has(r.sprint)).sort((a, b) => b.from.localeCompare(a.from));
}
function kbOldReviewsHTML() {
  const l = kbOldReviews(); if (!l.length) return '';
  const item = r => `<li class="kb-rv-old-item"><p><b>Du ${frDate(r.from)} au ${frDate(r.to)}</b> <span class="muted">· ${r.validatedAt && !r.reopenedAt ? 'séance validée' : 'séance non validée'}</span></p>
    ${String(r.note || '').trim() ? `<p>${esc(r.note)}</p>` : ''}
    ${r.feedback.length ? `<ul>${r.feedback.map(f => `<li>${esc(rvKind(f.kind))} : ${esc(f.text)}${f.key ? ` (${esc(f.key)})` : ''}</li>`).join('')}</ul>` : ''}
    ${!String(r.note || '').trim() && !r.feedback.length ? '<p class="muted">Ni note ni retour.</p>' : ''}</li>`;
  return `<details class="panel" id="kb-rv-old"><summary><b>Revues d’anciennes périodes</b> <span class="muted">(${l.length})</span></summary>
    <p class="muted">Revues notées avant un changement de durée ou de premier jour des périodes, sans place dans les périodes actuelles, ou trop anciennes. Lecture seule.</p>
    <ul class="kb-rv-old-list">${l.map(item).join('')}</ul></details>`;
}
const kbLc = s => s.charAt(0).toLowerCase() + s.slice(1);   // « Période du … » au milieu d'une phrase
const kbTicket = n => plural(n, 'ticket');

/* ---- Débit : tickets de travail (stories, bugs, tâches) terminés par semaine, d'après leur date de clôture Jira ----
   { weeks: [{ start, n }] (semaines glissantes de 7 jours finissant aujourd’hui, de la plus ancienne à la plus récente), avg, min, max, now (semaine en cours), total } */
// Début de l'espace Jira : date du plus ancien ticket créé (ou terminé) jusqu'au jour t ; '' si aucune date
function kbFirstDay(t = todayS()) {
  let first = '';
  ordered().forEach(i => [i.created, i.resolved].forEach(d => { if (isDate(d) && d <= t && (!first || d < first)) first = d; }));
  return first;
}
/* Historique réel : un espace Jira récent n'a pas 8 semaines de tickets. La fenêtre part du début de l'espace
   et compte au moins une semaine, au plus `n` : sinon les semaines d'avant l'espace, vides, font baisser la moyenne. */
function kbHistWeeks(n = KB_THRU_WEEKS, t = todayS()) {
  const first = kbFirstDay(t);
  if (!first) return n;
  return Math.max(1, Math.min(n, Math.ceil((d2n(t) - d2n(first) + 1) / 7)));
}
function kbThroughput(n = KB_THRU_WEEKS, t = todayS()) {
  n = kbHistWeeks(n, t);
  const cur = kbMonday(t), weeks = [];
  for (let k = n; k >= 1; k--) weeks.push({ start: addDays(t, 1 - 7 * k), n: 0 });   // semaines glissantes de 7 jours finissant aujourd’hui : un ticket terminé cette semaine compte déjà
  let now = 0;
  ordered().filter(i => sprWork(i) && i.cat === 'done' && isDate(i.resolved)).forEach(i => {
    if (i.resolved >= cur && i.resolved <= t) now++;
    const w = weeks.find(x => i.resolved >= x.start && i.resolved < addDays(x.start, 7)); if (w) w.n++;
  });
  const v = weeks.map(w => w.n), total = v.reduce((a, x) => a + x, 0);
  return { weeks, avg: total / n, min: Math.min(...v), max: Math.max(...v), now, total };
}
const kbRate = v => `${fcPts(Math.round(v * 10) / 10)} ticket${v >= 2 ? 's' : ''} par semaine`;
// Rythme de la prévision de release (fcVelocity, prevision.js) : tickets par semaine, une semaine = 5 jours ouvrés
function kbVelocity() {
  const th = kbThroughput();
  return th.total ? { src: 'flow', avg: th.avg, days: { n: 5, jira: true }, used: th.weeks, th } : { src: null, days: { n: 5, jira: true }, th };
}
// Tickets terminés dans une période (date de clôture du premier au dernier jour de la période)
const kbDoneIn = p => ordered().filter(i => sprWork(i) && i.cat === 'done' && isDate(i.resolved) && i.resolved >= p.start && i.resolved <= p.last);
// Chiffres d'une période, sur le modèle de sprFigures (sprint.js) : terminés dans la période, en cours aujourd'hui, sans engagement ni objectif
function kbFigures(p) {
  const done = kbDoneIn(p), open = p.state === 'closed' ? [] : flowWork().filter(i => i.cat === 'indeterminate');
  return { plan: null, com: null, items: done.concat(open), done, open, later: [], pts: plSum(done), comPts: 0, comDone: 0, added: [], removed: [], goal: '', goalFrom: '' };
}

/* ---- Travail en cours : nombre face à la limite, âge (jours ouvrés depuis l'entrée en cours), tickets plus vieux que le 85e percentile du cycle time ---- */
function kbWip() {
  const w = wipStats(), o = wipOver(w, S.settings.pilotage.win), lim = KB().wip;
  return { n: w.n, rows: w.rows, unknown: w.unknown, ref: o.ref, over: o.over, lim, above: lim > 0 && w.n > lim };
}

/* ---- Prêt à tirer : le haut du backlog (tickets « à faire », dans l'ordre de Jira), vérifié avec la Definition of Ready ----
   N = deux semaines de débit (arrondi, 3 au moins), 5 sans débit connu. { n, items: [{ i, why }], notReady, rules, th } */
function kbReady() {
  const th = kbThroughput(), c = healthCtx(), rules = sprintRules();
  const n = th.total ? Math.max(3, Math.round(th.avg * 2)) : 5;
  const items = ordered().filter(i => sprWork(i) && i.cat === 'new').slice(0, n)
    .map(i => ({ i, why: rules.map(r => ({ r, d: r.test(i, c) })).filter(y => y.d) }));
  return { n, items, notReady: items.filter(x => x.why.length), rules, th };
}
function kbReadyHTML() {
  if (!S.order.length) return needJira();
  const r = kbReady(), ok = r.rules.map(x => DOR_OK[x.id] || `sans « ${esc(x.label)} »`), last = ok.pop();
  const dor = last ? `<b>Ticket prêt</b> (Definition of Ready) : ${ok.length ? `${ok.join(', ')} et ${last}` : last}.` : '<b>Ticket prêt</b> : aucune règle active (Configuration, santé du backlog).';
  const head = `<ul class="spr-help">
    <li><b>Le haut du backlog</b> : les ${r.n} premiers tickets « à faire » dans l’ordre de Jira, ${r.th.total ? `soit environ deux semaines au débit habituel (${esc(kbRate(r.th.avg))})` : 'faute de débit connu'}. C’est ce que l’équipe tirera ensuite.</li>
    <li>${dor}</li>
    <li><b>Mise à jour</b> : calculé sur le dernier backlog lu, sans requête Jira. Après avoir réordonné le backlog dans Jira, relisez-le.</li></ul>`;
  if (!r.items.length) return head + '<p>Aucun ticket « à faire » dans le backlog lu.</p>';
  const ready = r.items.filter(x => !x.why.length);
  const nr = r.notReady.length ? `<details class="spr-nr" open><summary><b>Pas prêts (${r.notReady.length})</b></summary>${r.notReady.map(y => sprItem(y.i, y.why.map(w => `${esc(w.r.label)} : ${esc(w.d)}`).join(' · '))).join('')}</details>`
    : `<p class="home-ok">${ico('check')} Tous les tickets sont prêts</p>`;
  return `${head}<section class="spr" id="kb-ready"><h4>${plural(r.items.length, 'ticket')} en haut du backlog</h4>${nr}
    ${ready.length ? `<details><summary>Prêts (${ready.length})</summary>${ready.map(x => sprItem(x.i, '')).join('')}</details>` : ''}
    <p>${goBtn('Affiner en refinement', 'data-act="goto" data-tab="refinement"', 'small')}</p></section>`;
}

/* ---- Graphiques (SVG, couleurs de la palette) ---- */
// Débit par semaine : une barre par semaine complète, moyenne en pointillé
function kbThruSVG(th) {
  const W = 640, H = 220, L = 40, R = 16, T = 18, B = 36, pw = W - L - R, ph = H - T - B, n = th.weeks.length;
  const top = Math.max(th.max, 1), bw = pw / n, y = v => (T + (1 - v / top) * ph).toFixed(1);
  const bars = th.weeks.map((w, k) => `<rect x="${(L + k * bw + bw * .18).toFixed(1)}" y="${y(w.n)}" width="${(bw * .64).toFixed(1)}" height="${(ph - (+y(w.n) - T)).toFixed(1)}" class="kb-bar"/>
    <text x="${(L + k * bw + bw / 2).toFixed(1)}" y="${T + ph + 15}" text-anchor="middle" class="bd-t">${esc(sprDay(w.start))}</text>
    <text x="${(L + k * bw + bw / 2).toFixed(1)}" y="${(+y(w.n) - 4).toFixed(1)}" text-anchor="middle" class="bd-t">${w.n}</text>`).join('');
  const grid = [0, top].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="bd-grid"/><text x="${L - 6}" y="${(+y(v) + 4).toFixed(1)}" text-anchor="end" class="bd-t">${v}</text>`).join('');
  return `<svg class="bd-svg kb-svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="kb-th-title kb-th-desc" focusable="false">
    <title id="kb-th-title">Débit par semaine</title><desc id="kb-th-desc">Tickets terminés chaque semaine sur ${n > 1 ? `les ${n} dernières semaines` : 'la dernière semaine'}, en moyenne ${esc(kbRate(th.avg))} ; valeurs dans le tableau sous le graphique.</desc>
    ${grid}${bars}<line x1="${L}" x2="${W - R}" y1="${y(th.avg)}" y2="${y(th.avg)}" class="bd-ideal"/></svg>`;
}
/* Diagramme de flux cumulé : chaque jour ouvré des `weeks` dernières semaines, ou depuis le début de l'espace Jira s'il est plus
   récent (recent : true), nombre de tickets à faire, en cours et terminés
   (historique des statuts lu dans Jira, flux.js ; sans historique, la création et la clôture Jira). Tickets de travail créés avant le jour. */
function kbCfd(weeks = KB_THRU_WEEKS, t = todayS()) {
  const window = addDays(kbMonday(t), -7 * weeks), first = kbFirstDay(t), recent = first > window, from = recent ? first : window;
  const days = []; for (let d = from; d <= t && days.length < 400; d = addDays(d, 1)) if (isWorkDay(d)) days.push(d);
  const list = flowWork().filter(i => isDate(i.created) && !(i.cat === 'done' && isDate(i.resolved) && i.resolved < from));
  const at = (i, d) => {
    if (i.created > d) return '';
    if (i.cat === 'done' && isDate(i.resolved) && i.resolved <= d) return 'done';
    const h = (Array.isArray(i.hist) ? i.hist : []).filter(x => x[0] <= d).pop();
    if (h) return h[1] === 'done' ? 'indeterminate' : h[1];
    return i.cat === 'done' ? 'indeterminate' : 'new';
  };
  const rows = days.map(d => { const c = { d, new: 0, indeterminate: 0, done: 0 }; list.forEach(i => { const k = at(i, d); if (k) c[k]++; }); return c; });
  return { days, rows, recent, doneBase: list.filter(i => i.cat === 'done').length };
}
function kbCfdSVG(m) {
  const W = 640, H = 240, L = 40, R = 16, T = 18, B = 36, pw = W - L - R, ph = H - T - B, n = m.rows.length;
  if (n < 2) return '';
  const top = Math.max(1, ...m.rows.map(r => r.new + r.indeterminate + r.done)), x = k => (L + k / (n - 1) * pw).toFixed(1), y = v => (T + (1 - v / top) * ph).toFixed(1);
  const band = (lo, hi, cls) => `<path d="${m.rows.map((r, k) => `${k ? 'L' : 'M'}${x(k)},${y(hi(r))}`).join(' ')} ${m.rows.map((r, k) => [k, r]).reverse().map(([k, r]) => `L${x(k)},${y(lo(r))}`).join(' ')} Z" class="${cls}"/>`;
  const every = Math.ceil(n / 8), xl = m.rows.map((r, k) => k % every === 0 || k === n - 1 ? `<text x="${x(k)}" y="${T + ph + 15}" text-anchor="middle" class="bd-t">${esc(sprDay(r.d))}</text>` : '').join('');
  const grid = [0, top].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="bd-grid"/><text x="${L - 6}" y="${(+y(v) + 4).toFixed(1)}" text-anchor="end" class="bd-t">${v}</text>`).join('');
  return `<svg class="bd-svg kb-svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="kb-cfd-title kb-cfd-desc" focusable="false">
    <title id="kb-cfd-title">Diagramme de flux cumulé</title><desc id="kb-cfd-desc">Tickets terminés, en cours et à faire, jour ouvré par jour ouvré depuis le ${esc(frDate(m.rows[0].d))}.</desc>
    ${grid}${band(() => 0, r => r.done, 'kb-cfd-done')}${band(r => r.done, r => r.done + r.indeterminate, 'kb-cfd-doing')}${band(r => r.done + r.indeterminate, r => r.done + r.indeterminate + r.new, 'kb-cfd-todo')}${xl}</svg>`;
}
// Légende (de la bande du haut à celle du bas) et mode de lecture, affichés sous le graphique
const kbCfdKeyHTML = from => `<ul class="bd-legend">
    <li><span class="kb-sw kb-cfd-todo" aria-hidden="true"></span> <b>À faire</b> : pas encore commencés (bande du haut)</li>
    <li><span class="kb-sw kb-cfd-doing" aria-hidden="true"></span> <b>En cours</b> : commencés, pas finis (au milieu)</li>
    <li><span class="kb-sw kb-cfd-done" aria-hidden="true"></span> <b>Terminés</b> depuis le ${esc(frDate(from))} (en bas)</li></ul>
  <div id="kb-cfd-read"><h4>Comment lire ce graphique</h4><ul class="spr-help">
    <li>De gauche à droite, les jours ouvrés ; en hauteur, le nombre de tickets. L’<b>épaisseur</b> d’une bande à une date donne le nombre de tickets dans cet état ce jour-là.</li>
    <li><b>En cours</b> s’élargit : l’équipe commence plus qu’elle ne finit. Une épaisseur stable et fine est bon signe.</li>
    <li><b>Terminés</b> monte régulièrement : l’équipe livre à un rythme constant. Un palier : rien n’a été terminé pendant ces jours.</li>
    <li><b>À faire</b> s’épaissit : des tickets arrivent plus vite que l’équipe ne les commence.</li></ul></div>`;

/* ---- Onglet Suivi du flux (à la place du suivi du sprint) ---- */
const KB_FLOW_HELP_BTN = '<button class="btn small disc-help-btn" data-act="kb-flow-help" title="Le travail en cours, le débit, le flux cumulé, les tickets qui vieillissent, les périodes">Comment ça marche ?</button>';
const KB_FLOW_HELP = () => [
  ['role', 'Le rôle du PO', `<p>En Kanban, l’équipe tire le travail en haut du backlog dès qu’elle a de la place. Le PO veille à ce que <b>le haut du backlog soit prêt</b> et ordonné, et regarde si le flux est fluide : peu de travail commencé à la fois, des tickets qui ne traînent pas, un débit régulier.</p>`],
  ['wip', 'Le travail en cours', `<p>Nombre de stories, bugs et tâches dans un statut « en cours ». Avec une <b>limite</b> (Configuration, Équipe Kanban), Prism signale quand elle est dépassée : finir avant de commencer.</p>`],
  ['age', 'Les tickets qui vieillissent', `<p>L’âge d’un ticket en cours est compté en jours ouvrés depuis son entrée en cours (historique des statuts lu dans Jira). Il est signalé au-delà du 85e percentile du cycle time des tickets terminés : la plupart des tickets sont finis avant cet âge.</p>`],
  ['debit', 'Le débit', `<p>Tickets terminés chaque semaine (date de clôture Jira), sur les ${KB_THRU_WEEKS} dernières semaines complètes. Il remplace la vélocité : la prévision de release compte les tickets restants divisés par ce débit.</p>`],
  ['cfd', 'Le flux cumulé', `<p>Chaque jour ouvré, les tickets à faire, en cours et terminés, empilés. Une bande « en cours » qui s’élargit : on commence plus qu’on ne finit. Une bande « terminés » qui monte régulièrement : le flux est sain.</p>`],
  ['periode', 'Les périodes', `<p>Le temps est découpé en périodes de ${KB().weeks} semaine${sx(KB().weeks)} (Configuration, Équipe Kanban). Elles ne portent aucun engagement : ce sont les rendez-vous de la <b>revue de période</b> avec les parties prenantes. Rien n’est écrit dans Jira.</p>`],
];
const kbFlowHelp = sec => helpModal('kb-flow-help-root', 'Suivi du flux : comment ça marche ?', KB_FLOW_HELP(), sec, [{ label: 'Fermer' }]);
function kbAgeHTML(w, max = 12) {
  if (!w.n) return `<p class="home-ok">${ico('check')} Aucun ticket en cours</p>`;
  const over = new Set(w.over.map(x => x.key)), rows = w.rows.slice(0, max);
  return `<ul class="home-list">${rows.map(x => { const i = iss(x.key); return i ? rvItem(i, `${over.has(x.key) ? `<b class="kb-old">${ico('warn')} ` : ''}en cours depuis ${plural(x.age, 'jour ouvré', 'jours ouvrés')}${over.has(x.key) ? '</b>' : ''}`) : ''; }).join('')}</ul>
    ${w.rows.length > max ? `<p class="muted">Et ${w.rows.length - max} autre${w.rows.length - max > 1 ? 's' : ''}, plus récents.</p>` : ''}
    ${w.unknown ? `<p class="muted">${plural(w.unknown, 'ticket en cours n’a', 'tickets en cours n’ont')} pas d’historique des statuts lisible : âge inconnu.</p>` : ''}`;
}
function kbTilesHTML(p, w, th, done) {
  const left = workDays(todayS(), p.end);
  return `<div class="tiles" id="kb-tiles">
    ${statTile('Travail en cours', `${w.n}${w.lim ? `<small> / ${w.lim} au plus</small>` : ''}`, w.lim ? homeBar(w.n / w.lim * 100, w.above ? 'warn' : '', `${w.n} sur ${w.lim}`) : '',
      w.lim ? (w.above ? 'limite dépassée : finir avant de commencer' : 'sous la limite') : 'aucune limite réglée', w.above ? 'bad' : '')}
    ${statTile('Débit', th.total ? `${fcPts(Math.round(th.avg * 10) / 10)}<small> par semaine</small>` : '—', '', th.total ? `de ${th.min} à ${th.max} sur ${plural(th.weeks.length, 'semaine')}` : 'aucun ticket terminé ces dernières semaines')}
    ${statTile('Terminés dans la période', `${done.length}`, '', left > 0 ? `fin dans ${plural(left, 'jour ouvré', 'jours ouvrés')}` : left === 0 ? 'dernier jour de la période' : 'période terminée')}
    ${statTile('Tickets qui vieillissent', `${w.over.length}`, '', w.ref === null ? 'cycle time pas encore mesurable' : `en cours depuis plus de ${plural(w.ref, 'jour ouvré', 'jours ouvrés')}`, w.over.length ? 'bad' : '')}</div>`;
}
function viewFlux() {
  const head = pageHead({ title: 'Suivi du flux', help: KB_FLOW_HELP_BTN,
    sub: 'Le flux de l’équipe : travail en cours face à sa limite, tickets qui vieillissent, débit par semaine et flux cumulé. Calculé sur les tickets lus, rien n’est écrit dans Jira.' });
  if (!S.order.length) return head + `<section class="panel">${needJira()}</section>`;
  const p = kbCur(), w = kbWip(), th = kbThroughput(), done = kbDoneIn(p), cfd = kbCfd();
  const tbl = `<details class="bd-details"><summary>Valeurs semaine par semaine</summary><table class="bd-table" id="kb-th-table"><caption class="muted">Tickets terminés par semaine (lundi à dimanche)</caption>
    <thead><tr><th scope="col">Semaine du</th><th scope="col">Terminés</th></tr></thead><tbody>${th.weeks.map(x => `<tr><th scope="row">${esc(frDate(x.start))}</th><td>${x.n}</td></tr>`).join('')}</tbody></table></details>`;
  return `${head}
  <section class="panel" id="flux">
    <div class="toolbar"><h3 style="margin:0">${esc(p.name)}</h3><span class="grow"></span>${goBtn('Préparer la revue de période', `data-act="rv-open" data-name="${esc(p.name)}"`)}</div>
    ${kbTilesHTML(p, w, th, done)}
    ${w.above ? `<p class="prep-alert" id="kb-wip-alert" role="status">${ico('bell')} ${w.n} tickets en cours pour une limite de ${w.lim} : terminez avant d’en commencer d’autres.</p>` : ''}
  </section>
  <div class="home-grid">
    <section class="panel" id="kb-age"><h3>Tickets en cours, du plus ancien au plus récent <span class="muted">(${w.n})</span></h3>${kbAgeHTML(w)}</section>
    <section class="panel" id="kb-thru"><h3>Débit par semaine</h3>${th.total ? `<p><b>${esc(kbRate(th.avg))}</b> <span class="muted">en moyenne sur ${plural(th.weeks.length, 'semaine')} · ${th.now} cette semaine</span></p>${kbThruSVG(th)}${tbl}` : '<p class="muted">Aucun ticket terminé ces dernières semaines : le débit apparaîtra avec les premiers tickets terminés.</p>'}</section>
  </div>
  <section class="panel" id="kb-cfd"><h3>Flux cumulé <span class="muted">(${cfd.recent && cfd.rows.length ? `depuis le début, le ${esc(frDate(cfd.rows[0].d))}` : `${KB_THRU_WEEKS} dernières semaines`})</span></h3>${cfd.rows.length > 1 ? kbCfdSVG(cfd) + kbCfdKeyHTML(cfd.rows[0].d) : '<p class="muted">Pas encore assez de jours à représenter.</p>'}
    <p class="muted">L’historique des statuts vient de Jira (lu après chaque lecture du backlog) ; sans historique, un ticket compte « à faire » jusqu’à sa clôture.</p></section>`;
}

/* ---- Revue de période (à la place de la sprint review) : même saisie (S.scrum.reviews, clé = nom de la période), sans verdict d'objectif ---- */
const KB_RV_HELP_BTN = '<button class="btn small disc-help-btn" data-act="rv-help" title="Le rôle du PO, les chiffres, la démonstration, les retours, les releases, la validation de la séance">Comment ça marche ?</button>';
const KB_RV_HELP = () => [
  ['role', 'Le rôle du PO', `<p>La revue de période réunit les parties prenantes à intervalle régulier (toutes les ${KB().weeks} semaine${sx(KB().weeks)}) : ce qui a été <b>terminé</b>, ce qui est <b>en cours</b>, leurs <b>retours</b> et la <b>suite</b> (backlog, releases). Il n’y a pas d’engagement à comparer : on regarde ce qui a été livré.</p>`],
  ['chiffres', 'Les chiffres', `<p><b>Terminés</b> : stories, bugs et tâches clôturés dans Jira entre le premier et le dernier jour de la période. <b>En cours</b> : les tickets en cours aujourd’hui, du plus ancien au plus récent. Ces chiffres sont toujours recalculés depuis Jira, même séance validée.</p>`],
  ['demo', 'La démonstration', `<p>Les tickets terminés sont regroupés par release et par ${esc(lvl1Label())} (ou Epic) : présentez la valeur livrée par thème plutôt que ticket par ticket.</p>`],
  ['retours', 'Les retours', `<p>Notez les retours au fil de la réunion : <b>idée pour le backlog</b>, <b>priorité à revoir</b>, ou simple <b>remarque</b>, avec le ticket concerné s’il y en a un. Ils restent dans Prism.</p>`],
  ['decider', 'Qu’avons-nous appris ? Quelle décision ?', `<p>Les décisions du journal de Pilotage à réévaluer d’ici la fin de la période, les indicateurs hors seuil et les décisions notées pendant la période, pour les seuls indicateurs de prévisibilité et techniques (sans la santé du backlog) : les autres restent dans Pilotage. « Noter une décision » l’ajoute au journal.</p>`],
  ['valider', 'Valider la séance', `<p><b>« Valider la séance »</b> fige les notes et les retours ; <b>« Rouvrir la séance… »</b> permet de les modifier de nouveau, la réouverture est tracée. Rien n’est écrit dans Jira.</p>`],
];
function kbRvExport(m) {
  const s = m.s, r = m.rev || {}, line = i => `${i.key} ${i.summary}`, rels = rvRels().map(x => `${x.sc.name} : ${rvRelTxt(x)}`);
  const parts = [
    [`Revue de période · ${s.name}`, ...(String(r.note || '').trim() ? [String(r.note).trim()] : []), `Terminé : ${kbTicket(m.done.length)}`],
    ['Terminés', ...m.done.map(i => '- ' + line(i))],
    m.open.length ? ['En cours', ...m.open.map(i => '- ' + line(i))] : [],
    (r.feedback || []).length ? ['Retours des parties prenantes', ...r.feedback.map(f => `- ${rvKind(f.kind)} : ${f.text}${f.key ? ` (${f.key})` : ''}`)] : [],
    ['Ce que nous avons appris, nos décisions', ...rvLearnLines(s).map(x => '- ' + x)],
    rels.length ? ['Releases', ...rels.map(x => '- ' + x)] : [],
  ].filter(p => p.length > 1);
  const text = parts.map(p => p.join('\n')).join('\n\n');
  const html = parts.map((p, n) => n === 0 ? `<h3>${esc(p[0])}</h3>${p.slice(1).map(x => `<p>${esc(x)}</p>`).join('')}`
    : `<h4>${esc(p[0])}</h4><ul>${p.slice(1).map(x => `<li>${esc(x.replace(/^- /, ''))}</li>`).join('')}</ul>`).join('');
  return { text, html };
}
function kbReviewView() {
  const head = pageHead({ title: 'Revue de période', help: KB_RV_HELP_BTN,
    sub: 'Préparez et menez la revue de période : ce qui a été terminé, ce qui est en cours, les retours des parties prenantes et ce que cela change pour les releases. En validant la séance, vous figez votre saisie. Rien n’est écrit dans Jira.' });
  if (!S.order.length) return head + `<section class="panel">${needJira()}</section>`;
  const s = rvCur(); RV.sel = s.name;
  const m = rvModel(s), r = m.rev || {}, lock = rvLocked(m.rev), st = { active: 'en cours', closed: 'terminée' }, th = kbThroughput();
  const opts = rvChoices().map(x => `<option value="${esc(x.name)}" ${x.name === s.name ? 'selected' : ''}>${esc(x.name)} (${st[x.state] || ''})</option>`).join('');
  const banner = r.validatedAt ? scrBannerHTML('review', r, 'rv-reopen', `${r.feedback.length ? plural(r.feedback.length, 'retour') : 'aucun retour'}`, '') : '';
  return `${head}
  <section class="panel" id="review">
    ${banner}
    <div class="grid2"><div><label class="f" for="rv-sprint">Période</label><select class="f-input" id="rv-sprint" data-rv="sprint">${opts}</select>
      <p class="muted" style="margin:4px 0 0">Du ${frDate(s.start)} au ${frDate(s.end)}</p></div>
      <div class="toolbar" style="align-self:end;justify-content:flex-end">${lock ? '' : '<button class="btn primary" data-act="rv-validate" title="Fige les notes et les retours ; les chiffres restent calculés en direct depuis Jira">Valider la séance</button>'}<button class="btn" data-act="rv-copy">Copier le compte rendu</button></div></div>
    <label class="f" for="rv-note">Notes de la revue</label>
    <textarea class="f-input" id="rv-note" data-rv="note" rows="2"${lock ? ' readonly aria-readonly="true"' : ''} placeholder="Ce qu’il faut retenir, ex. Démo appréciée ; le paiement QR code part en production lundi">${esc(r.note || '')}</textarea>
    <div class="pl-sum" id="rv-fig"><p><b>${kbTicket(m.done.length)} terminé${m.done.length > 1 ? 's' : ''} dans la période</b>${th.total ? ` <span class="muted">· débit habituel ${esc(kbRate(th.avg))}</span>` : ''}</p></div>
  </section>
  <div class="home-grid rv-grid">
    <section class="panel" id="rv-demo"><h3>À montrer : terminés <span class="muted">(${m.done.length})</span></h3>${m.done.length ? sprTreeHTML(m.done, rvItem) : '<p class="muted">Aucun ticket terminé dans cette période pour l’instant.</p>'}</section>
    <section class="panel" id="rv-open"><h3>En cours <span class="muted">(${m.open.length})</span></h3>${s.state === 'closed' ? '<p class="muted">Période terminée : le travail en cours se suit dans le suivi du flux.</p>' : kbAgeHTML(kbWip(), 15)}</section>
    <section class="panel" id="rv-feedback"><h3>Retours des parties prenantes</h3>${rvFbHTML(m)}</section>
    <section class="panel" id="rv-rel"><h3>Releases</h3>${rvRelHTML()}</section>
  </div>
  <section class="panel" id="rv-learn"><h3>Qu’avons-nous appris ? Quelle décision ?</h3>${rvLearnHTML(m)}</section>
  ${kbOldReviewsHTML()}`;
}

/* ---- Accueil : période en cours, prêt à tirer ---- */
function kbHomeActive() {
  if (!S.order.length) return '';
  const p = kbCur(), w = kbWip(), done = kbDoneIn(p), left = workDays(todayS(), p.end);
  const body = `<div class="home-act" data-period="${esc(p.id)}"><p><b>${esc(p.name)}</b> <span class="muted">· ${left > 0 ? `fin dans ${plural(left, 'jour ouvré', 'jours ouvrés')}` : 'dernier jour'}</span></p>
    <p>${kbTicket(done.length)} terminé${done.length > 1 ? 's' : ''} dans la période · ${w.n} en cours${w.lim ? ` (limite ${w.lim})` : ''}</p>
    ${w.over.length ? `<p class="kb-old">${ico('warn')} ${plural(w.over.length, 'ticket vieillit', 'tickets vieillissent')} : en cours depuis plus de ${plural(w.ref, 'jour ouvré', 'jours ouvrés')}</p>` : `<p class="home-ok">${ico('check')} Aucun ticket ne traîne</p>`}</div>`;
  return homeCard('sprint-active', 'Période en cours', body, goBtn('Ouvrir le suivi du flux', 'data-act="goto" data-tab="suivi"', 'small'));
}
function kbHomeReady() {
  const r = kbReady(), more = '<button type="button" class="btn small" data-act="sprint">Le haut du backlog est-il prêt ?</button>';
  const list = r.notReady.slice(0, 4).map(y => `<li>${typeBadge(y.i)} <button class="link key" data-act="open" data-key="${esc(y.i.key)}">${esc(y.i.key)}</button> ${esc(short(y.i.summary, 50))} <span class="muted">· ${esc(y.why.map(w => w.r.label).join(', '))}</span></li>`).join('');
  const head = `<p><b>${plural(r.items.length, 'ticket')} en haut du backlog</b> <span class="muted">· ${r.notReady.length ? `${r.notReady.length} pas prêt${r.notReady.length > 1 ? 's' : ''}` : 'tous prêts'}</span></p>`;
  return homeCard('sprint', 'Prêt à tirer', head + (list ? `<ul class="home-list">${list}</ul>` : ''), more);
}
function kbHomeKpi() {
  const r = kbReady(), ok = r.items.length - r.notReady.length;
  return homeKpi('sprint', 'data-act="sprint"', 'Prêt à tirer', `${ok}<small> / ${r.items.length} prêts</small>`,
    r.notReady.length ? `<span class="home-warn">${r.notReady.length} pas prêt${r.notReady.length > 1 ? 's' : ''}</span>` : 'le haut du backlog est prêt',
    r.items.length ? homeBar(ok / r.items.length * 100, r.notReady.length ? 'warn' : '', `${ok} sur ${r.items.length}`) : '');
}
// « jour 3 sur 10 de la période » (message d'accueil)
function kbHomeDay() {
  const p = kbCur(), len = workDays(p.start, p.end) + 1, k = Math.min(len, Math.max(1, workDays(p.start, todayS()) + 1));
  return `jour ${k} sur ${len} de la période`;
}

/* ---- Préparation du backlog : autonomie en semaines (tickets prêts ÷ débit), à la place des sprints de points prêts ---- */
function kbPrepAutoHTML(m) {
  const n = m.cols.ready.length;
  let body;
  if (m.sprints === null) body = `<p id="prep-auto-v"><b>${plural(n, 'ticket prêt', 'tickets prêts')}</b></p><p class="muted">Débit inconnu : aucun ticket terminé ces dernières semaines, l’autonomie en semaines ne peut pas être calculée.</p>`;
  else if (!n) body = '<p id="prep-auto-v"><b>Aucun ticket prêt</b></p><p class="muted">Aucun ticket n’est prêt à être tiré.</p>';
  else body = `<p id="prep-auto-v"><b>${prepSprintsTxt(m.sprints)} d’avance</b> <span class="muted">· ${plural(n, 'ticket prêt', 'tickets prêts')} pour un débit de ${esc(kbRate(m.vel.avg))}</span></p>
    ${homeBar(m.sprints / Math.max(prepMin() * 2, 1) * 100, m.low ? 'warn' : 'rel', `${prepSprintsTxt(m.sprints)} d’avance, minimum souhaité ${fcPts(prepMin())} (milieu de la barre)`)}`;
  const alert = m.low ? `<p class="prep-alert" id="prep-alert" role="status">${ico('bell')} Moins de ${prepSprintsTxt(prepMin())} de travail prêt : affinez le haut du backlog.</p>` : '';
  return `<section class="panel" id="prep-auto"><h3>Autonomie du backlog</h3>${body}${alert}</section>`;
}

/* ---- Réglages de l'équipe Kanban (à la place des réglages de vélocité de la prévision) ---- */
function kbSettingsHTML() {
  const k = KB(), from = { board: 'type du board Jira du projet', sprints: 'aucun ticket dans un sprint' }[S.jmode.from] || 'Jira';
  return `<section class="panel" id="kb-settings">
    <h2>Équipe Kanban</h2>
    <p class="sub">Mode lu dans Jira (${esc(from)}). Les périodes rythment la revue avec les parties prenantes, sans engagement ; la prévision de release divise les tickets restants par le débit (tickets terminés par semaine, ${KB_THRU_WEEKS} dernières semaines).</p>
    <div class="grid3">
      <div><label class="f" for="kb-weeks">Durée d’une période (semaines)</label><select class="f-input" id="kb-weeks" data-kb="weeks">${KB_WEEKS.map(w => `<option value="${w}" ${w === k.weeks ? 'selected' : ''}>${w}</option>`).join('')}</select></div>
      <div><label class="f" for="kb-start">Premier jour d’une période (un lundi)</label><input type="date" class="f-input" id="kb-start" data-kb="start" value="${esc(k.start || KB_ANCHOR)}"></div>
      <div><label class="f" for="kb-wip">Limite de travail en cours (0 : aucune)</label><input type="number" min="0" max="999" class="f-input" id="kb-wip" data-kb="wip" value="${esc(k.wip)}"></div>
    </div>
    <p class="muted">Période en cours : ${esc(kbCur().name)}. Changer la durée ou le premier jour redécoupe les périodes : chaque revue déjà notée est rattachée à la nouvelle période qui contient son premier jour ; celles qui ne trouvent pas de place restent consultables dans la revue de période (« Revues d’anciennes périodes »).</p>
  </section>`;
}
async function kbSet(k, value) {
  const o = Object.assign({}, KB());
  if (k === 'start') {
    if (isDate(value) && !kbIsMonday(value)) { toast('Choisissez un lundi', 'err'); render(); return; }
    if (isDate(value) && value > todayS()) { toast('Choisissez un lundi qui n’est pas dans le futur : il faut toujours une période en cours', 'err'); render(); return; }
    o.start = value === KB_ANCHOR ? '' : value;
  } else o[k] = value;
  const next = kbClean(o);
  if (next.weeks !== KB().weeks || next.start !== KB().start) {   // nouvelles périodes : rattacher les revues déjà notées
    // Seul le nom (clé) d'une revue change : sa saisie n'est pas modifiée, une revue validée (rvLocked) reste figée et le reste
    const plan = kbRelinkPlan(next);
    if (plan.moved || plan.orphans) {
      const msg = ['Changer les périodes ?', plan.moved ? `${plural(plan.moved, 'revue sera rattachée', 'revues seront rattachées')} à la nouvelle période qui contient son premier jour.` : '',
        plan.locked ? `${plural(plan.locked, 'revue validée le reste', 'revues validées le restent')} : notes et retours figés, chiffres recalculés sur la nouvelle période.` : '',
        plan.orphans ? `${plural(plan.orphans, 'revue passera', 'revues passeront')} dans « Revues d’anciennes périodes » (lecture seule, rien n’est supprimé).` : ''].filter(Boolean).join('\n');
      if (!await confirmBox(msg)) { render(); return; }
    }
    kbRelinkPlan(next).names.forEach((name, r) => { r.sprint = name; });   // recalculé : l'état a pu être rechargé pendant la confirmation
  }
  S.settings.kanban = next; save(); render();
}

/* ---- Libellés des onglets selon le mode (menu « Sprint » ou « Flux ») ; le sprint planning n'existe pas en Kanban ---- */
function vocPaint() {
  const g = $('nav.tabs [data-group="sprint"]'); if (!g) return;
  const btn = $('.tab-group-btn', g), first = btn && btn.firstChild;
  if (first && first.nodeType === 3 && first.nodeValue !== voc('menu')) first.nodeValue = voc('menu');
  const set = (t, label, short) => { const b = $(`[data-tab="${t}"]`, g); if (b && b.textContent !== label) { b.textContent = label; b.dataset.short = short; } };
  set('suivi', voc('suivi'), voc('suiviShort')); set('review', voc('review'), voc('reviewShort'));
  const pl = $('[data-tab="planning"]', g); if (pl) pl.hidden = isKanban();
}
