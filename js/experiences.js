/* Prism — Onglet Expériences : les hypothèses de toutes les fiches de cadrage, de la priorité au verdict. */
'use strict';

/* =====================================================================
   Tableau des expériences (menu Discovery) : reprend les hypothèses des fiches de cadrage
   (S.discovery, hors fiches abandonnées), groupées en quatre colonnes :
   à tester d'abord (importantes, peu prouvées, pas lancées), en cours (début saisi, verdict à rendre),
   plus tard (les autres pas lancées) et tranchées (verdict rendu, avec leur learning card).
   Alertes : expérience lancée sans critère de succès, date de fin passée sans verdict (discHypAlerts).
   Lecture seule : tout se saisit dans la fiche. Rien n'est envoyé à Jira ni à l'IA, et le contenu
   des entretiens n'est jamais repris ici.
   ===================================================================== */
const EXP_GROUPS = [['first', 'À tester d’abord', 'Importantes et peu prouvées, pas encore lancées'], ['run', 'En cours', 'Lancées, verdict à rendre'],
  ['later', 'Plus tard', 'Pas encore lancées, moins urgentes'], ['done', 'Tranchées', 'Verdict rendu']];
const expGroup = h => !discHypOpen(h) ? 'done' : isDate(h.start) ? 'run' : discQuad(h) === 'test' ? 'first' : 'later';
// Toutes les hypothèses des fiches non abandonnées : { f, h, i } (i : rang dans la fiche, H1, H2…)
const expAll = () => S.discovery.filter(f => f && f.status !== 'drop').flatMap(f => discHyps(f).filter(h => h && typeof h === 'object').map((h, i) => ({ f, h, i })));
// En cours : les expériences en retard d'abord, puis par fin prévue (sans fin prévue : à la fin)
const expRunOrder = (a, b) => (discHypLate(b.h) - discHypLate(a.h)) || String(a.h.end || '9999').localeCompare(String(b.h.end || '9999'));
function expStats() {
  const all = expAll(), n = g => all.filter(x => expGroup(x.h) === g).length;
  return { total: all.length, first: n('first'), run: n('run'), later: n('later'), done: n('done'), alerts: all.reduce((a, x) => a + discHypAlerts(x.h).length, 0) };
}
const expS = (n, s) => `${n} ${s}${n > 1 ? 's' : ''}`;

function expCard({ f, h, i }) {
  const line = (t, v) => String(v || '').trim() ? `<p class="exp-l"><span class="muted">${t}</span> ${esc(String(v).trim())}</p>` : '';
  const dates = isDate(h.start) || isDate(h.end) ? `<p class="exp-l"><span class="muted">Période</span> ${isDate(h.start) ? 'du ' + frDate(h.start) : 'début non saisi'}${isDate(h.end) ? ' au ' + frDate(h.end) : ''}</p>` : '';
  const g = expGroup(h);
  return `<article class="exp-card v-${esc(h.verdict || 'open')}">
    <div class="exp-card-h"><button class="link" data-act="exp-open" data-id="${esc(f.id)}" title="Ouvrir la fiche, sur ses hypothèses">${esc(f.title || 'Sans titre')}</button>
      <b>H${i + 1}</b><span class="chip">${esc(discLabel(DISC_HYP_TYPES, h.type))}</span>${g === 'done' ? `<span class="disc-hc v-${esc(h.verdict)}">${esc(discLabel(DISC_VERDICTS, h.verdict))}</span>` : ''}</div>
    <p class="exp-t">${esc(short(String(h.text || '').trim() || 'Hypothèse sans texte', 240))}</p>
    ${line('Expérience', h.method)}${line('Critère', h.criterion)}${g !== 'first' && g !== 'later' ? dates : ''}${g === 'done' ? line('Résultat', h.result) + line('Nous avons appris', h.learned) + line('Donc nous allons', h.next) : ''}
    ${discHypAlerts(h).map(t => `<p class="exp-alert">⚠ ${esc(t)}</p>`).join('')}</article>`;
}
function viewExperiences() {
  const all = expAll(), st = expStats();
  const head = `<section class="panel"><div class="toolbar" style="margin-bottom:4px"><h2 style="margin:0">Expériences</h2><span class="grow"></span>${DISC_HELP_BTN}</div>
    <p class="sub">Les hypothèses de toutes les fiches de cadrage, de la priorité au verdict. Tout se saisit dans la fiche : début et fin prévue de l’expérience, verdict, puis la learning card.</p></section>`;
  if (!all.length) return `${head}<section class="panel"><div class="empty">Aucune hypothèse pour l’instant dans les fiches de cadrage (hors fiches abandonnées).<br><br>
    <button class="btn primary" data-act="goto" data-tab="discovery">Fiches de cadrage</button></div></section>`;
  const alerts = st.alerts ? `<div class="warnbox" id="exp-alerts">${expS(st.alerts, 'alerte')} : ${[
    [all.filter(x => discHypRunning(x.h) && !String(x.h.criterion || '').trim()).length, 'expérience lancée sans critère de succès', 'expériences lancées sans critère de succès'],
    [all.filter(x => discHypLate(x.h)).length, 'date de fin passée sans verdict', 'dates de fin passées sans verdict']].filter(([n]) => n).map(([n, one, many]) => `${n} ${n > 1 ? many : one}`).join(', ')}.</div>` : '';
  const col = ([g, t, d]) => {
    const list = all.filter(x => expGroup(x.h) === g); if (g === 'run') list.sort(expRunOrder);
    return `<section class="exp-col" data-g="${g}"><h3>${esc(t)} <span class="muted">(${list.length})</span></h3><small class="muted">${esc(d)}</small>
      ${list.length ? list.map(expCard).join('') : '<p class="muted exp-none">Aucune</p>'}</section>`;
  };
  return `${head}<section class="panel">${alerts}<div class="exp-board" id="exp-board">${EXP_GROUPS.map(col).join('')}</div>
    <p class="muted" style="margin:8px 0 0">Les fiches abandonnées ne sont pas reprises. Le contenu des entretiens n’apparaît pas ici.</p></section>`;
}
// Carte du tableau → fiche de cadrage, sur ses hypothèses
function expOpen(id) { discOpen(id); discGo('hyp'); }
