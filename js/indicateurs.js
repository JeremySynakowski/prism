/* Prism — Indicateurs saisis du Pilotage (étape 2) : indicateurs créés par le PO, relevés datés, portée (produit, Epic / Feature, release).
   S.metrics.items (forme contrôlée par metItemClean, stockage.js) ; mêmes cartes que les indicateurs calculés, dans leur perspective.
   Saisie à la main ou par CSV lu dans la page : rien n'est envoyé à Jira ni à l'IA, aucune source externe. Mesures collectives. */
'use strict';

MET_UI.read = null;   // indicateur dont le formulaire de relevé est ouvert
const metItem = id => S.metrics.items.find(x => x.id === id);
const metFmtVal = (v, unit) => metFr(v) + (unit ? (/^[%°]/.test(unit) ? ' ' : ' ') + unit : '');
// Portée d'un indicateur, en clair (Epic absente du backlog lu et release supprimée signalées, jamais perdues)
function metScopeTxt(it) {
  if (it.scope.type === 'epic') { const i = iss(it.scope.key); return i ? `${it.scope.key} · ${i.summary}` : `${it.scope.key} (absente du backlog lu)`; }
  if (it.scope.type === 'release') { const r = relById(it.scope.key); return r ? `Release ${r.name}` : 'Release supprimée'; }
  return '';
}
// Carte d'un indicateur saisi : même forme que celles du registre, plus kind 'manual' et l'indicateur
function metItemCard(it) {
  const last = it.readings[it.readings.length - 1];
  const res = last ? { value: metFmtVal(last.value, it.unit), num: last.value, series: it.readings.slice(-12).map(r => r.value),
    sub: `relevé du ${frDate(last.date)} · ${plural(it.readings.length, 'relevé')}` } : null;
  const setting = { target: it.target, threshold: it.threshold, hidden: false };
  return { id: it.id, kind: 'manual', item: it, persp: it.persp, label: it.name, unit: it.unit, dir: it.dir, question: it.question, res, setting, num: res ? res.num : null,
    state: res ? metState({ dir: it.dir, num: res.num }, setting) : '' };
}
const metItemCards = persp => S.metrics.items.filter(x => x.persp === persp && !x.archived).map(metItemCard);

function metItemCardHTML(c) {
  const it = c.item, st = c.setting, op = c.dir === 'up' ? '≥' : '≤', fmt = v => metFmtVal(v, it.unit);
  const scope = metScopeTxt(it);
  const target = st.target !== null || st.threshold !== null
    ? `<p class="met-target muted">${st.target !== null ? `Cible ${op} ${esc(fmt(st.target))}` : ''}${st.target !== null && st.threshold !== null ? ' · ' : ''}${st.threshold !== null ? `seuil ${esc(fmt(st.threshold))}` : ''}</p>` : '';
  const body = c.res
    ? `<div class="met-v">${esc(c.res.value)}</div>${metSpark(c.res.series)}<p class="met-sub muted">${esc(c.res.sub)}</p>`
    : '<div class="met-v met-none muted">Aucun relevé</div><p class="met-sub muted">Saisissez un premier relevé pour suivre cet indicateur.</p>';
  const form = MET_UI.read === it.id ? `<div class="met-form">
      <label>Date <input id="mr-d-${esc(it.id)}" type="date" value="${esc(todayS())}" max="${esc(todayS())}"></label>
      <label>Valeur${it.unit ? ` (${esc(it.unit)})` : ''} <input id="mr-v-${esc(it.id)}" type="text" inputmode="decimal"></label>
      <label>Note (facultatif) <input id="mr-n-${esc(it.id)}" type="text" maxlength="300"></label>
      <p class="muted met-hint">Un relevé par jour : saisir une date déjà relevée remplace la valeur.</p>
      <button type="button" class="btn small primary" data-act="met-read-save" data-id="${esc(it.id)}">Enregistrer le relevé</button> <button type="button" class="btn small" data-act="met-cancel">Annuler</button></div>` : '';
  const list = it.readings.length ? `<details class="met-readings"><summary>Relevés (${it.readings.length})</summary><table class="bd-table"><thead><tr><th scope="col">Date</th><th scope="col">Valeur</th><th scope="col">Note</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead><tbody>
      ${it.readings.slice().reverse().map(r => `<tr><td>${esc(frDate(r.date))}</td><td>${esc(fmt(r.value))}</td><td>${esc(r.note)}</td><td><button type="button" class="link" data-act="met-read-del" data-id="${esc(it.id)}" data-date="${esc(r.date)}" aria-label="${esc('Supprimer le relevé du ' + frDate(r.date))}">Supprimer</button></td></tr>`).join('')}</tbody></table></details>` : '';
  return `<article class="met-card manual ${c.state}" id="met-${esc(it.id)}">
    <header><h4>${esc(it.name)}</h4>${c.state ? `<span class="met-chip ${c.state}">${MET_STATE[c.state]}</span>` : ''}</header>
    ${scope ? `<p class="met-scope muted">${esc(scope)}</p>` : ''}${body}${target}${it.question ? `<p class="met-q"><span class="muted">Pour décider :</span> ${esc(it.question)}</p>` : ''}${list}
    <footer><button type="button" class="link" data-act="met-read" data-id="${esc(it.id)}">Relever</button></footer>${form}</article>`;
}
/* Actions */
function metReadSave(id) {
  const it = metItem(id); if (!it) return;
  const d = String($('#mr-d-' + id).value).trim(), raw = String($('#mr-v-' + id).value).trim().replace(',', '.'), v = raw === '' ? null : num(raw);
  if (!isDate(d) || d > todayS()) return toast('Date invalide ou dans le futur : choisissez un jour jusqu’à aujourd’hui', 'err');
  if (v === null || !isFinite(v)) return toast('Saisissez un nombre (ex. 45 ou 52,5)', 'err');
  const had = it.readings.some(r => r.date === d);
  it.readings = it.readings.filter(r => r.date !== d).concat([{ date: d, value: v, note: String($('#mr-n-' + id).value).trim().slice(0, 300) }]).sort((a, b) => a.date.localeCompare(b.date)).slice(-500);
  MET_UI.read = null; save(); render();
  if (had) toast(`Relevé du ${frDate(d)} remplacé`, 'ok');
}
async function metReadDel(id, date) {
  const it = metItem(id); if (!it) return;
  if (!await confirmBox(`Supprimer le relevé du ${frDate(date)} de « ${it.name} » ?`)) return;
  it.readings = it.readings.filter(r => r.date !== date); save(); render();
}
