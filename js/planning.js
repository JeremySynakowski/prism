/* Prism — Onglet Sprint planning (menu Sprint) : la proposition du PO pour le prochain sprint. */
'use strict';

/* =====================================================================
   Sprint planning : le PO arrive avec un objectif de sprint et une proposition de tickets, pris dans l'ordre du
   backlog, à confronter à la capacité de l'équipe. Tout est calculé sur les tickets déjà lus (champ « Sprint »,
   story points, liens) et la vélocité de la prévision de release ; la préparation reste dans Prism (S.scrum.plans,
   voir scrumClean dans stockage.js). Un ticket hors candidats (autre sprint, autre type) s'ajoute par sa clé ou par
   recherche parmi les tickets lus.
   « Figer l'engagement » garde la proposition retenue (clés, points, objectif) pour la comparer à ce qui sera livré,
   puis, si le sprint Jira diffère, propose de le mettre à jour après aperçu et confirmation : tickets placés dans le
   sprint, ou renvoyés dans le backlog Jira (POST /api/jira/sprint, deuxième et dernière écriture vers Jira avec le WSJF).
   ===================================================================== */
const PL = { sel: null, more: 0 };   // sprint affiché ; pages de tickets candidats en plus
const PL_PAGE = 30;
const plPlans = () => S.scrum.plans;
const plOf = name => plPlans().find(p => p.sprint === name) || null;
const plIn = (i, name) => (i.sprints || []).some(s => s.name === name);
// Ticket déjà prévu dans un autre sprint en cours ou à venir : pas candidat (sauf s'il est déjà proposé)
const plOthers = (i, name) => (i.sprints || []).filter(s => s.name !== name && (s.state === 'active' || s.state === 'future')).map(s => s.name);
const plElsewhere = (i, name) => plOthers(i, name).length > 0;
const plSum = l => l.reduce((a, i) => a + (num(i.sp) || 0), 0);
// Sprints que l'on peut préparer : à venir et en cours dans Jira (le sprint démarre souvent juste après le planning),
// puis ceux préparés dans Prism sous un nom pas encore lu dans Jira
function plChoices() {
  const idx = sprintIndex(), by = s => (s.start || '9999') + '|' + s.name;
  const jira = [...idx.values()].filter(s => s.state === 'future' || s.state === 'active')
    .sort((a, b) => (a.state === b.state ? 0 : a.state === 'active' ? 1 : -1) || by(a).localeCompare(by(b), 'fr', { numeric: true }));
  const own = plPlans().filter(p => !idx.has(p.sprint)).map(p => ({ name: p.sprint, state: '', start: '', end: '', goal: '' }));
  return [...jira, ...own.filter(x => !jira.some(s => s.name === x.name))];
}
function plCur() {
  const l = plChoices();
  return l.find(s => s.name === PL.sel) || l.find(s => s.state === 'future') || l[0] || null;
}
// Proposition du sprint : celle enregistrée, sinon les tickets ouverts déjà dans le sprint Jira
const plJiraKeys = name => ordered().filter(i => sprWork(i) && isOpen(i) && plIn(i, name)).map(i => i.key);
const plKeys = name => { const p = plOf(name); return p ? p.keys : plJiraKeys(name); };
function plEnsure(name) {
  let p = plOf(name);
  if (!p) { p = { sprint: name, goal: '', avail: 100, keys: plJiraKeys(name), committed: null }; plPlans().push(p); }
  return p;
}
// Capacité : vélocité moyenne × disponibilité de l'équipe (absences, congés), ou null si la vélocité est inconnue
function plCap(p) {
  const v = fcVelocity(), a = p ? p.avail : 100;
  return v.src ? { v, avail: a, low: v.avg * a / 100 * SPR_MARGIN, high: v.avg * a / 100 } : { v, avail: a, low: null, high: null };
}
const plVerdict = (pts, cap) => cap.high === null ? null : sprVerdict(pts, cap.high);
// Modèle de l'écran : { s, p, keys, cand, sel, pts, unest, notReady, cap, verdict, toAdd, notProposed, missing }
function plModel(s) {
  const name = s.name, p = plOf(name), keys = new Set(plKeys(name)), c = healthCtx(), rules = sprintRules();
  // Tickets proposés (même ajoutés hors candidats : autre sprint, autre type), puis candidats
  const all = ordered().filter(i => (keys.has(i.key) && !i.subtask) || (sprWork(i) && isOpen(i) && (plIn(i, name) || !plElsewhere(i, name))));
  let free = PL_PAGE * (1 + PL.more);
  const cand = all.filter(i => keys.has(i.key) || plIn(i, name) || free-- > 0).map(i => ({ i, on: keys.has(i.key), jira: plIn(i, name),
    why: isOpen(i) ? rules.map(r => ({ r, d: r.test(i, c) })).filter(x => x.d) : [] }));
  const hidden = all.length - cand.length, sel = cand.filter(x => x.on), pts = plSum(sel.map(x => x.i)), cap = plCap(p);
  return { s, p, cand, hidden, sel, pts, cap, verdict: plVerdict(pts, cap), unest: sel.filter(x => num(x.i.sp) === null).length,
    notReady: sel.filter(x => x.why.length), toAdd: sel.filter(x => !x.jira && isOpen(x.i)).map(x => x.i.key),
    notProposed: cand.filter(x => x.jira && !x.on && isOpen(x.i)).map(x => x.i.key), missing: [...keys].filter(k => !iss(k)) };
}

/* ---- Actions ---- */
function plOpen(name) { PL.sel = name; PL.more = 0; drawerKey = null; $('#drawer-root').innerHTML = ''; go('planning'); }
function plNew() {
  const el = $('#pl-new'), name = el ? el.value.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
  if (!name) return toast('Indiquez le nom du sprint, tel qu’il sera dans Jira (ex. Sprint 15)', 'err');
  plEnsure(name); PL.sel = name; PL.more = 0; save(); render();
}
function plToggle(k, on) {
  const s = plCur(); if (!s) return;
  const p = plEnsure(s.name), set = new Set(p.keys);
  if (on) set.add(k); else set.delete(k);
  const pos = new Map(S.order.map((x, n) => [x, n]));
  p.keys = [...set].sort((a, b) => (pos.has(a) ? pos.get(a) : 1e9) - (pos.has(b) ? pos.get(b) : 1e9));
  save(); render();
}
function plFromJira() {
  const s = plCur(); if (!s) return;
  plEnsure(s.name).keys = plJiraKeys(s.name); save(); render(); toast('Proposition reprise du sprint Jira', 'ok');
}
function plGoalJira() {
  const s = plCur(); if (!s || !s.goal) return;
  plEnsure(s.name).goal = s.goal; save(); render();
}
async function plCommit() {
  const s = plCur(); if (!s) return;
  const m = plModel(s), p = plEnsure(s.name);
  if (!m.sel.length) return toast('Cochez d’abord les tickets proposés pour ce sprint', 'err');
  if (p.committed && !await confirmBox(`Remplacer l’engagement figé le ${frDate(p.committed.at)} par la proposition actuelle (${plural(m.sel.length, 'ticket')}, ${sprPt(m.pts)}) ?`)) return;
  p.committed = { at: todayS(), goal: p.goal, items: m.sel.map(x => ({ key: x.i.key, sp: num(x.i.sp) })) };
  save(); render(); toast(`Engagement figé : ${plural(m.sel.length, 'ticket')}, ${sprPt(m.pts)}`, 'ok');
  plSync(s, m);
}

/* ---- Ajout d'un ticket hors candidats, par sa clé ou par recherche parmi les tickets lus ---- */
function plFind(q) {
  const s = plCur(), n = refNorm(q).trim(); if (!s || !n) return [];
  const keys = new Set(plKeys(s.name));
  return ordered().filter(i => !i.subtask && !keys.has(i.key) && (refNorm(i.key).includes(n) || refNorm(i.summary).includes(n))).slice(0, 8);
}
function plFindHTML(q) {
  const s = plCur(); if (!s || !String(q || '').trim()) return '';
  const l = plFind(q), other = i => plOthers(i, s.name);
  if (!l.length) return '<p class="muted" style="margin:6px 0 0">Aucun ticket trouvé parmi les tickets lus (hors sous-tâches et tickets déjà proposés).</p>';
  return `<ul class="ref-found">${l.map(i => `<li><button class="link" data-act="pl-add" data-key="${esc(i.key)}">+ ${esc(i.key)}</button> ${typeBadge(i)} ${esc(short(i.summary, 90))} ${stBadge(i)}${other(i).length ? ` <span class="chip">${esc(other(i).join(', '))}</span>` : ''}</li>`).join('')}</ul>`;
}
function plAdd(raw) {
  const s = plCur(); if (!s) return;
  const q = String(raw || '').trim(), k = q.toUpperCase();
  if (!q) return toast('Saisissez la clé d’un ticket (ex. PAY-123) ou cherchez-le par son titre', 'err');
  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(k)) {
    const l = plFind(q);
    return l.length === 1 ? plAdd(l[0].key) : toast(l.length ? 'Plusieurs tickets correspondent : choisissez-le dans la liste' : `Aucun ticket trouvé pour « ${q} »`, 'err');
  }
  const i = iss(k);
  if (!i) return toast(`${k} introuvable dans le backlog lu : vérifiez la clé, ou relisez le backlog (« Synchroniser ») s’il vient d’être créé`, 'err');
  if (i.subtask) return toast(`${k} est une sous-tâche : elle suit son ticket parent dans le sprint`, 'err');
  if (plKeys(s.name).includes(k)) return toast(`${k} est déjà proposé`, 'ok');
  plToggle(k, true); toast(`${k} ajouté à la proposition`, 'ok');
}

/* ---- Mise à jour du sprint dans Jira, après aperçu et confirmation ---- */
// Écarts entre l'engagement qui vient d'être figé et le sprint Jira : tickets à y placer, tickets à renvoyer dans le backlog.
// Annuler n'envoie rien ; l'engagement reste figé dans Prism.
function plSync(s, m) {
  const add = m.toAdd, rem = m.notProposed;
  if (!add.length && !rem.length) return;
  const x = sprintIndex().get(s.name);
  if (!x || !x.id) return modal('Sprint à mettre à jour dans Jira', `<div id="pl-sync-none"><p>L’engagement est figé dans Prism.</p>
    ${x ? `<p>Prism ne connaît pas encore l’identifiant du sprint « ${esc(s.name)} » dans Jira : <b>relisez le backlog (« Synchroniser »), puis figez à nouveau</b> pour mettre le sprint à jour.</p>`
      : `<p>Le sprint « ${esc(s.name)} » n’existe pas dans les tickets lus, et Prism ne crée pas de sprint. <b>Créez le sprint dans Jira, relisez le backlog, puis figez à nouveau.</b></p>
        <p class="muted">Prism reconnaît un sprint par les tickets qui y sont : placez-y au moins un ticket dans Jira avant de relire.</p>`}</div>`);
  const li = k => { const i = iss(k), o = i ? plOthers(i, s.name) : []; return `<li><b>${esc(k)}</b> ${esc(short(i ? i.summary : '', 70))}${o.length ? ` <span class="muted">(actuellement dans ${esc(o.join(', '))})</span>` : ''}</li>`; };
  const lists = `${add.length ? `<h4>À ajouter au sprint ${esc(s.name)} dans Jira (${add.length})</h4><ul>${add.map(li).join('')}</ul>` : ''}
    ${rem.length ? `<h4>À retirer du sprint ${esc(s.name)} (retour au backlog Jira) (${rem.length})</h4><ul>${rem.map(li).join('')}</ul>` : ''}`;
  if (!jiraSess.authenticated) return modal('Sprint à mettre à jour dans Jira', `<div id="pl-sync-none"><p>L’engagement est figé dans Prism, mais le sprint Jira diffère.
    <b>Connectez-vous à Jira (onglet Jira), puis figez à nouveau</b> pour le mettre à jour.</p>${lists}</div>`);
  const md = modal('Mettre à jour le sprint dans Jira', `<div id="pl-sync"><p>L’engagement est figé dans Prism. Le sprint « ${esc(s.name)} » diffère dans Jira : le mettre à jour ?</p>
    ${x.state === 'active' ? '<div class="hint">Ce sprint est en cours : le modifier change son périmètre, visible dans les rapports de sprint de Jira.</div>' : ''}
    <div style="max-height:50vh;overflow:auto">${lists}</div>
    <p class="muted">Seul le sprint de ces tickets change dans Jira : ni l’ordre du backlog, ni aucun autre champ. Annuler n’envoie rien : l’engagement reste figé dans Prism.</p></div>`, [
    { label: 'Annuler' },
    { label: 'Mettre à jour Jira', cls: 'primary', act: () => plSend(s, x, add, rem, md) },
  ]);
}
async function plSend(s, x, add, rem, md) {
  const body = $('.body', md), done = [], failed = [];
  let stop = '';
  $$('footer button', md).forEach(b => { b.disabled = true; });
  body.innerHTML = '<p>Mise à jour du sprint dans Jira…</p>';
  // 50 tickets au plus par liste et par envoi (limite de Jira et du serveur)
  for (let n = 0; n < Math.max(add.length, rem.length); n += 50) {
    const a = add.slice(n, n + 50), b = rem.slice(n, n + 50);
    let r;
    try { r = await api('/api/jira/sprint', Object.assign({ sprintId: x.id }, a.length ? { add: a } : {}, b.length ? { remove: b } : {})); } catch (e) { r = { status: 0, data: { ok: false, error: e.message } }; }
    if (r.status === 404) {
      // Serveur démarré avant la mise à jour de Prism : il ne connaît pas encore cette route
      stop = 'Le serveur de Prism doit être redémarré pour mettre à jour le sprint dans Jira : fermez la fenêtre noire du serveur et relancez « Lancer-Prism.cmd ». Les tickets restants n’ont pas été envoyés.';
      break;
    }
    if (!r.data || !r.data.ok) {
      [...a, ...b].forEach(k => failed.push({ key: k, error: (r.data && r.data.error) || `Erreur ${r.status}` }));
      if (r.status === 401) { jiraSess.authenticated = false; stop = 'Session Jira absente ou expirée : connectez-vous dans l’onglet Jira, puis figez à nouveau.'; break; }
      continue;
    }
    r.data.results.forEach(y => (y.ok ? done : failed).push(y));
  }
  // Copie locale des sprints des tickets déplacés : un ticket n'est que dans un sprint ouvert à la fois, les sprints clos restent
  const entry = Object.values(S.issues).flatMap(i => i.sprints || []).find(y => y.name === s.name);
  done.forEach(y => {
    const i = iss(y.key); if (!i || !Array.isArray(i.sprints)) return;
    const keep = i.sprints.filter(z => z.state === 'closed');
    i.sprints = add.includes(y.key) && entry ? [...keep, Object.assign({}, entry)] : keep;
    i.sprint = activeSprints(i.sprints);
  });
  if (done.length) { jiraDirty = true; invalidateModel(); }
  save(); render();
  modal('Sprint mis à jour dans Jira', `<div id="pl-sync-res">${stop ? `<div class="errbox">${esc(stop)}</div>` : ''}<p>${plural(done.length, 'ticket')} mis à jour dans Jira.</p>
    ${failed.length ? `<p>${plural(failed.length, 'ticket')} non mis à jour :</p><ul>${failed.map(y => `<li><b>${esc(y.key)}</b> : ${esc(y.error)}</li>`).join('')}</ul>` : ''}
    <p class="muted">Relisez le backlog (« Synchroniser ») pour vérifier le sprint dans Jira.</p></div>`);
}
async function plDelete() {
  const s = plCur(), p = s && plOf(s.name); if (!p) return;
  if (!await confirmBox(`Effacer la préparation du sprint « ${s.name} » (objectif, disponibilité, proposition${p.committed ? ', engagement figé' : ''}) ?\nJira n’est pas concerné.`)) return;
  S.scrum.plans = plPlans().filter(x => x !== p); save(); render();
}
function plChange(el) {
  const k = el.dataset.pl;
  if (k === 'sprint') { PL.sel = el.value; PL.more = 0; render(); return; }
  const s = plCur(); if (!s) return;
  if (k === 'avail') { const v = num(el.value); plEnsure(s.name).avail = v === null ? 100 : Math.min(200, Math.max(0, Math.round(v))); save(); render(); return; }
  if (k === 'goal') save();
}
function plInput(el) {
  if (el.dataset.pl === 'add') { const r = $('#pl-add-res'); if (r) r.innerHTML = plFindHTML(el.value); return; }
  const s = plCur(); if (!s || el.dataset.pl !== 'goal') return;
  plEnsure(s.name).goal = el.value.slice(0, 2000); saveSoon();
}
// Plan à partager (courriel, Teams, Confluence) : objectif, capacité, tickets proposés, points d'attention
function plExport(m) {
  const p = m.p || {}, s = m.s, goal = String(p.goal || '').trim(), dates = s.start || s.end ? ` (${s.start ? frDate(s.start) : '?'} → ${s.end ? frDate(s.end) : '?'})` : '';
  const cap = m.cap.high === null ? 'Capacité inconnue (pas de vélocité)' : `Capacité estimée : ${fcPts(m.cap.high)} points (vélocité moyenne ${sprVel(m.cap.v)}, disponibilité ${m.cap.avail} %)`;
  const line = x => `${x.i.key} ${x.i.summary} (${num(x.i.sp) === null ? 'non estimé' : sprPt(num(x.i.sp))})`;
  const warn = [...m.notReady.map(x => `${x.i.key} pas prêt : ${x.why.map(w => w.d).join(', ')}`), m.toAdd.length ? `À placer dans le sprint Jira : ${m.toAdd.join(', ')}` : ''].filter(Boolean);
  const text = [`Sprint planning · ${s.name}${dates}`, `Objectif : ${goal || 'à définir'}`, cap, `Proposition : ${plural(m.sel.length, 'ticket')}, ${sprPt(m.pts)}`,
    ...m.sel.map((x, n) => `${n + 1}. ${line(x)}`), ...(warn.length ? ['', 'Points d’attention', ...warn.map(w => '- ' + w)] : [])].join('\n');
  const html = `<h3>Sprint planning · ${esc(s.name)}${esc(dates)}</h3><p><strong>Objectif :</strong> ${esc(goal || 'à définir')}</p><p>${esc(cap)}</p>
    <p><strong>Proposition :</strong> ${esc(plural(m.sel.length, 'ticket'))}, ${esc(sprPt(m.pts))}</p><ol>${m.sel.map(x => `<li>${esc(line(x))}</li>`).join('')}</ol>
    ${warn.length ? `<h4>Points d’attention</h4><ul>${warn.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}`;
  return { text, html };
}
function plCopy() {
  const s = plCur(); if (!s) return;
  const m = plModel(s); if (!m.sel.length) return toast('Aucun ticket proposé à copier', 'err');
  const e = plExport(m);
  copyRich(e.html, e.text).then(() => toast('Plan du sprint copié : collez-le dans un courriel, Teams ou Confluence', 'ok')).catch(() => toast('Copie impossible', 'err'));
}

/* ---- Aide « Comment ça marche ? » (fenêtre à sommaire helpModal, discovery.js) ---- */
const PL_HELP_BTN = '<button class="btn small disc-help-btn" data-act="pl-help" title="Le rôle du PO, la capacité, la proposition, l’engagement">Comment ça marche ?</button>';
const PL_HELP = () => [
  ['role', 'Le rôle du PO', `<p>Au sprint planning, le PO arrive avec <b>un objectif de sprint</b> (pourquoi ce sprint a de la valeur) et <b>une proposition de tickets</b>, pris en haut du backlog ordonné. L’équipe choisit ce qu’elle peut faire : c’est elle qui s’engage.</p>
    <p>Cet onglet prépare cette proposition avant la réunion et la projette pendant : objectif, capacité, tickets, points d’attention.</p>`],
  ['capacite', 'La capacité', `<p>La capacité part de la <b>vélocité</b> de la prévision de release (historique des sprints Jira, ou vélocité saisie dans Réglages), prise en <b>moyenne</b> sur les derniers sprints terminés. Le verdict compare les points proposés à cette capacité : « Trop chargé » au-delà, « De la marge » sous 80 %.</p>
    <p>La <b>disponibilité</b> la corrige pour ce sprint : 80 % si un cinquième de l’équipe est absent, 50 % pendant les congés. C’est un repère, pas un engagement : ajustez-le avec l’équipe.</p>`],
  ['proposition', 'La proposition', `<ul class="disc-help-ul"><li>Les tickets candidats sont les stories, bugs et tâches ouverts, dans l’ordre du backlog Jira, qui ne sont pas déjà dans un autre sprint en cours ou à venir.</li>
    <li>Au départ, la proposition reprend les tickets déjà placés dans le sprint Jira. Cochez ou décochez pour l’ajuster (ou « Retirer ») ; les tickets sont rangés sous leur Epic, du WSJF le plus haut au plus bas ; le cumul des points suit l’ordre affiché, de la première à la dernière ligne, et montre où la capacité est dépassée.</li>
    <li>Un ticket hors de la liste (déjà dans un autre sprint, d’un autre type…) s’ajoute par sa clé (ex. PAY-123) ou en le cherchant par son titre parmi les tickets lus, dans « Ajouter un ticket ». Les sous-tâches suivent leur ticket parent.</li>
    <li>Un ticket « pas prêt » ne respecte pas la Definition of Ready (règles du panneau « Prochain sprint » : estimé, rattaché à un parent, non bloqué…) : à régler avant de s’engager.</li></ul>`],
  ['engagement', 'L’engagement', `<p>À la fin de la réunion, <b>« Figer l’engagement »</b> garde la proposition retenue (tickets, points, objectif) à la date du jour. Elle servira à comparer ce qui était prévu à ce qui a été livré.</p>
    <p>« Copier le plan » donne un texte à envoyer aux parties prenantes.</p>`],
  ['jira', 'Et Jira ?', `<p>Prism indique les écarts avec le sprint Jira (« à placer dans le sprint Jira », « dans le sprint Jira mais pas proposés »).</p>
    <p>Quand vous figez l’engagement et que le sprint Jira diffère, Prism affiche un <b>aperçu</b> : les tickets à ajouter au sprint dans Jira, et ceux à en retirer (renvoyés dans le backlog Jira). <b>« Mettre à jour Jira »</b> les déplace, puis donne le résultat ticket par ticket ; <b>« Annuler »</b> n’envoie rien, l’engagement reste figé dans Prism.</p>
    <p>Seul le sprint des tickets change : ni l’ordre du backlog, ni aucun autre champ. Avec l’envoi des notes WSJF, c’est la seule écriture de Prism dans Jira. Relisez ensuite le backlog (« Synchroniser ») pour vérifier.</p>
    <p>Prism ne crée pas de sprint. Un sprint pas encore créé dans Jira (ou encore vide) peut être préparé sous son nom : il sera reconnu dès que des tickets y seront placés ; créez-le dans Jira, relisez le backlog, puis figez à nouveau.</p>`],
];
const plHelp = sec => helpModal('pl-help-root', 'Sprint planning : comment ça marche ?', PL_HELP(), sec, [{ label: 'Fermer' }]);

/* ---- Rendu de l'onglet ---- */
function plRowsHTML(m) {
  const hi = m.cap.high, cums = new Map(), by = new Map(m.cand.map(x => [x.i.key, x]));
  // Tickets rangés sous leur Epic (et leur release), du WSJF le plus haut au plus bas dans une même Epic (sans note à la fin, ordre du backlog à égalité)
  const cas = sprCascade(m.cand.map(x => x.i));
  cas.forEach(g => g.epics.forEach(e => {
    const pos = new Map(e.l.map((i, n) => [i.key, n]));
    e.l.sort((a, b) => (wsjf(a.key) === null) - (wsjf(b.key) === null) || (wsjf(b.key) || 0) - (wsjf(a.key) || 0) || pos.get(a.key) - pos.get(b.key));
  }));
  // Cumul des points dans l'ordre affiché, de la première à la dernière ligne, quel que soit le WSJF d'une Epic à l'autre
  let cum = 0;
  cas.forEach(g => g.epics.forEach(e => e.l.forEach(i => { const x = by.get(i.key); if (x.on) cum += num(i.sp) || 0; cums.set(i.key, x.on ? cum : null); })));
  const row = x => {
    const i = x.i, sp = num(i.sp), c = cums.get(i.key), over = x.on && hi !== null && c > hi;
    const ready = !isOpen(i) ? stBadge(i) : x.why.length ? `<span class="home-warn">${ico('warn')} Pas prêt</span> <span class="muted">${x.why.map(w => esc(w.r.label + ' : ' + w.d)).join(' · ')}</span>` : `<span class="home-ok">${ico('check')} Prêt</span>`;
    const other = plOthers(i, m.s.name);
    return `<tr data-pl-row="${esc(i.key)}" class="pl-ticket ${x.on ? 'on' : ''}${over ? ' pl-over' : ''}">
      <td><input type="checkbox" data-plkey="${esc(i.key)}" ${x.on ? 'checked' : ''} aria-label="${esc('Proposer ' + i.key)}"></td>
      <td>${typeBadge(i)} <button class="link key" data-act="open" data-key="${esc(i.key)}">${esc(i.key)}</button> ${esc(short(i.summary, 70))}</td>
      <td class="num">${sp === null ? '<span class="muted">?</span>' : fcPts(sp)}</td>
      <td class="num">${c !== null ? `${over ? `<span class="home-warn" title="Capacité atteinte (${fcPts(hi)} pts) : ce ticket risque de ne pas tenir dans le sprint">${ico('warn')}</span> ` : ''}${fcPts(c)}` : ''}</td>
      <td class="num">${scoreHTML(i.key)}</td>
      <td>${ready}</td>
      <td>${x.jira ? '<span class="chip" title="Déjà placé dans ce sprint dans Jira">Sprint Jira</span>' : ''}${other.length ? `<span class="chip" title="Dans un autre sprint dans Jira : il le quittera si le sprint Jira est mis à jour">${esc(other.join(', '))}</span>` : ''}</td>
      <td>${x.on ? `<button class="btn small" data-act="pl-remove" data-key="${esc(i.key)}" title="Retirer ce ticket de la proposition">Retirer</button>` : ''}</td></tr>`;
  };
  const withRel = cas.some(g => g.rel);
  return cas.map(g => `${withRel ? `<tr class="pl-relrow" data-pl-rel="${esc(g.rel ? g.rel.id : '')}"><td colspan="8">${sprRelLabel(g)}</td></tr>` : ''}${g.epics.map(e =>
    `<tr class="pl-epicrow" data-pl-epic="${esc(e.f ? e.f.key : '')}"><td colspan="8">${sprEpicLabel(e)} <span class="muted">· ${plural(e.l.length, 'ticket')}</span></td></tr>${e.l.map(i => row(by.get(i.key))).join('')}`).join('')}`).join('');
}
function plSumHTML(m) {
  const n = m.sel.length, cap = m.cap;
  const verdict = m.verdict ? `pour une capacité de ${fcPts(cap.high)} : <span class="spr-v ${m.verdict}">${SPR_VERDICT[m.verdict]}</span>` : '<span class="muted">· capacité inconnue : pas de comparaison</span>';
  const keys = l => l.map(k => `<button class="link key" data-act="open" data-key="${esc(k)}">${esc(k)}</button>`).join(', ');
  return `<div class="pl-sum" id="pl-sum"><p><b>${plural(n, 'ticket')} proposé${n > 1 ? 's' : ''} · ${sprPt(m.pts)}</b> ${verdict}</p>
    ${m.unest ? `<p class="muted">${plural(m.unest, 'ticket')} non estimé${m.unest > 1 ? 's' : ''} : la charge réelle est plus élevée.</p>` : ''}
    ${m.notReady.length ? `<p><span class="home-warn">${ico('warn')}</span> ${plural(m.notReady.length, 'ticket')} pas prêt${m.notReady.length > 1 ? 's' : ''} : ${keys(m.notReady.map(x => x.i.key))}</p>` : n ? `<p class="home-ok">${ico('check')} Tous les tickets proposés sont prêts</p>` : ''}
    ${m.toAdd.length ? `<p id="pl-toadd">À placer dans le sprint Jira : ${keys(m.toAdd)}</p>` : ''}
    ${m.notProposed.length ? `<p id="pl-notprop">Dans le sprint Jira mais pas proposés : ${keys(m.notProposed)}</p>` : ''}
    ${m.missing.length ? `<p class="muted">${plural(m.missing.length, 'ticket')} proposé${m.missing.length > 1 ? 's' : ''} absent${m.missing.length > 1 ? 's' : ''} du backlog lu : ${esc(m.missing.join(', '))}</p>` : ''}</div>`;
}
function plCommitHTML(m) {
  const c = m.p && m.p.committed;
  if (!c) return '<p class="muted" id="pl-commit">Engagement pas encore figé : à la fin du planning, figez la proposition retenue pour la comparer ensuite à ce qui sera livré.</p>';
  const pts = c.items.reduce((a, x) => a + (x.sp || 0), 0);
  return `<p class="okbox" id="pl-commit">Engagement figé le ${frDate(c.at)} : ${plural(c.items.length, 'ticket')}, ${sprPt(pts)}${String(c.goal || '').trim() ? ` · objectif « ${esc(c.goal.trim())} »` : ''}.</p>`;
}
function viewPlanning() {
  const head = pageHead({ title: 'Sprint planning', help: PL_HELP_BTN,
    sub: 'Préparez votre proposition pour le sprint : un objectif, la capacité de l’équipe et les tickets pris dans l’ordre du backlog. En figeant l’engagement, vous pouvez mettre à jour le sprint dans Jira, après aperçu et confirmation.' });
  if (!S.order.length) return head + `<section class="panel">${needJira()}</section>`;
  const need = sprintNeed();
  if (need) return head + `<section class="panel"><div class="hint">${esc(need)}</div></section>`;
  const s = plCur();
  const newBox = `<div class="toolbar pl-newbox"><label class="f" for="pl-new" style="margin:0">Sprint pas encore dans les tickets lus :</label>
    <input type="text" class="f-input" id="pl-new" placeholder="Nom du sprint dans Jira, ex. Sprint 15" style="max-width:320px"><button class="btn" data-act="pl-new">Préparer</button></div>`;
  if (!s) return head + `<section class="panel"><p>${esc(sprNoFuture)}</p>${newBox}</section>`;
  PL.sel = s.name;
  const m = plModel(s), p = m.p, cap = m.cap, st = { future: 'à venir', active: 'en cours' };
  const opts = plChoices().map(x => `<option value="${esc(x.name)}" ${x.name === s.name ? 'selected' : ''}>${esc(x.name)}${x.state ? ` (${st[x.state]})` : ' (préparé dans Prism)'}</option>`).join('');
  const capTxt = cap.high === null ? `<b>Capacité inconnue</b> : sans vélocité, la proposition ne peut pas être comparée. Saisissez-la dans <button class="link" data-act="fc-settings">Réglages</button>.`
    : `<b>Capacité estimée : ${fcPts(cap.high)} points</b> <span class="muted">(vélocité moyenne ${sprVel(cap.v)}, ${sprVelSrc(cap.v)} × disponibilité ${cap.avail} %)</span>`;
  const jiraGoal = s.goal && s.goal !== (p ? p.goal : '') ? `<p class="muted" id="pl-jira-goal">Objectif saisi dans Jira : « ${esc(s.goal)} » <button class="btn small" data-act="pl-goal-jira">Reprendre</button></p>` : '';
  return `${head}
  <section class="panel" id="planning">
    <div class="grid2"><div><label class="f" for="pl-sprint">Sprint</label><select class="f-input" id="pl-sprint" data-pl="sprint">${opts}</select>
        ${s.start || s.end ? `<p class="muted" style="margin:4px 0 0">Du ${s.start ? frDate(s.start) : '?'} au ${s.end ? frDate(s.end) : '?'}</p>` : ''}</div>
      <div><label class="f" for="pl-avail">Disponibilité de l’équipe (%)</label><input type="number" min="0" max="200" step="5" class="f-input" id="pl-avail" data-pl="avail" value="${cap.avail}" title="Absences, congés, formation : 80 % si un cinquième de l’équipe est absent"></div></div>
    ${newBox}
    <label class="f" for="pl-goal">Objectif du sprint</label>
    <textarea class="f-input" id="pl-goal" data-pl="goal" rows="2" placeholder="Pourquoi ce sprint a de la valeur, en une phrase, ex. Un client peut payer sans contact en magasin">${esc(p ? p.goal : '')}</textarea>
    ${jiraGoal}
    <div class="hint pl-capbox">${capTxt}</div>
    ${plSumHTML(m)}
    <div class="toolbar"><button class="btn primary" data-act="pl-commit" title="Garder la proposition retenue (tickets, points, objectif) pour la comparer à ce qui sera livré ; si le sprint Jira diffère, aperçu puis mise à jour de Jira sur confirmation">Figer l’engagement</button>
      <button class="btn" data-act="pl-copy">Copier le plan</button>
      <button class="btn" data-act="pl-jira" title="Remettre la proposition sur les tickets placés dans ce sprint dans Jira">Repartir du sprint Jira</button>
      <span class="grow"></span>${p ? '<button class="btn danger" data-act="pl-del">Effacer la préparation</button>' : ''}</div>
    ${plCommitHTML(m)}
    <h3>Tickets candidats <span class="muted">(ordre du backlog)</span></h3>
    <div class="toolbar pl-addbox"><label class="f" for="pl-add" style="margin:0">Ajouter un ticket :</label>
      <input type="search" class="f-input" id="pl-add" data-pl="add" autocomplete="off" placeholder="Clé ou titre, ex. PAY-123 ou paiement" style="max-width:360px" title="Même déjà dans un autre sprint ou d’un autre type : par sa clé, ou cherché par son titre parmi les tickets lus">
      <button class="btn" data-act="pl-add">Ajouter</button></div>
    <div id="pl-add-res"></div>
    <div class="tablewrap"><table class="grid pl-table"><thead><tr><th>Proposé</th><th>Ticket</th><th class="num">Points</th><th class="num" title="Points cumulés des tickets proposés">Cumul</th><th class="num">WSJF</th><th>Prêt ?</th><th>Jira</th><th></th></tr></thead>
      <tbody>${plRowsHTML(m) || '<tr><td colspan="8" class="empty">Aucun ticket ouvert disponible : tous sont terminés ou déjà dans un autre sprint.</td></tr>'}</tbody></table></div>
    ${m.hidden > 0 ? `<p><button class="btn small" data-act="pl-more">Afficher ${Math.min(PL_PAGE, m.hidden)} ticket${Math.min(PL_PAGE, m.hidden) > 1 ? 's' : ''} de plus</button> <span class="muted">(${m.hidden} autre${m.hidden > 1 ? 's' : ''} plus bas dans le backlog)</span></p>` : ''}
  </section>`;
}
