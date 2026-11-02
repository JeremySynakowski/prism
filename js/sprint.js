/* Prism — Prochain sprint : est-il prêt ? Panneau du tiroir, résumé sur l'Accueil. */
'use strict';

/* ------------------------- Prochain sprint ------------------------- */
// Calculé sur les tickets déjà lus (champ « Sprint », story points, liens) : aucune requête ni écriture Jira.
// Pour chaque sprint à venir : tickets ouverts (stories, bugs, tâches, hors sous-tâches, comme la vélocité), points
// comparés à la fourchette de vélocité de la prévision de release (fcVelocity, capacité estimée), et tickets pas prêts
// selon une Definition of Ready tirée des règles de santé (DOR_RULES, désactivables dans Réglages comme la santé).
// Sprint en cours : tickets ouverts qui risquent de déborder (reportés d'un sprint terminé, ou encore « à faire » dans
// le dernier tiers du sprint).
const SPRINT = '#sprint';
// Règles de santé retenues : estimation, parent, blocage ; WSJF seulement si au moins une Story / Tâche est déjà notée
// (sinon le WSJF sert aux Epics / Features et la règle signalerait toutes les stories)
const DOR_RULES = ['estimate', 'orphan', 'blocked', 'wsjf'];
// Ticket prêt, dit en positif (règle de santé non signalée)
const DOR_OK = { estimate: 'estimé', orphan: 'rattaché à un parent', wsjf: 'noté en WSJF', blocked: 'non bloqué par un ticket ouvert' };
const SPR_VERDICT = { over: 'Trop chargé', ok: 'Dans la fourchette', under: 'De la marge' };
const sprWork = i => !i.subtask && i.level <= 0;
const sprPts = l => l.reduce((a, i) => a + (num(i.sp) || 0), 0);
const sprPt = n => `${fcPts(n)} pt${n >= 2 ? 's' : ''}`;
const sprVel = v => v.low === v.high ? fcPts(v.low) : `${fcPts(v.low)} à ${fcPts(v.high)}`;
const sprWhen = d => { const k = daysUntil(d); return k === 0 ? 'aujourd’hui' : k > 0 ? `dans ${k} j` : `il y a ${-k} j`; };
function sprintNeed() {
  if (!J().fields.sprint) return 'Associez le champ « Sprint » (onglet Jira, « Champs Jira utilisés ») pour voir si le prochain sprint est prêt.';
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
  return m;
}
// Dernier sprint d'un ticket (celui où il est terminé, comme la vélocité de la prévision de release)
const sprLast = i => { const l = i.sprints || []; return l.length ? l[l.length - 1].name : ''; };
// Temps d'un sprint : { len (jours), left (jours restants, null sans date de fin), elapsed (jours écoulés, null sans date de début), near (fin proche) }
function sprTime(s, today) {
  const len = s.start && s.end ? workDays(s.start, s.end) : fcDays(fcHistory()).n, left = s.end ? workDays(today, s.end) : null;
  return { len, left, elapsed: s.start ? workDays(s.start, today) : null, near: left !== null && left <= Math.max(1, Math.ceil(len / 3)) };
}
// Chiffres d'un sprint partagés par la Sprint review et le Suivi du sprint : tickets du sprint, terminés (dernier sprint du ticket),
// engagement figé au sprint planning (engagés terminés, ajoutés, retirés), objectif et d'où il vient
// { plan, com, items, done, open, later, pts, comPts, comDone, added, removed, goal, goalFrom }
function sprFigures(s) {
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
function sprintRules() {
  return HEALTH_RULES.filter(r => DOR_RULES.includes(r.id) && !healthOff().includes(r.id) && (r.id !== 'wsjf' || ordered().some(i => famOf(i) === 'work' && wsjf(i.key) !== null)) && !(r.need && r.need()));
}
// { need } ou { vel, rules, future: [{ name, start, end, items, pts, unest, verdict, notReady: [{ i, why }] }],
//   active: [{ name, end, near, risky, goal, left, len, day, total, done, pts, ptsDone }] }  (total, done, pts, ptsDone : avancement, terminés compris)
function sprintReport() {
  const need = sprintNeed();
  if (need) return { need };
  const c = healthCtx(), rules = sprintRules(), vel = fcVelocity(), m = new Map();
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
    const verdict = !vel.src ? null : pts > vel.high ? 'over' : pts < vel.low ? 'under' : 'ok';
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
const sprVelSrc = v => v.src === 'history' ? 'historique des sprints Jira' : 'vélocité saisie dans Réglages';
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
    : '<b>Capacité inconnue</b> : sans vélocité, la charge ne peut pas être comparée. Saisissez-la dans Réglages (prévision de release).';
  const ok = r.rules.map(x => DOR_OK[x.id] || `sans « ${esc(x.label)} »`), last = ok.pop();
  const dor = last ? `<b>Ticket prêt</b> (Definition of Ready) : ${ok.length ? `${ok.join(', ')} et ${last}` : last}.` : '<b>Ticket prêt</b> : aucune règle active (Réglages, santé du backlog).';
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
  <aside class="drawer" id="sprint" role="dialog" aria-label="Prochain sprint">
    <header><h3>Prochain sprint : est-il prêt ?</h3><button class="btn small" data-act="close-drawer">Fermer</button></header>
    <div class="body">${sprintHTML()}</div>
  </aside>`;
}
