/* Prism — Pilotage : indicateurs du produit (flux, technique, prévisibilité, valeur) et leurs réglages.
   Les indicateurs calculés ne sont jamais stockés : recalculés à chaque affichage depuis les tickets lus, les sprints et les fiches ;
   S.metrics.calc ne garde que cible, seuil et masquage de chacun. Chaque indicateur sert une décision (sa question) ; sous le seuil
   d'échantillon, il dit « Données insuffisantes » au lieu d'afficher un zéro. Mesures collectives : jamais par personne.
   Lecture seule : rien n'est écrit dans Jira, rien n'est envoyé à l'IA. */
'use strict';

// Ordre de lecture du PO : on s'engage sur des dates (prévisibilité), puis le rythme de l'équipe, la qualité, enfin la valeur produite
const MET_PERSP = [['predict', 'Prévisibilité'], ['team', 'Équipe / flux'], ['tech', 'Technique / qualité'], ['value', 'Fonctionnel / valeur']];
const MET_SHORT = { predict: 'Prévisibilité', team: 'Équipe', tech: 'Technique', value: 'Valeur' };
const metFr = n => String(Math.round(n * 10) / 10).replace('.', ',');
const metCtx = () => ({ today: todayS(), win: S.settings.pilotage.win });
// Réglages d'un indicateur calculé : { target, threshold, hidden, types } ; types : noms de types de ticket comptés (débit par sprint seulement), vide = Stories, bugs et tâches
const metSetting = id => ({ target: null, threshold: null, hidden: false, types: [], ...((S.metrics && S.metrics.calc && S.metrics.calc[id]) || {}) });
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
// Moyenne par semaine (lundi), de la plus ancienne à la plus récente, des points { day, days } d'un indicateur de délai
function metWeekly(pts) {
  const wk = d => addDays(d, -((d2n(d) + 3) % 7)), m = new Map();
  pts.forEach(x => { const k = wk(x.day); (m.get(k) || m.set(k, []).get(k)).push(x.days); });
  return [...m.keys()].sort().slice(-12).map(k => average(m.get(k)));
}
// 6 derniers sprints terminés, du plus ancien au plus récent : { name, tickets (terminés dans ce sprint), pts } ;
// tous les sprints terminés connus par les tickets lus, y compris ceux sans ticket terminé (0), comme la vélocité de la prévision (fcHistory)
// Sprints d'un ticket ; une sous-tâche sans sprint lu suit celui de son parent
const metSprintsOf = i => (i.sprints && i.sprints.length ? i.sprints : (i.subtask && S.issues[i.parent] && S.issues[i.parent].sprints) || []);
// types : noms de types de ticket comptés ; vide : Stories, bugs et tâches (ni sous-tâches ni Epics)
function metClosedSprints(types) {
  const idx = sprintIndex(), pick = Array.isArray(types) && types.length ? i => types.includes(i.type) : i => !i.subtask && (i.level || 0) === 0;
  const by = new Map([...idx.values()].filter(s => s.state === 'closed').map(s => [s.name, { name: s.name, tickets: 0, pts: 0 }]));
  Object.values(S.issues).forEach(i => {
    if (!pick(i) || i.cat !== 'done') return;
    const l = metSprintsOf(i), n = l.length ? l[l.length - 1].name : '', s = l.find(x => x.name === n);
    if (!s || s.state !== 'closed') return;
    const x = by.get(n) || { name: n, tickets: 0, pts: 0 }; x.tickets++; x.pts += num(i.sp) || 0; by.set(n, x);
  });
  return [...by.values()].sort((a, b) => ((idx.get(a.name) || {}).end || '').localeCompare((idx.get(b.name) || {}).end || '') || a.name.localeCompare(b.name, 'fr', { numeric: true })).slice(-6);
}
const metDelay = (key, label) => c => {
  const f = flowStats(c.win); if (!f) return null;
  const d = f[key], n = d.pts.length;
  if (n < fluxMin()) return null;   // le seuil porte sur les tickets mesurés (le cycle time exige un début de travail lu)
  return { value: metFr(d.avg) + ' j', num: d.avg, series: metWeekly(d.pts),
    sub: `85 % en ${d.p85} j · ${plural(n, 'ticket')} sur ${c.win} jours${key === 'cycle' && d.excluded ? ` · ${d.excluded} sans début lu` : ''}` };
};

const metGap = k => { const r = Math.round(k * 10) / 10; return (r > 0 ? '+' : '') + metFr(r) + ' j'; };
// Releases clôturées avec une date prévue : { k (jours ouvrés entre la date prévue et la livraison, positif : en retard), at }, de la plus ancienne à la plus récente
function metRelGaps() {
  return S.slices.filter(r => relClosed(r) && isDate(relDate(r))).map(r => ({ k: workDays(relDate(r), r.delivered), at: r.delivered })).sort((a, b) => a.at.localeCompare(b.at));
}
/* Registre : { id (stable, jamais réutilisé), persp, label, unit, dir, question, compute(ctx, scope?) → { value, num, series, sub } | null } */
const MET_CALC = [
  { id: 'throughput', persp: 'team', get label() { return isKanban() ? 'Débit par semaine' : 'Débit par sprint'; }, unit: 'tickets', dir: 'up', question: 'Quel volume le rythme de l’équipe permet-il de prévoir ?',
    get typed() { return !isKanban(); },
    compute() {
      if (isKanban()) {   // équipe Kanban : tickets terminés par semaine complète (kanban.js)
        const t = kbThroughput(); if (t.total < fluxMin()) return null;
        return { value: metFr(Math.round(t.avg * 10) / 10) + (t.avg >= 2 ? ' tickets / semaine' : ' ticket / semaine'), num: t.avg, series: t.weeks.map(w => w.n),
          sub: `${plural(t.total, 'ticket terminé', 'tickets terminés')} sur ${plural(t.weeks.length, 'semaine')} · de ${t.min} à ${t.max} par semaine` };
      }
      const types = metSetting('throughput').types, l = metClosedSprints(types); if (l.length < fluxMinSmall()) return null;
      const avg = l.reduce((a, x) => a + x.tickets, 0) / l.length, pts = l.reduce((a, x) => a + x.pts, 0) / l.length;
      return { value: metFr(avg) + (avg >= 2 ? ' tickets / sprint' : ' ticket / sprint'), num: avg, series: l.map(x => x.tickets),
        sub: `${metFr(pts)} points en moyenne · ${l.length} derniers sprints${types.length ? ' · types comptés : ' + types.join(', ') : ''}` };
    } },
  { id: 'size', persp: 'team', label: 'Taille moyenne des tickets', unit: 'points', dir: 'down', get question() { return isKanban() ? 'Les tickets sont-ils assez petits pour être livrés en quelques jours, ou faut-il mieux les découper ?' : 'Les tickets sont-ils assez petits pour être livrés dans un sprint, ou faut-il mieux les découper ?'; },
    compute(c) {   // tickets terminés dans la fenêtre et estimés (Stories, bugs et tâches) ; le backlog à faire est donné en comparaison
      const sizes = l => l.map(i => num(i.sp)).filter(v => v !== null && v > 0), done = sizes(flowIssues(c.win));
      if (done.length < fluxMin()) return null;
      const avg = done.reduce((a, v) => a + v, 0) / done.length, todo = sizes(flowWork().filter(i => i.cat !== 'done')), tAvg = todo.length ? todo.reduce((a, v) => a + v, 0) / todo.length : null;
      const all = flowIssues(c.win).length, bare = all - done.length;
      return { value: metFr(avg) + ' pts', num: avg, series: null,
        sub: `85 % des tickets font ${metFr(percentile(done, 85))} pts ou moins (médiane ${metFr(percentile(done, 50))})`,
        sub2: [tAvg !== null ? `Backlog à faire : ${metFr(tAvg)} pts en moyenne` : '', bare ? `${plural(bare, 'terminé')} sans estimation` : ''].filter(Boolean).join(' · ') || null };
    } },
  { id: 'flow-time', persp: 'team', label: 'Flow time (Epics / Features)', unit: 'jours ouvrés', dir: 'down', question: 'Combien de temps une Epic ou une Feature met-elle à traverser le processus, du début du travail à sa clôture ?',
    compute(c) {
      const f = flowTimeStats(c.win); if (f.n < fluxMinSmall()) return null;
      return { value: f.p50 + ' j', num: f.p50, series: f.pts.slice(-12).map(x => x.days),
        sub: `85 % des Epics / Features en ${f.p85} j ou moins · ${plural(f.n, 'terminée', 'terminées')} en ${c.win} jours`, sub2: f.unknown ? `${plural(f.unknown, 'autre sans début lisible', 'autres sans début lisible')}` : null };
    },
    why() { const f = flowTimeStats(metCtx().win); return f.n + f.unknown === 0 ? `Aucune Epic ou Feature terminée dans les ${metCtx().win} derniers jours : élargissez la fenêtre dans la Configuration (180 ou 365 jours), ces éléments se terminent rarement.` : `${plural(f.n + f.unknown, 'Epic / Feature terminée', 'Epics / Features terminées')} dans la fenêtre, dont ${f.unknown} sans début de travail lisible (aucune de leurs stories n’a d’historique « en cours »). Il en faut ${fluxMinSmall()} avec un début connu ; élargissez la fenêtre dans la Configuration.`; } },
  { id: 'lead', persp: 'team', label: 'Lead time', unit: 'jours ouvrés', dir: 'down', question: 'En combien de temps livre-t-on une demande, de sa création à sa fin ?', compute: metDelay('lead') },
  { id: 'cycle', persp: 'team', label: 'Cycle time', unit: 'jours ouvrés', dir: 'down', question: 'En combien de temps livre-t-on une fois le travail commencé ?', compute: metDelay('cycle') },
  { id: 'wip', persp: 'team', label: 'Travail en cours', unit: 'tickets', dir: 'down', question: 'L’équipe commence-t-elle trop de choses à la fois ?',
    compute() {
      if (!Object.keys(S.issues).length) return null;
      const w = wipStats(); return { value: String(w.n), num: w.n, series: null, sub: w.n === 1 ? 'ticket en cours' : 'tickets en cours' };
    } },
  { id: 'wip-age', persp: 'team', label: 'Âge du travail en cours', unit: 'jours ouvrés', dir: 'down', question: 'Des tickets traînent-ils en cours ?',
    why() {   // pourquoi la carte est vide, quand ce n'est pas un simple manque de tickets
      const w = wipStats();
      return w.unknown ? `${plural(w.n, 'ticket en cours', 'tickets en cours')}, dont ${w.unknown} sans début lisible dans l’historique Jira. Relisez le backlog (Configuration) pour lire leur historique ; il faut au moins un ticket avec un début connu.` : '';
    },
    compute(c) {
      const w = wipStats(); if (!w.rows.length) return null;
      const o = wipOver(w, c.win), old = w.rows[0];
      const cmp = o.ref === null ? 'pas assez de tickets terminés pour comparer au cycle time' : o.over.length ? `${plural(o.over.length, 'ticket dépasse', 'tickets dépassent')} le 85e percentile du cycle time (${o.ref} j)` : `aucun ne dépasse le 85e percentile du cycle time (${o.ref} j)`;
      return { value: w.max + ' j', num: w.max, series: null, sub: `Le plus ancien : ${old.key}, en cours depuis ${plural(w.max, 'jour ouvré', 'jours ouvrés')} · ${cmp} · ${plural(w.rows.length, 'ticket')} en cours${w.unknown ? ` (${plural(w.unknown, 'autre sans début lisible : historique pas encore lu', 'autres sans début lisible : historique pas encore lu')})` : ''}` };
    } },

  { id: 'vel-stab', persp: 'team', get label() { return isKanban() ? 'Stabilité du débit' : 'Stabilité de la vélocité'; }, unit: '%', dir: 'down',
    get question() { return isKanban() ? 'Peut-on s’appuyer sur le débit pour annoncer des dates ?' : 'Peut-on s’appuyer sur la vélocité pour annoncer des dates ?'; },
    compute() {
      if (isKanban()) {   // coefficient de variation du débit hebdomadaire
        const t = kbThroughput(); if (t.total < fluxMin() || !t.avg) return null;
        const v = t.weeks.map(w => w.n), cv = Math.sqrt(v.reduce((a, x) => a + (x - t.avg) ** 2, 0) / v.length) / t.avg;
        return { value: Math.round(cv * 100) + ' %', num: cv * 100, series: v, sub: `variation autour de la moyenne · ${t.weeks.length > 1 ? t.weeks.length + ' dernières semaines' : 'dernière semaine'}` };
      }
      const v = velocityStability(); if (!v) return null;
      return { value: Math.round(v.cv * 100) + ' %', num: v.cv * 100, series: fcHistory().slice(-6).map(x => x.pts), sub: `variation autour de la moyenne · ${v.n} derniers sprints` };
    } },
  { id: 'commit-done', scrumOnly: true, persp: 'team', label: 'Engagé contre livré', unit: '%', dir: 'up', question: 'L’équipe tient-elle ce qu’elle s’engage à faire en sprint planning ?',
    compute() {
      const idx = sprintIndex(), r = [];
      ((S.scrum && S.scrum.plans) || []).forEach(p => {
        const s = idx.get(p.sprint);
        if (p.committed && p.committed.items.length && s && s.state === 'closed') r.push({ end: s.end, pct: Math.round(sprFigures(s).comDone / p.committed.items.length * 100) });
      });
      r.sort((a, b) => a.end.localeCompare(b.end)); const l = r.slice(-6);
      if (l.length < fluxMinSmall()) return null;
      const avg = l.reduce((a, x) => a + x.pct, 0) / l.length;
      return { value: Math.round(avg) + ' %', num: avg, series: l.map(x => x.pct), sub: `engagements terminés en fin de sprint · ${l.length} derniers sprints` };
    } },
  { id: 'mix', persp: 'tech', label: 'Répartition du travail', unit: '%', dir: 'down', question: 'L’équipe passe-t-elle trop de temps à corriger plutôt qu’à construire ?',
    compute(c) {
      const l = flowIssues(c.win); if (l.length < fluxMin()) return null;
      const by = new Map(); l.forEach(i => by.set(i.type || '?', (by.get(i.type || '?') || 0) + 1));
      const rows = [...by].map(([type, n]) => ({ type, n, raw: n / l.length * 100 })).sort((a, b) => b.n - a.n || a.type.localeCompare(b.type, 'fr'));
      rows.forEach(r => { r.pct = Math.floor(r.raw); });
      // plus fort reste : le total fait exactement 100 %
      [...rows].sort((a, b) => (b.raw - b.pct) - (a.raw - a.pct)).slice(0, 100 - rows.reduce((a, r) => a + r.pct, 0)).forEach(r => { r.pct++; });
      const bugs = rows.filter(r => isBug({ type: r.type })).reduce((a, r) => a + r.pct, 0);
      return { value: bugs + ' % de bugs', num: bugs, series: null, parts: rows.map(r => ({ type: r.type, pct: r.pct, n: r.n })),
        sub: `${rows.map(r => `${r.type} ${r.pct} %`).join(' · ')} · ${plural(l.length, 'ticket')} sur ${c.win} jours` };
    } },
  { id: 'bugs-open', persp: 'tech', label: 'Bugs ouverts', unit: 'tickets', dir: 'down', question: 'La dette de qualité s’accumule-t-elle ?',
    compute() {
      if (!Object.keys(S.issues).length) return null;
      const t = d2n(todayS()), open = flowWork().filter(i => i.cat !== 'done' && isBug(i)), ages = open.map(i => i.created).filter(isDate).map(d => t - d2n(d));
      return { value: String(open.length), num: open.length, series: null, sub: ages.length ? `âge médian ${percentile(ages, 50)} j · plus ancien ${Math.max(...ages)} j` : (open.length ? 'âge inconnu (date de création non lue)' : 'aucun bug ouvert') };
    } },
  { id: 'bugs-flow', persp: 'tech', label: 'Bugs créés et résolus', unit: 'tickets', dir: 'down', question: 'Corrige-t-on les bugs plus vite qu’il n’en arrive ?',
    compute() {
      const kb = isKanban();   // Kanban : les 6 dernières périodes terminées au lieu des sprints clôturés
      const idx = kb ? kbPeriods(7).slice(1).map(p => ({ start: p.start, end: p.last })).reverse()
        : [...sprintIndex().values()].filter(s => s.state === 'closed' && isDate(s.start) && isDate(s.end)).sort((a, b) => a.end.localeCompare(b.end)).slice(-6);
      if (idx.length < fluxMinSmall()) return null;
      const bugs = flowWork().filter(isBug), within = (d, s) => isDate(d) && d >= s.start && d <= s.end;
      const rows = idx.map(s => ({ c: bugs.filter(b => within(b.created, s)).length, r: bugs.filter(b => within(b.resolved, s)).length }));
      const net = rows.map(x => x.c - x.r), avg = net.reduce((a, x) => a + x, 0) / net.length;
      return { value: (avg > 0 ? '+' : '') + metFr(avg) + (kb ? ' / période' : ' / sprint'), num: avg, series: net,
        sub: `créés ${rows.reduce((a, x) => a + x.c, 0)} · résolus ${rows.reduce((a, x) => a + x.r, 0)} sur ${idx.length} ${kb ? 'périodes' : 'sprints'} (positif : le stock de bugs grossit)` };
    } },
  { id: 'health', persp: 'tech', label: 'Santé du backlog', unit: 'tickets', dir: 'down', question: 'Le backlog est-il assez propre pour planifier sans surprise ?',
    compute() {
      if (!S.order.length) return null;
      const n = healthReport().keys.size, t = ordered().filter(i => !i.subtask).length;
      return { value: String(n), num: n, series: null, sub: `ticket${n > 1 ? 's' : ''} à corriger sur ${t} (règles de la Configuration)` };
    } },
  { id: 'date-gap', persp: 'predict', label: 'Écart de date des releases', unit: 'jours ouvrés', dir: 'down', question: 'Les dates annoncées aux parties prenantes sont-elles tenables ?',
    compute() { const g = metRelGaps(); if (g.length < fluxMinSmall()) return null;
      const ks = g.map(x => x.k), med = percentile(ks, 50), p85 = percentile(ks, 85);
      return { value: metGap(med), num: med, series: ks, sub: `écart médian en jours ouvrés, positif : en retard · 85 % des releases à ${metGap(p85)} ou moins · ${g.length} releases livrées · la dernière : ${metGap(g[g.length - 1].k)}${Math.max(...g.map(x => x.k)) > 0 ? ` · plus grand retard : ${metGap(Math.max(...g.map(x => x.k)))}` : ''}` }; } },
  { id: 'on-time', persp: 'predict', label: 'Releases livrées à l’heure', unit: '%', dir: 'up', question: 'Peut-on s’engager sur une date de release ?',
    compute() { const g = metRelGaps(); if (g.length < fluxMinSmall()) return null;
      const n = g.filter(x => x.k <= 0).length, pct = Math.round(n / g.length * 100);
      return { value: pct + ' %', num: pct, series: null, sub: `${n} sur ${g.length} releases livrées à la date prévue ou avant` }; } },
  { id: 'hyp-verdicts', persp: 'value', label: 'Hypothèses tranchées', unit: 'hypothèses', dir: 'up', question: 'Apprend-on assez vite ce qui marche avant de construire ?',
    compute() {
      const all = (S.discovery || []).filter(f => f && typeof f === 'object').flatMap(f => discHyps(f).filter(h => !discHypBlank(h)).map(h => ({ f, h })));
      const n = v => all.filter(x => x.h.verdict === v).length, open = all.filter(x => x.f.status !== 'drop' && discHypOpen(x.h)).length;
      const c = n('confirmed'), r = n('refuted'), i = n('inconclusive'), done = c + r + i;
      if (!done && !open) return null;
      const s = (k, one, many) => `${k} ${k > 1 ? many : one}`;
      return { value: `${done} ${done > 1 ? 'tranchées' : 'tranchée'}`, num: done, series: null,
        sub: [s(c, 'confirmée', 'confirmées'), s(r, 'infirmée', 'infirmées'), s(i, 'non concluante', 'non concluantes'), `${open} à tester`].join(' · ') };
    } },
  { id: 'idea-delay', persp: 'value', label: 'De l’idée à la décision', unit: 'jours ouvrés', dir: 'down', question: 'La Discovery tranche-t-elle assez vite pour rester utile ?',
    compute() {
      const day = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
      const rows = (S.discovery || []).filter(f => f && Number.isFinite(f.created)).map(f => {
        const ds = discDecs(f).filter(d => (d.status === 'valid' || d.status === 'drop') && isDate(d.date)).map(d => d.date).sort(), a = day(f.created);
        return ds.length && ds[0] >= a ? { at: ds[0], k: workDays(a, ds[0]) } : null;
      }).filter(Boolean).sort((x, y) => x.at.localeCompare(y.at));
      if (rows.length < fluxMinSmall()) return null;
      const med = percentile(rows.map(x => x.k), 50);
      return { value: med + ' j', num: med, series: rows.map(x => x.k), sub: `médiane en jours ouvrés, de la création de la fiche à sa décision · ${rows.length} fiches` };
    } },
  { id: 'reviews', persp: 'value', label: 'Critères de succès atteints', unit: '%', dir: 'up', question: 'Les livraisons ont-elles l’effet voulu ?',
    compute() {
      const rows = (S.discovery || []).filter(f => f && typeof f === 'object').flatMap(f => discRev(f)).filter(r => r.verdict);
      if (rows.length < fluxMinSmall()) return null;
      const n = v => rows.filter(r => r.verdict === v).length, met = n('met'), part = n('partial'), miss = n('missed'), pct = Math.round(met / rows.length * 100);
      return { value: pct + ' %', num: pct, series: null,
        sub: `${met} ${met > 1 ? 'atteints' : 'atteint'} · ${part} ${part > 1 ? 'partiels' : 'partiel'} · ${miss} ${miss > 1 ? 'non atteints' : 'non atteint'} · ${plural(rows.length, 'critère jugé', 'critères jugés')}` };
    } },
];
// Cartes d'une perspective : { ...définition, res (résultat ou null : données insuffisantes), setting, state } ; masquées exclues sauf withHidden
const metNoneTxt = () => isKanban() ? 'Pas assez de tickets lus pour une mesure fiable.' : 'Pas assez de tickets ou de sprints lus pour une mesure fiable.';
const metCalcOn = () => MET_CALC.filter(m => !(m.scrumOnly && isKanban()));   // indicateurs du mode de l’équipe (Kanban : sans l’engagement de sprint)
function metCards(persp, withHidden = false) {
  const ctx = metCtx();
  return [...metCalcOn().filter(m => m.persp === persp).map(m => {
    const setting = metSetting(m.id); let res = null;
    try { res = m.compute(ctx) || null; } catch { res = null; }
    let why = ''; if (!res && m.why) { try { why = m.why(ctx) || ''; } catch { why = ''; } }
    return { ...m, res, why, setting, num: res ? res.num : null, state: res ? metState({ dir: m.dir, num: res.num }, setting) : '' };
  }).filter(c => withHidden || !c.setting.hidden), ...metItemCards(persp)];   // puis les indicateurs saisis (indicateurs.js)
}

/* ---------------- Onglet Pilotage ---------------- */
const MET_UI = { edit: null };   // carte dont le réglage (cible, seuil) est ouvert
const MET_STATE = { ok: 'Dans la cible', warn: 'À surveiller', bad: 'Hors seuil' };
// Segment affiché (Synthèse, une perspective ou Outils), mémorisé dans le localStorage `opo-pilot-seg` (jamais dans S).
// L'ancien repli par zone (`opo-pilot-open`) n'a plus d'objet : un seul tableau de bord est visible à la fois. Cette clé n'est plus lue, mais jamais effacée.
const MET_SEGS = [['syn', 'Synthèse'], ...MET_PERSP.map(([k]) => [k, MET_SHORT[k]]), ['tools', 'Outils']];
const metSeg = () => { try { const v = localStorage.getItem('opo-pilot-seg'); return MET_SEGS.some(x => x[0] === v) ? v : 'syn'; } catch { return 'syn'; } };
function metSegSet(id, focus) {
  if (!MET_SEGS.some(x => x[0] === id)) return;
  try { localStorage.setItem('opo-pilot-seg', id); } catch { /* stockage indisponible : le segment n'est pas mémorisé */ }
  MET_UI.edit = null; MET_UI.read = null; MET_UI.dec = null; render();
  if (focus) { const t = $('#met-seg-' + id); if (t) t.focus(); }
}
const metUnit = c => ({ 'jours ouvrés': ' j', jours: ' j', '%': ' %', points: ' pts' }[c.unit] || '');

// Mini-graphique de tendance (SVG, décoratif : la valeur et le sous-texte portent le sens)
function metSpark(s) {
  if (!Array.isArray(s) || s.length < 2) return '';
  const w = 120, h = 28, pad = 3, mn = Math.min(...s), r = (Math.max(...s) - mn) || 1;
  const pts = s.map((v, i) => [pad + i * (w - 2 * pad) / (s.length - 1), h - pad - (v - mn) / r * (h - 2 * pad)]);
  const f = n => n.toFixed(1), last = pts[pts.length - 1];
  return `<svg class="met-spark" viewBox="0 0 ${w} ${h}" aria-hidden="true" focusable="false"><polyline points="${pts.map(p => f(p[0]) + ',' + f(p[1])).join(' ')}"/><circle cx="${f(last[0])}" cy="${f(last[1])}" r="2.5"/></svg>`;
}
// Types de ticket proposés pour un indicateur « typed » : ceux des tickets lus (sous-tâches comprises) et ceux déjà choisis
function metTypesHTML(c) {
  const sel = new Set(c.setting.types), all = new Set(sel);
  Object.values(S.issues).forEach(i => { if (i.type && i.type !== '?') all.add(i.type); });
  const names = [...all].sort((a, b) => a.localeCompare(b, 'fr'));
  return `<fieldset class="pil-fs" id="met-types-${esc(c.id)}"><legend class="f">Types de ticket comptés</legend>
    ${names.length ? names.map(n => `<label class="chk"><input type="checkbox" data-mtype="${esc(n)}"${sel.has(n) ? ' checked' : ''}> ${esc(n)}</label>`).join('') : '<p class="muted">Les types apparaissent après la lecture de Jira.</p>'}
    <p class="muted">Sans choix : Stories, bugs et tâches (ni sous-tâches ni Epics). Une sous-tâche sans sprint lu suit celui de son parent.</p></fieldset>`;
}
function metCardHTML(c) {
  if (c.kind === 'manual') return metItemCardHTML(c);
  const st = c.setting, u = metUnit(c), op = c.dir === 'up' ? '≥' : '≤';
  const target = st.target !== null || st.threshold !== null
    ? `<p class="met-target muted">${st.target !== null ? `Cible ${op} ${metFr(st.target)}${u}` : ''}${st.target !== null && st.threshold !== null ? ' · ' : ''}${st.threshold !== null ? `seuil ${metFr(st.threshold)}${u}` : ''}</p>` : '';
  const body = c.res
    ? `<div class="met-v">${esc(c.res.value)}</div>${metSpark(c.res.series)}<p class="met-sub muted">${esc(c.res.sub)}</p>${c.res.sub2 ? `<p class="met-sub muted">${esc(c.res.sub2)}</p>` : ''}`
    : `<div class="met-v met-none muted">Données insuffisantes</div><p class="met-sub muted">${esc(c.why || metNoneTxt())}</p>`;
  const form = MET_UI.edit === c.id ? `<div class="met-form">
      <label>Cible <input id="met-t-${esc(c.id)}" type="text" inputmode="decimal" value="${st.target === null ? '' : esc(String(st.target).replace('.', ','))}"></label>
      <label>Seuil <input id="met-h-${esc(c.id)}" type="text" inputmode="decimal" value="${st.threshold === null ? '' : esc(String(st.threshold).replace('.', ','))}"></label>
      ${c.typed ? metTypesHTML(c) : ''}
      <p class="muted met-hint">${c.dir === 'up' ? 'Plus haut est mieux : la cible est la valeur visée, le seuil le plancher à ne pas franchir.' : 'Plus bas est mieux : la cible est la valeur visée, le seuil le plafond à ne pas dépasser.'}</p>
      <button type="button" class="btn small primary" data-act="met-save" data-id="${esc(c.id)}">Enregistrer</button> <button type="button" class="btn small" data-act="met-cancel" data-id="${esc(c.id)}">Annuler</button></div>` : '';
  const id = esc(c.id), btn = (act, txt, extra = '') => `<button type="button" data-act="${act}" data-id="${id}"${extra}>${txt}</button>`;
  const menu = metMenu(c.label, [btn('met-set', 'Régler la cible et le seuil'), btn('met-hide', 'Masquer cette mesure'), `<button type="button" data-act="met-help" data-sec="${esc(c.persp)}">Repères de lecture</button>`]);
  return `<article class="met-card ${c.state}" id="met-${id}">
    <header><h4>${esc(c.label)}</h4>${c.state ? `<span class="met-chip ${c.state}">${MET_STATE[c.state]}</span>` : ''}<span class="met-tools">${metQBtn(c.id, c.question)}${menu}</span></header>
    ${metQText(c.id, c.question)}${body}${target}
    ${metDecCardHTML(c)}${(c.id === 'cycle' || c.id === 'wip-age') && c.res ? `<footer><button type="button" class="link" data-act="met-detail" data-id="${c.id}" aria-haspopup="dialog">Détail</button></footer>` : ''}${form}</article>`;
}
// Question de décision : derrière une icône « ? » (infobulle et libellé accessible), dépliable pour la lire en entier
const metQBtn = (id, q) => q ? `<button type="button" class="met-qbtn" data-act="met-q" aria-expanded="false" aria-controls="met-q-${esc(id)}" aria-label="${esc('Pour décider : ' + q)}" title="${esc('Pour décider : ' + q)}">?</button>` : '';
const metQText = (id, q) => q ? `<p class="met-q" id="met-q-${esc(id)}" hidden><span class="muted">Pour décider :</span> ${esc(q)}</p>` : '';
// Menu « ⋯ » d'une carte : les réglages rares (Régler, Masquer, Repères…) hors de la vue ; se ferme au clic ailleurs, sur Échap et après un choix
const metMenu = (label, items) => `<details class="met-more"><summary aria-label="${esc('Actions de « ' + label + ' »')}" title="Actions" aria-haspopup="true">⋯</summary><div class="met-menu">${items.join('')}</div></details>`;
document.addEventListener('click', e => { $$('.met-more[open]').forEach(d => { if (!d.contains(e.target) || e.target.closest('.met-menu button')) d.open = false; }); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') $$('.met-more[open]').forEach(d => { d.open = false; const sm = $('summary', d); if (sm) sm.focus(); }); });
// Nuage du cycle time : un point par ticket terminé (date de fin, durée), moyenne et 85e percentile ; tableau équivalent dessous
function metScatterHTML() {
  const win = S.settings.pilotage.win, f = flowStats(win);
  if (!f || f.cycle.pts.length < fluxMin()) return '';
  const c = f.cycle, from = addDays(todayS(), -win), W = 640, H = 200, L = 34, R = 12, T = 10, B = 24, maxY = Math.max(...c.pts.map(x => x.days), c.p85) + 1;
  const x = d => L + Math.max(0, d2n(d) - d2n(from)) / win * (W - L - R), y = v => H - B - v / maxY * (H - T - B), n1 = v => v.toFixed(1);
  const ticks = [...new Set([0, Math.round(maxY / 2), Math.floor(maxY)])];
  const sum = i => (S.issues[i.key] || {}).summary || '';
  const dots = c.pts.map(pt => `<circle class="met-dot" cx="${n1(x(pt.day))}" cy="${n1(y(pt.days))}" r="4"><title>${esc(`${pt.key} ${sum(pt)} · terminé le ${frDate(pt.day)} · ${pt.days} j`)}</title></circle>`).join('');
  const rows = c.pts.slice().sort((a, b) => a.day.localeCompare(b.day)).map(pt => `<tr><th scope="row">${esc(pt.key)} <span class="muted">${esc(sum(pt))}</span></th><td>${esc(frDate(pt.day))}</td><td>${pt.days}</td></tr>`).join('');
  const label = `Nuage du cycle time : ${plural(c.pts.length, 'ticket')}, moyenne ${metFr(c.avg)} j, 85 % en ${c.p85} j ou moins`;
  const sw = cls => `<svg viewBox="0 0 28 10" aria-hidden="true" focusable="false">${cls === 'dot' ? '<circle class="met-dot" cx="14" cy="5" r="4"/>' : `<line class="met-line ${cls}" x1="1" x2="27" y1="5" y2="5"/>`}</svg>`;
  const legend = `<ul class="met-legend" aria-label="Légende du nuage">
    <li>${sw('dot')}<span><b>Un point = un ticket terminé</b> : sa hauteur est son cycle time en jours ouvrés (0 : terminé le jour même), sa position la date de fin.</span></li>
    <li>${sw('met-avg')}<span><b>Moyenne (${metFr(c.avg)} j)</b> : la somme des cycle times divisée par le nombre de tickets ; quelques tickets très longs la tirent vers le haut.</span></li>
    <li>${sw('met-p85')}<span><b>85 % (${c.p85} j)</b> : 85 % des tickets ont été terminés en ${c.p85} j ou moins ; seuls 15 % ont pris plus de temps. C’est la valeur à retenir pour annoncer un délai.</span></li></ul>`;
  return `<div id="met-scatter" class="met-scatter"><h4>Cycle time, ticket par ticket</h4>${legend}
    <svg class="bd-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
      ${ticks.map(t => `<line class="bd-grid" x1="${L}" x2="${W - R}" y1="${n1(y(t))}" y2="${n1(y(t))}"/><text class="bd-t" x="${L - 6}" y="${n1(y(t) + 4)}" text-anchor="end">${t}</text>`).join('')}
      <line class="met-line met-avg" x1="${L}" x2="${W - R}" y1="${n1(y(c.avg))}" y2="${n1(y(c.avg))}"/><text class="bd-t" x="${W - R}" y="${n1(y(c.avg) + 13)}" text-anchor="end">moyenne ${metFr(c.avg)} j</text>
      <line class="met-line met-p85" x1="${L}" x2="${W - R}" y1="${n1(y(c.p85))}" y2="${n1(y(c.p85))}"/><text class="bd-t" x="${W - R}" y="${n1(y(c.p85) - 4)}" text-anchor="end">85 % : ${c.p85} j</text>
      ${dots}
      <text class="bd-t" x="${L}" y="${H - 6}">${esc(frDate(from))}</text><text class="bd-t" x="${W - R}" y="${H - 6}" text-anchor="end">aujourd’hui</text></svg>
    <details class="bd-details"><summary>Valeurs ticket par ticket</summary><table class="bd-table"><caption class="muted">Jours ouvrés entre le début du travail et la fin, ${esc(plural(c.pts.length, 'ticket'))} terminés ces ${win} derniers jours</caption>
      <thead><tr><th scope="col">Ticket</th><th scope="col">Terminé le</th><th scope="col">Cycle time (j)</th></tr></thead><tbody>${rows}</tbody></table></details></div>`;
}
// Détail d'une carte, dans une fenêtre : pour le cycle time, le nuage ticket par ticket
function metDetail(id) {
  if (id === 'cycle' && metScatterHTML()) modal('Cycle time : détail', metScatterHTML(), [{ label: 'Fermer' }]);
  if (id === 'wip-age') modal('Âge du travail en cours : détail', metAgingHTML(), [{ label: 'Fermer' }]);
}
// Travail en cours ticket par ticket, du plus ancien au plus récent, comparé au 85e percentile du cycle time (jamais par personne)
function metAgingHTML() {
  const w = wipStats(), o = wipOver(w, S.settings.pilotage.win);
  const rows = w.rows.map(x => `<tr${o.ref !== null && x.age > o.ref ? ' class="met-over"' : ''}><th scope="row">${esc(x.key)} <span class="muted">${esc(x.summary)}</span></th><td>${esc(frDate(x.start))}</td><td>${x.age}</td><td>${o.ref === null ? '<span class="muted">Non comparé</span>' : x.age > o.ref ? '<b>Dépasse le 85 %</b>' : 'Dans la norme'}</td></tr>`).join('');
  return `<div id="met-aging" class="met-scatter"><h4>Travail en cours, ticket par ticket</h4>
    <p class="muted">${o.ref === null ? 'Pas assez de tickets terminés pour fixer un repère : l’âge n’est pas comparé au cycle time.' : `Repère : 85 % des tickets terminés l’ont été en ${o.ref} j ouvrés ou moins. Un ticket en cours au-delà devient prioritaire à la mêlée du jour.`}${w.unknown ? ` ${esc(plural(w.unknown, 'ticket en cours n’a pas de début lisible (historique pas encore lu) : il n’est pas listé.', 'tickets en cours n’ont pas de début lisible (historique pas encore lu) : ils ne sont pas listés.'))}` : ''}</p>
    <table class="bd-table"><caption class="muted">Jours ouvrés depuis l’entrée dans la période de travail actuelle</caption>
      <thead><tr><th scope="col">Ticket</th><th scope="col">En cours depuis le</th><th scope="col">Âge (j)</th><th scope="col">Cycle time</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
// Comptes d'états d'une liste de cartes : { bad, warn, ok, plain (mesurée sans cible), none (sans données), n }
function metCounts(cards) {
  const r = { bad: 0, warn: 0, ok: 0, plain: 0, none: 0, n: cards.length };
  cards.forEach(c => { if (!c.res) r.none++; else if (c.state) r[c.state]++; else r.plain++; });
  return r;
}
// Compteur d'états en clair : chaque état en texte (la couleur ne porte jamais seule l'information)
const metCountParts = k => [['bad', k.bad, 'hors seuil'], ['warn', k.warn, 'à surveiller'], ['ok', k.ok, 'dans la cible'], ['plain', k.plain, 'sans cible'], ['none', k.none, 'sans données']].filter(x => x[1]);
const metCountHTML = k => metCountParts(k).map(([cls, n, t]) => `<span class="met-cnt ${cls}">${n} ${t}</span>`).join(' · ') || '<span class="muted">Aucune mesure</span>';
const metCountText = k => metCountParts(k).map(([, n, t]) => `${n} ${t}`).join(' · ') || 'Aucune mesure';
// Texte court de l'onglet : le signal le plus grave d'abord
function metSegSmall(k) {
  if (k.bad) return { cls: 'bad', txt: `${k.bad} hors seuil${k.warn ? ` · ${k.warn} à surveiller` : ''}` };
  if (k.warn) return { cls: 'warn', txt: `${k.warn} à surveiller` };
  if (k.ok) return { cls: 'ok', txt: `${k.ok} dans la cible` };
  if (k.plain) return { cls: '', txt: `${k.plain} sans cible` };
  return k.none ? { cls: '', txt: `${k.none} sans données` } : { cls: '', txt: '' };
}
const metWorst = k => k.bad ? 'bad' : k.warn ? 'warn' : k.ok ? 'ok' : '';
// Mesures clés de la synthèse, par perspective (celles qui n'existent pas ou sont masquées sont simplement absentes)
const MET_KEY = { predict: ['date-gap', 'on-time'], team: ['commit-done', 'vel-stab', 'throughput'], tech: ['bugs-open', 'health'], value: ['hyp-verdicts', 'reviews'] };
// Cartes de toutes les perspectives, calculées une seule fois par affichage : { persp: [cartes] }
const metAllCards = () => Object.fromEntries(MET_PERSP.map(([k]) => [k, metCards(k)]));

// Cartes sans données : regroupées sur une ligne compacte en fin de zone (« Pourquoi ? » déplie la raison de chacune)
function metNoDataHTML(list) {
  if (!list.length) return '';
  const li = c => `<li id="met-${esc(c.id)}"><b>${esc(c.label)}</b> : Données insuffisantes. <span class="muted">${esc(c.why || metNoneTxt())}</span>
    <span class="met-li-act"><button type="button" class="link" data-act="met-set" data-id="${esc(c.id)}">Régler</button> <button type="button" class="link" data-act="met-hide" data-id="${esc(c.id)}">Masquer</button> <button type="button" class="link" data-act="met-help" data-sec="${esc(c.persp)}">Repères</button></span></li>`;
  return `<details class="met-nodata"><summary><span class="met-cnt none">${plural(list.length, 'mesure sans données', 'mesures sans données')}</span> <span class="link">Pourquoi ?</span></summary><ul>${list.map(li).join('')}</ul></details>`;
}
function metZoneHTML([persp, title], cards) {
  cards = cards || metCards(persp);
  const full = cards.filter(c => c.res || c.kind === 'manual' || MET_UI.edit === c.id), none = cards.filter(c => !full.includes(c));
  const body = cards.length ? `${full.length ? `<div class="met-grid">${full.map(metCardHTML).join('')}</div>` : ''}${metNoDataHTML(none)}` : '<p class="muted met-empty">Pas encore d’indicateur calculé dans cette zone.</p>';
  return `<section class="panel met-zone" data-persp="${persp}"><h3>${esc(title)} <span class="muted">(${cards.length})</span></h3>
    <p class="met-counts">${metCountHTML(metCounts(cards))}</p>${body}</section>`;
}
// Synthèse : une ligne par perspective (compteur d'états, mesures clés, bouton pour ouvrir son tableau de bord)
function metSynthHTML(all) {
  const row = ([persp, title]) => {
    const cards = all[persp], k = metCounts(cards), flag = cards.filter(c => c.res && (c.state === 'bad' || c.state === 'warn')).sort((a, b) => (a.state === 'bad' ? 0 : 1) - (b.state === 'bad' ? 0 : 1)),
      keys = flag.length ? flag : MET_KEY[persp].map(id => cards.find(c => c.id === id)).filter(Boolean);
    const li = c => `<li><span class="met-k-l">${esc(c.label)}</span> <span>${c.res ? `<b class="met-k-v">${esc(c.res.value)}</b>${c.state ? ` <span class="met-chip ${c.state}">${MET_STATE[c.state]}</span>` : ''}` : '<span class="muted">Données insuffisantes</span>'}</span></li>`;
    return `<div class="met-syn-row ${metWorst(k)}" data-persp="${persp}">
      <div class="met-syn-h"><h4>${esc(title)}</h4><p class="met-counts">${metCountHTML(k)}</p></div>
      <ul class="met-syn-k">${keys.length ? keys.map(li).join('') : '<li class="muted">Aucune mesure clé affichée</li>'}</ul>
      <button type="button" class="btn small" data-act="met-seg" data-seg="${persp}" aria-label="${esc('Ouvrir ' + title)}">Ouvrir</button></div>`;
  };
  return `<section class="panel met-syn" id="met-syn"><h3>Vue d’ensemble</h3><p class="muted met-syn-sub">L’état de chaque perspective d’un coup d’œil, avec en priorité ses mesures hors seuil ou à surveiller, sinon ses mesures clés. « Ouvrir » affiche toutes ses mesures.</p>${MET_PERSP.map(row).join('')}</section>`;
}
// Barre de segments (onglets) : un seul tableau de bord visible à la fois ; flèches gauche / droite, Début et Fin les parcourent
function metSegsHTML(all, cur) {
  const tab = ([id, label]) => {
    const k = id === 'syn' ? metCounts(Object.values(all).flat()) : all[id] ? metCounts(all[id]) : null, sm = k ? metSegSmall(k) : { cls: '', txt: '' };
    return `<button type="button" role="tab" id="met-seg-${id}" class="met-seg${sm.cls === 'bad' ? ' has-bad' : ''}" data-act="met-seg" data-seg="${id}" aria-selected="${id === cur}" aria-controls="met-panel" tabindex="${id === cur ? 0 : -1}"${k ? ` title="${esc(label + ' : ' + metCountText(k))}"` : ''}>
      <span class="met-seg-t">${esc(label)}</span> ${sm.txt ? `<small class="met-seg-s ${sm.cls}">${esc(sm.txt)}</small>` : ''}</button>`;
  };
  return `<div class="met-segs" role="tablist" aria-label="Tableaux de bord du Pilotage">${MET_SEGS.map(tab).join('')}</div>`;
}
document.addEventListener('keydown', e => {
  const t = e.target.closest && e.target.closest('.met-segs [role="tab"]'); if (!t || e.altKey || e.ctrlKey || e.metaKey) return;
  const ids = MET_SEGS.map(x => x[0]), i = ids.indexOf(t.dataset.seg);
  const k = { ArrowRight: ids[(i + 1) % ids.length], ArrowLeft: ids[(i + ids.length - 1) % ids.length], Home: ids[0], End: ids[ids.length - 1] }[e.key]; if (!k) return;
  e.preventDefault(); metSegSet(k, true);
});
// Fiche d'aide d'un indicateur : ce qu'il mesure, comment le lire, repères habituels, réglage conseillé de la cible et du seuil
const metHelpInd = (name, unit, what, read, refs, set) => `<h4>${name} <span class="muted">${unit}</span></h4>
  <ul class="disc-help-ul"><li><b>Mesure</b> : ${what}</li><li><b>Lecture</b> : ${read}</li><li><b>Repères habituels</b> : ${refs}</li><li><b>Cible et seuil</b> : ${set}</li></ul>`;
function metHelpSections() {
  const G1 = 'Bien démarrer', G2 = 'Les indicateurs calculés', G3 = 'Aller plus loin';
  const K = isKanban(), k = (s, kb) => K ? kb : s;   // équipe Kanban : pas de sprint, des semaines et des périodes
  return [
    ['but', 'À quoi ça sert', `<p>Pilotage réunit des mesures de <b>flux</b>, de <b>qualité</b>, de <b>prévisibilité</b> et de <b>valeur</b> pour éclairer vos décisions de Product Owner : arbitrer entre deux Epics, annoncer des dates fiables, voir si une livraison a eu l’effet voulu, justifier d’arrêter une fonctionnalité.</p>
      <p>Chaque carte porte la question à laquelle elle sert. Une mesure sans décision derrière n’a pas sa place ici.</p>`, G1],
    ['lire', 'Lire un indicateur', `<ul class="disc-help-ul"><li><b>Lead time</b> : jours ouvrés de la création d’un ticket à sa fin. <b>Cycle time</b> : du début du travail à sa fin (lu dans l’historique des statuts de Jira, en lecture seule).</li>
      <li>La <b>moyenne</b> donne le délai typique, que quelques tickets très longs tirent vers le haut ; le <b>85e percentile</b> dit « 85 % des tickets vont au moins aussi vite », plus utile pour annoncer une date.</li>
      <li><b>Données insuffisantes</b> : pas assez de tickets (5 par défaut, 3 dans un périmètre) ${k('ou de sprints, releases, fiches', 'ou de releases, fiches')} (3 par défaut) dans la fenêtre. Prism ne montre pas un chiffre qui ne tiendrait pas ; la carte dit ce qui manque quand elle le sait. Ces minimums se règlent dans la Configuration (de 2 à 20 tickets, ${k('de 2 à 10 sprints', 'de 2 à 10 releases ou fiches')}), mais sous 3 un chiffre ne veut presque rien dire.</li>
      <li>La fenêtre (30 à 365 jours), le statut de départ du cycle time, les noms de « Bug » et les minimums se règlent dans la Configuration.</li></ul>`, G1],
    ['seuils', 'Fixer une cible et un seuil', `<p>« Régler » sur une carte fixe deux valeurs. La <b>cible</b> est la valeur visée ; le <b>seuil</b> est la limite à ne pas franchir. La carte indique « Dans la cible », « À surveiller » (entre la cible et le seuil) ou « Hors seuil », en texte et en couleur. Pour un indicateur où <b>plus bas est mieux</b> (délais, bugs…), la cible est la plus petite valeur et le seuil un plafond. Pour un indicateur où <b>plus haut est mieux</b> (débit, pourcentages de réussite…), le seuil est un plancher.</p>
      <ul class="disc-help-ul"><li><b>Mesurez d’abord, réglez ensuite.</b> Laissez la carte tourner deux à trois mois ${k('(6 sprints pour les mesures par sprint)', '(8 semaines pour le débit)')} avant de fixer quoi que ce soit : un seuil posé au hasard n’apprend rien.</li>
      <li><b>Cible = ce que vous visez de façon réaliste</b>, un peu mieux que votre niveau habituel. <b>Seuil = le niveau à partir duquel vous agissez</b> (en parler en rétrospective, relancer un refinement, annoncer une fourchette).</li>
      <li>La carte compare la valeur affichée en gros (la <b>moyenne</b> pour le lead time, le cycle time et ${k('les mesures par sprint', 'le débit')}, la <b>médiane</b> pour les autres délais), pas le 85e percentile écrit dessous.</li>
      <li>Les repères de chaque fiche sont des ordres de grandeur issus de la pratique agile courante. Votre contexte (taille d’équipe, ${k('durée de sprint', 'rythme de livraison')}, nature du produit) prime : adaptez-les.</li>
      <li><b>Une mesure devenue un objectif cesse d’être une bonne mesure</b> : si le débit devient une cible à augmenter, les tickets deviennent plus petits et plus nombreux, pas plus utiles. Servez-vous des seuils pour déclencher une conversation, jamais pour juger une équipe.</li></ul>`, G1],
    ['team', 'Équipe / flux', `<p>Ces mesures décrivent comment le travail circule. Elles se lisent <b>ensemble</b> : par la loi de Little, le délai moyen est proportionnel au travail en cours divisé par le débit.</p>
      ${K ? metHelpInd('Débit par semaine', 'tickets / semaine · plus haut est mieux', `nombre moyen de Stories, bugs et tâches terminés par semaine complète (lundi à dimanche), sur les ${KB_THRU_WEEKS} dernières semaines. Un ticket compte dans la semaine de sa date de résolution dans Jira.`,
        'la tendance et la régularité comptent plus que le chiffre. C’est la base de la prévision des releases et du nombre de tickets « Prêt à tirer ».',
        'aucun « bon » chiffre absolu : il dépend de la taille de l’équipe et du découpage. Comparez avec vos propres semaines, jamais avec une autre équipe.',
        'cible = votre moyenne habituelle ; seuil = environ 70 à 80 % de cette moyenne, en dessous duquel la semaine était probablement perturbée. Ne le fixez pas comme objectif à augmenter.')
      : metHelpInd('Débit par sprint', 'tickets / sprint · plus haut est mieux', 'nombre moyen de tickets terminés par sprint sur les 6 derniers sprints clôturés, avec les points en dessous. Un ticket compte dans le sprint où il est terminé (son dernier sprint). « Régler » permet de choisir les types comptés (par exemple les sous-tâches) ; sans choix : Stories, bugs et tâches.',
        'la tendance et la régularité comptent plus que le chiffre. Un écart entre tickets et points élevé (plus de 8 points par ticket en moyenne) signale des tickets gros, à découper.',
        'aucun « bon » chiffre absolu : il dépend de la taille de l’équipe et du découpage. Comparez avec vos propres sprints, jamais avec une autre équipe.',
        'cible = votre moyenne habituelle ; seuil = environ 70 à 80 % de cette moyenne, en dessous duquel le sprint était probablement perturbé. Ne le fixez pas comme objectif à augmenter.')}
      ${K ? metHelpInd('Taille moyenne des tickets', 'points · plus bas est mieux', 'moyenne des estimations (story points) des Stories, bugs et tâches terminés dans la fenêtre, avec en dessous le 85e percentile, la médiane et la moyenne du backlog encore à faire. Seuls les tickets estimés comptent ; la carte signale ceux qui ne le sont pas.',
        'des tickets trop gros s’allongent, restent en cours longtemps et rendent le débit irrégulier. Comparez la moyenne des tickets terminés à celle du backlog « à faire » : si le backlog est plus gros, le découpage reste à faire avant de tirer ces tickets. En Kanban, l’estimation est facultative : le cycle time dit souvent mieux si les tickets sont assez petits.',
        'sur une échelle de Fibonacci, la plupart des équipes visent des tickets de 1 à 5 points. À 8 points et plus, un ticket mérite d’être questionné, à 13 points il faut le découper.',
        'cible = 5 points ; seuil = 8 points. Si vous estimez en jours, visez 1 à 3 jours. On découpe pour livrer de la valeur plus tôt, pas pour faire baisser le chiffre.')
      : metHelpInd('Taille moyenne des tickets', 'points · plus bas est mieux', 'moyenne des estimations (story points) des Stories, bugs et tâches terminés dans la fenêtre, avec en dessous le 85e percentile, la médiane et la moyenne du backlog encore à faire. Seuls les tickets estimés comptent ; la carte signale ceux qui ne le sont pas. Le nombre de tickets utilisés est celui de la fenêtre (Configuration › Pilotage).',
        'des tickets trop gros s’allongent, basculent d’un sprint à l’autre et rendent la vélocité instable. La moyenne dit si le découpage est suffisant ; le 85e percentile montre si quelques gros tickets faussent l’ensemble. Comparez la moyenne des tickets terminés à celle du backlog « à faire » : si le backlog est plus gros, le découpage reste à faire avant les prochains sprints. Elle relie aussi le débit et la vélocité : tickets par sprint × taille moyenne ≈ points par sprint.',
        'sur une échelle de Fibonacci, la plupart des équipes visent des tickets de 1 à 5 points, avec une moyenne de 2 à 5. À 8 points et plus, un ticket mérite d’être questionné, à 13 points il faut le découper. Autre repère : un ticket ne devrait pas peser plus d’environ un cinquième des points qu’une équipe termine par sprint.',
        'cible = 5 points ; seuil = 8 points. Adaptez à votre échelle : si vous estimez en jours, visez 1 à 3 jours, jamais plus d’un sprint. Une taille moyenne qui baisse n’est pas un objectif en soi : on découpe pour livrer de la valeur plus tôt, pas pour faire baisser le chiffre.')}
      ${metHelpInd('Flow time (Epics / Features)', 'jours ouvrés · plus bas est mieux', 'médiane du temps total qu’une Epic ou une Feature met à traverser le processus : du début du travail à sa clôture dans Jira (date « Résolu »). Le début est celui de son <b>premier ticket</b> (story, bug ou tâche) passé en cours, lu dans l’historique des statuts. Seules les Epics / Features terminées dans la fenêtre comptent ; le 85e percentile est écrit dessous. Jours ouvrés comme les autres délais de Prism.',
        'c’est le « Flow time » du Flow Framework, à l’échelle de la valeur livrée plutôt que du ticket : il dit combien de temps passe entre le premier travail sur une fonctionnalité et le moment où elle est terminée. Il inclut les attentes, les blocages et les tickets laissés de côté. Un flow time bien supérieur à la somme des cycle times des stories signale des Epics qui restent « ouvertes » alors que le travail est fait, ou des stories ajoutées tard : regardez aussi la clôture dans Jira (une Epic terminée par ses stories mais pas passée à « Terminé » n’est pas comptée).',
        'une Feature devrait tenir dans un incrément de programme (PI) : 8 à 12 semaines, soit 40 à 60 jours ouvrés. ' + k('Pour une équipe en sprints de 2 semaines', 'Pour une équipe qui livre en continu') + ', une Feature de 4 à 6 semaines (20 à 30 jours ouvrés) est courante ; une Epic couvre souvent plusieurs incréments. Comparez Features avec Features, Epics avec Epics.',
        'cible = environ 30 jours ouvrés pour des Features ; seuil = un incrément, environ 50 à 60 jours ouvrés. Adaptez à votre niveau (Epic ou Feature) et à votre rythme de livraison. Avec peu de clôtures par fenêtre, élargissez la fenêtre (180 ou 365 jours).')}
      ${metHelpInd('Lead time', 'jours ouvrés · plus bas est mieux', 'durée de la création d’un ticket à sa fin, en moyenne, avec le 85e percentile en dessous. Il inclut l’attente dans le backlog.',
        'un lead time long avec un cycle time court veut dire que les tickets attendent avant d’être commencés : le problème est la priorisation ou le backlog, pas l’équipe.',
        'il suit la politique de backlog : un backlog très rempli donne un lead time long sans que l’équipe ralentisse. Pour un flux sain, comparez-le au cycle time.',
        k('cible = environ 2 sprints en jours ouvrés pour une demande standard (20 jours pour des sprints de 2 semaines) ; seuil = au plus 3 à 4 sprints. À ajuster à votre backlog.', 'cible = environ 20 jours ouvrés (4 semaines) pour une demande standard ; seuil = au plus 30 à 40 jours ouvrés. À ajuster à votre backlog.'))}
      ${metHelpInd('Cycle time', 'jours ouvrés · plus bas est mieux', 'durée du début du travail à la fin, en moyenne, avec le 85e percentile en dessous. Le début est la première entrée dans un statut « en cours » (ou le statut choisi dans la Configuration).',
        'c’est la mesure du rythme réel de l’équipe. Un 85e percentile bien supérieur à la moyenne indique quelques tickets qui traînent : cliquez sur « Détail » sur la carte pour voir le nuage ticket par ticket.',
        k('une Story devrait tenir dans un sprint : un 85e percentile qui dépasse la durée du sprint (10 jours ouvrés pour 2 semaines) signale des tickets trop gros. Beaucoup d’équipes visent une moyenne de 3 à 5 jours ouvrés.', 'un 85e percentile au-delà de 10 jours ouvrés (2 semaines) signale des tickets trop gros. Beaucoup d’équipes visent une moyenne de 3 à 5 jours ouvrés.'),
        k('cible = environ la moitié d’un sprint (5 jours ouvrés pour des sprints de 2 semaines) ; seuil = la durée du sprint (10 jours). Rappel : la carte compare la moyenne, le 85e percentile est écrit dessous.', 'cible = 5 jours ouvrés ; seuil = 10 jours ouvrés. Rappel : la carte compare la moyenne, le 85e percentile est écrit dessous.'))}
      ${metHelpInd('Travail en cours', 'tickets · plus bas est mieux', 'nombre de Stories, bugs et tâches dans un statut « en cours » (y compris « En attente », « Bloqué », « Test » si Jira les classe ainsi), à l’instant de la lecture.',
        'trop de travail en cours allonge tous les délais et cache les blocages. C’est le levier le plus direct pour livrer plus vite : arrêter de commencer, finir.',
        'règle courante : pas plus de tickets en cours que de personnes dans l’équipe ; la pratique Kanban vise souvent la moitié plus un pour un travail en binôme.',
        'cible = la taille de l’équipe de développement ; seuil = environ 1,5 à 2 fois ce nombre.')}
      ${metHelpInd('Âge du travail en cours', 'jours ouvrés · plus bas est mieux', 'l’âge du ticket en cours le <b>plus ancien</b>, en jours ouvrés depuis son entrée dans sa période de travail actuelle (jamais depuis sa création). Pas de moyenne : elle cacherait le ticket bloqué parmi des tickets récents. Le sous-texte compte les tickets qui dépassent le 85e percentile du cycle time ; « Détail » les liste du plus ancien au plus récent. Un ticket sans historique lisible n’est pas compté.',
        'contrairement au cycle time, il regarde les tickets <b>pas encore finis</b> : il alerte avant la fin, pas après. Un ticket plus vieux que 85 % des tickets déjà livrés est bloqué, oublié ou trop gros.',
        'un ticket qui dépasse le 85e percentile du cycle time se traite à la mêlée du jour : le débloquer, le découper ou le finir en priorité.',
        k('cible = le cycle time habituel (85e percentile) ; seuil = la durée du sprint en jours ouvrés (10 j pour 2 semaines).', 'cible = le cycle time habituel (85e percentile) ; seuil = environ 10 jours ouvrés (2 semaines).'))}
      ${K ? metHelpInd('Stabilité du débit', '% · plus bas est mieux', `coefficient de variation du nombre de tickets terminés par semaine : l’écart type divisé par la moyenne des ${KB_THRU_WEEKS} dernières semaines. À 52 %, une semaine s’écarte en moyenne de 52 % de la moyenne.`,
        'elle dit si l’on peut s’appuyer sur le débit pour annoncer des dates. Instable, la prévision de release a une grande marge d’erreur : annoncez une fourchette.',
        'moins de 30 % : stable, on peut annoncer des dates ; de 30 à 50 % : variable, plutôt une fourchette qu’une date ; au-dessus de 50 % : instable. Une semaine compte peu de tickets, la variation y est naturellement plus forte que sur une période plus longue. Causes fréquentes : absences, tickets inégaux, gros tickets qui restent en cours, équipe qui change.',
        'cible = 30 % ; seuil = 50 %. Un débit plus stable ne veut pas dire plus de valeur : ce n’est pas un objectif.')
      : metHelpInd('Stabilité de la vélocité', '% · plus bas est mieux', 'coefficient de variation des points terminés par sprint : l’écart type divisé par la moyenne des 6 derniers sprints clôturés. À 52 %, un sprint s’écarte en moyenne de 52 % de la moyenne.',
        'elle dit si l’on peut s’appuyer sur la vélocité pour annoncer des dates. Instable, la prévision de release a une grande marge d’erreur : annoncez une fourchette.',
        'moins de 20 à 25 % : stable, on peut annoncer des dates ; de 25 à 40 % : variable, plutôt une fourchette qu’une date ; au-dessus de 40 % : instable, annoncer une date à partir de la vélocité est risqué. Causes fréquentes : sprints de durées ou de charges différentes, absences, tickets inégaux, gros tickets qui basculent d’un sprint à l’autre, équipe qui change.',
        'cible = 25 % ; seuil = 40 %. Une vélocité plus stable ne veut pas dire plus de valeur : ce n’est pas un objectif.')}
      ${K ? '' : metHelpInd('Engagé contre livré', '% · plus haut est mieux', 'part des tickets engagés au sprint planning (« Valider la séance ») qui sont terminés à la fin du sprint, en moyenne sur les 6 derniers sprints. Il faut un engagement figé et un sprint clôturé.',
        'il mesure la fiabilité de l’engagement, pas la vitesse. Les tickets ajoutés en cours de sprint n’y entrent pas.',
        'de 80 à 90 % : sain. À 100 % sprint après sprint, l’équipe s’engage probablement trop peu ; en dessous de 70 %, elle s’engage trop ou le sprint est perturbé.',
        'cible = 85 % ; seuil = 70 %.')}`, G2],
    ['tech', 'Technique / qualité', `<p>Ces mesures montrent la <b>dette de qualité</b> et la propreté du backlog. Le type « Bug » se règle dans la Configuration (motif de noms, utile si votre Jira est en français).</p>
      ${metHelpInd('Répartition du travail', '% de bugs · plus bas est mieux', 'part des bugs parmi les tickets terminés dans la fenêtre, avec la répartition par type en dessous (le total fait 100 %).',
        'une part de bugs qui monte signifie que l’équipe passe son temps à réparer plutôt qu’à construire : la dette de qualité se paie en capacité.',
        'de 10 à 20 % de correctifs est courant pour un produit en vie ; au-dessus de 30 %, la qualité est un sujet à traiter. 0 % sur longtemps est suspect : les bugs sont-ils déclarés ?',
        'cible = 15 % ; seuil = 30 %.')}
      ${metHelpInd('Bugs ouverts', 'tickets · plus bas est mieux', 'nombre de bugs non terminés, avec l’âge médian et le plus ancien en dessous.',
        'le chiffre seul dit peu ; la <b>tendance</b> et l’<b>âge</b> comptent. Un stock stable avec un bug de plusieurs mois n’a pas la même gravité qu’un stock qui grossit.',
        k('un stock qui ne dépasse pas ce que l’équipe peut corriger en un ou deux sprints est maîtrisable.', 'un stock qui ne dépasse pas ce que l’équipe peut corriger en deux à quatre semaines est maîtrisable.') + ' Un bug ouvert depuis plus de 90 jours est à corriger ou à fermer : le laisser ouvert ment sur la dette réelle.',
        k('cible = environ un sprint de correction (le nombre de bugs que vous traitez en un sprint) ; seuil = environ deux sprints.', 'cible = environ deux semaines de correction (le nombre de bugs que vous traitez en deux semaines) ; seuil = environ le double.'))}
      ${K ? metHelpInd('Bugs créés et résolus', 'tickets par période · plus bas est mieux', 'moyenne, sur les 6 dernières périodes terminées (Configuration), des bugs créés moins les bugs résolus : positif, le stock de bugs grossit.',
        'il répond à « corrige-t-on plus vite qu’il n’en arrive ? ». Il complète « Bugs ouverts » : le stock peut être stable parce que la résolution suit tout juste.',
        'un solde inférieur ou égal à 0 : le stock baisse ou se maintient. Un solde positif sur plusieurs périodes de suite est une dette qui s’installe.',
        'cible = 0 ; seuil = +1 bug par période (un peu plus si vous avez beaucoup de bugs).')
      : metHelpInd('Bugs créés et résolus', 'tickets par sprint · plus bas est mieux', 'moyenne, sur les 6 derniers sprints clôturés, des bugs créés moins les bugs résolus : positif, le stock de bugs grossit.',
        'il répond à « corrige-t-on plus vite qu’il n’en arrive ? ». Il complète « Bugs ouverts » : le stock peut être stable parce que la résolution suit tout juste.',
        'un solde inférieur ou égal à 0 : le stock baisse ou se maintient. Un solde positif sur plusieurs sprints de suite est une dette qui s’installe.',
        'cible = 0 ; seuil = +1 bug par sprint (un peu plus si vous avez beaucoup de bugs).')}
      ${metHelpInd('Santé du backlog', 'tickets à corriger · plus bas est mieux', 'nombre de tickets qui enfreignent les règles de la Configuration (par exemple sans estimation, sans description), sur le total indiqué en dessous.',
        'un backlog propre permet de planifier sans surprise. La pastille de santé du bandeau détaille lesquels corriger.',
        'visez moins de 10 % de tickets à corriger ; au-delà de 25 %, ' + k('le prochain sprint risque de démarrer avec des tickets', 'l’équipe risque de tirer des tickets') + ' pas prêts.',
        'la carte compte des tickets, pas des pourcentages : convertissez. Pour un backlog de 80 tickets, cible = 8 et seuil = 20.')}`, G2],
    ['predict', 'Prévisibilité', `<p>Ces mesures répondent à « peut-on s’engager sur une date ? » à partir des releases que vous avez <b>clôturées</b> (onglet Releases) avec une date prévue saisie. Il en faut 3 au moins.</p>
      ${metHelpInd('Écart de date des releases', 'jours ouvrés · plus bas est mieux', 'médiane, en jours ouvrés, de l’écart entre la date prévue et la date de livraison des releases clôturées, avec en dessous le 85e percentile, la dernière release et le plus grand retard. Positif : en retard ; négatif : en avance.',
        'il mesure la qualité des dates annoncées. Un écart médian proche de 0 veut dire que vos dates sont tenables ; régulièrement positif, que vos prévisions sont trop optimistes. C’est une <b>médiane</b> : un retard exceptionnel ne la fausse pas quand vous avez beaucoup de releases, mais avec 3 ou 4 releases elle peut cacher la seule en retard. Lisez alors le 85e percentile (« 85 % des releases à +N j ou moins »), la dernière release et le plus grand retard écrits dessous.',
        'jusqu’à 5 jours ouvrés (une semaine) de retard est courant ; au-delà de 10 jours, les dates annoncées ne sont pas tenables. Toujours très en avance : la marge est trop large.',
        'cible = 2 jours ouvrés ; seuil = 5 jours ouvrés.')}
      ${metHelpInd('Releases livrées à l’heure', '% · plus haut est mieux', 'part des releases clôturées livrées à la date prévue ou avant.',
        'il dit s’il est raisonnable de donner une date ferme à une partie prenante, ou s’il vaut mieux donner une période.',
        'au moins 80 % : on peut s’engager sur une date. Sous 60 % : donnez une fourchette plutôt qu’une date, et gardez une marge.',
        'cible = 80 % ; seuil = 60 %. Avec peu de releases (3, 4), chaque retard pèse 25 à 33 points : lisez-le avec prudence.')}`, G2],
    ['value', 'Fonctionnel / valeur', `<p>Ces mesures viennent de la Discovery (fiches de cadrage, hypothèses, bilans après livraison) : elles disent si l’on apprend vite et si les livraisons ont l’effet voulu. Elles ne mesurent jamais le contenu des entretiens.</p>
      ${metHelpInd('Hypothèses tranchées', 'hypothèses · plus haut est mieux', 'nombre d’hypothèses qui ont reçu un verdict (confirmée, infirmée, non concluante), avec le détail et le nombre encore à tester. Le total est cumulé, il ne baisse pas.',
        'il dit si l’on apprend avant de construire. Surveillez aussi la part d’infirmées : si presque toutes sont confirmées, les hypothèses sont peut-être trop faciles ou le biais de confirmation s’en mêle.',
        'aucune norme ; un rythme régulier compte plus que le total, par exemple au moins une hypothèse tranchée par mois. Environ un tiers d’hypothèses infirmées est un signe de Discovery honnête.',
        'comme le total est cumulé, fixez le nombre attendu sur la période que vous suivez : cible = le nombre visé à fin de trimestre ; seuil = la moitié de ce nombre.')}
      ${metHelpInd('De l’idée à la décision', 'jours ouvrés · plus bas est mieux', 'médiane, en jours ouvrés, entre la création d’une fiche et sa première décision (validée ou abandonnée).',
        'une idée qui attend trop longtemps perd son contexte. Cette mesure dit si la Discovery tranche assez vite pour rester utile.',
        k('pour une idée simple, de 10 jours ouvrés (un sprint) à 20 jours ouvrés', 'pour une idée simple, de 10 jours ouvrés (2 semaines) à 20 jours ouvrés') + ' (4 semaines) au plus ; au-delà, l’idée vieillit ou la fiche s’enlise.',
        'cible = 10 jours ouvrés ; seuil = 20 jours ouvrés.')}
      ${metHelpInd('Critères de succès atteints', '% · plus haut est mieux', 'part des critères de succès jugés « atteints » dans les bilans après livraison (les « partiels » ne comptent pas comme atteints).',
        'il dit si les livraisons ont l’effet voulu, donc si le jugement produit est bon. Il faut des bilans remplis, donc des fiches livrées depuis 14 jours ou plus.',
        'de 60 à 70 % est sain : tout atteindre à chaque fois suggère des critères trop faciles ; sous 40 %, soit l’effet est mal anticipé, soit les critères sont irréalistes.',
        'cible = 70 % ; seuil = 40 %.')}`, G2],
    ['saisis', 'Vos propres indicateurs', `<p>« + Indicateur » crée un indicateur que Prism ne peut pas calculer : adoption, usage, satisfaction (NPS, CSAT), rétention, valeur métier, incidents, disponibilité… Partez d’un modèle ou d’un indicateur libre, avec son unité, son sens (plus haut ou plus bas est mieux), sa question de décision, une cible et un seuil facultatifs.</p>
      <ul class="disc-help-ul"><li><b>Portée</b> : le produit, une Epic / Feature du backlog lu ou une release.</li>
      <li><b>Relever</b> : une date, une valeur, une note. Un relevé par jour : saisir une date déjà relevée remplace la valeur.</li>
      <li><b>Archiver</b> garde les relevés sans afficher la carte ; « Modifier » permet aussi de supprimer.</li>
      <li>La cible et le seuil suivent les mêmes règles que ci-dessus. Pour l’adoption ou l’usage, fixez-les d’après votre premier relevé plutôt que d’après le chiffre d’une autre entreprise.</li></ul>`, G3],
    ['comparer', 'Comparer deux Epics et mesurer l’impact', `<p><b>Comparer deux Epics</b> met côte à côte le WSJF prévu, l’avancement, les délais du périmètre (3 tickets terminés au moins) et les indicateurs rattachés. Aucun classement automatique : vous décidez.</p>
      <p><b>Impact des Epics livrées</b> : le tableau « Epics livrées » (en bas de l’onglet) met le WSJF prévu d’une Epic face à l’effet constaté après sa livraison : le pari était-il bon ? Pour le remplir, il faut désigner un <b>indicateur d’impact</b> par Epic :</p>
      <ol class="disc-help-ul"><li>Cliquez sur « + Indicateur » (ou sur « Modifier » sur la carte d’un indicateur existant).</li>
      <li>Dans « Portée », choisissez « Une Epic ou une Feature », puis l’Epic dans la liste qui apparaît.</li>
      <li>Cochez la case « Indicateur d’impact de cette Epic » (elle n’apparaît que pour cette portée) et enregistrez.</li>
      <li>Saisissez des relevés avec « Relever » sur la carte, avant et après la livraison. Donnez une cible ou un seuil à l’indicateur pour que le tableau affiche un état (dans la cible, à surveiller, hors seuil).</li></ol>
      <p>Un seul indicateur d’impact par Epic (en cocher un second retire le premier). L’Epic apparaît dans le tableau une fois terminée dans le backlog lu. Exemple : l’indicateur « Taux d’adoption du paiement fractionné », en %, plus haut est mieux, cible 20 %, seuil 10 %, rattaché à l’Epic « Paiement fractionné ».</p>`, G3],
    ['equipe', 'Équipe : mesures collectives', `<p>Ces mesures décrivent le <b>système</b> de l’équipe, jamais ses <b>personnes</b>. Prism ne lit ni l’assigné ni l’auteur d’un changement de statut. Ne comparez pas des personnes avec ces chiffres, et ne transformez pas la vélocité ou le débit en objectifs à atteindre : ils servent à prévoir et à améliorer.</p>
      <p>Rien n’est écrit dans Jira, rien n’est envoyé à l’IA.</p>`, G3],
  ];
}
const MET_HELP_BTN = '<button class="btn disc-help-btn" data-act="met-help" title="À quoi servent ces mesures et comment les lire">Comment ça marche ?</button>';
function metHelp(start) { helpModal('met-help', 'Pilotage : comment ça marche', metHelpSections(), start, [{ label: 'Fermer' }]); }
function viewPilotage() {
  const head = pageHead({ title: 'Pilotage', actions: '<button class="btn small primary" data-act="met-new">+ Indicateur</button>', help: MET_HELP_BTN, sub: 'Où en est le produit ? Flux, qualité, prévisibilité et valeur, avec la décision que chaque mesure éclaire. Mesures collectives, jamais par personne.' });
  const seg = metSeg(), all = metAllCards(), hidden = seg === 'tools' ? [] : metCalcOn().filter(m => metSetting(m.id).hidden && (seg === 'syn' || m.persp === seg));
  const note = Object.keys(S.issues).length ? '' : '<p class="muted met-note">Backlog Jira pas encore lu : les mesures de flux se calculeront après la première lecture (Configuration).</p>';
  const back = hidden.length ? `<p class="muted met-hidden">${plural(hidden.length, 'carte masquée', 'cartes masquées')} : ${hidden.map(m => `<button type="button" class="link" data-act="met-unhide" data-id="${esc(m.id)}">Rétablir « ${esc(m.label)} »</button>`).join(' · ')}</p>` : '';
  const panel = seg === 'syn' ? metSynthHTML(all) : seg === 'tools' ? metCompareHTML() + metImpactHTML() + metJournalHTML() : metZoneHTML(MET_PERSP.find(x => x[0] === seg), all[seg]);
  return `${head}<div id="pilot">${metSegsHTML(all, seg)}${note}
    <div id="met-panel" role="tabpanel" aria-labelledby="met-seg-${seg}" tabindex="0">${back}${panel}${seg === 'tools' ? '' : metArchivedHTML(seg === 'syn' ? '' : seg)}</div></div>`;
}
/* Actions (appelées par ACT, app.js) */
function metSet(id, patch) { S.metrics.calc[id] = { ...metSetting(id), ...patch }; save(); render(); }
function metEdit(id) { MET_UI.edit = id; render(); const t = $('#met-t-' + id); if (t) t.focus(); }
function metSave(id) {
  const m = MET_CALC.find(x => x.id === id); if (!m) return;
  const read = k => { const v = String($('#met-' + k + '-' + id).value).trim().replace(',', '.'); return v === '' ? null : num(v); };
  const raw = k => String($('#met-' + k + '-' + id).value).trim();
  const t = read('t'), h = read('h');
  if ((raw('t') && t === null) || (raw('h') && h === null)) return toast('Saisissez un nombre (ex. 5 ou 4,5)', 'err');
  if (t !== null && h !== null && (m.dir === 'down' ? t > h : t < h)) return toast(m.dir === 'down' ? 'La cible doit être meilleure que le seuil : elle ne peut pas dépasser le plafond.' : 'La cible doit être meilleure que le seuil : elle ne peut pas être sous le plancher.', 'err');
  const patch = { target: t, threshold: h };
  if (m.typed) patch.types = $$(`#met-types-${id} [data-mtype]:checked`).map(x => x.dataset.mtype).slice(0, 20);
  MET_UI.edit = null; metSet(id, patch);
}

/* ---------------- Réglages du pilotage (onglet Réglages) ---------------- */
// Statuts proposés comme début du travail : ceux des tickets lus et de leur historique, plus ceux déjà choisis
function pilStatuses() {
  const set = new Set(S.settings.pilotage.startStatuses);
  Object.values(S.issues).forEach(i => { if (i.subtask || (i.level || 0) !== 0) return; if (i.status) set.add(i.status); (Array.isArray(i.hist) ? i.hist : []).forEach(h => h[2] && set.add(h[2])); });
  return [...set].sort((a, b) => a.localeCompare(b, 'fr'));
}
const pilOpts = (a, b, cur) => Array.from({ length: b - a + 1 }, (_, k) => a + k).map(n => `<option value="${n}"${n === cur ? ' selected' : ''}>${n}</option>`).join('');
function pilotSettingsHTML() {
  const c = S.settings.pilotage, wins = [...new Set([30, 60, 90, 180, 365, c.win])].sort((a, b) => a - b), names = pilStatuses();
  return `<section class="panel" id="pilot-settings">
    <h2>Pilotage</h2>
    <p class="sub">Réglages de l’onglet Pilotage : fenêtre des mesures de flux, minimums d’affichage, types « Bug » et début du travail pour le cycle time.</p>
    <div class="grid3">
      <div><label class="f" for="pil-win">Fenêtre des indicateurs de flux</label>
        <select id="pil-win" class="f-input" data-pil="win">${wins.map(w => `<option value="${w}"${w === c.win ? ' selected' : ''}>${w} derniers jours</option>`).join('')}</select></div>
      <div><label class="f" for="pil-bug">Types « Bug » (noms séparés par |)</label>
        <input type="text" id="pil-bug" class="f-input" data-pil="bugRe" value="${esc(c.bugRe)}"><p class="muted">Utile si votre Jira est en français : bug|anomalie|défaut|incident.</p></div>
      <div><label class="f" for="pil-mt">Minimum de tickets pour afficher une mesure</label>
        <select id="pil-mt" class="f-input" data-pil="minTickets">${pilOpts(2, 20, c.minTickets)}</select><p class="muted">Lead time, cycle time, répartition du travail. Par défaut 5 ; en dessous de 3, la moyenne et le 85e percentile pèsent très peu.</p></div>
      <div><label class="f" for="pil-ms">${isKanban() ? 'Minimum de releases ou de fiches' : 'Minimum de sprints, releases ou fiches'}</label>
        <select id="pil-ms" class="f-input" data-pil="minSmall">${pilOpts(2, 10, c.minSmall)}</select><p class="muted">${isKanban() ? 'Écart de date, Discovery, âge du travail en cours' : 'Débit, engagé contre livré, écart de date, Discovery, âge du travail en cours'}. Par défaut 3.</p></div>
      <div><fieldset class="pil-fs"><legend class="f">Statuts de départ du cycle time (facultatif)</legend>
        ${names.length ? names.map(n => `<label class="chk"><input type="checkbox" data-pilst="${esc(n)}"${c.startStatuses.includes(n) ? ' checked' : ''}> ${esc(n)}</label>`).join('') : '<p class="muted">Les statuts apparaissent après la lecture de Jira.</p>'}
        <p class="muted">Sans choix, le travail commence à la première entrée d’un statut « en cours » dans Jira.</p></fieldset></div>
    </div></section>`;
}
function pilChange(el) {
  const d = el.dataset, cur = S.settings.pilotage;
  if (d.pil === 'win') S.settings.pilotage = pilotClean({ ...cur, win: +el.value });
  else if (d.pil === 'minTickets' || d.pil === 'minSmall') S.settings.pilotage = pilotClean({ ...cur, [d.pil]: +el.value });
  else if (d.pil === 'bugRe') {
    try { new RegExp(el.value, 'i'); } catch { toast('Motif invalide : saisissez des noms séparés par |, par exemple bug|anomalie', 'err'); render(); return; }
    S.settings.pilotage = pilotClean({ ...cur, bugRe: el.value });
  } else if (d.pilst !== undefined) {
    const set = new Set(cur.startStatuses); if (el.checked) set.add(d.pilst); else set.delete(d.pilst);
    S.settings.pilotage = pilotClean({ ...cur, startStatuses: [...set] });
  }
  save(); render();
}
