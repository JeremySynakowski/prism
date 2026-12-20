/* Prism — Stockage local (IndexedDB), état de l’outil, sauvegarde et restauration. */
'use strict';

/* =====================================================================
   Stockage local (IndexedDB)
   ===================================================================== */
// « outil-po » : identifiant d'origine de l'outil, conservé pour la base et les sauvegardes
// (le changer ferait perdre les données saisies et refuser les anciennes sauvegardes).
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('outil-po', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('state'); r.result.createObjectStore('files'); };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = this.db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error);
    });
  },
  get(store, k) { return this.tx(store, 'readonly', st => st.get(k)); },
  put(store, k, v) { return this.tx(store, 'readwrite', st => st.put(v, k)); },
  putMany(store, entries) { return this.tx(store, 'readwrite', st => { entries.forEach(([k, v]) => st.put(v, k)); }); },
  del(store, k) { return this.tx(store, 'readwrite', st => st.delete(k)); },
  keys(store) { return this.tx(store, 'readonly', st => st.getAllKeys()); },
  clear(store) { return this.tx(store, 'readwrite', st => st.clear()); },
};

/*  S.issues : copie des tickets Jira (lecture seule, remplacée à chaque synchro)
    S.order  : clés dans l'ordre du backlog Jira (rank)
    S.local  : vos données par clé Jira (WSJF, dates, tranche, objectif, dépendances, notes)
    S.sprintVel : points terminés par nom de sprint clos, lus dans les sprints Jira (sprintVelocities, jira.js), repris par fcHistory ; absent avant la 1re lecture
    S.boardSprints : sprints à venir et en cours du board Scrum, { id, name, state, start, end, goal } (boardSprints, jira.js), fusionnés par sprintIndex ; absent avant la 1re lecture
    S.changes : changements constatés par la dernière synchro (S.lastJql : requête de cette synchro)
    S.slices : releases (tranches de la story map), dans l'ordre : { id, name, date, delivered } (date prévue saisie, sinon celle de la
               version Jira du même nom ; delivered : date de livraison saisie par le PO, release clôturée, vide si ouverte) ; Epic / Feature rattachée : S.local[clé].release = id (et .releaseAt = date du rattachement, pour le burnup) ; sa date prévue est sa « Date d'échéance » Jira (prevision.js)
    S.milestones : jalons de la roadmap (ceux du même nom qu'une release sont repris par relLoad comme date de la release)
    S.smSteps : étapes de story map propres à Prism, par activité (étape d'une story : S.local[clé].step)
    S.discovery : fiches de cadrage de l'onglet Discovery (avant Jira)
    S.refinement : séances de refinement (ordre du jour par clé Jira) et Example Mapping par clé de Story (refinement.js)
    S.interviews : synthèses d'entretien sous pseudonyme, rattachées aux fiches de cadrage (entretiens.js)
    S.opp : plans d'exploration { plans: [{ id, outcome: { text, metric }, nodes: [{ id, kind: 'opp' | 'idea', parent, text, interviews, fiches, order, created }] }] } (opportunites.js ; ancienne forme { outcome, nodes } reprise comme premier plan) ; forme contrôlée par oppClean
    S.invClosed : découpages INVEST terminés et figés, historisés par Feature (invest-termine.js) ; forme contrôlée par ivcClean
    S.scrum : événements de sprint menés par le PO ; plans : préparation du sprint planning par nom de sprint (planning.js) ;
              reviews : sprint review par nom de sprint (review.js)
    S.todo : liste « À faire » de l'Accueil, personnelle (afaire.js) ; forme contrôlée par todoClean
    S.home : disposition de l'Accueil, { layout: [{ id, x, y, w, h }] | null } (grille de 12 colonnes ; null : disposition par défaut) ; forme contrôlée par homeClean (accueil.js)
    Enregistrement : les tickets Jira (volumineux, modifiés seulement par une synchro) sont
    rangés sous la clé « jira », le reste sous « main » : une note WSJF ne réécrit pas le backlog. */
let S;
let jiraDirty = true;
function emptyState() {
  return { version: 2, issues: {}, order: [], local: {}, milestones: [], slices: DEFAULT_SLICES(), smSteps: {}, docs: [], analyses: {}, discovery: [], refinement: { sessions: [], maps: {} }, interviews: [], opp: { plans: [{ id: 'p1', outcome: { text: '', metric: '' }, nodes: [] }] }, invClosed: [], scrum: { plans: [], reviews: [] }, metrics: { items: [], decisions: [], calc: {} }, todo: { items: [], auto: {} }, home: { layout: null }, jmode: { mode: 'scrum', from: '', at: 0 }, settings: clone(DEFAULT_SETTINGS), lastSync: null, lastJql: '', changes: null, relMigrated: true };
}
function deepMerge(base, over) {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return over === undefined ? base : over;
  const out = Array.isArray(base) ? base.slice() : { ...base };
  Object.keys(over).forEach(k => { out[k] = (base && typeof base[k] === 'object' && base[k] !== null && !Array.isArray(base[k])) ? deepMerge(base[k], over[k]) : over[k]; });
  return out;
}
function loadState(st, quiet = false) {   // quiet : état d'une autre équipe lu pour son résumé (equipes.js), sans message
  S = emptyState(); jiraDirty = true;
  if (!st) return;
  if (st.version === 2) {
    Object.assign(S, st);
    const bad = { n: 0 };   // entrées abîmées écartées (fiches Discovery, hypothèses, décisions, entretiens)
    S.discovery = discLoadClean(S.discovery, bad);   // discovery.js
    S.refinement = refClean(S.refinement);
    S.interviews = itwClean(S.interviews, bad);
    if (bad.n && !quiet) toast(`${plural(bad.n, 'élément abîmé', 'éléments abîmés')} écarté${sx(bad.n)} au chargement des fiches Discovery et des entretiens`);
    S.opp = oppClean(S.opp);
    S.invClosed = ivcClean(S.invClosed);
    S.scrum = scrumClean(S.scrum);
    S.metrics = metClean(S.metrics);
    S.todo = todoClean(S.todo);
    S.home = homeClean(S.home);
    if (!S.smSteps || typeof S.smSteps !== 'object' || Array.isArray(S.smSteps)) S.smSteps = {};
    S.settings = deepMerge(clone(DEFAULT_SETTINGS), st.settings || {});
    S.settings.prep = prepClean(S.settings.prep);
    S.settings.pilotage = pilotClean(S.settings.pilotage);
    S.settings.kanban = kbLoad(S.settings.kanban);   // périodes d'une équipe Kanban (kanban.js), après S.scrum
    S.jmode = jmodeClean(st.jmode);   // mode lu dans Jira (kanban.js)
    S.settings.forecast = fcClean(S.settings.forecast);   // vélocité moyenne saisie ; reprend l'ancienne fourchette basse / haute (prevision.js)
    S.relMigrated = st.relMigrated === true;
    relLoad();   // releases : forme contrôlée, reprise des anciens jalons et dates (prevision.js)
    return;
  }
  // Migration depuis la première version de l'outil
  (st.items || []).forEach(i => {
    if (!i.key) return;
    S.local[i.key] = { bv: i.bv, tc: i.tc, rr: i.rr, js: i.js, objective: i.objective || '', horizon: i.horizon ?? null };
  });
  const keyOf = id => ((st.items || []).find(i => i.id === id) || {}).key || null;
  S.docs = (st.docs || []).map(d => ({ id: d.id, name: d.name, kind: d.kind, size: d.size, added: d.added, key: keyOf(d.itemId) }));
  const oj = (st.settings && st.settings.jira) || {};
  S.settings.jira = deepMerge(S.settings.jira, { site: oj.site || '', email: oj.email || '', project: oj.project || '',
    fields: { bv: (oj.fields || {}).bv || '', tc: (oj.fields || {}).tc || '', rr: (oj.fields || {}).rr || '', js: (oj.fields || {}).js || '' } });
  if (st.settings && st.settings.roadmap) S.settings.roadmap.columns = st.settings.roadmap.columns || S.settings.roadmap.columns;
}
// Séances de refinement : forme contrôlée (état ancien sans cette clé, fichier de synchro ou sauvegarde abîmés)
function refClean(r) {
  const o = v => v && typeof v === 'object' && !Array.isArray(v);
  return { sessions: o(r) && Array.isArray(r.sessions) ? r.sessions.filter(o) : [], maps: o(r) && o(r.maps) ? r.maps : {} };
}
// Découpages INVEST terminés : forme contrôlée (état ancien sans cette clé, fichier de synchro ou sauvegarde abîmés).
// [{ id, featureKey, ficheId (fiche Discovery ou ''), title, at (ISO), stories (instantané), rejectedByQuality, requirements, coverage: [{ n, text, by: [ids d'US] }], reopenedAt (ISO ou '') }]
function ivcClean(v) {
  const o = x => x && typeof x === 'object' && !Array.isArray(x), s = (x, n) => typeof x === 'string' ? x.slice(0, n) : '', seen = new Set();
  return (Array.isArray(v) ? v : []).filter(x => o(x) && typeof x.id === 'string' && x.id && typeof x.featureKey === 'string' && x.featureKey && !seen.has(x.id) && seen.add(x.id)).slice(0, 500).map(x => ({
    id: x.id, featureKey: x.featureKey.slice(0, 80), ficheId: s(x.ficheId, 80), title: s(x.title, 300), at: s(x.at, 40), reopenedAt: s(x.reopenedAt, 40),
    stories: (Array.isArray(x.stories) ? x.stories : []).filter(o).slice(0, 200), rejectedByQuality: (Array.isArray(x.rejectedByQuality) ? x.rejectedByQuality : []).filter(o).slice(0, 30),
    requirements: (Array.isArray(x.requirements) ? x.requirements : []).filter(t => typeof t === 'string').slice(0, 20),
    coverage: (Array.isArray(x.coverage) ? x.coverage : []).filter(c => o(c) && typeof c.text === 'string').slice(0, 20).map(c => ({ n: Number.isInteger(c.n) ? c.n : 0, text: c.text.slice(0, 1000), by: (Array.isArray(c.by) ? c.by : []).filter(t => typeof t === 'string').slice(0, 200) })),
  }));
}
// Plans d'exploration : forme contrôlée (état ancien sans cette clé, fichier de synchro ou sauvegarde abîmés). `{ plans: [{ id, outcome, nodes }] }`, au moins un plan, aucun plafond de plans ;
// l'ancienne forme `{ outcome, nodes }` (un seul objectif) devient le premier plan (id « p1 »). Identifiants de nœuds uniques et une fiche dans une seule idée sur l'ensemble des plans.
// Chaque plan : tableau plat de nœuds (200 au plus par plan).
// Tableau plat de { id, kind: 'opp' (problème à résoudre) | 'idea', parent, text, interviews, fiches, order, created } :
// un problème a pour parent null ou un autre problème de premier niveau (un seul niveau de sous-problème), une idée un problème (null = « sans problème », jamais perdue) ;
// `outcome.metric` : chaîne de 80 caractères au plus (id d'indicateur de Pilotage, conservé même si l'indicateur a disparu) ;
// `interviews` : identifiants d'entretiens (S.interviews, chaînes sans doublon) qui étayent un problème (ignorés sur une idée, et si l'entretien a disparu) ; `fiches` : identifiants de fiches Discovery (les tests de l'idée), une fiche dans une seule idée ; un identifiant de fiche disparue est ignoré à l'affichage.
function oppClean(v) {
  const o = x => x && typeof x === 'object' && !Array.isArray(x), t = x => typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, 300) : '', ids = x => [...new Set((Array.isArray(x) ? x : []).filter(i => typeof i === 'string' && i).map(i => i.slice(0, 80)))].slice(0, 200);
  // Ancienne forme { outcome, nodes } (un seul objectif) : elle devient le premier plan, sans perte
  const rawPlans = o(v) && Array.isArray(v.plans) ? v.plans.filter(o) : (o(v) ? [v] : []);
  // Identifiants de nœuds uniques et fiches Discovery rattachées à une seule idée sur l'ensemble des plans (la première rencontrée gardée)
  const seen = new Set(), used = new Set(), seenP = new Set();
  const plans = rawPlans.map((pl, k) => {
    let id = typeof pl.id === 'string' && pl.id.trim() ? pl.id.slice(0, 80) : '';
    if (!id || seenP.has(id)) { let i = k + 1; while (seenP.has('p' + i)) i++; id = 'p' + i; }
    seenP.add(id);
    const raw = (Array.isArray(pl.nodes) ? pl.nodes : []).filter(n => o(n) && typeof n.id === 'string' && n.id && (n.kind === 'opp' || n.kind === 'idea') && t(n.text) && !seen.has(n.id) && seen.add(n.id)).slice(0, 200);
    const nodes = raw.map((n, i) => ({ id: n.id.slice(0, 80), kind: n.kind, parent: typeof n.parent === 'string' && n.parent ? n.parent : null, text: t(n.text), interviews: ids(n.interviews), fiches: ids(n.fiches),
      order: Number.isFinite(n.order) ? n.order : i, created: Number.isFinite(n.created) ? n.created : 0 }));
    // Fiches de Discovery rattachées : seulement à une idée, sans doublon
    nodes.forEach(n => { n.fiches = n.kind === 'idea' ? n.fiches.filter(i => !used.has(i) && used.add(i)) : []; });
    const by = Object.fromEntries(nodes.map(n => [n.id, n]));
    nodes.forEach(n => { const q = by[n.parent]; if (!q || q === n || q.kind !== 'opp') n.parent = null; });
    // Un problème : au plus un niveau de sous-problème, pas de cycle (un ancêtre de plus se rattache au premier niveau de sa chaîne)
    nodes.filter(n => n.kind === 'opp' && n.parent).forEach(n => {
      const vu = new Set([n.id]); let cur = n.parent, top = null;
      while (cur) { if (vu.has(cur)) { n.parent = null; return; } vu.add(cur); top = cur; cur = by[cur].parent; }
      if (top) n.parent = top;
    });
    // Une idée ne se rattache qu'à un problème (pas à une idée)
    nodes.filter(n => n.kind === 'idea' && n.parent && by[n.parent].kind !== 'opp').forEach(n => { n.parent = null; });
    const groups = {}; nodes.forEach(n => { (groups[n.kind + '|' + (n.parent || '')] = groups[n.kind + '|' + (n.parent || '')] || []).push(n); });
    Object.values(groups).forEach(g => g.sort((a, b) => a.order - b.order).forEach((n, i) => { n.order = i; }));
    const oc = o(pl.outcome) ? pl.outcome : {};
    return { id, outcome: { text: t(oc.text), metric: typeof oc.metric === 'string' ? oc.metric.trim().slice(0, 80) : '' }, nodes };
  });
  if (!plans.length) plans.push({ id: 'p1', outcome: { text: '', metric: '' }, nodes: [] });
  return { plans };
}
// Entretiens : forme contrôlée (état ancien sans cette clé, fichier de synchro ou sauvegarde abîmés). Entrée sans identifiant écartée
// (comptée dans bad.n) ; identifiant en double : le premier garde le sien (citations et liens le visent toujours), les suivants en reçoivent un nouveau.
function itwClean(v, bad = { n: 0 }) {
  const o = x => x && typeof x === 'object' && !Array.isArray(x), s = x => typeof x === 'string' || typeof x === 'number' ? String(x) : '';
  // Thèmes de la synthèse : { 'champ|ligne normalisée': libellé } ; absent tant qu'aucune ligne n'a de thème
  const themes = x => Object.entries(o(x) ? x : {}).filter(([k, t]) => k.includes('|') && typeof t === 'string' && t.trim()).slice(0, 2000)
    .map(([k, t]) => [k, t.replace(/\s+/g, ' ').trim().slice(0, 120)]);
  const all = Array.isArray(v) ? v : [], kept = all.filter(x => o(x) && typeof x.id === 'string'), seen = new Set();
  bad.n += all.length - kept.length;
  return kept.map(x => {
    const id = !x.id || seen.has(x.id) ? uid() : x.id; seen.add(id);
    const r = Object.assign({}, x, { id, date: isDate(x.date) ? x.date : '', fiches: Array.isArray(x.fiches) ? x.fiches.filter(i => typeof i === 'string') : [] },
      Object.fromEntries(['who', 'segment', 'quotes', 'pains', 'needs', 'opps'].map(k => [k, s(x[k])])));
    const t = themes(x.themes);
    if (t.length) r.themes = Object.fromEntries(t); else delete r.themes;
    return r;
  });
}
/* Événements de sprint : forme contrôlée (état ancien sans cette clé, fichier de synchro ou sauvegarde abîmés).
   plans : [{ sprint, goal, avail, keys, committed }], un par nom de sprint (le premier gardé en cas de doublon) ;
   avail : disponibilité de l'équipe en % (0 à 200, 100 par défaut) ; keys : clés Jira proposées ;
   committed : engagement figé à la fin du planning, { at, goal, items: [{ key, sp }] }, ou null ;
   validatedAt / reopenedAt : « Valider la séance » (ISO) et « Rouvrir la séance… » (ISO), '' si absents (données anciennes) ;
   séance verrouillée quand validatedAt est posé et reopenedAt vide (plLocked, planning.js).
   reviews : [{ sprint, verdict, note, feedback }], un par nom de sprint ; verdict : objectif atteint (met), en partie
   (partial), non atteint (missed) ou '' ; feedback : retours des parties prenantes [{ id, text, kind, key }],
   kind : idea (idée pour le backlog), prio (priorité à revoir) ou note (remarque) ; key : ticket concerné ou '' ;
   carry : décisions sur les tickets non terminés [{ key, choice }] (choice : keep garder, split découper, back remettre au backlog ;
   une par ticket, 200 au plus ; jamais envoyées à Jira : elles se retrouvent seulement au sprint planning) ;
   from / to : premier et dernier jour d'une revue de période (équipe Kanban, kanban.js), absents pour une sprint review ;
   migration : une revue sans dates dont le nom suit « Période du … au … AAAA » les reçoit d'après son nom (kbNameDates) */
function scrumClean(v) {
  const o = x => x && typeof x === 'object' && !Array.isArray(x), str = (x, n) => typeof x === 'string' ? x.slice(0, n) : '';
  const keys = x => [...new Set((Array.isArray(x) ? x : []).filter(k => typeof k === 'string' && k))];
  const seen = new Set(), plans = (o(v) && Array.isArray(v.plans) ? v.plans : []).filter(p => o(p) && typeof p.sprint === 'string' && p.sprint.trim())
    .filter(p => !seen.has(p.sprint) && seen.add(p.sprint)).map(p => {
      const a = num(p.avail), c = o(p.committed) ? p.committed : null;
      return { sprint: p.sprint.slice(0, 120), goal: str(p.goal, 2000), avail: a === null ? 100 : Math.min(200, Math.max(0, Math.round(a))), keys: keys(p.keys),
        committed: c ? { at: isDate(c.at) ? c.at : '', goal: str(c.goal, 2000), items: (Array.isArray(c.items) ? c.items : []).filter(x => o(x) && typeof x.key === 'string' && x.key)
          .map(x => ({ key: x.key, sp: num(x.sp) })) } : null, validatedAt: str(p.validatedAt, 40), reopenedAt: str(p.reopenedAt, 40) };
    });
  const seenR = new Set(), reviews = (o(v) && Array.isArray(v.reviews) ? v.reviews : []).filter(r => o(r) && typeof r.sprint === 'string' && r.sprint.trim())
    .filter(r => !seenR.has(r.sprint) && seenR.add(r.sprint)).map(r => ({ sprint: r.sprint.slice(0, 120), verdict: ['met', 'partial', 'missed'].includes(r.verdict) ? r.verdict : '',
      note: str(r.note, 4000), feedback: (Array.isArray(r.feedback) ? r.feedback : []).filter(f => o(f) && typeof f.id === 'string' && typeof f.text === 'string' && f.text.trim())
        .map(f => ({ id: f.id, text: f.text.slice(0, 1000), kind: ['idea', 'prio', 'note'].includes(f.kind) ? f.kind : 'note', key: str(f.key, 40) })),
      carry: (() => { const seenK = new Set(); return (Array.isArray(r.carry) ? r.carry : []).filter(d => o(d) && typeof d.key === 'string' && /^[A-Z][A-Z0-9_]*-\d+$/.test(d.key)
        && ['keep', 'split', 'back'].includes(d.choice) && !seenK.has(d.key) && seenK.add(d.key)).map(d => ({ key: d.key, choice: d.choice })).slice(0, 200); })(),
      validatedAt: str(r.validatedAt, 40), reopenedAt: str(r.reopenedAt, 40),
      ...(() => { const d = isDate(r.from) && isDate(r.to) && r.from <= r.to ? { from: r.from, to: r.to } : kbNameDates(r.sprint); return d ? { from: d.from, to: d.to } : {}; })() }));
  return { plans, reviews };
}
/* Pilotage (onglet Pilotage) : forme contrôlée (état ancien sans cette clé, fichier de synchro ou sauvegarde abîmés).
   items : indicateurs saisis (étape 2, laissés tels quels s'ils sont bien formés) ; decisions : journal [{ id, metric, text, date, value, review }] (metric : identifiant d'un indicateur calculé ou « item:<id> » d'un indicateur saisi ;
   text 1 000 caractères au plus, 300 décisions au plus ; value : valeur de la mesure à la décision ou null ; review : date de réévaluation ou '') ;
   une décision dont l'indicateur n'existe plus est conservée (affichée « indicateur disparu ») ;
   calc : réglages des indicateurs calculés { identifiant: { target, threshold, hidden } } (les valeurs ne sont jamais stockées). */
function metClean(v) {
  const o = x => x && typeof x === 'object' && !Array.isArray(x), str = (x, n) => typeof x === 'string' ? x.slice(0, n) : '';
  const seen = new Set(), impactOf = new Set();
  const items = (o(v) && Array.isArray(v.items) ? v.items : []).filter(x => o(x) && typeof x.id === 'string' && x.id && !seen.has(x.id) && seen.add(x.id))
    .map(metItemClean).filter(Boolean)
    .filter((it, k, l) => l.findIndex(y => y.name.toLowerCase() === it.name.toLowerCase()) === k).slice(0, 100)   // noms uniques (sans tenir compte de la casse)
    .map(it => { if (it.impact) { const k = it.scope.key; if (impactOf.has(k)) it.impact = false; else impactOf.add(k); } return it; });
  const seenD = new Set(), fin = x => typeof x === 'number' && isFinite(x);
  const decisions = (o(v) && Array.isArray(v.decisions) ? v.decisions : []).filter(d => o(d) && typeof d.id === 'string' && d.id && typeof d.metric === 'string' && d.metric.trim()
    && typeof d.text === 'string' && d.text.trim() && !seenD.has(d.id) && seenD.add(d.id))
    .map(d => ({ id: d.id.slice(0, 64), metric: d.metric.trim().slice(0, 80), text: d.text.trim().slice(0, 1000), date: isDate(d.date) ? d.date : '',
      value: fin(d.value) ? d.value : (typeof d.value === 'string' && d.value.trim() !== '' && fin(Number(d.value.replace(',', '.'))) ? Number(d.value.replace(',', '.')) : null),
      review: isDate(d.review) ? d.review : '' })).slice(0, 300);
  const calc = {};
  if (o(v) && o(v.calc)) Object.keys(v.calc).slice(0, 100).forEach(k => {
    const c = v.calc[k]; if (!o(c)) return;
    calc[k.slice(0, 64)] = { target: num(c.target), threshold: num(c.threshold), hidden: c.hidden === true,
      types: (Array.isArray(c.types) ? c.types : []).filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().slice(0, 80)).slice(0, 20) };
  });
  return { items, decisions, calc };
}
/* Indicateur saisi (étape 2 du Pilotage) : forme contrôlée, ou null s'il n'a pas de nom ni d'identifiant.
   { id, name, persp, unit, dir, question, target, threshold, scope: { type: product | epic | release, key }, impact (Epic seulement),
   readings: [{ date, value, note }] triés par date, un par jour (le dernier saisi l'emporte), archived, created } */
const MET_MAX_READ = 1000;   // relevés par indicateur : au-delà, la saisie et l'import sont refusés (jamais d'abandon silencieux)
function metItemClean(x) {
  const str = (t, n) => typeof t === 'string' ? t.trim().slice(0, n) : '', nv = t => num(typeof t === 'string' ? t.trim().replace(',', '.') : t);
  const name = str(x.name, 80); if (!name || typeof x.id !== 'string' || !x.id) return null;
  const sc = x.scope && typeof x.scope === 'object' ? x.scope : {}, type = ['product', 'epic', 'release'].includes(sc.type) ? sc.type : 'product';
  const byDay = new Map();
  (Array.isArray(x.readings) ? x.readings : []).forEach(r => {
    const val = r && nv(r.value);
    if (r && isDate(r.date) && val !== null && isFinite(val)) byDay.set(r.date, { date: r.date, value: val, note: str(r.note, 300) });
  });
  return { id: x.id.slice(0, 64), name, persp: ['value', 'tech', 'team', 'predict'].includes(x.persp) ? x.persp : 'value', unit: str(x.unit, 20), dir: x.dir === 'down' ? 'down' : 'up',
    question: str(x.question, 200), target: nv(x.target), threshold: nv(x.threshold), scope: { type, key: type === 'product' ? '' : str(sc.key, 64) },
    impact: x.impact === true && type === 'epic' && !!str(sc.key, 64),
    readings: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-MET_MAX_READ), archived: x.archived === true, created: isDate(x.created) ? x.created : '' };
}
// Réglages du pilotage : fenêtre 30 à 365 jours, minimums d'affichage (tickets 2 à 20, sprints / releases / fiches 2 à 10), 20 statuts de départ de 80 caractères au plus, motif de « Bug » (expression régulière valide)
function pilotClean(v) {
  const d = DEFAULT_SETTINGS.pilotage, o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const w = num(o.win);
  let re = typeof o.bugRe === 'string' && o.bugRe.trim() ? o.bugRe.trim().slice(0, 200) : d.bugRe;
  try { new RegExp(re, 'i'); } catch { re = d.bugRe; }
  const lim = (x, lo, hi, def) => { const n = num(x); return n === null ? def : Math.min(hi, Math.max(lo, Math.round(n))); };
  return { win: w === null ? d.win : Math.min(365, Math.max(30, Math.round(w))), minTickets: lim(o.minTickets, 2, 20, d.minTickets), minSmall: lim(o.minSmall, 2, 10, d.minSmall),
    startStatuses: (Array.isArray(o.startStatuses) ? o.startStatuses : []).filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().slice(0, 80)).slice(0, 20), bugRe: re };
}
/* Liste « À faire » de l'Accueil : forme contrôlée (état ancien sans cette clé, fichier de synchro ou sauvegarde abîmés).
   items : [{ id, text, due, week, key, done, created }] ; due : échéance (AAAA-MM-JJ) ou '' (sans date) ; week : échéance
   « à la semaine » (due = dimanche de cette semaine) ; key : ticket Jira facultatif ; done : date où la tâche a été faite, ''
   sinon ; created : date de création. Les tâches faites depuis plus de 30 jours sont purgées ici, donc au chargement.
   auto : rappels automatiques (réservé, vide pour l'instant). */
const TODO_KEY = /^[A-Z][A-Z0-9_]*-\d+$/, TODO_KEEP = 30, TODO_MAX_ITEMS = 500, TODO_AUTO_KEEP = 60, TODO_AUTO_MAX = 300;
function todoClean(v) {
  const o = x => x && typeof x === 'object' && !Array.isArray(x), d = x => isDate(x) ? x : '', min = addDays(todayS(), -TODO_KEEP), seen = new Set();
  const items = (o(v) && Array.isArray(v.items) ? v.items : []).filter(x => o(x) && typeof x.id === 'string' && /^[\w-]{1,64}$/.test(x.id) && !seen.has(x.id)
    && typeof x.text === 'string' && x.text.trim() && seen.add(x.id))
    .map(x => ({ id: x.id, text: x.text.replace(/\s+/g, ' ').trim().slice(0, 300), due: d(x.due), week: x.week === true && !!d(x.due),
      key: typeof x.key === 'string' && TODO_KEY.test(x.key) ? x.key : '', done: d(x.done), created: d(x.created) }))
    .filter(x => !x.done || x.done >= min).slice(0, TODO_MAX_ITEMS);
  // auto : décisions sur une occurrence de rappel, 'règle|occurrence' → { done } ou { until } ; purgées après 60 jours
  const minA = addDays(todayS(), -TODO_AUTO_KEEP), auto = {};
  if (o(v) && o(v.auto)) Object.keys(v.auto).slice(0, TODO_AUTO_MAX).forEach(k => {
    const a = v.auto[k], dt = o(a) ? (isDate(a.done) ? a.done : isDate(a.until) ? a.until : '') : '';
    if (k.length <= 200 && dt && dt >= minA) auto[k] = isDate(a.done) ? { done: a.done } : { until: a.until };
  });
  return { items, auto };
}
/* Disposition de l'Accueil (accueil.js) : { layout: [{ id, x, y, w, h }] | null, u }. null : disposition par défaut. Grille de 12 colonnes :
   x colonne de départ (0 à 11), y ligne de départ, w largeur (1 à 12), h hauteur minimale en lignes (1 à HOME_HMAX), une ligne = HOME_PITCH px ;
   valeurs hors bornes recadrées (jamais sous la taille minimale du composant), chevauchements corrigés (homePack), jamais de composant hors
   grille. u : version de l'unité de ligne (HOME_UNIT = 2 : lignes de 40 px ; absent : lignes de 84 px de la première version, y et h sont alors
   convertis au chargement), présent seulement avec une disposition non vide. id : identifiant stable d'un composant (jamais renommé) ;
   un id inconnu (indicateur supprimé) est conservé, ignoré à l'affichage ; doublons refusés ; 60 composants au plus. Ancienne forme
   { id, size: 'tile' | 'card' } (sans géométrie) : convertie en x/y/w/h en reproduisant le rangement d'alors (homeFlow). Aucun contenu Jira. */
const HOME_MAX = 60, HOME_SAVED_MAX = 20;
/* Dashboards enregistrés : S.home.saved = [{ id, name, layout: [...] | null, at }] (20 au plus, noms de 60 caractères au plus, identifiants uniques) ;
   chaque disposition passe par homeClean ; null = l'Accueil d'origine. Absent quand il n'y en a pas. */
function homeSavedClean(v) {
  if (!Array.isArray(v)) return [];
  const seen = new Set(), out = [];
  v.forEach(x => {
    if (out.length >= HOME_SAVED_MAX || !x || typeof x !== 'object' || typeof x.id !== 'string' || !/^[\w.-]{1,40}$/.test(x.id) || seen.has(x.id)) return;
    const name = typeof x.name === 'string' ? x.name.trim().slice(0, 60) : '';
    if (!name || (x.layout !== null && !Array.isArray(x.layout))) return;
    seen.add(x.id);
    out.push({ id: x.id, name, layout: x.layout ? homeClean({ u: HOME_UNIT, layout: x.layout }).layout : null, at: typeof x.at === 'string' ? x.at.slice(0, 40) : '' });
  });
  return out;
}
function homeClean(v) {
  const o = x => x && typeof x === 'object' && !Array.isArray(x), seen = new Set();
  const saved = o(v) ? homeSavedClean(v.saved) : [];
  const base = homeCleanLayout(v);
  return saved.length ? { ...base, saved } : base;
}
function homeCleanLayout(v) {
  const o = x => x && typeof x === 'object' && !Array.isArray(x), seen = new Set();
  if (!o(v) || !Array.isArray(v.layout)) return { layout: null };
  const l = v.layout.filter(x => o(x) && typeof x.id === 'string' && /^[\w:.-]{1,100}$/.test(x.id) && !seen.has(x.id) && seen.add(x.id)).slice(0, HOME_MAX);
  const mk = layout => layout.length ? { layout, u: HOME_UNIT } : { layout };
  if (!l.every(x => ['x', 'y', 'w', 'h'].every(k => Number.isFinite(x[k])))) return mk(homeFlow(l.map(x => ({ id: x.id, size: homeSizeOk(x.id, x.size) }))));
  const k = v.u === HOME_UNIT ? 1 : 84 / 40;   // lignes de 84 px (première version) converties en lignes de 40 px
  return mk(homePack(l.map(x => ({ id: x.id, x: Math.round(x.x), y: Math.round(x.y * k), w: Math.round(x.w), h: Math.round(x.h * k) }))));
}
/* ---- Équipes : un espace de données complet par équipe (equipes.js pour l'interface) ----
   Registre sous la clé IndexedDB « teams » : { teams: [{ id, name, at, deleted }] }. L'équipe d'origine a l'identifiant ''
   et garde les clés « main » / « jira » (aucune migration) ; une autre équipe range son état sous « main@<id> » / « jira@<id> ».
   at : date (ms) de la dernière modification de l'entrée (création, nom, suppression), qui départage deux postes ;
   deleted : date de suppression (l'entrée reste, pour que la suppression gagne sur les autres postes) ; by : nom du poste qui a
   supprimé (affiché sur les autres postes, equipes.js : corbeille).
   Équipe affichée : propre au poste, localStorage « opo-team-cur » (jamais dans S). */
const TEAM_CUR = 'opo-team-cur', TEAM_ID = /^[a-z0-9]{1,24}$/, TEAM_MAX = 20;
let TEAM = '', TEAMS = [{ id: '', name: '', at: 0 }];
const teamKey = (k, id = TEAM) => id ? `${k}@${id}` : k;
const teamsLive = () => TEAMS.filter(t => !t.deleted);
const teamById = id => TEAMS.find(t => t.id === id && !t.deleted) || null;
const teamName = t => (t && t.name) || 'Mon équipe';
// Forme contrôlée (base, fichier de synchronisation abîmé) : identifiants uniques, l'équipe d'origine toujours présente
function teamsClean(v) {
  const seen = new Set(), out = [];
  (Array.isArray(v) ? v : []).forEach(t => {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || (t.id && !TEAM_ID.test(t.id)) || seen.has(t.id) || out.length >= 200) return;
    seen.add(t.id);
    const at = Number.isFinite(t.at) ? t.at : 0, name = typeof t.name === 'string' ? t.name.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    const del = Number.isFinite(t.deleted) && t.deleted > 0, by = del && typeof t.by === 'string' ? t.by.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    out.push(Object.assign({ id: t.id, name, at }, del ? { deleted: t.deleted } : {}, by ? { by } : {}));
  });
  if (!seen.has('')) out.unshift({ id: '', name: '', at: 0 });
  if (!out.some(t => !t.deleted)) delete out.find(t => t.id === '').deleted;   // jamais zéro équipe
  return out;
}
// Fusion de deux registres (deux postes) : par identifiant, l'entrée la plus récente l'emporte
function teamsMerge(a, b) {
  const m = new Map();
  [...teamsClean(a), ...teamsClean(b)].forEach(t => { const x = m.get(t.id); if (!x || t.at > x.at) m.set(t.id, t); });
  return teamsClean([...m.values()]);
}
function teamPick() {
  let cur = ''; try { cur = localStorage.getItem(TEAM_CUR) || ''; } catch {}
  TEAM = teamById(cur) ? cur : teamsLive()[0].id;
}
async function teamsLoad() {
  const r = await DB.get('state', 'teams');
  TEAMS = teamsClean(r && r.teams);
  teamPick();
}
function teamsSave() { return DB.put('state', 'teams', { teams: TEAMS }); }

let saveTimer = null;
/* Fermeture ou rechargement juste après une frappe : l'écriture IndexedDB, asynchrone, est
   abandonnée avec la page. flushSave garde donc aussi l'état dans le localStorage (écriture
   synchrone, « opo-pending », « opo-pending@<id> » pour une autre équipe), repris au démarrage s'il est plus récent que la base (savedAt). */
const PENDING_KEY = 'opo-pending';
let pendingRestored = false;
function readPending() { try { return JSON.parse(localStorage.getItem(teamKey(PENDING_KEY)) || 'null'); } catch { return null; } }
function clearPending() { try { localStorage.removeItem(teamKey(PENDING_KEY)); } catch {} }
async function readState() {
  const [main, jira] = await Promise.all([DB.get('state', teamKey('main')), DB.get('state', teamKey('jira'))]);
  const st = main && jira ? Object.assign({}, main, jira) : main;
  const pending = readPending();
  if (pending && pending.user && pending.at > ((st && st.savedAt) || 0)) { pendingRestored = true; return Object.assign({}, st || {}, pending.user); }
  if (pending) clearPending();   // périmé : la base a été enregistrée depuis (autre onglet, par exemple)
  return st;
}
function persist() {
  if (TAB.ro) return Promise.resolve();   // onglet en lecture seule : un autre onglet a la main sur cette équipe
  S.savedAt = Date.now();
  const { issues, order, ...user } = S, entries = [[teamKey('main'), user]], withJira = jiraDirty;
  if (withJira) entries.push([teamKey('jira'), { issues, order }]);
  jiraDirty = false;
  // Puis recopie vers les autres postes, si la synchronisation est activée (synchro.js)
  return DB.putMany('state', entries).then(() => { clearPending(); saveErr(null); pcSoon(); }, e => { if (withJira) jiraDirty = true; saveErr(e); throw e; });
}
// Enregistrement immédiat après chaque action ; différé (saveSoon) seulement pendant la frappe
function save() {
  clearTimeout(saveTimer); saveTimer = null;
  if (DB.db) persist().catch(() => {});   // échec signalé par le bandeau persistant (saveErr)
}
function saveSoon() {
  if (TAB.ro) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 300);
}
function flushSave() {
  if (saveTimer === null || TAB.ro) return;
  const { issues, order, ...user } = S;
  try { localStorage.setItem(teamKey(PENDING_KEY), JSON.stringify({ at: Date.now(), user })); } catch {}
  save();
}
// Enregistre immédiatement si l'onglet est fermé ou rechargé juste après une modification
window.addEventListener('pagehide', flushSave);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });

/* ---------------- Bandeaux persistants (zone #app-alerts, sous le bandeau) ---------------- */
// Contenu d'un bandeau : html (déjà échappé) ou '' pour le retirer
function alertSet(id, html, cls, role) {
  const box = $('#app-alerts'); if (!box) return;
  let d = $('#' + id, box);
  if (!html) { if (d) d.remove(); return; }
  if (!d) { d = document.createElement('div'); d.id = id; box.appendChild(d); }
  d.className = 'app-alert ' + cls; d.setAttribute('role', role); d.innerHTML = html;
}
/* Échec d'enregistrement (quota dépassé, base indisponible) : bandeau affiché jusqu'au prochain enregistrement réussi,
   qui propose d'exporter une sauvegarde tout de suite (les données en mémoire, elles, sont intactes). */
function saveErr(e) {
  alertSet('save-err', e ? `<span><b>L’enregistrement sur ce poste a échoué</b> (${esc((e && e.message) || String(e))}) : vos dernières modifications ne sont pas à l’abri. Exportez une sauvegarde maintenant, puis libérez de la place sur le disque si besoin.</span>
    <button class="btn small primary" data-act="backup">Exporter une sauvegarde</button>` : '', 'errbox', 'alert');
}

/* ---------------- Un seul onglet actif par équipe ----------------
   Deux onglets sur la même équipe écraseraient chacun l'enregistrement de l'autre (« main » est réécrit entier). Le premier
   onglet ouvert a la main ; un onglet ouvert ensuite sur la même équipe passe en lecture seule (rien n'y est enregistré, ni
   lu dans Jira, ni envoyé) jusqu'à « Utiliser cet onglet » : l'onglet actif enregistre ce qui est en attente, cède la main,
   puis celui-ci relit la base. Canal BroadcastChannel propre à l'équipe (« outil-po-onglets », « outil-po-onglets@<id> »),
   repli sur l'événement « storage » du localStorage (« opo-onglets », « opo-onglets@<id> »). Deux équipes : deux canaux,
   deux onglets actifs. Départage au démarrage simultané : le plus petit identifiant garde la main. */
const TAB = { id: uid(), ro: false, starting: false, here: false, ch: null, wait: null, ready: Promise.resolve() };   // ready : fin de la vérification au démarrage
const TAB_START_MS = 300, TAB_TAKE_MS = 1500;
const tabStoreKey = () => teamKey('opo-onglets');
function tabSend(m) {
  m = Object.assign({ from: TAB.id }, m);
  if (TAB.ch) { try { TAB.ch.postMessage(m); } catch {} return; }
  try { localStorage.setItem(tabStoreKey(), JSON.stringify(Object.assign(m, { n: Math.random() }))); } catch {}
}
function tabOn(m) {
  if (!m || typeof m !== 'object' || m.from === TAB.id) return;
  if (m.t === 'hello') { if ((!TAB.starting && !TAB.ro) || (TAB.starting && TAB.id < m.from)) tabSend({ t: 'here' }); }
  else if (m.t === 'here') { if (TAB.starting) TAB.here = true; }
  else if (m.t === 'take') { if (!TAB.starting && !TAB.ro) tabYield(m.from); }
  else if (m.t === 'given') { if (m.to === TAB.id && TAB.wait) TAB.wait(); }
}
// Au démarrage, une fois l'équipe connue (teamsLoad) : un autre onglet a-t-il déjà la main sur cette équipe ?
async function tabLockInit() {
  if (typeof BroadcastChannel === 'function') { TAB.ch = new BroadcastChannel(teamKey('outil-po-onglets')); TAB.ch.onmessage = e => tabOn(e.data); }
  else window.addEventListener('storage', e => { if (e.key === tabStoreKey() && e.newValue) { try { tabOn(JSON.parse(e.newValue)); } catch {} } });
  TAB.starting = true; TAB.here = false;
  tabSend({ t: 'hello' });
  await new Promise(r => setTimeout(r, TAB_START_MS));
  TAB.starting = false; TAB.ro = TAB.here;
  if (TAB.ro) { clearTimeout(saveTimer); saveTimer = null; render(); }
  tabPaint();
}
// L'onglet actif cède la main : ce qui est en attente est enregistré, puis il passe en lecture seule
async function tabYield(to) {
  clearTimeout(saveTimer); saveTimer = null;
  try { if (DB.db) await persist(); } catch {}
  TAB.ro = true; clearTimeout(PC.timer); PC.timer = null;
  tabSend({ t: 'given', to });
  render(); tabPaint();
}
// « Utiliser cet onglet » : demande la main (sans réponse : l'autre onglet est fermé), puis relit la base
async function tabTake() {
  if (!TAB.ro) return;
  await new Promise(r => { TAB.wait = r; tabSend({ t: 'take' }); setTimeout(r, TAB_TAKE_MS); });
  TAB.wait = null;
  try { loadState(await readState()); } catch (e) { return toast('Stockage local indisponible : ' + e.message, 'err'); }
  TAB.ro = false; pendingRestored = false;
  render(); tabPaint(); pcSoon();
  toast('Cet onglet a la main : vos modifications y sont enregistrées', 'ok');
}
function tabPaint() {
  alertSet('tab-ro', TAB.ro ? `<span><b>Prism est déjà ouvert dans un autre onglet</b> : fermez celui-ci ou reprenez la main ici. Cet onglet est en lecture seule : rien n’y est enregistré.</span>
    <button class="btn small primary" data-act="tab-take">Utiliser cet onglet</button>` : '', 'warnbox', 'status');
}
// Action refusée dans l'onglet en lecture seule : le bandeau est rappelé
function tabBlocked() {
  toast('Cet onglet est en lecture seule : cliquez sur « Utiliser cet onglet » pour y travailler', 'err');
  const b = $('#tab-ro button'); if (b) b.focus();
}
/* Actions permises en lecture seule : consulter, naviguer, exporter, présenter, aide ; toute autre action est refusée
   (garde unique dans la délégation des clics, app.js). Un oubli ici ne perd rien : rien n'est enregistré en lecture seule. */
const TAB_RO_OK = new Set(['tab-take', 'cfg-go', 'open', 'close-drawer', 'goto', 'changes', 'health', 'palette', 'sprint', 'pl-open', 'pl-more', 'prep-more', 'rv-open',
  'home-met', 'filters-clear', 'wsjf-showdone', 'wsjf-sort', 'wsjf-family', 'wsjf-csv', 'rm-export', 'rm-print', 'sm-export', 'sm-print', 'sm-fold', 'sm-levels',
  'doc-preview', 'doc-download', 'iv-goto', 'iv-step', 'iv-filter', 'iv-copyall', 'iv-csv', 'ivc-view', 'ivc-copy', 'disc-sel', 'disc-tab', 'disc-seg', 'disc-filter', 'disc-go', 'disc-guide',
  'disc-help-sec', 'disc-copy', 'disc-export', 'exp-open', 'exp-f-clear', 'itw-sel', 'itw-open', 'opp-plan-sel', 'opp-view', 'opp-show', 'opp-fold', 'ref-sel', 'ref-copy', 'ref-show', 'ref-show-off', 'ref-prev', 'ref-next',
  'fr-show', 'fr-fiche', 'fr-issue', 'fr-go', 'fr-bilan', 'fr-tree', 'met-seg', 'met-detail', 'met-dec-fold', 'td-more', 'sea-off', 'sea-prev', 'sea-next', 'sea-goto', 'sea-copy', 'sea-export', 'sea-print',
  'pl-copy', 'rv-copy', 'su-unit', 'rv-unit', 'quit', 'about', 'status-pop', 'theme', 'backup', 'pc-status', 'team-go', 'trash-export', 'trash-hide']);
const tabActOk = act => !TAB.ro || TAB_RO_OK.has(act) || /-help$/.test(act);

/* ---------------- Stockage persistant et dernière sauvegarde exportée ---------------- */
// Demandé une fois au démarrage, sans bloquer : en mode « best-effort », le navigateur peut effacer la base s'il manque d'espace
const STORE = { persisted: null, usage: null };
async function storeInit() {
  const n = navigator.storage;
  if (!n || typeof n.persisted !== 'function') return;
  try { STORE.persisted = await n.persisted() || (typeof n.persist === 'function' ? await n.persist() : false); } catch { STORE.persisted = null; }
  try { if (typeof n.estimate === 'function') STORE.usage = (await n.estimate()).usage; } catch {}
  if (typeof tab !== 'undefined' && tab === 'config') render();
}
/* Date (AAAA-MM-JJ) de la dernière sauvegarde exportée, propre au poste et à l'équipe (une sauvegarde est un fichier de ce
   poste) : localStorage « opo-backup-at », « opo-backup-at@<id> ». « opo-backup-since » : premier jour où des données ont
   été vues sans aucune sauvegarde (point de départ du rappel « À faire », afaire.js). Jamais dans S ni synchronisées. */
const BACKUP_AT = 'opo-backup-at', BACKUP_SINCE = 'opo-backup-since';
function backupAt(id = TEAM) { try { const v = localStorage.getItem(teamKey(BACKUP_AT, id)); return isDate(v) ? v : ''; } catch { return ''; } }
function backupSince() {
  try {
    const k = teamKey(BACKUP_SINCE), v = localStorage.getItem(k);
    if (isDate(v)) return v;
    const t = todayS(); localStorage.setItem(k, t); return t;
  } catch { return todayS(); }
}

/* ----------------------- Sauvegarde / restauration ----------------------- */

// Sauvegarde de l'équipe affichée, ou d'une autre équipe (id) lue dans la base
async function exportBackup(id = TEAM) {
  let st = S;
  if (id !== TEAM) {
    const [main, jira] = await Promise.all([DB.get('state', teamKey('main', id)), DB.get('state', teamKey('jira', id))]);
    st = Object.assign({ docs: [] }, main || {}, jira || {});
  }
  const blobs = {};
  for (const d of (Array.isArray(st.docs) ? st.docs : [])) { const b = await DB.get('files', d.id); if (b) blobs[d.id] = b; }
  await backupDownload(st, blobs, teamsLive().length > 1 ? teamName(teamById(id)) : '');
  try { localStorage.setItem(teamKey(BACKUP_AT, id), todayS()); } catch {}
  toast('Sauvegarde téléchargée', 'ok');
  if (id === TEAM && (tab === 'config' || tab === 'home')) render();   // date affichée dans la Configuration, rappel « À faire »
}
// Fichier de sauvegarde : état, contenu des documents (Blob par identifiant), nom de l'équipe ('' : une seule équipe, pas de nom)
async function backupDownload(st, blobs, team) {
  const files = {};
  for (const [k, b] of Object.entries(blobs || {})) files[k] = await blobToDataURL(b);
  const suffix = team ? '-' + (team.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'equipe') : '';
  download(new Blob([JSON.stringify({ app: 'outil-po', version: 2, exported: new Date().toISOString(), ...(team ? { team } : {}), state: st, files })], { type: 'application/json' }), `prism-sauvegarde${suffix}-${todayS()}.json`);
}
// Fichiers des documents de l'équipe affichée effacés (restauration, effacement) ; avec une seule équipe, tout le magasin
async function clearTeamFiles() {
  if (TEAMS.length <= 1) return DB.clear('files');
  for (const d of S.docs) await DB.del('files', d.id);
}
/* Accepte aussi un fichier de la synchronisation entre postes (prism-synchro.json ou copie du dossier
   « conflits ») : sans tickets Jira ni contenu des documents, qui restent donc ceux de ce poste. */
async function restoreBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast('Fichier de sauvegarde illisible', 'err'); }
  if (!data || data.app !== 'outil-po' || !data.state || typeof data.state !== 'object') return toast('Ce fichier n’est pas une sauvegarde de Prism', 'err');
  const sync = data.kind === 'synchro', when = new Date(data.exported).toLocaleDateString('fr-FR');
  if (!await confirmBox(sync ? `Restaurer la version du poste ${pcName(data)} du ${when} ?\nVos données actuelles seront remplacées. Les tickets Jira et les documents de ce poste sont conservés.`
    : `Restaurer la sauvegarde du ${when} ?\nVos données actuelles seront remplacées.`)) return;
  if (sync) {
    const docs = Array.isArray(data.state.docs) ? data.state.docs : [], ids = new Set(docs.map(d => d.id));
    loadState(Object.assign({}, data.state, pcLocalOnly(), { docs: docs.concat(S.docs.filter(d => !ids.has(d.id))) }));
  } else {
    await clearTeamFiles();
    for (const [id, url] of Object.entries(data.files || {})) await DB.put('files', id, await (await fetch(url)).blob());
    loadState(data.state);
  }
  await persist();
  toast('Sauvegarde restaurée', 'ok'); render(); checkDocsAbsent();
}
