/* Prism — Fil rouge d'un objectif (segment « Fil rouge » du Plan d'exploration, menu Discovery).
   Lecture seule : la chaîne objectif → problèmes → idées → tests → fiche → ticket Jira → découpage → release → bilan → impact
   est recalculée à chaque affichage à partir des données existantes. Rien n'est stocké (seul le segment affiché est mémorisé dans
   le localStorage `opo-opp-view`, jamais dans S), rien n'est envoyé à Jira ni à l'IA. Jamais de propos d'entretien ni de nom de personne :
   les entretiens ne sont que comptés. Un chaînon manquant est dit sobrement, sans bloquer. */
'use strict';

const FR_VIEW = 'opo-opp-view';
OPP_UI.view = undefined; OPP_UI.frfocus = null; OPP_UI.vfocus = null;
function oppViewGet() {
  if (OPP_UI.view === undefined) { try { OPP_UI.view = localStorage.getItem(FR_VIEW) === 'thread' ? 'thread' : 'tree'; } catch { OPP_UI.view = 'tree'; } }
  return OPP_UI.view;
}
function oppViewStore(v) { OPP_UI.view = v === 'thread' ? 'thread' : 'tree'; try { localStorage.setItem(FR_VIEW, OPP_UI.view); } catch { /* segment non mémorisé */ } }
function oppViewSet(v) {
  oppViewStore(v);
  OPP_UI.edit = null; OPP_UI.menu = null; OPP_UI.move = false; OPP_UI.test = null; OPP_UI.attn = false; OPP_UI.pfocus = null; OPP_UI.vfocus = OPP_UI.view;
  render();
}
const frSegHTML = () => {
  const v = oppViewGet(), b = (k, l) => `<button type="button" class="btn small fr-segb${v === k ? ' on' : ''}" data-act="opp-view" data-v="${k}" data-vseg="${k}" aria-pressed="${v === k}">${l}</button>`;
  return `<div class="fr-seg" role="group" aria-label="Affichage du plan d’exploration">${b('tree', 'Plan')}${b('thread', 'Fil rouge')}</div>`;
};

// Une story retenue : sa clé Jira si un ticket enfant de la Feature porte le même titre (rien n'est deviné autrement)
function frStory(x, featureKey) {
  const title = String(x.title || '').trim() || 'Sans titre', n = ivNorm(title), kids = (children()[featureKey] || []).filter(c => ivNorm(c.summary) === n);
  return { title, key: kids.length === 1 ? kids[0].key : '' };
}
// Étapes qui suivent un test, lues sur la fiche : { note, steps: [{ k (étiquette), html, miss (chaînon manquant) }] }
function frSteps(f, ctx) {
  const st = oppTestState(f);
  if (f.status === 'drop') return { note: 'Fiche abandonnée : on garde ce qu’on a appris, pas de suite.', steps: [] };
  const raw = discKey(f), i = raw && iss(raw), valid = f.status === 'valid', bad = discKeyBad(f) && discKeyNorm(f.jiraKey).slice(0, 40);
  if (st.cls !== 'done' && !valid && !raw) return { note: 'Pas encore de suite : le test n’a pas de verdict.', steps: [] };
  const steps = [], link = (act, attrs, txt, tip) => `<button type="button" class="fr-link" data-act="${act}" ${attrs} title="${esc(tip)}">${txt}</button>`;
  steps.push({ k: 'Fiche', miss: !valid, html: link('fr-fiche', `data-id="${esc(f.id)}"`, valid ? 'Validée' : 'Pas encore validée', `Ouvrir la fiche « ${oppTitle(f)} »`) });
  if (!raw) steps.push({ k: 'Ticket Jira', miss: true, html: bad ? `clé « ${esc(bad)} » à corriger : ce n’est pas une clé Jira` : 'pas de ticket Jira' });
  else if (!i) steps.push({ k: 'Ticket Jira', miss: false, html: `${esc(raw)} <span class="muted">(absent du backlog lu)</span>` });
  else steps.push({ k: 'Ticket Jira', miss: false, html: `${link('fr-issue', `data-key="${esc(i.key)}"`, `${esc(i.key)} · ${esc(short(i.summary, 70))}`, `Ouvrir le ticket ${i.key}`)} <span class="muted">${esc(i.type || '')}${relItemDone(i) ? ', livré' : i.status ? ', ' + esc(i.status) : ''}</span>` });
  const c = discClosedFor(f), kept = c && Array.isArray(c.stories) ? c.stories.filter(x => x && x.reviewStatus === 'accepted') : [], na = kept.length;
  steps.push(c ? { sub: kept.map(x => frStory(x, c.featureKey)),  k: 'Découpage', miss: false, html: link('fr-go', 'data-tab="invest"', `Terminé le ${esc(frDate(c.at))}`, 'Ouvrir le découpage INVEST') + ` <span class="muted">${esc(plural(na, 'User Story retenue', 'User Stories retenues'))}</span>` }
    : { k: 'Découpage', miss: true, html: 'pas de découpage terminé' });
  if (!raw) return { note: '', steps };
  if (i) {
    const r = relModel().of.get(i.key), rel = r && relById(r.id);
    steps.push(rel ? { k: 'Release', miss: false, html: link('fr-go', 'data-tab="releases"', `« ${esc(rel.name)} »`, 'Ouvrir l’onglet Releases') + ` <span class="muted">${relClosed(rel) ? `livrée le ${esc(frDate(rel.delivered))}` : isDate(rel.date) ? `prévue le ${esc(frDate(rel.date))}` : 'sans date'}${r.by.key !== i.key ? `, via ${esc(r.by.key)}` : ''}</span>` }
      : { k: 'Release', miss: true, html: 'pas de release' });
  }
  const crits = discLines(f.success);
  if (discMeasure(f)) steps.push({ k: 'Bilan', miss: false, html: link('fr-bilan', `data-id="${esc(f.id)}"`, crits.length ? esc(discRevSum(f, crits)) : 'aucun critère de succès écrit', 'Ouvrir le bilan de la fiche') });
  else steps.push({ k: 'Bilan', miss: true, html: i && !relItemDone(i) ? 'pas de bilan : le ticket n’est pas encore livré' : 'pas de bilan' });
  if (i && relItemDone(i)) {
    const row = ctx.impact().rows.find(x => x.i.key === i.key);
    steps.push(row && row.card ? { k: 'Impact', miss: false, html: link('fr-go', 'data-tab="pilot"', `${esc(row.imp.name)} : ${esc(row.card.res.value)}`, 'Ouvrir Pilotage') + ` <span class="muted">${esc(row.read.txt)}</span>` }
      : { k: 'Impact', miss: true, html: row && row.imp ? 'pas de relevé de l’indicateur d’impact' : 'pas d’indicateur d’impact' });
  }
  return { note: '', steps };
}
// Modèle du plan affiché : chiffres de la synthèse et lignes, sans rien stocker
function frModel(plan) {
  let imp = null; const ctx = { impact: () => imp || (imp = metImpactModel()) };
  const kids = (p, kind) => oppSibIn(plan.nodes, p, kind);
  const test = f => { const st = oppTestState(f), ch = frSteps(f, ctx); return { f, st, note: ch.note, steps: ch.steps }; };
  const idea = n => ({ n, tests: oppFiches(n).map(test) });
  const prob = n => ({ n, itw: oppItws(n).length, subs: n.parent ? [] : kids(n.id, 'opp').map(prob), ideas: kids(n.id, 'idea').map(idea) });
  const tops = kids(null, 'opp').map(prob), free = kids(null, 'idea').map(idea);
  const ideas = []; const walk = p => { p.ideas.forEach(x => ideas.push(x)); p.subs.forEach(walk); }; tops.forEach(walk); free.forEach(x => ideas.push(x));
  const tests = ideas.flatMap(x => x.tests), probs = plan.nodes.filter(n => n.kind === 'opp').length;
  const keys = new Set(); tests.forEach(t => { const k = discKey(t.f); if (k && iss(k)) keys.add(k); });
  return { plan, tops, free, probs, ideas: ideas.length, tests, learned: tests.filter(t => t.st.cls === 'done').length, keys: keys.size, shipped: [...keys].filter(k => relItemDone(iss(k))).length,
    bilans: tests.filter(t => discMeasure(t.f) && discRevDone(t.f)).length, noTest: ideas.filter(x => !x.tests.length).length };
}
function frSum(m) {
  const a = [plural(m.probs, 'problème'), plural(m.ideas, 'idée'), plural(m.tests.length, 'test'), `${m.learned} appris`];
  const b = [plural(m.keys, 'ticket Jira lié', 'tickets Jira liés'), plural(m.shipped, 'livré'), plural(m.bilans, 'bilan fait', 'bilans faits')];
  const nv = m.tests.length - m.learned;
  return { a: a.join(' · '), b: b.join(' · '), gaps: [m.noTest && `${plural(m.noTest, 'idée')} sans test`, nv && `${plural(nv, 'test')} sans verdict`].filter(Boolean) };
}
function frTestHTML(t) {
  const title = oppTitle(t.f), id = esc(t.f.id);
  const chain = t.steps.length ? `<ul class="fr-chain" aria-label="${esc('Suite de ' + title)}">${t.steps.map(s => `<li class="fr-step${s.miss ? ' miss' : ''}"><span class="fr-k">${esc(s.k)}</span><span class="fr-v">${s.html}${s.sub && s.sub.length ? `<ul class="fr-stories" aria-label="User Stories retenues">${s.sub.map(x => `<li>${x.key ? `<button type="button" class="fr-link" data-act="fr-issue" data-key="${esc(x.key)}" title="${esc('Ouvrir le ticket ' + x.key)}">${esc(x.key)}</button> · ` : ''}${esc(short(x.title, 110))}</li>`).join('')}</ul>` : ''}</span></li>`).join('')}</ul>` : `<p class="fr-note muted">${esc(t.note)}</p>`;
  return `<li class="fr-li fr-test" data-fr-id="${id}" tabindex="-1" aria-label="${esc('Test : ' + title + ', ' + t.st.text)}"><div class="fr-row"><span class="opp-badge b-test">Test</span>
    <button type="button" class="fr-link fr-title" data-act="fr-fiche" data-id="${id}" title="Ouvrir la fiche « ${esc(title)} »">${esc(title)}</button>${oppPills(t.st)}</div>${chain}</li>`;
}
function frIdeaHTML(x) {
  const id = esc(x.n.id);
  return `<li class="fr-li fr-idea" data-fr-id="${id}" tabindex="-1" aria-label="${esc('Idée : ' + x.n.text)}"><div class="fr-row"><span class="opp-badge b-idea">Idée</span><button type="button" class="fr-link fr-title" data-act="fr-tree" data-id="${id}" title="Voir dans le plan">${esc(x.n.text)}</button></div>
    ${x.tests.length ? `<ul class="fr-sub">${x.tests.map(frTestHTML).join('')}</ul>` : '<p class="fr-note muted fr-miss">Pas encore de test.</p>'}</li>`;
}
function frProbHTML(p) {
  const id = esc(p.n.id), sub = !!p.n.parent;
  return `<li class="fr-li fr-prob" data-fr-id="${id}" tabindex="-1" aria-label="${esc((sub ? 'Sous-problème : ' : 'Problème : ') + p.n.text)}"><div class="fr-row"><span class="opp-badge ${sub ? 'b-sub' : 'b-opp'}">${sub ? 'Sous-problème' : 'Problème'}</span>
    <button type="button" class="fr-link fr-title" data-act="fr-tree" data-id="${id}" title="Voir dans le plan">${esc(p.n.text)}</button>
    <span class="muted fr-n">${p.itw ? esc(plural(p.itw, 'entretien')) : 'aucun entretien'}</span></div>
    ${p.ideas.length || p.subs.length ? `<ul class="fr-sub">${p.subs.map(frProbHTML).join('')}${p.ideas.map(frIdeaHTML).join('')}</ul>` : '<p class="fr-note muted fr-miss">Pas encore d’idée.</p>'}</li>`;
}
function frMetricHTML(plan) {
  const m = plan.outcome.metric, c = oppMetCard(m);
  if (c) return `<div class="fr-metric"><span class="opp-meta-l">Indicateur suivi</span>${oppMetCardHTML(c)}<button type="button" class="fr-link" data-act="fr-go" data-tab="pilot" title="Ouvrir Pilotage">Voir dans Pilotage</button></div>`;
  if (m) return `<p class="fr-note muted fr-miss">${ico('warn')} Indicateur introuvable : supprimé ou archivé dans Pilotage (il reste lié).</p>`;
  return '<p class="fr-note muted fr-miss">Aucun indicateur de Pilotage suivi. <button type="button" class="fr-link" data-act="opp-view" data-v="tree">Le choisir dans le plan</button></p>';
}
function frHTML(pa = '') {
  const plan = oppPlan(), m = frModel(plan), s = frSum(m);
  const summary = `<div class="fr-sum" role="group" aria-label="Synthèse"><p>${esc(s.a)}</p><p>${esc(s.b)}</p>${s.gaps.length ? `<p class="muted">${esc(s.gaps.join(' · '))}</p>` : ''}</div>`;
  const body = m.tops.length || m.free.length
    ? `<ul class="fr-sub fr-root">${m.tops.map(frProbHTML).join('')}${m.free.length ? `<li class="fr-li"><div class="fr-row"><span class="opp-orph">Idées sans problème</span></div><ul class="fr-sub">${m.free.map(frIdeaHTML).join('')}</ul></li>` : ''}</ul>`
    : '<p class="fr-note muted fr-miss">Aucun problème pour l’instant : ajoutez-en dans le plan.</p>';
  return `<section class="panel fr-panel"${pa} aria-label="Fil rouge de l’objectif"><p class="muted fr-intro">Pourquoi ce travail existe-t-il, et a-t-il servi ? Chaque ligne va de l’objectif à la mesure après livraison ; ce qui manque est dit simplement, rien ne bloque.</p>
    <div class="fr-goal"><span class="opp-badge b-goal">Objectif</span><span class="fr-title-goal">${esc(plan.outcome.text)}</span></div>${frMetricHTML(plan)}${summary}${body}</section>`;
}
// Depuis une fiche : ouvre le fil rouge du plan de son idée, sur son test
function frShow(fid) {
  const n = oppIdeaOfFiche(fid); if (!n) return;
  const pl = oppPlanOfNode(n.id); if (pl && pl !== oppPlan()) { oppPlanStore(pl.id); OPP_UI.edit = null; OPP_UI.attn = false; }
  oppViewStore('thread'); OPP_UI.frfocus = fid; go('opportunities');
}
// Du fil rouge vers le plan, sur le problème ou l'idée cliqué
function frTree(id) {
  const n = oppOf(id); if (!n) return;
  for (let q = n; q; q = q.parent ? oppOf(q.parent) : null) oppFoldSet(q.id, true);
  oppViewStore('tree'); OPP_UI.focus = id; OPP_UI.cur = id; render();
}
function frBind(v) {
  const fid = OPP_UI.frfocus, vf = OPP_UI.vfocus; OPP_UI.frfocus = null; OPP_UI.vfocus = null;
  const el = fid ? $(`[data-fr-id="${CSS.escape(fid)}"]`, v) : vf ? $(`[data-vseg="${vf}"]`, v) : null;
  if (el) { el.focus(); el.scrollIntoView({ block: 'nearest' }); }
}
