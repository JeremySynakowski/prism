/* Prism — Onglet Expériences : les Test Cards de toutes les fiches de cadrage, à lancer, en cours ou apprises. */
'use strict';

/* =====================================================================
   Tableau des expériences (menu Discovery) : reprend les hypothèses des fiches de cadrage
   (S.discovery), groupées en trois colonnes :
   à lancer (Test Card écrite, pas de début saisi), en cours (début saisi, verdict à rendre)
   et apprises (verdict rendu, avec leur Learning Card). Une Test Card encore vide n'est pas reprise.
   Fiches abandonnées : seuls leurs tests à verdict rendu sont repris (colonne « Apprises », étiquette
   « Fiche abandonnée ») ; alertes et compteurs (expAll, expStats : Accueil, À faire) restent sur les fiches actives.
   Filtre de l'onglet (EXP_F : verdict, idée ou plan, texte) : état d'interface, jamais dans S.
   Alertes : test lancé sans critère de réussite, date de fin passée sans verdict, apprentissage sans suite (discHypAlerts, discHypNoFollow).
   Lecture seule : tout se saisit dans la fiche. Rien n'est envoyé à Jira ni à l'IA, et le contenu
   des entretiens n'est jamais repris ici.
   ===================================================================== */
const EXP_GROUPS = [['todo', 'À lancer', 'Test Card écrite, test pas encore commencé'], ['run', 'En cours', 'Test commencé, verdict à rendre'], ['done', 'Apprises', 'Verdict rendu']];
const expGroup = h => !discHypOpen(h) ? 'done' : isDate(h.start) ? 'run' : 'todo';
// Toutes les hypothèses des fiches non abandonnées, hors Test Card vide : { f, h, i } (i : rang dans la fiche, H1, H2…)
const expAll = () => S.discovery.filter(f => f && f.status !== 'drop').flatMap(f => discHyps(f).map((h, i) => ({ f, h, i }))).filter(x => !discHypBlank(x.h));
// Tableau : les fiches actives, plus les tests à verdict rendu des fiches abandonnées (leurs tests ouverts restent masqués)
const expBoard = () => S.discovery.filter(f => f).flatMap(f => discHyps(f).map((h, i) => ({ f, h, i })))
  .filter(x => !discHypBlank(x.h) && (x.f.status !== 'drop' || !discHypOpen(x.h)));

/* ---- Filtre de l'onglet : verdict, idée ou plan d'exploration, texte (jamais enregistré) ---- */
const EXP_F = { v: '', idea: '', q: '' };
const EXP_FV = [['', 'Tous les verdicts'], ['confirmed', 'Confirmée'], ['refuted', 'Infirmée'], ['inconclusive', 'Non concluante']];
const expNorm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const expPlanOf = n => S.opp.plans.find(pl => pl.nodes.includes(n)) || null;
// Valeur du filtre d'idée encore valable pour l'équipe affichée ('' si l'idée ou le plan a disparu)
function expIdeaF() {
  const v = EXP_F.idea;
  if (v === 'none') return v;
  if (v.startsWith('plan:')) return S.opp.plans.some(pl => 'plan:' + pl.id === v) ? v : '';
  const n = v && oppOf(v); return n && n.kind === 'idea' ? v : '';
}
const expFOn = () => !!(EXP_F.v || expIdeaF() || expNorm(EXP_F.q));
function expMatch(x) {
  if (EXP_F.v && (discHypOpen(x.h) || x.h.verdict !== EXP_F.v)) return false;
  const iv = expIdeaF();
  if (iv) {
    const n = oppIdeaOfFiche(x.f.id);
    if (iv === 'none' ? n : !n || (iv.startsWith('plan:') ? 'plan:' + (expPlanOf(n) || {}).id !== iv : n.id !== iv)) return false;
  }
  const q = expNorm(EXP_F.q);
  // Recherche limitée à la fiche et au test : jamais le contenu des entretiens
  return !q || expNorm([x.f.title, x.h.text, x.h.name, x.h.result, x.h.learned, x.h.next].join(' ')).includes(q);
}
function expFilterHTML() {
  const iv = expIdeaF(), many = S.opp.plans.length > 1;
  const plans = many ? S.opp.plans.map(pl => `<option value="plan:${esc(pl.id)}"${iv === 'plan:' + pl.id ? ' selected' : ''}>Plan : ${esc(short(oppPlanLabel(pl), 80))}</option>`).join('') : '';
  return `<div class="exp-filter" role="search" aria-label="Filtrer les expériences">
    <label class="exp-fl"><span>Verdict</span><select id="exp-f-v" data-expf="v">${EXP_FV.map(([v, l]) => `<option value="${v}"${EXP_F.v === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    <label class="exp-fl"><span>Idée du plan d’exploration</span><select id="exp-f-idea" data-expf="idea"><option value="">Toutes les idées</option>${plans}${oppIdeaOptions(iv)}<option value="none"${iv === 'none' ? ' selected' : ''}>Sans idée rattachée</option></select></label>
    <label class="exp-fl exp-fq"><span>Rechercher</span><input type="search" id="exp-f-q" data-expf="q" value="${esc(EXP_F.q)}" autocomplete="off" placeholder="Titre, hypothèse, enseignement…"></label>
    <button type="button" class="btn" data-act="exp-f-clear"${expFOn() ? '' : ' hidden'}>Effacer les filtres</button></div>`;
}
// En cours : les tests en retard d'abord, puis par fin prévue (sans fin prévue : à la fin)
const expRunOrder = (a, b) => (discHypLate(b.h) - discHypLate(a.h)) || String(a.h.end || '9999').localeCompare(String(b.h.end || '9999'));
function expStats() {
  const all = expAll(), n = g => all.filter(x => expGroup(x.h) === g).length;
  return { total: all.length, todo: n('todo'), run: n('run'), done: n('done'), alerts: all.reduce((a, x) => a + discHypAlerts(x.h, x.f).length, 0) };
}
const expS = (n, s) => `${n} ${s}${n > 1 ? 's' : ''}`;

function expCard({ f, h, i }) {
  const line = (t, v) => String(v || '').trim() ? `<p class="exp-l"><span class="muted">${t}</span> ${esc(String(v).trim())}</p>` : '';
  const dates = isDate(h.start) || isDate(h.end) ? `<p class="exp-l"><span class="muted">Période</span> ${isDate(h.start) ? 'du ' + frDate(h.start) : 'début non saisi'}${isDate(h.end) ? ' au ' + frDate(h.end) : ''}</p>` : '';
  const g = expGroup(h), name = String(h.name || '').trim();
  return `<article class="exp-card v-${esc(h.verdict || 'open')}${f.status === 'drop' ? ' is-drop' : ''}" data-act="exp-open" data-id="${esc(f.id)}" data-hid="${esc(h.id)}">
    <div class="exp-card-h"><button class="link" data-act="exp-open" data-id="${esc(f.id)}" data-hid="${esc(h.id)}" title="Ouvrir la fiche, sur ${g === 'done' ? 'sa Learning Card' : 'sa Test Card'}">${esc(f.title || 'Sans titre')}</button>
      <b>H${i + 1}</b>${discHypLate(h) ? `<span class="exp-late" title="La date de fin prévue est passée et le verdict n’est pas rendu">${ico('warn')} Échéance dépassée</span>` : ''}${g === 'done' ? `<span class="disc-hc v-${esc(h.verdict)}">${esc(discLabel(DISC_VERDICTS, h.verdict))}</span>` : ''}${f.status === 'drop' ? '<span class="exp-drop" title="Cette fiche a été abandonnée : son apprentissage reste consultable">Fiche abandonnée</span>' : ''}</div>
    ${name ? `<p class="exp-n">${esc(name)}</p>` : ''}
    <p class="exp-t">${esc(short(String(h.text || '').trim() || 'Hypothèse sans texte', 240))}</p>
    ${line('Pour le vérifier', h.method)}${line('Mesure', h.metric)}${line('Critère', h.criterion)}${line('Responsable', h.owner)}${g === 'run' ? dates : g === 'todo' && isDate(h.end) ? `<p class="exp-l"><span class="muted">Échéance</span> ${frDate(h.end)}</p>` : ''}
    ${g === 'done' ? line('Observé', h.result) + line('Appris', h.learned) + line('Donc', h.next) : ''}
    ${discHypAlerts(h, f).map(t => `<p class="exp-alert">${ico('warn')} ${esc(t)}</p>`).join('')}
    ${discHypNoFollow(h, f) !== null ? `<p class="exp-l"><button class="btn small" data-act="exp-next" data-id="${esc(f.id)}" data-hid="${esc(h.id)}" title="Crée une fiche rattachée à la même idée du plan d’exploration, titrée d’après « Donc, nous allons… »">Nouvelle hypothèse depuis cet apprentissage</button></p>` : ''}
    <p class="exp-go" aria-hidden="true">Ouvrir ${g === 'done' ? 'la Learning Card' : 'la Test Card'} ›</p></article>`;
}
function viewExperiences() {
  const all = expAll(), board = expBoard(), st = expStats();
  const head = pageHead({ title: 'Expériences', help: EXP_HELP_BTN,
    sub: 'Les Test Cards de toutes les fiches de cadrage : ce qui reste à lancer, ce qui tourne, ce que vous avez appris. Tout se saisit dans la fiche.' });
  if (!board.length) return `${head}<section class="panel"><div class="empty"><b>Aucune Test Card pour l’instant.</b><br>Ouvrez une fiche de cadrage et écrivez sa Test Card : « Nous pensons que… », comment la vérifier, ce que vous mesurerez et à quel résultat vous aurez raison. Elle apparaît ici dès qu’elle est écrite.<br><br>
    <button class="btn primary" data-act="goto" data-tab="discovery">Fiches de cadrage</button></div></section>`;
  // Alertes : fiches actives seulement, quel que soit le filtre
  const alerts = st.alerts ? `<div class="warnbox" id="exp-alerts">${expS(st.alerts, 'alerte')} : ${[
    [all.filter(x => discHypRunning(x.h) && !String(x.h.criterion || '').trim()).length, 'test lancé sans critère de réussite', 'tests lancés sans critère de réussite'],
    [all.filter(x => discHypLate(x.h)).length, 'date de fin passée sans verdict', 'dates de fin passées sans verdict'],
    [all.filter(x => discHypNoFollow(x.h, x.f) !== null).length, 'apprentissage sans suite', 'apprentissages sans suite']].filter(([n]) => n).map(([n, one, many]) => `${n} ${n > 1 ? many : one}`).join(', ')}.</div>` : '';
  return `${head}<section class="panel">${alerts}${expFilterHTML()}<div id="exp-res">${expResHTML()}</div>
    <p class="muted" style="margin:8px 0 0">Les tests des fiches abandonnées sont repris dans « Apprises » quand leur verdict est rendu ; leurs tests non terminés ne le sont pas. Le contenu des entretiens n’apparaît pas ici.</p></section>`;
}
// Résultat du filtre (état annoncé, colonnes) : repeint seul pendant la frappe pour garder le focus
function expResHTML() {
  const board = expBoard(), list0 = board.filter(expMatch), on = expFOn();
  const col = ([g, t, d]) => {
    const list = list0.filter(x => expGroup(x.h) === g), tot = board.filter(x => expGroup(x.h) === g).length; if (g === 'run') list.sort(expRunOrder);
    return `<section class="exp-col" data-g="${g}"><h3>${esc(t)} <span class="muted">(${on ? `${list.length} sur ${tot}` : list.length})</span></h3><small class="muted">${esc(d)}</small>
      ${list.length ? list.map(expCard).join('') : '<p class="muted exp-none">Aucune</p>'}</section>`;
  };
  // Une colonne vide se réduit (son titre et « Aucune » suffisent) pour laisser la place aux autres
  const cols = EXP_GROUPS.map(([g]) => list0.some(x => expGroup(x.h) === g) ? 'minmax(0, 1fr)' : 'minmax(140px, .4fr)').join(' ');
  const stat = !on ? '' : list0.length ? `${expS(list0.length, 'expérience')} sur ${board.length} ${list0.length > 1 ? 'correspondent' : 'correspond'} aux filtres.`
    : 'Aucune expérience ne correspond aux filtres.';
  return `<p class="muted exp-fstat" id="exp-fstat" role="status" aria-live="polite">${esc(stat)}</p><div class="exp-board" id="exp-board" style="--exp-cols:${cols}">${EXP_GROUPS.map(col).join('')}</div>`;
}
function expResPaint() {
  const r = $('#exp-res'); if (r) r.innerHTML = expResHTML();
  const c = $('[data-act="exp-f-clear"]'); if (c) c.hidden = !expFOn();
}
// Saisie dans le filtre : verdict et idée par liste, texte au fil de la frappe
function expFInput(el) { EXP_F[el.dataset.expf] = el.value; expResPaint(); }
function expFClear() { EXP_F.v = ''; EXP_F.idea = ''; EXP_F.q = ''; render(); const q = $('#exp-f-q'); if (q) q.focus(); }
// L'aide est celle de la fiche (« Test Card et Learning Card »), une seule fenêtre pour tout le menu Discovery
const EXP_HELP_BTN = '<button class="btn disc-help-btn" data-act="disc-guide" data-sec="test" title="La Test Card et la Learning Card : comment les remplir">Comment ça marche ?</button>';
// Carte du tableau → fiche de cadrage, sur la Test Card (ou la Learning Card si le verdict est rendu)
function expOpen(id, hid) { discOpen(id, hid); }
