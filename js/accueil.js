/* Prism — Onglet Accueil : ce qui demande votre attention à l'ouverture de Prism. */
'use strict';

/* =====================================================================
   Page d'arrivée : changements depuis la lecture précédente, santé du backlog,
   prochain sprint, top WSJF, prochains jalons, Discovery. Uniquement des données déjà lues ou saisies :
   aucun appel à Jira, rien n'est enregistré.
   ===================================================================== */
const HOME_TOP = 5, HOME_MS = 4, HOME_CHG = 5;
const plural = (n, s) => `${n} ${s}${n > 1 ? 's' : ''}`;
const homeKey = k => `<button class="link key" data-act="open" data-key="${esc(k)}">${esc(k)}</button>`;
const homeCard = (id, title, body, more = '') => `<section class="panel home-card" id="home-${id}"><h3>${title}</h3>${body}${more ? `<div class="home-more">${more}</div>` : ''}</section>`;
const homeOk = t => `<p class="home-ok">✓ ${t}</p>`;

// En-tête : lecture du backlog, connexion Jira, synchronisation entre postes
function homeState() {
  const at = S.lastSync ? new Date(S.lastSync).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
  return [at ? `Backlog lu le ${at}` : 'Backlog jamais lu',
    jiraSess.authenticated ? '<span class="home-on">● Jira connecté</span>' : '○ Jira non connecté',
    pcOn() ? (PC.conflict ? '<span class="home-warn">Conflit de synchronisation entre postes</span>' : 'Synchronisation entre postes active') : ''].filter(Boolean).join(' · ');
}
// ① Changements constatés par la dernière lecture (S.changes, voir jira.js)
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
    `<p>${counts}</p>${list ? `<ul class="home-list">${list}</ul>` : ''}`, '<button class="btn small" data-act="changes">Voir les changements →</button>');
}
// ② Santé du backlog : une ligne par règle en défaut (healthReport, voir sante.js)
function homeHealth() {
  const h = healthReport(), n = h.keys.size;
  const body = n ? `<ul class="home-list">${h.groups.map(({ r, items }) => `<li><span class="home-warn">⚠</span> ${esc(r.label)} : <b>${items.length}</b></li>`).join('')}</ul>`
    : homeOk('Rien à signaler selon les règles activées');
  return homeCard('health', `À traiter <span class="muted">(${plural(n, 'ticket')} à corriger)</span>`, body, '<button class="btn small" data-act="health">Ouvrir la santé du backlog →</button>');
}
// ③ Prochain sprint (voir sprint.js) : le premier sprint à venir, le nombre d'autres, le risque de débordement du sprint en cours
function homeSprint() {
  const more = '<button class="btn small" data-act="sprint">Le sprint est-il prêt ? →</button>', r = sprintReport();
  if (r.need) return homeCard('sprint', 'Prochain sprint', `<p class="muted">${esc(r.need)}</p>`);
  const x = r.future[0], v = r.vel, risky = r.active.reduce((a, s) => a + s.risky.length, 0), n = r.future.length - 1;
  const head = x ? `<p><b>${esc(x.name)}</b>${x.start ? ` <span class="muted">· début le ${frDate(x.start)}</span>` : ''}<br>${plural(x.items.length, 'ticket')} · ${sprVerdictHTML(x, v)}</p>`
    : `<p class="muted">${esc(sprNoFuture)}</p>`;
  const list = [
    x ? (x.notReady.length ? `<span class="home-warn">⚠</span> ${plural(x.notReady.length, 'ticket')} pas prêt${x.notReady.length > 1 ? 's' : ''}` : '<span class="home-ok">✓ Tous les tickets sont prêts</span>') : '',
    n > 0 ? `<span class="muted">${n} autre${n > 1 ? 's' : ''} sprint${n > 1 ? 's' : ''} à venir</span>` : '',
    r.active.length ? `Sprint en cours : ${r.active.map(s => esc(s.name)).join(', ')} · ${risky ? `<span class="home-warn">${plural(risky, 'ticket')} risque${risky > 1 ? 'nt' : ''} de déborder</span>` : 'rien ne semble déborder'}` : '',
  ].filter(Boolean).map(t => `<li>${t}</li>`).join('');
  const note = x && v.src ? '<p class="muted">Capacité estimée d’après la vélocité.</p>' : '';
  return homeCard('sprint', 'Prochain sprint', head + (list ? `<ul class="home-list">${list}</ul>` : '') + note, more);
}
// ④ Meilleurs scores WSJF parmi les Epics / Features ouverts (types retenus dans l'onglet WSJF)
function homeWsjf() {
  const types = wsjfTypes(), list = ordered().filter(i => !i.subtask && i.cat !== 'done' && famOf(i) === 'big' && types.includes(i.type) && wsjf(i.key) !== null)
    .sort((a, b) => wsjf(b.key) - wsjf(a.key)).slice(0, HOME_TOP);
  const body = list.length ? `<ol class="home-list home-rank">${list.map(i => `<li>${homeKey(i.key)} ${esc(short(i.summary, 50))} <span class="home-right home-score">${scoreHTML(i.key)}</span></li>`).join('')}</ol>`
    : '<p class="muted">Aucun epic ni feature ouvert n’est encore noté.</p>';
  return homeCard('wsjf', `Top ${HOME_TOP} WSJF <span class="muted">· ${FAMS.big}</span>`, body, '<button class="btn small" data-act="goto" data-tab="wsjf">Prioriser →</button>');
}
// ⑤ Prochains jalons de la roadmap (aujourd'hui compris), précédés des releases livrées depuis HOME_DELIVERED jours
// (texte vert, « Livrée le … ») ; une release ouverte et datée est un jalon à venir
const HOME_DELIVERED = 30;
function homeMilestones() {
  const t = todayS(), from = addDays(t, -HOME_DELIVERED);
  const done = S.slices.filter(r => relClosed(r) && r.delivered >= from).sort((a, b) => a.delivered.localeCompare(b.delivered));
  const rels = S.slices.filter(r => !relClosed(r)).map(r => ({ label: r.name, date: relDate(r), kind: 'Release' }));
  const list = [...S.milestones, ...rels].filter(m => isDate(m.date) && m.date >= t).sort((a, b) => a.date.localeCompare(b.date)).slice(0, HOME_MS);
  const when = d => { const k = d2n(d) - d2n(t); return k === 0 ? 'aujourd’hui' : k === 1 ? 'demain' : `dans ${k} j`; };
  const doneLi = r => `<li class="home-ms-done" title="Release clôturée"><b>✓ ${esc(r.name)}</b> <span>Release livrée</span><span class="home-right">Livrée le ${frDate(r.delivered)}</span></li>`;
  const body = list.length || done.length ? `<ul class="home-list">${done.map(doneLi).join('')}${list.map(m => `<li><b>${esc(m.label)}</b> <span class="muted">${esc(m.kind || '')}</span><span class="home-right">${frDate(m.date)} · ${when(m.date)}</span></li>`).join('')}</ul>`
    : '<p class="muted">Aucun jalon à venir : ajoutez-en dans la Roadmap.</p>';
  return homeCard('milestones', 'Prochains jalons', body, '<button class="btn small" data-act="goto" data-tab="roadmap">Roadmap →</button>');
}
// ⑥ Discovery : fiches par statut et fiches en attente d'une étape (voir discovery.js)
function homeDiscovery() {
  const all = S.discovery, by = v => all.filter(f => f.status === v).length;
  const more = '<button class="btn small" data-act="goto" data-tab="discovery">Fiches de cadrage →</button> <button class="btn small" data-act="home-disc-new">+ Nouvelle fiche</button>';
  if (!all.length) return homeCard('discovery', 'Discovery', '<p class="muted">Aucune fiche de cadrage pour l’instant.</p>', more);
  const counts = DISC_STATUS.map(([v, l]) => [l, by(v)]).filter(([, k]) => k).map(([l, k]) => `<span class="chip">${esc(l)} : ${k}</span>`).join(' ');
  const todo = [
    ...all.filter(f => f.status === 'valid' && !f.jiraKey).map(f => [f, `validée, ticket ${lvl1Label()} à créer dans Jira`]),
    ...all.filter(f => f.jiraKey && !f.analysisKey && f.status !== 'drop').map(f => [f, 'à découper en User Stories']),
    ...all.filter(f => f.analysisKey && !discDone(f) && f.status !== 'drop').map(f => [f, 'à compléter : ' + discMissing(f).join(', ')]),
  ];
  const list = todo.slice(0, 4).map(([f, w]) => `<li><button class="link" data-act="disc-open" data-id="${esc(f.id)}">${esc(f.title || 'Sans titre')}</button> <span class="muted">· ${esc(w)}</span></li>`).join('');
  const done = all.filter(discDone).length;
  // Tickets livrés (terminés dans le backlog lu) dont le bilan n'est pas fait : étape ⑤ « Mesurer »
  const ship = all.filter(f => f.status !== 'drop' && discShipped(f) && !discRevDone(f)), k = ship.length;
  const bilan = k ? `<p id="home-bilan"><span class="home-warn">⚠</span> ${plural(k, 'ticket')} ${esc(lvl1Label())} livré${k > 1 ? 's' : ''} sans bilan : ${ship.map(f =>
    `<button class="link" data-act="disc-open" data-id="${esc(f.id)}">${esc(f.title || 'Sans titre')}</button>`).join(', ')}</p>` : '';
  // Expériences (voir experiences.js) : en cours, à tester d'abord, alertes ; seulement s'il y a des hypothèses
  const x = expStats();
  const exp = x.total ? `<p id="home-exp">Expériences : ${x.run} en cours · ${x.first} à tester d’abord${x.alerts ? ` · <span class="home-warn">⚠ ${plural(x.alerts, 'alerte')}</span>` : ''}</p>` : '';
  return homeCard('discovery', `Discovery <span class="muted">(${plural(all.length, 'fiche')})</span>`,
    `<p>${counts}${done ? ` <span class="disc-st done">${done} Discovery terminée${done > 1 ? 's' : ''}</span>` : ''}</p>${list ? `<ul class="home-list">${list}</ul>` : homeOk('Aucune fiche en attente d’une étape')}${bilan}${exp}`,
    more + (x.total ? ' <button class="btn small" data-act="goto" data-tab="experiences">Expériences →</button>' : ''));
}
function viewHome() {
  const shortcuts = [
    '<button class="btn" data-act="home-disc-new">+ Nouvelle fiche de cadrage</button>',
    `<button class="btn" data-act="goto" data-tab="invest">✂ Découper un ticket ${esc(lvl1Label())}</button>`,
    // « ↻ Synchroniser » est déjà dans le bandeau, sur toutes les pages : ici, seulement la connexion qui manque
    jiraSess.authenticated ? '' : '<button class="btn" data-act="goto" data-tab="jira">Connecter Jira</button>',
  ].join('');
  const backlog = S.order.length ? `<div class="home-grid">${homeChanges()}${homeHealth()}${homeSprint()}${homeWsjf()}${homeMilestones()}</div>`
    : `<section class="panel">${needJira()}</section>`;
  return `
  <section class="panel home-head"><h2>Bonjour</h2><p class="sub" id="home-state">${homeState()}</p>
    <div class="toolbar">${shortcuts}</div></section>
  ${backlog}
  ${homeDiscovery()}`;
}
