/* Prism — Indicateurs saisis du Pilotage (étape 2) : indicateurs créés par le PO, relevés datés, portée (produit, Epic / Feature, release).
   S.metrics.items (forme contrôlée par metItemClean, stockage.js) ; mêmes cartes que les indicateurs calculés, dans leur perspective.
   Saisie à la main ou par CSV lu dans la page : rien n'est envoyé à Jira ni à l'IA, aucune source externe. Mesures collectives. */
'use strict';

MET_UI.read = null;   // indicateur dont le formulaire de relevé est ouvert
const metItem = id => S.metrics.items.find(x => x.id === id);
const metFmtVal = (v, unit) => metFr(v) + (unit ? (unit[0] === '/' ? '' : ' ') + unit : '');   // « 45 % », « 4/5 », « 12 pts »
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
    <footer><button type="button" class="link" data-act="met-read" data-id="${esc(it.id)}">Relever</button> <button type="button" class="link" data-act="met-edit-item" data-id="${esc(it.id)}">Modifier</button> <button type="button" class="link" data-act="met-arch" data-id="${esc(it.id)}">Archiver</button></footer>${form}</article>`;
}
/* Actions */
function metReadSave(id) {
  const it = metItem(id); if (!it) return;
  const d = String($('#mr-d-' + id).value).trim(), raw = String($('#mr-v-' + id).value).trim().replace(',', '.'), v = raw === '' ? null : num(raw);
  if (!isDate(d) || d > todayS()) return toast('Date invalide ou dans le futur : choisissez un jour jusqu’à aujourd’hui', 'err');
  if (v === null || !isFinite(v)) return toast('Saisissez un nombre (ex. 45 ou 52,5)', 'err');
  const had = it.readings.some(r => r.date === d);
  if (!had && it.readings.length >= MET_MAX_READ) return toast(`Limite de ${MET_MAX_READ.toLocaleString('fr-FR')} relevés atteinte pour cet indicateur : archivez-le ou supprimez d’anciens relevés`, 'err');
  it.readings = it.readings.filter(r => r.date !== d).concat([{ date: d, value: v, note: String($('#mr-n-' + id).value).trim().slice(0, 300) }]).sort((a, b) => a.date.localeCompare(b.date)).slice(-MET_MAX_READ);
  MET_UI.read = null; save(); render();
  if (had) toast(`Relevé du ${frDate(d)} remplacé`, 'ok');
}
async function metReadDel(id, date) {
  const it = metItem(id); if (!it) return;
  if (!await confirmBox(`Supprimer le relevé du ${frDate(date)} de « ${it.name} » ?`)) return;
  it.readings = it.readings.filter(r => r.date !== date); save(); render();
}

/* ---------------- Création et modification ---------------- */
// Catalogue de modèles : [id, nom, zone, unité, sens, question de décision]
const MET_MODELS = [
  ['adoption', 'Adoption', 'value', '%', 'up', 'Les clients utilisent-ils ce qui a été livré ?'],
  ['usage', 'Usage', 'value', 'sessions/semaine', 'up', 'À quelle fréquence l’utilise-t-on ?'],
  ['nps', 'Satisfaction (NPS)', 'value', 'pts', 'up', 'Les utilisateurs recommanderaient-ils le produit ?'],
  ['csat', 'Satisfaction (CSAT)', 'value', '/5', 'up', 'Les utilisateurs sont-ils satisfaits de cette fonction ?'],
  ['retention', 'Rétention', 'value', '%', 'up', 'Les utilisateurs reviennent-ils ?'],
  ['valeur', 'Valeur métier', 'value', '€', 'up', 'La livraison crée-t-elle la valeur attendue ?'],
  ['incidents', 'Incidents', 'tech', 'incidents', 'down', 'La production est-elle stable ?'],
  ['dispo', 'Disponibilité', 'tech', '%', 'up', 'Le service est-il disponible quand on en a besoin ?'],
  ['tests', 'Couverture de tests', 'tech', '%', 'up', 'Peut-on changer le code sans le casser ?'],
  ['moral', 'Moral de l’équipe', 'team', '/5', 'up', 'L’équipe est-elle en état de tenir son rythme ? (mesure collective, jamais par personne)'],
  ['absences', 'Absences', 'team', 'jours', 'down', 'La capacité de l’équipe est-elle entamée ? (total de l’équipe, jamais par personne)'],
];
const metBigItems = () => ordered().filter(i => !i.subtask && i.level >= 1);
let MI_EDIT = null;   // indicateur en cours de modification (id) ; null : création
// Options de la portée : Epics / Features du backlog lu (plus celle de l'indicateur si elle a disparu) ou releases
function miKeyOptions(type, cur) {
  if (type === 'epic') {
    const l = metBigItems().map(i => [i.key, `${i.key} · ${i.summary}`]);
    if (cur && !l.some(x => x[0] === cur)) l.unshift([cur, `${cur} (absente du backlog lu)`]);
    return [['', 'Choisir une Epic ou une Feature…'], ...l];
  }
  const l = S.slices.map(r => [r.id, r.name]);
  if (cur && !l.some(x => x[0] === cur)) l.unshift([cur, 'Release supprimée']);
  return [['', 'Choisir une release…'], ...l];
}
const miOpts = (list, cur) => list.map(([v, t]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(t)}</option>`).join('');
function miFormHTML(it) {
  const v = it || { name: '', persp: 'value', unit: '', dir: 'up', question: '', target: null, threshold: null, scope: { type: 'product', key: '' }, impact: false };
  const num = x => x === null ? '' : String(x).replace('.', ',');
  return `<div class="met-new">
    ${it ? '' : `<label class="f" for="mi-model">Partir d’un modèle</label><select id="mi-model" class="f-input" data-mi="model">
      <option value="">Indicateur libre</option>${MET_MODELS.map(m => `<option value="${m[0]}">${esc(m[1])}</option>`).join('')}</select>`}
    <label class="f" for="mi-name">Nom</label><input id="mi-name" class="f-input" maxlength="80" value="${esc(v.name)}">
    <div class="grid2"><div><label class="f" for="mi-persp">Zone</label><select id="mi-persp" class="f-input">${miOpts(MET_PERSP, v.persp)}</select></div>
      <div><label class="f" for="mi-unit">Unité</label><input id="mi-unit" class="f-input" maxlength="20" value="${esc(v.unit)}" placeholder="%, €, pts…"></div></div>
    <label class="f" for="mi-dir">Sens</label><select id="mi-dir" class="f-input">${miOpts([['up', 'Plus haut est mieux'], ['down', 'Plus bas est mieux']], v.dir)}</select>
    <label class="f" for="mi-question">Question de décision (à quoi sert cet indicateur ?)</label><input id="mi-question" class="f-input" maxlength="200" value="${esc(v.question)}">
    <div class="grid2"><div><label class="f" for="mi-target">Cible (facultatif)</label><input id="mi-target" class="f-input" inputmode="decimal" value="${esc(num(v.target))}"></div>
      <div><label class="f" for="mi-threshold">Seuil (facultatif)</label><input id="mi-threshold" class="f-input" inputmode="decimal" value="${esc(num(v.threshold))}"></div></div>
    <label class="f" for="mi-scope">Portée</label><select id="mi-scope" class="f-input" data-mi="scope">${miOpts([['product', 'Le produit'], ['epic', 'Une Epic ou une Feature'], ['release', 'Une release']], v.scope.type)}</select>
    <div id="mi-keyrow"${v.scope.type === 'product' ? ' hidden' : ''}><label class="f" for="mi-key">${v.scope.type === 'release' ? 'Release' : 'Epic ou Feature'}</label><select id="mi-key" class="f-input">${miOpts(miKeyOptions(v.scope.type, v.scope.key), v.scope.key)}</select></div>
    <label class="chk" id="mi-impactrow"${v.scope.type === 'epic' ? '' : ' hidden'}><input type="checkbox" id="mi-impact"${v.impact ? ' checked' : ''}> Indicateur d’impact de cette Epic (comparé à son WSJF prévu une fois livrée)</label>
    <p class="muted met-hint">Mesure collective : jamais par personne. Les relevés se saisissent ensuite sur la carte.</p></div>`;
}
function miChange(el) {
  if (el.dataset.mi === 'model') {
    const m = MET_MODELS.find(x => x[0] === el.value); if (!m) return;
    $('#mi-name').value = m[1]; $('#mi-persp').value = m[2]; $('#mi-unit').value = m[3]; $('#mi-dir').value = m[4]; $('#mi-question').value = m[5];
  } else if (el.dataset.mi === 'scope') {
    const t = el.value, row = $('#mi-keyrow');
    row.hidden = t === 'product'; $('#mi-impactrow').hidden = t !== 'epic';
    if (t !== 'product') { $('label', row).textContent = t === 'release' ? 'Release' : 'Epic ou Feature'; $('#mi-key').innerHTML = miOpts(miKeyOptions(t, ''), ''); }
  }
}
function miSave() {
  const read = id => String($(id).value).trim(), nv = id => { const t = read(id).replace(',', '.'); return t === '' ? null : num(t); };
  const name = read('#mi-name'), dir = $('#mi-dir').value, t = nv('#mi-target'), h = nv('#mi-threshold'), type = $('#mi-scope').value, key = type === 'product' ? '' : $('#mi-key').value;
  if (!name) { toast('Donnez un nom à l’indicateur', 'err'); return false; }
  if (S.metrics.items.some(x => x.id !== MI_EDIT && x.name.toLowerCase() === name.toLowerCase())) { toast('Un indicateur de ce nom existe déjà', 'err'); return false; }
  if ((read('#mi-target') && (t === null || !isFinite(t))) || (read('#mi-threshold') && (h === null || !isFinite(h)))) { toast('Cible et seuil sont des nombres (ex. 5 ou 4,5)', 'err'); return false; }
  if (t !== null && h !== null && (dir === 'down' ? t > h : t < h)) { toast('La cible doit être meilleure que le seuil', 'err'); return false; }
  if (type !== 'product' && !key) { toast(type === 'epic' ? 'Choisissez l’Epic ou la Feature concernée' : 'Choisissez la release concernée', 'err'); return false; }
  const impact = type === 'epic' && $('#mi-impact').checked;
  let it = MI_EDIT && metItem(MI_EDIT);
  if (!it) { if (S.metrics.items.length >= 100) { toast('100 indicateurs au plus : archivez ou supprimez-en', 'err'); return false; } it = { id: uid(), readings: [], archived: false, created: todayS() }; S.metrics.items.push(it); }
  Object.assign(it, { name, persp: $('#mi-persp').value, unit: read('#mi-unit'), dir, question: read('#mi-question'), target: t, threshold: h, scope: { type, key }, impact });
  if (impact) S.metrics.items.forEach(x => { if (x !== it && x.scope.type === 'epic' && x.scope.key === key) x.impact = false; });
  save(); render();
}
function metItemOpen(id) {
  MI_EDIT = id || null; const it = id && metItem(id); if (id && !it) return;
  const buttons = [{ label: 'Annuler' }];
  if (it) buttons.unshift({ label: 'Supprimer', cls: 'danger', act: async () => {
    if (!await confirmBox(`Supprimer l’indicateur « ${it.name} » et ses ${plural(it.readings.length, 'relevé')} ?\n\nLes décisions déjà prises à son sujet restent dans le journal.`)) return false;
    S.metrics.items = S.metrics.items.filter(x => x.id !== it.id); save(); render();
  } });
  buttons.push({ label: 'Enregistrer', cls: 'primary', act: miSave });
  modal(it ? 'Modifier l’indicateur' : 'Nouvel indicateur', miFormHTML(it), buttons);
  const n = $('#mi-name'); if (n) n.focus();
}
function metArchive(id, on) { const it = metItem(id); if (!it) return; it.archived = on; save(); render(); }
// Indicateurs archivés : liste de rétablissement sous les zones
function metArchivedHTML() {
  const a = S.metrics.items.filter(x => x.archived);
  return a.length ? `<p class="muted met-hidden">${plural(a.length, 'indicateur archivé', 'indicateurs archivés')} : ${a.map(x => `<button type="button" class="link" data-act="met-unarch" data-id="${esc(x.id)}">Rétablir « ${esc(x.name)} »</button>`).join(' · ')}</p>` : '';
}

/* ---------------- Relevés par CSV (lu dans la page : aucun envoi) ---------------- */
// Format : indicateur;date;valeur;note (séparateur ; , ou tabulation détecté sur la première ligne, BOM et fins de ligne Windows admis,
// dates AAAA-MM-JJ ou JJ/MM/AAAA, virgule décimale, guillemets). Un indicateur inconnu est ignoré, jamais créé.
function metCsvRows(text) {
  const t = String(text || '').replace(/^\uFEFF/, ''), first = t.split(/\r?\n/).find(l => l.trim()) || '';
  const sep = [';', '\t', ','].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && !cell) q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  rows.unclosed = q;   // guillemet ouvert jamais fermé : la dernière ligne a avalé la fin du fichier
  return rows;
}
function metCsvDate(s) {
  s = String(s || '').trim();
  const m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/), iso = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s;
  return isDate(iso) && new Date(iso + 'T12:00:00').toISOString().slice(0, 10) === iso ? iso : '';
}
// Plan d'import : { add: [{ id, name, date, value, note, replace }], skipped: [{ line, reason }] }, sans rien écrire
function metCsvPlan(text) {
  const out = { add: [], skipped: [] }, byName = new Map(S.metrics.items.map(x => [x.name.trim().toLowerCase(), x])), at = new Map();
  const all = metCsvRows(text);
  all.forEach((r, k) => {
    if (r.every(c => !String(c).trim())) return;
    const line = k + 1;
    if (all.unclosed && k === all.length - 1) return out.skipped.push({ line, reason: 'guillemet non fermé : cette ligne et la fin du fichier sont ignorées' });
    if (k === 0 && /^indicateur$/i.test(String(r[0]).trim()) && !metCsvDate(r[1])) return;
    if (r.length < 3) return out.skipped.push({ line, reason: 'ligne incomplète (indicateur, date et valeur attendus)' });
    const it = byName.get(String(r[0]).trim().toLowerCase()), date = metCsvDate(r[1]), raw = String(r[2]).replace(/[\s\u00a0]/g, '').replace(',', '.');
    if (!it) return out.skipped.push({ line, reason: `indicateur inconnu « ${String(r[0]).trim()} »` });
    if (!date) return out.skipped.push({ line, reason: 'date illisible' });
    if (date > todayS()) return out.skipped.push({ line, reason: 'date dans le futur' });
    if (!/^-?\d+(\.\d+)?$/.test(raw)) return out.skipped.push({ line, reason: 'valeur illisible' });
    const row = { id: it.id, name: it.name, date, value: +raw, note: String(r[3] || '').trim().slice(0, 300), replace: it.readings.some(x => x.date === date) }, key = it.id + '|' + date;
    if (at.has(key)) out.add[at.get(key)] = row; else { at.set(key, out.add.length); out.add.push(row); }   // même jour deux fois dans le fichier : le dernier l'emporte
  });
  // Au-delà de MET_MAX_READ relevés, l'indicateur est écarté en entier (un relevé remplacé ne s'ajoute pas au compte)
  const over = new Set();
  new Set(out.add.map(x => x.id)).forEach(id => {
    const news = out.add.filter(x => x.id === id && !x.replace).length;
    if (metItem(id).readings.length + news > MET_MAX_READ) over.add(id);
  });
  over.forEach(id => out.skipped.push({ line: 0, reason: `« ${metItem(id).name} » dépasserait ${MET_MAX_READ.toLocaleString('fr-FR')} relevés : ses lignes sont ignorées` }));
  out.add = out.add.filter(x => !over.has(x.id));
  return out;
}
function metCsvApply(plan) {
  plan.add.forEach(a => {
    const it = metItem(a.id); if (!it) return;
    it.readings = it.readings.filter(r => r.date !== a.date).concat([{ date: a.date, value: a.value, note: a.note }]).sort((x, y) => x.date.localeCompare(y.date)).slice(-MET_MAX_READ);
  });
  save(); render();
}
// UTF-8 (avec ou sans BOM) ; sinon Windows-1252, l'encodage que French Excel donne à « CSV (séparateur : point-virgule) »
function metCsvDecode(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}
async function metCsvImport(file) {
  const plan = metCsvPlan(metCsvDecode(await file.arrayBuffer())), news = plan.add.filter(x => !x.replace).length, reps = plan.add.length - news;
  const list = plan.skipped.length ? `<details open><summary>${plural(plan.skipped.length, 'ligne ignorée', 'lignes ignorées')}</summary><ul>${plan.skipped.slice(0, 15).map(x => `<li>${x.line ? `Ligne ${x.line} : ` : ''}${esc(x.reason)}</li>`).join('')}${plan.skipped.length > 15 ? `<li>… et ${plan.skipped.length - 15} autres</li>` : ''}</ul></details>` : '';
  const body = plan.add.length ? `<p><b>${plural(news, 'relevé ajouté', 'relevés ajoutés')}</b>${reps ? ` · ${plural(reps, 'relevé remplacé', 'relevés remplacés')} (même indicateur, même jour)` : ''}.</p>${list}<p class="muted">Aucun indicateur n’est créé par l’import ; rien n’est écrit avant « Importer ».</p>`
    : `<p><b>Aucun relevé à importer.</b></p>${list}<p class="muted">Format attendu : indicateur;date;valeur;note (le nom doit être celui d’un indicateur existant).</p>`;
  const buttons = [{ label: plan.add.length ? 'Annuler' : 'Fermer' }];
  if (plan.add.length) buttons.push({ label: 'Importer', cls: 'primary', act: () => { metCsvApply(plan); toast(`${plural(plan.add.length, 'relevé')} importé${plan.add.length > 1 ? 's' : ''}`, 'ok'); } });
  modal('Importer des relevés', body, buttons);
}
const metCsvQuote = v => /[;"\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
function metCsvExport() {
  const rows = [['indicateur', 'date', 'valeur', 'note']];
  S.metrics.items.forEach(it => it.readings.forEach(r => rows.push([it.name, r.date, String(r.value).replace('.', ','), r.note])));
  download(new Blob(['\uFEFF' + rows.map(r => r.map(metCsvQuote).join(';')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' }), `prism-releves-${todayS()}.csv`);
}
const metCsvHTML = () => `<section class="panel met-csv"><h3>Relevés en lot</h3>
  <p class="muted">Importez des relevés depuis un tableur (CSV : indicateur;date;valeur;note) ou exportez ceux de Prism, par exemple pour les relire dans un tableur. Le fichier est lu dans cette page : rien n’est envoyé.</p>
  <button type="button" class="btn small" data-act="met-csv-import">Importer un CSV…</button> <button type="button" class="btn small" data-act="met-csv-export">Exporter les relevés (CSV)</button></section>`;

/* ---------------- Comparer deux Epics, impact des Epics livrées ---------------- */
MET_UI.cmp = ['', ''];
// Faits d'une Epic / Feature : WSJF prévu, avancement, délais du périmètre (3 tickets terminés au moins), indicateurs rattachés
function metEpicFacts(key) {
  const i = iss(key); if (!i) return null;
  const lv = leaves(key), done = lv.filter(x => x.cat === 'done'), pts = l => l.reduce((a, x) => a + (num(x.sp) || 0), 0);
  const f = flowStats(S.settings.pilotage.win, { type: 'epic', key }), rel = relModel().of.get(key);
  const delay = d => d && d.pts.length >= FLUX_MIN_SCOPE ? `${d.p50} j (85 % en ${d.p85} j) · ${plural(d.pts.length, 'ticket')}` : '';
  const inds = S.metrics.items.filter(x => !x.archived && x.scope.type === 'epic' && x.scope.key === key).map(metItemCard);
  return { i, wsjf: scoreText(key), tickets: `${done.length} / ${lv.length} tickets`, pts: `${pts(done)} / ${pts(lv)} pts`, lead: f ? delay(f.lead) : '', cycle: f ? delay(f.cycle) : '',
    release: rel && relById(rel.id) ? relById(rel.id).name : '', inds };
}
const metIndTxt = c => `${esc(c.label)} : ${c.res ? esc(c.res.value) : 'aucun relevé'}${c.state ? ` <span class="met-chip ${c.state}">${MET_STATE[c.state]}</span>` : ''}${c.item.impact ? ' <span class="muted">(impact)</span>' : ''}`;
function metCompareHTML() {
  const [a, b] = MET_UI.cmp, opts = cur => `<option value="">Choisir une Epic ou une Feature…</option>${metBigItems().map(i => `<option value="${esc(i.key)}"${i.key === cur ? ' selected' : ''}>${esc(i.key + ' · ' + i.summary)}</option>`).join('')}`;
  const sel = `<div class="met-cmp-pick"><label>Epic A <select id="met-cmp-a" data-mc="a">${opts(a)}</select></label><label>Epic B <select id="met-cmp-b" data-mc="b">${opts(b)}</select></label></div>`;
  let body = '<p class="muted">Choisissez deux Epics ou Features pour les comparer sur les mêmes critères.</p>';
  if (a && a === b) body = '<p class="muted">Choisissez deux Epics différentes.</p>';
  else if (a && b) {
    const A = metEpicFacts(a), B = metEpicFacts(b);
    if (A && B) {
      const none = '<span class="muted">Données insuffisantes</span>', row = (t, x, y) => `<tr><th scope="row">${t}</th><td>${x}</td><td>${y}</td></tr>`;
      body = `<table class="bd-table met-cmp"><thead><tr><th scope="col"><span class="sr-only">Critère</span></th><th scope="col">${esc(A.i.key)} · ${esc(A.i.summary)}</th><th scope="col">${esc(B.i.key)} · ${esc(B.i.summary)}</th></tr></thead><tbody>
        ${row('Statut', esc(A.i.status), esc(B.i.status))}${row('Release', esc(A.release) || '—', esc(B.release) || '—')}
        ${row('WSJF prévu', esc(A.wsjf) || 'non noté', esc(B.wsjf) || 'non noté')}${row('Avancement', `${esc(A.tickets)}<br>${esc(A.pts)}`, `${esc(B.tickets)}<br>${esc(B.pts)}`)}
        ${row('Lead time', esc(A.lead) || none, esc(B.lead) || none)}${row('Cycle time', esc(A.cycle) || none, esc(B.cycle) || none)}
        ${row('Indicateurs rattachés', A.inds.map(metIndTxt).join('<br>') || '<span class="muted">Aucun indicateur rattaché</span>', B.inds.map(metIndTxt).join('<br>') || '<span class="muted">Aucun indicateur rattaché</span>')}</tbody></table>
        <p class="muted met-hint">Lead time et cycle time : jours ouvrés, tickets terminés dans la fenêtre des Réglages (3 tickets au moins). Aucun classement automatique : la décision reste la vôtre.</p>`;
    }
  }
  return `<section class="panel" id="met-compare"><h3>Comparer deux Epics</h3><p class="muted">Pour arbitrer : le WSJF prévu, l’avancement, les délais et les indicateurs rattachés, côte à côte.</p>${sel}${body}</section>`;
}
// Epics / Features livrées : WSJF prévu face au dernier relevé de leur indicateur d'impact (celui désigné « d'impact » dans l'indicateur)
function metImpactHTML() {
  const done = metBigItems().filter(relItemDone);
  if (!done.length) return '<section class="panel" id="met-impact"><h3>Epics livrées : WSJF prévu et impact constaté</h3><p class="muted">Aucune Epic ou Feature livrée dans le backlog lu.</p></section>';
  const rows = done.map(i => ({ i, w: wsjf(i.key), imp: S.metrics.items.find(x => x.impact && !x.archived && x.scope.type === 'epic' && x.scope.key === i.key) }))
    .sort((x, y) => (y.w === null ? -1 : y.w) - (x.w === null ? -1 : x.w));
  const cards = rows.map(r => r.imp && r.imp.readings.length ? metItemCard(r.imp) : null);
  const st = k => cards.filter(c => c && c.state === k).length, measured = cards.filter(Boolean).length, nogoal = cards.filter(c => c && !c.state).length;
  const tr = rows.map((r, k) => {
    const c = cards[k], last = c && r.imp.readings[r.imp.readings.length - 1];
    const imp = !r.imp ? '<span class="muted">Pas d’indicateur d’impact désigné (« Modifier » un indicateur de cette Epic)</span>'
      : !c ? `${esc(r.imp.name)} : <span class="muted">aucun relevé</span>`
      : `${esc(r.imp.name)} : ${esc(c.res.value)}${c.state ? ` <span class="met-chip ${c.state}">${MET_STATE[c.state]}</span>` : ''} <span class="muted">· relevé du ${esc(frDate(last.date))}</span>`;
    return `<tr><th scope="row">${esc(r.i.key)} · ${esc(r.i.summary)}</th><td>${esc(scoreText(r.i.key)) || '<span class="muted">non noté</span>'}</td><td>${imp}</td></tr>`;
  }).join('');
  const sum = measured ? `<p>${plural(measured, 'Epic livrée', 'Epics livrées')} avec impact mesuré : ${st('ok')} dans la cible · ${st('warn')} à surveiller · ${st('bad')} hors seuil${nogoal ? ` · ${nogoal} sans cible` : ''}.</p>` : '<p class="muted">Aucun impact mesuré pour l’instant : désignez un indicateur d’impact par Epic et saisissez ses relevés.</p>';
  return `<section class="panel" id="met-impact"><h3>Epics livrées : WSJF prévu et impact constaté</h3><p class="muted">Le WSJF était-il un bon pari ? Chaque Epic livrée avec le dernier relevé de son indicateur d’impact.</p>${sum}
    <table class="bd-table met-cmp"><thead><tr><th scope="col">Epic livrée</th><th scope="col">WSJF prévu</th><th scope="col">Impact constaté</th></tr></thead><tbody>${tr}</tbody></table></section>`;
}
