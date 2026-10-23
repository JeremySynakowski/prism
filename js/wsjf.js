/* Prism — Onglet Priorisation WSJF. */
'use strict';

/* ------------------------- Priorisation WSJF ------------------------- */
/* Deux familles, deux classements (voir famOf, modele.js) : les Epics / Features, dimensionnées en
   jours, classées entre elles ; les Stories / Tâches, en Fibonacci, classées à l'intérieur de leur parent. */
function wsjfTypes() { const t = S.settings.wsjf.types; return t || typesPresent().map(x => x.name); }
const wsjfFamily = () => S.settings.wsjf.family === 'work' ? 'work' : 'big';
// Groupes affichés : un seul pour les Epics / Features (grp null), un par parent pour les Stories / Tâches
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
// Rang WSJF et écart avec le rang Jira (▲ plus haut, ▼ plus bas)
function wRankHTML(jr, wr) {
  const d = wr ? jr - wr : 0;
  return wr ? `<b>${wr}</b> ${d > 0 ? `<span class="delta up" title="${d} place(s) plus haut que dans Jira">▲${d}</span>` : d < 0 ? `<span class="delta down" title="${-d} place(s) plus bas que dans Jira">▼${-d}</span>` : ''}` : '<span class="muted">–</span>';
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
function viewWsjf() {
  if (!S.order.length) return `<section class="panel"><h2>Priorisation WSJF</h2>${needJira()}</section>`;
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
  const famTypes = typesPresent().filter(t => famOfType(t.name, t.level) === fam);
  return `
  <section class="panel">
    <h2>Priorisation WSJF du backlog Jira</h2>
    <p class="sub">WSJF = (Valeur métier + Urgence + Réduction de risque / opportunité) ÷ Taille, notes en Fibonacci (1 à 20).
      ${fam === 'big' ? 'Epics / Features : taille en jours, un seul classement pour toute la famille.' : 'Stories / Tâches : taille en Fibonacci, classement à l’intérieur de chaque parent (feature, ou epic à défaut).'}
      Les scores ne se comparent qu’au sein d’une famille. Vos notes restent dans l’outil jusqu’à ce que vous les envoyiez vers Jira, après aperçu ; l’ordre du backlog Jira n’est jamais modifié.</p>
    <div class="stats">
      <div class="stat"><b>${all.length}</b><span>tickets affichés</span></div>
      <div class="stat"><b>${scored}</b><span>notés</span></div>
      <div class="stat"><b>${all.length - scored}</b><span>à noter</span></div>
    </div>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="Famille">
        ${Object.entries(FAMS).map(([f, l]) => `<button class="${fam === f ? 'on' : ''}" data-act="wsjf-family" data-v="${f}">${esc(l)}</button>`).join('')}
      </div>
      <div class="seg" role="group" aria-label="Ordre">
        <button class="${w.sort === 'jira' ? 'on' : ''}" data-act="wsjf-sort" data-v="jira">Ordre Jira</button>
        <button class="${w.sort === 'wsjf' ? 'on' : ''}" data-act="wsjf-sort" data-v="wsjf">Ordre WSJF</button>
      </div>
      <input type="search" placeholder="Rechercher (clé, résumé, objectif)…" data-filter="q" value="${esc(filters.q)}" style="min-width:240px">
      <label class="chk"><input type="checkbox" data-wsjfopt="showDone" ${w.showDone ? 'checked' : ''}> Inclure les tickets terminés</label>
    </div>
    <div class="toolbar chips"><span class="muted">Types :</span>
      ${famTypes.map(t => `<label class="chk"><input type="checkbox" data-wtype="${esc(t.name)}" ${types.includes(t.name) ? 'checked' : ''}> ${typeBadge({ type: t.name, level: t.level })}</label>`).join('') || '<span class="muted">aucun type dans cette famille (réglage : onglet Jira)</span>'}
      <span class="grow"></span>
      <button class="btn" data-act="wsjf-csv">Exporter le classement (CSV)</button>
      <button class="btn" data-act="wsjf-push" title="Écrit vos notes et le score WSJF dans les champs Jira associés, après aperçu">Envoyer vers Jira</button>
    </div>
    <div class="tablewrap"><table class="grid">
      <thead><tr><th title="${fam === 'big' ? 'Rang dans le backlog Jira' : 'Rang dans le backlog Jira, au sein du parent'}">Rang Jira</th><th>Type</th><th>Clé</th><th>Résumé</th><th>Statut</th>
        ${fields.map(([, l, a, d]) => `<th title="${esc(l + ' : ' + d)}">${a}</th>`).join('')}<th>WSJF</th><th title="Rang selon le score WSJF${fam === 'big' ? '' : ' au sein du parent'}, et écart avec le rang Jira">Rang WSJF</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="${cols}" class="empty">Aucun ticket ne correspond aux filtres.</td></tr>`}</tbody>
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
// Seule écriture de Prism vers Jira, sur demande : champs WSJF associés, jamais l'ordre du backlog.
// Chaque taille va dans le champ de sa famille (jours ou Fibonacci) ; un seul champ « Score WSJF ».
const fmtN = v => v === null || v === undefined ? '—' : String(v).replace('.', ',');
// Taille : nommée par son champ Jira (« Story point estimate », « Effort »), car elle peut toucher l'estimation de l'équipe
const fieldName = (id, label) => ((J().allFields || []).find(x => x.id === id) || {}).name || `${label} (${id})`;
function wsjfPending() {
  const F = J().fields, out = [];
  ordered().filter(i => !i.subtask).forEach(i => {
    const jw = i.jw || {}, what = [];
    wsjfFieldsOf(i).forEach(([f, label]) => {
      const v = num(LV(i.key)[f]);
      if (F[f] && v !== null && v !== num(jw[f])) what.push({ f, label: f === 'js' || f === 'jd' ? fieldName(F[f], label) : label, from: jw[f], to: v });
    });
    const s = scoreRound(i.key);
    if (F.ws && s !== null && s !== num(jw.ws)) what.push({ f: 'ws', label: 'Score WSJF', from: jw.ws, to: s });
    if (what.length) out.push({ i, what });
  });
  return out;
}
function wsjfPush() {
  const F = J().fields;
  if (!jiraSess.authenticated) { go('jira'); return toast('Connectez-vous à Jira pour envoyer vos notes', 'err'); }
  if (![...WSJF_FIELDS.map(([f]) => f), 'jd', 'ws'].some(f => F[f])) { go('jira'); return toast('Associez d’abord vos champs WSJF (onglet Jira, « Champs Jira utilisés »)', 'err'); }
  if (ordered().some(i => !i.jw)) return toast('Relisez d’abord le backlog Jira : Prism doit connaître les valeurs actuelles de Jira', 'err');
  const list = wsjfPending();
  if (!list.length) return toast('Rien à envoyer : Jira a déjà vos notes', 'ok');
  const n = list.reduce((a, x) => a + x.what.length, 0);
  const sp = list.some(x => x.what.some(w => w.f === 'js'));
  const rows = list.map(({ i, what }) => `<tr><td class="key">${esc(i.key)}</td><td>${esc(short(i.summary, 60))}</td>
    <td>${what.map(w => `${esc(w.label)} : ${esc(fmtN(w.from))} → ${esc(fmtN(w.to))}`).join('<br>')}</td></tr>`).join('');
  const m = modal('Envoyer vers Jira', `<p>${list.length} ticket(s), ${n} valeur(s) à écrire dans Jira. Seules les valeurs qui diffèrent sont envoyées ; l’ordre du backlog n’est pas modifié.</p>
    ${sp ? `<div class="hint">La taille des stories / tâches est écrite dans « ${esc(fieldName(F.js, 'Taille'))} »${F.js === F.sp ? ', le champ des story points' : ''} : c’est l’estimation de l’équipe, vérifiez avec elle avant d’envoyer.</div>` : ''}
    <div style="max-height:55vh;overflow:auto"><table class="grid"><tbody>${rows}</tbody></table></div>`, [
    { label: 'Annuler' },
    { label: 'Écrire dans Jira', cls: 'primary', act: () => wsjfSend(list, m) },
  ]);
}
async function wsjfSend(list, m) {
  const F = J().fields, body = $('.body', m), done = [], failed = [];
  let stop = '';
  $$('footer button', m).forEach(b => { b.disabled = true; });
  for (let n = 0; n < list.length; n += 10) {
    body.innerHTML = `<p>Écriture dans Jira… ${n} / ${list.length} ticket(s)</p>`;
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
  modal('Envoi vers Jira terminé', `${stop ? `<div class="errbox">${esc(stop)}</div>` : ''}<p>${done.length} ticket(s) mis à jour dans Jira.</p>
    ${failed.length ? `<p>${failed.length} ticket(s) non mis à jour :</p><ul>${failed.map(x => `<li><b>${esc(x.key)}</b> : ${esc(x.error)}</li>`).join('')}</ul>` : ''}`);
}
