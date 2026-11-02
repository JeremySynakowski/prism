/* Prism — Onglet Sprint review (menu Sprint) : ce qui a été livré, les retours, la suite du produit. */
'use strict';

/* =====================================================================
   Sprint review : le PO présente aux parties prenantes ce qui a été terminé dans le sprint, dit si l'objectif est
   atteint, recueille leurs retours et montre ce que cela change pour les releases. Calculé sur les tickets déjà lus
   (historique du champ « Sprint », statuts, story points), l'engagement figé au sprint planning (S.scrum.plans,
   planning.js) et la prévision de release (relRows, prevision.js, onglet Releases). Le verdict, les notes et les retours restent dans
   Prism (S.scrum.reviews, voir scrumClean dans stockage.js) : rien n'est écrit dans Jira.
   ===================================================================== */
const RV = { sel: null, unit: '' };   // sprint affiché ; unité du burndown ('pts', 'tickets', '' : points s'il y en a)
const RV_VERDICT = [['met', 'Atteint'], ['partial', 'En partie'], ['missed', 'Non atteint']];
const RV_KINDS = [['idea', 'Idée pour le backlog'], ['prio', 'Priorité à revoir'], ['note', 'Remarque']];
const rvKind = k => (RV_KINDS.find(x => x[0] === k) || RV_KINDS[2])[1];
const rvReviews = () => S.scrum.reviews;
const rvOf = name => rvReviews().find(r => r.sprint === name) || null;
function rvEnsure(name) {
  let r = rvOf(name);
  if (!r) { r = { sprint: name, verdict: '', note: '', feedback: [] }; rvReviews().push(r); }
  return r;
}
// Sprints que l'on peut passer en revue : celui en cours (la review a lieu le dernier jour), puis les terminés, du plus récent au plus ancien
function rvChoices() {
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
  const r = rvEnsure(s.name); r.verdict = r.verdict === v ? '' : RV_VERDICT.some(x => x[0] === v) ? v : ''; save(); render();
}
function rvFbAdd() {
  const s = rvCur(); if (!s) return;
  const text = $('#rv-fb-text').value.trim(), kind = $('#rv-fb-kind').value, key = $('#rv-fb-key').value.trim().toUpperCase().slice(0, 40);
  if (!text) { toast('Écrivez le retour avant de l’ajouter', 'err'); $('#rv-fb-text').focus(); return; }
  rvEnsure(s.name).feedback.push({ id: uid(), text: text.slice(0, 1000), kind: RV_KINDS.some(x => x[0] === kind) ? kind : 'note', key });
  save(); render();
  const t = $('#rv-fb-text'); if (t) t.focus();
}
function rvFbDel(id) {
  const s = rvCur(), r = s && rvOf(s.name); if (!r) return;
  r.feedback = r.feedback.filter(f => f.id !== id); save(); render();
}
function rvUnit(u) { RV.unit = u === 'tickets' ? 'tickets' : 'pts'; render(); }
function rvInput(el) {
  const s = rvCur(); if (!s || el.dataset.rv !== 'note') return;
  rvEnsure(s.name).note = el.value.slice(0, 4000); saveSoon();
}
function rvChange(el) {
  const k = el.dataset.rv;
  if (k === 'sprint') { RV.sel = el.value; render(); return; }
  if (k === 'note') save();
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
    m.open.length ? ['Non terminés', ...m.open.map(i => '- ' + line(i))] : [],
    (r.feedback || []).length ? ['Retours des parties prenantes', ...r.feedback.map(f => `- ${rvKind(f.kind)} : ${f.text}${f.key ? ` (${f.key})` : ''}`)] : [],
    rels.length ? ['Releases', ...rels.map(x => '- ' + x)] : [],
  ].filter(p => p.length > 1);
  const text = parts.map(p => p.join('\n')).join('\n\n');
  const html = parts.map((p, n) => n === 0 ? `<h3>${esc(p[0])}</h3>${p.slice(1).map(x => `<p>${esc(x)}</p>`).join('')}`
    : `<h4>${esc(p[0])}</h4><ul>${p.slice(1).map(x => `<li>${esc(x.replace(/^- /, ''))}</li>`).join('')}</ul>`).join('');
  return { text, html };
}
function rvCopy() {
  const s = rvCur(); if (!s) return;
  const e = rvExport(rvModel(s));
  copyRich(e.html, e.text).then(() => toast('Compte rendu de la sprint review copié', 'ok')).catch(() => toast('Copie impossible', 'err'));
}

/* ---- Releases : la prévision de release (relRows) mise à jour avec ce qui vient d'être livré ---- */
const rvRels = () => relRows(fcVelocity(), todayS()).filter(r => r.items.length);
function rvRelTxt(r) {
  const d = r.opt === undefined ? '' : r.opt === r.pes ? frDate(r.opt) : r.pes ? `${frDate(r.opt)} – ${frDate(r.pes)}` : `à partir du ${frDate(r.opt)}`;
  return [FC_LIGHTS[r.light], r.delivered ? `livrée le ${frDate(r.delivered)}` : d ? `date probable ${d}` : '', r.target ? `prévue le ${frDate(r.target)}` : ''].filter(Boolean).join(', ');
}
function rvRelHTML() {
  if (!J().fields.sp) return '<p class="muted">Associez le champ « Story points » (onglet Jira) pour voir la prévision des releases.</p>';
  const l = rvRels();
  if (!l.length) return `<p class="muted">Aucune ${esc(relBigLabel())} rattachée à une release : rattachez-les dans l’onglet Releases pour montrer ce que le sprint change aux dates.</p>`;
  return `<ul class="home-list">${l.map(r => `<li data-rel="${esc(r.sc.rel.id)}"><b>${esc(r.sc.name)}</b> <span class="fc-light ${r.light}">${esc(FC_LIGHTS[r.light])}</span>
    <span class="muted">${esc(rvRelTxt(r).split(', ').slice(1).join(', '))}</span></li>`).join('')}</ul>
    <p>${goBtn('Releases', 'data-act="goto" data-tab="releases"', 'small')}</p>`;
}

/* ---- Aide « Comment ça marche ? » (fenêtre à sommaire helpModal, discovery.js) ---- */
const RV_HELP_BTN = '<button class="btn small disc-help-btn" data-act="rv-help" title="Le rôle du PO, les chiffres, la démonstration, les retours, les releases">Comment ça marche ?</button>';
const RV_HELP = () => [
  ['role', 'Le rôle du PO', `<p>La sprint review n’est pas une simple démonstration : le PO y fait le point avec les parties prenantes sur <b>ce qui a été terminé</b>, sur <b>l’objectif du sprint</b>, et sur <b>la suite</b> (backlog, releases) à la lumière de leurs retours.</p>
    <p>Cet onglet prépare la réunion et la projette, puis garde ce qui s’y est dit.</p>`],
  ['chiffres', 'Les chiffres', `<ul class="disc-help-ul"><li><b>Terminé</b> : stories, bugs et tâches terminés dont ce sprint est le dernier dans Jira (même calcul que la vélocité de la prévision de release).</li>
    <li><b>Engagement</b> : si vous l’avez figé au sprint planning, Prism compare ce qui était prévu à ce qui est livré, et liste les tickets ajoutés en cours de sprint ou retirés du sprint.</li>
    <li>Sans engagement figé, seuls les tickets du sprint dans Jira sont comptés.</li></ul>`],
  ['burndown', 'Le burndown', `<p>Le graphique montre le <b>reste à faire</b> jour ouvré par jour ouvré, en points ou en nombre de tickets (utile quand les stories ne sont pas estimées). La ligne idéale va de l’engagement à zéro ; la ligne réelle baisse quand un ticket est clôturé dans Jira, et une troisième remonte quand des tickets sont ajoutés après l’engagement.</p>
    <p>Limites : un ticket compte comme terminé à sa <b>dernière</b> date de clôture (un ticket rouvert ensuite n’est pas compté) ; Jira ne donne pas la date d’ajout au sprint, les ajouts sont donc comptés dès le jour qui suit l’engagement. Sans engagement figé, le graphique part des tickets du sprint dans Jira, sans distinguer les ajouts.</p>`],
  ['demo', 'La démonstration', `<p>Les tickets terminés sont regroupés par ${esc(lvl1Label())} (ou Epic) : présentez la valeur livrée par thème plutôt que ticket par ticket. Les tickets non terminés retournent au backlog : dites-le, sans les montrer.</p>`],
  ['retours', 'Les retours', `<p>Notez les retours au fil de la réunion : <b>idée pour le backlog</b>, <b>priorité à revoir</b>, ou simple <b>remarque</b>, avec le ticket concerné s’il y en a un. Ils restent dans Prism : créez ou réordonnez ensuite les tickets dans Jira.</p>`],
  ['releases', 'Les releases', `<p>La prévision de release (onglet Roadmap) est recalculée avec ce qui vient d’être terminé : voyant et date probable de chaque release, à partager pour décider de la suite.</p>
    <p>Rien n’est écrit dans Jira. « Copier le compte rendu » donne un texte à envoyer après la réunion.</p>`],
];
const rvHelp = sec => helpModal('rv-help-root', 'Sprint review : comment ça marche ?', RV_HELP(), sec, [{ label: 'Fermer' }]);

/* ---- Rendu de l'onglet ---- */
/* ---- Burndown : reste à faire jour ouvré par jour ouvré (modèle : sprBurndown, sprint.js) ---- */
const rvNum = v => (Math.round(v * 10) / 10).toLocaleString('fr-FR');
const rvDay = d => `${d.slice(8)}/${d.slice(5, 7)}`;
// Graphique SVG : engagement idéal (pointillé), reste réel (trait plein, points), avec les ajouts (tirets mixtes) ; couleurs de la palette
function rvBurnSVG(b, uLabel) {
  const W = 640, H = 270, L = 46, R = 16, T = 14, B = 40, pw = W - L - R, ph = H - T - B;
  const step = Math.max(1, Math.ceil(b.top / 4)), ymax = Math.max(step, Math.ceil(b.top / step) * step);
  const x = k => (L + k / b.n * pw).toFixed(1), y = v => (T + (1 - v / ymax) * ph).toFixed(1);
  const line = a => a.map((v, k) => `${k ? 'L' : 'M'}${x(k)},${y(v)}`).join(' ');
  const ticks = []; for (let v = 0; v <= ymax; v += step) ticks.push(v);
  const every = Math.ceil(b.n / 10);
  const grid = ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="bd-grid"/><text x="${L - 6}" y="${(+y(v) + 4).toFixed(1)}" text-anchor="end" class="bd-t">${rvNum(v)}</text>`).join('');
  const xl = [0, ...b.days.map((_, k) => k + 1)].filter(k => k === 0 || k === b.n || (k % every === 0 && b.n - k >= every)).map(k =>
    `<text x="${x(k)}" y="${T + ph + 16}" text-anchor="middle" class="bd-t">${k === 0 ? 'début' : esc(rvDay(b.days[k - 1]))}</text>`).join('');
  const dots = b.real.map((v, k) => `<circle cx="${x(k)}" cy="${y(v)}" r="3" class="bd-dot"/>`).join('');
  return `<svg class="bd-svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="bd-title bd-desc" focusable="false">
    <title id="bd-title">Burndown du sprint, ${esc(uLabel)}</title>
    <desc id="bd-desc">Reste à faire de ${rvNum(b.base)} à zéro sur ${b.n} jours ouvrés ; valeurs jour par jour dans le tableau sous le graphique.</desc>
    ${grid}<line x1="${L}" x2="${L}" y1="${T}" y2="${T + ph}" class="bd-axis"/>${xl}
    <path d="${line(b.ideal)}" class="bd-ideal"/>${b.adds ? `<path d="${line(b.adds)}" class="bd-adds"/>` : ''}<path d="${line(b.real)}" class="bd-real"/>${dots}</svg>`;
}
function rvBurnHTML(s) {
  const today = todayS(), pts = sprBurndown(s, 'pts', today), unit = RV.unit || (pts.total > 0 ? 'pts' : 'tickets');
  const b = unit === 'pts' ? pts : sprBurndown(s, 'tickets', today), uLabel = unit === 'pts' ? 'en points' : 'en nombre de tickets', u = v => unit === 'pts' ? `${rvNum(v)} pt${v >= 2 ? 's' : ''}` : plural(v, 'ticket');
  const tog = `<div class="ref-status" role="group" aria-label="Unité du burndown"><span class="muted">Unité</span>
    ${[['pts', 'Points'], ['tickets', 'Tickets']].map(([k, l]) => `<button class="btn small" data-act="rv-unit" data-u="${k}" aria-pressed="${unit === k}">${l}</button>`).join('')}</div>`;
  const head = `<h3>Burndown <span class="muted">(${esc(uLabel)})</span></h3>`;
  if (b.empty) return `<div id="rv-burn">${head}${tog}<p class="muted" id="rv-bd-empty">${esc(b.empty)}</p></div>`;
  const last = b.real[b.todayK], where = s.state === 'closed' ? 'À la fin du sprint' : b.todayK ? `Après ${b.todayK} jour${b.todayK > 1 ? 's' : ''} ouvré${b.todayK > 1 ? 's' : ''} sur ${b.n}` : 'Le sprint n’a pas encore commencé';
  const sum = `<p id="rv-bd-sum"><b>${where} : reste ${u(b.adds ? b.adds[b.todayK] : last)}</b> pour ${u(b.base)} engagé${b.adds ? `, dont ${plural(b.addedN, 'ticket ajouté', 'tickets ajoutés')} après l’engagement` : ''}.</p>`;
  const notes = [b.fallback ? '<p class="muted" id="rv-bd-fb">Aucun engagement figé au sprint planning : le graphique part de tous les tickets du sprint dans Jira, sans distinguer ceux ajoutés en cours de sprint.</p>' : '',
    b.undated ? `<p class="muted" id="rv-bd-undated">${plural(b.undated, 'ticket terminé n’a', 'tickets terminés n’ont')} pas de date de clôture dans Jira : ${b.undated > 1 ? 'ils sont comptés' : 'il est compté'} terminé${b.undated > 1 ? 's' : ''} au dernier jour affiché.</p>` : '',
    '<p class="muted bd-note">Un ticket compte comme terminé à sa dernière date de clôture dans Jira : un ticket rouvert ensuite n’est pas compté. Jira ne donne pas la date d’ajout d’un ticket au sprint : les ajouts sont comptés dès le jour ouvré qui suit l’engagement. Les tickets retirés du sprint restent comptés comme restants.</p>'].join('');
  const legend = `<ul class="bd-legend"><li><svg width="30" height="10" aria-hidden="true"><line x1="0" x2="30" y1="5" y2="5" class="bd-ideal"/></svg> Idéal (de l’engagement à zéro)</li>
    <li><svg width="30" height="10" aria-hidden="true"><line x1="0" x2="30" y1="5" y2="5" class="bd-real"/></svg> ${b.adds ? 'Reste des tickets engagés' : 'Reste à faire'}</li>
    ${b.adds ? '<li><svg width="30" height="10" aria-hidden="true"><line x1="0" x2="30" y1="5" y2="5" class="bd-adds"/></svg> Avec les tickets ajoutés après l’engagement</li>' : ''}</ul>`;
  const rows = [0, ...b.days.map((_, k) => k + 1)].map(k => `<tr><th scope="row">${k ? esc(frDate(b.days[k - 1])) : 'Début du sprint'}</th><td>${rvNum(b.ideal[k])}</td>
    <td>${k <= b.todayK ? rvNum(b.real[k]) : '—'}</td>${b.adds ? `<td>${k <= b.todayK ? rvNum(b.adds[k]) : '—'}</td>` : ''}</tr>`).join('');
  const table = `<details class="bd-details"><summary>Valeurs jour par jour</summary><table class="bd-table" id="rv-bd-table"><caption class="muted">Reste à faire ${esc(uLabel)} à la fin de chaque jour ouvré</caption>
    <thead><tr><th scope="col">Jour</th><th scope="col">Idéal</th><th scope="col">${b.adds ? 'Engagés restants' : 'Restant'}</th>${b.adds ? '<th scope="col">Avec les ajouts</th>' : ''}</tr></thead><tbody>${rows}</tbody></table></details>`;
  return `<div id="rv-burn">${head}${tog}${sum}${rvBurnSVG(b, uLabel)}${legend}${table}${notes}</div>`;
}
const rvKeys = l => l.map(k => `<button class="link key" data-act="open" data-key="${esc(k)}">${esc(k)}</button>`).join(', ');
const rvItem = (i, why = '') => `<li data-item="${esc(i.key)}">${typeBadge(i)} <button class="link key" data-act="open" data-key="${esc(i.key)}">${esc(i.key)}</button> ${esc(short(i.summary, 80))}${num(i.sp) !== null ? ` <span class="muted">· ${sprPt(num(i.sp))}</span>` : ''}${why ? ` <span class="muted">· ${why}</span>` : ''}</li>`;
// Tickets terminés regroupés par Feature / Epic (parent le plus proche de niveau Feature ou au-dessus)
function rvDemoHTML(m) {
  if (!m.done.length) return '<p class="muted">Aucun ticket terminé dans ce sprint pour l’instant.</p>';
  const g = new Map();
  m.done.forEach(i => { const f = fcFeat(i), k = f ? f.key : ''; if (!g.has(k)) g.set(k, { f, l: [] }); g.get(k).l.push(i); });
  return [...g.values()].sort((a, b) => !a.f - !b.f).map(x => `<div class="rv-group" data-group="${esc(x.f ? x.f.key : '')}"><h4>${x.f ? `${typeBadge(x.f)} <button class="link key" data-act="open" data-key="${esc(x.f.key)}">${esc(x.f.key)}</button> ${esc(x.f.summary)}` : 'Sans parent'}
    <span class="muted">· ${sprPt(plSum(x.l))}</span></h4><ul class="home-list">${x.l.map(i => rvItem(i)).join('')}</ul></div>`).join('');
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
  const fb = (m.rev && m.rev.feedback) || [];
  const list = fb.length ? `<ul class="home-list rv-fb">${fb.map(f => `<li data-fb="${esc(f.id)}"><span class="chip rv-k-${esc(f.kind)}">${esc(rvKind(f.kind))}</span> ${esc(f.text)}${f.key ? ` <span class="muted">· ${iss(f.key) ? `<button class="link key" data-act="open" data-key="${esc(f.key)}">${esc(f.key)}</button>` : esc(f.key)}</span>` : ''}
    <button class="btn small danger" data-act="rv-fb-del" data-id="${esc(f.id)}" aria-label="Supprimer ce retour">×</button></li>`).join('')}</ul>` : '<p class="muted">Aucun retour noté pour l’instant.</p>';
  return `${list}<div class="toolbar rv-fb-add"><input type="text" class="f-input" id="rv-fb-text" maxlength="1000" placeholder="Un retour, ex. Les clients veulent aussi payer en plusieurs fois" aria-label="Retour des parties prenantes">
    <select class="f-input" id="rv-fb-kind" aria-label="Type de retour">${RV_KINDS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
    <input type="text" class="f-input" id="rv-fb-key" maxlength="40" placeholder="Ticket (facultatif)" aria-label="Ticket concerné" style="max-width:150px">
    <button class="btn" data-act="rv-fb-add">Ajouter</button></div>`;
}
function viewReview() {
  const head = pageHead({ title: 'Sprint review', help: RV_HELP_BTN,
    sub: 'Préparez et menez la sprint review : ce qui a été terminé, l’objectif du sprint, les retours des parties prenantes et ce que cela change pour les releases. Rien n’est écrit dans Jira.' });
  if (!S.order.length) return head + `<section class="panel">${needJira()}</section>`;
  const need = sprintNeed();
  if (need) return head + `<section class="panel"><div class="hint">${esc(need)}</div></section>`;
  const s = rvCur();
  if (!s) return head + '<section class="panel"><p>Aucun sprint en cours ni terminé dans les tickets lus.</p></section>';
  RV.sel = s.name;
  const m = rvModel(s), r = m.rev || {}, st = { active: 'en cours', closed: 'terminé' };
  const opts = rvChoices().map(x => `<option value="${esc(x.name)}" ${x.name === s.name ? 'selected' : ''}>${esc(x.name)} (${st[x.state]})</option>`).join('');
  const goalFrom = { engagement: 'engagement du sprint planning', planning: 'sprint planning', Jira: 'saisi dans Jira' }[m.goalFrom];
  return `${head}
  <section class="panel" id="review">
    <div class="grid2"><div><label class="f" for="rv-sprint">Sprint</label><select class="f-input" id="rv-sprint" data-rv="sprint">${opts}</select>
      ${s.start || s.end ? `<p class="muted" style="margin:4px 0 0">Du ${s.start ? frDate(s.start) : '?'} au ${s.end ? frDate(s.end) : '?'}</p>` : ''}</div>
      <div class="toolbar" style="align-self:end;justify-content:flex-end"><button class="btn" data-act="rv-copy">Copier le compte rendu</button></div></div>
    <h3>Objectif du sprint</h3>
    <p id="rv-goal">${m.goal ? `« ${esc(m.goal)} » <span class="muted">(${goalFrom})</span>` : '<span class="muted">Aucun objectif : saisissez-le au sprint planning.</span>'}</p>
    <div class="ref-status" role="group" aria-label="Objectif du sprint atteint ?"><span class="muted">Atteint ?</span>
      ${RV_VERDICT.map(([v, l]) => `<button class="btn small rv-v-${v}" data-act="rv-verdict" data-v="${v}" aria-pressed="${r.verdict === v}">${esc(l)}</button>`).join('')}</div>
    <label class="f" for="rv-note">Notes de la review</label>
    <textarea class="f-input" id="rv-note" data-rv="note" rows="2" placeholder="Ce qu’il faut retenir, ex. Démo appréciée ; le paiement QR code part en production lundi">${esc(r.note || '')}</textarea>
    ${rvFigHTML(m)}
    ${rvBurnHTML(s)}
  </section>
  <div class="home-grid rv-grid">
    <section class="panel" id="rv-demo"><h3>À montrer : terminés <span class="muted">(${m.done.length})</span></h3>${rvDemoHTML(m)}</section>
    <section class="panel" id="rv-open"><h3>Non terminés <span class="muted">(${m.open.length + m.later.length})</span></h3>
      ${m.open.length || m.later.length ? `<p class="muted">Ils retournent au backlog ou passent au sprint suivant : dites-le, sans les montrer.</p><ul class="home-list">${m.open.map(i => rvItem(i, esc(i.status))).join('')}${m.later.map(i => rvItem(i, `terminé plus tard (${esc(sprLast(i))})`)).join('')}</ul>` : `<p class="home-ok">${ico('check')} Tout est terminé</p>`}</section>
    <section class="panel" id="rv-feedback"><h3>Retours des parties prenantes</h3>${rvFbHTML(m)}</section>
    <section class="panel" id="rv-rel"><h3>Releases</h3>${rvRelHTML()}</section>
  </div>`;
}
