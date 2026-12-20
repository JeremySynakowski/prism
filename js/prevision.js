/* Prism — Releases (Epics / Features rattachées, date prévue, barres estimées) et prévision de release (onglet Releases). */
'use strict';

/* ------------------------------ Releases ------------------------------ */
// Une release est une tranche (S.slices : { id, name, date, delivered }), dans l'ordre de « Gérer les releases ». Le PO y rattache
// ses Epics / Features (L(clé).release = id de la release : annotation propre à Prism, une release par ticket). Une
// Feature suit son Epic rattachée, sauf si elle est rattachée elle-même ailleurs (le rattachement le plus précis
// l'emporte) ; une story compte dans la release de son parent rattaché le plus proche. Date prévue : celle saisie
// (date), sinon celle de la version Jira du même nom ; elle sert de jalon sur la frise. Une release n'est jamais terminée
// toute seule : le PO la clôture en saisissant sa date de livraison (delivered) ; seule une Epic / Feature terminée peut
// alors y être rattachée (après confirmation, pour corriger une fausse manipulation),
// son jalon passe à cette date et son travail restant sort de la prévision. Une Epic / Feature terminée garde sa release
// (rattachement figé). Effacer la date de livraison rouvre la release. Rien n'est écrit dans Jira.
let relCache = null;   // recalculé une fois par rendu (invalidateModel)
const relById = id => S.slices.find(s => s.id === id);
const relNorm = s => String(s || '').trim().toLowerCase();
const relByName = name => relNorm(name) ? S.slices.find(s => relNorm(s.name) === relNorm(name)) : null;
// Date de livraison de chaque version Jira, par nom (la plus tardive lue sur les tickets)
function relVersionDates(issues) {
  const m = new Map();
  Object.values(issues || {}).forEach(i => (i.fixVersions || []).forEach(v => { if (isDate(v.date) && v.date > (m.get(v.name) || '')) m.set(v.name, v.date); }));
  return m;
}
const relJiraDate = r => relModel().vd.get(r.name) || '';
const relDate = r => isDate(r.date) ? r.date : relJiraDate(r);
const relClosed = r => !!r && isDate(r.delivered);
// Date du jalon : date de livraison d'une release clôturée, sinon sa date prévue
const relMarkDate = r => relClosed(r) ? r.delivered : relDate(r);
// Epic / Feature terminée : statut Jira « terminé », ou toutes ses stories terminées (même règle partout : clôture de
// la release, fond vert, rattachement figé)
const relItemDone = i => !!i && (i.cat === 'done' || (p => !!p && p.done === p.total)(progress(i.key)));
// Sous une Epic / Feature terminée (frise, détail, prévision) : sa date de clôture Jira (« Résolu »), ou « À clôturer dans
// Jira » si elle n'est terminée que par ses stories (statut Jira encore ouvert)
function relDoneInfo(i) {
  if (!relItemDone(i)) return '';
  if (i.cat !== 'done') return '<small class="tl-closed todo" title="Toutes ses stories sont terminées, mais son statut Jira ne l’est pas : passez-la à « Terminé » dans Jira">À clôturer dans Jira</small>';
  return `<small class="tl-closed">${i.resolved ? `Clôturée le ${esc(frDate(i.resolved))}` : 'Clôturée dans Jira'}</small>`;
}
// Epic / Feature terminée rattachée à une release (elle-même ou par son Epic) : sa release ne change plus
const REL_FROZEN = 'Terminée : rattachement figé';
const relFrozen = i => !!i && !i.subtask && i.level >= 1 && relItemDone(i) && relModel().of.has(i.key);
const relOwn = k => { const id = LV(k).release; return id && relById(id) ? id : ''; };
// Release d'un ticket : { id, by } (by : l'Epic / Feature rattachée qui la lui donne, lui-même ou un ancêtre), ou null
function relOf(i) {
  const seen = new Set();
  for (let x = i; x && !seen.has(x.key); x = iss(x.parent)) {
    seen.add(x.key);
    if (!x.subtask && x.level >= 1 && relOwn(x.key)) return { id: relOwn(x.key), by: x };
  }
  return null;
}
function relModel() {
  if (relCache) return relCache;
  const of = new Map();
  ordered().forEach(i => { if (!i.subtask) { const r = relOf(i); if (r) of.set(i.key, r); } });
  return (relCache = { of, vd: relVersionDates(S.issues), est: null, plan: null });
}
// Epics / Features rattachées explicitement à une release, dans l'ordre du backlog
const relItems = id => ordered().filter(i => !i.subtask && i.level >= 1 && relOwn(i.key) === id);
// Niveaux qu'on rattache : « Epic / Feature » en SAFe, « Epic » dans un Jira à deux niveaux (noms venus de Jira : esc())
const relBigLabel = () => typesPresent().filter(t => t.level >= 1).map(t => t.name).join(' / ') || lvl1Label();
// Choix d'un menu « Release » : les releases ouvertes, plus la release actuelle du ticket (sinon le menu perdrait sa valeur),
// marquée « (livrée) » si elle est clôturée. Une release livrée n'est plus proposée en rattachement (relSet reste ouvert aux
// Epics / Features terminées pour corriger une fausse manipulation, après confirmation : relFrozen, relModel inchangés)
const relOptions = (cur, first) => `<option value="">${esc(first)}</option>${S.slices
  .filter(s => !relClosed(s) || s.id === cur)
  .map(s => `<option value="${esc(s.id)}" ${s.id === cur ? 'selected' : ''}>${esc(s.name + (relClosed(s) ? ' (livrée)' : ''))}</option>`).join('')}`;
// Menu « Release » d'une Epic / Feature : la release héritée, s'il y en a une, en premier choix (court : « ↳ MVP » sur la frise)
function relSelectHTML(i, attrs, compact = false) {
  const r = relModel().of.get(i.key), own = relOwn(i.key), inh = r && !own ? relById(r.id).name : '';
  const first = inh ? (compact ? `↳ ${inh}` : `${inh} (comme ${r.by.key})`) : compact ? 'Aucune' : 'Sans release';
  const frozen = relFrozen(i), tip = frozen ? REL_FROZEN : inh ? `Release : ${inh}, héritée de ${r.by.key}` : 'Release';
  return `<select ${attrs} title="${esc(tip)}" aria-label="${esc('Release de ' + i.key)}"${frozen ? ' disabled' : ''}>${relOptions(own, first)}</select>`;
}
// Rattacher (ou retirer : id vide) ; refusé pour une Epic / Feature terminée déjà rattachée. Vers une release clôturée
// (fausse manipulation à corriger) : seulement une Epic / Feature terminée, après confirmation
function relSet(k, id, sure = false) {
  const r = id && relById(id), cur = LV(k).release || '', late = r && relClosed(r) && cur !== id;
  const no = relFrozen(iss(k)) ? REL_FROZEN : late && !relItemDone(iss(k)) ? `${r.name} est livrée : seule une ${relBigLabel()} terminée peut y être rattachée` : '';
  if (no) { toast(no, 'err'); render(); if (drawerKey) renderDrawer(); return; }
  if (late && !sure) {
    let ok = false;
    modal(`Rattacher à une release livrée`, `<p>${esc(r.name)} est déjà livrée (le ${esc(frDate(r.delivered))}) : rattacher ${esc(k)} quand même ?</p>
      <p class="muted">Pour corriger une fausse manipulation. Le rattachement sera ensuite figé, puisque ${esc(k)} est terminée. Rien n’est écrit dans Jira.</p>`, [
      { label: 'Annuler' },
      { label: 'Rattacher', cls: 'primary', act: () => { ok = true; relSet(k, id, true); } },
    ], () => { if (!ok) { render(); if (drawerKey) renderDrawer(); } });
    return;
  }
  const l = L(k);
  // releaseAt : jour du rattachement (le périmètre du burnup monte ce jour-là) ; même release reprise : date conservée
  if (r) { if (cur !== id) l.releaseAt = todayS(); l.release = id; } else { delete l.release; delete l.releaseAt; }
  save(); render(); if (drawerKey) renderDrawer();
}
function relSetDate(id, value) { const r = relById(id); if (!r) return; r.date = isDate(value) ? value : ''; save(); render(); }
// Epics / Features encore ouvertes d'une release : ni terminées dans Jira, ni avec toutes leurs stories terminées
function relOpenItems(id) {
  const of = relModel().of, work = ordered().filter(w => !w.subtask && w.level <= 0 && (of.get(w.key) || {}).id === id);
  return relItems(id).filter(i => {
    if (relItemDone(i)) return false;
    const w = work.filter(x => of.get(x.key).by.key === i.key);
    return !w.length || w.some(x => x.cat !== 'done');
  });
}
// Clôture possible seulement avec au moins une Epic / Feature rattachée, toutes terminées : raison du refus (« Aucune
// Epic / Feature rattachée », « 2 Epic / Feature encore ouvertes »), sinon ''
function relCloseBlock(id, keys = false) {
  if (!relItems(id).length) return `Aucune ${relBigLabel()} rattachée`;
  const o = relOpenItems(id), n = o.length;
  return n ? `${n} ${relBigLabel()} encore ouverte${n > 1 ? 's' : ''}${keys ? ` : ${o.map(i => i.key).join(', ')}` : ''}` : '';
}
const REL_REOPEN = 'Sans date de livraison, la release sera rouverte : de nouveau prévue et ouverte aux rattachements.';
const relClosedTxt = r => `${r.name} : release clôturée, livrée le ${frDate(r.delivered)}`;
// « Clôturer » (prévision) : saisie de la date de livraison, celle du jour proposée
function relCloseModal(id) {
  const r = relById(id); if (!r || relClosed(r)) return;
  const no = relCloseBlock(id, true);
  if (no) { toast(`Clôture impossible : ${no}`, 'err'); return; }
  const m = modal(`Clôturer la release ${r.name}`, `<label class="f">Date de livraison</label><input type="date" class="f-input" id="rel-deliv" value="${esc(todayS())}" style="max-width:200px">
    <p class="muted">La release passe à « Terminée » : son jalon se place à cette date sur la roadmap ; seule une ${esc(relBigLabel())} terminée peut encore y être rattachée, après confirmation.
      La date reste modifiable dans « Gérer les releases » ou dans la fenêtre du jalon. Rien n’est écrit dans Jira.</p>`, [
    { label: 'Annuler' },
    { label: 'Clôturer', cls: 'primary', act: () => {
      const d = $('#rel-deliv', m).value;
      if (!isDate(d)) { toast('Indiquez la date de livraison', 'err'); return false; }
      if (!relSetDelivered(r, d)) return false;
      save(); render();
    } },
  ]);
}
/* Enregistre la date de livraison (« Clôturer », « Gérer les releases », fenêtre du jalon). Clôturer est refusé sans
   Epic / Feature rattachée ou tant que l'une d'elles est ouverte (message avec ses clés) : renvoie false. Corriger la date d'une release
   déjà clôturée reste possible ; l'effacer rouvre la release, en le disant. */
function relSetDelivered(r, value, quiet = false) {
  const was = relClosed(r), d = isDate(value) ? value : '';
  if (!was && d) { const no = relCloseBlock(r.id, true); if (no) { toast(`Clôture impossible : ${no}`, 'err'); return false; } }
  r.delivered = d;
  if (!quiet && was && !d) toast(`${r.name} : release rouverte`, 'ok');
  else if (!quiet && !was && d) toast(relClosedTxt(r), 'ok');
  return true;
}
// Champ du détail du ticket (tiroir) : menu pour une Epic / Feature, release (et par qui) pour une story
function relDrawerHTML(i) {
  const r = relModel().of.get(i.key);
  if (i.subtask || i.level <= 0) return r ? `<p class="muted" style="margin:6px 0">Release : <b>${esc(relById(r.id).name)}</b>, par ${esc(r.by.key)} · ${esc(short(r.by.summary, 50))}</p>` : '';
  return `<label class="f">Release</label>${relSelectHTML(i, 'class="f-input" data-lrel="1"')}
    <p class="muted" style="margin:4px 0">${relFrozen(i) ? `${esc(REL_FROZEN)}. ` : ''}Ses stories comptent dans cette release (prévision de release, roadmap)${i.level >= 2 ? ' ; ses Features suivent, sauf celles rattachées à une autre release' : ''}.</p>`;
}
// Renommer une release : refusé si elle est clôturée (le nom la relie à la version Jira du même nom et à la story map) ; renvoie false
const REL_NAME_LOCKED = 'release livrée : son nom est figé. Rouvrez-la d’abord (videz sa date de livraison) pour la renommer.';
function relRename(r, name) {
  if (relClosed(r)) { toast(`${r.name} : ${REL_NAME_LOCKED}`, 'err'); return false; }
  r.name = name; return true;
}
// Fenêtre d'une release (clic sur son jalon) : nom et date prévue
function relModal(id) {
  const r = relById(id); if (!r) return;
  const jira = relJiraDate(r), n = relItems(r.id).length;
  const m = modal(`Release ${r.name}`, `<div class="grid3"><div><label class="f">Nom</label><input type="text" class="f-input" id="rel-name" value="${esc(r.name)}"${relClosed(r) ? ` disabled title="${esc(REL_NAME_LOCKED)}"` : ''}></div>
    <div><label class="f">Date prévue</label><input type="date" class="f-input" id="rel-date" value="${esc(relDate(r))}"></div>
    <div><label class="f">Date de livraison</label><input type="date" class="f-input" id="rel-deliv" value="${esc(r.delivered)}" title="Saisie : la release est clôturée (« Terminée »)"></div></div>
    <p class="warnbox" id="rel-reopen" hidden>${esc(REL_REOPEN)}</p>
    ${!relClosed(r) && relCloseBlock(r.id) ? `<p class="muted" id="rel-block">Date de livraison refusée pour l’instant : ${esc(relCloseBlock(r.id, true))}.</p>` : ''}
    <p class="muted">Date prévue : jalon de la roadmap et date prévue dans la prévision de release.${jira ? ` Sans date saisie : celle de la version Jira « ${esc(r.name)} » (${frDate(jira)}).` : ''}
      Date de livraison : la release est clôturée (« Terminée »), son jalon passe à cette date ; seule une Epic / Feature terminée peut encore y être rattachée.
      ${n} ${esc(relBigLabel())} rattachée${n > 1 ? 's' : ''}.</p>`, [
    { label: 'Annuler' },
    { label: 'Enregistrer', cls: 'primary', act: () => {
      const name = $('#rel-name', m).value.trim(), d = $('#rel-date', m).value;
      if (!name) { toast('Indiquez un nom', 'err'); return false; }
      if (!relSetDelivered(r, $('#rel-deliv', m).value)) return false;
      if (name !== r.name && !relRename(r, name)) return false;
      r.date = isDate(d) && d !== jira ? d : '';
      save(); render();
    } },
  ]);
  const warn = () => {
    const kept = relClosed(r) && isDate($('#rel-deliv', m).value);
    $('#rel-reopen', m).hidden = !relClosed(r) || kept;
    $('#rel-name', m).disabled = kept;   // date de livraison effacée : la release sera rouverte, son nom redevient modifiable
  };

  ['input', 'change'].forEach(t => $('#rel-deliv', m).addEventListener(t, warn));
}
// Epics / Features d'une story dans sa release (parents de niveau Feature ou au-dessus, rattachés à la même release)
function relUps(i, f) {
  const of = relModel().of, id = (of.get(i.key) || {}).id, seen = new Set([i.key]);
  for (let x = iss(i.parent); x && !seen.has(x.key); x = iss(x.parent)) {
    seen.add(x.key);
    if (x.level >= 1 && (of.get(x.key) || {}).id === id) f(x);
  }
}
/* Enchaînement, un seul calcul pour le tableau de prévision et les barres estimées de la frise : les releases se suivent
   (ordre des releases), chacune démarrant après tout le travail restant de celles qui la précèdent. Dans une release, les
   Epics / Features rattachées sont indépendantes : chacune part du début de sa release et n'avance que de ses propres
   stories ouvertes et estimées (from → to : points cumulés depuis aujourd'hui) ; la release finit avec tout son travail
   (somme de ses Epics / Features). Les stories sans points n'avancent pas le calendrier. Une Epic / Feature est démarrée si au moins une des stories comptées sur sa ligne
   (pas celles d'une Feature rattachée à part) est en cours ou terminée (catégorie de statut Jira « indeterminate » ou
   « done ») ; le travail restant des non démarrées compte quand même (il occupera l'équipe), seule leur date n'est pas donnée.
   { steps : [{ i, from, to }], started : Set des clés démarrées, end : Map clé (rattachée ou release « s:id ») → points cumulés à sa fin } */
function relPlan() {
  const m = relModel();
  if (m.plan) return m.plan;
  const pos = new Map(S.order.map((k, n) => [k, n])), rank = new Map(S.slices.map((s, n) => [s.id, n]));
  const unit = i => (fcFeat(i) || i).key, of = k => m.of.get(k);
  // Le travail restant d'une release clôturée sort de la prévision : il ne retarde plus les releases suivantes
  const all = ordered().filter(i => !i.subtask && i.level <= 0 && of(i.key) && !relClosed(relById(of(i.key).id))), started = new Set(), end = new Map();
  all.forEach(i => { if (i.cat === 'indeterminate' || i.cat === 'done') started.add(of(i.key).by.key); });
  const list = all.filter(i => i.cat !== 'done' && fcW(i) > 0);
  list.sort((a, b) => rank.get(of(a.key).id) - rank.get(of(b.key).id) || pos.get(of(a.key).by.key) - pos.get(of(b.key).by.key)
    || pos.get(unit(a)) - pos.get(unit(b)) || pos.get(a.key) - pos.get(b.key));
  let cum = 0, base = 0, rel = null;
  const steps = list.map(i => {
    const r = of(i.key), k = r.by.key;
    if (r.id !== rel) { rel = r.id; base = cum; }
    const from = end.has(k) ? end.get(k) : base, to = from + fcW(i);
    cum += fcW(i); end.set(k, to); end.set('s:' + r.id, cum);
    return { i, from, to };
  });
  return (m.plan = { steps, started, end });
}
/* Barres estimées de la frise, d'après relPlan et la vélocité moyenne de la prévision : une Epic / Feature démarrée
   s'étend sur ses stories estimées de la même release. Map clé → { s, e }, ou { ns: true } si ses travaux n'ont pas
   démarré (pas de barre) ; vide si la vélocité est inconnue. */
function relEstimates() {
  const m = relModel();
  if (m.est) return m.est;
  const est = m.est = new Map(), v = fcVelocity();
  const speed = v.avg;
  if (!v.src || !(speed > 0)) return est;
  const plan = relPlan(), today = todayS(), days = p => p / speed * v.days.n;
  plan.steps.forEach(({ i, from: p0, to }) => {
    const from = Math.floor(days(p0));
    const s = addWorkDays(today, from), e = addWorkDays(today, Math.max(from, Math.ceil(days(to)) - 1));
    relUps(i, x => {
      if (!plan.started.has(x.key)) { est.set(x.key, { ns: true }); return; }
      const r = est.get(x.key);
      est.set(x.key, r ? { s: r.s < s ? r.s : s, e: r.e > e ? r.e : e } : { s, e });
    });
  });
  return est;
}
/* ------------------------------ Burnup de release ------------------------------ */
// Sous la ligne d'une release : périmètre (nombre d'Epics / Features rattachées) et terminé (nombre d'Epics / Features
// terminées) au fil du temps. Jamais de tickets, de stories ni de points : une release n'a pas d'avancement chiffré en tickets.
// Le périmètre monte au jour du rattachement (S.local[clé].releaseAt, posé par relSet) ; un rattachement sans date
// (données anciennes) compte dès le début du graphique. Terminé : date de clôture Jira (resolved), à sa vraie date même
// avant le rattachement (le périmètre monte alors ce jour-là) ; terminée par ses seules stories (statut Jira ouvert), faute de date : aujourd'hui. Les Epics / Features
// retirées de la release ne laissent pas de trace. Calcul séparé de l'affichage ; rien n'est écrit dans Jira.
const REL_BURN_MIN = 14;   // jours affichés avant la fin du graphique quand aucune Epic / Feature n'a de début
const relBurnOpen = new Set();   // releases dont le burnup est déplié (la durée de la visite)
function relBurnModel(id, today = todayS()) {
  const r = relById(id); if (!r) return null;
  const items = relItems(id).map(i => {
    const at = isDate(LV(i.key).releaseAt) ? LV(i.key).releaseAt : '';
    let done = '';
    if (relItemDone(i)) done = i.cat === 'done' && isDate(i.resolved) ? i.resolved : today;
    return { key: i.key, at, done, from: at && done && done < at ? done : at };
  });
  const target = relMarkDate(r), delivered = relClosed(r) ? r.delivered : '';
  const dates = items.flatMap(x => [x.from, x.done]).filter(Boolean);
  const end = [today, target, delivered, ...dates].filter(isDate).sort().pop();
  // Début du graphique : début des travaux de la première Epic / Feature (date de début placée sur la roadmap, jamais
  // lue dans Jira) ; sans elle, REL_BURN_MIN jours avant la fin. Une date plus ancienne (rattachement, clôture) prime.
  const workStart = relItems(id).map(i => LV(i.key).start).filter(isDate).sort()[0] || '';
  const start = [workStart || addDays(end, -REL_BURN_MIN), ...dates].filter(isDate).sort()[0];
  const days = [...new Set([start, ...dates, end])].sort();
  const points = days.map(d => ({ d, scope: items.filter(x => !x.from || x.from <= d).length, done: items.filter(x => x.done && x.done <= d).length }));
  return { id, name: r.name, workStart, total: items.length, finished: items.filter(x => x.done).length, items, start, end, today, target: isDate(target) ? target : '', delivered, points };
}
// Graphique SVG : périmètre et terminé en escalier, date prévue et aujourd'hui en repères (couleurs du thème, css .bu-*)
function relBurnSVG(m) {
  const near = m.target && Math.abs(d2n(m.target) - d2n(m.today)) * (640 - 36 - 14) / Math.max(1, d2n(m.end) - d2n(m.start)) < 200;
  const W = 640, H = near ? 242 : 230, L0 = 36, R0 = 14, T0 = near ? 34 : 22, B0 = 34, pw = W - L0 - R0, ph = H - T0 - B0;
  const span = Math.max(1, d2n(m.end) - d2n(m.start)), top = Math.max(1, ...m.points.map(p => p.scope));
  const X = d => (L0 + (d2n(d) - d2n(m.start)) / span * pw).toFixed(1), Y = n => (T0 + ph - n / top * ph).toFixed(1);
  const last = m.points[m.points.length - 1];
  const steps = key => m.points.map((p, i) => i ? `L${X(p.d)} ${Y(m.points[i - 1][key])} L${X(p.d)} ${Y(p[key])}` : `M${X(p.d)} ${Y(p[key])}`).join(' ');
  const ticks = Array.from({ length: top + 1 }, (_, n) => n).filter(n => top <= 6 || n % Math.ceil(top / 5) === 0 || n === top);
  const mark = (d, cls, label, dy) => `<line class="bu-mark ${cls}" x1="${X(d)}" x2="${X(d)}" y1="${T0}" y2="${T0 + ph}"/><text class="bu-mk ${cls}" x="${X(d)}" y="${T0 - 5 - dy}" text-anchor="${X(d) > W - 100 ? 'end' : 'start'}">${esc(label)}</text>`;
  const aria = `Burnup de ${m.name} : ${m.finished} sur ${m.total} terminée${m.finished > 1 ? 's' : ''}`;
  return `<svg class="bu-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}" focusable="false">
    ${ticks.map(n => `<line class="bu-grid" x1="${L0}" x2="${W - R0}" y1="${Y(n)}" y2="${Y(n)}"/><text class="bu-ax" x="${L0 - 6}" y="${(+Y(n) + 4).toFixed(1)}" text-anchor="end">${n}</text>`).join('')}
    <text class="bu-ax" x="${L0}" y="${H - 10}">${esc(frDate(m.start))}</text><text class="bu-ax" x="${W - R0}" y="${H - 10}" text-anchor="end">${esc(frDate(m.end))}</text>
    ${m.target ? mark(m.target, 'bu-target', `${m.delivered ? 'Livrée' : 'Prévue'} ${frDate(m.target)}`, near ? 11 : 0) : ''}${mark(m.today, 'bu-today', 'Aujourd’hui', 0)}
    <path class="bu-scope" d="${steps('scope')} L${X(m.end)} ${Y(last.scope)}"/><path class="bu-done" d="${steps('done')} L${X(m.end)} ${Y(last.done)}"/>
  </svg>`;
}
function relBurnHTML(id) {
  const m = relBurnModel(id); if (!m) return '';
  const big = relBigLabel();
  if (!m.total) return `<p class="muted bu-empty">Aucune ${esc(big)} rattachée : le burnup apparaît dès qu’une est rattachée à ${esc(m.name)}.</p>`;
  const rows = m.points.map(p => `<tr><td>${esc(frDate(p.d))}</td><td class="num">${p.scope}</td><td class="num">${p.done}</td></tr>`).join('');
  const notes = [];
  if (!m.target) notes.push('Pas de date prévue : saisissez-la dans la colonne « Date prévue » pour la voir sur le graphique.');
  if (!m.finished) notes.push(`Aucune ${esc(big)} terminée pour l’instant : la courbe « Terminé » reste à zéro.`);
  if (!m.workStart) notes.push('Aucune date de début sur la roadmap pour les Epics / Features de cette release : le graphique démarre sans elle. Placez le début d’une barre sur la roadmap (ou dans le détail du ticket) pour le faire démarrer avec les travaux.');
  if (m.items.some(x => !x.at)) notes.push('Rattachement sans date (fait avant le burnup) : compté dès le début du graphique.');
  return `<div class="bu-wrap">
    <div class="bu-head"><b>Burnup de ${esc(m.name)}</b> <span class="muted">· ${m.finished} sur ${m.total} terminée${m.finished > 1 ? 's' : ''} (${esc(big)})</span></div>
    <ul class="bu-legend"><li><i class="bu-k bu-k-scope"></i>Périmètre : ${esc(big)} rattachées</li><li><i class="bu-k bu-k-done"></i>Terminé</li></ul>
    ${relBurnSVG(m)}
    ${notes.map(n => `<p class="muted bu-note">${n}</p>`).join('')}
    <details class="bu-tab"><summary>Valeurs en tableau</summary><table class="grid"><thead><tr><th>Date</th><th class="num">Périmètre</th><th class="num">Terminé</th></tr></thead><tbody>${rows}</tbody></table></details>
    <p class="muted bu-note">Une ${esc(big.split(' / ')[0])} retirée de la release ne laisse pas de trace dans le graphique. Rien n’est écrit dans Jira.</p>
  </div>`;
}

/* Reprise des données (loadState : base, sauvegarde, synchronisation entre postes) : forme des releases contrôlée ;
   date saisie dans l'ancienne prévision (targets « s:… ») et jalon du même nom qu'une release repris comme date de la
   release, le jalon disparaissant s'il fait doublon ; une seule fois, la frise passe au regroupement par release.
   L'ancienne date prévue saisie sur une Epic / Feature (relTarget) est abandonnée : c'est son échéance Jira qui compte. */
function relLoad() {
  const o = x => x && typeof x === 'object' && !Array.isArray(x);
  S.slices = (Array.isArray(S.slices) ? S.slices : []).filter(x => o(x) && typeof x.id === 'string' && x.id)
    .map(x => Object.assign({}, x, { name: typeof x.name === 'string' ? x.name : String(x.name ?? ''), date: isDate(x.date) ? x.date : '',
      delivered: isDate(x.delivered) ? x.delivered : '' }));
  if (!Array.isArray(S.milestones)) S.milestones = [];
  const f = S.settings.forecast, t = o(f.targets) ? f.targets : (f.targets = {});
  S.slices.forEach(r => { const k = 's:' + r.id; if (!r.date && isDate(t[k])) r.date = t[k]; delete t[k]; });
  const vd = relVersionDates(S.issues);
  S.milestones = S.milestones.filter(ms => {
    const r = o(ms) && isDate(ms.date) && relByName(ms.label);
    if (!r) return true;
    const jira = vd.get(r.name) || '';
    if (!r.date && ms.date !== jira) r.date = ms.date;
    return (r.date || jira) !== ms.date;
  });
  Object.values(S.local || {}).forEach(l => {
    if (!o(l)) return;
    delete l.relTarget;
    if (!isDate(l.releaseAt) || !l.release) delete l.releaseAt;   // date de rattachement : valable seulement avec un rattachement
  });
  if (!S.relMigrated && S.settings.roadmap.group === 'parent') S.settings.roadmap.group = 'release';
  S.relMigrated = true;
}

/* ------------------------- Prévision de release ------------------------- */
// Calculée sur les tickets déjà lus (story points, versions, historique des sprints) : aucune requête ni écriture Jira.
// Travail compté : stories, bugs, tâches (niveau 0, hors sous-tâches). Une release compte les stories de ses Epics /
// Features rattachées (relModel) ; les chiffres sont donnés par Epic / Feature, qui s'enchaînent (relPlan) : leur date
// probable compte aussi le travail restant de celles qui précèdent, et n'est donnée qu'une fois leurs travaux démarrés.
// Versions Jira à part, chacune depuis aujourd'hui ; une epic ou une feature rattachée à une
// version apporte ses stories. Date probable = aujourd'hui + sprints restants × durée d'un sprint, au rythme moyen (seule date affichée) ;
// Le voyant compare cette seule date à la date prévue, en jours ouvrés (fcDates) ; pas de fourchette.
const FC = () => S.settings.forecast;
// Légende des voyants (onglet Releases) : dépliée à la première visite sur ce navigateur, repliée ensuite (clé opo-fc-legend) ;
// pendant la visite, elle reste comme l'utilisateur l'a laissée (fcLegendOpen, mis à jour par l'événement toggle, app.js)
const FC_LEGEND_KEY = 'opo-fc-legend';
let fcLegendOpen = null;
function fcLegendIsOpen() {
  if (fcLegendOpen === null) {
    let seen = false;
    try { seen = localStorage.getItem(FC_LEGEND_KEY) === 'vue'; localStorage.setItem(FC_LEGEND_KEY, 'vue'); } catch {}
    fcLegendOpen = !seen;
  }
  return fcLegendOpen;
}
// Livrées (onglet Releases, story map) : section repliée par défaut ; le choix est mémorisé sur ce poste (clé opo-rel-hist),
// jamais dans S, les sauvegardes ou Jira. Affichage dérivé : une release est « livrée » dès qu'elle est clôturée (relClosed),
// sauf si une de ses Epics / Features a été rouverte (signal gardé dans la liste principale).
const REL_HIST_KEY = 'opo-rel-hist';
let relHistOpenV = null;
function relHistIsOpen() {
  if (relHistOpenV === null) { try { relHistOpenV = localStorage.getItem(REL_HIST_KEY) === 'ouvert'; } catch { relHistOpenV = false; } }
  return relHistOpenV;
}
function relHistSet(open) { relHistOpenV = !!open; try { localStorage.setItem(REL_HIST_KEY, open ? 'ouvert' : 'ferme'); } catch {} }
const relInHist = r => relClosed(r.sc.rel) && !r.items.some(x => x.light === 'reopened');
// Écart de livraison en jours ouvrés (positif : en retard) entre la date prévue et la date saisie par le PO
function relGapTxt(r) {
  const p = relDate(r.sc.rel); if (!isDate(p)) return 'sans date prévue';
  const k = workDays(p, r.delivered);
  return `${k > 0 ? `${plural(k, 'jour ouvré', 'jours ouvrés')} de retard` : k < 0 ? `${plural(-k, 'jour ouvré', 'jours ouvrés')} d’avance` : 'à la date prévue'}, d’après la date saisie`;
}
const FC_LIGHTS = { ahead: 'En avance', ok: 'Dans les temps', risk: 'À risque', late: 'En retard', nodate: 'Sans date prévue', get unknown() { return isKanban() ? 'Débit inconnu' : 'Vélocité inconnue'; }, noest: 'Rien d’estimé',
  empty: 'Rien de rattaché', done: 'Terminée', notstarted: 'Non démarrée', ready: 'Prête à clôturer' };
const fcNum = v => { const n = num(v); return n !== null && n > 0 ? n : null; };
const fcPts = n => String(Math.round(n * 10) / 10).replace('.', ',');
const fcSprintWord = n => isKanban() ? (n === 0 ? 'cette semaine' : `${n} semaine${n > 1 ? 's' : ''}`) : n === 0 ? 'ce sprint' : `${n} sprint${n > 1 ? 's' : ''}`;
// Poids d'un ticket dans la prévision : ses points ; pour une équipe Kanban, chaque ticket compte pour un (le débit est en tickets)
const fcW = i => isKanban() ? 1 : num(i.sp);
// Rang de la date probable par rapport au sprint en cours (lu dans Jira, avec sa date de fin) : 0 = elle tient dans ce sprint,
// 1 = dans le sprint suivant, etc. (durée d'un sprint v.days.n en jours ouvrés). Sans sprint en cours daté : nombre de sprints de travail (reste ÷ vélocité).
function fcSprintRank(mean, today, v, fallback) {
  if (isKanban()) return Math.max(0, Math.ceil(workDays(today, mean) / 5) - 1);   // semaines entières après celle-ci
  const end = [...sprintIndex().values()].filter(x => x.state === 'active' && isDate(x.end) && x.end >= today).map(x => x.end).sort().pop();
  if (!end) return fallback;
  return mean <= end ? 0 : Math.max(1, Math.ceil(workDays(end, mean) / v.days.n));
}
// Sprints terminés, du plus ancien au plus récent (date de fin, sinon nom : « Sprint 9 » avant « Sprint 10 »),
// avec les points des tickets terminés dont c'est le dernier sprint
function fcHistory() {
  const m = new Map();
  Object.values(S.issues).forEach(i => {
    if (i.subtask || !Array.isArray(i.sprints)) return;
    i.sprints.filter(s => s.state === 'closed').forEach(s => {
      const x = m.get(s.name) || { name: s.name, start: '', end: '', pts: 0 };
      x.start = x.start || s.start || ''; x.end = x.end || s.end || ''; m.set(s.name, x);
    });
    const last = i.sprints[i.sprints.length - 1];
    if (i.cat === 'done' && i.level <= 0 && last && last.state === 'closed' && num(i.sp) !== null) m.get(last.name).pts += num(i.sp);
  });
  // Points calculés comme Jira (tickets lus dans le sprint, S.sprintVel, voir sprintVelocities) quand on les a
  m.forEach(x => { const v = S.sprintVel && S.sprintVel[x.name]; if (typeof v === 'number') { x.pts = v; x.jira = true; } });
  return [...m.values()].sort((a, b) => a.end.localeCompare(b.end) || a.name.localeCompare(b.name, 'fr', { numeric: true }));
}
// Durée d'un sprint : médiane des sprints terminés datés dans Jira, sinon celle des Réglages
function fcDays(hist) {
  const d = hist.filter(x => x.start && x.end).map(x => workDays(x.start, x.end)).filter(n => n > 0).sort((a, b) => a - b);
  if (d.length) return { n: d[Math.floor(d.length / 2)], jira: true };
  return { n: Math.max(1, Math.round(+FC().weeks) || 2) * 5, jira: false };
}
// Vélocité utilisée : { avg (points par sprint), src: 'history' | 'manual' | null, … } ; une seule valeur, la moyenne
function fcVelocity() {
  if (isKanban()) return kbVelocity();   // équipe Kanban : débit en tickets par semaine (kanban.js)
  const f = FC(), hist = fcHistory(), n = Math.max(1, Math.round(+f.sprints) || 3), used = hist.slice(-n), days = fcDays(hist);
  const manual = fcNum(f.vel);
  const auto = used.some(x => x.pts > 0);
  if (f.source !== 'manual' && auto) return { src: 'history', avg: used.reduce((a, x) => a + x.pts, 0) / used.length, used, days };
  if (manual) return { src: 'manual', fallback: f.source !== 'manual', avg: manual, days };
  return { src: null, days };
}
// Réglages de la prévision : forme contrôlée au chargement (état ancien, sauvegarde, synchronisation). Les anciennes
// saisies basse / haute (`low` / `high`) deviennent la vélocité moyenne saisie `vel` : leur moyenne si les deux existent,
// sinon celle qui existe ; une `vel` déjà saisie est gardée.
function fcClean(f) {
  const o = f && typeof f === 'object' && !Array.isArray(f) ? f : {}, def = DEFAULT_SETTINGS.forecast;
  const lo = fcNum(o.low), hi = fcNum(o.high), cur = fcNum(o.vel);
  const out = Object.assign({}, def, o);
  delete out.low; delete out.high;
  out.vel = cur || (lo && hi ? (lo + hi) / 2 : lo || hi || null);
  out.source = out.source === 'manual' ? 'manual' : 'auto';
  out.sprints = Math.max(1, Math.round(+out.sprints) || def.sprints);
  out.weeks = Math.max(1, Math.round(+out.weeks) || def.weeks);
  out.targets = out.targets && typeof out.targets === 'object' && !Array.isArray(out.targets) ? out.targets : {};
  return out;
}
// Parent le plus proche de niveau Feature ou au-dessus (null : ticket sans parent)
function fcFeat(i) {
  const seen = new Set([i.key]);
  for (let p = iss(i.parent); p && !seen.has(p.key); p = iss(p.parent)) { seen.add(p.key); if (p.level > 0) return p; }
  return null;
}
// Versions Jira (date de livraison lue avec les tickets), affichées sous les releases
function fcVersions() {
  const vers = new Map();
  ordered().forEach(i => {
    if (i.subtask) return;
    (i.fixVersions || []).forEach(v => {
      const x = vers.get(v.name) || { id: 'v:' + v.name, kind: 'version', name: v.name, jira: '', items: [] };
      if (isDate(v.date) && v.date > x.jira) x.jira = v.date;
      x.items.push(i); vers.set(v.name, x);
    });
  });
  return [...vers.values()].sort((a, b) => (a.jira || '9999').localeCompare(b.jira || '9999') || a.name.localeCompare(b.name, 'fr', { numeric: true }));
}
// Tickets de travail d'un périmètre (sans doublon)
function fcWork(items) {
  const m = new Map();
  items.forEach(i => (i.level <= 0 ? [i] : leaves(i.key)).forEach(x => { if (!x.subtask) m.set(x.key, x); }));
  return [...m.values()];
}
// Comptes d'une liste de tickets de travail : ouverts, points terminés et restants, non estimés
function fcCount(work) {
  const open = work.filter(i => i.cat !== 'done'), sum = l => l.reduce((a, i) => a + (fcW(i) || 0), 0);
  if (isKanban()) return { work: open, n: work.length, open: open.length, done: work.length - open.length, left: open.length, unest: 0 };
  return { work: open, n: work.length, open: open.length, done: sum(work.filter(i => i.cat === 'done')), left: sum(open), unest: open.filter(i => num(i.sp) === null).length };
}
// Sprints et date probable pour « left » points (depuis aujourd'hui), comparés à la date prévue (r.target)
function fcDates(r, left, v, today) {
  if (!v.src) return Object.assign(r, { light: 'unknown' });
  if (!left) return Object.assign(r, { light: 'noest' });
  // Date en jours ouvrés réels (reste ÷ rythme × durée d'un sprint, arrondi au jour, un jour au moins), pas au sprint entier : elle peut tomber au milieu d'un sprint.
  // Une seule date : r.mean (sprints r.meanN), au rythme moyen (v.avg, la vélocité saisie si elle n'est pas lue dans Jira).
  delete r.gap; delete r.mean; delete r.meanN;
  if (!(v.avg > 0)) return Object.assign(r, { light: 'unknown' });
  r.mean = addWorkDays(today, Math.max(1, Math.ceil(left / v.avg * v.days.n - 1e-9))); r.meanN = fcSprintRank(r.mean, today, v, Math.ceil(left / v.avg));
  // Voyant : écart signé en jours ouvrés entre la date probable et la date prévue (un week-end compte comme le vendredi) :
  // 2 jours ou plus après → En retard ; 1 jour après → À risque ; pile → Dans les temps ; 1 jour ou plus avant → En avance
  if (!r.target) { r.light = 'nodate'; return r; }
  const k = workDays(r.target, r.mean);
  r.light = k >= 2 ? 'late' : k === 1 ? 'risk' : k === 0 ? 'ok' : 'ahead';
  if (k > 0) r.gap = k;
  return r;
}
function fcRow(sc, v, today) {
  const r = Object.assign({ sc, target: sc.jira || (isDate(FC().targets[sc.id]) ? FC().targets[sc.id] : '') }, fcCount(fcWork(sc.items)));
  return fcDates(r, r.left, v, today);
}
// Date probable (points cumulés de relPlan) d'une release ou d'une Epic / Feature : rien si tout est terminé ou si
// les travaux n'ont pas démarré (aucune story en cours ou terminée)
function relDates(r, id, started, v, today) {
  if (r.n && !r.open) return Object.assign(r, { light: 'done' });
  if (!started) return Object.assign(r, { light: 'notstarted' });
  return fcDates(r, r.left ? relPlan().end.get(id) || 0 : 0, v, today);
}
// Une ligne par release, dans l'ordre, et ses Epics / Features rattachées (items) : chacune avec sa date probable,
// comparée à sa date prévue (sa « Date d'échéance » Jira, sinon celle de la release, avec une alerte pour la renseigner
// dans Jira : x.nodue), rangées par date prévue (puis ordre du
// backlog ; sans date à la fin). La release n'a de date probable que si
// toutes ses Epics / Features ayant du travail ouvert ont démarré.
function relRows(v, today) {
  const of = relModel().of, plan = relPlan(), all = ordered().filter(i => !i.subtask && i.level <= 0);
  return S.slices.map(s => {
    const work = all.filter(i => (of.get(i.key) || {}).id === s.id), target = relDate(s), closed = relClosed(s);
    const items = relItems(s.id).map(i => {
      const own = isDate(i.due) ? i.due : '';
      const x = Object.assign({ i, own, target: own || target, frozen: relFrozen(i) }, fcCount(work.filter(w => of.get(w.key).by.key === i.key)));
      // Release clôturée : la clôture exige tout terminé ; du travail ouvert vient donc d'un ticket rouvert dans Jira
      // après la livraison (signalé, la release reste clôturée, ce travail n'est pas prévu)
      if (closed) x.light = x.open ? 'reopened' : 'done'; else relDates(x, i.key, plan.started.has(i.key), v, today);
      // Alerte : Epic / Feature non terminée sans « Date d'échéance » dans Jira (release encore ouverte)
      x.nodue = !own && !closed && x.light !== 'done' && i.cat !== 'done';
      return x;
    }).sort((a, b) => (a.target || '9999').localeCompare(b.target || '9999'));
    const r = Object.assign({ sc: { id: 's:' + s.id, kind: 'release', name: s.name, rel: s }, items, target, delivered: s.delivered }, fcCount(work));
    // Terminée seulement une fois clôturée par le PO ; toutes ses Epics / Features terminées : « Prête à clôturer »
    // (block : raison pour laquelle elle ne peut pas encore être clôturée)
    if (closed) return Object.assign(r, { light: 'done' });
    r.block = relCloseBlock(s.id);
    if (!items.length) return Object.assign(r, { light: 'empty' });
    if (items.every(x => x.frozen || (x.n && !x.open))) return Object.assign(r, { light: 'ready' });
    return relDates(r, r.sc.id, !items.some(x => x.open && x.light === 'notstarted'), v, today);
  });
}
function fcVelHTML(v) {
  if (isKanban()) return v.src ? `<div><b>Débit moyen ${esc(kbRate(v.avg))}</b></div><div class="muted">Tickets terminés (stories, bugs, tâches) chaque semaine sur les ${v.used.length} dernières semaines complètes, d’après leur date de clôture dans Jira : de ${v.th.min} à ${v.th.max}. Chaque ticket ouvert compte pour un.</div>`
    : '<div><b>Débit inconnu</b> : aucun ticket terminé ces dernières semaines, les dates ne peuvent pas être calculées.</div>';
  const days = `sprints de ${v.days.n} jours (${v.days.jira ? 'dates des sprints Jira' : 'durée saisie dans la Configuration'})`;
  const set = '<button class="link" data-act="fc-settings">Configuration</button>';
  const pace = () => `<b>Vélocité moyenne ${fcPts(v.avg)} points par sprint</b>`;
  if (v.src === 'history') {
    const n = v.used.length;
    return `<div>${pace()}</div>
      <div class="muted">Points des tickets terminés ${v.used.every(x => x.jira) ? 'lus dans les sprints Jira, comme le rapport de vélocité, ' : ''}sur ${n > 1 ? `les ${n} derniers sprints terminés` : 'le dernier sprint terminé'} : ${v.used.map(x => `${esc(x.name)} : ${fcPts(x.pts)}`).join(' · ')} · ${days} · ${set}</div>`;
  }
  if (v.src === 'manual') return `<div>${pace()}, saisie dans la Configuration</div>
    <div class="muted">${v.fallback ? 'Faute d’historique des sprints exploitable (champ Sprint associé, tickets terminés et estimés lus dans Jira). ' : ''}${days} · ${set}</div>`;
  return `<div><b>Vélocité inconnue</b> : les dates ne peuvent pas être calculées, les points restent affichés.</div>
    <div class="muted">${FC().source === 'manual' ? 'Saisissez-la' : 'Pas d’historique des sprints exploitable (associez le champ « Sprint » dans la Configuration et lisez les tickets terminés), ou saisissez-la'} dans ${set}.</div>`;
}
// D'où viennent les tickets ouverts d'une version : regroupés par feature (parent de niveau Feature ou au-dessus)
function fcFromHTML(r) {
  if (!r.work.length) return '';
  const g = new Map();
  r.work.forEach(i => { const f = fcFeat(i), k = f ? f.key : ''; const x = g.get(k) || { f, n: 0 }; x.n++; g.set(k, x); });
  const feats = [...g.values()].filter(x => x.f), solo = g.get('');
  const plural = (n, w) => `${n} ${w}${n > 1 && !/[sx]$/i.test(w) ? 's' : ''}`;
  const types = new Map(); feats.forEach(x => types.set(x.f.type, (types.get(x.f.type) || 0) + 1));
  const parts = [...[...types].map(([t, n]) => esc(plural(n, t))), solo ? `${solo.n} sans parent` : ''].filter(Boolean);
  const li = x => `<li><button class="link" data-act="open" data-key="${esc(x.f.key)}">${esc(x.f.key)}</button> ${esc(short(x.f.summary, 60))}
    <span class="muted">· ${x.n} ouvert${x.n > 1 ? 's' : ''}</span></li>`;
  const soloLi = solo ? `<li>${solo.n} ticket${solo.n > 1 ? 's' : ''} sans parent</li>` : '';
  return `<details class="fc-from"><summary>${parts.join(' · ')}</summary><ul>${feats.map(li).join('')}${soloLi}</ul></details>`;
}
// Choix « + Ajouter » d'une release : Epics / Features ouvertes sans rattachement propre, par type (du plus haut niveau)
// Release clôturée : Epics / Features terminées seulement (corriger une fausse manipulation)
function relAddHTML(s) {
  const closed = relClosed(s), of = relModel().of, c = ordered().filter(i => !i.subtask && i.level >= 1 && (closed ? relItemDone(i) : i.cat !== 'done') && !relOwn(i.key));
  if (!c.length) return '';
  const by = new Map(); c.forEach(i => { if (!by.has(i.type)) by.set(i.type, []); by.get(i.type).push(i); });
  const opt = i => { const r = of.get(i.key); return `<option value="${esc(i.key)}">${esc(`${i.key} · ${short(i.summary, 50)}${r ? ` (dans ${relById(r.id).name} par ${r.by.key})` : ''}`)}</option>`; };
  return `<select class="fc-addsel" data-fcadd="${esc(s.id)}" aria-label="${esc('Ajouter à la release ' + s.name)}"><option value="">+ Ajouter une ${esc(relBigLabel())}</option>
    ${typesPresent().filter(t => by.has(t.name)).map(t => `<optgroup label="${esc(t.name)}">${by.get(t.name).map(opt).join('')}</optgroup>`).join('')}</select>`;
}
function forecastHTML() {
  const head = '';   // titre porté par l'en-tête de l'onglet Releases (viewReleases)
  const kb = isKanban();
  if (!J().fields.sp && !kb) return `<section class="panel" id="forecast">${head}<div class="hint">Associez le champ « Story points » (Configuration › Champs Jira utilisés) puis relisez le backlog : la prévision repose sur les estimations.</div></section>`;
  const v = fcVelocity(), today = todayS(), rels = relRows(v, today), all = fcVersions().map(sc => fcRow(sc, v, today));
  const vers = all.filter(r => r.open), doneV = all.filter(r => !r.open && r.n).length;
  const dd = s => s ? frDate(s) : '';
  const cell = (c, html, cls = '', tip = '') => `<td data-c="${c}"${cls ? ` class="${cls}"` : ''}${tip ? ` title="${esc(tip)}"` : ''}>${html}</td>`;
  const sm = (html, cls = '') => `<div class="fc-sm${cls ? ' ' + cls : ''}">${html}</div>`;
  const nb = n => n > 1 ? 's' : '';
  // Chaque chiffre avec son unité (« 1 ticket ouvert », « 0 pt », « 19 pts ») ; zéro en gris
  const ptsU = n => kb ? `${n}&nbsp;ticket${nb(n)}` : `${fcPts(n)}&nbsp;pt${n >= 2 ? 's' : ''}`;
  const tk = (n, adj) => `${n}&nbsp;ticket${nb(n)} ${adj}${nb(n)}`;
  // Avancement : tickets terminés sur le total (barre, puis texte : l'information ne tient pas qu'à la couleur), points terminés
  const prog = r => {
    if (!r.n) return cell('prog', '<span class="muted">–</span>', '', 'Aucun ticket');
    const d = r.n - r.open, pc = Math.round(d / r.n * 100);
    return cell('prog', `<div><b>${d}</b>&nbsp;/ ${r.n}&nbsp;ticket${nb(r.n)} terminé${nb(r.n)}</div><span class="fc-bar" aria-hidden="true"><i style="width:${pc}%"></i></span>${sm(r.done ? `${ptsU(r.done)} terminé${r.done >= 2 ? 's' : ''}` : '0&nbsp;pt terminé')}`);
  };
  // Reste : points des tickets ouverts, nombre de tickets ouverts, dont sans estimation (non comptés)
  const rest = r => {
    if (!r.n) return cell('rest', '<span class="muted">–</span>', 'num', 'Aucun ticket');
    if (!r.open) return cell('rest', `<span class="muted">0&nbsp;pt</span>${sm('rien d’ouvert')}`, 'num');
    const pct = Math.round(r.unest / r.open * 100);
    return cell('rest', `${r.left ? ptsU(r.left) : '<span class="muted">0&nbsp;pt</span>'}${sm(tk(r.open, 'ouvert'), 'fc-nw')}${r.unest ? sm(`dont ${r.unest} sans estimation`, pct >= 20 ? 'fc-warn' : '') : ''}`, 'num',
      r.unest ? `${r.unest} ticket${nb(r.unest)} ouvert${nb(r.unest)} sans story points (${pct} %) : non compté${nb(r.unest)}, la date probable est donc optimiste` : '');
  };
  // Release : pas d'avancement chiffré (propre aux Epics / Features), seulement une barre, moyenne de l'avancement de ses
  // Epics / Features (une terminée compte pour 100 %) ; pleine une fois clôturée, absente sans Epic / Feature rattachée
  const relProg = (r, hist) => {
    if (!r.items.length) return cell('prog', '');
    const pc = r.delivered ? 100 : Math.round(r.items.reduce((a, x) => a + (relItemDone(x.i) ? 100 : x.n ? (x.n - x.open) / x.n * 100 : 0), 0) / r.items.length);
    const lbl = `Avancement des ${relBigLabel().split(' / ').map(t => t + 's').join(' / ')}${r.delivered ? ' : release livrée' : ''} : ${pc} %`;
    return cell('prog', `<button type="button" class="link fc-burnbtn" data-act="rel-burn" data-id="${esc(r.sc.rel.id)}" aria-expanded="${relBurnOpen.has(r.sc.rel.id)}" title="${hist ? 'Afficher ou masquer les Epics / Features de la release' : 'Afficher ou masquer le burnup de la release'}"><span class="fc-bar fc-relbar" role="img" aria-label="${esc(lbl)}" title="${esc(lbl + (r.delivered ? '' : ' (moyenne de leur avancement, une terminée compte pour 100 %)') + (hist ? ' : cliquez pour ses Epics / Features' : ' : cliquez pour le burnup'))}" data-pct="${pc}"><i style="width:${pc}%"></i></span></button>`);
  };
  // Pas de date probable : un tiret, et pourquoi en infobulle
  const NODATE = { done: 'Tout est terminé', unknown: kb ? 'Débit inconnu : aucun ticket terminé ces dernières semaines' : 'Vélocité inconnue : voir « Configuration » au-dessus du tableau', noest: 'Aucun point restant estimé',
    empty: 'Aucune Epic / Feature rattachée', ready: 'Toutes ses Epics / Features sont terminées' };
  const REL_DATE = 'Fin de tout son travail réuni : celui de toutes ses Epics / Features, après le travail restant des releases qui la précèdent. Chaque Epic / Feature est comptée seule, depuis le début de la release : elle peut être en avance alors que la release est en retard.';
  const fin = (r, tip = '') => {
    if (r.light === 'notstarted') return cell('date', '<span class="muted fc-ns">Travaux non démarrés</span>', '', 'Aucune story en cours ou terminée : pas de date probable tant que les travaux n’ont pas démarré');
    if (r.mean === undefined) return cell('date', '<span class="muted">–</span>', '', NODATE[r.light] || '');
    return cell('date', `${dd(r.mean)}${sm(`dans ${fcSprintWord(r.meanN)}`)}`, '', tip || 'Au rythme moyen de l’équipe');
  };
  // Date prévue : sa source en infobulle (pas de « (Jira) » répété)
  const jiraDate = (d, tip) => `<span title="${esc(tip)}">${dd(d)}</span>`;
  const target = r => {
    if (r.sc.kind === 'version') return r.sc.jira ? jiraDate(r.sc.jira, 'Date de la version dans Jira')
      : `<input type="date" class="f-input" data-fcdate="${esc(r.sc.id)}" value="${esc(r.target)}" aria-label="${esc('Date prévue : ' + r.sc.name)}">`;
    const s = r.sc.rel, jira = !isDate(s.date) && relJiraDate(s);
    return `<input type="date" class="f-input" data-reldate="${esc(s.id)}" value="${esc(s.date)}" aria-label="${esc('Date prévue : ' + s.name)}">${jira ? `<div class="muted fc-jira" title="Date de la version Jira du même nom, faute de date saisie">(Jira : ${dd(jira)})</div>` : ''}`;
  };
  const tips = { ready: 'Toutes ses Epics / Features sont terminées : clôturez-la en saisissant sa date de livraison (« Clôturer »)' };
  const REOPENED = 'Ticket rouvert dans Jira après la livraison : la release reste clôturée et ce travail n’est pas prévu. Rattachez l’Epic / Feature à une autre release pour le prévoir.';
  const light = (r, extra = '') => {
    if (r.light === 'reopened') return cell('state', `<span class="fc-nodue fc-reopened" title="${esc(REOPENED)}">${ico('warn')} Rouverte après livraison</span>`);
    const tip = tips[r.light] || (r.unest ? `Prévision optimiste : ${r.unest} ticket${r.unest > 1 ? 's' : ''} sans estimation ne ${r.unest > 1 ? 'sont' : 'est'} pas compté${r.unest > 1 ? 's' : ''}` : '');
    const gap = r.gap ? `<div class="muted fc-gapnow" title="Écart en jours ouvrés entre la date prévue et la date probable au rythme moyen de l’équipe">+${esc(plural(r.gap, 'jour ouvré', 'jours ouvrés'))} après l’échéance</div>` : '';
    return cell('state', `<span class="fc-light ${r.light}"${tip ? ` title="${esc(tip)}"` : ''}>${esc(FC_LIGHTS[r.light])}${r.unest && r.mean !== undefined ? ' *' : ''}</span>${gap}${extra}`);
  };
  // Version Jira : tous ses chiffres
  const tr = r => `<tr data-fc="${esc(r.sc.id)}" data-light="${r.light}">
      ${cell('name', `Version <b>${esc(r.sc.name)}</b>${fcFromHTML(r)}`)}
      ${prog(r)}${rest(r)}${fin(r)}${cell('target', target(r))}${light(r)}
    </tr>`;
  // Release : barre d'avancement de ses Epics / Features (sans chiffre), sa date probable (fin de tout son travail réuni), sa date prévue, son voyant
  const relHead = r => `<tr data-fc="${esc(r.sc.id)}" data-light="${r.light}" class="fc-rel">
      ${cell('name', `<div class="fc-relname"><button type="button" class="link fc-burntoggle" data-act="rel-burn" data-id="${esc(r.sc.rel.id)}" aria-expanded="${relBurnOpen.has(r.sc.rel.id)}" title="Burnup de la release : périmètre et Epics / Features terminées au fil du temps">${ico('caret')}<b>${esc(r.sc.name)}</b></button>${r.delivered ? '' : `<button class="btn small${r.light === 'ready' ? ' primary' : ''}" data-act="rel-close" data-id="${esc(r.sc.rel.id)}"
        title="${esc(r.block ? `Clôture impossible : ${r.block}` : 'Saisir sa date de livraison : la release passe à « Terminée » ; ensuite, seule une Epic / Feature terminée peut y être rattachée')}"${r.block ? ' disabled' : ''}>Clôturer</button>`}</div>`)}${relProg(r)}${cell('rest', '', 'num')}
      ${r.delivered ? cell('date', `<b class="fc-deliv">Livrée le ${dd(r.delivered)}</b>${r.open ? `<div class="fc-nodue fc-reopened" title="${esc(REOPENED)}">${ico('warn')} ${r.open} ticket${r.open > 1 ? 's' : ''} rouvert${r.open > 1 ? 's' : ''} après livraison</div>` : ''}`)
        : fin(r, REL_DATE)}${cell('target', target(r))}${light(r)}
    </tr>`;
  // Sous-ligne d'une Epic / Feature rattachée : avancement, reste, date probable, date prévue (« Date d'échéance » lue dans
  // Jira ; absente : alerte, et celle de la release pour le voyant), voyant ; changer de release ou retirer
  const itemTarget = x => x.own ? jiraDate(x.own, 'Date d’échéance lue dans Jira')
    : `${x.nodue ? `<span class="fc-nodue" title="${esc('Renseignez le champ « Date d’échéance » de ' + x.i.key + ' dans Jira, puis relisez le backlog')}">${ico('warn')} Échéance à renseigner dans Jira</span>` : '<span class="muted">–</span>'}${x.target ? `<div class="muted fc-jira" title="Date prévue de la release, faute de date d’échéance dans Jira">(release : ${dd(x.target)})</div>` : ''}`;
  // Epic / Feature terminée : fond vert, « Reste » vide, menu inactif et pas de « Retirer » (rattachement figé)
  const itemTr = (x, s) => `<tr class="fc-sub${x.frozen ? ' fc-done' : ''}" data-fcitem="${esc(x.i.key)}" data-light="${x.light}">
      ${cell('name', `<div class="fc-item">${typeBadge(x.i)} <button class="link" data-act="open" data-key="${esc(x.i.key)}">${esc(x.i.key)}</button> <span class="fc-title" title="${esc(x.i.summary)}">${esc(short(x.i.summary, 60))}</span></div>
        <div class="fc-acts"><select data-fcrel="${esc(x.i.key)}" aria-label="${esc('Release de ' + x.i.key)}"${x.frozen ? ` disabled title="${esc(REL_FROZEN)}"` : ''}>${relOptions(s.id, 'Sans release')}</select>
        ${x.frozen ? `<span class="muted fc-frozen">${esc(REL_FROZEN)}</span>` : `<button class="btn small" data-act="rel-del" data-key="${esc(x.i.key)}">Retirer</button>`}</div>`)}
      ${prog(x)}${relItemDone(x.i) ? cell('rest', '', 'num') : rest(x)}${fin(x)}
      ${cell('target', itemTarget(x))}
      ${light(x, relDoneInfo(x.i))}</tr>`;
  // Release clôturée : « + Ajouter » limité aux Epics / Features terminées (relAddHTML), ligne absente s'il n'y en a pas
  const COLS = 6;
  const relTr = r => `${relHead(r)}${relBurnOpen.has(r.sc.rel.id) ? `<tr class="fc-burn" data-burn="${esc(r.sc.rel.id)}"><td colspan="${COLS}">${relBurnHTML(r.sc.rel.id)}</td></tr>` : ''}${r.items.map(x => itemTr(x, r.sc.rel)).join('')}${r.delivered && r.items.length && !relAddHTML(r.sc.rel) ? ''
    : `<tr class="fc-add${r.items.length ? '' : ' fc-add-empty'}" data-rel="${esc(r.sc.rel.id)}"><td colspan="${COLS}">${r.items.length ? '' : `<span class="muted">Aucune ${esc(relBigLabel())} rattachée : ${relAddHTML(r.sc.rel) ? 'rattachez-en une pour obtenir sa date probable.' : 'toutes sont déjà dans une release.'}</span> `}${relAddHTML(r.sc.rel)}</td></tr>`}`;
  const grp = t => `<tr class="grp"><td colspan="${COLS}"><b>${t}</b></td></tr>`;
  // Livrées : une ligne compacte (caret, nom, « Livrée le … », écart en jours ouvrés d'après la date saisie, nombre d'Epics / Features) ;
  // Epics / Features seulement caret déplié (relBurnOpen ; une livrée n'a plus de burnup) ; « Rouvrir… » efface la date de livraison (relSetDelivered)
  const bigN = n => n ? `${n} ${n > 1 ? relBigLabel().split(' / ').map(t => t + 's').join(' / ') : relBigLabel()}` : `aucune ${relBigLabel()}`;
  const doneTr = r => { const id = r.sc.rel.id, open = relBurnOpen.has(id);
    return `<tr data-fc="${esc(r.sc.id)}" data-light="${r.light}" class="fc-rel fc-relhist">
      ${cell('name', `<div class="fc-relname"><button type="button" class="link fc-burntoggle" data-act="rel-burn" data-id="${esc(id)}" aria-expanded="${open}" title="Afficher ou masquer les Epics / Features de la release" aria-label="${esc(r.sc.name + ' : Epics / Features')}">${ico('caret')}<b>${esc(r.sc.name)}</b></button>
        <button class="btn small" data-act="rel-reopen" data-id="${esc(id)}" title="Effacer la date de livraison : la release redevient ouverte (rien n’est écrit dans Jira)">Rouvrir…</button><span class="muted fc-histn">${esc(bigN(r.items.length))}</span></div>`)}${relProg(r, true)}${cell('rest', '', 'num')}
      ${cell('date', `<b class="fc-deliv">Livrée le ${dd(r.delivered)}</b><span class="muted fc-gap"> · ${esc(relGapTxt(r))}</span>`)}${cell('target', target(r))}${light(r)}
    </tr>${open ? `${r.items.map(x => itemTr(x, r.sc.rel)).join('')}${relAddHTML(r.sc.rel) ? `<tr class="fc-add" data-rel="${esc(id)}"><td colspan="${COLS}">${relAddHTML(r.sc.rel)}</td></tr>` : ''}` : ''}`; };
  const hist = rels.filter(relInHist).sort((a, b) => b.delivered.localeCompare(a.delivered) || S.slices.indexOf(b.sc.rel) - S.slices.indexOf(a.sc.rel)), current = rels.filter(r => !relInHist(r));
  const histOpen = relHistIsOpen();
  const histHead = hist.length ? `<tr class="grp fc-histhead"><td colspan="${COLS}"><button type="button" class="link fc-histbtn" data-act="rel-hist" aria-expanded="${histOpen}" aria-controls="fc-hist">${ico('caret')}<b>Livrées (${hist.length})</b></button></td></tr>` : '';
  const none = rels.length && !current.length ? `<tr class="fc-nocur"><td colspan="${COLS}" class="empty">Aucune release en cours : toutes sont livrées.</td></tr>` : '';
  const rows = rels.length ? grp('Releases') + current.map(relTr).join('') + none + histHead : '';
  const histRows = hist.map(doneTr).join('');
  const versRows = vers.length ? grp('Versions Jira') + vers.map(tr).join('') : '';
  const histSum = hist.length ? `<p class="muted fc-histsum" id="fc-histsum">${current.length} en cours · ${hist.length} livrée${hist.length > 1 ? 's' : ''} · dernière livrée le ${dd(hist[0].delivered)}</p>` : '';
  // Alerte au-dessus du tableau : Epics / Features rattachées, non terminées, sans « Date d'échéance » dans Jira
  const nodue = rels.flatMap(r => r.items).filter(x => x.nodue);
  const nodueHTML = nodue.length ? `<div class="warnbox fc-nodue-box"><b>${nodue.length} ${esc(relBigLabel())} sans « Date d’échéance » dans Jira</b> : renseignez-la dans Jira, puis relisez le backlog. En attendant, la date prévue de sa release sert au voyant.
      <div>${nodue.map(x => `<button class="link" data-act="open" data-key="${esc(x.i.key)}">${esc(x.i.key)}</button> ${esc(short(x.i.summary, 40))}`).join(' · ')}</div></div>` : '';
  // En-têtes : explication en infobulle (soulignés en pointillés)
  const th = (t, tip = '', isNum = false, c = '') => `<th${c ? ` data-c="${c}"` : ''} ${isNum || tip ? ` class="${[isNum ? 'num' : '', tip ? 'th-help' : ''].join(' ').trim()}"` : ''}${tip ? ` title="${esc(tip)}"` : ''}>${t}</th>`;
  const lg = (l, t) => `<li><span class="fc-light ${l}">${esc(FC_LIGHTS[l])}</span> ${t}</li>`;
  return `<section class="panel" id="forecast">${head}
    <p class="sub">Rattachez vos Epics / Features à une release (MVP, Release 2…) : Prism estime leur date de fin probable au rythme de l’équipe et la compare à la date prévue.
      <button class="btn small" data-act="sm-slices">Gérer les releases</button></p>
    <details class="fc-legend-box"${fcLegendIsOpen() ? ' open' : ''}><summary>Légende des voyants</summary>
    <ul class="fc-legend">
      ${lg('ahead', 'fin probable au moins 1 jour ouvré avant la date prévue')}
      ${lg('ok', 'fin probable pile à la date prévue')}
      ${lg('risk', 'fin probable 1 jour ouvré après la date prévue')}
      ${lg('late', 'fin probable 2 jours ouvrés ou plus après la date prévue')}
      ${lg('nodate', '(gris) pas de date prévue, travaux non démarrés, vélocité inconnue, rien d’estimé ou rien de rattaché')}
      ${lg('ready', 'toutes ses Epics / Features sont terminées : « Clôturer » pour saisir sa date de livraison')}
      ${lg('done', 'release clôturée (« Livrée le … ») ; fond vert : Epic / Feature terminée, rattachement figé')}
    </ul></details>
    ${kb ? '' : '<p class="muted fc-note">* Des tickets ouverts n’ont pas de story points : ils ne sont pas comptés, la date est donc trop optimiste.</p>'}
    <div class="hint fc-vel">${fcVelHTML(v)}</div>
    <details class="fc-origin muted"><summary>Comment c’est calculé ?</summary>
      <ul>
        <li>Rattachement : ici, dans le détail d’un ticket ou sur la frise. Une Epic rattachée emmène ses Features : elles la suivent, sauf celles rattachées à une autre release.</li>
        <li>Chiffres par Epic / Feature. La ligne de la release n’a pas d’avancement chiffré : une barre seule, moyenne de l’avancement de ses Epics / Features (une terminée compte pour 100 %). Sa date probable est la fin de tout son travail réuni : elle peut être en retard alors que chacune de ses Epics / Features, comptée seule, est en avance.</li>
        <li>Date prévue d’une release : celle saisie, sinon celle de la version Jira du même nom (jalon sur la roadmap). Date prévue d’une Epic / Feature : son champ « Date d’échéance » dans Jira ; s’il est vide, une alerte demande de le renseigner, et celle de sa release sert en attendant.</li>
        <li>Date probable : seulement une fois les travaux démarrés (au moins une story de sa ligne en cours ou terminée) ; sinon « Travaux non démarrés », sans barre estimée sur la frise.
          Une release dont une Epic / Feature n’a pas démarré n’a pas de date probable non plus.</li>
        <li>Les releases s’enchaînent dans l’ordre : chacune attend le travail restant de celles qui la précèdent, même non démarré. Dans une release, les Epics / Features sont indépendantes : chacune part du début de sa release avec son seul travail ; la release finit avec tout son travail.</li>
        <li>Une release n’est jamais terminée toute seule : quand toutes ses Epics / Features sont terminées, elle est « Prête à clôturer ». « Clôturer » (ou « Gérer les releases », ou un clic sur son jalon) enregistre sa date de livraison : « Terminée », jalon à cette date ; seule une Epic / Feature terminée peut encore y être rattachée, après confirmation (fausse manipulation). La clôture est refusée tant qu’une de ses Epics / Features est ouverte, ou si aucune n’y est rattachée. Un ticket rouvert dans Jira après la livraison est signalé (« ${ico('warn')} Rouverte après livraison ») : la release reste clôturée et ce travail ne retarde pas les releases suivantes. Effacer la date de livraison rouvre la release (« Rouvrir… » sur sa ligne).</li>
        <li>Les releases livrées (clôturées) sont rangées dans la section « Livrées (n) », repliée par défaut (choix mémorisé sur ce poste), de la plus récente à la plus ancienne ; l’écart avec la date prévue est compté en jours ouvrés d’après la date de livraison saisie. Une release clôturée dont une Epic / Feature a été rouverte reste dans la liste principale. Les menus de rattachement ne proposent plus les releases livrées.</li>
        <li>Une Epic / Feature terminée garde sa release (fond vert) : son rattachement est figé.</li>
        <li>Burnup : la flèche devant le nom d’une release (ou sa barre) le déplie. Il compte des Epics / Features, jamais des tickets ni des points : le périmètre monte le jour du rattachement, le terminé à la date de clôture Jira. Une Epic / Feature retirée ne laisse pas de trace.</li>
        <li>Versions Jira (champ fixVersion des tickets) : pour information, chacune comptée depuis aujourd’hui.</li>
      </ul>
    </details>
    ${nodueHTML}${histSum}
    <div class="tablewrap"><table class="grid fc-table">
      <thead><tr>${th('Périmètre', 'Release et ses Epics / Features rattachées, ou version Jira')}${th('Avancement', 'Tickets terminés (stories, bugs, tâches) sur le total, et leurs points', false, 'prog')}${th('Reste', 'Points des tickets ouverts ; ceux sans estimation ne sont pas comptés (date alors optimiste)', true, 'rest')}
        ${th('Fin probable', `Date probable au rythme moyen de l’équipe, et ${kb ? 'semaines' : 'sprints'} restants depuis aujourd’hui, avec le travail restant des releases qui précèdent`, false, 'date')}${th('Date prévue', 'Release : saisie ici, sinon date de la version Jira du même nom. Epic / Feature : sa « Date d’échéance » Jira. Version : sa date dans Jira, sinon saisie ici', false, 'target')}${th('Voyant', 'Fin probable comparée à la date prévue (voir la légende)', false, 'state')}</tr></thead>
      <tbody>${rows || versRows ? rows : `<tr><td colspan="${COLS}" class="empty">Aucune release à prévoir pour l’instant.<br>Créez vos releases (MVP, Release 2…) avec « Gérer les releases » puis rattachez-y vos Epics / Features ;
        ou, dans Jira, renseignez une version (fixVersion) sur des tickets puis relisez le backlog.</td></tr>`}</tbody>
      ${hist.length ? `<tbody id="fc-hist"${histOpen ? '' : ' hidden'}>${histRows}</tbody>` : ''}
      ${versRows ? `<tbody>${versRows}</tbody>` : ''}
    </table></div>
    ${doneV ? `<p class="muted">${doneV} version${doneV > 1 ? 's' : ''} terminée${doneV > 1 ? 's' : ''} masquée${doneV > 1 ? 's' : ''}.</p>` : ''}
  </section>`;
}
// Réglages (onglet Réglages) : source et paramètres de la vélocité
function fcSettingsHTML() {
  const f = FC(), v = x => x === null || x === undefined ? '' : esc(x);
  return `<section class="panel" id="fc-settings">
    <h2>Prévision de release</h2>
    <p class="sub">Tableau de prévision de l’onglet Releases. Par défaut, la vélocité vient de l’historique des sprints lu dans Jira (points des tickets terminés, champ « Sprint » associé) ; la vélocité saisie ici sert quand cet historique manque, ou toujours si vous la choisissez.</p>
    <div class="grid3">
      <div><label class="f">Vélocité utilisée</label><select class="f-input" data-fc="source">
        <option value="auto" ${f.source !== 'manual' ? 'selected' : ''}>Historique des sprints Jira (sinon la vélocité saisie)</option>
        <option value="manual" ${f.source === 'manual' ? 'selected' : ''}>Vélocité saisie ci-dessous</option></select></div>
      <div><label class="f">Sprints terminés pris en compte (les plus récents)</label><input type="number" min="1" max="20" class="f-input" data-fc="sprints" value="${v(f.sprints)}"></div>
      <div><label class="f">Durée d’un sprint (semaines), si Jira ne donne pas les dates des sprints</label><input type="number" min="1" max="8" class="f-input" data-fc="weeks" value="${v(f.weeks)}"></div>
    </div>
    <div class="grid3">
      <div><label class="f">Vélocité moyenne saisie (points par sprint)</label><input type="number" min="0" step="any" class="f-input" data-fc="vel" value="${v(f.vel)}"></div>
    </div>
  </section>`;
}
function fcSet(k, value) {
  const f = FC();
  if (k === 'source') f.source = value === 'manual' ? 'manual' : 'auto';
  else if (k === 'sprints') f.sprints = Math.max(1, Math.round(+value) || 3);
  else if (k === 'weeks') f.weeks = Math.max(1, Math.round(+value) || 2);
  else if (k === 'vel') f.vel = fcNum(String(value).replace(',', '.'));
  save(); toast('Réglage enregistré', 'ok');
}
function fcSetTarget(id, value) {
  const t = FC().targets = FC().targets || {};
  if (isDate(value)) t[id] = value; else delete t[id];
  save(); render();
}

/* ---------------------------- Onglet Releases ---------------------------- */
// La prévision de release (forecastHTML, section #forecast, inchangée) sous l'en-tête de l'onglet : lien vers la frise et aide
const relHelpBtn = sec => `<button type="button" class="btn small disc-help-btn" data-act="rel-help"${sec ? ` data-sec="${sec}"` : ''} title="Lire la prévision, rattacher, clôturer, ${isKanban() ? 'le débit' : 'la vélocité'}…">Comment ça marche ?</button>`;
function viewReleases() {
  const o = { title: 'Releases', help: relHelpBtn(''), sub: `Tient-on la release ? Date probable de chaque release et de ses Epics / Features, d’après ${isKanban() ? 'le débit' : 'la vélocité'}, comparée à la date prévue.` };
  if (!S.order.length) return pageNeedJira(o);
  return pageHead(Object.assign(o, { actions: goBtn('Voir sur la frise', 'data-act="goto" data-tab="roadmap" title="Les releases datées en jalons, les Epics / Features rattachées en bandeaux"') })) + forecastHTML();
}
// Aide « Comment ça marche ? » (fenêtre générique helpModal de discovery.js, comme l'aide de la roadmap) ; contenu statique, libellés alignés sur l'onglet
function relHelpSections() {
  const tip = html => `<p class="disc-help-tip">${html}</p>`;
  return [
    ['forecast', 'Tient-on la release ?', `<p>Une ligne par release (MVP, Release 2…), même vide : une barre d’avancement sans chiffre (moyenne de ses Epics / Features, une terminée comptant pour 100 %), sa date probable (fin de toutes ses Epics / Features), sa date prévue et son voyant. Dessous, une sous-ligne par Epic / Feature rattachée porte les chiffres : US ouvertes / total, points terminés et restants, tickets non estimés, ${isKanban() ? 'semaines' : 'sprints'} restants, date probable, date prévue et voyant. Les versions Jira (fixVersion) suivent, pour information.</p>
      <p>Le voyant compare la date probable à la date prévue : « En avance », « Dans les temps », « À risque », « En retard » (légende au-dessus du tableau). La date probable n’apparaît qu’une fois les travaux démarrés (au moins une story en cours ou terminée), sinon « Travaux non démarrés ».</p>
      <p>Date prévue d’une Epic / Feature : son champ « Date d’échéance » dans Jira. S’il est vide, une alerte demande de le renseigner dans Jira (puis relisez le backlog) ; la date prévue de sa release sert en attendant.</p>`, 'Lire'],
    ['attach', 'Rattacher', `<p>Créez vos releases avec « Gérer les releases » (dans l’ordre où elles seront livrées), puis rattachez-y vos Epics / Features : « + Ajouter » sous une release, le menu de la sous-ligne pour en changer, « Retirer » pour l’en sortir. Le rattachement se fait aussi dans le détail du ticket (champ « Release ») ou sur la frise de la Roadmap (menu « Release » au bout de la ligne).</p>
      <p>Une Epic rattachée emmène ses Features, sauf celles rattachées à une autre release ; une story compte dans la release de son Epic / Feature rattachée la plus proche.</p>
      ${tip('« Voir sur la frise » ouvre la Roadmap : une release datée y est un jalon, et ses Epics / Features sont regroupées dans son bandeau.')}`, 'Préparer'],
    ['close', 'Clôturer une release', `<p>Une release n’est jamais terminée toute seule. Toutes ses Epics / Features terminées, elle est « <b>Prête à clôturer</b> » : « Clôturer » demande sa date de livraison. « Clôturer » reste inactif tant qu’une de ses Epics / Features est ouverte (l’infobulle dit combien), ou si aucune n’y est rattachée.</p>
      <p>Clôturée, elle affiche « Livrée le … » et « Terminée » ; seule une Epic / Feature terminée peut encore y être rattachée, après confirmation. Un ticket rouvert dans Jira après la livraison est signalé (« ${ico('warn')} Rouverte après livraison »), sans rouvrir la release. Effacer la date de livraison (« Gérer les releases ») ou « Rouvrir… » sur sa ligne la rouvre.</p>
      <p>Les releases livrées passent dans la section « Livrées (n) », repliée par défaut : un clic sur son titre la déplie (le choix est mémorisé sur ce poste). Chaque livrée tient sur une ligne : date de livraison, écart avec la date prévue en jours ouvrés (d’après la date saisie) et nombre d’Epics / Features ; ses Epics / Features ne s’affichent que lorsqu’on la déplie (une livrée n’a plus de burnup). Une release clôturée dont une Epic / Feature a été rouverte reste dans la liste principale, pour que le signal ne passe pas inaperçu.</p>
      <p>Une Epic / Feature terminée garde sa release : sa ligne est sur fond vert et son rattachement est figé.</p>`, 'Livrer'],
    ['calc', isKanban() ? 'Débit et calcul' : 'Vélocité et calcul', `<p>${isKanban() ? 'Le débit est le nombre de tickets terminés par semaine, lu dans Jira sur les dernières semaines ; chaque ticket ouvert compte pour un.' : 'La vélocité vient de l’historique des sprints lu dans Jira, ou de celle saisie dans la Configuration (« Prévision de release ») ; sa source est indiquée au-dessus du tableau.'} Les releases s’enchaînent dans l’ordre : chacune attend le travail restant de celles qui la précèdent.</p>
      <p>Le détail est dans le tableau lui-même (« Comment c’est calculé ? »). Le même calcul place les barres estimées de la frise.</p>
      ${tip('<b>Rien n’est écrit dans Jira</b> depuis cet onglet : releases, rattachements, dates prévues et dates de livraison restent dans Prism.')}`, 'Livrer'],
  ];
}
function relHelp(start) { helpModal('rel-help', 'Releases : comment ça marche', relHelpSections(), start); }
