/* Prism — Onglet Priorisation WSJF. */
'use strict';

/* ------------------------- Priorisation WSJF ------------------------- */
function wsjfTypes() { const t = S.settings.wsjf.types; return t || typesPresent().map(x => x.name); }
function wsjfList() {
  const w = S.settings.wsjf, types = wsjfTypes(), q = filters.q.toLowerCase();
  const list = ordered().filter(i => !i.subtask && types.includes(i.type) && (w.showDone || i.cat !== 'done') &&
    (!q || (i.key + ' ' + i.summary + ' ' + (LV(i.key).objective || '')).toLowerCase().includes(q)));
  const jiraRank = new Map(list.map((i, n) => [i.key, n + 1]));
  const score = new Map(list.map(i => [i.key, wsjf(i.key)]));   // calculé une fois, pas à chaque comparaison du tri
  const byScore = list.slice().sort((a, b) => (score.get(b.key) ?? -1) - (score.get(a.key) ?? -1) || jiraRank.get(a.key) - jiraRank.get(b.key));
  const wRank = new Map(byScore.filter(i => score.get(i.key) !== null).map((i, n) => [i.key, n + 1]));
  return { list: w.sort === 'wsjf' ? byScore : list, jiraRank, wRank, score };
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
    const d = wr ? jr - wr : 0;
    return `<tr>
      <td class="muted">${jr}</td>
      <td>${typeBadge(i)}</td>
      <td class="key"><button class="link key" data-act="open" data-key="${esc(i.key)}">${esc(i.key)}</button></td>
      <td>${esc(i.summary)}${LV(i.key).objective ? ` <span class="chip">${esc(LV(i.key).objective)}</span>` : ''}</td>
      <td>${stBadge(i)}</td>
      ${WSJF_FIELDS.map(([f]) => `<td>${fibSelect(i.key, f)}</td>`).join('')}
      <td class="score" data-score="${esc(i.key)}">${scoreHTML(i.key)}</td>
      <td data-wrank="${esc(i.key)}">${wr ? `<b>${wr}</b> ${d > 0 ? `<span class="delta up" title="${d} place(s) plus haut que dans Jira">▲${d}</span>` : d < 0 ? `<span class="delta down" title="${-d} place(s) plus bas que dans Jira">▼${-d}</span>` : ''}` : '<span class="muted">–</span>'}</td>
    </tr>`;
  }).join('');
  return `
  <section class="panel">
    <h2>Priorisation WSJF du backlog Jira</h2>
    <p class="sub">WSJF = (Valeur métier + Urgence + Réduction de risque / opportunité) ÷ Taille, en Fibonacci (1 à 20). Vos notes restent dans l’outil : Jira n’est jamais modifié.</p>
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
