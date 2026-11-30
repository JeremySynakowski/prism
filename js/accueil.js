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
    x.total ? `${plural(x.run, 'expérience')} en cours` : all.length ? 'Aucune Test Card écrite' : 'Aucune fiche de cadrage',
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
function homeHello(r, withTodo = true) {
  const now = new Date(), name = jiraSess.authenticated ? String(jiraSess.name || '').trim() : '';
  const hi = `${now.getHours() >= 18 ? 'Bonsoir' : 'Bonjour'}${name ? ' ' + esc(name) : ''}`;
  const day = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const line = [`Nous sommes le ${esc(day)}`, `semaine ${homeWeek(now)}`, homeSprintDay(r)].filter(Boolean).join(' · ');
  const age = S.lastSync ? Math.floor((Date.now() - S.lastSync) / DAY) : 0;
  const stale = age >= HOME_STALE ? `<p class="home-stale" id="home-stale"><span class="home-warn">${ico('warn')}</span> Backlog lu il y a ${plural(age, 'jour')} : pensez à le relire (« Synchroniser », en haut).</p>` : '';
  // « Synchroniser » est déjà dans le bandeau, sur toutes les pages : ici, seulement la connexion qui manque
  const jira = jiraSess.authenticated ? '' : '<button class="btn primary small" data-act="goto" data-tab="jira">Connecter Jira</button>';
  // Sous la date (et l'avertissement éventuel) : la liste « À faire » (afaire.js)
  return `<section class="home-head"><div class="home-hi"><h2 id="home-hello">${hi}</h2><p class="home-day" id="home-day">${line}</p>${stale}${withTodo ? todoHTML(r) : ''}</div>${jira}</section>`;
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
  // Expériences (voir experiences.js) : en cours, à lancer, alertes ; seulement s'il y a des hypothèses
  const x = expStats();
  const exp = x.total ? `<p id="home-exp">Expériences : ${x.run} en cours · ${x.todo} à lancer${x.alerts ? ` · <span class="home-warn">${ico('warn')} ${plural(x.alerts, 'alerte')}</span>` : ''}</p>` : '';
  return homeCard('discovery', `Discovery <span class="muted">(${plural(all.length, 'fiche')})</span>`,
    `<p>${counts}${done ? ` <span class="disc-st done">${done} Discovery terminée${done > 1 ? 's' : ''}</span>` : ''}</p>${list ? `<ul class="home-list">${list}</ul>` : homeOk('Aucune fiche en attente d’une étape')}${bilan}${exp}`,
    more + (x.total ? ' ' + goBtn('Expériences', 'data-act="goto" data-tab="experiences"', 'small') : ''));
}

/* =====================================================================
   Accueil personnalisable : le PO choisit les composants affichés, leur ordre et leur taille (S.home.layout, voir stockage.js ;
   null : disposition par défaut, celle de HOME_DEFAULT). Registre HOME_WIDGETS : { id (stable, jamais renommé), group, label, desc,
   sizes ('tile' : tuile compacte, 'card' : carte large), def (taille par défaut), jira (exige le backlog lu), wide (occupe toute la
   largeur), render(size, ctx) → HTML ('' : rien à montrer) }. Un composant par indicateur calculé de Pilotage (id « met:… », généré
   depuis MET_CALC) et un par indicateur saisi non archivé (id « item:… »). Lecture seule : aucun appel à Jira.
   ===================================================================== */
const HOME_GROUPS = [['home', 'Accueil'], ['team', 'Équipe et flux'], ['tech', 'Technique et qualité'], ['predict', 'Prévisibilité'], ['value', 'Valeur'], ['mine', 'Mes indicateurs']];
const HOME_SIZE = { tile: 'Tuile', card: 'Carte' };
const HOME_UI = { edit: false, add: false, q: '', drag: null };   // état d'édition : jamais enregistré
const homeDom = id => String(id).replace(/[^\w-]/g, '-');
const homeSay = msg => { const z = $('#home-live'); if (!z) return; z.textContent = ''; setTimeout(() => { z.textContent = msg; }, 30); };
// Valeur d'un indicateur sur l'Accueil : tuile (un clic ouvre Pilotage) ou carte (détail, question de décision)
function homeMet(c, size, wid) {
  if (!c) return '';
  const dom = homeDom(wid), chip = c.state ? `<span class="met-chip ${c.state}">${MET_STATE[c.state]}</span>` : '';
  const none = c.kind === 'manual' ? 'Aucun relevé' : 'Données insuffisantes';
  const sub = c.res ? c.res.sub : (c.why || (c.kind === 'manual' ? 'Saisissez un premier relevé dans Pilotage.' : 'Pas assez de tickets ou de sprints lus pour une mesure fiable.'));
  if (size === 'tile') return `<button class="home-kpi home-met ${c.state}" id="home-${dom}" data-act="goto" data-tab="pilot" title="Ouvrir Pilotage">
    <span class="home-kpi-l">${esc(c.label)}</span><span class="home-kpi-go" aria-hidden="true">${ico('right')}</span>
    <span class="home-kpi-v">${c.res ? esc(c.res.value) : `<small>${none}</small>`}</span>${c.res ? metSpark(c.res.series) : ''}
    <span class="home-kpi-s">${chip}${chip ? ' ' : ''}${esc(sub)}</span><span class="sr-only"> Ouvrir Pilotage.</span></button>`;
  const st = c.setting, op = c.dir === 'up' ? '≥' : '≤', fmt = v => c.kind === 'manual' ? metFmtVal(v, c.item.unit) : metFr(v) + metUnit(c);
  const target = st.target !== null || st.threshold !== null ? `<p class="met-target muted">${st.target !== null ? `Cible ${op} ${esc(fmt(st.target))}` : ''}${st.target !== null && st.threshold !== null ? ' · ' : ''}${st.threshold !== null ? `seuil ${esc(fmt(st.threshold))}` : ''}</p>` : '';
  const body = `${c.res ? `<div class="met-v">${esc(c.res.value)}</div>${metSpark(c.res.series)}` : `<div class="met-v met-none muted">${none}</div>`}<p class="met-sub muted">${esc(sub)}</p>${target}
    <p class="met-q"><span class="muted">Pour décider :</span> ${esc(c.question || '')}</p>`;
  return homeCard(dom, `${esc(c.label)} ${chip}`, body, goBtn('Ouvrir Pilotage', 'data-act="goto" data-tab="pilot"', 'small'));
}
const HOME_WIDGETS = [
  { id: 'todo', group: 'home', label: 'À faire', desc: 'Vos tâches et les rappels automatiques du sprint, des releases et de la Discovery.', sizes: ['card'], def: 'card', wide: true, render: (s, c) => todoHTML(c.r) },
  { id: 'kpi-backlog', group: 'home', label: 'Préparation', desc: 'Sprints de travail prêt, tickets à affiner et à cadrer.', sizes: ['tile', 'card'], def: 'tile', jira: true, render: () => homeKpiBacklog() },
  { id: 'kpi-sprint', group: 'home', label: 'Prochain sprint (tuile)', desc: 'Charge du prochain sprint face à la vélocité moyenne.', sizes: ['tile', 'card'], def: 'tile', jira: true, render: (s, c) => homeKpiSprint(c.r) },
  { id: 'kpi-health', group: 'home', label: 'Santé du backlog (tuile)', desc: 'Part des tickets sans défaut de santé.', sizes: ['tile', 'card'], def: 'tile', jira: true, render: (s, c) => homeKpiHealth(c.h) },
  { id: 'kpi-next', group: 'home', label: 'Prochaine échéance', desc: 'Prochain jalon ou prochaine release datée.', sizes: ['tile', 'card'], def: 'tile', render: (s, c) => homeKpiNext(c.up[0]) },
  { id: 'kpi-discovery', group: 'home', label: 'Discovery (tuile)', desc: 'Fiches de cadrage par statut et expériences en cours.', sizes: ['tile', 'card'], def: 'tile', render: () => homeKpiDiscovery() },
  { id: 'changes', group: 'home', label: 'Depuis la dernière lecture', desc: 'Changements constatés dans Jira à la dernière lecture du backlog.', sizes: ['card'], def: 'card', jira: true, render: () => homeChanges() },
  { id: 'health', group: 'home', label: 'À traiter', desc: 'Les règles de santé du backlog en défaut, avec le nombre de tickets.', sizes: ['card'], def: 'card', jira: true, render: (s, c) => homeHealth(c.h) },
  { id: 'sprint-active', group: 'home', label: 'Sprint en cours', desc: 'Avancement, rythme et tickets à surveiller du sprint en cours.', sizes: ['card'], def: 'card', jira: true, render: (s, c) => homeActive(c.r) },
  { id: 'sprint', group: 'home', label: 'Prochain sprint (détail)', desc: 'Le premier sprint à venir : tickets, vélocité, tickets pas prêts.', sizes: ['card'], def: 'card', jira: true, render: (s, c) => homeSprint(c.r) },
  { id: 'wsjf', group: 'home', label: 'Top 5 WSJF', desc: 'Les meilleurs scores WSJF parmi les Epics / Features ouverts.', sizes: ['card'], def: 'card', jira: true, render: () => homeWsjf() },
  { id: 'milestones', group: 'home', label: 'Prochains jalons', desc: 'Jalons de la roadmap et releases à venir ou livrées récemment.', sizes: ['card'], def: 'card', jira: true, render: (s, c) => homeMilestones(c.up) },
  { id: 'discovery', group: 'home', label: 'Discovery (détail)', desc: 'Fiches en attente d’une étape, bilans à faire, expériences.', sizes: ['card'], def: 'card', render: () => homeDiscovery() },
  // Un composant par indicateur calculé de Pilotage (registre MET_CALC : pas de liste en double)
  ...MET_CALC.map(m => ({ id: 'met:' + m.id, group: m.persp, label: m.label, desc: m.question, sizes: ['tile', 'card'], def: 'tile',
    render: (s, c) => homeMet(c.card(m.persp, m.id), s, 'met:' + m.id) })),
];
// Disposition par défaut : exactement l'Accueil d'origine
const HOME_DEFAULT = ['todo', 'kpi-backlog', 'kpi-sprint', 'kpi-health', 'kpi-next', 'kpi-discovery', 'changes', 'health', 'sprint-active', 'sprint', 'wsjf', 'milestones', 'discovery'];
const HOME_STATIC = new Map(HOME_WIDGETS.map(w => [w.id, w]));
// Composant d'un identifiant, ou null (inconnu ; un indicateur saisi supprimé ou archivé n'existe plus)
function homeWidget(id) {
  if (HOME_STATIC.has(id)) return HOME_STATIC.get(id);
  const it = typeof id === 'string' && id.startsWith('item:') ? S.metrics.items.find(x => x.id === id.slice(5) && !x.archived) : null;
  return it ? { id, group: 'mine', label: it.name, desc: it.question || 'Indicateur saisi dans Pilotage.', sizes: ['tile', 'card'], def: 'tile', render: s => homeMet(metItemCard(it), s, id) } : null;
}
const homeCatalog = () => [...HOME_WIDGETS, ...S.metrics.items.filter(x => !x.archived).map(x => homeWidget('item:' + x.id))];
// Taille valable d'un composant (sinon sa taille par défaut ; 'card' pour un composant inconnu)
function homeSizeOk(id, size) {
  const w = homeWidget(id);
  if (!w) return size === 'tile' ? 'tile' : 'card';
  return w.sizes.includes(size) ? size : w.def;
}
const homeLayout = () => (S.home.layout || HOME_DEFAULT.map(id => ({ id, size: HOME_STATIC.get(id).def }))).map(x => ({ id: x.id, size: x.size }));
const homeLabel = id => { const w = homeWidget(id); return w ? w.label : 'Composant introuvable'; };

/* ----------------------------- Rendu ----------------------------- */
function homeCtx(jira) {
  const cache = {};
  const ctx = { r: null, h: null, up: homeUpcoming(), card: (persp, id) => {
    const l = cache[persp] || (cache[persp] = metCards(persp, true));
    return l.find(c => c.id === id);
  } };
  if (jira) { ctx.r = sprintReport(); ctx.h = healthReport(); }
  return ctx;
}
// Un composant en édition : poignée, monter / descendre, taille, retirer ; son contenu n'est plus actif
function homeEditBox(e, w, html, pos, total, jira) {
  const lbl = w ? w.label : 'Composant introuvable', both = w && w.sizes.length > 1, other = e.size === 'tile' ? 'card' : 'tile';
  const id = esc(e.id), q = esc(`« ${lbl} »`);
  const empty = !w ? '<p class="muted">Cet indicateur n’existe plus (supprimé ou archivé dans Pilotage). Retirez-le ; s’il est rétabli dans Pilotage, il reviendra ici tant que vous le gardez.</p>'
    : !jira && w.jira ? '<p class="muted">S’affichera après la lecture du backlog Jira.</p>' : '<p class="muted">Rien à montrer pour l’instant : ce composant apparaît quand il y a quelque chose à afficher.</p>';
  return `<div class="hw hw-${e.size}${w && w.wide ? ' hw-wide' : ''}${w ? '' : ' hw-lost'}" data-hw="${id}" draggable="true" tabindex="-1" role="group" aria-label="${esc(`${lbl}, ${HOME_SIZE[e.size].toLowerCase()}, position ${pos} sur ${total}`)}">
    <div class="hw-bar"><span class="hw-grip" aria-hidden="true" title="Glisser pour déplacer">${ico('grip')}</span><b class="hw-name">${esc(lbl)}</b>
      <button type="button" class="btn small quiet" data-act="hw-move" data-id="${id}" data-dir="-1" title="Monter" aria-label="Monter ${q}"${pos === 1 ? ' aria-disabled="true"' : ''}>${ico('up')}<span class="hw-t"> Monter</span></button>
      <button type="button" class="btn small quiet" data-act="hw-move" data-id="${id}" data-dir="1" title="Descendre" aria-label="Descendre ${q}"${pos === total ? ' aria-disabled="true"' : ''}>${ico('down')}<span class="hw-t"> Descendre</span></button>
      ${both ? `<button type="button" class="btn small quiet" data-act="hw-size" data-id="${id}" aria-label="Afficher ${q} en ${HOME_SIZE[other].toLowerCase()}">En ${HOME_SIZE[other].toLowerCase()}</button>` : ''}
      <button type="button" class="btn small quiet" data-act="hw-del" data-id="${id}" title="Retirer" aria-label="Retirer ${q} de l’Accueil">${ico('x')}<span class="hw-t"> Retirer</span></button></div>
    <div class="hw-body" inert>${html || empty}</div></div>`;
}
// Les composants dans l'ordre choisi ; les séquences consécutives de même taille partagent une grille (jamais de réordonnancement)
function homeBody(lay, ctx, edit, jira, skipFirst) {
  const runs = [];
  lay.forEach((e, n) => {
    if (skipFirst && n === 0) return;
    const w = homeWidget(e.id);
    if (!w && !edit) return;
    let html = w && (jira || !w.jira) ? w.render(e.size, ctx) : '';
    if (!html && !edit) return;
    if (edit) html = homeEditBox(e, w, html, n + 1, lay.length, jira);
    const kind = w && w.wide ? 'wide' : e.size, last = runs[runs.length - 1];
    if (last && last.kind === kind && kind !== 'wide') last.html.push(html); else runs.push({ kind, html: [html] });
  });
  let tiles = 0;
  return runs.map(r => {
    if (r.kind === 'wide') return r.html.map(h => `<div class="home-wide">${h}</div>`).join('');
    if (r.kind === 'tile') return `<div class="home-kpis${r.html.length < 5 ? ' few' : ''}"${tiles++ ? '' : ' id="home-kpis"'}>${r.html.join('')}</div>`;
    return `<div class="home-grid${r.html.length < 3 ? ' few' : ''}">${r.html.join('')}</div>`;
  }).join('');
}
function homeAddPanel(lay) {
  const used = new Set(lay.map(e => e.id)), cat = homeCatalog(), q = HOME_UI.q.trim().toLowerCase();
  const sec = HOME_GROUPS.map(([g, title]) => {
    const l = cat.filter(w => w.group === g);
    if (!l.length) return '';
    const li = l.map(w => {
      const txt = `${w.label} ${w.desc} ${title}`.toLowerCase(), done = used.has(w.id), q2 = esc(`« ${w.label} »`);
      return `<li data-hwq="${esc(txt)}"${q && !txt.includes(q) ? ' hidden' : ''}><div><b>${esc(w.label)}</b> <span class="muted">· ${w.sizes.length > 1 ? 'tuile ou carte' : HOME_SIZE[w.sizes[0]].toLowerCase()}</span><p class="muted">${esc(w.desc)}</p></div>
        ${done ? '<span class="chip home-add-done">Déjà affiché</span>' : `<button type="button" class="btn small" data-act="hw-add" data-id="${esc(w.id)}" aria-label="Ajouter ${q2}">Ajouter</button>`}</li>`;
    }).join('');
    return `<section class="home-add-g" data-hwg><h4>${esc(title)}</h4><ul class="home-add-list">${li}</ul></section>`;
  }).join('');
  return `<div class="home-add" id="home-add"><label for="hw-q" class="sr-only">Rechercher un composant</label>
    <input id="hw-q" class="f-input" type="search" autocomplete="off" placeholder="Rechercher un composant ou un indicateur…" value="${esc(HOME_UI.q)}">
    <p class="muted" id="hw-count" aria-live="polite"></p>${sec}</div>`;
}
// Filtre de la recherche : directement dans la page (sans tout redessiner, le focus reste dans le champ)
function homeFilter(v) {
  HOME_UI.q = v;
  const q = v.trim().toLowerCase();
  let n = 0;
  $$('#home-add [data-hwq]').forEach(li => { const ok = !q || li.dataset.hwq.includes(q); li.hidden = !ok; if (ok) n++; });
  $$('#home-add [data-hwg]').forEach(g => { g.hidden = !$$('[data-hwq]', g).some(li => !li.hidden); });
  const c = $('#hw-count'); if (c) c.textContent = q ? (n ? `${plural(n, 'composant')} trouvé${n > 1 ? 's' : ''}` : 'Aucun composant ne correspond.') : '';
}
function homeTools(lay) {
  if (!HOME_UI.edit) return `<div class="home-tools"><button type="button" class="btn small quiet" id="hw-edit" data-act="hw-edit">${ico('edit')} Personnaliser l’Accueil</button></div>`;
  return `<section class="panel home-edit" id="home-edit" aria-labelledby="home-edit-h">
    <div class="home-edit-top"><div><h3 id="home-edit-h" tabindex="-1">Personnaliser l’Accueil</h3>
      <p class="muted">Glissez un composant par sa poignée, ou utilisez « Monter » et « Descendre ». Chaque modification est enregistrée aussitôt.</p></div>
      <div class="home-edit-acts"><button type="button" class="btn small primary" id="hw-add-btn" data-act="hw-add-open" aria-expanded="${HOME_UI.add}" aria-controls="home-add">Ajouter un composant</button>
        <button type="button" class="btn small" data-act="hw-reset">Rétablir l’Accueil par défaut</button>
        <button type="button" class="btn small" id="hw-done" data-act="hw-done">Terminer</button></div></div>
    ${HOME_UI.add ? homeAddPanel(lay) : ''}</section>`;
}
function viewHome() {
  const jira = S.order.length > 0, edit = HOME_UI.edit, custom = !!S.home.layout, lay = homeLayout();
  const ctx = homeCtx(jira), inHead = !edit && lay.length > 0 && lay[0].id === 'todo';
  // Sans backlog lu et sans personnalisation : l'Accueil d'origine (invitation à lire Jira, puis la Discovery)
  if (!jira && !custom && !edit) return `${homeHello(null)}${homeTools(lay)}<section class="panel">${needJira()}</section>${homeDiscovery()}`;
  const empty = !lay.length ? `<section class="panel home-empty" id="home-empty"><p>Votre Accueil est vide.</p>${edit ? '' : `<p class="muted">Ajoutez les composants dont vous avez besoin, ou rétablissez l’Accueil par défaut.</p>
    <p><button type="button" class="btn small primary" data-act="hw-edit-add">Ajouter un composant</button> <button type="button" class="btn small" data-act="hw-reset">Rétablir l’Accueil par défaut</button></p>`}</section>` : '';
  return `${homeHello(ctx.r, inHead)}${homeTools(lay)}${jira ? '' : `<section class="panel">${needJira()}</section>`}${homeBody(lay, ctx, edit, jira, inHead)}${empty}${edit && lay.length ? '<div class="hw-end" id="hw-end">Déposer ici pour placer à la fin</div>' : ''}`;
}

/* ----------------------------- Actions ----------------------------- */
// Modifie la disposition (matérialise la disposition par défaut au premier changement), enregistre et redessine
function homeMutate(fn, say, focus) {
  const lay = homeLayout(); fn(lay);
  S.home.layout = lay; save(); render();
  if (say) homeSay(say);
  if (focus) focus();
}
const homeBox = id => $$('#view [data-hw]').find(x => x.dataset.hw === id);
const homeFocusBtn = (id, sel) => () => { const b = homeBox(id) && $(sel, homeBox(id)); if (b) b.focus(); };
function homeEdit(add) {
  HOME_UI.edit = true; if (add) HOME_UI.add = true; render();
  const f = add ? $('#hw-q') : $('#home-edit-h'); if (f) f.focus();
}
function homeDone() { HOME_UI.edit = false; HOME_UI.add = false; HOME_UI.q = ''; render(); const b = $('#hw-edit'); if (b) b.focus(); }
function homeAddOpen() {
  HOME_UI.add = !HOME_UI.add; render();
  const f = HOME_UI.add ? $('#hw-q') : $('#hw-add-btn'); if (f) f.focus();
}
function homeAdd(id) {
  const w = homeWidget(id);
  if (!w || homeLayout().some(e => e.id === id)) return;
  if (homeLayout().length >= HOME_MAX) return toast(`Votre Accueil ne peut pas dépasser ${HOME_MAX} composants.`, 'err');
  homeMutate(l => l.push({ id, size: w.def }), `« ${w.label} » ajouté à la fin de l’Accueil`, () => { const f = $('#hw-q'); if (f) f.focus(); });
}
function homeDel(id) {
  const lay = homeLayout(), i = lay.findIndex(e => e.id === id);
  if (i < 0) return;
  const name = homeLabel(id);
  homeMutate(l => l.splice(i, 1), `« ${name} » retiré de l’Accueil`, () => {
    const nxt = homeLayout()[Math.min(i, lay.length - 2)], b = nxt && homeBox(nxt.id);
    (b || $('#hw-add-btn') || $('#hw-edit') || document.body).focus();
  });
}
function homeMove(id, d) {
  const lay = homeLayout(), i = lay.findIndex(e => e.id === id), j = i + d;
  if (i < 0) return;
  if (j < 0 || j >= lay.length) return homeSay(`« ${homeLabel(id)} » est déjà ${d < 0 ? 'en premier' : 'en dernier'}`);
  homeMutate(l => { [l[i], l[j]] = [l[j], l[i]]; }, `« ${homeLabel(id)} » : position ${j + 1} sur ${lay.length}`, homeFocusBtn(id, `[data-act="hw-move"][data-dir="${d}"]`));
}
function homeSize(id) {
  const w = homeWidget(id), e = homeLayout().find(x => x.id === id);
  if (!w || !e || w.sizes.length < 2) return;
  const to = e.size === 'tile' ? 'card' : 'tile';
  homeMutate(l => { l.find(x => x.id === id).size = to; }, `« ${w.label} » affiché en ${HOME_SIZE[to].toLowerCase()}`, homeFocusBtn(id, '[data-act="hw-size"]'));
}
async function homeReset() {
  if (!await confirmBox('Rétablir l’Accueil par défaut ?\nVotre disposition (composants, ordre et tailles) sera perdue. Rien d’autre n’est modifié.')) return;
  S.home.layout = null; save(); render(); homeSay('Accueil par défaut rétabli');
  const f = $('#hw-add-btn') || $('#hw-edit'); if (f) f.focus();
}
// Glisser-déposer (HTML5) : jamais le seul moyen, « Monter » / « Descendre » font la même chose au clavier
function homeDragStart(e) {
  const w = HOME_UI.edit && e.target.closest ? e.target.closest('[data-hw]') : null;
  if (!w) return;
  HOME_UI.drag = w.dataset.hw; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', w.dataset.hw);
  setTimeout(() => w.classList.add('hw-drag'), 0);
}
function homeDropPos(e) {
  const t = e.target.closest && e.target.closest('[data-hw], #hw-end');
  if (!t || (t.dataset.hw && t.dataset.hw === HOME_UI.drag)) return null;
  if (t.id === 'hw-end') return { t, id: null, before: false };
  const r = t.getBoundingClientRect(), vertical = t.classList.contains('hw-wide');
  return { t, id: t.dataset.hw, before: vertical ? e.clientY < r.top + r.height / 2 : e.clientX < r.left + r.width / 2 };
}
const HOME_DRAG_CLS = ['hw-over-b', 'hw-over-a', 'hw-end-on'];
function homeDragClear() { $$('#view .hw-over-b, #view .hw-over-a, #view .hw-drag, #view .hw-end-on').forEach(x => x.classList.remove(...HOME_DRAG_CLS, 'hw-drag')); }
function homeDragOver(e) {
  if (!HOME_UI.drag) return;
  const p = homeDropPos(e); if (!p) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  $$('#view .hw-over-b, #view .hw-over-a, #view .hw-end-on').forEach(x => x.classList.remove(...HOME_DRAG_CLS));
  p.t.classList.add(p.id === null ? 'hw-end-on' : p.before ? 'hw-over-b' : 'hw-over-a');
}
function homeDrop(e) {
  if (!HOME_UI.drag) return;
  const p = homeDropPos(e), from = HOME_UI.drag; HOME_UI.drag = null; homeDragClear();
  if (!p) return;
  e.preventDefault();
  homeMutate(l => {
    const i = l.findIndex(x => x.id === from); if (i < 0) return;
    const [m] = l.splice(i, 1), j = p.id === null ? l.length : l.findIndex(x => x.id === p.id) + (p.before ? 0 : 1);
    l.splice(j < 0 ? l.length : j, 0, m);
  }, `« ${homeLabel(from)} » déplacé`, homeFocusBtn(from, '[data-act="hw-move"][data-dir="1"]'));
}
function homeDragEnd() { HOME_UI.drag = null; homeDragClear(); }
