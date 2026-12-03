/* Prism — Onglet Expériences : les Test Cards de toutes les fiches de cadrage, à lancer, en cours ou apprises. */
'use strict';

/* =====================================================================
   Tableau des expériences (menu Discovery) : reprend les hypothèses des fiches de cadrage
   (S.discovery, hors fiches abandonnées), groupées en trois colonnes :
   à lancer (Test Card écrite, pas de début saisi), en cours (début saisi, verdict à rendre)
   et apprises (verdict rendu, avec leur Learning Card). Une Test Card encore vide n'est pas reprise.
   Alertes : test lancé sans critère de réussite, date de fin passée sans verdict, apprentissage sans suite (discHypAlerts, discHypNoFollow).
   Lecture seule : tout se saisit dans la fiche. Rien n'est envoyé à Jira ni à l'IA, et le contenu
   des entretiens n'est jamais repris ici.
   ===================================================================== */
const EXP_GROUPS = [['todo', 'À lancer', 'Test Card écrite, test pas encore commencé'], ['run', 'En cours', 'Test commencé, verdict à rendre'], ['done', 'Apprises', 'Verdict rendu']];
const expGroup = h => !discHypOpen(h) ? 'done' : isDate(h.start) ? 'run' : 'todo';
// Toutes les hypothèses des fiches non abandonnées, hors Test Card vide : { f, h, i } (i : rang dans la fiche, H1, H2…)
const expAll = () => S.discovery.filter(f => f && f.status !== 'drop').flatMap(f => discHyps(f).map((h, i) => ({ f, h, i }))).filter(x => !discHypBlank(x.h));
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
  return `<article class="exp-card v-${esc(h.verdict || 'open')}" data-act="exp-open" data-id="${esc(f.id)}" data-hid="${esc(h.id)}">
    <div class="exp-card-h"><button class="link" data-act="exp-open" data-id="${esc(f.id)}" data-hid="${esc(h.id)}" title="Ouvrir la fiche, sur ${g === 'done' ? 'sa Learning Card' : 'sa Test Card'}">${esc(f.title || 'Sans titre')}</button>
      <b>H${i + 1}</b>${discHypLate(h) ? `<span class="exp-late" title="La date de fin prévue est passée et le verdict n’est pas rendu">${ico('warn')} Échéance dépassée</span>` : ''}${g === 'done' ? `<span class="disc-hc v-${esc(h.verdict)}">${esc(discLabel(DISC_VERDICTS, h.verdict))}</span>` : ''}</div>
    ${name ? `<p class="exp-n">${esc(name)}</p>` : ''}
    <p class="exp-t">${esc(short(String(h.text || '').trim() || 'Hypothèse sans texte', 240))}</p>
    ${line('Pour le vérifier', h.method)}${line('Mesure', h.metric)}${line('Critère', h.criterion)}${line('Responsable', h.owner)}${g === 'run' ? dates : g === 'todo' && isDate(h.end) ? `<p class="exp-l"><span class="muted">Échéance</span> ${frDate(h.end)}</p>` : ''}
    ${g === 'done' ? line('Observé', h.result) + line('Appris', h.learned) + line('Donc', h.next) : ''}
    ${discHypAlerts(h, f).map(t => `<p class="exp-alert">${ico('warn')} ${esc(t)}</p>`).join('')}
    ${discHypNoFollow(h, f) !== null ? `<p class="exp-l"><button class="btn small" data-act="exp-next" data-id="${esc(f.id)}" data-hid="${esc(h.id)}" title="Crée une fiche rattachée à la même idée du plan d’exploration, titrée d’après « Donc, nous allons… »">Nouvelle hypothèse depuis cet apprentissage</button></p>` : ''}
    <p class="exp-go" aria-hidden="true">Ouvrir ${g === 'done' ? 'la Learning Card' : 'la Test Card'} ›</p></article>`;
}
function viewExperiences() {
  const all = expAll(), st = expStats();
  const head = pageHead({ title: 'Expériences', help: EXP_HELP_BTN,
    sub: 'Les Test Cards de toutes les fiches de cadrage : ce qui reste à lancer, ce qui tourne, ce que vous avez appris. Tout se saisit dans la fiche.' });
  if (!all.length) return `${head}<section class="panel"><div class="empty"><b>Aucune Test Card pour l’instant.</b><br>Ouvrez une fiche de cadrage et écrivez sa Test Card : « Nous pensons que… », comment la vérifier, ce que vous mesurerez et à quel résultat vous aurez raison. Elle apparaît ici dès qu’elle est écrite.<br><br>
    <button class="btn primary" data-act="goto" data-tab="discovery">Fiches de cadrage</button></div></section>`;
  const alerts = st.alerts ? `<div class="warnbox" id="exp-alerts">${expS(st.alerts, 'alerte')} : ${[
    [all.filter(x => discHypRunning(x.h) && !String(x.h.criterion || '').trim()).length, 'test lancé sans critère de réussite', 'tests lancés sans critère de réussite'],
    [all.filter(x => discHypLate(x.h)).length, 'date de fin passée sans verdict', 'dates de fin passées sans verdict'],
    [all.filter(x => discHypNoFollow(x.h, x.f) !== null).length, 'apprentissage sans suite', 'apprentissages sans suite']].filter(([n]) => n).map(([n, one, many]) => `${n} ${n > 1 ? many : one}`).join(', ')}.</div>` : '';
  const col = ([g, t, d]) => {
    const list = all.filter(x => expGroup(x.h) === g); if (g === 'run') list.sort(expRunOrder);
    return `<section class="exp-col" data-g="${g}"><h3>${esc(t)} <span class="muted">(${list.length})</span></h3><small class="muted">${esc(d)}</small>
      ${list.length ? list.map(expCard).join('') : '<p class="muted exp-none">Aucune</p>'}</section>`;
  };
  // Une colonne vide se réduit (son titre et « Aucune » suffisent) pour laisser la place aux autres
  const cols = EXP_GROUPS.map(([g]) => all.some(x => expGroup(x.h) === g) ? 'minmax(0, 1fr)' : 'minmax(140px, .4fr)').join(' ');
  return `${head}<section class="panel">${alerts}<div class="exp-board" id="exp-board" style="--exp-cols:${cols}">${EXP_GROUPS.map(col).join('')}</div>
    <p class="muted" style="margin:8px 0 0">Les fiches abandonnées ne sont pas reprises. Le contenu des entretiens n’apparaît pas ici.</p></section>`;
}
// L'aide est celle de la fiche (« Test Card et Learning Card »), une seule fenêtre pour tout le menu Discovery
const EXP_HELP_BTN = '<button class="btn disc-help-btn" data-act="disc-guide" data-sec="test" title="La Test Card et la Learning Card : comment les remplir">Comment ça marche ?</button>';
// Carte du tableau → fiche de cadrage, sur la Test Card (ou la Learning Card si le verdict est rendu)
function expOpen(id, hid) { discOpen(id, hid); }
