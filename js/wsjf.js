/* Prism — Onglet Priorisation WSJF. */
'use strict';

/* ------------------------- Priorisation WSJF ------------------------- */
function wsjfTypes() { const t = S.settings.wsjf.types; return t || typesPresent().map(x => x.name); }
function wsjfList() {
  const w = S.settings.wsjf, types = wsjfTypes(), q = filters.q.toLowerCase();
  const list = ordered().filter(i => !i.subtask && types.includes(i.type) && (w.showDone || i.cat !== 'done') &&
    (!q || (i.key + ' ' + i.summary + ' ' + (LV(i.key).objective || '')).toLowerCase().includes(q)));
  return rankList(list, w.sort);
}
// Rangs Jira et WSJF d'une liste dans l'ordre du backlog (onglet WSJF, classement de la roadmap)
function rankList(list, sort) {
  const jiraRank = new Map(list.map((i, n) => [i.key, n + 1]));
  const score = new Map(list.map(i => [i.key, wsjf(i.key)]));   // calculé une fois, pas à chaque comparaison du tri
  const byScore = list.slice().sort((a, b) => (score.get(b.key) ?? -1) - (score.get(a.key) ?? -1) || jiraRank.get(a.key) - jiraRank.get(b.key));
  const wRank = new Map(byScore.filter(i => score.get(i.key) !== null).map((i, n) => [i.key, n + 1]));
  return { list: sort === 'wsjf' ? byScore : list, jiraRank, wRank, score };
}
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
function viewWsjf() {
  if (!S.order.length) return `<section class="panel"><h2>Priorisation WSJF</h2>${needJira()}</section>`;
  const w = S.settings.wsjf, types = wsjfTypes();
  const { list, jiraRank, wRank, score } = wsjfList();
  const scored = list.filter(i => score.get(i.key) !== null).length;
  const rows = list.map(i => {
    const jr = jiraRank.get(i.key), wr = wRank.get(i.key);
    return `<tr>
      <td class="muted">${jr}</td>
      <td>${typeBadge(i)}</td>
      <td class="key"><button class="link key" data-act="open" data-key="${esc(i.key)}">${esc(i.key)}</button></td>
      <td>${esc(i.summary)}${chgMark(i.key)}${LV(i.key).objective ? ` <span class="chip">${esc(LV(i.key).objective)}</span>` : ''}</td>
      <td>${stBadge(i)}</td>
      ${WSJF_FIELDS.map(([f]) => `<td>${fibSelect(i.key, f)}</td>`).join('')}
      <td class="score" data-score="${esc(i.key)}">${scoreHTML(i.key)}</td>
      <td data-wrank="${esc(i.key)}">${wRankHTML(jr, wr)}</td>
    </tr>`;
  }).join('');
  return `
  <section class="panel">
    <h2>Priorisation WSJF du backlog Jira</h2>
    <p class="sub">WSJF = (Valeur métier + Urgence + Réduction de risque / opportunité) ÷ Taille, en Fibonacci (1 à 20). Vos notes restent dans l’outil jusqu’à ce que vous les envoyiez vers Jira, après aperçu ; l’ordre du backlog Jira n’est jamais modifié.</p>
    <div class="stats">
      <div class="stat"><b>${list.length}</b><span>tickets affichés</span></div>
      <div class="stat"><b>${scored}</b><span>notés</span></div>
      <div class="stat"><b>${list.length - scored}</b><span>à noter</span></div>
    </div>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="Ordre">
        <button class="${w.sort === 'jira' ? 'on' : ''}" data-act="wsjf-sort" data-v="jira">Ordre Jira</button>
        <button class="${w.sort === 'wsjf' ? 'on' : ''}" data-act="wsjf-sort" data-v="wsjf">Ordre WSJF</button>
      </div>
      <input type="search" placeholder="Rechercher (clé, résumé, objectif)…" data-filter="q" value="${esc(filters.q)}" style="min-width:240px">
      <label class="chk"><input type="checkbox" data-wsjfopt="showDone" ${w.showDone ? 'checked' : ''}> Inclure les tickets terminés</label>
      <span class="grow"></span>
      <button class="btn" data-act="wsjf-csv">Exporter le classement (CSV)</button>
      <button class="btn" data-act="wsjf-push" title="Écrit vos notes et le score WSJF dans les champs Jira associés, après aperçu">Envoyer vers Jira</button>
    </div>
    <div class="toolbar chips"><span class="muted">Types :</span>
      ${typesPresent().map(t => `<label class="chk"><input type="checkbox" data-wtype="${esc(t.name)}" ${types.includes(t.name) ? 'checked' : ''}> ${typeBadge({ type: t.name, level: t.level })}</label>`).join('')}
    </div>
    <div class="tablewrap"><table class="grid">
      <thead><tr><th title="Rang dans le backlog Jira">Rang Jira</th><th>Type</th><th>Clé</th><th>Résumé</th><th>Statut</th>
        ${WSJF_FIELDS.map(([, l, a, d]) => `<th title="${esc(l + ' : ' + d)}">${a}</th>`).join('')}<th>WSJF</th><th title="Rang selon le score WSJF, et écart avec le rang Jira">Rang WSJF</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="12" class="empty">Aucun ticket ne correspond aux filtres.</td></tr>'}</tbody>
    </table></div>
  </section>`;
}
function wsjfCSV() {
  const { list, jiraRank, wRank } = wsjfList();
  const q = v => { v = String(v ?? ''); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const lines = [['Rang WSJF', 'Rang Jira', 'Clé', 'Type', 'Résumé', 'Statut', 'Valeur métier', 'Urgence', 'RR|OE', 'Taille', 'WSJF', 'Objectif'].join(';')];
  list.slice().sort((a, b) => (wRank.get(a.key) || 1e9) - (wRank.get(b.key) || 1e9) || jiraRank.get(a.key) - jiraRank.get(b.key)).forEach(i => {
    const l = LV(i.key), s = wsjf(i.key);
    lines.push([wRank.get(i.key) || '', jiraRank.get(i.key), i.key, i.type, i.summary, i.status, l.bv ?? '', l.tc ?? '', l.rr ?? '', l.js ?? '', s === null ? '' : fr1(s), l.objective || ''].map(q).join(';'));
  });
  download(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `priorisation-WSJF-${todayS()}.csv`);
}

/* --------------------- Envoi des notes WSJF vers Jira --------------------- */
// Seule écriture de Prism vers Jira, sur demande : champs WSJF associés, jamais l'ordre du backlog
const round1 = v => Math.round(v * 10) / 10;
const fmtN = v => v === null || v === undefined ? '—' : String(v).replace('.', ',');
function wsjfPending() {
  const F = J().fields, out = [];
  ordered().filter(i => !i.subtask).forEach(i => {
    const jw = i.jw || {}, what = [];
    WSJF_FIELDS.forEach(([f, label]) => { const v = num(LV(i.key)[f]); if (F[f] && v !== null && v !== num(jw[f])) what.push({ f, label, from: jw[f], to: v }); });
    const s = wsjf(i.key);
    if (F.ws && s !== null && round1(s) !== num(jw.ws)) what.push({ f: 'ws', label: 'Score WSJF', from: jw.ws, to: round1(s) });
    if (what.length) out.push({ i, what });
  });
  return out;
}
function wsjfPush() {
  const F = J().fields;
  if (!jiraSess.authenticated) { go('jira'); return toast('Connectez-vous à Jira pour envoyer vos notes', 'err'); }
  if (![...WSJF_FIELDS.map(([f]) => f), 'ws'].some(f => F[f])) { go('jira'); return toast('Associez d’abord vos champs WSJF (onglet Jira, « Champs Jira utilisés »)', 'err'); }
  if (ordered().some(i => !i.jw)) return toast('Relisez d’abord le backlog Jira : Prism doit connaître les valeurs actuelles de Jira', 'err');
  const list = wsjfPending();
  if (!list.length) return toast('Rien à envoyer : Jira a déjà vos notes', 'ok');
  const n = list.reduce((a, x) => a + x.what.length, 0);
  const rows = list.map(({ i, what }) => `<tr><td class="key">${esc(i.key)}</td><td>${esc(short(i.summary, 60))}</td>
    <td>${what.map(w => `${esc(w.label)} : ${esc(fmtN(w.from))} → ${esc(fmtN(w.to))}`).join('<br>')}</td></tr>`).join('');
  const m = modal('Envoyer vers Jira', `<p>${list.length} ticket(s), ${n} valeur(s) à écrire dans Jira. Seules les valeurs qui diffèrent sont envoyées ; l’ordre du backlog n’est pas modifié.</p>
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
      if (x.ok && it) { it.what.forEach(w => { it.i.jw[w.f] = w.to; }); done.push(x.key); } else failed.push(x);
    });
  }
  jiraDirty = true; save();
  modal('Envoi vers Jira terminé', `${stop ? `<div class="errbox">${esc(stop)}</div>` : ''}<p>${done.length} ticket(s) mis à jour dans Jira.</p>
    ${failed.length ? `<p>${failed.length} ticket(s) non mis à jour :</p><ul>${failed.map(x => `<li><b>${esc(x.key)}</b> : ${esc(x.error)}</li>`).join('')}</ul>` : ''}`);
}
