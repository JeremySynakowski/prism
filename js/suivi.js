/* Prism — Onglet Suivi du sprint (menu Sprint) : où en est le sprint en cours, face à son engagement. */
'use strict';

/* =====================================================================
   Suivi du sprint : pendant le sprint, le PO voit l'objectif, les jours restants, l'avancement en points et en tickets,
   ce qui a bougé depuis l'engagement figé au sprint planning (engagés terminés / en cours / à faire, ajoutés, retirés),
   le rythme (temps écoulé face aux points terminés) et les tickets à surveiller. Calculé sur les tickets déjà lus
   (champ « Sprint », statuts, story points, liens) et l'engagement figé (S.scrum.plans) ; les chiffres communs avec la
   Sprint review viennent de sprFigures (sprint.js). Rien n'est enregistré ni écrit dans Jira : lecture seule.
   suiviModel() est aussi la source de la carte « Sprint en cours » de l'Accueil.
   ===================================================================== */
const SU = { sel: null, unit: '' };   // sprint affiché quand plusieurs sont actifs ; unité du burndown, propre à cet onglet ('pts', 'tickets', '' : points s'il y en a)
// Sprints actifs dans les tickets lus, du plus ancien au plus récent
const suChoices = () => [...sprintIndex().values()].filter(s => s.state === 'active')
  .sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999') || a.name.localeCompare(b.name, 'fr', { numeric: true }));
const suCur = () => { const l = suChoices(); return l.find(s => s.name === SU.sel) || l[0] || null; };
const suState = i => !isOpen(i) ? 'done' : i.cat === 'new' ? 'todo' : 'doing';
// Pourquoi un ticket ouvert du sprint est à regarder : bloqué, sans estimation, reporté, encore « à faire » alors que la fin approche
function suWhy(i, c, near, left) {
  const why = sprintRules().filter(r => r.id === 'blocked' || r.id === 'estimate').map(r => r.test(i, c)).filter(Boolean);
  const closed = closedSprints(i).map(s => s.name);
  if (closed.length) why.push(`reporté : déjà dans ${closed.join(', ')}`);
  if (near && i.cat === 'new') why.push(`encore « à faire » (${left > 0 ? `fin dans ${plural(left, 'jour')}` : left === 0 ? 'dernier jour' : 'fin dépassée'})`);
  return why;
}
/* Modèle du sprint actif (null sans sprint actif ou sans champ Sprint lu) :
   { s, ...sprFigures(s), todo, doing, finished, total, left, len, elapsed, pctTime, base, doneBase, pctPts, pace, lost, comState, watch, vel }
   base / doneBase : points engagés et terminés parmi eux (engagement figé), sinon points du sprint et terminés ;
   pace : 'late' | 'watch' | 'ok' | 'ahead' | '' (rythme lisible seulement une fois 20 % du temps écoulé et des points estimés) ; gap : retard en points sur
   l'idéal du burndown (négatif = en avance, null sans rythme) ; lost : points qui ne seront sans doute pas terminés */
const SU_LATE_PTS = 5;   // retard en points à partir duquel le sprint est « en retard » (de 1 à moins de 5 : « à surveiller »)
function suiviModel(name) {
  if (isKanban() || sprintNeed()) return null;
  const l = suChoices(), s = (name && l.find(x => x.name === name)) || suCur();
  if (!s) return null;
  const f = sprFigures(s), c = healthCtx(), t = sprTime(s, c.today), by = { done: [], doing: [], todo: [] };
  f.items.forEach(i => by[suState(i)].push(i));
  const elapsed = t.elapsed !== null ? t.elapsed : t.left !== null ? t.len - t.left : null;
  const pctTime = elapsed === null || !(t.len > 0) ? null : Math.max(0, Math.min(100, Math.round(elapsed / t.len * 100)));
  const doneKeys = new Set(by.done.map(i => i.key));
  const comState = f.com ? { done: 0, doing: 0, todo: 0 } : null;
  if (f.com) f.com.items.forEach(x => { const i = iss(x.key); if (i && f.items.includes(i)) comState[suState(i)]++; });
  const base = f.com ? f.comPts : plSum(f.items), doneBase = f.com ? f.com.items.reduce((a, x) => a + (doneKeys.has(x.key) ? x.sp || 0 : 0), 0) : plSum(by.done);
  const pctPts = base ? Math.round(doneBase / base * 100) : null;
  // Retard en points sur la ligne idéale du burndown (même repère que le graphique) : 5 points ou plus = en retard, de 1 à moins de 5 = à surveiller
  const bd = pctTime !== null && pctTime >= 20 && pctPts !== null ? sprBurndown(s, 'pts', c.today) : null;
  const gap = bd && !bd.empty && bd.todayK > 0 ? Math.round((bd.real[bd.todayK] - sprIdeal(bd, bd.todayK - 1)) * 10) / 10 : null;
  const pace = gap === null ? '' : gap >= SU_LATE_PTS ? 'late' : gap >= 1 ? 'watch' : gap <= -SU_LATE_PTS ? 'ahead' : 'ok';
  const lost = pace === 'late' ? Math.min(base, Math.round(base - doneBase / (pctTime / 100))) : 0;
  const watch = by.doing.concat(by.todo).map(i => ({ i, why: suWhy(i, c, t.near, t.left) })).filter(y => y.why.length);
  return Object.assign({ s }, f, { todo: by.todo, doing: by.doing, finished: by.done, total: f.items.length, left: t.left, len: t.len, elapsed, pctTime, base, doneBase, pctPts, pace, gap, lost, comState, watch, vel: fcVelocity() });
}

/* ---- Actions ---- */
function suUnit(u) { SU.unit = u === 'tickets' ? 'tickets' : 'pts'; render(); }
function suChange(el) { if (el.dataset.su === 'sprint') { SU.sel = el.value; render(); } }

/* ---- Aide « Comment ça marche ? » (fenêtre à sommaire helpModal, discovery.js) ---- */
const SU_HELP_BTN = '<button class="btn small disc-help-btn" data-act="su-help" title="Le rôle du PO, les chiffres, le rythme, le burndown, les tickets à surveiller">Comment ça marche ?</button>';
const SU_HELP = () => [
  ['role', 'Le rôle du PO', `<p>Pendant le sprint, le PO ne pilote pas l’équipe : il garde le cap sur <b>l’objectif</b>, répond aux questions des développeurs et décide <b>quoi sacrifier</b> si le sprint ne tient pas. Cet onglet répond à « où en est-on, par rapport à ce qu’on s’était engagé à livrer ? » sans ouvrir Jira.</p>`],
  ['chiffres', 'Les chiffres', `<ul class="disc-help-ul"><li><b>Terminé</b> : points des tickets terminés. Avec l’engagement figé au sprint planning, ce sont les points <b>engagés</b> qui sont terminés ; sinon, les points de tous les tickets du sprint dans Jira.</li>
    <li><b>Jours restants</b> : de la date de fin du sprint saisie dans Jira, à aujourd’hui.</li>
    <li><b>Engagement</b> : engagés terminés, en cours, à faire ; tickets <b>ajoutés</b> après l’engagement ; tickets <b>retirés</b> du sprint depuis.</li>
    <li>Sans engagement figé, Prism le dit et renvoie vers le Sprint planning : le suivi reste possible, sans la comparaison.</li></ul>`],
  ['rythme', 'Le rythme', `<p>Prism compare la part du temps écoulé à la part des points terminés. Une fois 20 % du sprint passés, il mesure l’écart en <b>points</b> entre le reste à faire et la ligne idéale du burndown : <b>en retard</b> à 5 points de retard ou plus, <b>à surveiller</b> de 1 à moins de 5 points, <b>dans le rythme</b> en deçà, <b>en avance</b> à 5 points d’avance ou plus. Il estime les points qui ne seront sans doute pas terminés si le rythme se maintient.</p>
    <p>C’est une extrapolation, pas une prévision : les tickets se terminent souvent en fin de sprint. Prism ne connaît pas l’historique des statuts, seulement l’état actuel de chaque ticket.</p>`],
  ['burndown', 'Le burndown', `<p>Le graphique montre le <b>reste à faire</b> jour ouvré par jour ouvré, en points ou en tickets (le choix de cet onglet est indépendant de celui de la Sprint review). La ligne idéale va de l’engagement à zéro ; la ligne réelle baisse quand un ticket est clôturé dans Jira et s’arrête à <b>aujourd’hui</b> (repère vertical) ; une troisième remonte quand des tickets sont ajoutés après l’engagement.</p>
    <p>Limites : un ticket compte comme terminé à sa <b>dernière</b> date de clôture (un ticket rouvert ensuite n’est pas compté) ; Jira ne donne pas la date d’ajout au sprint, les ajouts sont donc comptés dès le jour qui suit l’engagement ; les tickets retirés du sprint restent comptés comme restants ; sans engagement figé, le graphique part des tickets du sprint dans Jira.</p>`],
  ['surveiller', 'À surveiller', `<p>Tickets non terminés du sprint qui méritent un coup d’œil : <b>bloqués</b> par un ticket ouvert, <b>sans estimation</b>, <b>reportés</b> d’un sprint déjà terminé, ou encore <b>« à faire »</b> dans le dernier tiers du sprint. Les règles désactivées dans la Configuration sont ignorées.</p>
    <p>Rien n’est écrit dans Jira : déplacez ou retirez les tickets dans Jira, ou, au sprint planning, avec « Valider la séance ».</p>`],
];
const suHelp = sec => helpModal('su-help-root', 'Suivi du sprint : comment ça marche ?', SU_HELP(), sec, [{ label: 'Fermer' }]);

/* ---- Rendu de l'onglet ---- */
const SU_GOAL = { engagement: 'engagement du sprint planning', planning: 'sprint planning', Jira: 'saisi dans Jira' };
function suTilesHTML(m) {
  const time = m.left === null ? statTile('Temps restant', '—', '', 'Date de fin du sprint inconnue dans Jira')
    : statTile('Temps restant', m.left > 0 ? `${m.left}<small> jour${sx(m.left)} restant${sx(m.left)}</small>` : m.left === 0 ? 'Dernier jour' : 'Fin dépassée',
      m.pctTime === null ? '' : homeBar(m.pctTime, m.left <= 1 ? 'warn' : '', `${m.pctTime} % du temps écoulé`), `fin le ${frDate(m.s.end)}`);
  return `<div class="tiles" id="su-tiles">
    ${statTile('Terminé', `${fcPts(m.doneBase)}<small> pts sur ${fcPts(m.base)}</small>`, m.pctPts === null ? '' : homeBar(m.pctPts, m.pace === 'late' ? 'warn' : '', `${m.pctPts} % des points`),
      `${m.finished.length} ticket${sx(m.finished.length)} sur ${m.total}${m.com ? ' · engagés au planning' : ''}`)}
    ${time}
    ${statTile('À surveiller', `${m.watch.length}`, '', 'bloqués, reportés, sans estimation ou encore « à faire »', m.watch.length ? 'bad' : '')}</div>`;
}
function suPaceHTML(m) {
  if (m.pctTime === null) return '<p class="muted" id="su-pace">Dates du sprint inconnues dans Jira : pas de rythme à lire.</p>';
  if (!m.pace) return `<p class="muted" id="su-pace">${m.pctTime} % du temps écoulé : le sprint vient de commencer, pas encore de rythme à lire.</p>`;
  if (m.pctPts === null) return `<p class="muted" id="su-pace">${m.pctTime} % du temps écoulé ; aucun point estimé dans le sprint.</p>`;
  const lab = { late: 'en retard', watch: 'à surveiller', ok: 'dans le rythme', ahead: 'en avance' }[m.pace];
  return `<p id="su-pace">${m.pctTime} % du temps écoulé, ${m.pctPts} % des points terminés${m.com ? ' (sur l’engagement)' : ''} : <b class="su-pace-${m.pace}">${lab}</b>${m.pace === 'late' || m.pace === 'watch' ? ` (${sprPt(m.gap)} de retard sur l’idéal)` : ''}.
    ${m.lost ? `À ce rythme, environ <b>${sprPt(m.lost)}</b> ne seraient pas terminés à la fin du sprint.` : ''}</p>`;
}
function suComHTML(m) {
  if (!m.com) return `<p class="muted" id="su-nocom">Aucun engagement figé au sprint planning : seuls les tickets du sprint dans Jira sont comptés, sans comparaison avec ce qui était prévu. <button class="link" data-act="pl-open" data-name="${esc(m.s.name)}">Sprint planning</button></p>`;
  const k = m.comState;
  return `<div class="pl-sum" id="su-com"><p>Engagement du sprint planning (figé le ${frDate(m.com.at)}) : <b>${plural(m.com.items.length, 'ticket')}, ${sprPt(m.comPts)}</b> · ${k.done} terminé${sx(k.done)}, ${k.doing} en cours, ${k.todo} à faire</p>
    ${m.added.length ? `<p id="su-added">Ajoutés après l’engagement : ${rvKeys(m.added.map(i => i.key))} <span class="muted">· ${sprPt(plSum(m.added))}</span></p>` : ''}
    ${m.removed.length ? `<p id="su-removed">Retirés du sprint : ${rvKeys(m.removed.map(x => x.key))}</p>` : ''}</div>`;
}
const suGroup = (id, title, l) => l.length ? `<div id="su-${id}"><h4>${esc(title)} <span class="muted">(${l.length} · ${sprPt(plSum(l))})</span></h4>${sprTreeHTML(l, rvItem)}</div>` : '';
function viewSuivi() {
  if (isKanban()) return viewFlux();   // suivi du flux (kanban.js)
  const head = pageHead({ title: 'Suivi du sprint', help: SU_HELP_BTN,
    sub: 'Où en est le sprint en cours : objectif, jours restants, avancement face à l’engagement figé au sprint planning, rythme et tickets à surveiller. Rien n’est écrit dans Jira.' });
  if (!S.order.length) return head + `<section class="panel">${needJira()}</section>`;
  const need = sprintNeed();
  if (need) return head + `<section class="panel"><div class="hint">${esc(need)}</div></section>`;
  const m = suiviModel();
  if (!m) return head + `<section class="panel">${emptyBlock('Aucun sprint en cours dans les tickets lus : le sprint n’a pas démarré dans Jira, ou le backlog n’a pas été relu depuis.',
    goBtn('Sprint planning', 'data-act="goto" data-tab="planning"', 'small'))}</section>`;
  SU.sel = m.s.name;
  const choices = suChoices(), s = m.s;
  const sel = choices.length > 1 ? `<div><label class="f" for="su-sprint">Sprint en cours</label><select class="f-input" id="su-sprint" data-su="sprint">${choices.map(x => `<option value="${esc(x.name)}" ${x.name === s.name ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>` : '';
  return `${head}
  <section class="panel" id="suivi">
    <div class="toolbar">${sel}<h3 style="margin:0">${esc(s.name)}</h3>${s.start || s.end ? `<span class="muted" id="su-dates">Du ${s.start ? frDate(s.start) : '?'} au ${s.end ? frDate(s.end) : '?'}</span>` : ''}
      <span class="grow"></span>${goBtn('Préparer la sprint review', `data-act="rv-open" data-name="${esc(s.name)}"`)}</div>
    <h3>Objectif du sprint</h3>
    <p id="su-goal">${m.goal ? `« ${esc(m.goal)} » <span class="muted">(${SU_GOAL[m.goalFrom]})</span>` : '<span class="muted">Aucun objectif : saisissez-le au sprint planning.</span>'}</p>
    ${suTilesHTML(m)}
    ${suPaceHTML(m)}
    ${suComHTML(m)}
    ${sprBurnHTML(s, { p: 'su', act: 'su-unit', unit: SU.unit })}
  </section>
  <div class="home-grid">
    <section class="panel" id="su-watch"><h3>À surveiller <span class="muted">(${m.watch.length})</span></h3>
      ${m.watch.length ? `<ul class="home-list">${m.watch.map(({ i, why }) => rvItem(i, esc(why.join(' · ')))).join('')}</ul>` : `<p class="home-ok">${ico('check')} Rien à signaler</p>`}</section>
    <section class="panel" id="su-list"><h3>Tickets du sprint <span class="muted">(${m.total})</span></h3>
      ${m.total ? suGroup('doing', 'En cours', m.doing) + suGroup('todo', 'À faire', m.todo) + suGroup('done', 'Terminés', m.finished) : '<p class="muted">Aucun ticket dans ce sprint.</p>'}</section>
  </div>`;
}
