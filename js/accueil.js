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
const HOME_KPI_GO = { backlog: 'la préparation du backlog', get sprint() { return isKanban() ? 'le haut du backlog prêt à tirer' : 'le sprint planning'; }, health: 'la santé du backlog', next: 'la roadmap', discovery: 'les fiches de cadrage' };
const homeKpi = (id, act, label, value, sub, viz = '', cls = '') => `<button class="home-kpi ${cls}" id="kpi-${id}" ${act} title="Ouvrir ${HOME_KPI_GO[id]}">
  <span class="home-kpi-l">${label}</span><span class="home-kpi-go" aria-hidden="true">${ico('right')}</span><span class="home-kpi-v">${value}</span>${viz}<span class="home-kpi-s">${sub}</span><span class="sr-only"> Ouvrir ${HOME_KPI_GO[id]}.</span></button>`;

/* ------------------------- Rangée d'indicateurs ------------------------- */
// Autonomie du backlog (onglet Préparation) : sprints de travail prêt, ou points prêts sans vélocité ; tickets à affiner et à cadrer
function homeKpiBacklog() {
  const m = prepModel(), act = 'data-act="goto" data-tab="prep"';
  if (m.need) return homeKpi('backlog', act, 'Préparation', '–', 'Backlog Jira à lire');
  const kb = isKanban(), v = m.sprints === null ? (kb ? `${m.cols.ready.length}<small> tickets prêts</small>` : `${fcPts(m.pts.ready)}<small> pts prêts</small>`)
    : `${fcPts(Math.round(m.sprints * 10) / 10)}<small> ${kb ? 'semaine' : 'sprint'}${sx(m.sprints >= 2 ? 2 : 1)} prêt${kb ? 'e' : ''}${sx(m.sprints >= 2 ? 2 : 1)}</small>`;
  const viz = m.sprints === null ? '' : homeBar(m.sprints / Math.max(prepMin() * 2, 1) * 100, m.low ? 'warn' : 'rel', `${prepSprintsTxt(m.sprints)} d’avance`);
  return homeKpi('backlog', act, 'Préparation', v, `${m.cols.refine.length} à affiner · ${m.cols.frame.length} à cadrer`, viz, m.low ? 'soon' : '');
}
// Le sprint planning du premier sprint à venir (sinon l'onglet, sans sprint choisi)
const homePlanAct = r => r.future && r.future[0] ? `data-act="pl-open" data-name="${esc(r.future[0].name)}"` : 'data-act="goto" data-tab="planning"';
// Charge du prochain sprint face à la vélocité moyenne (zone hachurée sur la jauge)
function homeKpiSprint(r) {
  if (isKanban()) return kbHomeKpi();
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
  if (isKanban()) return S.order.length ? kbHomeDay() : '';
  const x = r && !r.need && r.active.find(s => isDate(s.start) && isDate(s.end));
  if (!x) return '';
  const t = todayS(), m = sprTime(x, t), len = Math.max(1, m.len), k = Math.min(len, m.elapsed + 1);   // mêmes chiffres que la carte « Sprint en cours »
  return t >= x.start && t <= x.end ? `jour ${k} sur ${len} du ${esc(x.name)}` : '';
}
// todo : true (la liste « À faire »), false (rien) ou le HTML déjà prêt de son emplacement (mode « Personnaliser »)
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
  return `<section class="home-head"><div class="home-hi"><h2 id="home-hello">${hi}</h2><p class="home-day" id="home-day">${line}</p>${stale}${withTodo === true ? todoHTML(r) : withTodo || ''}</div>${jira}</section>`;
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
  if (isKanban()) return kbHomeActive();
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
    const pace = { late: 'En retard sur le rythme', watch: 'Rythme à surveiller', ahead: 'En avance sur le rythme', ok: 'Dans le rythme' }[m.pace];
    const warn = n ? `<p><span class="home-warn">${ico('warn')}</span> ${plural(n, 'ticket')} à surveiller</p>` : m.total ? homeOk('Rien à surveiller') : '';
    return `<div class="home-act" data-sprint="${esc(m.s.name)}"><p><b>${esc(m.s.name)}</b>${when ? ` <span class="muted">· ${when}</span>` : ''}</p>
      <p class="home-act-g${m.goal ? '' : ' muted'}">${m.goal ? `Objectif : ${esc(short(m.goal, 140))}` : 'Aucun objectif saisi dans Jira'}</p>${prog}${pace ? `<p class="home-act-r${m.pace === 'late' || m.pace === 'watch' ? ' home-warn' : ''}">${pace}</p>` : ''}${warn}</div>`;
  };
  return homeCard('sprint-active', 'Sprint en cours', ms.map(one).join(''), goBtn('Ouvrir le suivi du sprint', 'data-act="goto" data-tab="suivi"', 'small'));
}
// 4. Prochain sprint (voir sprint.js) : le premier sprint à venir et le nombre d'autres
function homeSprint(r) {
  if (isKanban()) return kbHomeReady();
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
    ...all.filter(f => f.status === 'valid' && !discKey(f)).map(f => [f, discKeyBad(f) ? 'validée, clé Jira à corriger' : `validée, ticket ${lvl1Label()} à créer dans Jira`]),
    ...all.filter(f => discKey(f) && !discCutKey(f) && f.status !== 'drop').map(f => [f, 'à découper en User Stories']),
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
    `<p>${counts}${done ? ` <span class="disc-st done">${done} Discovery terminée${done > 1 ? 's' : ''}</span>` : ''}</p>${list ? `<ul class="home-list">${list}</ul>` : homeOk('Aucune fiche en attente d’une étape')}${discWaitingHTML('home-disc-wait')}${bilan}${exp}`,
    more + (x.total ? ' ' + goBtn('Expériences', 'data-act="goto" data-tab="experiences"', 'small') : ''));
}

/* =====================================================================
   Accueil personnalisable : le PO choisit les composants affichés et les place où il veut sur une grille de 12 colonnes
   (S.home.layout = [{ id, x, y, w, h }], voir stockage.js ; null : disposition par défaut, celle de HOME_DEFAULT rangée par homeFlow). Registre HOME_WIDGETS : { id (stable, jamais renommé), group, label, desc,
   sizes ('tile' : tuile compacte, 'card' : carte large), def (taille par défaut), jira (exige le backlog lu), wide (occupe toute la
   largeur), render(size, ctx) → HTML ('' : rien à montrer) }. Un composant par indicateur calculé de Pilotage (id « met:… », généré
   depuis MET_CALC) et un par indicateur saisi non archivé (id « item:… »). Lecture seule : aucun appel à Jira.
   ===================================================================== */
const HOME_GROUPS = [['home', 'Accueil'], ['team', 'Équipe et flux'], ['tech', 'Technique et qualité'], ['predict', 'Prévisibilité'], ['value', 'Valeur'], ['mine', 'Mes indicateurs']];
const HOME_SIZE = { tile: 'Tuile', card: 'Carte' };
// État d'édition : jamais enregistré. eff : hauteur réellement rendue de chaque composant, en lignes (mesurée) ; hist : annuler / rétablir
const HOME_UI = { edit: false, add: false, pre: false, q: '', drag: null, eff: {}, hist: { past: [], future: [] }, fresh: '', last: '', src: [], off: 0, ro: null };
const homeDom = id => String(id).replace(/[^\w-]/g, '-');
const homeSay = msg => { const z = $('#home-live'); if (!z) return; z.textContent = ''; setTimeout(() => { z.textContent = msg; }, 30); };
const homeReduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
// Un clic sur un indicateur ouvre Pilotage directement sur sa perspective (segment mémorisé comme au clic sur l'onglet)
function homeMetGo(persp) {
  if (MET_SEGS.some(x => x[0] === persp)) { try { localStorage.setItem('opo-pilot-seg', persp); } catch { /* segment non mémorisé */ } MET_UI.edit = null; MET_UI.read = null; }
  go('pilot');
}
// Valeur d'un indicateur sur l'Accueil : tuile (un clic ouvre Pilotage) ou carte (détail, question de décision)
function homeMet(c, size, wid) {
  if (!c) return '';
  const dom = homeDom(wid), chip = c.state ? `<span class="met-chip ${c.state}">${MET_STATE[c.state]}</span>` : '';
  const none = c.kind === 'manual' ? 'Aucun relevé' : 'Données insuffisantes';
  const sub = c.res ? c.res.sub : (c.why || (c.kind === 'manual' ? 'Saisissez un premier relevé dans Pilotage.' : metNoneTxt()));
  if (size === 'tile') return `<button class="home-kpi home-met ${c.state}" id="home-${dom}" data-act="home-met" data-persp="${esc(c.persp || '')}" title="Ouvrir Pilotage, ${MET_SHORT[c.persp] ? ', ' + esc(MET_SHORT[c.persp]) : ''}">
    <span class="home-kpi-l">${esc(c.label)}</span><span class="home-kpi-go" aria-hidden="true">${ico('right')}</span>
    <span class="home-kpi-v">${c.res ? esc(c.res.value) : `<small>${none}</small>`}</span>${c.res ? metSpark(c.res.series) : ''}
    <span class="home-kpi-s">${chip}${chip ? ' ' : ''}${esc(sub)}</span><span class="sr-only"> Ouvrir Pilotage.</span></button>`;
  const st = c.setting, op = c.dir === 'up' ? '≥' : '≤', fmt = v => c.kind === 'manual' ? metFmtVal(v, c.item.unit) : metFr(v) + metUnit(c);
  const target = st.target !== null || st.threshold !== null ? `<p class="met-target muted">${st.target !== null ? `Cible ${op} ${esc(fmt(st.target))}` : ''}${st.target !== null && st.threshold !== null ? ' · ' : ''}${st.threshold !== null ? `seuil ${esc(fmt(st.threshold))}` : ''}</p>` : '';
  const body = `${c.res ? `<div class="met-v">${esc(c.res.value)}</div>${metSpark(c.res.series)}` : `<div class="met-v met-none muted">${none}</div>`}<p class="met-sub muted">${esc(sub)}</p>${target}
    <p class="met-q"><span class="muted">Pour décider :</span> ${esc(c.question || '')}</p>`;
  return homeCard(dom, `${esc(c.label)} ${chip}`, body, goBtn('Ouvrir Pilotage', `data-act="home-met" data-persp="${esc(c.persp || '')}"`, 'small'));
}
const HOME_WIDGETS = [
  { id: 'todo', group: 'home', label: 'À faire', get desc() { return `Vos tâches et les rappels automatiques ${isKanban() ? 'de la revue de période' : 'du sprint'}, des releases et de la Discovery.`; }, sizes: ['card'], def: 'card', wide: true, render: (s, c) => todoHTML(c.r) },
  { id: 'kpi-backlog', group: 'home', label: 'Préparation', get desc() { return `${isKanban() ? 'Semaines' : 'Sprints'} de travail prêt, tickets à affiner et à cadrer.`; }, sizes: ['tile', 'card'], def: 'tile', jira: true, render: () => homeKpiBacklog() },
  { id: 'kpi-sprint', group: 'home', get label() { return `${voc('next')} (tuile)`; }, get desc() { return isKanban() ? 'Tickets prêts en haut du backlog.' : 'Charge du prochain sprint face à la vélocité moyenne.'; }, sizes: ['tile', 'card'], def: 'tile', jira: true, render: (s, c) => homeKpiSprint(c.r) },
  { id: 'kpi-health', group: 'home', label: 'Santé du backlog (tuile)', desc: 'Part des tickets sans défaut de santé.', sizes: ['tile', 'card'], def: 'tile', jira: true, render: (s, c) => homeKpiHealth(c.h) },
  { id: 'kpi-next', group: 'home', label: 'Prochaine échéance', desc: 'Prochain jalon ou prochaine release datée.', sizes: ['tile', 'card'], def: 'tile', render: (s, c) => homeKpiNext(c.up[0]) },
  { id: 'kpi-discovery', group: 'home', label: 'Discovery (tuile)', desc: 'Fiches de cadrage par statut et expériences en cours.', sizes: ['tile', 'card'], def: 'tile', render: () => homeKpiDiscovery() },
  { id: 'changes', group: 'home', label: 'Depuis la dernière lecture', desc: 'Changements constatés dans Jira à la dernière lecture du backlog.', sizes: ['card'], def: 'card', jira: true, render: () => homeChanges() },
  { id: 'health', group: 'home', label: 'À traiter', desc: 'Les règles de santé du backlog en défaut, avec le nombre de tickets.', sizes: ['card'], def: 'card', jira: true, render: (s, c) => homeHealth(c.h) },
  { id: 'sprint-active', group: 'home', get label() { return voc('cur'); }, get desc() { return isKanban() ? 'Tickets terminés dans la période, travail en cours et tickets qui vieillissent.' : 'Avancement, rythme et tickets à surveiller du sprint en cours.'; }, sizes: ['card'], def: 'card', jira: true, render: (s, c) => homeActive(c.r) },
  { id: 'sprint', group: 'home', get label() { return `${voc('next')} (détail)`; }, get desc() { return isKanban() ? 'Le haut du backlog : tickets à tirer ensuite et ceux qui ne sont pas prêts.' : 'Le premier sprint à venir : tickets, vélocité, tickets pas prêts.'; }, sizes: ['card'], def: 'card', jira: true, render: (s, c) => homeSprint(c.r) },
  { id: 'wsjf', group: 'home', label: 'Top 5 WSJF', desc: 'Les meilleurs scores WSJF parmi les Epics / Features ouverts.', sizes: ['card'], def: 'card', jira: true, render: () => homeWsjf() },
  { id: 'milestones', group: 'home', label: 'Prochains jalons', desc: 'Jalons de la roadmap et releases à venir ou livrées récemment.', sizes: ['card'], def: 'card', jira: true, render: (s, c) => homeMilestones(c.up) },
  { id: 'discovery', group: 'home', label: 'Discovery (détail)', desc: 'Fiches en attente d’une étape, bilans à faire, expériences.', sizes: ['card'], def: 'card', render: () => homeDiscovery() },
  // Un composant par indicateur calculé de Pilotage (registre MET_CALC : pas de liste en double)
  ...MET_CALC.map(m => ({ id: 'met:' + m.id, group: m.persp, get label() { return m.label; }, get desc() { return m.question; }, scrumOnly: !!m.scrumOnly, sizes: ['tile', 'card'], def: 'tile',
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
const homeCatalog = () => [...HOME_WIDGETS.filter(w => !(w.scrumOnly && isKanban())), ...S.metrics.items.filter(x => !x.archived).map(x => homeWidget('item:' + x.id))];
// Taille d'une ancienne disposition { id, size } (sinon la taille par défaut du composant ; 'card' pour un composant inconnu)
function homeSizeOk(id, size) {
  const w = homeWidget(id);
  if (!w) return size === 'tile' ? 'tile' : 'card';
  return w.sizes.includes(size) ? size : w.def;
}
/* Grille de 12 colonnes pour tous les composants : { id, x, y, w, h } (colonne de départ 0 à 11, ligne de départ, largeur en colonnes,
   hauteur en lignes). Une ligne fait HOME_ROW px et l'espace entre deux lignes HOME_GAP px : un composant de n lignes mesure donc
   n × HOME_PITCH − HOME_GAP px. « Tuile » et « carte » ne sont que des tailles par défaut et des préréglages : un composant qui sait les
   deux (sizes) est rendu en tuile quand il occupe 4 colonnes ou moins, en carte au-delà. Une carte n'est jamais coupée : h est une
   hauteur minimale, la hauteur réellement rendue est mesurée (HOME_UI.eff, en lignes arrondies vers le haut) et sert au placement
   (fantôme, poussée, remontée) : ce que l'on voit en édition est ce que l'on verra ensuite. Aucun chevauchement (homePack). */
const HOME_COLS = 12, HOME_ROW = 20, HOME_GAP = 20, HOME_PITCH = HOME_ROW + HOME_GAP, HOME_HMAX = 60, HOME_YMAX = 800, HOME_TILE_MAX = 4, HOME_UNIT = 2;
const homeClamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
// Dimensions [largeur, hauteur] d'un composant à sa taille par défaut ou préréglée (tuile : 5 lignes, carte : 9 lignes)
function homeDims(id, size) {
  const w = homeWidget(id);
  if (w && w.wide) return [HOME_COLS, 6];
  if (size === 'tile') return [3, 5];
  return w && w.sizes.length > 1 ? [6, 9] : [4, 9];
}
// Dimensions minimales [colonnes, lignes] : une tuile reste lisible à 2 colonnes, un indicateur à 3, une carte de détail à 4
function homeMin(id) {
  const w = homeWidget(id);
  if (!w) return [1, 1];
  if (w.wide) return [6, 3];
  return w.sizes.length > 1 ? [String(id).startsWith('kpi-') ? 2 : 3, 3] : [4, 3];
}
const homeSizeOf = (e, w) => w && w.sizes.length < 2 ? w.sizes[0] : e.w <= HOME_TILE_MAX ? 'tile' : 'card';
const homeEh = (e, eff = HOME_UI.eff) => Math.max(e.h, eff[e.id] || 0);
const homeHit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/* Fait tenir la disposition : bornes recadrées (jamais hors grille, jamais sous la taille minimale), puis le composant « pin » (celui qu'on
   vient de déplacer ou de redimensionner) garde exactement sa place et les autres, seulement s'ils le gênent, sont poussés vers le bas.
   Placement libre : aucun compactage, ni vertical ni latéral. Un composant posé dans un espace vide ne fait bouger aucun autre, et le
   composant qui part laisse son vide. Une disposition sans chevauchement est donc un point fixe. eff : hauteurs réellement rendues (lignes),
   prises à la place de h quand elles sont plus grandes. Rend une nouvelle liste triée par ligne puis par colonne. */
function homePack(lay, pin, eff) {
  const ef = eff || {}, eh = e => Math.max(e.h, ef[e.id] || 0);
  const fit = e => { const [mw, mh] = homeMin(e.id), w = homeClamp(e.w, mw, HOME_COLS), h = homeClamp(e.h, mh, HOME_HMAX); return { id: e.id, x: homeClamp(e.x, 0, HOME_COLS - w), y: homeClamp(e.y, 0, HOME_YMAX), w, h }; };
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + eh(b) && b.y < a.y + eh(a);
  const all = lay.map(fit), at = new Map(all.map((e, i) => [e, i])), cmp = (a, b) => a.y - b.y || a.x - b.x || at.get(a) - at.get(b);
  const placed = all.filter(e => e.id === pin);
  all.filter(e => e.id !== pin).sort(cmp).forEach(e => { let o; while ((o = placed.find(p => hit(e, p)))) e.y = o.y + eh(o); placed.push(e); });
  return placed.sort(cmp);
}
/* Range des composants { id, size } à la suite, comme l'ancien Accueil : les tuiles côte à côte (3 colonnes chacune, réparties sur la
   largeur à partir de 5), les cartes 3 par ligne (2 pour un indicateur en carte), un composant « large » (À faire) seul sur sa ligne. */
function homeFlow(items) {
  const out = [], kind = it => { const w = homeWidget(it.id); return w && w.wide ? 'wide' : it.size; };
  let y = 0, i = 0;
  while (i < items.length) {
    const k = kind(items[i]); let j = i;
    while (j < items.length && kind(items[j]) === k) j++;
    const run = items.slice(i, j); i = j;
    if (k === 'wide') run.forEach(it => { const [w, h] = homeDims(it.id, 'card'); out.push({ id: it.id, x: 0, y, w, h }); y += h; });
    else if (k === 'tile') {
      const th = homeDims('kpi-next', 'tile')[1];
      for (let a = 0; a < run.length; a += 6) {
        const ch = run.slice(a, a + 6), n = ch.length; let x = 0;
        ch.forEach((it, m) => { const w = n === 5 ? [2, 2, 3, 3, 2][m] : n > 5 ? Math.floor(HOME_COLS / n) + (m < HOME_COLS % n ? 1 : 0) : 3; out.push({ id: it.id, x, y, w, h: th }); x += w; });
        y += th;
      }
    } else {
      let x = 0, rh = 0;
      run.forEach(it => { const [w, h] = homeDims(it.id, 'card'); if (x + w > HOME_COLS) { y += rh; x = 0; rh = 0; } out.push({ id: it.id, x, y, w, h }); x += w; rh = Math.max(rh, h); });
      y += rh;
    }
  }
  return out;
}
const homeLayout = () => S.home.layout ? S.home.layout.map(e => ({ ...e })) : homeFlow(HOME_DEFAULT.map(id => ({ id, size: HOME_STATIC.get(id).def })));
// Disposition telle qu'affichée (hauteurs mesurées comprises), point de départ de tout geste
const homeBase = () => homePack(homeLayout(), null, HOME_UI.eff);
const homeSet = layout => { const saved = S.home.saved; S.home = layout ? { layout, u: HOME_UNIT } : { layout: null }; if (saved && saved.length) S.home.saved = saved; };
const homeLabel = id => { const w = homeWidget(id); return w ? w.label : 'Composant introuvable'; };
const homeGeo = e => `colonne ${e.x + 1}, ligne ${(e.ly ?? e.y) + 1}, largeur ${e.w}, hauteur ${homeEh(e)}`;
const homeCell = e => `grid-column:${e.x + 1} / span ${e.w};grid-row:${e.y + 1} / span ${homeEh(e)};--n:${homeEh(e)}`;
/* Un composant « À faire » seul en haut sur toute la largeur reste dans le bandeau d'accueil (comme avant) : il n'est pas une cellule de la
   grille, et les autres composants sont décalés d'autant. Rend { head, cells (y ramené à la grille), off (lignes retirées) }. */
function homeBoard(pk) {
  const f = pk[0], head = f && f.id === 'todo' && f.x === 0 && f.y === 0 && f.w === HOME_COLS ? f : null;
  const rest = pk.filter(e => e !== head), off = head && rest.length ? Math.min(...rest.map(e => e.y)) : 0;
  return { head, cells: rest.map(e => ({ ...e, y: e.y - off, ly: e.y })), off };
}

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

/* Un composant en édition : exactement le même cadre que hors édition (même taille, même contenu), sans rien ajouter à sa hauteur ; la barre
   d'outils (déplacer, tuile / carte, retirer) se superpose au survol ou au focus, les huit poignées de taille sont sur les quatre bords et les quatre coins. */
function homeEditBox(e, w, html, jira, head) {
  const lbl = w ? w.label : 'Composant introuvable', size = homeSizeOf(e, w), other = size === 'tile' ? 'card' : 'tile', both = w && w.sizes.length > 1;
  const id = esc(e.id), q = esc(`« ${lbl} »`);
  const empty = !w ? '<p class="muted">Cet indicateur n’existe plus (supprimé ou archivé dans Pilotage). Retirez-le ; s’il est rétabli dans Pilotage, il reviendra ici tant que vous le gardez.</p>'
    : !jira && w.jira ? '<p class="muted">S’affichera après la lecture du backlog Jira.</p>' : '<p class="muted">Rien à montrer pour l’instant : ce composant n’apparaît pas hors du mode « Personnaliser » tant qu’il n’y a rien à afficher.</p>';
  const cls = `hw hw-${size}${w && w.wide ? ' hw-wide' : ''}${head ? ' hw-head' : ''}${w ? '' : ' hw-lost'}${HOME_UI.fresh === e.id ? ' hw-new' : ''}`;
  return `<div class="${cls}" data-hw="${id}" style="${head ? '' : homeCell(e)}" tabindex="0" role="group" aria-describedby="hw-help" aria-label="${esc(`${lbl}, ${homeGeo(e)}`)}">
    <div class="hw-body" inert>${html || `<div class="panel hw-empty">${empty}</div>`}</div>
    <div class="hw-bar"><span class="hw-grip" aria-hidden="true" title="Saisir ici ou n’importe où sur le composant pour le déplacer">${ico('grip')}</span><b class="hw-name">${esc(lbl)}</b>
      ${both ? `<button type="button" class="btn small" data-act="hw-size" data-id="${id}" aria-label="Afficher ${q} en ${HOME_SIZE[other].toLowerCase()}">En ${HOME_SIZE[other].toLowerCase()}</button>` : ''}
      <button type="button" class="btn small" data-act="hw-del" data-id="${id}" title="Retirer" aria-label="Retirer ${q} de l’Accueil">${ico('x')}<span class="hw-t"> Retirer</span></button></div>
    ${head ? '' : ['e', 's', 'se', 'n', 'w', 'nw', 'ne', 'sw'].map(d => `<span class="hw-resize hw-rz-${d}" data-edge="${d}" aria-hidden="true" title="Tirer pour redimensionner"></span>`).join('')}</div>`;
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

/* Préréglages de disposition : des constantes [id, colonne, ligne, largeur, hauteur] (lignes de 40 px : tuile 5, carte 9), nettoyées par
   homeClean comme toute disposition. items null : l'Accueil d'origine (disposition par défaut). Ils ne citent que des composants du
   catalogue de base (jamais un indicateur saisi, propre à chaque utilisateur) ; un composant sans contenu garde sa place, comme ailleurs. */
const HOME_PRESETS = [
  { id: 'defaut', label: 'Par défaut', desc: 'L’Accueil d’origine : À faire, les cinq tuiles, puis les cartes.', items: null },
  { id: 'equipe', label: 'Pilotage d’équipe', get desc() { return `Flux, cycle time, lead time, travail en cours, débit, stabilité ${isKanban() ? 'du débit' : 'de la vélocité, engagé contre livré'}.`; }, items: [
    ['met:flow-time', 0, 0, 3, 5], ['met:lead', 3, 0, 3, 5], ['met:cycle', 6, 0, 3, 5], ['met:wip', 9, 0, 3, 5],
    ['met:throughput', 0, 5, 3, 5], ['met:wip-age', 3, 5, 3, 5], ['met:vel-stab', 6, 5, 3, 5], ['kpi-sprint', 9, 5, 3, 5],
    ['met:commit-done', 0, 10, 6, 9], ['met:size', 6, 10, 6, 9]] },
  { id: 'sprint', get label() { return voc('menu'); }, get desc() { return isKanban() ? 'À faire, la période en cours, le haut du backlog prêt à tirer, la santé du backlog et la préparation.' : 'À faire, le sprint en cours, le prochain sprint, la santé du backlog et la préparation.'; }, items: [
    ['todo', 0, 0, 12, 6],
    ['kpi-sprint', 0, 6, 3, 5], ['kpi-backlog', 3, 6, 3, 5], ['kpi-health', 6, 6, 3, 5], ['kpi-next', 9, 6, 3, 5],
    ['sprint-active', 0, 11, 6, 9], ['sprint', 6, 11, 6, 9], ['health', 0, 20, 6, 9], ['changes', 6, 20, 6, 9]] },
  { id: 'discovery', label: 'Discovery', desc: 'À faire, les fiches de cadrage, les hypothèses tranchées, le délai de l’idée à la décision et les critères atteints.', items: [
    ['todo', 0, 0, 12, 6],
    ['kpi-discovery', 0, 6, 4, 5], ['met:idea-delay', 4, 6, 4, 5], ['met:reviews', 8, 6, 4, 5],
    ['discovery', 0, 11, 6, 9], ['met:hyp-verdicts', 6, 11, 6, 9]] },
  { id: 'releases', label: 'Releases et prévisibilité', get desc() { return `Jalons, écart de date, releases livrées à l’heure, stabilité ${isKanban() ? 'du débit' : 'de la vélocité'} et WSJF.`; }, items: [
    ['kpi-next', 0, 0, 3, 5], ['met:date-gap', 3, 0, 3, 5], ['met:on-time', 6, 0, 3, 5], ['met:vel-stab', 9, 0, 3, 5],
    ['milestones', 0, 5, 6, 9], ['wsjf', 6, 5, 6, 9]] },
];
// Disposition d'un préréglage, passée par le même nettoyage que les données enregistrées (null pour l'Accueil d'origine)
const homePresetLayout = p => p.items ? homeClean({ u: HOME_UNIT, layout: p.items.map(([id, x, y, w, h]) => ({ id, x, y, w, h })) }).layout : null;
function homePresetPanel() {
  const li = HOME_PRESETS.map(p => `<li><div><b>${esc(p.label)}</b><p class="muted">${esc(p.desc)}</p></div>
    <button type="button" class="btn small" data-act="hw-preset" data-id="${esc(p.id)}" aria-label="Appliquer le préréglage « ${esc(p.label)} »">Appliquer</button></li>`).join('');
  const sv = (S.home.saved || []).map(d => `<li><div><b>${esc(d.name)}</b></div>
    <span class="home-saved-acts"><button type="button" class="btn small" data-act="hw-saved-apply" data-id="${esc(d.id)}" aria-label="Appliquer le dashboard « ${esc(d.name)} »">Appliquer</button>
    <button type="button" class="btn small quiet" data-act="hw-saved-ren" data-id="${esc(d.id)}" aria-label="Renommer le dashboard « ${esc(d.name)} »">Renommer</button>
    <button type="button" class="btn small quiet" data-act="hw-saved-del" data-id="${esc(d.id)}" aria-label="Supprimer le dashboard « ${esc(d.name)} »">Supprimer</button></span></li>`).join('');
  const full = (S.home.saved || []).length >= HOME_SAVED_MAX;
  return `<div class="home-add home-pre" id="home-presets"><p class="muted">Remplace la disposition actuelle par une disposition prête à l’emploi. Rien n’est perdu : Ctrl + Z (ou « Annuler ») revient en arrière.</p>
    <ul class="home-add-list home-pre-list">${li}</ul>
    <h4 id="home-saved-h">Mes dashboards</h4>
    <p class="muted">Enregistrez la disposition actuelle sous un nom pour la retrouver plus tard (elle est comprise dans les sauvegardes et la synchronisation entre postes).</p>
    ${sv ? `<ul class="home-add-list home-pre-list" id="home-saved" aria-labelledby="home-saved-h">${sv}</ul>` : '<p class="muted" id="home-saved-none">Aucun dashboard enregistré.</p>'}
    <button type="button" class="btn small primary" id="hw-save" data-act="hw-save"${full ? ' disabled' : ''}>Enregistrer la disposition actuelle…</button>${full ? `<p class="muted">Limite de ${HOME_SAVED_MAX} dashboards atteinte : supprimez-en un.</p>` : ''}</div>`;
}
function homeTools(lay) {
  if (!HOME_UI.edit) return `<div class="home-tools"><button type="button" class="btn small quiet" id="hw-edit" data-act="hw-edit">${ico('edit')} Personnaliser l’Accueil</button></div>`;
  const h = HOME_UI.hist;
  return `<section class="panel home-edit" id="home-edit" aria-labelledby="home-edit-h">
    <div class="home-edit-top"><div><h3 id="home-edit-h" tabindex="-1">Personnaliser l’Accueil</h3>
      <p class="muted" id="hw-help">Glissez un composant par n’importe quel point (la barre qui apparaît au survol le rappelle) pour le placer à la colonne près, et tirez un bord ou un coin (haut, bas, gauche, droite) pour le redimensionner de ce côté. Au clavier : Tab jusqu’au composant, puis les flèches pour le déplacer (Ctrl : 3 colonnes ou 4 lignes à la fois), Maj + flèches pour le redimensionner par le bas et la droite, Alt + Maj + flèches par le haut et la gauche (flèche haut ou gauche : agrandir, flèche bas ou droite : rétrécir). Placement libre : le composant que vous déplacez reste exactement où vous le posez, y compris dans un espace vide, sans faire bouger les autres ; seuls ceux qu’il recouvrirait sont poussés vers le bas, sans jamais se chevaucher. Une carte n’est jamais coupée : sa hauteur est un minimum, qui s’étire au contenu. Ctrl + Z annule, Ctrl + Y rétablit. Chaque modification est enregistrée aussitôt.</p></div>
      <div class="home-edit-acts"><button type="button" class="btn small" id="hw-undo" data-act="hw-undo" title="Annuler (Ctrl + Z)"${h.past.length ? '' : ' disabled'}>Annuler</button>
        <button type="button" class="btn small" id="hw-redo" data-act="hw-redo" title="Rétablir (Ctrl + Y)"${h.future.length ? '' : ' disabled'}>Rétablir</button>
        <button type="button" class="btn small primary" id="hw-add-btn" data-act="hw-add-open" aria-expanded="${HOME_UI.add}" aria-controls="home-add">Ajouter un composant</button>
        <button type="button" class="btn small" id="hw-pre-btn" data-act="hw-pre-open" aria-expanded="${HOME_UI.pre}" aria-controls="home-presets">Préréglages</button>
        <button type="button" class="btn small" data-act="hw-reset">Rétablir l’Accueil par défaut</button>
        <button type="button" class="btn small" id="hw-done" data-act="hw-done">Terminer</button></div></div>
    ${HOME_UI.add ? homeAddPanel(lay) : ''}${HOME_UI.pre ? homePresetPanel() : ''}</section>`;
}

function viewHome() {
  const jira = S.order.length > 0, edit = HOME_UI.edit, custom = !!S.home.layout, lay = homeLayout();
  const ctx = homeCtx(jira);
  // Sans backlog lu et sans personnalisation : l'Accueil d'origine (invitation à lire Jira, puis la Discovery)
  if (!jira && !custom && !edit) { HOME_UI.src = []; return `${homeHello(null)}${homeTools(lay)}<section class="panel">${needJira()}</section>${homeDiscovery()}`; }
  const rows = lay.map(e => { const w = homeWidget(e.id); return { e, w, html: w && (jira || !w.jira) ? w.render(homeSizeOf(e, w), ctx) : '' }; });
  const row = new Map(rows.map(r => [r.e.id, r]));
  // Hors édition, les composants sans contenu (pas de sprint en cours, par exemple) ne laissent pas de trou : la disposition est recalculée sans eux
  let src = lay;
  if (!edit) { const vis = rows.filter(r => r.html); src = custom ? vis.map(r => r.e) : homeFlow(vis.map(r => ({ id: r.e.id, size: homeSizeOf(r.e, r.w) }))); }
  HOME_UI.src = src;
  const { head, cells, off } = homeBoard(homePack(src, null, HOME_UI.eff));
  HOME_UI.off = off;
  const box = (e, hd) => { const r = row.get(e.id); return edit ? homeEditBox(e, r.w, r.html, jira, hd) : r.html; };
  const slot = head ? (edit ? box(head, true) : row.get('todo').html) : false;   // « À faire » : même rendu, même place, en édition ou non
  const html = cells.map(e => edit ? box(e) : `<div class="hc" data-hc="${esc(e.id)}" style="${homeCell(e)}">${box(e)}</div>`).join('');
  const empty = !lay.length ? `<section class="panel home-empty" id="home-empty"><p>Votre Accueil est vide.</p>${edit ? '' : `<p class="muted">Ajoutez les composants dont vous avez besoin, ou rétablissez l’Accueil par défaut.</p>
    <p><button type="button" class="btn small primary" data-act="hw-edit-add">Ajouter un composant</button> <button type="button" class="btn small" data-act="hw-reset">Rétablir l’Accueil par défaut</button></p>`}</section>` : '';
  queueMicrotask(homeFit);   // le contenu est dans la page : on mesure sa hauteur réelle et on place les composants en conséquence
  return `${homeHello(ctx.r, slot)}${homeTools(lay)}${jira ? '' : `<section class="panel">${needJira()}</section>`}${html ? `<div class="home-board${edit ? ' editing' : ''}" id="home-board">${html}</div>` : ''}${empty}`;
}

/* ------------------ Mesure et placement (hauteur réellement rendue) ------------------ */
const homeBoxes = () => $$('#home-board > [data-hc], #home-board > [data-hw]');
const homeBoxId = b => b.dataset.hc || b.dataset.hw;
// Mesure la hauteur naturelle de chaque cellule (avec sa seule hauteur minimale déclarée) et la mémorise en lignes, arrondie vers le haut.
// lay : composants à prendre pour h (par défaut ceux affichés) ; ids : seulement ceux-là. Rend vrai si une mesure a changé.
function homeMeasure(lay = HOME_UI.src, ids = null) {
  const decl = new Map(lay.map(e => [e.id, homeClamp(e.h, homeMin(e.id)[1], HOME_HMAX)])), bx = homeBoxes().filter(b => !ids || ids.includes(homeBoxId(b)));
  bx.forEach(b => b.style.setProperty('--n', decl.get(homeBoxId(b)) || 1));
  const hs = bx.map(b => b.offsetHeight);
  let ch = false;
  bx.forEach((b, i) => { const id = homeBoxId(b), n = Math.max(1, Math.ceil((hs[i] + HOME_GAP - 1) / HOME_PITCH)); if (HOME_UI.eff[id] !== n) { HOME_UI.eff[id] = n; ch = true; } });
  return ch;
}
// Hauteur naturelle du contenu d'un composant, en lignes (mesurée à 1 ligne de hauteur minimale, puis la hauteur du cadre est rétablie) :
// homeMeasure donne la hauteur déclarée si elle dépasse le contenu, et ne dit donc pas jusqu'où un composant agrandi peut rétrécir.
function homeNatural(id) {
  const b = homeBox(id);
  if (!b) return 1;
  const n = b.style.getPropertyValue('--n'); b.style.setProperty('--n', 1);
  const h = b.offsetHeight; if (n) b.style.setProperty('--n', n); else b.style.removeProperty('--n');
  return Math.max(1, Math.ceil((h + HOME_GAP - 1) / HOME_PITCH));
}
// Place chaque cellule selon la disposition rangée pk ; animate : les cellules qui bougent glissent vers leur nouvelle place (sauf mouvement réduit)
function homeApply(pk, skip, animate) {
  const bx = homeBoxes(), { cells } = homeBoard(pk), at = new Map(cells.map(e => [e.id, e]));
  const first = animate && !homeReduced() ? new Map(bx.filter(b => homeBoxId(b) !== skip).map(b => [b, b.getBoundingClientRect()])) : null;
  bx.forEach(b => {
    const e = at.get(homeBoxId(b));
    if (!e || homeBoxId(b) === skip) return;
    b.style.gridColumn = `${e.x + 1} / span ${e.w}`; b.style.gridRow = `${e.y + 1} / span ${homeEh(e)}`; b.style.setProperty('--n', homeEh(e));
  });
  if (!first) return;
  const moves = [];
  first.forEach((r, b) => { const n = b.getBoundingClientRect(), dx = r.left - n.left, dy = r.top - n.top; if (dx || dy) moves.push([b, dx, dy]); });
  moves.forEach(([b, dx, dy]) => { b.style.transition = 'none'; b.style.transform = `translate(${dx}px, ${dy}px)`; });
  if (moves.length) { void document.body.offsetWidth; moves.forEach(([b]) => { b.style.transition = 'transform .16s ease'; b.style.transform = ''; }); }
}
function homeFit() {
  if (!$('#home-board') || (HOME_UI.drag && HOME_UI.drag.moved)) return;
  homeMeasure();
  homeApply(homePack(HOME_UI.src, null, HOME_UI.eff), '', false);
  // Un contenu qui change de hauteur sans que la page soit redessinée (liste dépliée, saisie d'une tâche) : on remesure
  if (window.ResizeObserver) {
    if (!HOME_UI.ro) HOME_UI.ro = new ResizeObserver(() => { if (HOME_UI.roTimer) return; HOME_UI.roTimer = requestAnimationFrame(() => { HOME_UI.roTimer = 0; homeFit(); }); });
    HOME_UI.ro.disconnect(); homeBoxes().forEach(b => HOME_UI.ro.observe(b));
  }
}
window.addEventListener('resize', () => { if ($('#home-board')) homeFit(); });

/* ----------------------------- Actions ----------------------------- */
// Historique des dispositions du mode édition (en mémoire seulement, jamais dans S) : chaque geste est une étape annulable
const homeSnap = () => JSON.stringify(S.home.layout);
function homePush() { const h = HOME_UI.hist; h.past.push(homeSnap()); if (h.past.length > 100) h.past.shift(); h.future = []; }
function homeHistGo(from, to, say, none) {
  const h = HOME_UI.hist;
  if (!h[from].length) return homeSay(none);
  h[to].push(homeSnap()); homeSet(JSON.parse(h[from].pop()));
  save(); render(); homeSay(say);
  const b = homeBox(HOME_UI.last) || $('#home-edit-h'); if (b) b.focus();
}
const homeUndo = () => homeHistGo('past', 'future', 'Modification annulée', 'Rien à annuler');
const homeRedo = () => homeHistGo('future', 'past', 'Modification rétablie', 'Rien à rétablir');
// Modifie la disposition (matérialise la disposition par défaut au premier changement), la fait tenir sans chevauchement autour du
// composant « pin », enregistre et redessine. say : texte ou fonction appelée après l'enregistrement. bake : le composant « pin » garde la
// hauteur qu'on lui voit (redimensionnement). Rend faux, sans rien enregistrer, si la disposition ne change pas.
function homeMutate(fn, say, focus, pin, bake) {
  const lay = homeBase(); fn(lay);
  if (bake && pin) homeMeasure(lay, [pin]);   // la hauteur retenue suit la nouvelle taille demandée (un composant qui rétrécit ne reprend pas l'ancienne)
  let pk = homePack(lay, pin, HOME_UI.eff);
  if (bake && pin) pk = pk.map(e => e.id === pin ? { ...e, h: Math.max(e.h, HOME_UI.eff[pin] || 0) } : e);
  if (JSON.stringify(pk) === JSON.stringify(homeBase())) { homeFit(); return false; }
  homePush(); homeSet(pk); HOME_UI.last = pin || HOME_UI.last; save(); render();
  if (say) homeSay(typeof say === 'function' ? say() : say);
  if (focus) focus();
  return true;
}
const homeBox = id => $$('#view [data-hw]').find(x => x.dataset.hw === id);
const homeFocusBox = id => () => { const b = homeBox(id); if (b) b.focus(); };
const homeNow = id => (S.home.layout || []).find(e => e.id === id);
function homeEdit(add) {
  HOME_UI.edit = true; HOME_UI.hist = { past: [], future: [] }; if (add) HOME_UI.add = true; render();
  const f = add ? $('#hw-q') : $('#home-edit-h'); if (f) f.focus();
}
function homeDone() { HOME_UI.edit = false; HOME_UI.add = false; HOME_UI.pre = false; HOME_UI.q = ''; HOME_UI.hist = { past: [], future: [] }; render(); const b = $('#hw-edit'); if (b) b.focus(); }
function homeAddOpen() {
  HOME_UI.add = !HOME_UI.add; if (HOME_UI.add) HOME_UI.pre = false; render();
  const f = HOME_UI.add ? $('#hw-q') : $('#hw-add-btn'); if (f) f.focus();
}
function homePreOpen() {
  HOME_UI.pre = !HOME_UI.pre; if (HOME_UI.pre) HOME_UI.add = false; render();
  const f = $('#hw-pre-btn'); if (f) f.focus();
}
// Premier emplacement libre pour un composant de w × h : de préférence dans la partie visible de la page, sinon le premier de la grille, sinon en bas
function homeSpot(lay, w, h) {
  const bd = $('#home-board'), r = bd ? bd.getBoundingClientRect() : null, free = (x, y) => !lay.some(o => x < o.x + o.w && o.x < x + w && y < o.y + homeEh(o) && o.y < y + h);
  const scan = (y0, y1) => { for (let y = y0; y <= y1; y++) for (let x = 0; x <= HOME_COLS - w; x++) if (free(x, y)) return { x, y }; return null; };
  const end = lay.reduce((m, o) => Math.max(m, o.y + homeEh(o)), 0);
  const top = r ? Math.max(0, Math.floor(-r.top / HOME_PITCH)) + HOME_UI.off : 0, bottom = r ? Math.floor((innerHeight - r.top) / HOME_PITCH) + HOME_UI.off - h : 0;
  return (r && scan(top, Math.min(end, Math.max(top, bottom)))) || scan(0, end) || { x: 0, y: end };
}
// Le composant ajouté est visible : la page défile jusqu'à lui, il est mis en évidence quelques secondes et reçoit le focus
function homeReveal(id) {
  const b = homeBox(id); if (!b) return;
  b.scrollIntoView({ block: 'center', behavior: homeReduced() ? 'auto' : 'smooth' });
  b.focus({ preventScroll: true });
  clearTimeout(HOME_UI.freshTimer);
  HOME_UI.freshTimer = setTimeout(() => { HOME_UI.fresh = ''; const x = homeBox(id); if (x) x.classList.remove('hw-new'); }, 3500);
}
function homeAdd(id) {
  const w = homeWidget(id), cur = homeBase();
  if (!w || cur.some(e => e.id === id)) return;
  if (cur.length >= HOME_MAX) return toast(`Votre Accueil ne peut pas dépasser ${HOME_MAX} composants.`, 'err');
  const [dw, dh] = homeDims(id, w.def), p = homeSpot(cur, dw, dh);
  HOME_UI.fresh = id;
  homeMutate(l => l.push({ id, x: p.x, y: p.y, w: dw, h: dh }), () => `« ${w.label} » ajouté : ${homeGeo(homeNow(id))}`, () => Promise.resolve().then(() => homeReveal(id)), id);
}
function homeDel(id) {
  const lay = homeBase(), i = lay.findIndex(e => e.id === id);
  if (i < 0) return;
  const name = homeLabel(id);
  homeMutate(l => l.splice(l.findIndex(e => e.id === id), 1), `« ${name} » retiré de l’Accueil`, () => {
    const nxt = lay[i + 1] || lay[i - 1], b = nxt && homeBox(nxt.id);
    (b || $('#hw-add-btn') || $('#hw-edit') || document.body).focus();
  });
}
// Préréglage : tuile (3 × 5) ou carte (6 × 9) ; on peut ensuite ajuster la taille à la main
function homeSize(id) {
  const w = homeWidget(id), e = homeBase().find(x => x.id === id);
  if (!w || !e || w.sizes.length < 2) return;
  const to = homeSizeOf(e, w) === 'tile' ? 'card' : 'tile', [dw, dh] = homeDims(id, to);
  homeMutate(l => { const m = l.find(x => x.id === id); m.w = dw; m.h = dh; m.x = Math.min(m.x, HOME_COLS - dw); }, () => `« ${w.label} » affiché en ${HOME_SIZE[to].toLowerCase()} : ${homeGeo(homeNow(id))}`, () => { const b = homeBox(id); b && $('[data-act="hw-size"]', b).focus(); }, id);
}
async function homeReset() {
  if (!await confirmBox('Rétablir l’Accueil par défaut ?\nVotre disposition (composants, places et tailles) sera perdue (Ctrl + Z la rétablit tant que vous restez en mode « Personnaliser »). Rien d’autre n’est modifié.')) return;
  if (S.home.layout) homePush();
  homeSet(null); save(); render(); homeSay('Accueil par défaut rétabli');
  const f = $('#hw-add-btn') || $('#hw-edit'); if (f) f.focus();
}
async function homePreset(id) {
  const p = HOME_PRESETS.find(x => x.id === id);
  if (!p) return;
  if (!await confirmBox(`Appliquer le préréglage « ${p.label} » ?\nVotre disposition actuelle (composants, places et tailles) sera remplacée. Ctrl + Z (ou « Annuler ») la rétablit.`)) return;
  homePush(); homeSet(homePresetLayout(p)); HOME_UI.pre = false; save(); render(); homeSay(`Préréglage « ${p.label} » appliqué`);
  const f = $('#hw-pre-btn') || $('#home-edit-h'); if (f) f.focus();
}

// Dashboards enregistrés (S.home.saved) : nom demandé dans une fenêtre, jamais d'appel à Jira ni à l'IA
function homeNameBox(title, init) {
  return new Promise(res => {
    let done = false;
    const m = modal(title, `<label for="hw-name">Nom du dashboard</label><input type="text" id="hw-name" maxlength="60" value="${esc(init)}" style="width:100%">`, [
      { label: 'Annuler', act: () => { done = true; res(null); } },
      { label: 'Enregistrer', cls: 'primary', act: () => { const v = $('#hw-name', m).value.trim(); if (!v) { $('#hw-name', m).focus(); return false; } done = true; res(v); } },
    ], () => { if (!done) res(null); });
    const i = $('#hw-name', m); i.focus(); i.select();
    i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('footer .primary', m).click(); } });
  });
}
const homeSavedNameTaken = (n, but) => (S.home.saved || []).some(d => d.id !== but && d.name.toLowerCase() === n.toLowerCase());
async function homeSave() {
  const list = S.home.saved || [];
  if (list.length >= HOME_SAVED_MAX) return toast(`Limite de ${HOME_SAVED_MAX} dashboards atteinte : supprimez-en un`, 'err');
  const name = await homeNameBox('Enregistrer le dashboard', '');
  if (!name) return;
  if (homeSavedNameTaken(name)) return toast('Un dashboard porte déjà ce nom', 'err');
  const id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  S.home.saved = [...list, { id, name: name.slice(0, 60), layout: S.home.layout ? S.home.layout.map(e => ({ ...e })) : null, at: new Date().toISOString() }];
  save(); render(); homeSay(`Dashboard « ${name} » enregistré`);
  const f = $('#hw-save'); if (f) f.focus();
}
async function homeSavedApply(id) {
  const d = (S.home.saved || []).find(x => x.id === id);
  if (!d) return;
  if (!await confirmBox(`Appliquer le dashboard « ${d.name} » ?\nVotre disposition actuelle sera remplacée (pensez à l’enregistrer d’abord si besoin). Ctrl + Z (ou « Annuler ») la rétablit.`)) return;
  homePush(); homeSet(d.layout ? homeClean({ u: HOME_UNIT, layout: d.layout }).layout : null); HOME_UI.pre = false; save(); render(); homeSay(`Dashboard « ${d.name} » appliqué`);
  const f = $('#hw-pre-btn') || $('#home-edit-h'); if (f) f.focus();
}
async function homeSavedRename(id) {
  const d = (S.home.saved || []).find(x => x.id === id);
  if (!d) return;
  const name = await homeNameBox('Renommer le dashboard', d.name);
  if (!name || name === d.name) return;
  if (homeSavedNameTaken(name, id)) return toast('Un dashboard porte déjà ce nom', 'err');
  d.name = name.slice(0, 60); save(); render(); homeSay(`Dashboard renommé « ${d.name} »`);
}
async function homeSavedDelete(id) {
  const d = (S.home.saved || []).find(x => x.id === id);
  if (!d || !await confirmBox(`Supprimer le dashboard « ${d.name} » ?\nLa disposition actuelle de l’Accueil n’est pas modifiée.`)) return;
  const rest = S.home.saved.filter(x => x.id !== id);
  if (rest.length) S.home.saved = rest; else delete S.home.saved;
  save(); render(); homeSay(`Dashboard « ${d.name} » supprimé`);
}

/* Clavier (équivalent du glisser-déposer) : sur un composant sélectionné en édition, les flèches le déplacent d'une case (Ctrl : 3 colonnes ou
   4 lignes), Maj + flèches le redimensionnent ; la nouvelle place est annoncée, ou la raison pour laquelle rien ne bouge. */
function homeStep(id, dx, dy, size, big, alt) {
  const lay = homeBase(), m = lay.find(x => x.id === id), eff = HOME_UI.eff;
  if (!m) return;
  const [mw, mh] = homeMin(id), kx = dx * (big ? 3 : 1), ky = dy * (big ? 4 : 1), lo = Math.max(mh, homeNatural(id));
  const mine = pk => { const e = pk.find(x => x.id === id); return `${e.x},${e.y},${e.w},${homeEh(e, eff)}`; };   // seul le composant visé compte : un simple tassement des autres n'est pas un déplacement
  const trial = c => homePack(lay.map(x => x.id === id ? { ...x, ...c } : { ...x }), id, eff), before = mine(homePack(lay, null, eff));
  let cands;
  if (size && alt) {   // Alt + Maj : bord haut ou gauche (le bas et la droite restent fixes) ; flèche haut / gauche agrandit
    const right = m.x + m.w, bottom = m.y + homeEh(m), nx = dx ? homeClamp(m.x + kx, 0, right - mw) : m.x, ny = dy ? homeClamp(m.y + ky, Math.max(0, bottom - HOME_HMAX), bottom - lo) : m.y;
    cands = [{ x: nx, y: ny, w: right - nx, h: bottom - ny }];
  } else if (size) cands = [{ w: homeClamp(m.w + kx, mw, HOME_COLS - m.x), h: homeClamp(homeEh(m) + ky, lo, HOME_HMAX) }];
  else {
    const x = homeClamp(m.x + kx, 0, HOME_COLS - m.w);
    cands = [{ x, y: Math.max(0, m.y + ky) }];
    // Vers le bas contre un voisin : la case suivante est sous lui (échange de places) ; dans le vide, d'une ligne, sans rien déplacer d'autre
    if (ky > 0) {
      const gene = lay.filter(o => o.id !== id && o.x < x + m.w && x < o.x + o.w && o.y + homeEh(o) > m.y + ky && o.y < m.y + ky + homeEh(m));
      if (gene.length) cands = gene.map(o => o.y + homeEh(o)).sort((a, b) => a - b).map(y => ({ x, y }));
    }
  }
  const hit = cands.find(c => mine(trial(c)) !== before);
  if (!hit) {
    const why = size && alt ? (dx ? (dx < 0 ? 'bord gauche de la grille atteint ou largeur maximale' : `largeur minimale atteinte (${mw} colonnes)`) : dy < 0 ? 'tout en haut de la grille ou hauteur maximale atteinte' : `hauteur minimale atteinte (${lo} lignes, son contenu les occupe)`)
      : size ? (dx ? (dx > 0 ? 'bord de la grille atteint, largeur maximale' : `largeur minimale atteinte (${mw} colonnes)`) : dy > 0 ? 'hauteur maximale atteinte' : `hauteur minimale atteinte (${lo} lignes, son contenu les occupe)`)
      : dx < 0 ? 'il est contre le bord gauche de la grille' : dx > 0 ? 'il est contre le bord droit de la grille' : dy < 0 ? 'il est déjà tout en haut' : 'il n’y a rien en dessous';
    return homeSay(`« ${homeLabel(id)} » ne peut pas aller plus loin dans ce sens : ${why}.`);
  }
  homeMutate(l => Object.assign(l.find(x => x.id === id), hit), () => `« ${homeLabel(id)} » : ${homeGeo(homeNow(id))}`, homeFocusBox(id), id, !!size);
}
function homeKeyDown(e) {
  if (!HOME_UI.edit || typeof tab === 'undefined' || tab !== 'home' || !e.key) return;
  if (e.key === 'Escape' && HOME_UI.drag) return homePtrCancel();
  const t = e.target, k = e.key.length === 1 ? e.key.toLowerCase() : e.key, typing = t && t.matches && t.matches('input, textarea, select, [contenteditable]');
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !typing && !$('#modal-root .modal-back') && (k === 'z' || k === 'y')) {
    e.preventDefault();
    return k === 'y' || e.shiftKey ? homeRedo() : homeUndo();
  }
  const b = t && t.matches && t.matches('[data-hw]') ? t : null;
  if (!b || e.metaKey || (e.altKey && !(e.shiftKey && !e.ctrlKey))) return;   // Alt seul ou AltGr (Ctrl + Alt) : rien ; Alt + Maj : bord haut / gauche
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!d) return;
  e.preventDefault(); homeStep(b.dataset.hw, d[0], d[1], e.shiftKey, e.ctrlKey, e.altKey);
}

/* Souris : on saisit le composant (déplacer) ou une poignée (redimensionner : les quatre bords et les quatre coins). Pendant le geste, tous les
   composants bougent pour de bon, au fil du pointeur (autres composants poussés, remontés et serrés à gauche compris) et un cadre
   fantôme marque la place exacte ; la dépose l'enregistre. Près du haut ou du bas de la fenêtre, la page défile toute seule. */
function homeCells() {
  const b = $('#home-board');
  if (!b) return null;
  const r = b.getBoundingClientRect(), cw = (r.width - (HOME_COLS - 1) * HOME_GAP) / HOME_COLS, sx = cw + HOME_GAP;
  const track = (n, step, len) => { const s = [], e = []; for (let i = 0; i < n; i++) { s.push(i * step); e.push(i * step + len); } return { s, e }; };
  return { x0: r.left, y0: r.top, sx, sy: HOME_PITCH, cols: track(HOME_COLS, sx, cw), rows: track(HOME_HMAX * 8, HOME_PITCH, HOME_ROW) };
}
function homePtrDown(e) {
  if (!HOME_UI.edit || e.button !== 0 || !e.target.closest) return;
  const box = e.target.closest('[data-hw]');
  if (!box || e.target.closest('button')) return;
  const base = homeBase(), cur = base.find(x => x.id === box.dataset.hw);
  if (!cur) return;
  const hd = e.target.closest('.hw-resize'), r = box.getBoundingClientRect();
  HOME_UI.drag = { id: cur.id, edge: hd ? hd.dataset.edge : '', base, cur, off: HOME_UI.off, sx: e.clientX, sy: e.clientY, sy0: window.scrollY, ox: e.clientX - r.left, oy: e.clientY - r.top, ex: r.right - e.clientX, ey: r.bottom - e.clientY, right: cur.x + cur.w, bottom: cur.y + homeEh(cur), lo: Math.max(homeMin(cur.id)[1], homeNatural(cur.id)), moved: false, raw: null, last: { x: e.clientX, y: e.clientY } };
}
function homeDragStep() {
  const d = HOME_UI.drag, c = homeCells();
  if (!d || !c) return;
  const m = { ...d.cur }, [mw, mh] = homeMin(m.id), { x, y } = d.last, eff = HOME_UI.eff;
  if (d.edge) {
    const { right, bottom, lo } = d;   // bord opposé fixe quand on tire le haut ou la gauche (relevés à la saisie : la hauteur mesurée change pendant le geste)
    if (d.edge.includes('w')) { m.x = homeClamp(Math.round((x - d.ox - c.x0) / c.sx), 0, right - mw); m.w = right - m.x; }
    if (d.edge.includes('n')) { m.y = homeClamp(Math.round((y - d.oy - c.y0) / c.sy) + d.off, Math.max(0, bottom - HOME_HMAX), bottom - lo); m.h = bottom - m.y; }
    if (d.edge.includes('e')) m.w = homeClamp(Math.round((x + d.ex - c.x0 + HOME_GAP) / c.sx) - m.x, mw, HOME_COLS - m.x);
    if (d.edge.includes('s')) m.h = homeClamp(Math.round((y + d.ey - c.y0 + HOME_GAP) / c.sy) - (m.y - d.off), Math.max(mh, d.lo), HOME_HMAX);
  } else {
    m.x = homeClamp(Math.round((x - d.ox - c.x0) / c.sx), 0, HOME_COLS - m.w);
    m.y = Math.max(0, Math.round((y - d.oy - c.y0) / c.sy) + d.off);
  }
  d.raw = { x: m.x, y: m.y, w: m.w, h: m.h };
  const lay = d.base.map(e => e.id === m.id ? { ...e, ...d.raw } : { ...e });
  let pk = homePack(lay, m.id, eff);
  homeApply(pk, d.edge ? '' : m.id, true);
  if (d.edge) { homeMeasure(lay, [m.id]); pk = homePack(lay, m.id, eff); homeApply(pk, '', false); }
  const t = pk.find(e => e.id === m.id), bd = $('#home-board'), box = homeBox(m.id), { cells } = homeBoard(pk), tc = cells.find(e => e.id === m.id) || { ...t, y: t.y - d.off };
  let g = $('#hw-ghost');
  if (!g) { g = document.createElement('div'); g.id = 'hw-ghost'; g.className = 'hw-ghost'; g.setAttribute('aria-hidden', 'true'); bd.appendChild(g); }
  g.style.cssText = homeCell(tc); g.textContent = `Colonne ${t.x + 1}, ligne ${t.y + 1} · ${t.w} × ${homeEh(t)}`;
  if (box) { box.classList.add('hw-drag'); if (!d.edge) { box.style.transition = 'none'; box.style.transform = `translate(${x - d.sx}px, ${y - d.sy + window.scrollY - d.sy0}px)`; } }
}
function homePtrMove(e) {
  const d = HOME_UI.drag;
  if (!d) return;
  d.last = { x: e.clientX, y: e.clientY };
  if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
  if (!d.moved) { d.moved = true; document.body.classList.add('home-dragging'); $('#home-board').classList.add('dragging'); homeAutoScroll(); }
  homeDragStep();
}
// Défilement automatique : près du bord haut (sous le bandeau) ou du bord bas de la fenêtre, la page défile pendant que le geste continue
function homeAutoScroll() {
  const d = HOME_UI.drag;
  if (!d || d.raf) return;
  const loop = () => {
    const d = HOME_UI.drag;
    if (!d || !d.moved) { if (d) d.raf = 0; return; }
    const hd = ($('header.top') || {}).offsetHeight || 0, zone = 80, top = hd + zone, bot = innerHeight - zone, y = d.last.y;
    const v = y < top ? -Math.ceil(22 * Math.min(1, (top - y) / zone)) : y > bot ? Math.ceil(22 * Math.min(1, (y - bot) / zone)) : 0;
    if (v) { const s = window.scrollY; window.scrollBy(0, v); if (window.scrollY !== s) homeDragStep(); }
    d.raf = requestAnimationFrame(loop);
  };
  d.raf = requestAnimationFrame(loop);
}
function homeDragClear() {
  const d = HOME_UI.drag; if (d && d.raf) cancelAnimationFrame(d.raf);
  const g = $('#hw-ghost'); if (g) g.remove();
  $$('#view .hw-drag').forEach(x => { x.classList.remove('hw-drag'); x.style.transform = ''; x.style.transition = ''; });
  document.body.classList.remove('home-dragging'); const bd = $('#home-board'); if (bd) bd.classList.remove('dragging');
}
function homePtrUp() {
  const d = HOME_UI.drag; HOME_UI.drag = null; homeDragClear();
  if (!d) return;
  if (!d.moved || !d.raw) return;
  homeMutate(l => { Object.assign(l.find(x => x.id === d.id), d.raw); }, () => `« ${homeLabel(d.id)} » : ${homeGeo(homeNow(d.id))}`, homeFocusBox(d.id), d.id, !!d.edge);
}
function homePtrCancel() { HOME_UI.drag = null; homeDragClear(); homeFit(); }
