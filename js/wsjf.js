/* Prism — Onglet Priorisation WSJF. */
'use strict';

/* ------------------------- Priorisation WSJF ------------------------- */
/* Deux familles, deux classements (voir famOf, modele.js) : les Epics / Features, dimensionnées en
   jours, classées entre elles ; les Stories / Tâches, en Fibonacci, classées à l'intérieur de leur parent. */
function wsjfTypes() { const t = S.settings.wsjf.types; return t || typesPresent().map(x => x.name); }
const wsjfFamily = () => S.settings.wsjf.family === 'work' ? 'work' : 'big';
// Groupes affichés : un seul pour les Epics / Features (grp null), un par parent pour les Stories / Tâches
// Tableau vide : pourquoi, et le geste qui le remplit (recherche à effacer, tickets terminés à inclure)
function wsjfEmpty(w) {
  const done = w.showDone ? '' : '<button class="btn small" data-act="wsjf-showdone">Inclure les tickets terminés</button>';
  if (filters.q.trim()) return emptyBlock(`Aucun ticket ne correspond à « ${esc(filters.q.trim())} »${w.showDone ? '' : ' (tickets terminés masqués)'}.`,
    `<span class="empty-acts"><button class="btn small" data-act="filters-clear">Effacer la recherche</button>${done}</span>`);
  if (!w.showDone) return emptyBlock('Aucun ticket à afficher : les tickets terminés sont masqués.', done);
  return emptyBlock('Aucun ticket ne correspond aux filtres : essayez d’autres types.');
}
function wsjfList() {
  const w = S.settings.wsjf, fam = wsjfFamily(), types = wsjfTypes(), q = filters.q.toLowerCase();
  const list = ordered().filter(i => !i.subtask && famOf(i) === fam && types.includes(i.type) && (w.showDone || i.cat !== 'done') &&
    (!q || (i.key + ' ' + i.summary + ' ' + (LV(i.key).objective || '')).toLowerCase().includes(q)));
  return fam === 'big' ? [{ grp: null, ...rankList(list, w.sort) }] : workGroups(list, w.sort);
}
// Rangs Jira et WSJF d'une liste dans l'ordre du backlog (onglet WSJF, classement de la roadmap)
function rankList(list, sort) {
  const jiraRank = new Map(list.map((i, n) => [i.key, n + 1]));
  const score = new Map(list.map(i => [i.key, wsjf(i.key)]));   // calculé une fois, pas à chaque comparaison du tri
  const byScore = list.slice().sort((a, b) => (score.get(b.key) ?? -1) - (score.get(a.key) ?? -1) || jiraRank.get(a.key) - jiraRank.get(b.key));
  const wRank = new Map(byScore.filter(i => score.get(i.key) !== null).map((i, n) => [i.key, n + 1]));
  return { list: sort === 'wsjf' ? byScore : list, jiraRank, wRank, score };
}
// Parent de rattachement d'une story : son premier ancêtre de la famille Epics / Features ('' : sans parent)
function workParent(i) {
  const seen = new Set(); let k = i.parent;
  while (k && !seen.has(k)) { seen.add(k); const p = iss(k); if (!p || famOf(p) === 'big') return k; k = p.parent; }
  return '';
}
// Un groupe par parent, rangs calculés dans le groupe ; groupes dans l'ordre des parents (rang Jira,
// ou rang WSJF parmi les Epics / Features), « Sans parent » en dernier
function workGroups(list, sort) {
  const by = new Map();
  list.forEach(i => { const k = workParent(i); if (!by.has(k)) by.set(k, []); by.get(k).push(i); });
  const pos = new Map(rankList(ordered().filter(i => !i.subtask && famOf(i) === 'big'), sort).list.map((i, n) => [i.key, n]));
  const at = k => k === '' ? 2e9 : pos.has(k) ? pos.get(k) : 1e9;
  return [...by.keys()].sort((a, b) => at(a) - at(b)).map(k => ({ grp: k, ...rankList(by.get(k), sort) }));
}
// Ligne d'en-tête d'un groupe (parent cliquable, nombre de tickets, WSJF du parent)
function grpHead(k, n, cols) {
  const p = k && iss(k), s = p ? scoreText(k) : '';
  const who = !k ? '<b>Sans parent</b>' : p ? `${typeBadge(p)} <button class="link grp-key" data-act="open" data-key="${esc(k)}">${esc(k)}</button> <b>${esc(p.summary)}</b>` : `<b>${esc(k)}</b>`;
  return `<tr class="grp" data-grp="${esc(k)}"><td colspan="${cols}">${who} <span class="muted">· ${n} ticket${n > 1 ? 's' : ''}${s ? ` · WSJF ${s}` : ''}</span></td></tr>`;
}
const grpAttr = g => g.grp === null ? '' : ` data-grp="${esc(g.grp)}"`;
// Rang WSJF et écart avec le rang Jira (flèche vers le haut : plus haut ; vers le bas : plus bas)
function wRankHTML(jr, wr) {
  const d = wr ? jr - wr : 0;
  return wr ? `<b>${wr}</b> ${d > 0 ? `<span class="delta up" title="${plural(d, 'place')} plus haut que dans Jira">${ico('up')}${d}</span>` : d < 0 ? `<span class="delta down" title="${plural(-d, 'place')} plus bas que dans Jira">${ico('down')}${-d}</span>` : ''}` : '<span class="muted">–</span>';
}
function fibSelect(k, f) {
  const v = num(LV(k)[f]);
  const opts = FIB.slice();
  if (v !== null && !opts.includes(v)) { opts.push(v); opts.sort((a, b) => a - b); }
  return `<select data-wsjf="${f}" data-key="${esc(k)}" aria-label="${f}"><option value="">–</option>${opts.map(n => `<option value="${n}" ${v === n ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
}
// Taille en jours (Epics / Features) : nombre positif, demi-journées acceptées, affiché « 45 j »
const fmtDays = v => v === null || v === undefined ? '' : String(v).replace('.', ',');
function daysInput(k) {
  return `<span class="days"><input type="text" inputmode="decimal" data-wsjfd="jd" data-key="${esc(k)}" value="${esc(fmtDays(num(LV(k).jd)))}" placeholder="–" aria-label="Taille en jours" title="Taille en jours (demi-journées acceptées, ex. 4,5)"> j</span>`;
}
const wsjfInput = (k, f) => f === 'jd' ? daysInput(k) : fibSelect(k, f);
// Saisie d'une taille en jours : vide (efface), ou nombre positif arrondi à la demi-journée
function parseDays(s) {
  s = String(s || '').trim().replace(/\s*j(ours?)?$/i, '').replace(',', '.');
  if (!s) return { v: null };
  const n = num(s);
  return n === null || n <= 0 ? { err: true } : { v: Math.max(0.5, Math.round(n * 2) / 2) };
}
// En-têtes du tableau : nom complet et question à se poser, en infobulle (soulignés en pointillé)
const thHelp = (label, tip) => `<th class="th-help" title="${esc(tip)}">${esc(label)}</th>`;
function wsjfTips(fam) {
  const inP = fam === 'big' ? '' : ' au sein du parent';
  return {
    jira: `Rang Jira : position du ticket dans le backlog Jira${inP}. Où l’équipe le prendrait-elle aujourd’hui ?`,
    score: 'Score WSJF (Weighted Shortest Job First) = (VM + Urg. + RR|OE) ÷ Taille. Quel ticket rapporte le plus pour l’effort ? Plus le score est élevé, plus tôt le faire.',
    rank: `Rang WSJF : position selon le score WSJF${inP}, et écart avec le rang Jira (flèche vers le haut : plus haut ; vers le bas : plus bas). Faut-il réordonner le backlog dans Jira ?`,
  };
}

/* ---- Aide « Comment ça marche » de l'onglet : fenêtre à sommaire (helpModal, discovery.js), contenu statique ----
   Les libellés repris ici sont ceux de l'onglet (boutons, FIB, WSJF_FIELDS, fenêtre d'envoi) : les garder alignés. */
const WSJF_HELP_BTN = '<button class="btn small disc-help-btn" data-act="wsjf-help" title="Principe, familles, notes, ordre, envoi vers Jira, avec un exemple">Comment ça marche ?</button>';
const WSJF_HELP = () => [
  ['principe', 'Le principe', `<p>Le WSJF (<i>Weighted Shortest Job First</i>) fait passer d’abord ce qui rapporte le plus pour le moins d’effort : un petit ticket très utile avant un gros ticket à peine plus utile.</p>
    <p class="disc-help-tip"><b>WSJF = (Valeur métier + Urgence + Réduction de risque / opportunité) ÷ Taille</b></p>
    <dl class="disc-help-dl">${WSJF_FIELDS.slice(0, 3).map(([, l, a, d]) => `<dt>${esc(l)} (${esc(a)})</dt><dd>${esc(d.charAt(0).toUpperCase() + d.slice(1))}</dd>`).join('')}
    <dt>Taille</dt><dd>L’effort : plus il est grand, plus le score baisse.</dd></dl>
    <p>Le numérateur est le <b>coût du délai</b> : ce que l’on perd à attendre. Plus le score est élevé, plus tôt faire le ticket.</p>`, 'Comprendre'],
  ['familles', 'Deux familles', `<dl class="disc-help-dl"><dt>${esc(FAMS.big)}</dt><dd>Taille en jours. Un seul classement pour toute la famille.</dd>
    <dt>${esc(FAMS.work)}</dt><dd>Taille en Fibonacci. Un classement à l’intérieur de chaque parent (feature, ou epic à défaut) ; les tickets sans parent sont regroupés à la fin.</dd></dl>
    <p>Les tailles ne sont pas dans la même unité : un score de story (8,0) et un score de feature (0,36) ne se comparent pas. <b>Les scores ne se comparent qu’au sein d’une famille</b>, et pour les stories, au sein d’un même parent.</p>
    <p class="disc-help-tip"><b>Un type mal rangé ?</b> Onglet Jira, « Familles WSJF » : déplacez-le dans l’autre famille.</p>`, 'Comprendre'],
  ['notes', 'Notes en Fibonacci', `<p>Chaque note se choisit dans la suite ${FIB.join(', ')}. Les écarts grandissent avec les nombres : inutile de débattre entre 13 et 14, la précision n’existe pas à ce niveau.</p>
    <ul class="disc-help-ul"><li><b>Notez en relatif</b>, colonne par colonne : repérez le ticket le moins important de la colonne, donnez-lui 1, puis placez les autres par rapport à lui.</li>
    <li>Une note laissée vide compte pour 0. Il faut au moins une note et une taille pour obtenir un score.</li>
    <li>Si Jira a déjà des valeurs dans les champs WSJF associés, elles servent de point de départ à vos notes.</li></ul>`, 'Comprendre'],
  ['taille', 'La taille', `<dl class="disc-help-dl"><dt>${esc(FAMS.work)}</dt><dd>En Fibonacci, comme les autres notes : l’effort comparé aux autres tickets du même parent.</dd>
    <dt>${esc(FAMS.big)}</dt><dd>En jours de travail, demi-journées acceptées (ex. 4,5) ; affichée « 4,5 j ».</dd></dl>
    <p>Sans taille, pas de score : la colonne WSJF affiche « – » et le ticket n’a pas de rang WSJF.</p>`, 'Comprendre'],
  ['ordre', 'Ordre Jira, ordre WSJF', `<ul class="disc-help-ul"><li><b>Ordre Jira</b> : les tickets dans l’ordre du backlog Jira, tel que l’équipe le voit.</li>
    <li><b>Ordre WSJF</b> : du score le plus élevé au plus bas.</li>
    <li>La colonne <b>Rang WSJF</b> montre l’écart : <b class="delta up">${ico('up')}2</b>, le ticket monterait de 2 places ; <b class="delta down">${ico('down')}1</b>, il descendrait d’une place.</li></ul>
    <p>Prism ne modifie <b>jamais</b> l’ordre du backlog dans Jira. Le classement WSJF est une proposition : à vous de réordonner le backlog dans Jira si vous le décidez.</p>`, 'Utiliser'],
  ['envoi', 'Envoyer vers Jira', `<p>Vos notes restent dans Prism tant que vous ne les envoyez pas.</p>
    <ol class="disc-help-ul"><li>Une fois : Configuration › Champs Jira utilisés, associez les champs WSJF de Jira (Valeur métier, Urgence, Réduction de risque, tailles, Score WSJF).</li>
    <li>« Envoyer vers Jira » ouvre un <b>aperçu</b> : ticket par ticket, l’ancienne et la nouvelle valeur. Seules les valeurs qui diffèrent sont envoyées.</li>
    <li>« Écrire dans Jira » confirme l’envoi ; « Annuler » n’écrit rien.</li></ol>
    <p>Prism écrit <b>seulement vos notes</b>, la taille et le score WSJF, dans les champs associés : jamais l’ordre du backlog, jamais un autre champ.</p>
    <p class="disc-help-tip"><b>Attention :</b> la taille des stories est souvent le champ des story points, c’est-à-dire l’estimation de l’équipe. L’aperçu le signale : vérifiez avec elle avant d’envoyer.</p>`, 'Utiliser'],
  ['csv', 'Export CSV', `<p>« Exporter le classement (CSV) » télécharge la famille affichée, avec les filtres en cours (types, recherche, tickets terminés), triée par rang WSJF.</p>
    <p>Colonnes : rang WSJF, rang Jira, clé, type, résumé, statut, les quatre notes, le score, l’objectif, et le parent pour les stories. Séparateur point-virgule : le fichier s’ouvre directement dans Excel.</p>`, 'Utiliser'],
  ['exemple', 'Un exemple', `<div class="disc-help-case"><b>Feature A</b> · VM 13, Urg. 8, RR|OE 2, taille 20 j<br>(13 + 8 + 2) ÷ 20 = <b>1,15</b></div>
    <div class="disc-help-case"><b>Feature B</b> · VM 8, Urg. 3, RR|OE 1, taille 5 j<br>(8 + 3 + 1) ÷ 5 = <b>2,40</b></div>
    <p>A vaut plus que B, mais B passe devant : quatre fois plus petite, elle livre de la valeur bien plus tôt. Une fois B livrée, A garde le même score et passe en tête.</p>
    <p class="disc-help-tip"><b>Et si…</b> on découpait A en deux Features de 10 j, la première gardant presque toute la valeur (VM 13, Urg. 8, RR|OE 2) ? Son score passerait à (13 + 8 + 2) ÷ 10 = 2,30 : elle rejoindrait B en tête. Le découpage améliore souvent le WSJF.</p>`, 'Pour aller plus loin'],
  ['erreurs', 'Erreurs courantes', `<ul class="disc-help-ul"><li><b>Comparer des scores entre familles</b>, ou entre stories de parents différents.</li>
    <li><b>Noter seul</b> : la valeur et l’urgence se discutent avec les parties prenantes, la taille avec l’équipe.</li>
    <li><b>Noter dans l’absolu</b> plutôt qu’en comparant les tickets entre eux : tout finit à 8 ou 13 et le classement ne dit plus rien.</li>
    <li><b>Oublier la taille</b> : pas de taille, pas de score.</li>
    <li><b>Confondre urgence et valeur</b> : un ticket peut être précieux sans être pressé.</li>
    <li><b>Envoyer la taille des stories vers Jira</b> sans l’accord de l’équipe, quand c’est le champ des story points.</li>
    <li><b>Appliquer le classement à la lettre</b> : il éclaire la décision, les dépendances et la capacité comptent aussi.</li></ul>`, 'Pour aller plus loin'],
];
function wsjfHelp() { helpModal('wsjf-help', 'Priorisation WSJF : comment ça marche', WSJF_HELP(), null, [{ label: 'Fermer' }]); }

const wsjfHead = () => ({ title: 'Priorisation WSJF', help: WSJF_HELP_BTN,
  sub: 'Notez chaque ticket : Prism calcule son score et propose l’ordre qui livre le plus de valeur au plus tôt.' });
function viewWsjf() {
  if (!S.order.length) return pageNeedJira(wsjfHead());
  const w = S.settings.wsjf, types = wsjfTypes(), fam = wsjfFamily(), fields = famFields(fam);
  const groups = wsjfList(), all = groups.flatMap(g => g.list);
  const scored = all.filter(i => wsjf(i.key) !== null).length, cols = 7 + fields.length;
  const rows = groups.map(g => (g.grp === null ? '' : grpHead(g.grp, g.list.length, cols)) + g.list.map(i => {
    const jr = g.jiraRank.get(i.key), wr = g.wRank.get(i.key);
    return `<tr${grpAttr(g)}>
      <td class="muted">${jr}</td>
      <td>${typeBadge(i)}</td>
      <td class="key"><button class="link key" data-act="open" data-key="${esc(i.key)}">${esc(i.key)}</button></td>
      <td>${esc(i.summary)}${chgMark(i.key)}${carriedChip(i)}${LV(i.key).objective ? ` <span class="chip">${esc(LV(i.key).objective)}</span>` : ''}</td>
      <td>${stBadge(i)}</td>
      ${fields.map(([f]) => `<td>${wsjfInput(i.key, f)}</td>`).join('')}
      <td class="score" data-score="${esc(i.key)}">${scoreHTML(i.key)}</td>
      <td data-wrank="${esc(i.key)}">${wRankHTML(jr, wr)}</td>
    </tr>`;
  }).join('')).join('');
  const famTypes = typesPresent().filter(t => famOfType(t.name, t.level) === fam), tips = wsjfTips(fam);
  return `${pageHead(wsjfHead())}
  <section class="panel">
    <div class="tiles">
      ${statTile('Tickets affichés', all.length)}
      ${statTile('Notés', `${scored}<small> sur ${all.length}</small>`, homeBar(all.length ? scored / all.length * 100 : 0, '', `${scored} notés sur ${all.length}`),
        all.length - scored ? `${all.length - scored} à noter` : 'Tout est noté')}
    </div>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="Famille">
        ${Object.entries(FAMS).map(([f, l]) => `<button class="${fam === f ? 'on' : ''}" data-act="wsjf-family" data-v="${f}">${esc(l)}</button>`).join('')}
      </div>
      <div class="seg" role="group" aria-label="Ordre">
        <button class="${w.sort === 'jira' ? 'on' : ''}" data-act="wsjf-sort" data-v="jira">Ordre Jira</button>
        <button class="${w.sort === 'wsjf' ? 'on' : ''}" data-act="wsjf-sort" data-v="wsjf">Ordre WSJF</button>
      </div>
      <input type="search" aria-label="Rechercher un ticket (clé, résumé, objectif)" placeholder="Rechercher (clé, résumé, objectif)…" data-filter="q" value="${esc(filters.q)}" style="min-width:240px">
      <label class="chk"><input type="checkbox" data-wsjfopt="showDone" ${w.showDone ? 'checked' : ''}> Inclure les tickets terminés</label>
    </div>
    <div class="toolbar chips"><span class="muted">Types :</span>
      ${famTypes.map(t => `<label class="chk"><input type="checkbox" data-wtype="${esc(t.name)}" ${types.includes(t.name) ? 'checked' : ''}> ${typeBadge({ type: t.name, level: t.level })}</label>`).join('') || '<span class="muted">aucun type dans cette famille (réglage : Configuration › Familles WSJF)</span>'}
      <span class="grow"></span>
      <button class="btn" data-act="wsjf-csv">Exporter le classement (CSV)</button>
      <button class="btn" data-act="wsjf-push" title="Écrit vos notes et le score WSJF dans les champs Jira associés, après aperçu">Envoyer vers Jira</button>
    </div>
    <div class="tablewrap"><table class="grid">
      <thead><tr>${thHelp('Rang Jira', tips.jira)}<th>Type</th><th>Clé</th><th>Résumé</th><th>Statut</th>
        ${fields.map(([, l, a, d]) => thHelp(a, l + ' : ' + d)).join('')}${thHelp('WSJF', tips.score)}${thHelp('Rang WSJF', tips.rank)}</tr></thead>
      <tbody>${rows || `<tr><td colspan="${cols}" class="empty">${wsjfEmpty(w)}</td></tr>`}</tbody>
    </table></div>
  </section>`;
}
function wsjfCSV() {
  const fam = wsjfFamily(), groups = wsjfList();
  const q = v => { v = String(v ?? ''); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const head = ['Rang WSJF', 'Rang Jira', 'Clé', 'Type', 'Résumé', 'Statut', 'Valeur métier', 'Urgence', 'RR|OE', fam === 'big' ? 'Taille (jours)' : 'Taille', 'WSJF', 'Objectif'];
  const lines = [(fam === 'big' ? head : head.concat('Parent')).join(';')];
  groups.forEach(({ grp, list, jiraRank, wRank }) => {
    list.slice().sort((a, b) => (wRank.get(a.key) || 1e9) - (wRank.get(b.key) || 1e9) || jiraRank.get(a.key) - jiraRank.get(b.key)).forEach(i => {
      const l = LV(i.key), size = l[sizeKey(i)];
      const row = [wRank.get(i.key) || '', jiraRank.get(i.key), i.key, i.type, i.summary, i.status, l.bv ?? '', l.tc ?? '', l.rr ?? '', fam === 'big' ? fmtDays(size) : size ?? '', scoreText(i.key), l.objective || ''];
      if (grp !== null) row.push(grp ? parentLabel(grp) : 'Sans parent');
      lines.push(row.map(q).join(';'));
    });
  });
  download(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `priorisation-WSJF-${fam === 'big' ? 'epics-features' : 'stories-taches'}-${todayS()}.csv`);
}

/* --------------------- Envoi des notes WSJF vers Jira --------------------- */
// Écriture de Prism vers Jira, sur demande : champs WSJF associés, jamais l'ordre du backlog (l'autre : sprint des tickets, planning.js).
// Chaque taille va dans le champ de sa famille (jours ou Fibonacci) ; un seul champ « Score WSJF ».
const fmtN = v => v === null || v === undefined ? '—' : String(v).replace('.', ',');
// Taille : nommée par son champ Jira (« Story point estimate », « Effort »), car elle peut toucher l'estimation de l'équipe
const fieldName = (id, label) => ((J().allFields || []).find(x => x.id === id) || {}).name || `${label} (${id})`;
// all : toute valeur notée qui partirait si Jira différait (tickets à relire avant l'aperçu), pas seulement celles qui diffèrent
function wsjfPending(all) {
  const F = J().fields, out = [];
  ordered().filter(i => !i.subtask).forEach(i => {
    const jw = i.jw || {}, what = [];
    wsjfFieldsOf(i).forEach(([f, label]) => {
      const v = num(LV(i.key)[f]);
      if (F[f] && v !== null && (all || v !== num(jw[f]))) what.push({ f, label: f === 'js' || f === 'jd' ? fieldName(F[f], label) : label, from: jw[f], to: v });
    });
    const s = scoreRound(i.key);
    if (F.ws && s !== null && (all || s !== num(jw.ws))) what.push({ f: 'ws', label: 'Score WSJF', from: jw.ws, to: s });
    if (what.length) out.push({ i, what });
  });
  return out;
}
// Avant l'aperçu, les tickets qui ont des notes à envoyer sont relus dans Jira (jiraReread, jira.js) : « ancienne valeur » et
// « Rien à envoyer » viennent de Jira à jour ; un ticket modifié dans Jira depuis la lecture du backlog est signalé. Relecture en
// échec : rien n'est écrit. Le corps envoyé (wsjfSend) ne change pas.
async function wsjfPush() {
  const F = J().fields;
  if (TAB.ro) return tabBlocked();
  if (!jiraSess.authenticated) { go('jira'); return toast('Connectez-vous à Jira pour envoyer vos notes', 'err'); }
  if (![...WSJF_FIELDS.map(([f]) => f), 'jd', 'ws'].some(f => F[f])) { cfgOpen('jira-fields'); return toast('Associez d’abord vos champs WSJF (Configuration › Champs Jira utilisés)', 'err'); }
  if (ordered().some(i => !i.jw)) return toast('Relisez d’abord le backlog Jira : Prism doit connaître les valeurs actuelles de Jira', 'err');
  const keys = wsjfPending(true).map(x => x.i.key);
  if (!keys.length) return toast('Rien à envoyer : Jira a déjà vos notes', 'ok');
  const r = await jiraRereadWait('Envoyer vers Jira', keys);
  if (!r) return;
  if (r.error) return jiraRereadFailed('Envoyer vers Jira', r.error, () => wsjfPush());
  const at = jiraAt(r.at), lost = keys.filter(k => !r.keys.has(k));
  const lostHTML = lost.length ? `<div class="hint" id="wsjf-lost">${plural(lost.length, 'ticket')} introuvable${lost.length > 1 ? 's' : ''} dans Jira (supprimé${lost.length > 1 ? 's' : ''} ou inaccessible${lost.length > 1 ? 's' : ''}), donc pas relu${lost.length > 1 ? 's' : ''} et pas envoyé${lost.length > 1 ? 's' : ''} : ${esc(lost.join(', '))}.</div>` : '';
  const list = wsjfPending().filter(x => r.keys.has(x.i.key));
  if (!list.length) {
    if (lost.length) return modal('Envoyer vers Jira', `<p id="wsjf-reread">Relu dans Jira à ${at}. Rien d’autre à envoyer : Jira a déjà vos notes.</p>${lostHTML}`);
    return toast(`Rien à envoyer : Jira a déjà vos notes (relu à ${at})`, 'ok');
  }
  const n = list.reduce((a, x) => a + x.what.length, 0), nch = list.filter(x => r.changed.has(x.i.key)).length;
  const sp = list.some(x => x.what.some(w => w.f === 'js'));
  const rows = list.map(({ i, what }) => `<tr${r.changed.has(i.key) ? ' data-changed' : ''}><td class="key">${esc(i.key)}</td><td>${esc(short(i.summary, 60))}${r.changed.has(i.key) ? '<br><span class="chip chg-mod">modifié dans Jira depuis votre lecture</span>' : ''}</td>
    <td>${what.map(w => `${esc(w.label)} : ${esc(fmtN(w.from))} → ${esc(fmtN(w.to))}`).join('<br>')}</td></tr>`).join('');
  const m = modal('Envoyer vers Jira', `<p>${plural(list.length, 'ticket')}, ${plural(n, 'valeur')} à écrire dans Jira. Seules les valeurs qui diffèrent sont envoyées ; l’ordre du backlog n’est pas modifié.</p>
    <p class="muted" id="wsjf-reread">Valeurs actuelles relues dans Jira à ${at}${nch ? ` · ${nch} ticket${nch > 1 ? 's' : ''} modifié${nch > 1 ? 's' : ''} dans Jira depuis votre lecture du backlog : vérifiez avant d’écraser` : ''}.</p>
    ${lostHTML}
    ${sp ? `<div class="hint">La taille des stories / tâches est écrite dans « ${esc(fieldName(F.js, 'Taille'))} »${F.js === F.sp ? ', le champ des story points' : ''} : c’est l’estimation de l’équipe, vérifiez avec elle avant d’envoyer.</div>` : ''}
    <div style="max-height:55vh;overflow:auto"><table class="grid"><tbody>${rows}</tbody></table></div>`, [
    { label: 'Annuler' },
    { label: 'Écrire dans Jira', cls: 'primary', act: () => wsjfSend(list, m) },
  ]);
}
async function wsjfSend(list, m) {
  if (TAB.ro) return tabBlocked();   // jamais d'écriture vers Jira depuis un onglet en lecture seule
  const F = J().fields, body = $('.body', m), done = [], failed = [];
  let stop = '';
  $$('footer button', m).forEach(b => { b.disabled = true; });
  for (let n = 0; n < list.length; n += 10) {
    body.innerHTML = `<p>Écriture dans Jira… ${n} / ${plural(list.length, 'ticket')}</p>`;
    const part = list.slice(n, n + 10);
    const updates = part.map(({ i, what }) => ({ key: i.key, fields: Object.fromEntries(what.map(w => [F[w.f], w.to])) }));
    let r;
    try { r = await api('/api/jira/wsjf', { updates }); } catch (e) { r = { status: 0, data: { ok: false, error: e.message } }; }
    if (r.status === 404) {
      // Serveur démarré avant la mise à jour de Prism : il ne connaît pas encore cette route
      stop = 'Le serveur de Prism doit être redémarré pour envoyer vers Jira : fermez la fenêtre noire du serveur et relancez « Lancer-Prism.cmd ». Les tickets restants n’ont pas été envoyés.';
      break;
    }
    if (!r.data || !r.data.ok) {
      // Lot refusé en entier ; sans session, inutile d'envoyer les suivants
      const rest = r.status === 401 ? list.slice(n) : part;
      rest.forEach(({ i }) => failed.push({ key: i.key, error: (r.data && r.data.error) || `Erreur ${r.status}` }));
      if (r.status === 401) { jiraSess.authenticated = false; break; }
      continue;
    }
    r.data.results.forEach(x => {
      const it = part.find(y => y.i.key === x.key);
      // Taille écrite dans le champ des story points : la copie locale suit, la relecture n'y voit pas un changement
      if (x.ok && it) { it.what.forEach(w => { it.i.jw[w.f] = w.to; if (F.sp && F[w.f] === F.sp) it.i.sp = w.to; }); done.push(x.key); } else failed.push(x);
    });
  }
  jiraDirty = true; save();
  modal('Envoi vers Jira terminé', `${stop ? `<div class="errbox">${esc(stop)}</div>` : ''}<p>${plural(done.length, 'ticket')} mis à jour dans Jira.</p>
    ${failed.length ? `<p>${plural(failed.length, 'ticket')} non mis à jour :</p><ul>${failed.map(x => `<li><b>${esc(x.key)}</b> : ${esc(x.error)}</li>`).join('')}</ul>` : ''}`);
}
