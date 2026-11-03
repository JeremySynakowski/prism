/* Prism — Onglet Accueil : ce qui demande votre attention à l'ouverture de Prism. */
'use strict';

/* =====================================================================
   Page d'arrivée en tableau de bord : une rangée d'indicateurs (avancement du backlog, charge du prochain sprint,
   santé, prochaine échéance, Discovery), puis les cartes : changements depuis la lecture précédente, santé du backlog,
   sprint en cours, prochain sprint, top WSJF, prochains jalons, Discovery. Uniquement des données déjà lues ou saisies :
   aucun appel à Jira, rien n'est enregistré.
   ===================================================================== */
const HOME_TOP = 5, HOME_MS = 4, HOME_CHG = 5;
const homeKey = k => `<button class="link key" data-act="open" data-key="${esc(k)}">${esc(k)}</button>`;
const homeCard = (id, title, body, more = '') => `<section class="panel home-card" id="home-${id}"><h3>${title}</h3>${body}${more ? `<div class="home-more">${more}</div>` : ''}</section>`;
const homeOk = t => `<p class="home-ok">${ico('check')} ${t}</p>`;
const homePct = (n, t) => t ? Math.round(n / t * 100) : 0;
// Barre empilée : segments [libellé, nombre, classe de couleur], légende avec les nombres (la couleur n'est jamais seule)
function homeStack(segs) {
  const l = segs.filter(([, n]) => n), t = l.reduce((a, [, n]) => a + n, 0);
  if (!t) return '';
  return `<span class="home-stack" role="img" aria-label="${esc(l.map(([x, n]) => `${x} : ${n}`).join(', '))}">${l.map(([x, n, c]) =>
    `<i class="${c}" style="flex:${n}" title="${esc(`${x} : ${n} (${homePct(n, t)} %)`)}"></i>`).join('')}</span>
    <span class="home-legend">${l.map(([x, n, c]) => `<span><i class="${c}"></i>${n} ${esc(x)}</span>`).join('')}</span>`;
}
// Barre de progression simple (0 à 100)
const homeBar = (pct, cls = '', tip = '') => `<span class="home-bar ${cls}"${tip ? ` title="${esc(tip)}"` : ''}><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></span>`;
// Indicateur cliquable de la rangée du haut
// Destination de chaque tuile : flèche visible, et phrase lue en plus par les lecteurs d'écran
const HOME_KPI_GO = { backlog: 'la préparation du backlog', sprint: 'le sprint planning', health: 'la santé du backlog', next: 'la roadmap', discovery: 'les fiches de cadrage' };
const homeKpi = (id, act, label, value, sub, viz = '', cls = '') => `<button class="home-kpi ${cls}" id="kpi-${id}" ${act} title="Ouvrir ${HOME_KPI_GO[id]}">
  <span class="home-kpi-l">${label}</span><span class="home-kpi-go" aria-hidden="true">${ico('right')}</span><span class="home-kpi-v">${value}</span>${viz}<span class="home-kpi-s">${sub}</span><span class="sr-only"> Ouvrir ${HOME_KPI_GO[id]}.</span></button>`;

/* ------------------------- Rangée d'indicateurs ------------------------- */
// Autonomie du backlog (onglet Préparation) : sprints de travail prêt, ou points prêts sans vélocité ; tickets à affiner et à cadrer
function homeKpiBacklog() {
  const m = prepModel(), act = 'data-act="goto" data-tab="prep"';
  if (m.need) return homeKpi('backlog', act, 'Préparation', '–', 'Backlog Jira à lire');
  const v = m.sprints === null ? `${fcPts(m.pts.ready)}<small> pts prêts</small>` : `${fcPts(Math.round(m.sprints * 10) / 10)}<small> sprint${m.sprints >= 2 ? 's' : ''} prêt${m.sprints >= 2 ? 's' : ''}</small>`;
  const viz = m.sprints === null ? '' : homeBar(m.sprints / Math.max(prepMin() * 2, 1) * 100, m.low ? 'warn' : 'rel', `${prepSprintsTxt(m.sprints)} d’avance`);
  return homeKpi('backlog', act, 'Préparation', v, `${m.cols.refine.length} à affiner · ${m.cols.frame.length} à cadrer`, viz, m.low ? 'soon' : '');
}
// Le sprint planning du premier sprint à venir (sinon l'onglet, sans sprint choisi)
const homePlanAct = r => r.future && r.future[0] ? `data-act="pl-open" data-name="${esc(r.future[0].name)}"` : 'data-act="goto" data-tab="planning"';
// Charge du prochain sprint face à la vélocité moyenne (zone hachurée sur la jauge)
function homeKpiSprint(r) {
  const act = homePlanAct(r);
  if (r.need) return homeKpi('sprint', act, 'Prochain sprint', '–', 'Champ « Sprint » à associer ou backlog à relire');
  const x = r.future[0], v = r.vel;
  if (!x) return homeKpi('sprint', act, 'Prochain sprint', '–', 'Aucun sprint à venir');
  if (!x.verdict) return homeKpi('sprint', act, esc(x.name), `${fcPts(x.pts)}<small> pts</small>`, 'Vélocité inconnue : pas de comparaison');
  const max = Math.max(x.pts, v.avg) * 1.1, at = n => (n / max * 100).toFixed(1);
  const gauge = `<span class="home-gauge ${x.verdict}" role="img" aria-label="${esc(`${fcPts(x.pts)} points pour une capacité de ${sprVel(v)}`)}">
    <b style="left:${at(v.avg * SPR_MARGIN)}%;width:${(at(v.avg) - at(v.avg * SPR_MARGIN)).toFixed(1)}%" title="${esc('Capacité estimée : ' + sprVel(v) + ' pts')}"></b><i style="width:${at(x.pts)}%"></i></span>`;
  return homeKpi('sprint', act, esc(x.name), `${fcPts(x.pts)}<small> / ${sprVel(v)} pts</small>`,
    `<span class="spr-v ${x.verdict}">${SPR_VERDICT[x.verdict]}</span>${x.notReady.length ? ` <span class="home-warn">${plural(x.notReady.length, 'ticket')} pas prêt${x.notReady.length > 1 ? 's' : ''}</span>` : ''}`, gauge);
}
// Part des tickets suivis sans défaut de santé (anneau)
function homeKpiHealth(h) {
  const t = ordered().filter(i => !i.subtask).length, n = h.keys.size, pct = homePct(t - n, t);
  const ring = `<span class="home-ring ${pct >= 80 ? 'good' : pct >= 50 ? 'mid' : 'bad'}" style="--p:${pct}" role="img" aria-label="${pct} % des tickets sans défaut"><span>${pct}<small>%</small></span></span>`;
  return homeKpi('health', 'data-act="health"', 'Santé du backlog', `${n}<small> à corriger</small>`, n ? `${pct} % des ${t} tickets sans défaut` : 'Rien à signaler', ring, 'has-ring');
}
// Prochain jalon ou release ouverte datée
function homeKpiNext(next) {
  const act = 'data-act="goto" data-tab="roadmap"';
  if (!next) return homeKpi('next', act, 'Prochaine échéance', '–', 'Aucun jalon à venir');
  const k = Math.max(0, daysUntil(next.date));
  // Barre « 14 jours avant l'échéance » : pleine le jour J (au-delà de 14 jours, vide)
  const soon = k <= 7, bar = homeBar(100 - Math.min(k, 14) / 14 * 100, soon ? 'warn' : '', k ? `Dans ${plural(k, 'jour')}` : 'Aujourd’hui');
  return homeKpi('next', act, 'Prochaine échéance', k ? `J-${k}` : 'Aujourd’hui', `${soon ? `<span class="home-warn">${ico('bell')} Bientôt</span> ` : ''}<b>${esc(next.label)}</b> · ${frDate(next.date)}`, bar, soon ? 'soon' : '');
}
// Fiches de cadrage par statut (sans les abandonnées)
function homeKpiDiscovery() {
  const all = S.discovery.filter(f => f.status !== 'drop'), by = v => all.filter(f => f.status === v).length, x = expStats();
  const cls = { explore: 'c-new', test: 'c-ind', valid: 'c-done' };
  return homeKpi('discovery', 'data-act="goto" data-tab="discovery"', 'Discovery', `${all.length}<small> fiche${all.length > 1 ? 's' : ''}</small>`,
    x.total ? `${plural(x.run, 'expérience')} en cours` : all.length ? 'Aucune hypothèse à tester' : 'Aucune fiche de cadrage',
    homeStack(DISC_STATUS.filter(([v]) => cls[v]).map(([v, l]) => [l.toLowerCase(), by(v), cls[v]])));
}

// Message d'accueil : salutation (nom du compte Jira), date, semaine, jour du sprint en cours, et seulement si besoin
// une alerte de lecture ancienne. Le reste (état de Jira, heure de lecture, synchronisation) est dans le bandeau.
const HOME_STALE = 1;   // jours sans lecture du backlog avant l'alerte
// Numéro de semaine ISO 8601 (semaine du jeudi)
function homeWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())), day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
}
// « jour 6 sur 14 du Sprint 12 » : premier sprint en cours dont les dates sont connues
function homeSprintDay(r) {
  const x = r && !r.need && r.active.find(s => isDate(s.start) && isDate(s.end));
  if (!x) return '';
  const t = todayS(), m = sprTime(x, t), len = Math.max(1, m.len), k = Math.min(len, m.elapsed + 1);   // mêmes chiffres que la carte « Sprint en cours »
  return t >= x.start && t <= x.end ? `jour ${k} sur ${len} du ${esc(x.name)}` : '';
}
function homeHello(r) {
  const now = new Date(), name = jiraSess.authenticated ? String(jiraSess.name || '').trim() : '';
  const hi = `${now.getHours() >= 18 ? 'Bonsoir' : 'Bonjour'}${name ? ' ' + esc(name) : ''}`;
  const day = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const line = [`Nous sommes le ${esc(day)}`, `semaine ${homeWeek(now)}`, homeSprintDay(r)].filter(Boolean).join(' · ');
  const age = S.lastSync ? Math.floor((Date.now() - S.lastSync) / DAY) : 0;
  const stale = age >= HOME_STALE ? `<p class="home-stale" id="home-stale"><span class="home-warn">${ico('warn')}</span> Backlog lu il y a ${plural(age, 'jour')} : pensez à le relire (« Synchroniser », en haut).</p>` : '';
  // « Synchroniser » est déjà dans le bandeau, sur toutes les pages : ici, seulement la connexion qui manque
  const jira = jiraSess.authenticated ? '' : '<button class="btn primary small" data-act="goto" data-tab="jira">Connecter Jira</button>';
  // Sous la date (et l'avertissement éventuel) : la liste « À faire » (afaire.js)
  return `<section class="home-head"><div class="home-hi"><h2 id="home-hello">${hi}</h2><p class="home-day" id="home-day">${line}</p>${stale}${todoHTML(r)}</div>${jira}</section>`;
}
// 1. Changements constatés par la dernière lecture (S.changes, voir jira.js)
function homeChanges() {
  const c = S.changes, n = chgCount(c);
  if (!c) return homeCard('changes', 'Depuis la dernière lecture', '<p class="muted">Pas encore de comparaison : elle commence à la deuxième lecture du backlog.</p>');
  if (c.queryChanged) return homeCard('changes', 'Depuis la dernière lecture', '<p class="muted">La requête a changé : pas de comparaison avec la lecture précédente.</p>');
  if (!n) return homeCard('changes', 'Depuis la dernière lecture', homeOk('Aucun changement dans Jira'));
  const counts = [['Nouveaux', c.added.length], ['Terminés', c.done.length], ['Modifiés', c.changed.length], ['Sortis du backlog', c.removed.length]].filter(([, k]) => k)
    .map(([t, k]) => `<span class="chip">${t} : ${k}</span>`).join(' ');
  const keys = [...c.added.map(k => [k, 'nouveau']), ...c.done.map(k => [k, 'terminé']), ...c.changed.map(x => [x.key, 'modifié'])].filter(([k]) => iss(k));
  const list = keys.slice(0, HOME_CHG).map(([k, w]) => `<li>${homeKey(k)} ${esc(short(iss(k).summary, 60))} <span class="muted">· ${w}</span></li>`).join('');
  return homeCard('changes', `Depuis la dernière lecture <span class="muted">(${plural(n, 'changement')})</span>`,
    `<p>${counts}</p>${list ? `<ul class="home-list">${list}</ul>` : ''}`, goBtn('Voir les changements', 'data-act="changes"', 'small'));
}
// 2. Santé du backlog : une ligne par règle en défaut (healthReport, voir sante.js)
function homeHealth(h) {
  const n = h.keys.size;
  const top = Math.max(1, ...h.groups.map(g => g.items.length));
  const body = n ? `<ul class="home-list">${h.groups.map(({ r, items }) => `<li><span class="home-warn">${ico('warn')}</span> ${esc(r.label)} : <b>${items.length}</b>${homeBar(homePct(items.length, top), 'warn')}</li>`).join('')}</ul>`
    : homeOk('Rien à signaler selon les règles activées');
  return homeCard('health', `À traiter <span class="muted">(${plural(n, 'ticket')} à corriger)</span>`, body, goBtn('Ouvrir la santé du backlog', 'data-act="health"', 'small'));
}
// 3. Sprint en cours (voir suivi.js) : jour, objectif, avancement en tickets et en points, rythme, tickets à surveiller
// (absente quand aucun sprint n'est en cours ; un bloc par sprint actif)
function homeActive(r) {
  if (r.need || !r.active.length) return '';
  // Mêmes chiffres que l'onglet « Suivi du sprint » (suiviModel, suivi.js)
  const ms = r.active.map(x => suiviModel(x.name)).filter(Boolean);
  if (!ms.length) return '';
  const one = m => {
    const k = m.left, rest = k === null ? '' : k < 0 ? 'fin dépassée' : k === 0 ? 'dernier jour' : plural(k, 'jour') + ' restant' + (k > 1 ? 's' : '');
    const day = m.elapsed !== null && m.len > 0 && m.elapsed >= 0 && (k === null || k >= 0) ? `jour ${Math.min(m.len, m.elapsed + 1)} sur ${m.len}` : '';
    const when = [day, rest].filter(Boolean).join(' · '), n = m.watch.length;
    const prog = m.total ? `<p class="home-act-p">${m.finished.length} / ${plural(m.total, 'ticket')} terminé${m.finished.length > 1 ? 's' : ''}${m.base ? ` · ${fcPts(m.doneBase)} / ${sprPt(m.base)}` : ''}</p>${m.pctPts !== null ? homeBar(m.pctPts, m.pace === 'late' ? 'warn' : '', `${m.pctPts} % des points terminés`) : ''}`
      : '<p class="muted">Aucun ticket de travail dans ce sprint.</p>';
    const pace = { late: 'En retard sur le rythme', ahead: 'En avance sur le rythme', ok: 'Dans le rythme' }[m.pace];
    const warn = n ? `<p><span class="home-warn">${ico('warn')}</span> ${plural(n, 'ticket')} à surveiller</p>` : m.total ? homeOk('Rien à surveiller') : '';
    return `<div class="home-act" data-sprint="${esc(m.s.name)}"><p><b>${esc(m.s.name)}</b>${when ? ` <span class="muted">· ${when}</span>` : ''}</p>
      <p class="home-act-g${m.goal ? '' : ' muted'}">${m.goal ? `Objectif : ${esc(short(m.goal, 140))}` : 'Aucun objectif saisi dans Jira'}</p>${prog}${pace ? `<p class="home-act-r${m.pace === 'late' ? ' home-warn' : ''}">${pace}</p>` : ''}${warn}</div>`;
  };
  return homeCard('sprint-active', 'Sprint en cours', ms.map(one).join(''), goBtn('Ouvrir le suivi du sprint', 'data-act="goto" data-tab="suivi"', 'small'));
}
// 4. Prochain sprint (voir sprint.js) : le premier sprint à venir et le nombre d'autres
function homeSprint(r) {
  const more = goBtn('Préparer le sprint planning', homePlanAct(r), 'small') + ' <button type="button" class="btn small" data-act="sprint">Le sprint est-il prêt ?</button>';
  if (r.need) return homeCard('sprint', 'Prochain sprint', `<p class="muted">${esc(r.need)}</p>`);
  const x = r.future[0], v = r.vel, n = r.future.length - 1;
  const head = x ? `<p><b>${esc(x.name)}</b>${x.start ? ` <span class="muted">· début le ${frDate(x.start)}</span>` : ''}<br>${plural(x.items.length, 'ticket')} · ${sprVerdictHTML(x, v)}</p>`
    : `<p class="muted">${esc(sprNoFuture)}</p>`;
  const list = [
    x ? (x.notReady.length ? `<span class="home-warn">${ico('warn')}</span> ${plural(x.notReady.length, 'ticket')} pas prêt${x.notReady.length > 1 ? 's' : ''}` : `<span class="home-ok">${ico('check')} Tous les tickets sont prêts</span>`) : '',
    n > 0 ? `<span class="muted">${n} autre${n > 1 ? 's' : ''} sprint${n > 1 ? 's' : ''} à venir</span>` : '',
  ].filter(Boolean).map(t => `<li>${t}</li>`).join('');
  const note = x && v.src ? '<p class="muted">Capacité estimée d’après la vélocité.</p>' : '';
  return homeCard('sprint', 'Prochain sprint', head + (list ? `<ul class="home-list">${list}</ul>` : '') + note, more);
}
// 5. Meilleurs scores WSJF parmi les Epics / Features ouverts (types retenus dans l'onglet WSJF)
function homeWsjf() {
  const types = wsjfTypes(), list = ordered().filter(i => !i.subtask && i.cat !== 'done' && famOf(i) === 'big' && types.includes(i.type) && wsjf(i.key) !== null)
    .sort((a, b) => wsjf(b.key) - wsjf(a.key)).slice(0, HOME_TOP);
  const best = list.length ? wsjf(list[0].key) : 0;
  const body = list.length ? `<ol class="home-list home-rank">${list.map(i => `<li>${homeKey(i.key)} ${esc(short(i.summary, 50))} <span class="home-right home-score">${scoreHTML(i.key)}</span>${homeBar(homePct(wsjf(i.key), best), 'wsjf')}</li>`).join('')}</ol>`
    : '<p class="muted">Aucun epic ni feature ouvert n’est encore noté.</p>';
  return homeCard('wsjf', `Top ${HOME_TOP} WSJF <span class="muted">· ${FAMS.big}</span>`, body, goBtn('Priorisation WSJF', 'data-act="goto" data-tab="wsjf"', 'small'));
}
// 6. Prochains jalons de la roadmap (aujourd'hui compris), précédés des releases livrées depuis HOME_DELIVERED jours
// (texte vert, « Livrée le … ») ; une release ouverte et datée est un jalon à venir
const HOME_DELIVERED = 30;
// Jalons et releases ouvertes datées à venir (aujourd'hui compris), du plus proche au plus lointain ;
// une release porte son avancement (tickets de travail terminés)
function homeUpcoming() {
  const t = todayS(), rels = S.slices.filter(r => !relClosed(r)).map(r => ({ label: r.name, date: relDate(r), kind: 'Release', rel: r.id }));
  return [...S.milestones, ...rels].filter(m => isDate(m.date) && m.date >= t).sort((a, b) => a.date.localeCompare(b.date));
}
function homeRelBar(id) {
  const c = fcCount(fcWork(relItems(id)));
  return c.n ? `<span class="home-rel">${homeBar(homePct(c.n - c.open, c.n), 'rel', `${c.n - c.open} tickets terminés sur ${c.n}`)}<span class="muted">${homePct(c.n - c.open, c.n)} %</span></span>` : '';
}
function homeMilestones(up) {
  const t = todayS(), from = addDays(t, -HOME_DELIVERED);
  const done = S.slices.filter(r => relClosed(r) && r.delivered >= from).sort((a, b) => a.delivered.localeCompare(b.delivered));
  const list = up.slice(0, HOME_MS);
  const when = d => { const k = daysUntil(d, t); return k === 0 ? 'aujourd’hui' : k === 1 ? 'demain' : `dans ${k} j`; };
  const doneLi = r => `<li class="home-ms-done" title="Release clôturée"><b>${ico('check')} ${esc(r.name)}</b> <span>Release livrée</span><span class="home-right">Livrée le ${frDate(r.delivered)}</span></li>`;
  const body = list.length || done.length ? `<ul class="home-list">${done.map(doneLi).join('')}${list.map(m => `<li><b>${esc(m.label)}</b> <span class="muted">${esc(m.kind || '')}</span><span class="home-right">${frDate(m.date)} · ${when(m.date)}</span>${m.rel ? homeRelBar(m.rel) : ''}</li>`).join('')}</ul>`
    : '<p class="muted">Aucun jalon à venir : ajoutez-en dans la Roadmap.</p>';
  return homeCard('milestones', 'Prochains jalons', body, goBtn('Roadmap', 'data-act="goto" data-tab="roadmap"', 'small'));
}
// 7. Discovery : fiches par statut et fiches en attente d'une étape (voir discovery.js)
function homeDiscovery() {
  const all = S.discovery, by = v => all.filter(f => f.status === v).length;
  const more = goBtn('Fiches de cadrage', 'data-act="goto" data-tab="discovery"', 'small') + ' <button class="btn small" data-act="home-disc-new">+ Nouvelle fiche</button>';
  if (!all.length) return homeCard('discovery', 'Discovery', '<p class="muted">Aucune fiche de cadrage pour l’instant.</p>', more);
  const counts = DISC_STATUS.map(([v, l]) => [l, by(v)]).filter(([, k]) => k).map(([l, k]) => `<span class="chip">${esc(l)} : ${k}</span>`).join(' ');
  const todo = [
    ...all.filter(f => f.status === 'valid' && !f.jiraKey).map(f => [f, `validée, ticket ${lvl1Label()} à créer dans Jira`]),
    ...all.filter(f => f.jiraKey && !discCutKey(f) && f.status !== 'drop').map(f => [f, 'à découper en User Stories']),
    ...all.filter(f => discCutKey(f) && !discDone(f) && f.status !== 'drop').map(f => [f, 'à compléter : ' + discMissing(f).join(', ')]),
  ];
  const list = todo.slice(0, 4).map(([f, w]) => `<li><button class="link" data-act="disc-open" data-id="${esc(f.id)}">${esc(f.title || 'Sans titre')}</button> <span class="muted">· ${esc(w)}</span></li>`).join('');
  const done = all.filter(discDone).length;
  // Tickets livrés (terminés dans le backlog lu) dont le bilan n'est pas fait : étape 5 « Mesurer »
  const ship = all.filter(f => f.status !== 'drop' && discShipped(f) && !discRevDone(f)), k = ship.length;
  const bilan = k ? `<p id="home-bilan"><span class="home-warn">${ico('warn')}</span> ${plural(k, 'ticket')} ${esc(lvl1Label())} livré${k > 1 ? 's' : ''} sans bilan : ${ship.map(f =>
    `<button class="link" data-act="disc-open" data-id="${esc(f.id)}">${esc(f.title || 'Sans titre')}</button>`).join(', ')}</p>` : '';
  // Expériences (voir experiences.js) : en cours, à tester d'abord, alertes ; seulement s'il y a des hypothèses
  const x = expStats();
  const exp = x.total ? `<p id="home-exp">Expériences : ${x.run} en cours · ${x.first} à tester d’abord${x.alerts ? ` · <span class="home-warn">${ico('warn')} ${plural(x.alerts, 'alerte')}</span>` : ''}</p>` : '';
  return homeCard('discovery', `Discovery <span class="muted">(${plural(all.length, 'fiche')})</span>`,
    `<p>${counts}${done ? ` <span class="disc-st done">${done} Discovery terminée${done > 1 ? 's' : ''}</span>` : ''}</p>${list ? `<ul class="home-list">${list}</ul>` : homeOk('Aucune fiche en attente d’une étape')}${bilan}${exp}`,
    more + (x.total ? ' ' + goBtn('Expériences', 'data-act="goto" data-tab="experiences"', 'small') : ''));
}
function viewHome() {
  if (!S.order.length) return `${homeHello(null)}<section class="panel">${needJira()}</section>${homeDiscovery()}`;
  const h = healthReport(), r = sprintReport(), up = homeUpcoming();
  return `${homeHello(r)}
  <div class="home-kpis" id="home-kpis">${homeKpiBacklog()}${homeKpiSprint(r)}${homeKpiHealth(h)}${homeKpiNext(up[0])}${homeKpiDiscovery()}</div>
  <div class="home-grid">${homeChanges()}${homeHealth(h)}${homeActive(r)}${homeSprint(r)}${homeWsjf()}${homeMilestones(up)}${homeDiscovery()}</div>`;
}
