/* Prism — Onglet Jira : session serveur, lecture du backlog, champs (seule écriture : WSJF, voir wsjf.js). */
'use strict';

/* ------------------------------- Jira ------------------------------- */
/* Session Jira tenue par le serveur local : le token ne transite qu'une fois,
   à la connexion, et peut être mémorisé chiffré par Windows (DPAPI). */
let jiraSess = { authenticated: false, name: '', url: '', email: '', hasSavedToken: false };
const J = () => S.settings.jira;
async function api(path, body) {
  if (!HAS_PROXY) throw new Error('Ouvrez l’outil avec « Lancer-Prism.cmd ».');
  const r = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: { 'X-Outil-Key': KEY, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = { ok: false, error: text }; }
  return { status: r.status, data };
}
async function jiraRefresh() {
  if (!HAS_PROXY) return jiraSess;
  try { const r = await api('/api/jira/session'); if (r.data && r.data.ok) jiraSess = r.data; } catch {}
  return jiraSess;
}
async function jiraLogin(token, remember, silent) {
  const j = J();
  const r = await api('/api/jira/login', { url: normSite(j.site), email: (j.email || '').trim(), token: token || '', remember: !!remember });
  if (!r.data || !r.data.ok) { jiraSess.authenticated = false; if (!silent) toast('Connexion Jira impossible : ' + ((r.data && r.data.error) || r.status), 'err'); return false; }
  j.site = r.data.url; j.email = r.data.email; save();
  await jiraRefresh();
  if (!silent) toast(`Connecté à Jira : ${r.data.name}`, 'ok');
  return true;
}
async function jira(path) {
  if (!HAS_PROXY) throw new Error('Ouvrez l’outil avec « Lancer-Prism.cmd » pour vous connecter à Jira.');
  const r = await fetch('/jira' + path, { headers: { 'X-Outil-Key': KEY, 'Accept': 'application/json' } });
  const text = await r.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) {
    let msg = typeof data === 'string' ? data : '';
    if (data && typeof data === 'object') msg = [...(data.errorMessages || []), ...Object.values(data.errors || {})].join(' ; ') || data.message || '';
    if (r.status === 401) { jiraSess.authenticated = false; msg = 'Session Jira absente ou expirée : connectez-vous dans l’onglet Jira. ' + msg; }
    throw new Error(`Jira ${r.status} – ${msg || r.statusText}`);
  }
  return data;
}
function normSite(s) { s = String(s || '').trim().replace(/\/+$/, ''); if (s && !/^https?:\/\//.test(s)) s = 'https://' + s; return s.replace(/^http:/, 'https:').replace(/(\.atlassian\.net).*$/, '$1'); }
function fieldText(v) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(fieldText).filter(Boolean).join(', ');
  if (typeof v === 'object') return v.name || v.value || v.title || v.displayName || '';
  return String(v);
}
function parseIssue(x) {
  const f = x.fields || {}, F = J().fields, it = f.issuetype || {};
  const blocks = [];
  (f.issuelinks || []).forEach(l => {
    const t = l.type || {}, out = (t.outward || t.name || '').toLowerCase(), inw = (t.inward || t.name || '').toLowerCase();
    if (l.outwardIssue) { if (/block|bloqu/.test(out)) blocks.push({ a: x.key, b: l.outwardIssue.key }); else if (/depend|dépend/.test(out)) blocks.push({ a: l.outwardIssue.key, b: x.key }); }
    if (l.inwardIssue) { if (/block|bloqu/.test(inw)) blocks.push({ a: l.inwardIssue.key, b: x.key }); else if (/depend|dépend/.test(inw)) blocks.push({ a: x.key, b: l.inwardIssue.key }); }
  });
  const d = v => { const s = fieldText(v).slice(0, 10); return isDate(s) ? s : ''; };
  return {
    key: x.key, summary: f.summary || '', type: it.name || '?', subtask: !!it.subtask,
    level: typeof it.hierarchyLevel === 'number' ? it.hierarchyLevel : (it.subtask ? -1 : /epic|épopée/i.test(it.name || '') ? 1 : 0),
    status: (f.status && f.status.name) || '', cat: (f.status && f.status.statusCategory && f.status.statusCategory.key) || 'new',
    parent: (f.parent && f.parent.key) || '',
    fixVersions: (f.fixVersions || []).map(v => ({ name: v.name, date: v.releaseDate || '' })),
    labels: f.labels || [], components: (f.components || []).map(c => c.name),
    due: d(f.duedate), start: F.start ? d(f[F.start]) : '', team: F.team ? fieldText(f[F.team]) : '', sp: F.sp ? num(f[F.sp]) : null,
    jw: Object.fromEntries(['bv', 'tc', 'rr', 'js', 'ws'].map(k => [k, F[k] ? num(f[F[k]]) : null])),   // valeurs WSJF de Jira
    _links: blocks,
  };
}
async function searchAll(jql, fields, onProgress) {
  let next = null; const out = [];
  do {
    const q = new URLSearchParams({ jql, fields, maxResults: '100' });
    if (next) q.set('nextPageToken', next);
    const d = await jira('/rest/api/3/search/jql?' + q.toString());
    out.push(...(d.issues || []));
    next = d.isLast ? null : d.nextPageToken;
    if (onProgress) onProgress(out.length);
  } while (next && out.length < 5000);
  return out;
}
async function jiraSync() {
  const j = J();
  const jql = j.jql || (j.project ? `project = "${j.project}" ORDER BY rank` : '');
  if (!jql) { go('jira'); return toast('Indiquez la clé du projet Jira', 'err'); }
  const F = j.fields;
  const fields = ['summary', 'issuetype', 'status', 'parent', 'fixVersions', 'labels', 'components', 'duedate', 'issuelinks',
    ...['start', 'team', 'sp', 'bv', 'tc', 'rr', 'js', 'ws'].map(k => F[k]).filter(Boolean)].join(',');
  const say = h => { const out = $('#jira-result'); if (out) out.innerHTML = h; };
  say('<p class="muted">Lecture du backlog Jira…</p>'); toast('Synchronisation avec Jira…');
  try {
    const raw = await searchAll(jql, fields, n => say(`<p class="muted">${n} ticket(s) lus…</p>`));
    const list = raw.map(parseIssue);
    const have = new Set(list.map(i => i.key));
    // Récupère les parents absents de la requête (epics, features), sur 3 niveaux
    for (let lvl = 0; lvl < 3; lvl++) {
      const miss = [...new Set(list.map(i => i.parent).filter(p => p && !have.has(p)))];
      if (!miss.length) break;
      for (let n = 0; n < miss.length; n += 50) {
        const part = await searchAll(`key in (${miss.slice(n, n + 50).join(',')})`, fields);
        part.map(parseIssue).forEach(i => { if (!have.has(i.key)) { have.add(i.key); list.push(i); } });
      }
      miss.forEach(k => have.add(k));
    }
    const prev = S.issues, hadSync = S.order.length > 0;
    S.issues = {}; S.order = []; jiraDirty = true;
    list.forEach(i => {
      i.blocks = [];
      S.issues[i.key] = i; S.order.push(i.key);
      // Pré-remplit le WSJF depuis Jira si vous ne l'avez pas encore noté dans l'outil
      const l = LV(i.key);
      ['bv', 'tc', 'rr', 'js'].forEach(k => { if (i.jw[k] !== null && (l[k] === undefined || l[k] === null)) L(i.key)[k] = i.jw[k]; });
    });
    list.forEach(i => (i._links || []).forEach(({ a, b }) => { if (S.issues[a] && !S.issues[a].blocks.includes(b)) S.issues[a].blocks.push(b); }));
    list.forEach(i => { delete i._links; });
    // Comparaison avec la lecture précédente, seulement si la requête n'a pas changé
    S.changes = !hadSync ? null : { at: Date.now(), since: S.lastSync, ...(S.lastJql && S.lastJql !== jql ? { queryChanged: true } : diffBacklog(prev, S.issues)) };
    S.lastJql = jql; S.lastSync = Date.now();
    save(); render();
    const n = chgCount(S.changes);
    say(`<div class="okbox">${raw.length} ticket(s) lus${list.length > raw.length ? ` + ${list.length - raw.length} parent(s)` : ''}.${S.changes && !S.changes.queryChanged ? ` ${n ? `${n} changement(s) depuis la lecture précédente : voir ci-dessous.` : 'Aucun changement depuis la lecture précédente.'}` : ''} ${raw.length >= 5000 ? 'Limite de 5 000 tickets atteinte : affinez la requête JQL.' : ''}</div>`);
    toast(`Jira synchronisé : ${list.length} ticket(s)`, 'ok');
  } catch (e) { say(`<div class="errbox">${esc(e.message)}</div>`); toast(e.message, 'err'); }
}
/* --------------- Changements depuis la lecture précédente --------------- */
const CHG_FIELDS = [['status', 'Statut'], ['parent', 'Parent'], ['versions', 'Version'], ['sp', 'Estimation'], ['summary', 'Titre']];
function chgVal(i, f) {
  if (f === 'versions') return (i.fixVersions || []).map(v => v.name).join(', ');
  if (f === 'sp') return i.sp === null || i.sp === undefined ? '' : String(i.sp);
  return i[f] || '';
}
// Compare deux lectures (sous-tâches ignorées) ; les tickets sortis gardent de quoi être affichés
function diffBacklog(before, after) {
  const c = { added: [], done: [], changed: [], removed: [] };
  Object.values(after).filter(i => !i.subtask).forEach(i => {
    const o = before[i.key];
    if (!o) return c.added.push(i.key);
    if (i.cat === 'done' && o.cat !== 'done') return c.done.push(i.key);
    const what = CHG_FIELDS.map(([f]) => ({ f, from: chgVal(o, f), to: chgVal(i, f) })).filter(x => x.from !== x.to);
    if (what.length) c.changed.push({ key: i.key, what });
  });
  Object.values(before).filter(o => !o.subtask && !after[o.key]).forEach(o => c.removed.push({ key: o.key, type: o.type, level: o.level, summary: o.summary }));
  return c;
}
const chgCount = c => c && !c.queryChanged ? c.added.length + c.done.length + c.changed.length + c.removed.length : 0;
function viewChanges() {
  const c = S.changes;
  if (!c) return '';
  const when = t => t ? new Date(t).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '?';
  const head = `<section class="panel" id="changes"><h2>Changements depuis la lecture précédente</h2>
    <p class="sub">Lecture du ${when(c.at)} comparée à celle du ${when(c.since)}. Les sous-tâches ne sont pas suivies.</p>`;
  if (c.queryChanged) return `${head}<p class="muted">La requête a changé : pas de comparaison possible avec la lecture précédente.</p></section>`;
  if (!chgCount(c)) return `${head}<p class="muted">Aucun changement dans Jira.</p></section>`;
  const keyBtn = k => `<button class="link key" data-act="open" data-key="${esc(k)}">${esc(k)}</button>`;
  const row = (k, detail) => { const i = iss(k); return i ? `<tr><td>${typeBadge(i)}</td><td class="key">${keyBtn(k)}</td><td>${esc(i.summary)}</td><td>${detail(i)}</td></tr>` : ''; };
  const what = x => x.what.map(w => `${esc(CHG_FIELDS.find(([f]) => f === w.f)[1])} : ${esc(w.from || '—')} → ${esc(w.to || '—')}`).join('<br>');
  const gone = x => { const u = jiraUrl(x.key); return `<tr><td>${typeBadge(x)}</td><td class="key">${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(x.key)}</a>` : esc(x.key)}</td><td>${esc(x.summary)}</td><td class="muted">supprimé dans Jira ou hors de la requête</td></tr>`; };
  const groups = [['Nouveaux', c.added.map(k => row(k, stBadge))], ['Terminés', c.done.map(k => row(k, stBadge))],
    ['Modifiés', c.changed.map(x => row(x.key, () => what(x)))], ['Sortis du backlog', c.removed.map(gone)]];
  return `${head}${groups.filter(([, rows]) => rows.length).map(([t, rows]) =>
    `<details open><summary><b>${t} (${rows.length})</b></summary><table class="grid chg"><colgroup><col style="width:110px"><col style="width:100px"><col><col style="width:34%"></colgroup><tbody>${rows.join('')}</tbody></table></details>`).join('')}</section>`;
}
async function jiraFields() {
  try {
    const all = await jira('/rest/api/3/field');
    const j = J();
    j.allFields = all.filter(f => f.custom || f.id === 'duedate').map(f => ({ id: f.id, name: f.name, type: (f.schema && f.schema.type) || '' })).sort((a, b) => a.name.localeCompare(b.name));
    const guess = { start: [/^(start date|date de début|début)$/i, 'date'], team: [/^(team|équipe|equipe)$/i, null], sp: [/story point/i, 'number'],
      bv: [/(business value|valeur m)/i, 'number'], tc: [/(time crit|urgence|criticit)/i, 'number'], rr: [/(risk reduction|réduction|opportunit)/i, 'number'], js: [/(job size|taille)/i, 'number'], ws: [/^(score )?wsjf( score)?$/i, 'number'] };
    Object.entries(guess).forEach(([k, [re, type]]) => { if (!j.fields[k]) { const m = j.allFields.find(f => re.test(f.name) && (!type || f.type === type)); if (m) j.fields[k] = m.id; } });
    save(); render(); toast(`${j.allFields.length} champ(s) personnalisé(s) trouvé(s)`, 'ok');
  } catch (e) { toast(e.message, 'err'); }
}
function viewJira() {
  const j = J(), f = j.fields, all = j.allFields || [];
  const sel = (k, types) => {
    const opts = all.filter(x => !types || types.includes(x.type));
    return `<select class="f-input" data-jfield="${k}"><option value="">— non utilisé —</option>
      ${opts.map(x => `<option value="${esc(x.id)}" ${f[k] === x.id ? 'selected' : ''}>${esc(x.name)} (${esc(x.id)})</option>`).join('')}
      ${f[k] && !opts.some(x => x.id === f[k]) ? `<option value="${esc(f[k])}" selected>${esc(f[k])}</option>` : ''}</select>`;
  };
  const tp = typesPresent();
  return `
  ${HAS_PROXY ? '' : `<div class="warnbox"><b>Connexion Jira indisponible.</b> Prism a été ouvert directement. Fermez cet onglet et lancez <b>Lancer-Prism.cmd</b>.</div>`}
  <section class="panel">
    <h2>Connexion à Jira Cloud</h2>
    <p class="sub">Prism lit Jira sans le modifier, sauf à votre demande : « Envoyer vers Jira » (onglet WSJF) écrit vos notes et le score WSJF dans les champs associés ci-dessous. Créer un token : <b>id.atlassian.com › Sécurité › Tokens d’API</b>.</p>
    ${jiraSess.authenticated ? `<div class="okbox">Connecté à <b>${esc(jiraSess.url)}</b> en tant que <b>${esc(jiraSess.name)}</b> (${esc(jiraSess.email)})${jiraSess.hasSavedToken ? ' · token mémorisé sur ce poste (chiffré par Windows)' : ''}.</div>
      <div class="toolbar"><button class="btn" data-act="jira-logout">Se déconnecter</button>${jiraSess.hasSavedToken ? '<button class="btn danger" data-act="jira-forget">Se déconnecter et oublier le token</button>' : ''}</div>` : `
    <div class="grid3">
      <div><label class="f">Adresse Jira</label><input type="url" class="f-input" data-j="site" value="${esc(j.site)}" placeholder="https://votre-entreprise.atlassian.net"></div>
      <div><label class="f">E-mail Atlassian</label><input type="email" class="f-input" data-j="email" value="${esc(j.email)}" placeholder="prenom.nom@entreprise.com"></div>
      <div><label class="f">Token API</label><input type="password" class="f-input" id="jira-token" autocomplete="off" placeholder="${jiraSess.hasSavedToken ? 'Token mémorisé : laissez vide' : 'Collez votre token'}"></div>
    </div>
    <div class="toolbar" style="margin-top:12px"><button class="btn primary" data-act="jira-login">Se connecter</button>
      <label class="chk"><input type="checkbox" id="jira-remember" ${jiraSess.hasSavedToken || !S.lastSync ? 'checked' : ''}> Mémoriser le token sur ce poste (chiffré par Windows pour votre compte)</label></div>`}
  </section>
  <section class="panel">
    <h2>Backlog à lire</h2>
    <div class="grid3">
      <div><label class="f">Clé du projet</label><input type="text" class="f-input" data-j="project" value="${esc(j.project)}" placeholder="ex. PAY"></div>
      <div style="grid-column:span 2"><label class="f">Requête JQL (facultatif)</label>
        <input type="text" class="f-input" data-j="jql" value="${esc(j.jql)}" placeholder="${esc(`project = "${j.project || 'PAY'}" ORDER BY rank`)}"></div>
    </div>
    <p class="muted">Gardez <b>ORDER BY rank</b> pour conserver l’ordre du backlog Jira. Incluez les tickets terminés pour calculer l’avancement des epics et features.</p>
    <div class="toolbar"><button class="btn primary" data-act="jira-sync">Lire le backlog Jira</button>${S.lastSync ? `<span class="muted">Dernière lecture : ${new Date(S.lastSync).toLocaleString('fr-FR')}</span>` : ''}</div>
    <div id="jira-result"></div>
    ${tp.length ? `<p class="muted">Hiérarchie détectée : ${tp.map(t => `${esc(t.name)} <span class="muted">(niv. ${t.level})</span>`).join(' · ')}</p>` : ''}
  </section>
  ${viewChanges()}
  <section class="panel">
    <h2>Champs Jira utilisés</h2>
    <p class="sub">Facultatif. Les noms de champs varient d’une entreprise à l’autre : chargez-les puis vérifiez l’association. Relancez ensuite une lecture du backlog.</p>
    <button class="btn" data-act="jira-fields">Charger les champs Jira</button>
    <div class="grid3" style="margin-top:6px">
      <div><label class="f">Date de début (roadmap)</label>${sel('start', ['date', 'datetime'])}</div>
      <div><label class="f">Équipe (regroupement)</label>${sel('team', null)}</div>
      <div><label class="f">Story points</label>${sel('sp', ['number'])}</div>
    </div>
    <p class="muted" style="margin-top:12px">Champs WSJF de Jira : leurs valeurs servent de point de départ à vos notes, et « Envoyer vers Jira » (onglet WSJF) y écrit vos notes et le score calculé, après aperçu.</p>
    <div class="grid4">${WSJF_FIELDS.map(([k, l]) => `<div><label class="f">${l}</label>${sel(k, ['number'])}</div>`).join('')}</div>
    <div class="grid4" style="margin-top:8px"><div><label class="f">Score WSJF</label>${sel('ws', ['number'])}</div></div>
  </section>`;
}
