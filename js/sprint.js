/* Prism — Prochain sprint : est-il prêt ? Panneau du tiroir, résumé sur l'Accueil. */
'use strict';

/* ------------------------- Prochain sprint ------------------------- */
// Calculé sur les tickets déjà lus (champ « Sprint », story points, liens) : aucune requête ni écriture Jira.
// Pour chaque sprint à venir : tickets ouverts (stories, bugs, tâches, hors sous-tâches, comme la vélocité), points
// comparés à la vélocité moyenne de la prévision de release (fcVelocity, capacité estimée), et tickets pas prêts
// selon une Definition of Ready tirée des règles de santé (DOR_RULES, désactivables dans la Configuration comme la santé).
// Sprint en cours : tickets ouverts qui risquent de déborder (reportés d'un sprint terminé, ou encore « à faire » dans
// le dernier tiers du sprint).
const SPRINT = '#sprint';
// Règles de santé retenues : estimation, parent, blocage ; WSJF seulement si au moins une Story / Tâche est déjà notée
// (sinon le WSJF sert aux Epics / Features et la règle signalerait toutes les stories)
const DOR_RULES = ['estimate', 'orphan', 'blocked', 'wsjf'];
// Ticket prêt, dit en positif (règle de santé non signalée)
const DOR_OK = { estimate: 'estimé', orphan: 'rattaché à un parent', wsjf: 'noté en WSJF', blocked: 'non bloqué par un ticket ouvert' };
const SPR_VERDICT = { over: 'Trop chargé', ok: 'Dans la capacité', under: 'De la marge' };
const sprWork = i => !i.subtask && i.level <= 0;
const sprPts = l => l.reduce((a, i) => a + (num(i.sp) || 0), 0);
// Date d'une séance validée ou rouverte (ISO) : « 9 nov. 2026 »
const scrDate = iso => iso ? new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
/* Bandeau commun des séances de sprint (Sprint planning, Sprint review) : « Séance validée le … » avec « Rouvrir la séance… »,
   ou, séance rouverte, une note disant que la validation précédente reste la référence. o = { validatedAt, reopenedAt } ;
   actReopen : action du bouton (data-act) ; detail et extra : HTML déjà échappé. role="status" et tabindex="-1" : le focus
   y va après la validation. */
function scrBannerHTML(kind, o, actReopen, detail, extra) {
  if (o.reopenedAt) return `<div class="hint scr-banner" id="${kind}-banner" role="status" tabindex="-1">Séance validée le ${esc(scrDate(o.validatedAt))}, <b>rouverte le ${esc(scrDate(o.reopenedAt))}</b> : modifiable jusqu’à la nouvelle validation, la validation précédente reste la référence d’ici là.</div>`;
  return `<div class="okbox scr-banner" id="${kind}-banner" role="status" tabindex="-1"><b>${ico('check')} Séance validée le ${esc(scrDate(o.validatedAt))}</b>${detail ? ` · ${detail}` : ''}.
    <span class="muted">Figé : rouvrez la séance pour modifier.</span> ${extra || ''}
    <button class="btn small" data-act="${esc(actReopen)}" title="Redonne la main sur la séance, après confirmation ; la réouverture est tracée">Rouvrir la séance…</button></div>`;
}
const sprPt = n => `${fcPts(n)} pt${n >= 2 ? 's' : ''}`;
// Affichage en cascade des onglets de sprint : release → Epic / Feature → tickets. Groupes dans l'ordre du premier ticket,
// « Sans release » et « Sans parent » en dernier ; pas de niveau release tant qu'aucune release n'existe.
function sprCascade(list) {
  const rels = new Map(), of = relModel().of;
  list.forEach(i => {
    const r = S.slices.length ? (of.get(i.key) || {}).id || '' : '', f = fcFeat(i), fk = f ? f.key : '';
    if (!rels.has(r)) rels.set(r, new Map());
    const e = rels.get(r);
    if (!e.has(fk)) e.set(fk, { f, l: [] });
    e.get(fk).l.push(i);
  });
  const orphans = (a, b) => !a.f - !b.f;
  return [...rels].map(([id, e]) => ({ rel: id ? relById(id) : null, epics: [...e.values()].sort(orphans) }))
    .sort((a, b) => !a.rel - !b.rel);
}
const sprRelLabel = g => g.rel ? esc(g.rel.name) : 'Sans release';
const sprEpicLabel = e => e.f ? `${typeBadge(e.f)} <button class="link key" data-act="open" data-key="${esc(e.f.key)}">${esc(e.f.key)}</button> ${esc(short(e.f.summary, 70))}` : 'Sans parent';
// Liste en cascade (Suivi, Review) : item(i) rend un <li>
function sprTreeHTML(list, item) {
  const cas = sprCascade(list), withRel = cas.some(g => g.rel);
  return cas.map(g => `<div class="spr-rel">${withRel ? `<h4 class="spr-relh">${sprRelLabel(g)}</h4>` : ''}${g.epics.map(e => `<div class="spr-epic rv-group" data-group="${esc(e.f ? e.f.key : '')}"><h5>${sprEpicLabel(e)}
    <span class="muted">· ${sprPt(sprPts(e.l))}</span></h5><ul class="home-list">${e.l.map(i => item(i)).join('')}</ul></div>`).join('')}</div>`).join('');
}
// Capacité d'un sprint : la vélocité moyenne (v.avg) ; un sprint est « de la marge » sous SPR_MARGIN de cette capacité, « trop chargé » au-dessus
const SPR_MARGIN = 0.8;
const sprVel = v => fcPts(v.avg);
const sprVerdict = (pts, cap) => pts > cap ? 'over' : pts < cap * SPR_MARGIN ? 'under' : 'ok';
const sprWhen = d => { const k = daysUntil(d); return k === 0 ? 'aujourd’hui' : k > 0 ? `dans ${k} j` : `il y a ${-k} j`; };
function sprintNeed() {
  if (isKanban()) return '';   // équipe Kanban : rien à associer, les périodes viennent des réglages (kanban.js)
  if (!J().fields.sprint) return 'Associez le champ « Sprint » (Configuration › Champs Jira utilisés) pour voir si le prochain sprint est prêt.';
  if (!Object.values(S.issues).some(i => Array.isArray(i.sprints))) return 'Relisez le backlog (« Synchroniser ») pour connaître les sprints des tickets.';
  return '';
}
// Tous les sprints connus par les tickets lus : Map nom → { name, state, start, end, goal, id } (sprint planning, sprint review) ;
// id : identifiant du sprint dans Jira, 0 s'il n'est pas connu (tickets lus avant cette version)
function sprintIndex() {
  const m = new Map();
  Object.values(S.issues).forEach(i => (Array.isArray(i.sprints) ? i.sprints : []).forEach(s => {
    const x = m.get(s.name) || { name: s.name, state: s.state, start: '', end: '', goal: '', id: 0 };
    x.start = x.start || s.start || ''; x.end = x.end || s.end || ''; x.goal = x.goal || s.goal || ''; x.id = x.id || s.id || 0;
    m.set(s.name, x);
  }));
  // Sprints du board lus à part (jira.js, boardSprints) : un sprint à venir encore vide y figure ; les tickets l'emportent sur l'état
  (Array.isArray(S.boardSprints) && !isKanban() ? S.boardSprints : []).forEach(s => {
    if (!s || !s.name) return;
    const x = m.get(s.name) || { name: s.name, state: s.state, start: '', end: '', goal: '', id: 0 };
    x.start = x.start || s.start || ''; x.end = x.end || s.end || ''; x.goal = x.goal || s.goal || ''; x.id = x.id || s.id || 0;
    m.set(s.name, x);
  });
  return m;
}
// Dernier sprint d'un ticket (celui où il est terminé, comme la vélocité de la prévision de release)
const sprLast = i => { const l = i.sprints || []; return l.length ? l[l.length - 1].name : ''; };
/* ---- Reliquat de sprint : tickets non terminés à la review, reportés d'un sprint à l'autre ----
   Modèle pur partagé par la Sprint review (« Non terminés : que faire ? ») et le Sprint planning (puce « déjà reporté n fois »,
   filtre « reportés d'abord »). Nombre de sprints terminés traversés : closedSprints (sante.js, 0 sans historique des sprints) ;
   la règle de santé « Reportés » (seuil réglé) reste à part. La décision du PO (garder, découper, remettre au backlog) est notée dans
   la review (S.scrum.reviews[].carry) : elle ne déplace rien dans Jira, elle se retrouve seulement dans la sélection du planning. */
const CARRY_CHOICES = [['keep', 'Garder'], ['split', 'Découper'], ['back', 'Remettre au backlog']];
const carryLabel = c => (CARRY_CHOICES.find(x => x[0] === c) || [])[1] || '';
const carryTimes = i => closedSprints(i).length;
// Décision notée à la review la plus récente des sprints du ticket, '' sans décision ou pour un ticket terminé
function carryDecision(i) {
  if (!isOpen(i)) return '';
  const rv = (S.scrum && S.scrum.reviews) || [];
  for (const sp of (i.sprints || []).slice().reverse()) {
    const r = rv.find(x => x.sprint === sp.name), d = r && (r.carry || []).find(x => x.key === i.key);
    if (d) return d.choice;
  }
  return '';
}
// Causes visibles d'un ticket non terminé : bloqué par un ticket ouvert, sans estimation, statut. c = healthCtx()
function carryCauses(i, c) {
  const l = (c.blockers[i.key] || []).map(e => `bloqué par ${e.from} (${(iss(e.from) || {}).status || '?'})`);
  if (J().fields.sp && num(i.sp) === null) l.push('sans estimation');
  l.push(`statut : ${i.status || 'inconnu'}`);
  return l;
}
// Lignes { i, n, names, sp, causes, decision }, les plus reportés d'abord (ordre donné à égalité)
function carryModel(list) {
  const c = healthCtx();
  return list.map((i, k) => ({ i, k, n: carryTimes(i), names: closedSprints(i).map(s => s.name), sp: num(i.sp), causes: carryCauses(i, c), decision: carryDecision(i) }))
    .sort((a, b) => b.n - a.n || a.k - b.k);
}
// Puce de la liste du planning : « déjà reporté 2 fois »
const carryChip = i => { const n = carryTimes(i); return n ? ` <span class="chip carried" title="${esc(`Encore ouvert après ${n} sprint${n > 1 ? 's' : ''} terminé${n > 1 ? 's' : ''} : ${closedSprints(i).map(s => s.name).join(', ')}`)}">${ico('sync')} déjà reporté ${n} fois</span>` : ''; };
// Temps d'un sprint : { len (jours ouvrés, premier et dernier jours compris), left (jours restants, null sans date de fin), elapsed (jours écoulés, null sans date de début), near (fin proche) }
function sprTime(s, today) {
  const len = s.start && s.end ? workDays(s.start, s.end) + (isWorkDay(s.start) ? 1 : 0) : fcDays(fcHistory()).n, left = s.end ? workDays(today, s.end) : null;
  return { len, left, elapsed: s.start ? workDays(s.start, today) : null, near: left !== null && left <= Math.max(1, Math.ceil(len / 3)) };
}
// Chiffres d'un sprint partagés par la Sprint review et le Suivi du sprint : tickets du sprint, terminés (dernier sprint du ticket),
// engagement figé au sprint planning (engagés terminés, ajoutés, retirés), objectif et d'où il vient
// { plan, com, items, done, open, later, pts, comPts, comDone, added, removed, goal, goalFrom }
function sprFigures(s) {
  if (s.kanban) return kbFigures(s);   // période d'une équipe Kanban
  const name = s.name, plan = plOf(name), com = plan && plan.committed && plan.committed.items.length ? plan.committed : null;
  const items = ordered().filter(i => sprWork(i) && (i.sprints || []).some(x => x.name === name));
  const done = items.filter(i => i.cat === 'done' && sprLast(i) === name), rest = items.filter(i => !done.includes(i));
  const keys = new Set(items.map(i => i.key)), doneKeys = new Set(done.map(i => i.key)), comKeys = new Set(com ? com.items.map(x => x.key) : []);
  const goal = String((com && com.goal) || (plan && plan.goal) || s.goal || '').trim();
  return { plan, com, items, done, open: rest.filter(isOpen), later: rest.filter(i => !isOpen(i)), pts: plSum(done),
    comPts: com ? com.items.reduce((a, x) => a + (x.sp || 0), 0) : 0, comDone: com ? com.items.filter(x => doneKeys.has(x.key)).length : 0,
    added: com ? items.filter(i => !comKeys.has(i.key)) : [], removed: com ? com.items.filter(x => !keys.has(x.key)) : [],
    goal, goalFrom: !goal ? '' : com && com.goal ? 'engagement' : plan && plan.goal ? 'planning' : 'Jira' };
}
/* ---- Burndown d'un sprint (Sprint review, réutilisable par le Suivi du sprint) ----
   Calculé sur les tickets déjà lus : engagement figé (plan.committed), date de clôture Jira (i.resolved, la dernière : un ticket
   rouvert n'est pas compté terminé), dates du sprint et jours ouvrés. Aucun appel ni écriture Jira. Jira ne donne pas la date
   d'ajout d'un ticket au sprint : les ajouts après l'engagement sont comptés dès le premier jour ouvré qui suit la date de
   l'engagement. Les tickets retirés du sprint restent comptés « restants ». Sans engagement figé (fallback), la base est
   l'ensemble des tickets du sprint dans Jira, sans distinguer les ajouts. */
// Cœur pur : inp = { start, end, today, closed, unit ('pts' | 'tickets'), committed: [{ key, w }], added: [{ key, w }], fallback,
//   done: { clé: 'AAAA-MM-JJ' | '' } (tickets terminés dans ce sprint ; '' : date de clôture inconnue), at (date de l'engagement) }
// → { empty (texte, '' si le graphique est possible), days: [dates], n, base, top, ideal: [n+1], real: [k+1], adds: [k+1] | null, todayK, undated, fallback }
// Le point k est l'état à la fin du k-ième jour ouvré (point 0 : avant le premier jour) ; real et adds s'arrêtent à aujourd'hui.
function sprBurnCalc(inp) {
  const start = String(inp.start || '').slice(0, 10), end = String(inp.end || '').slice(0, 10), unit = inp.unit;
  if (!isDate(start) || !isDate(end) || end < start) return { empty: 'Les dates de début et de fin du sprint ne sont pas connues dans Jira : le burndown a besoin des deux.' };
  const days = []; for (let d = start; d <= end && days.length < 400; d = addDays(d, 1)) if (isWorkDay(d)) days.push(d);
  const n = days.length, com = inp.committed || [], add = inp.fallback ? [] : inp.added || [];
  if (!n) return { empty: 'Le sprint ne compte aucun jour ouvré entre ses dates de début et de fin.' };
  if (!com.length && !add.length) return { empty: 'Aucun ticket dans ce sprint : rien à représenter.' };
  const base = com.reduce((a, x) => a + x.w, 0);
  if (!base && !add.some(x => x.w)) return { empty: unit === 'pts' ? 'Aucun ticket du sprint n’a de story points : passez au nombre de tickets.' : 'Aucun ticket dans ce sprint : rien à représenter.' };
  const today = inp.today || todayS(), todayK = inp.closed ? n : Math.max(0, Math.min(n, days.filter(d => d <= today).length));
  let undated = 0;
  const doneK = x => {
    const d = (inp.done || {})[x.key];
    if (d === undefined) return Infinity;
    if (!d) { undated++; return Math.max(1, todayK); }
    return Math.max(1, Math.min(n, days.filter(v => v <= d).length));   // clos avant le début : fait le premier jour ; clos le week-end : le vendredi
  };
  const c = com.map(x => ({ w: x.w, k: doneK(x) })), a = add.map(x => ({ w: x.w, k: doneK(x) }));
  const addIn = inp.at ? days.filter(d => d <= inp.at).length : 0;   // jours ouvrés écoulés à l'engagement : les ajouts comptent après
  const rem = (l, k) => l.reduce((s, x) => s + (x.k <= k ? 0 : x.w), 0);
  const real = [], adds = [];
  for (let k = 0; k <= todayK; k++) { real.push(rem(c, k)); adds.push(real[k] + (k > addIn ? rem(a, k) : 0)); }
  const withAdds = a.length > 0;
  return { empty: '', days, n, base, top: Math.max(base, ...(withAdds ? adds : real)), ideal: Array.from({ length: n + 1 }, (_, k) => base * (1 - k / n)),
    real, adds: withAdds ? adds : null, todayK, undated, fallback: !!inp.fallback, addedN: a.length };
}
// Modèle d'un sprint de sprintIndex() : unit 'pts' ou 'tickets' ; { ...sprBurnCalc, unit, total }
function sprBurndown(s, unit, today) {
  const f = sprFigures(s), w = i => unit === 'pts' ? num(i.sp) || 0 : 1, done = {};
  f.done.forEach(i => { done[i.key] = String(i.resolved || '').slice(0, 10); });
  const committed = f.com ? f.com.items.map(x => ({ key: x.key, w: unit === 'pts' ? x.sp || 0 : 1 })) : f.items.map(i => ({ key: i.key, w: w(i) }));
  const added = f.com ? f.added.map(i => ({ key: i.key, w: w(i) })) : [];
  const r = sprBurnCalc({ start: s.start, end: s.end, today, closed: s.state === 'closed', unit, committed, added, fallback: !f.com, done, at: f.com ? String(f.com.at || '').slice(0, 10) : '' });
  return Object.assign(r, { unit, total: committed.concat(added).reduce((x, y) => x + y.w, 0) });
}
/* ---- Rendu du burndown, partagé par la Sprint review (p 'rv') et le Suivi du sprint (p 'su') : graphique SVG, légende, tableau ---- */
const sprNum = v => (Math.round(v * 10) / 10).toLocaleString('fr-FR');
const sprDay = d => `${d.slice(8)}/${d.slice(5, 7)}`;
// Graphique SVG (à la manière d'un burndown de Halo) : un point par jour ouvré, à la fin de la journée, l'axe gradué de ces jours ; idéal (pointillé) du total
// engagé, au premier jour, à zéro, au dernier ; reste réel (trait plein, points) avec les ajouts (tirets mixtes) ; trois graduations (0, moitié, total) ; couleurs de la palette
const sprIdeal = (b, j) => b.n > 1 ? b.base * (1 - j / (b.n - 1)) : b.base;   // j : rang du jour ouvré, à partir de 0
function sprBurnSVG(b, uLabel, marker) {
  const W = 640, H = 276, L = 46, R = 22, T = 20, B = 40, pw = W - L - R, ph = H - T - B;
  const ymax = Math.max(b.top, 1), mid = Number.isInteger(ymax) ? Math.round(ymax / 2) : ymax / 2;
  const x = j => (L + (b.n > 1 ? j / (b.n - 1) : .5) * pw).toFixed(1), y = v => (T + (1 - v / ymax) * ph).toFixed(1);
  const line = a => a.map((v, j) => `${j ? 'L' : 'M'}${x(j)},${y(v)}`).join(' ');
  const grid = [0, mid, ymax].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="bd-grid"/><text x="${L - 6}" y="${(+y(v) + 4).toFixed(1)}" text-anchor="end" class="bd-t">${sprNum(v)}</text>`).join('');
  const every = Math.ceil(b.n / 10);
  const xl = b.days.map((d, j) => [d, j]).filter(([, j]) => j === b.n - 1 || (j % every === 0 && b.n - 1 - j >= every)).map(([d, j]) =>
    `<text x="${x(j)}" y="${T + ph + 16}" text-anchor="middle" class="bd-t">${esc(sprDay(d))}</text>`).join('');
  // Le point du jour j est l'état à la fin de ce jour ; le jour en cours porte l'état du moment. « Aujourd'hui » se place sur le dernier jour ouvré écoulé (un week-end compte comme le vendredi).
  const real = b.real.slice(1), adds = b.adds && b.adds.slice(1);
  const mk = marker && b.todayK > 0 ? `<line x1="${x(b.todayK - 1)}" x2="${x(b.todayK - 1)}" y1="${T}" y2="${T + ph}" class="bd-today"/><text x="${x(b.todayK - 1)}" y="${T - 3}" text-anchor="${b.todayK - 1 > (b.n - 1) / 2 ? 'end' : 'start'}" class="bd-t bd-today-t">Aujourd’hui</text>` : '';
  const dots = real.map((v, j) => `<circle cx="${x(j)}" cy="${y(v)}" r="3" class="bd-dot"/>`).join('');
  return `<svg class="bd-svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="bd-title bd-desc" focusable="false">
    <title id="bd-title">Burndown du sprint, ${esc(uLabel)}</title>
    <desc id="bd-desc">Reste à faire de ${sprNum(b.base)} à zéro sur ${b.n} jours ouvrés ; valeurs jour par jour dans le tableau sous le graphique.</desc>
    ${grid}${mk}${xl}
    <path d="${line(b.days.map((_, j) => sprIdeal(b, j)))}" class="bd-ideal"/>${adds ? `<path d="${line(adds)}" class="bd-adds"/>` : ''}${real.length ? `<path d="${line(real)}" class="bd-real"/>` : ''}${dots}</svg>`;
}
// o = { p: préfixe des identifiants ('rv' | 'su'), act: action de la bascule d'unité, unit: choix de l'onglet ('pts' | 'tickets' | '') }
function sprBurnHTML(s, o) {
  const P = o.p, today = todayS(), pts = sprBurndown(s, 'pts', today), unit = o.unit || (pts.total > 0 ? 'pts' : 'tickets');
  const b = unit === 'pts' ? pts : sprBurndown(s, 'tickets', today), uLabel = unit === 'pts' ? 'en points' : 'en nombre de tickets', u = v => unit === 'pts' ? `${sprNum(v)} pt${v >= 2 ? 's' : ''}` : plural(v, 'ticket');
  const tog = `<div class="ref-status" role="group" aria-label="Unité du burndown"><span class="muted">Unité</span>
    ${[['pts', 'Points'], ['tickets', 'Tickets']].map(([k, l]) => `<button class="btn small" data-act="${o.act}" data-u="${k}" aria-pressed="${unit === k}">${l}</button>`).join('')}</div>`;
  const head = `<h3>Burndown <span class="muted">(${esc(uLabel)})</span></h3>`;
  if (b.empty) return `<div id="${P}-burn">${head}${tog}<p class="muted" id="${P}-bd-empty">${esc(b.empty)}</p></div>`;
  const last = b.real[b.todayK], where = s.state === 'closed' ? 'À la fin du sprint' : b.todayK ? `Après ${b.todayK} jour${b.todayK > 1 ? 's' : ''} ouvré${b.todayK > 1 ? 's' : ''} sur ${b.n}` : 'Le sprint n’a pas encore commencé';
  const sum = `<p id="${P}-bd-sum"><b>${where} : reste ${u(b.adds ? b.adds[b.todayK] : last)}</b> pour ${u(b.base)} engagé${b.adds ? `, dont ${plural(b.addedN, 'ticket ajouté', 'tickets ajoutés')} après l’engagement` : ''}.</p>`;
  const notes = [b.fallback ? `<p class="muted" id="${P}-bd-fb">Aucun engagement figé au sprint planning : le graphique part de tous les tickets du sprint dans Jira, sans distinguer ceux ajoutés en cours de sprint.</p>` : '',
    b.undated ? `<p class="muted" id="${P}-bd-undated">${plural(b.undated, 'ticket terminé n’a', 'tickets terminés n’ont')} pas de date de clôture dans Jira : ${b.undated > 1 ? 'ils sont comptés' : 'il est compté'} terminé${b.undated > 1 ? 's' : ''} au dernier jour affiché.</p>` : '',
    '<p class="muted bd-note">Un ticket compte comme terminé à sa dernière date de clôture dans Jira : un ticket rouvert ensuite n’est pas compté. Jira ne donne pas la date d’ajout d’un ticket au sprint : les ajouts sont comptés dès le jour ouvré qui suit l’engagement. Les tickets retirés du sprint restent comptés comme restants.</p>'].join('');
  const legend = `<ul class="bd-legend"><li><svg width="30" height="10" aria-hidden="true"><line x1="0" x2="30" y1="5" y2="5" class="bd-ideal"/></svg> Idéal (du total engagé à zéro)</li>
    <li><svg width="30" height="10" aria-hidden="true"><line x1="0" x2="30" y1="5" y2="5" class="bd-real"/></svg> ${b.adds ? 'Reste des tickets engagés' : 'Reste à faire'}</li>
    ${b.adds ? '<li><svg width="30" height="10" aria-hidden="true"><line x1="0" x2="30" y1="5" y2="5" class="bd-adds"/></svg> Avec les tickets ajoutés après l’engagement</li>' : ''}</ul>`;
  const rows = b.days.map((d, j) => `<tr><th scope="row">${esc(frDate(d))}</th><td>${sprNum(sprIdeal(b, j))}</td>
    <td>${j < b.todayK ? sprNum(b.real[j + 1]) : '—'}</td>${b.adds ? `<td>${j < b.todayK ? sprNum(b.adds[j + 1]) : '—'}</td>` : ''}</tr>`).join('');
  const table = `<details class="bd-details"><summary>Valeurs jour par jour</summary><table class="bd-table" id="${P}-bd-table"><caption class="muted">Reste à faire ${esc(uLabel)} à la fin de chaque jour ouvré</caption>
    <thead><tr><th scope="col">Jour</th><th scope="col">Idéal</th><th scope="col">${b.adds ? 'Engagés restants' : 'Restant'}</th>${b.adds ? '<th scope="col">Avec les ajouts</th>' : ''}</tr></thead><tbody>${rows}</tbody></table></details>`;
  return `<div id="${P}-burn">${head}${tog}${sum}${sprBurnSVG(b, uLabel, s.state !== 'closed')}${legend}${table}${notes}</div>`;
}
function sprintRules() {
  return healthRules().filter(r => DOR_RULES.includes(r.id) && !healthOff().includes(r.id) && (r.id !== 'wsjf' || ordered().some(i => famOf(i) === 'work' && wsjf(i.key) !== null)) && !(r.need && r.need()));
}
// { need } ou { vel, rules, future: [{ name, start, end, items, pts, unest, verdict, notReady: [{ i, why }] }],
//   active: [{ name, end, near, risky, goal, left, len, day, total, done, pts, ptsDone }] }  (total, done, pts, ptsDone : avancement, terminés compris)
function sprintReport() {
  const need = sprintNeed();
  if (need) return { need };
  const c = healthCtx(), rules = sprintRules(), vel = fcVelocity(), m = new Map();
  if (isKanban()) return { vel, rules, future: [], active: [], kanban: true };   // ni sprint à venir ni sprint en cours
  ordered().filter(i => sprWork(i) && isOpen(i)).forEach(i => (i.sprints || []).forEach(s => {
    if (s.state !== 'future' && s.state !== 'active') return;
    const x = m.get(s.name) || { name: s.name, state: s.state, start: '', end: '', items: [] };
    x.start = x.start || s.start || ''; x.end = x.end || s.end || '';
    if (!x.items.includes(i)) x.items.push(i);
    m.set(s.name, x);
  }));
  const all = [...m.values()].sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999') || a.name.localeCompare(b.name, 'fr', { numeric: true }));
  const future = all.filter(x => x.state === 'future').map(x => {
    const pts = sprPts(x.items), unest = x.items.filter(i => num(i.sp) === null).length;
    const verdict = !vel.src ? null : sprVerdict(pts, vel.avg);
    const notReady = x.items.map(i => ({ i, why: rules.map(r => ({ r, d: r.test(i, c) })).filter(y => y.d) })).filter(y => y.why.length);
    return Object.assign(x, { pts, unest, verdict, notReady });
  });
  const active = all.filter(x => x.state === 'active').map(x => {
    const near = sprTime(x, c.today).near;
    const risky = x.items.map(i => {
      const closed = closedSprints(i).map(s => s.name), why = [];
      if (closed.length) why.push(`reporté : déjà dans ${closed.join(', ')}`);
      if (near && i.cat === 'new') why.push('encore « à faire »');
      return { i, why };
    }).filter(y => y.why.length);
    return Object.assign(x, { near, risky });
  });
  return { vel, rules, future, active };
}
const sprVelSrc = v => v.src === 'history' ? 'historique des sprints Jira' : 'vélocité saisie dans la Configuration';
const sprVerdictHTML = (x, v) => x.verdict
  ? `${sprPt(x.pts)} pour une vélocité de ${sprVel(v)} : <span class="spr-v ${x.verdict}">${SPR_VERDICT[x.verdict]}</span>`
  : `${sprPt(x.pts)} <span class="muted">· Vélocité inconnue : pas de comparaison</span>`;
const sprDates = x => x.start || x.end ? ` <span class="muted">· ${x.start ? frDate(x.start) : '?'} → ${x.end ? frDate(x.end) : '?'}</span>` : '';
const sprItem = (i, why) => `<div class="chg-item" data-item="${esc(i.key)}"><div>${typeBadge(i)} <button class="link key" data-act="open" data-key="${esc(i.key)}">${esc(i.key)}</button> ${esc(i.summary)}${num(i.sp) !== null ? ` <span class="muted">· ${sprPt(num(i.sp))}</span>` : ''}</div>${why ? `<div class="muted">${why}</div>` : ''}</div>`;
const sprNoFuture = 'Aucun sprint à venir dans les tickets lus : créez-le dans Jira et ajoutez-y des tickets, puis relisez le backlog.';
function sprintHTML() {
  if (!S.order.length) return needJira();
  const r = sprintReport();
  if (r.need) return `<div class="hint">${esc(r.need)}</div>`;
  const v = r.vel;
  const cap = v.src ? `<b>Capacité estimée : ${sprVel(v)} points par sprint</b> <span class="muted">(${sprVelSrc(v)})</span>. C’est un repère tiré de la vélocité, pas un engagement : ajustez-le avec l’équipe (absences, congés).`
    : '<b>Capacité inconnue</b> : sans vélocité, la charge ne peut pas être comparée. Saisissez-la dans la Configuration (prévision de release).';
  const ok = r.rules.map(x => DOR_OK[x.id] || `sans « ${esc(x.label)} »`), last = ok.pop();
  const dor = last ? `<b>Ticket prêt</b> (Definition of Ready) : ${ok.length ? `${ok.join(', ')} et ${last}` : last}.` : '<b>Ticket prêt</b> : aucune règle active (Configuration, santé du backlog).';
  const head = `<ul class="spr-help">
    <li>${cap}</li>
    <li>${dor}</li>
    <li><b>Mise à jour</b> : calculé sur le dernier backlog lu, sans requête Jira. Après avoir modifié le sprint dans Jira, relisez le backlog.</li>
  </ul>`;
  const fut = r.future.map(x => {
    const nr = x.notReady.length ? `<details class="spr-nr" open><summary><b>Pas prêts (${x.notReady.length})</b></summary>${x.notReady.map(y => sprItem(y.i, y.why.map(w => `${esc(w.r.label)} : ${esc(w.d)}`).join(' · '))).join('')}</details>` : `<p class="home-ok">${ico('check')} Tous les tickets sont prêts</p>`;
    const ready = x.items.filter(i => !x.notReady.some(y => y.i === i));
    return `<section class="spr" data-sprint="${esc(x.name)}"><h4>${esc(x.name)}${sprDates(x)}</h4>
      <p>${plural(x.items.length, 'ticket')} · ${sprVerdictHTML(x, v)}</p>
      ${x.unest ? `<p class="muted">${plural(x.unest, 'ticket')} non estimé${x.unest > 1 ? 's' : ''} : la charge réelle est plus élevée.</p>` : ''}
      ${nr}${ready.length ? `<details><summary>Prêts (${ready.length})</summary>${ready.map(i => sprItem(i, '')).join('')}</details>` : ''}
      <p>${goBtn('Préparer le sprint planning', `data-act="pl-open" data-name="${esc(x.name)}"`, 'small')}</p></section>`;
  }).join('') || `<p>${esc(sprNoFuture)}</p>`;
  const act = r.active.map(x => `<section class="spr" id="spr-active"><h4>Sprint en cours : ${esc(x.name)}${x.end ? ` <span class="muted">· fin le ${frDate(x.end)} (${sprWhen(x.end)})</span>` : ''}</h4>
    ${x.risky.length ? `<p>${plural(x.risky.length, 'ticket')} risque${x.risky.length > 1 ? 'nt' : ''} de déborder${x.near ? '' : ' (reportés d’un sprint précédent)'} :</p>${x.risky.map(y => sprItem(y.i, esc(y.why.join(' · ')))).join('')}`
      : `<p class="home-ok">${ico('check')} Aucun ticket ne semble devoir déborder</p>`}
    <p>${goBtn('Préparer la sprint review', `data-act="rv-open" data-name="${esc(x.name)}"`, 'small')}</p></section>`).join('');
  return head + fut + act;
}
function openSprint() { drawerKey = SPRINT; drawerFrom = null; renderDrawer(); }
function renderSprint() {
  $('#drawer-root').innerHTML = `
  <div class="drawer-back" data-act="close-drawer"></div>
  <aside class="drawer" id="sprint" role="dialog" aria-label="${esc(voc('next'))}">
    <header><h3>${esc(voc('readyTitle'))}</h3><button class="btn small" data-act="close-drawer">Fermer</button></header>
    <div class="body">${isKanban() ? kbReadyHTML() : sprintHTML()}</div>
  </aside>`;
}
