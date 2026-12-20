/* Prism — Onglet Sprint review (menu Sprint) : ce qui a été livré, les retours, la suite du produit. */
'use strict';

/* =====================================================================
   Sprint review : le PO présente aux parties prenantes ce qui a été terminé dans le sprint, dit si l'objectif est
   atteint, recueille leurs retours et montre ce que cela change pour les releases. Calculé sur les tickets déjà lus
   (historique du champ « Sprint », statuts, story points), l'engagement figé au sprint planning (S.scrum.plans,
   planning.js) et la prévision de release (relRows, prevision.js, onglet Releases). Le verdict, les notes et les retours restent dans
   Prism (S.scrum.reviews, voir scrumClean dans stockage.js) : rien n'est écrit dans Jira. « Valider la séance » les fige
   (rvLocked) jusqu'à « Rouvrir la séance… » ; les chiffres restent calculés en direct depuis Jira.
   ===================================================================== */
const RV = { sel: null, unit: '', dec: '' };   // sprint affiché ; unité du burndown ('pts', 'tickets', '' : points s'il y en a) ; mesure choisie pour noter une décision
const RV_VERDICT = [['met', 'Atteint'], ['partial', 'En partie'], ['missed', 'Non atteint']];
const RV_KINDS = [['idea', 'Idée pour le backlog'], ['prio', 'Priorité à revoir'], ['note', 'Remarque']];
const rvKind = k => (RV_KINDS.find(x => x[0] === k) || RV_KINDS[2])[1];
const rvReviews = () => S.scrum.reviews;
// Séance validée : r.validatedAt posé (ISO), pas rouverte depuis (r.reopenedAt vide) ; seule la saisie du PO est figée
const rvLocked = r => !!(r && r.validatedAt && !r.reopenedAt);
function rvFrozen() { toast('Séance validée : rouvrez-la pour modifier', 'err'); }
// Après la fermeture d'une confirmation, le focus se perdrait : on le rend au bandeau de la séance
const rvFocusBanner = () => { const b = $('#review-banner'); if (b) b.focus(); };
const rvOf = name => rvReviews().find(r => r.sprint === name) || null;
function rvEnsure(name) {
  let r = rvOf(name);
  if (!r) {
    r = { sprint: name, verdict: '', note: '', feedback: [], carry: [], validatedAt: '', reopenedAt: '' };
    const p = isKanban() && kbPeriods().find(x => x.name === name);   // revue de période : ses dates, pour la retrouver si les périodes changent
    if (p) { r.from = p.start; r.to = p.end; }
    rvReviews().push(r);
  }
  return r;
}
// Sprints que l'on peut passer en revue : celui en cours (la review a lieu le dernier jour), puis les terminés, du plus récent au plus ancien
function rvChoices() {
  if (isKanban()) return kbPeriods();   // équipe Kanban : la période en cours, puis les précédentes (kanban.js)
  const all = [...sprintIndex().values()], by = s => (s.end || '') + '|' + s.name;
  return [...all.filter(s => s.state === 'active'), ...all.filter(s => s.state === 'closed').sort((a, b) => by(b).localeCompare(by(a), 'fr', { numeric: true }))];
}
function rvCur() {
  const l = rvChoices();
  return l.find(s => s.name === RV.sel) || l[0] || null;
}
// Modèle : { s, rev } et les chiffres partagés avec le Suivi du sprint (sprFigures, sprint.js)
const rvModel = s => Object.assign({ s, rev: rvOf(s.name) }, sprFigures(s));

/* ---- Actions ---- */
function rvOpen(name) { RV.sel = name; drawerKey = null; $('#drawer-root').innerHTML = ''; go('review'); }
function rvVerdict(v) {
  const s = rvCur(); if (!s) return;
  if (rvLocked(rvOf(s.name))) return rvFrozen();
  const r = rvEnsure(s.name); r.verdict = r.verdict === v ? '' : RV_VERDICT.some(x => x[0] === v) ? v : ''; save(); render();
}
function rvFbAdd() {
  const s = rvCur(); if (!s) return;
  if (rvLocked(rvOf(s.name))) return rvFrozen();
  const text = $('#rv-fb-text').value.trim(), kind = $('#rv-fb-kind').value, key = $('#rv-fb-key').value.trim().toUpperCase().slice(0, 40);
  if (!text) { toast('Écrivez le retour avant de l’ajouter', 'err'); $('#rv-fb-text').focus(); return; }
  rvEnsure(s.name).feedback.push({ id: uid(), text: text.slice(0, 1000), kind: RV_KINDS.some(x => x[0] === kind) ? kind : 'note', key });
  save(); render();
  const t = $('#rv-fb-text'); if (t) t.focus();
}
function rvFbDel(id) {
  const s = rvCur(), r = s && rvOf(s.name); if (!r) return;
  if (rvLocked(r)) return rvFrozen();
  r.feedback = r.feedback.filter(f => f.id !== id); save(); render();
}
// Décision sur un ticket non terminé : garder, découper ou remettre au backlog (même choix = l'effacer). Notée dans Prism seulement :
// rien n'est écrit dans Jira, « remettre au backlog » ne fait que se retrouver dans la sélection du planning. Fige avec la séance.
function rvCarry(key, choice) {
  const s = rvCur(); if (!s) return;
  if (rvLocked(rvOf(s.name))) return rvFrozen();
  if (!CARRY_CHOICES.some(x => x[0] === choice) || !/^[A-Z][A-Z0-9_]*-\d+$/.test(String(key))) return;
  const r = rvEnsure(s.name), cur = r.carry.find(d => d.key === key);
  if (cur && cur.choice === choice) r.carry = r.carry.filter(d => d !== cur);
  else if (cur) cur.choice = choice;
  else if (r.carry.length >= 200) return toast('Trop de décisions notées pour cette review (200 au plus)', 'err');
  else r.carry.push({ key, choice });
  save(); render();
  const b = $(`[data-act="rv-carry"][data-key="${key}"][data-c="${choice}"]`); if (b) b.focus();
}
function rvUnit(u) { RV.unit = u === 'tickets' ? 'tickets' : 'pts'; render(); }
function rvInput(el) {
  const s = rvCur(); if (!s || el.dataset.rv !== 'note') return;
  if (rvLocked(rvOf(s.name))) return;
  rvEnsure(s.name).note = el.value.slice(0, 4000); saveSoon();
}
function rvChange(el) {
  const k = el.dataset.rv;
  if (k === 'sprint') { RV.sel = el.value; render(); return; }
  if (k === 'note') { const s = rvCur(); if (s && rvLocked(rvOf(s.name))) { rvFrozen(); render(); return; } save(); }
}
// « Valider la séance » : verdict obligatoire, notes et retours facultatifs ; fige la saisie du PO (pas les chiffres, calculés en direct)
async function rvValidate() {
  const s = rvCur(); if (!s) return;
  const r0 = rvOf(s.name);
  if (rvLocked(r0)) return rvFrozen();
  const kb = isKanban();   // revue de période : pas d'objectif, donc pas de verdict
  if (!kb && (!r0 || !r0.verdict)) return toast('Choisissez d’abord si l’objectif est atteint', 'err');
  if (kb) rvEnsure(s.name);
  save();   // une frappe en attente (saveSoon) est écrite avant de poser le verrou
  const r1 = rvOf(s.name), lab = (RV_VERDICT.find(x => x[0] === r1.verdict) || [])[1], n = r1.feedback.length;
  const what = `${kb ? '' : `Verdict : ${lab} · `}${n ? plural(n, 'retour') : 'aucun retour'} · notes saisies : ${String(r1.note || '').trim() ? 'oui' : 'non'}`;
  if (!await confirmBox(`Valider la séance de ${kb ? 'la revue de la ' + kbLc(s.name) : 'la review du ' + s.name} ?\n\n${what}.\nTout sera figé. Les chiffres (terminés, ${kb ? 'en cours' : 'non terminés'}, releases) restent calculés en direct depuis Jira. Vous pourrez rouvrir la séance.`)) return;
  const cur = rvCur(), r = cur && rvOf(cur.name);
  if (!r || cur.name !== s.name || rvLocked(r) || (!kb && !r.verdict)) return;
  r.validatedAt = new Date().toISOString(); r.reopenedAt = '';
  save(); render(); rvFocusBanner();
  toast(`Séance validée : ${isKanban() ? '' : 'verdict, '}notes et retours figés`, 'ok');
}
async function rvReopen() {
  const s = rvCur(), r = s && rvOf(s.name); if (!r || !rvLocked(r)) return;
  const kb = isKanban();
  if (!await confirmBox(`Rouvrir la séance de ${kb ? 'la revue de la ' + kbLc(s.name) : 'la review du ' + s.name}, validée le ${scrDate(r.validatedAt)} ?\n\n${kb ? 'Notes' : 'Verdict, notes'} et retours redeviendront modifiables ; la réouverture est tracée.`)) return;
  const q = rvOf(s.name); if (!rvLocked(q)) return;
  q.reopenedAt = new Date().toISOString(); save(); render();
  const b = $(kb ? '#rv-note' : '[data-act="rv-verdict"]'); if (b) b.focus();
  toast('Séance rouverte : elle est de nouveau modifiable', 'ok');
}
// Compte rendu à partager : objectif et verdict, chiffres, tickets terminés, non terminés, retours, releases
function rvExport(m) {
  const s = m.s, r = m.rev || {}, v = (RV_VERDICT.find(x => x[0] === r.verdict) || [])[1];
  const line = i => `${i.key} ${i.summary}${num(i.sp) === null ? '' : ` (${sprPt(num(i.sp))})`}`;
  const rels = rvRels().map(x => `${x.sc.name} : ${rvRelTxt(x)}`);
  const parts = [
    [`Sprint review · ${s.name}${s.end ? ` (fin le ${frDate(s.end)})` : ''}`, `Objectif : ${m.goal || 'non défini'}${v ? ` · ${v}` : ''}`, ...(String(r.note || '').trim() ? [String(r.note).trim()] : []),
      `Terminé : ${plural(m.done.length, 'ticket')}, ${sprPt(m.pts)}${m.com ? ` · engagement : ${m.comDone} / ${plural(m.com.items.length, 'ticket')}, ${sprPt(m.comPts)}` : ''}`],
    ['Terminés', ...m.done.map(i => '- ' + line(i))],
    m.open.length ? ['Non terminés', ...carryModel(m.open).map(x => `- ${line(x.i)}${x.n ? ` · reporté ${x.n} fois` : ''}${rvDec(m, x.i) ? ` · décision : ${carryLabel(rvDec(m, x.i)).toLowerCase()}` : ''}`)] : [],
    (r.feedback || []).length ? ['Retours des parties prenantes', ...r.feedback.map(f => `- ${rvKind(f.kind)} : ${f.text}${f.key ? ` (${f.key})` : ''}`)] : [],
    ['Ce que nous avons appris, nos décisions', ...rvLearnLines(s).map(x => '- ' + x)],
    rels.length ? ['Releases', ...rels.map(x => '- ' + x)] : [],
  ].filter(p => p.length > 1);
  const text = parts.map(p => p.join('\n')).join('\n\n');
  const html = parts.map((p, n) => n === 0 ? `<h3>${esc(p[0])}</h3>${p.slice(1).map(x => `<p>${esc(x)}</p>`).join('')}`
    : `<h4>${esc(p[0])}</h4><ul>${p.slice(1).map(x => `<li>${esc(x.replace(/^- /, ''))}</li>`).join('')}</ul>`).join('');
  return { text, html };
}
function rvCopy() {
  const s = rvCur(); if (!s) return;
  const e = isKanban() ? kbRvExport(rvModel(s)) : rvExport(rvModel(s));
  copyRich(e.html, e.text).then(() => toast(`Compte rendu de la ${isKanban() ? 'revue de période' : 'sprint review'} copié`, 'ok')).catch(() => toast('Copie impossible', 'err'));
}

/* ---- Releases : la prévision de release (relRows) mise à jour avec ce qui vient d'être livré ---- */
const rvRels = () => relRows(fcVelocity(), todayS()).filter(r => r.items.length);
function rvRelTxt(r) {
  const d = r.mean === undefined ? '' : frDate(r.mean);
  return [FC_LIGHTS[r.light], r.delivered ? `livrée le ${frDate(r.delivered)}` : d ? `date probable ${d}` : '', r.target ? `prévue le ${frDate(r.target)}` : ''].filter(Boolean).join(', ');
}
function rvRelHTML() {
  if (!J().fields.sp) return '<p class="muted">Associez le champ « Story points » (Configuration) pour voir la prévision des releases.</p>';
  const l = rvRels();
  if (!l.length) return `<p class="muted">Aucune ${esc(relBigLabel())} rattachée à une release : rattachez-les dans l’onglet Releases pour montrer ce que ${isKanban() ? 'la période' : 'le sprint'} change aux dates.</p>`;
  return `<ul class="home-list">${l.map(r => `<li data-rel="${esc(r.sc.rel.id)}"><b>${esc(r.sc.name)}</b> <span class="fc-light ${r.light}">${esc(FC_LIGHTS[r.light])}</span>
    <span class="muted">${esc(rvRelTxt(r).split(', ').slice(1).join(', '))}</span></li>`).join('')}</ul>
    <p>${goBtn('Releases', 'data-act="goto" data-tab="releases"', 'small')}</p>`;
}

/* ---- Qu'avons-nous appris ? Quelle décision ? (journal des décisions du Pilotage, indicateurs.js) ----
   Calculé à chaque rendu, rien n'est stocké dans la review : décisions dont la réévaluation tombe d'ici la fin du sprint
   (sans décision plus récente sur la même mesure, metDecNext), indicateurs hors seuil ou à surveiller (metCards, metState),
   décisions notées pendant le sprint (jusqu'à 5 jours ouvrés après sa fin, le temps de tenir la review). Une décision notée
   ici va dans S.metrics.decisions (metDecAdd), comme depuis Pilotage ; jamais d'envoi à Jira ni à l'IA. */
const RV_LEARN_AFTER = 5;
/* Pas de rétrospective dans Prism : la revue ne parle que des indicateurs de Prévisibilité et de Technique / qualité, sans la
   santé du backlog (travail de préparation du PO). Les autres restent dans Pilotage : journal des décisions et rappels « À faire »
   inchangés. Un indicateur disparu (famille inconnue) n'est pas repris ici, sa décision reste signalée dans le journal. */
const RV_LEARN_PERSP = ['predict', 'tech'], RV_LEARN_SKIP = ['health'];
function rvLearnKeep(key) {
  key = String(key || '');
  if (key.startsWith('item:')) { const it = metItem(key.slice(5)); return !!it && RV_LEARN_PERSP.includes(it.persp); }
  const m = MET_CALC.find(x => x.id === key);
  return !!m && RV_LEARN_PERSP.includes(m.persp) && !RV_LEARN_SKIP.includes(m.id);
}
function rvLearnModel(s, t = todayS()) {
  const lim = isDate(s.end) && s.end > t ? s.end : t, hi = isDate(s.end) ? addWorkDays(s.end, RV_LEARN_AFTER) : t;
  const decs = S.metrics.decisions.filter(d => rvLearnKeep(d.metric));
  const due = decs.filter(d => isDate(d.review) && d.review <= lim && !metDecNext(d)).sort((a, b) => a.review.localeCompare(b.review));
  const keys = new Set(due.map(d => d.metric));
  const alerts = RV_LEARN_PERSP.flatMap(p => metCards(p)).filter(c => (c.state === 'bad' || c.state === 'warn') && rvLearnKeep(metDecKey(c)) && !keys.has(metDecKey(c)))
    .sort((a, b) => (a.state === 'bad' ? 0 : 1) - (b.state === 'bad' ? 0 : 1));
  const noted = decs.filter(d => (!isDate(s.start) || d.date >= s.start) && d.date <= hi).sort((a, b) => b.date.localeCompare(a.date));
  return { due, alerts, noted };
}
const rvLearnOff = () => toast('Seuls les indicateurs de prévisibilité et techniques (hors santé du backlog) sont repris en revue : notez cette décision dans Pilotage', 'err');
const rvDecName = key => { const l = metDecLive(key); return l ? l.label : 'Indicateur disparu'; };
const rvDecBtn = (key, name, lock) => lock ? '' : ` <button type="button" class="btn small" data-act="rv-dec-pick" data-key="${esc(key)}" aria-label="${esc('Noter une décision : ' + name)}">Noter une décision</button>`;
function rvLearnHTML(m) {
  const lock = rvLocked(m.rev), L = rvLearnModel(m.s);
  const due = L.due.map(d => { const live = metDecLive(d.metric), name = live ? live.label : 'Indicateur disparu';
    return `<li data-dec="${esc(d.id)}"><b>${esc(name)}</b> <span class="muted">· réévaluation prévue le ${esc(frDate(d.review))}</span>${rvDecBtn(d.metric, name, lock)}
      <br>Décision du ${esc(frDate(d.date))} : ${esc(d.text)}<br><span class="muted">${esc(metDecEvo(d, live))}</span></li>`; }).join('');
  const alerts = L.alerts.map(c => `<li data-met="${esc(metDecKey(c))}"><span class="met-chip ${c.state}">${esc(MET_STATE[c.state])}</span> <b>${esc(c.label)}</b>
      <span class="muted">· ${esc(c.res ? c.res.value : '')}</span>${rvDecBtn(metDecKey(c), c.label, lock)}${c.question ? `<br><span class="muted">${esc(c.question)}</span>` : ''}</li>`).join('');
  const noted = L.noted.map(d => `<li data-dec="${esc(d.id)}">${esc(frDate(d.date))} · <b>${esc(rvDecName(d.metric))}</b> : ${esc(d.text)}${d.review ? ` <span class="muted">· réévaluation le ${esc(frDate(d.review))}</span>` : ''}</li>`).join('');
  const sub = (id, h, list) => list ? `<h4>${h}</h4><ul class="home-list" id="${id}">${list}</ul>` : '';
  const body = sub('rv-learn-due', 'Décisions à réévaluer', due) + sub('rv-learn-alerts', 'Indicateurs hors cible', alerts) + sub('rv-learn-noted', `Décisions notées pendant ${isKanban() ? 'la période' : 'le sprint'}`, noted);
  const empty = body ? '' : '<p class="muted">Aucune décision à réévaluer ni indicateur hors cible. Fixez une cible et un seuil aux indicateurs dans Pilotage pour qu’ils parlent ici.</p>';
  const scope = '<p class="muted" id="rv-learn-scope">Indicateurs de prévisibilité et techniques seulement, hors santé du backlog. Les autres indicateurs restent dans Pilotage.</p>';
  if (lock) return body + empty + scope;
  const groups = oppMetGroups().map(g => ({ ...g, items: g.items.filter(([v]) => rvLearnKeep(v)) })).filter(g => g.items.length), cur = RV.dec;
  const opts = `<option value="">Indicateur…</option>${groups.map(g => `<optgroup label="${esc(g.label)}">${g.items.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>`).join('')}`;
  return `${body}${empty}${scope}<div class="rv-dec-add" role="group" aria-label="Noter une décision">
    <div class="toolbar"><select class="f-input" id="rv-dec-metric" aria-label="Indicateur concerné">${opts}</select>
      <label class="muted" for="rv-dec-review">Réévaluer le</label><input type="date" class="f-input" id="rv-dec-review" min="${todayS()}" style="max-width:170px"></div>
    <textarea class="f-input" id="rv-dec-text" rows="2" maxlength="${MET_DEC_TEXT}" aria-label="Décision prise" placeholder="Ce que nous avons appris et ce que nous décidons, ex. Persévérer : l’adoption progresse, on mesure à nouveau dans un mois"></textarea>
    <p><button type="button" class="btn" data-act="rv-dec-add">Noter la décision</button> <span class="muted">Elle rejoint le journal des décisions de Pilotage.</span></p></div>`;
}
function rvDecPick(key) {
  const s = rvCur(); if (!s) return;
  if (rvLocked(rvOf(s.name))) return rvFrozen();
  if (!rvLearnKeep(key)) return rvLearnOff();
  RV.dec = key; render();
  const t = $('#rv-dec-text'); if (t) t.focus();
}
function rvDecAdd() {
  const s = rvCur(); if (!s) return;
  if (rvLocked(rvOf(s.name))) return rvFrozen();
  const key = $('#rv-dec-metric').value;
  if (key && !rvLearnKeep(key)) return rvLearnOff();
  const err = metDecAdd(key, $('#rv-dec-text').value, $('#rv-dec-review').value);
  if (err) { toast(err, 'err'); const f = key ? $('#rv-dec-text') : $('#rv-dec-metric'); if (f) f.focus(); return; }
  RV.dec = ''; save(); render(); toast('Décision notée dans le journal de Pilotage', 'ok');
  const f = $('#rv-dec-metric'); if (f) f.focus();
}
// Lignes du compte rendu : décisions notées pendant le sprint, puis celles qui restent à réévaluer
function rvLearnLines(s) {
  const L = rvLearnModel(s);
  return [...L.noted.map(d => `${rvDecName(d.metric)} : ${d.text}${d.review ? ` (réévaluation le ${frDate(d.review)})` : ''}`),
    ...L.due.filter(d => !L.noted.includes(d)).map(d => `${rvDecName(d.metric)} : à réévaluer (décision du ${frDate(d.date)} : ${d.text})`)];
}

/* ---- Aide « Comment ça marche ? » (fenêtre à sommaire helpModal, discovery.js) ---- */
const RV_HELP_BTN = '<button class="btn small disc-help-btn" data-act="rv-help" title="Le rôle du PO, les chiffres, la démonstration, les retours, les releases, la validation de la séance">Comment ça marche ?</button>';
const RV_HELP = () => [
  ['role', 'Le rôle du PO', `<p>La sprint review n’est pas une simple démonstration : le PO y fait le point avec les parties prenantes sur <b>ce qui a été terminé</b>, sur <b>l’objectif du sprint</b>, et sur <b>la suite</b> (backlog, releases) à la lumière de leurs retours.</p>
    <p>Cet onglet prépare la réunion et la projette, puis garde ce qui s’y est dit.</p>`],
  ['chiffres', 'Les chiffres', `<ul class="disc-help-ul"><li><b>Terminé</b> : stories, bugs et tâches terminés dont ce sprint est le dernier dans Jira (même calcul que la vélocité de la prévision de release).</li>
    <li><b>Engagement</b> : si vous l’avez figé au sprint planning, Prism compare ce qui était prévu à ce qui est livré, et liste les tickets ajoutés en cours de sprint ou retirés du sprint.</li>
    <li>Sans engagement figé, seuls les tickets du sprint dans Jira sont comptés.</li></ul>
    <p>Ces chiffres sont toujours recalculés en direct depuis Jira, même séance validée.</p>`],
  ['burndown', 'Le burndown', `<p>Le graphique montre le <b>reste à faire</b> jour ouvré par jour ouvré, en points ou en nombre de tickets (utile quand les stories ne sont pas estimées). La ligne idéale va de l’engagement à zéro ; la ligne réelle baisse quand un ticket est clôturé dans Jira, et une troisième remonte quand des tickets sont ajoutés après l’engagement.</p>
    <p>Limites : un ticket compte comme terminé à sa <b>dernière</b> date de clôture (un ticket rouvert ensuite n’est pas compté) ; Jira ne donne pas la date d’ajout au sprint, les ajouts sont donc comptés dès le jour qui suit l’engagement. Sans engagement figé, le graphique part des tickets du sprint dans Jira, sans distinguer les ajouts.</p>`],
  ['demo', 'La démonstration', `<p>Les tickets terminés sont regroupés par ${esc(lvl1Label())} (ou Epic) : présentez la valeur livrée par thème plutôt que ticket par ticket. Les tickets non terminés retournent au backlog : dites-le, sans les montrer.</p>`],
  ['retours', 'Les retours', `<p>Notez les retours au fil de la réunion : <b>idée pour le backlog</b>, <b>priorité à revoir</b>, ou simple <b>remarque</b>, avec le ticket concerné s’il y en a un. Ils restent dans Prism : créez ou réordonnez ensuite les tickets dans Jira.</p>`],
  ['decider', 'Qu’avons-nous appris ? Quelle décision ?', `<p>Ce bloc relie la review au <b>journal des décisions</b> de Pilotage : les décisions dont la date de réévaluation arrive d’ici la fin du sprint, les indicateurs <b>hors seuil</b> ou <b>à surveiller</b>, et les décisions notées pendant le sprint. Seuls les indicateurs de <b>prévisibilité</b> et <b>techniques</b> y sont repris (sans la santé du backlog) : les autres, plutôt de fonctionnement d’équipe, restent dans Pilotage.</p>
    <p>« Noter une décision » (persévérer, pivoter, arrêter…) l’ajoute au journal avec la valeur de la mesure ce jour-là ; une nouvelle décision sur la même mesure vaut réévaluation de la précédente. Rien n’est écrit dans Jira. Séance validée, le bloc reste lisible : notez alors vos décisions dans Pilotage.</p>`],
  ['releases', 'Les releases', `<p>La prévision de release (onglet Roadmap) est recalculée avec ce qui vient d’être terminé : voyant et date probable de chaque release, à partager pour décider de la suite.</p>
    <p>Rien n’est écrit dans Jira. « Copier le compte rendu » donne un texte à envoyer après la réunion.</p>`],
  ['valider', 'Valider la séance', `<p>À la fin de la réunion, <b>« Valider la séance »</b> fige ce que vous avez saisi : le <b>verdict</b> (obligatoire : choisissez d’abord si l’objectif est atteint), les <b>notes</b> et les <b>retours</b> (facultatifs). Une confirmation résume ce qui sera figé. Les chiffres (terminés, non terminés, releases) restent calculés en direct depuis Jira.</p>
    <p><b>« Rouvrir la séance… »</b> (après confirmation) permet de modifier de nouveau ; la réouverture est tracée. « Copier le compte rendu » et l’unité du burndown restent utilisables. Seul ce poste fige : un poste qui n’a pas cette version ignore le verrou.</p>`],
];
const rvHelp = sec => isKanban() ? helpModal('rv-help-root', 'Revue de période : comment ça marche ?', KB_RV_HELP(), sec, [{ label: 'Fermer' }])
  : helpModal('rv-help-root', 'Sprint review : comment ça marche ?', RV_HELP(), sec, [{ label: 'Fermer' }]);

/* ---- Rendu de l'onglet ---- */
/* Burndown : rendu partagé avec le Suivi du sprint (sprBurnHTML, sprint.js) */
const rvBurnHTML = s => sprBurnHTML(s, { p: 'rv', act: 'rv-unit', unit: RV.unit });
const rvKeys = l => l.map(k => `<button class="link key" data-act="open" data-key="${esc(k)}">${esc(k)}</button>`).join(', ');
// Décision notée dans la review affichée pour un ticket
const rvDec = (m, i) => { const d = ((m.rev && m.rev.carry) || []).find(x => x.key === i.key); return d ? d.choice : ''; };
// Ticket non terminé : sprints traversés, points, causes visibles et décision du PO (garder, découper, remettre au backlog)
function rvCarryItem(x, m) {
  const i = x.i, lock = rvLocked(m.rev), dec = rvDec(m, i);
  const times = x.n ? `<span class="chip carried" title="${esc('Sprints terminés traversés : ' + x.names.join(', '))}">${ico('sync')} ${plural(x.n, 'sprint terminé traversé', 'sprints terminés traversés')}</span>` : '<span class="muted">premier sprint</span>';
  const btns = `<span class="ref-status rv-carry" role="group" aria-label="${esc('Que faire de ' + i.key + ' ?')}">${CARRY_CHOICES.map(([c, l]) =>
    `<button class="btn small" data-act="rv-carry" data-key="${esc(i.key)}" data-c="${c}" aria-pressed="${dec === c}"${lock ? ' disabled' : ''}>${esc(l)}</button>`).join('')}</span>`;
  return `<li data-item="${esc(i.key)}" class="rv-carry-item">${typeBadge(i)} <button class="link key" data-act="open" data-key="${esc(i.key)}">${esc(i.key)}</button> ${esc(short(i.summary, 80))}
    <div class="rv-carry-why">${times} <span class="muted">· ${x.sp !== null ? esc(sprPt(x.sp)) : 'points inconnus'} · ${esc(x.causes.join(' · '))}</span></div>${btns}</li>`;
}
function rvOpenHTML(m) {
  if (!m.open.length && !m.later.length) return `<p class="home-ok">${ico('check')} Tout est terminé</p>`;
  const rows = new Map(carryModel(m.open).map(x => [x.i.key, x])), order = [...rows.values()].map(x => x.i);
  const n = m.open.filter(i => rvDec(m, i)).length;
  return `<p class="muted">${m.open.length ? `Décidez pour chacun : les plus reportés d’abord. ${plural(n, 'décision notée', 'décisions notées')} sur ${m.open.length}. ` : ''}Notée ici seulement : rien n’est écrit dans Jira. « Remettre au backlog » se retrouve au sprint planning ; pour le faire dans Jira, validez le sprint planning.</p>
    ${sprTreeHTML([...order, ...m.later], i => rows.has(i.key) ? rvCarryItem(rows.get(i.key), m) : rvItem(i, `terminé plus tard (${esc(sprLast(i))})`))}`;
}
const rvItem = (i, why = '') => `<li data-item="${esc(i.key)}">${typeBadge(i)} <button class="link key" data-act="open" data-key="${esc(i.key)}">${esc(i.key)}</button> ${esc(short(i.summary, 80))}${num(i.sp) !== null ? ` <span class="muted">· ${sprPt(num(i.sp))}</span>` : ''}${why ? ` <span class="muted">· ${why}</span>` : ''}</li>`;
// Tickets terminés en cascade : release → Feature / Epic (parent le plus proche de niveau Feature ou au-dessus) → tickets
function rvDemoHTML(m) {
  if (!m.done.length) return '<p class="muted">Aucun ticket terminé dans ce sprint pour l’instant.</p>';
  return sprTreeHTML(m.done, rvItem);
}
function rvFigHTML(m) {
  const v = fcVelocity();
  const vel = v.src ? `<span class="muted">· vélocité habituelle ${sprVel(v)} pts</span>` : '';
  const com = m.com ? `<p>Engagement du sprint planning (figé le ${frDate(m.com.at)}) : <b>${m.comDone} / ${plural(m.com.items.length, 'ticket')} terminé${m.comDone > 1 ? 's' : ''}</b>, ${sprPt(m.comPts)} engagés</p>
      ${m.added.length ? `<p id="rv-added">Ajoutés en cours de sprint : ${rvKeys(m.added.map(i => i.key))}</p>` : ''}
      ${m.removed.length ? `<p id="rv-removed">Retirés du sprint : ${rvKeys(m.removed.map(x => x.key))}</p>` : ''}`
    : `<p class="muted" id="rv-nocom">Aucun engagement figé au sprint planning : seuls les tickets du sprint dans Jira sont comptés. <button class="link" data-act="pl-open" data-name="${esc(m.s.name)}">Sprint planning</button></p>`;
  return `<div class="pl-sum" id="rv-fig"><p><b>${plural(m.done.length, 'ticket')} terminé${m.done.length > 1 ? 's' : ''} sur ${m.items.length} · ${sprPt(m.pts)}</b> ${vel}</p>${com}</div>`;
}
function rvFbHTML(m) {
  const fb = (m.rev && m.rev.feedback) || [], lock = rvLocked(m.rev);
  const list = fb.length ? `<ul class="home-list rv-fb">${fb.map(f => `<li data-fb="${esc(f.id)}"><span class="chip rv-k-${esc(f.kind)}">${esc(rvKind(f.kind))}</span> ${esc(f.text)}${f.key ? ` <span class="muted">· ${iss(f.key) ? `<button class="link key" data-act="open" data-key="${esc(f.key)}">${esc(f.key)}</button>` : esc(f.key)}</span>` : ''}
    ${lock ? '' : `<button class="btn small danger" data-act="rv-fb-del" data-id="${esc(f.id)}" aria-label="Supprimer ce retour">×</button>`}</li>`).join('')}</ul>` : `<p class="muted">${lock ? 'Aucun retour noté.' : 'Aucun retour noté pour l’instant.'}</p>`;
  if (lock) return list;
  return `${list}<div class="toolbar rv-fb-add"><input type="text" class="f-input" id="rv-fb-text" maxlength="1000" placeholder="Un retour, ex. Les clients veulent aussi payer en plusieurs fois" aria-label="Retour des parties prenantes">
    <select class="f-input" id="rv-fb-kind" aria-label="Type de retour">${RV_KINDS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
    <input type="text" class="f-input" id="rv-fb-key" maxlength="40" placeholder="Ticket (facultatif)" aria-label="Ticket concerné" style="max-width:150px">
    <button class="btn" data-act="rv-fb-add">Ajouter</button></div>`;
}
// Bandeau de la séance validée (ou rouverte) ; le verdict figé est dit en toutes lettres
function rvBannerHTML(m) {
  const r = m.rev, lab = (RV_VERDICT.find(x => x[0] === r.verdict) || [])[1] || '', n = r.feedback.length;
  return scrBannerHTML('review', r, 'rv-reopen', `objectif : ${esc(lab || 'verdict non saisi')} · ${n ? plural(n, 'retour') : 'aucun retour'}`, '');
}
function viewReview() {
  if (isKanban()) return kbReviewView();   // revue de période (kanban.js)
  const head = pageHead({ title: 'Sprint review', help: RV_HELP_BTN, actions: seaBtn('review', S.order.length && !sprintNeed() && rvCur()),
    sub: 'Préparez et menez la sprint review : ce qui a été terminé, l’objectif du sprint, les retours des parties prenantes et ce que cela change pour les releases. En validant la séance, vous figez votre saisie. Rien n’est écrit dans Jira.' });
  if (!S.order.length) return head + `<section class="panel">${needJira()}</section>`;
  const need = sprintNeed();
  if (need) return head + `<section class="panel"><div class="hint">${esc(need)}</div></section>`;
  const s = rvCur();
  if (!s) return head + '<section class="panel"><p>Aucun sprint en cours ni terminé dans les tickets lus.</p></section>';
  RV.sel = s.name;
  if (SEA.kind === 'review') return seaHTML(rvModel(s));
  const m = rvModel(s), r = m.rev || {}, st = { active: 'en cours', closed: 'terminé' }, lock = rvLocked(m.rev);
  const opts = rvChoices().map(x => `<option value="${esc(x.name)}" ${x.name === s.name ? 'selected' : ''}>${esc(x.name)} (${st[x.state]})</option>`).join('');
  const goalFrom = { engagement: 'engagement du sprint planning', planning: 'sprint planning', Jira: 'saisi dans Jira' }[m.goalFrom];
  return `${head}
  <section class="panel" id="review">
    ${r.validatedAt ? rvBannerHTML(m) : ''}
    <div class="grid2"><div><label class="f" for="rv-sprint">Sprint</label><select class="f-input" id="rv-sprint" data-rv="sprint">${opts}</select>
      ${s.start || s.end ? `<p class="muted" style="margin:4px 0 0">Du ${s.start ? frDate(s.start) : '?'} au ${s.end ? frDate(s.end) : '?'}</p>` : ''}</div>
      <div class="toolbar" style="align-self:end;justify-content:flex-end">${lock ? '' : '<button class="btn primary" data-act="rv-validate" title="Fige le verdict, les notes et les retours (verdict obligatoire) ; les chiffres restent calculés en direct depuis Jira">Valider la séance</button>'}<button class="btn" data-act="rv-copy">Copier le compte rendu</button></div></div>
    <h3>Objectif du sprint</h3>
    <p id="rv-goal">${m.goal ? `« ${esc(m.goal)} » <span class="muted">(${goalFrom})</span>` : '<span class="muted">Aucun objectif : saisissez-le au sprint planning.</span>'}</p>
    <div class="ref-status" role="group" aria-label="Objectif du sprint atteint ?"><span class="muted">Atteint ?</span>
      ${RV_VERDICT.map(([v, l]) => `<button class="btn small rv-v-${v}" data-act="rv-verdict" data-v="${v}" aria-pressed="${r.verdict === v}"${lock ? ' disabled' : ''}>${esc(l)}</button>`).join('')}</div>
    <label class="f" for="rv-note">Notes de la review</label>
    <textarea class="f-input" id="rv-note" data-rv="note" rows="2"${lock ? ' readonly aria-readonly="true"' : ''} placeholder="Ce qu’il faut retenir, ex. Démo appréciée ; le paiement QR code part en production lundi">${esc(r.note || '')}</textarea>
    ${rvFigHTML(m)}
    ${rvBurnHTML(s)}
  </section>
  <div class="home-grid rv-grid">
    <section class="panel" id="rv-demo"><h3>À montrer : terminés <span class="muted">(${m.done.length})</span></h3>${rvDemoHTML(m)}</section>
    <section class="panel" id="rv-open"><h3>Non terminés : que faire ? <span class="muted">(${m.open.length + m.later.length})</span></h3>${rvOpenHTML(m)}</section>
    <section class="panel" id="rv-feedback"><h3>Retours des parties prenantes</h3>${rvFbHTML(m)}</section>
    <section class="panel" id="rv-rel"><h3>Releases</h3>${rvRelHTML()}</section>
  </div>
  <section class="panel" id="rv-learn"><h3>Qu’avons-nous appris ? Quelle décision ?</h3>${rvLearnHTML(m)}</section>`;
}
