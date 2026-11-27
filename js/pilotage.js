/* Prism — Pilotage : indicateurs du produit (flux, technique, prévisibilité, valeur) et leurs réglages.
   Les indicateurs calculés ne sont jamais stockés : recalculés à chaque affichage depuis les tickets lus, les sprints et les fiches ;
   S.metrics.calc ne garde que cible, seuil et masquage de chacun. Chaque indicateur sert une décision (sa question) ; sous le seuil
   d'échantillon, il dit « Données insuffisantes » au lieu d'afficher un zéro. Mesures collectives : jamais par personne.
   Lecture seule : rien n'est écrit dans Jira, rien n'est envoyé à l'IA. */
'use strict';

const MET_PERSP = [['value', 'Fonctionnel / valeur'], ['tech', 'Technique / qualité'], ['team', 'Équipe / flux'], ['predict', 'Prévisibilité']];
const metFr = n => String(Math.round(n * 10) / 10).replace('.', ',');
const metCtx = () => ({ today: todayS(), win: S.settings.pilotage.win });
// Réglages d'un indicateur calculé : { target, threshold, hidden }
const metSetting = id => ({ target: null, threshold: null, hidden: false, ...((S.metrics && S.metrics.calc && S.metrics.calc[id]) || {}) });
// État d'une mesure d'après la cible et le seuil réglés : 'ok', 'warn', 'bad' ou '' (sans mesure ni réglage)
// dir 'down' : plus bas est mieux (ok jusqu'à la cible, alerte jusqu'au seuil) ; 'up' : plus haut est mieux
function metState(card, st) {
  const n = card.num, t = st && st.target, h = st && st.threshold;
  if (typeof n !== 'number' || ((t === null || t === undefined) && (h === null || h === undefined))) return '';
  const good = card.dir === 'up' ? (a, b) => a >= b : (a, b) => a <= b, has = v => v !== null && v !== undefined;
  if (has(t) && good(n, t)) return 'ok';
  if (has(h)) return good(n, h) ? (has(t) ? 'warn' : 'ok') : 'bad';
  return 'warn';
}
// Médiane par semaine (lundi), de la plus ancienne à la plus récente, des points { day, days } d'un indicateur de délai
function metWeekly(pts) {
  const wk = d => addDays(d, -((d2n(d) + 3) % 7)), m = new Map();
  pts.forEach(x => { const k = wk(x.day); (m.get(k) || m.set(k, []).get(k)).push(x.days); });
  return [...m.keys()].sort().slice(-12).map(k => percentile(m.get(k), 50));
}
// Sprints terminés, du plus récent au plus ancien : { name, tickets (terminés dans ce sprint), pts }
function metClosedSprints() {
  const by = new Map();
  Object.values(S.issues).forEach(i => {
    if (i.subtask || (i.level || 0) !== 0 || i.cat !== 'done') return;
    const n = sprLast(i), s = (i.sprints || []).find(x => x.name === n);
    if (!s || s.state !== 'closed') return;
    const x = by.get(n) || { name: n, tickets: 0, pts: 0 }; x.tickets++; x.pts += num(i.sp) || 0; by.set(n, x);
  });
  const idx = sprintIndex();
  return [...by.values()].sort((a, b) => ((idx.get(a.name) || {}).end || '').localeCompare((idx.get(b.name) || {}).end || '') || a.name.localeCompare(b.name, 'fr', { numeric: true })).slice(-6);
}
const metDelay = (key, label) => c => {
  const f = flowStats(c.win); if (!f) return null;
  const d = f[key], n = f[key].pts.length;
  return { value: d.p50 + ' j', num: d.p50, series: metWeekly(d.pts),
    sub: `85 % en ${d.p85} j · ${plural(n, 'ticket')} sur ${c.win} jours${key === 'cycle' && d.excluded ? ` · ${d.excluded} sans début lu` : ''}` };
};

/* Registre : { id (stable, jamais réutilisé), persp, label, unit, dir, question, compute(ctx, scope?) → { value, num, series, sub } | null } */
const MET_CALC = [
  { id: 'throughput', persp: 'team', label: 'Débit par sprint', unit: 'tickets', dir: 'up', question: 'Quel volume le rythme de l’équipe permet-il de prévoir ?',
    compute() {
      const l = metClosedSprints(); if (l.length < 3) return null;
      const avg = l.reduce((a, x) => a + x.tickets, 0) / l.length, pts = l.reduce((a, x) => a + x.pts, 0) / l.length;
      return { value: metFr(avg) + ' / sprint', num: avg, series: l.map(x => x.tickets), sub: `${metFr(pts)} points en moyenne · ${l.length} derniers sprints` };
    } },
  { id: 'lead', persp: 'team', label: 'Lead time', unit: 'jours ouvrés', dir: 'down', question: 'En combien de temps livre-t-on une demande, de sa création à sa fin ?', compute: metDelay('lead') },
  { id: 'cycle', persp: 'team', label: 'Cycle time', unit: 'jours ouvrés', dir: 'down', question: 'En combien de temps livre-t-on une fois le travail commencé ?', compute: metDelay('cycle') },
  { id: 'wip', persp: 'team', label: 'Travail en cours', unit: 'tickets', dir: 'down', question: 'L’équipe commence-t-elle trop de choses à la fois ?',
    compute() {
      if (!Object.keys(S.issues).length) return null;
      const w = wipStats(); return { value: String(w.n), num: w.n, series: null, sub: w.n === 1 ? 'ticket en cours' : 'tickets en cours' };
    } },
  { id: 'wip-age', persp: 'team', label: 'Âge du travail en cours', unit: 'jours', dir: 'down', question: 'Des tickets traînent-ils en cours ?',
    compute() {
      const w = wipStats(); if (w.ages.length < FLUX_MIN_SCOPE) return null;
      return { value: w.p85 + ' j', num: w.p85, series: null, sub: `85 % des tickets en cours ont moins de ${w.p85} j · ${plural(w.ages.length, 'ticket')}` };
    } },
  { id: 'vel-stab', persp: 'team', label: 'Stabilité de la vélocité', unit: '%', dir: 'down', question: 'Peut-on s’appuyer sur la vélocité pour annoncer des dates ?',
    compute() {
      const v = velocityStability(); if (!v) return null;
      return { value: Math.round(v.cv * 100) + ' %', num: v.cv * 100, series: fcHistory().slice(-6).map(x => x.pts), sub: `variation autour de la moyenne · ${v.n} derniers sprints` };
    } },
  { id: 'commit-done', persp: 'team', label: 'Engagé contre livré', unit: '%', dir: 'up', question: 'L’équipe tient-elle ce qu’elle s’engage à faire en sprint planning ?',
    compute() {
      const idx = sprintIndex(), r = [];
      ((S.scrum && S.scrum.plans) || []).forEach(p => {
        const s = idx.get(p.sprint);
        if (p.committed && p.committed.items.length && s && s.state === 'closed') r.push({ end: s.end, pct: Math.round(sprFigures(s).comDone / p.committed.items.length * 100) });
      });
      r.sort((a, b) => a.end.localeCompare(b.end)); const l = r.slice(-6);
      if (l.length < 3) return null;
      const avg = l.reduce((a, x) => a + x.pct, 0) / l.length;
      return { value: Math.round(avg) + ' %', num: avg, series: l.map(x => x.pct), sub: `engagements terminés en fin de sprint · ${l.length} derniers sprints` };
    } },
];
// Cartes d'une perspective : { ...définition, res (résultat ou null : données insuffisantes), setting, state } ; masquées exclues sauf withHidden
function metCards(persp, withHidden = false) {
  const ctx = metCtx();
  return MET_CALC.filter(m => m.persp === persp).map(m => {
    const setting = metSetting(m.id); let res = null;
    try { res = m.compute(ctx) || null; } catch { res = null; }
    return { ...m, res, setting, num: res ? res.num : null, state: res ? metState({ dir: m.dir, num: res.num }, setting) : '' };
  }).filter(c => withHidden || !c.setting.hidden);
}
