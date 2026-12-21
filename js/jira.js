/* Prism — Onglet Jira : session serveur, lecture du backlog, champs (écritures : notes WSJF, voir wsjf.js, et sprint des tickets, voir planning.js). */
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
  // 409 : une autre connexion (autre onglet, double clic) l'a emporté pendant la vérification : la session du serveur fait foi
  if (r.status === 409 && (await jiraRefresh()).authenticated) { if (!silent) toast(`Connecté à Jira : ${jiraSess.name}`, 'ok'); return true; }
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
    if (r.status === 401) { jiraSess.authenticated = false; msg = 'Session Jira absente ou expirée : connectez-vous dans la Configuration. ' + msg; }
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
// Sprints d'un ticket, dans l'ordre de Jira : objets { name, state, startDate… } (API actuelle) ou chaînes « …[state=ACTIVE,name=…] » ;
// state en minuscules : active, closed ou future ; start / end (AAAA-MM-JJ, fin réelle sinon prévue) seulement s'ils sont connus
// (durée des sprints de la prévision de release) ; goal : objectif du sprint saisi dans Jira (sprint planning), s'il y en a un ;
// id : identifiant numérique du sprint dans Jira, s'il est connu (mise à jour du sprint depuis le sprint planning)
function sprintList(v) {
  const day = x => { const s = String(x || '').slice(0, 10); return isDate(s) ? s : ''; };
  const sid = x => { const n = Number(x); return Number.isInteger(n) && n > 0 && n <= 2147483647 ? n : 0; };
  const one = (name, state, start, end, goal, id) => Object.assign({ name, state }, start ? { start } : {}, end ? { end } : {}, goal ? { goal } : {}, id ? { id } : {});
  return (Array.isArray(v) ? v : v ? [v] : []).map(s => {
    if (typeof s !== 'string') return one(String((s && s.name) || ''), String((s && s.state) || '').toLowerCase(), day(s && s.startDate), day(s && s.completeDate) || day(s && s.endDate),
      typeof (s && s.goal) === 'string' ? s.goal.trim().slice(0, 500) : '', sid(s && s.id));
    const g = k => (s.match(new RegExp('[\\[,]' + k + '=([^,\\]]*)')) || [])[1] || '';
    return one(g('name'), g('state').toLowerCase(), day(g('startDate')), day(g('completeDate')) || day(g('endDate')), '', sid(g('id')));
  }).filter(s => s.name);
}
// Sprint(s) actif(s) d'un ticket, séparés par des virgules
const activeSprints = l => l.filter(s => s.state === 'active').map(s => s.name).join(', ');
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
    key: x.key, id: String(x.id || ''), summary: f.summary || '', type: it.name || '?', subtask: !!it.subtask,
    level: typeof it.hierarchyLevel === 'number' ? it.hierarchyLevel : (it.subtask ? -1 : /epic|épopée/i.test(it.name || '') ? 1 : 0),
    status: (f.status && f.status.name) || '', cat: (f.status && f.status.statusCategory && f.status.statusCategory.key) || 'new',
    parent: (f.parent && f.parent.key) || '',
    fixVersions: (f.fixVersions || []).map(v => ({ name: v.name, date: v.releaseDate || '' })),
    labels: f.labels || [], components: (f.components || []).map(c => c.name),
    due: d(f.duedate), created: d(f.created), resolved: d(f.resolutiondate), team: F.team ? fieldText(f[F.team]) : '', sp: F.sp ? num(f[F.sp]) : null,
    sprint: F.sprint ? activeSprints(sprintList(f[F.sprint])) : undefined,   // inconnu tant que le champ n'est pas associé
    sprints: F.sprint ? sprintList(f[F.sprint]) : undefined,   // historique (tickets reportés) ; absent des tickets lus avant cette version
    jw: Object.fromEntries(['bv', 'tc', 'rr', 'js', 'jd', 'ws'].map(k => [k, F[k] ? num(f[F[k]]) : null])),   // valeurs WSJF de Jira
    _links: blocks,
  };
}
// Vélocité comme Jira : pour les derniers sprints clos (identifiant connu), points des tickets terminés lus dans le sprint
// (GET /rest/agile/1.0/sprint/{id}/issue, lecture seule), hors sous-tâches et niveaux au-dessus de la Story, résolus au plus tard le
// jour de la clôture du sprint et pas avant son début (un ticket terminé après, sur un sprint suivant, ou avant, « terminé en dehors du sprint »
// du rapport de Jira, ne compte pas dans celui-ci). Sans date de résolution (statut terminé sans résolution), un ticket reporté sur un sprint
// suivant (Jira ne reporte que ce qui n'est pas terminé à la clôture) ne compte que dans son dernier sprint.
// Avec une étiquette d'équipe (lab), seuls les tickets qui la portent comptent : un sprint partagé entre sous-équipes ne mêle pas leurs points.
// Retourne { 'nom du sprint': points } ; un sprint illisible (droits, erreur) est simplement absent : fcHistory garde alors son calcul.
async function sprintVelocities(list, F, lab = '') {
  const n = Math.max(1, Math.round(+S.settings.forecast.sprints) || 3), byId = new Map();
  list.forEach(i => (i.sprints || []).forEach(s => { if (s.state === 'closed' && s.id && !byId.has(s.id)) byId.set(s.id, s); }));
  const last = [...byId.values()].sort((a, b) => (a.end || '').localeCompare(b.end || '') || a.name.localeCompare(b.name, 'fr', { numeric: true })).slice(-n);
  const out = {}, fields = ['status', 'issuetype', 'resolutiondate', F.sp, F.sprint, lab ? 'labels' : ''].filter(Boolean).join(',');
  if (!F.sp) return out;
  for (const sp of last) {
    try {
      let at = 0, pts = 0, total = 1;
      // Heure exacte du début et de la clôture (un ticket résolu le jour de la clôture, mais après elle, n'était pas terminé à la clôture) ;
      // à défaut, début et fin du jour connu
      let t0 = sp.start ? Date.parse(sp.start + 'T00:00:00') : NaN, t1 = sp.end ? Date.parse(sp.end + 'T23:59:59') : NaN;
      try {
        const d = await jira(`/rest/agile/1.0/sprint/${sp.id}`), a = Date.parse(d && d.startDate), b = Date.parse(d && (d.completeDate || d.endDate));
        if (!isNaN(a)) t0 = a; if (!isNaN(b)) t1 = b;
      } catch {}
      while (at < total && at < 2000) {
        const d = await jira(`/rest/agile/1.0/sprint/${sp.id}/issue?fields=${fields}&startAt=${at}&maxResults=50`);
        const page = (d && d.issues) || [];
        page.forEach(x => {
          const f = x.fields || {}, it = f.issuetype || {}, done = f.status && f.status.statusCategory && f.status.statusCategory.key === 'done';
          const level = typeof it.hierarchyLevel === 'number' ? it.hierarchyLevel : (it.subtask ? -1 : /epic|épopée/i.test(it.name || '') ? 1 : 0);
          const res = String(f.resolutiondate || '').slice(0, 10), p = num(f[F.sp]), sl = F.sprint ? sprintList(f[F.sprint]) : [], later = sl.length && sl[sl.length - 1].id !== sp.id;
          const tr = Date.parse(f.resolutiondate), inside = isDate(res) ? (isNaN(t1) || tr <= t1) && (isNaN(t0) || tr >= t0) : !later;
          if (done && !it.subtask && level <= 0 && p !== null && inside && jiraLabelHas(f, lab)) pts += p;
        });
        total = (d && d.total) || 0; at += page.length || total;
      }
      out[sp.name] = pts;
    } catch {}
  }
  return out;
}
/* Mode de travail de l'équipe (Scrum ou Kanban), lu à chaque lecture du backlog, sans réglage : type des boards du projet
   (GET /rest/agile/1.0/board?projectKeyOrId=…, lecture seule) ; un board Scrum = Scrum, sinon un board Kanban = Kanban.
   Sans board lisible (droits, projet géré par l'équipe, requête JQL sur plusieurs projets) : un ticket dans un sprint = Scrum,
   aucun = Kanban, si le champ Sprint est associé ; sinon le mode déjà connu reste. → { mode, from: 'board' | 'sprints' | '', at } */
async function jiraBoards(j, list) {
  const bid = jiraBoardId(j);
  if (bid) {   // tableau choisi : lui seul donne le mode et les sprints
    try { const b = await jira(`/rest/agile/1.0/board/${bid}`); return [{ id: bid, type: String((b && b.type) || '') }]; } catch { return []; }
  }
  const keys = new Map();
  list.forEach(i => { const p = String(i.key).split('-')[0]; keys.set(p, (keys.get(p) || 0) + 1); });
  const proj = j.project || ([...keys].sort((a, b) => b[1] - a[1])[0] || [])[0] || '';
  let boards = [];
  if (/^[A-Z][A-Z0-9_]*$/i.test(proj)) {
    try { const d = await jira(`/rest/agile/1.0/board?projectKeyOrId=${encodeURIComponent(proj)}&maxResults=50`); boards = ((d && d.values) || []).map(b => ({ id: +(b && b.id) || 0, type: String((b && b.type) || '') })); } catch {}
  }
  return boards;
}
async function jiraMode(j, list, F, boards) {
  const at = Date.now(), types = (boards || []).map(b => b.type);
  if (types.includes('scrum')) return { mode: 'scrum', from: 'board', at };
  if (types.includes('kanban')) return { mode: 'kanban', from: 'board', at };
  if (F.sprint) return { mode: list.some(i => (i.sprints || []).length) ? 'scrum' : 'kanban', from: 'sprints', at };
  return Object.assign(jmodeClean(S.jmode), { at });
}
/* Sprints à venir et en cours du board Scrum (GET /rest/agile/1.0/board/{id}/sprint?state=future,active, lecture seule, paginé) :
   un sprint tout juste créé dans Jira, encore vide, n'apparaît dans aucun ticket. Une erreur (droits, 400, 404) est silencieuse : les
   sprints des tickets restent la source. Avec une étiquette d'équipe (lab), un board partagé entre sous-équipes : seuls restent les sprints
   d'un ticket lu (list) et les sprints vides (GET /rest/agile/1.0/sprint/{id}/issue?maxResults=1 ; illisible : gardé).
   → [{ id, name, state, start, end, goal }] */
async function boardSprints(boards, list, lab = '') {
  const out = [], seen = new Set();
  for (const b of (boards || []).filter(x => x.type === 'scrum' && x.id > 0)) {
    try {
      let at = 0, last = false;
      while (!last && at < 500) {
        const d = await jira(`/rest/agile/1.0/board/${b.id}/sprint?state=future,active&startAt=${at}&maxResults=50`), page = (d && d.values) || [];
        page.forEach(s => {
          const name = String((s && s.name) || '').trim(), id = +(s && s.id) || 0, state = s && s.state;
          if (!name || !id || seen.has(name) || (state !== 'future' && state !== 'active')) return;
          seen.add(name);
          out.push({ id, name, state, start: String(s.startDate || '').slice(0, 10), end: String(s.endDate || '').slice(0, 10), goal: String(s.goal || '') });
        });
        at += page.length; last = !page.length || (d && d.isLast === true);
      }
    } catch {}
  }
  if (!lab) return out;
  const mine = new Set(); (list || []).forEach(i => (i.sprints || []).forEach(x => mine.add(x.name)));
  const keep = [];
  for (const x of out) {
    if (mine.has(x.name)) { keep.push(x); continue; }
    try { const d = await jira(`/rest/agile/1.0/sprint/${x.id}/issue?fields=labels&maxResults=1`); if (!((d && d.total) || ((d && d.issues) || []).length)) keep.push(x); } catch { keep.push(x); }
  }
  return keep;
  return out;
}
/* ---- Étiquette de l'équipe : une sous-équipe repérée par un label dans un backlog Jira partagé (plusieurs sous-équipes d'un même projet) ----
   Une seule étiquette, sans espace (Jira n'en accepte pas). Elle limite toutes les lectures de l'équipe : le backlog (requête composée
   ci-dessous, parents lus en plus comme toujours), la vélocité des sprints clos et les sprints du board (sprintVelocities, boardSprints). */
const jiraLabel = j => String((j && j.label) || '').trim();
const jiraLabelOk = l => !l || (l.length <= 255 && /^\S+$/.test(l));
const jiraLabelHas = (f, lab) => !lab || (Array.isArray(f && f.labels) && f.labels.some(x => String(x).toLowerCase() === lab.toLowerCase()));
const jqlStr = s => '"' + String(s).replace(/[\\"]/g, c => '\\' + c) + '"';
/* ---- Tableau Jira de l'équipe : plusieurs espaces (projets, tableaux) qui se ressemblent (même clé apparente, même étiquette) ----
   Facultatif. Le tableau choisi (S.settings.jira.board, nom dans boardName) donne son filtre Jira (boardFilter, lu par
   GET /rest/agile/1.0/board/{id}/configuration à son choix puis à chaque lecture) : le backlog lu est « filter = N », exactement les
   tickets du tableau. Il donne aussi le mode (Scrum ou Kanban) et les sprints proposés (jiraBoards). Une requête JQL saisie l'emporte
   sur son filtre. Lectures GET seulement. */
const jiraBoardId = j => { const n = +(j && j.board) || 0; return Number.isInteger(n) && n > 0 ? n : 0; };
const jiraBoardFilter = j => { const n = +(j && j.boardFilter) || 0; return jiraBoardId(j) && Number.isInteger(n) && n > 0 ? n : 0; };
// Requête lue : celle saisie, sinon le filtre du tableau choisi, sinon le projet dans l'ordre du backlog ; l'étiquette s'y ajoute
// (clause ORDER BY gardée à la fin). '' : rien à lire
function jiraQuery(j) {
  const typed = String(j.jql || '').trim(), lab = jiraLabel(j), flt = jiraBoardFilter(j);
  const scope = flt ? `filter = ${flt}` : j.project ? `project = "${j.project}"` : '';
  if (!typed && !scope) return '';
  const cond = lab ? `labels = ${jqlStr(lab)}` : '';
  if (!typed) return `${scope}${cond ? ' AND ' + cond : ''} ORDER BY rank`;
  if (!cond) return typed;
  const m = typed.match(/^([\s\S]*?)\s*\bORDER\s+BY\b\s*([\s\S]*)$/i), where = (m ? m[1] : typed).trim();
  return (where ? `(${where}) AND ${cond}` : cond) + (m ? ' ORDER BY ' + m[2].trim() : '');
}
// Ligne « Requête lue » de l'onglet Jira (mise à jour pendant la frappe, app.js)
function jiraQueryHTML() {
  const j = J();
  if (!jiraLabelOk(jiraLabel(j))) return '<span class="jira-q-err">L’étiquette ne doit pas contenir d’espace : Jira n’en accepte pas.</span>';
  const q = jiraQuery(j);
  if (!q) return '';
  const b = jiraBoardId(j), name = esc(j.boardName || `n° ${b}`);
  const note = !b ? '' : String(j.jql || '').trim() ? ` <span class="sub">La requête JQL saisie l’emporte sur le filtre du tableau <b>${name}</b>, qui donne encore ${isKanban() ? 'le mode de travail' : 'le mode de travail et les sprints proposés'}.</span>`
    : ` <span class="sub">(filtre du tableau <b>${name}</b>)</span>`;
  return `Requête lue : <code>${esc(q)}</code>${note}`;
}
// Tableaux proposés (chargés à la demande : bouton « Charger les tableaux ») : ceux du projet indiqué, sinon tous ceux du site.
// Le nom de l'espace Jira de chaque tableau (location) les distingue quand plusieurs se ressemblent. Lecture seule, paginée.
let jiraBoardList = null;
async function jiraBoardsLoad() {
  const j = J(), proj = /^[A-Z][A-Z0-9_]*$/.test(j.project || '') ? j.project : '';
  try {
    const out = [];
    for (let at = 0, last = false; !last && at < 1000;) {
      const d = await jira(`/rest/agile/1.0/board?${proj ? 'projectKeyOrId=' + encodeURIComponent(proj) + '&' : ''}startAt=${at}&maxResults=50`), page = (d && d.values) || [];
      page.forEach(b => {
        const id = +(b && b.id) || 0, loc = (b && b.location) || {};
        if (id > 0) out.push({ id, name: String((b && b.name) || '').trim() || `Tableau ${id}`, type: String((b && b.type) || ''),
          where: [loc.displayName || loc.projectName, loc.projectKey ? `${loc.projectKey}${loc.projectId ? ' · id ' + loc.projectId : ''}` : ''].filter(Boolean).join(' — ') });
      });
      at += page.length; last = !page.length || (d && d.isLast === true);
    }
    jiraBoardList = out;
    render(); cfgOpen('jira-backlog');
    toast(out.length ? `${plural(out.length, 'tableau', 'tableaux')} trouvé${sx(out.length)}` : `Aucun tableau lisible${proj ? ' pour le projet ' + proj : ''}`, out.length ? 'ok' : 'err');
  } catch (e) { toast(e.message, 'err'); }
}
const jiraBoardLabel = b => `${b.name}${b.where ? ' (' + b.where + ')' : ''}${b.type ? ' · ' + (b.type === 'kanban' ? 'Kanban' : b.type === 'scrum' ? 'Scrum' : b.type) : ''}`;
// Filtre Jira d'un tableau (lecture seule) → numéro, ou une erreur si le tableau est illisible ou sans filtre
async function jiraBoardFilterRead(id) {
  const d = await jira(`/rest/agile/1.0/board/${id}/configuration`), f = +(d && d.filter && d.filter.id) || 0;
  if (!(Number.isInteger(f) && f > 0)) throw new Error('Ce tableau Jira n’a pas de filtre lisible');
  return f;
}
// Choix dans la liste (data-jboard) : '' = aucun tableau, tout le projet
async function jiraBoardPick(v) {
  const j = J(), id = +v || 0;
  if (!id) { j.board = 0; j.boardName = ''; j.boardFilter = 0; save(); render(); cfgOpen('jira-backlog'); return; }
  try {
    const f = await jiraBoardFilterRead(id), b = (jiraBoardList || []).find(x => x.id === id);
    j.board = id; j.boardName = b ? jiraBoardLabel(b) : `Tableau ${id}`; j.boardFilter = f;
    save(); render(); cfgOpen('jira-backlog'); toast('Tableau enregistré : lisez le backlog pour l’appliquer', 'ok');
  } catch (e) { render(); cfgOpen('jira-backlog'); toast(`Tableau illisible : ${e.message}`, 'err'); }
}
function jiraBoardHTML(j) {
  const cur = jiraBoardId(j), list = jiraBoardList || [];
  return `<select class="f-input" data-jboard="1"><option value="">— aucun : tout le projet —</option>
    ${list.map(b => `<option value="${b.id}" ${b.id === cur ? 'selected' : ''}>${esc(jiraBoardLabel(b))}</option>`).join('')}
    ${cur && !list.some(b => b.id === cur) ? `<option value="${cur}" selected>${esc(j.boardName || 'Tableau ' + cur)}</option>` : ''}</select>`;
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
/* ---- Relecture ciblée avant une écriture vers Jira (notes WSJF : wsjf.js ; sprint des tickets : planning.js) ----
   Lecture seule (GET search/jql par lots de 50 clés ; tickets du sprint cible par GET /rest/agile/1.0/sprint/{id}/issue s'il est
   donné) des seuls champs utiles : champs WSJF associés, story points, Sprint. La copie locale des tickets relus suit (jw, sp, sprints,
   sprint) ; les autres champs attendent la prochaine lecture du backlog. → { at, keys : clés relues, changed : clés dont une valeur
   WSJF ou un sprint a changé dans Jira depuis la lecture }. Une erreur (réseau, session expirée) est levée : l'appelant n'écrit rien. */
const JIRA_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
const sprintSig = l => (Array.isArray(l) ? l : []).map(s => s.name + '|' + s.state).join(';');
async function jiraReread(keys, sprintId) {
  const F = J().fields, fields = [...new Set(['sp', 'sprint', 'bv', 'tc', 'rr', 'js', 'jd', 'ws'].map(k => F[k]).filter(Boolean))].join(',');
  const uniq = [...new Set(keys)].filter(k => JIRA_KEY.test(k)), raw = [];
  for (let n = 0; n < uniq.length; n += 50) raw.push(...await searchAll(`key in (${uniq.slice(n, n + 50).join(',')})`, fields));
  if (sprintId) {
    let at = 0, total = 1;
    while (at < total && at < 2000) {
      const d = await jira(`/rest/agile/1.0/sprint/${Number(sprintId)}/issue?fields=${fields}&startAt=${at}&maxResults=50`), page = (d && d.issues) || [];
      raw.push(...page); total = (d && d.total) || 0; at += page.length || total;
    }
  }
  const seen = new Set(), changed = new Set();
  raw.forEach(x => {
    const i = x && S.issues[x.key]; if (!i || seen.has(x.key)) return;
    seen.add(x.key);
    const f = parseIssue(x), before = JSON.stringify(i.jw || {}) + sprintSig(i.sprints);
    i.jw = f.jw;
    if (F.sp) i.sp = f.sp;
    if (F.sprint) { i.sprints = f.sprints; i.sprint = f.sprint; }
    if (JSON.stringify(i.jw) + sprintSig(i.sprints) !== before) changed.add(x.key);
  });
  if (seen.size) { jiraDirty = true; save(); }
  return { at: Date.now(), keys: seen, changed };
}
const jiraAt = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
// Relecture avec fenêtre d'attente (« Annuler » l'abandonne : rien ne s'ouvre ensuite) → résultat, { error } ou null si abandonnée
async function jiraRereadWait(title, keys, sprintId) {
  let gone = false;
  const n = new Set(keys).size;
  const w = modal(title, `<p id="jira-reread" role="status">Relecture dans Jira ${sprintId ? 'des tickets concernés' : `de ${plural(n, 'ticket')}`}, pour partir des valeurs actuelles…</p>`, [{ label: 'Annuler' }], () => { gone = true; });
  let r;
  try { r = await jiraReread(keys, sprintId); } catch (e) { r = { error: e.message || String(e) }; }
  if (gone) return null;
  w._close(); render();
  return r;
}
// Relecture en échec : l'écriture est bloquée (pas d'« écrire quand même ») ; « Réessayer » relance la relecture puis l'aperçu
function jiraRereadFailed(title, msg, retry, onClose) {
  modal(title, `<div class="errbox" id="jira-reread-err">Prism n’a pas pu relire les tickets dans Jira : rien n’a été écrit.<br>${esc(msg)}</div>
    <p>Prism n’écrit que sur des valeurs relues juste avant. Réessayez quand Jira répond, ou après vous être reconnecté (Configuration). Si un ticket a été supprimé dans Jira, relisez d’abord le backlog (« Synchroniser »).</p>`,
    [{ label: 'Fermer' }, { label: 'Réessayer', cls: 'primary', act: () => { setTimeout(retry); } }], onClose);
}

// Lecture en cours (bandeau du haut) : { n: tickets lus } ou null
let jiraBusy = null;
async function jiraSync(auto = false) {
  if (jiraBusy) return;
  if (TAB.starting) await TAB.ready;
  if (TAB.ro) { if (!auto) tabBlocked(); return; }   // onglet en lecture seule : l'onglet actif lit le backlog (stockage.js)
  const j = J();
  if (!jiraLabelOk(jiraLabel(j))) { cfgOpen('jira-backlog'); return toast('Étiquette de l’équipe invalide : sans espace (Jira n’en accepte pas)', 'err'); }
  // Tableau choisi : son filtre est relu (il a pu changer dans Jira) ; illisible : rien n'est lu, plutôt qu'un autre périmètre
  if (jiraBoardId(j)) {
    try { j.boardFilter = await jiraBoardFilterRead(jiraBoardId(j)); }
    catch (e) { if (!auto) cfgOpen('jira-backlog'); return toast(`Tableau Jira « ${j.boardName || jiraBoardId(j)} » illisible : ${e.message}. Choisissez-en un autre (Configuration).`, 'err'); }
  }
  const jql = jiraQuery(j);
  if (!jql) { cfgOpen('jira-backlog'); return toast('Indiquez la clé du projet Jira', 'err'); }
  const F = j.fields;
  const fields = ['summary', 'issuetype', 'status', 'parent', 'fixVersions', 'labels', 'components', 'duedate', 'created', 'resolutiondate', 'issuelinks',
    ...new Set(['team', 'sp', 'sprint', 'bv', 'tc', 'rr', 'js', 'jd', 'ws'].map(k => F[k]).filter(Boolean))].join(',');
  jiraBusy = { n: 0 }; paintSync();
  try {
    const raw = await searchAll(jql, fields, n => { jiraBusy.n = n; paintSync(); });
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
    // Mode d'abord : une équipe Kanban n'a pas de vélocité de sprint (le débit la remplace), rien à lire
    const boards = await jiraBoards(j, list);
    S.jmode = await jiraMode(j, list, F, boards);
    const bsp = S.jmode.mode === 'kanban' ? [] : await boardSprints(boards, list, jiraLabel(j));
    const vels = S.jmode.mode === 'kanban' ? null : await sprintVelocities(list, F, jiraLabel(j));
    const prev = S.issues, hadSync = S.order.length > 0;
    S.issues = {}; S.order = []; jiraDirty = true;
    list.forEach(i => {
      i.blocks = [];
      const o = prev[i.key];   // historique des statuts déjà lu : gardé, histNeeds décide s'il faut le relire
      if (o && Array.isArray(o.hist)) { i.hist = o.hist; i.histStatus = o.histStatus; i.histRes = o.histRes; }
      S.issues[i.key] = i; S.order.push(i.key);
      // Pré-remplit le WSJF depuis Jira si vous ne l'avez pas encore noté dans l'outil
      // (taille : seulement celle de la famille du ticket, en jours ou en Fibonacci)
      const l = LV(i.key);
      ['bv', 'tc', 'rr', sizeKey(i)].forEach(k => { if (i.jw[k] !== null && (l[k] === undefined || l[k] === null)) L(i.key)[k] = i.jw[k]; });
    });
    list.forEach(i => (i._links || []).forEach(({ a, b }) => { if (S.issues[a] && !S.issues[a].blocks.includes(b)) S.issues[a].blocks.push(b); }));
    list.forEach(i => { delete i._links; });
    // Comparaison avec la lecture précédente, seulement si la requête n'a pas changé
    S.changes = !hadSync ? null : { at: Date.now(), since: S.lastSync, ...(S.lastJql && S.lastJql !== jql ? { queryChanged: true } : diffBacklog(prev, S.issues)) };
    S.lastJql = jql; S.lastSync = Date.now();
    S.sprintVel = Object.assign({}, S.sprintVel, vels);
    S.boardSprints = bsp;
    // Le backlog lu est enregistré avant la lecture, parfois longue, de l'historique des statuts (fermer la page pendant celle-ci ne perd rien)
    save(); render();
    // Historique des statuts (cycle time) : une erreur ici n'annule pas la lecture du backlog
    let hr = { read: 0, failed: 0 };
    try { hr = await histSync(); } catch (e) { toast('Historique des statuts non lu : ' + e.message, 'err'); }
    jiraBusy = null;
    save(); render(); if (drawerKey) renderDrawer();
    const n = chgCount(S.changes);
    // Lecture automatique : notification seulement s'il y a du nouveau
    if (!auto) toast(`Jira synchronisé : ${plural(list.length, 'ticket')}${n ? ` · ${n} changement${n > 1 ? 's' : ''}` : ''}`, 'ok');
    else if (n) toast(`Jira relu automatiquement : ${n} changement${n > 1 ? 's' : ''}`, 'ok');
    if (hr.failed && !auto) toast(`${plural(hr.failed, 'ticket')} sans historique lisible : le cycle time l’ignore`, 'err');
    if (raw.length >= 5000) toast('Limite de 5 000 tickets atteinte : affinez la requête JQL (Configuration)', 'err');
  } catch (e) { toast(e.message, 'err'); }
  finally { jiraBusy = null; paintSync(); }
}
// Bandeau du haut : lecture en cours, ou heure de la dernière lecture et changements
function syncLabel() {
  if (histBusy) return `Lecture de l’historique… ${histBusy.n} / ${histBusy.total}`;
  if (jiraBusy) return `Lecture de Jira…${jiraBusy.n ? ` ${plural(jiraBusy.n, 'ticket')}` : ''}`;
  if (!S.lastSync) return '';
  const d = new Date(S.lastSync), t = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const day = d.toDateString() === new Date().toDateString() ? `Lu à ${t}`
    : d.toDateString() === new Date(Date.now() - DAY).toDateString() ? `Lu hier à ${t}` : `Lu le ${d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })}`;
  const c = S.changes, n = chgCount(c);
  if (!c) return day;
  if (c.queryChanged) return `${day} · <span data-qchanged title="La requête JQL ou le projet a changé depuis la lecture précédente : pas de comparaison des tickets cette fois. La comparaison reprendra à la prochaine lecture.">requête Jira modifiée</span>`;
  return `${day} · ${n ? `<button class="link" data-act="changes" title="Voir les changements depuis la lecture précédente">${n} changement${n > 1 ? 's' : ''} ${ico('next')}</button>` : 'aucun changement'}`;
}
function paintSync() {
  const el = $('#sync-status'); if (!el) return;
  el.innerHTML = syncLabel() || 'Backlog pas encore lu.';
  const at = nextAutoSync();
  el.title = !at ? '' : at > Date.now() ? `Prochaine lecture automatique vers ${new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
    : 'Lecture automatique dès que vous aurez fini (saisie, fenêtre ou glisser-déposer en cours)';
  const next = $('#sync-next');
  if (next) { next.hidden = !el.title; next.textContent = el.title ? el.title + '.' : ''; }
  paintStatus();
}
/* Indicateur d'état du bandeau : Jira (connecté ou non), heure de lecture, nombre de changements ; ouvre le panneau #status-pop */
function syncShort() {
  if (jiraBusy) return 'Lecture…';
  if (!jiraSess.authenticated) return HAS_PROXY ? 'Jira déconnecté' : 'Jira';
  if (!S.lastSync) return 'Jira connecté';
  const d = new Date(S.lastSync), t = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return (d.toDateString() === new Date().toDateString() ? t
    : d.toDateString() === new Date(Date.now() - DAY).toDateString() ? `hier ${t}` : d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }));
}
function paintStatus() {
  const b = $('#sync-info'); if (!b) return;
  const on = jiraSess.authenticated, n = S.changes ? chgCount(S.changes) : 0;
  b.classList.toggle('on', on); b.classList.toggle('off', !on && HAS_PROXY);
  $('#sync-short').textContent = syncShort();
  const sb = $('#sync-btn'); if (sb) { sb.classList.toggle('busy', !!jiraBusy); sb.setAttribute('aria-busy', String(!!jiraBusy)); }
  const nw = $('#sync-new');
  nw.hidden = !n || !!jiraBusy || !on;   // Jira déconnecté : l'alerte passe d'abord (changements dans l'infobulle et le panneau)
  nw.textContent = '+' + (n > 99 ? '99' : n);
  nw.title = `${n} changement${n > 1 ? 's' : ''} depuis la lecture précédente`;
  nw.setAttribute('aria-label', nw.title);
  b.title = (on ? `Connecté à Jira (${jiraSess.name})` : 'Non connecté à Jira') + (S.lastSync ? ` · backlog lu le ${new Date(S.lastSync).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : '')
    + (n ? ` · ${nw.title}` : '') + '. Cliquez pour l’état de Prism : Jira, dernière lecture, synchronisation entre postes, sauvegarde.';
  const j = $('#st-jira');
  j.innerHTML = on ? `Connecté à <b>${esc(jiraSess.url || 'Jira')}</b>${jiraSess.name ? ` en tant que <b>${esc(jiraSess.name)}</b>` : ''}.`
    : `Non connecté. <button class="link" data-act="goto" data-tab="jira">Se connecter (Configuration) ${ico('next')}</button>`;
}
function statusPop(open) {
  const pop = $('#status-pop'), b = $('#sync-info'); if (!pop) return;
  if (open === undefined) open = pop.hidden;
  pop.hidden = !open; b.setAttribute('aria-expanded', String(open));
  if (open) { paintSync(); pcPaint(); }
}

/* ---------------------- Synchronisation automatique ---------------------- */
const SYNC_EVERY = [[0, 'Désactivé'], [5, 'Toutes les 5 minutes'], [15, 'Toutes les 15 minutes'], [30, 'Toutes les 30 minutes'], [60, 'Toutes les heures'], [120, 'Toutes les 2 heures']];
let pointerHeld = false;
// Prism attend que vous ayez fini (saisie, fenêtre, glisser-déposer, découpage) et que son onglet soit affiché
function userBusy() {
  const a = document.activeElement;
  return pointerHeld || document.visibilityState !== 'visible' || !!$('#modal-root .modal-back') || IV.running
    || !!(a && a !== document.body && a.matches('input, textarea, select, [contenteditable="true"]'));
}
const nextAutoSync = () => S.settings.sync.every && S.lastSync ? S.lastSync + S.settings.sync.every * 60000 : null;
function autoSyncTick() {
  const at = nextAutoSync();
  if (!at || Date.now() < at || jiraBusy || !jiraSess.authenticated || !S.order.length || userBusy()) return;
  jiraSync(true);
}
/* --------------- Changements depuis la lecture précédente --------------- */
const CHG_FIELDS = [['status', 'Statut'], ['parent', 'Parent'], ['versions', 'Version'], ['sp', 'Estimation'], ['summary', 'Titre'], ['sprint', 'Sprint']];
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
    // Sprint comparé seulement s'il était lu aux deux lectures (champ tout juste associé : pas de faux changements)
    const what = CHG_FIELDS.filter(([f]) => f !== 'sprint' || (o.sprint !== undefined && i.sprint !== undefined))
      .map(([f]) => ({ f, from: chgVal(o, f), to: chgVal(i, f) })).filter(x => x.from !== x.to);
    if (what.length) c.changed.push({ key: i.key, what });
  });
  Object.values(before).filter(o => !o.subtask && !after[o.key]).forEach(o => c.removed.push({ key: o.key, type: o.type, level: o.level, summary: o.summary, sprint: o.sprint }));
  return c;
}
// Tickets modifiés à montrer : en Kanban, un changement de sprint (anciens sprints d'une équipe passée de Scrum à Kanban) n'est ni affiché ni compté
const chgChanged = c => isKanban() ? c.changed.map(x => Object.assign({}, x, { what: x.what.filter(w => w.f !== 'sprint') })).filter(x => x.what.length) : c.changed;
const chgCount = c => c && !c.queryChanged ? c.added.length + c.done.length + chgChanged(c).length + c.removed.length : 0;
function changesHTML() {
  const c = S.changes;
  if (!c) return '<p class="muted">Pas encore de comparaison : elle commence à la deuxième lecture du backlog.</p>';
  const when = t => t ? new Date(t).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '?';
  const head = `<p class="muted">Lecture du ${when(c.at)} comparée à celle du ${when(c.since)}. Les sous-tâches ne sont pas suivies.</p>`;
  if (c.queryChanged) return `${head}<p>La requête a changé : pas de comparaison possible avec la lecture précédente.</p>`;
  if (!chgCount(c)) return `${head}<p>Aucun changement dans Jira.</p>`;
  const keyBtn = k => `<button class="link key" data-act="open" data-key="${esc(k)}">${esc(k)}</button>`;
  const what = x => x.what.map(w => `${esc(CHG_FIELDS.find(([f]) => f === w.f)[1])} : ${esc(w.from || '—')} → ${esc(w.to || '—')}`).join('<br>');
  const entries = [
    ...c.added.map(k => ({ g: 'Nouveaux', i: iss(k), detail: stBadge })),
    ...c.done.map(k => ({ g: 'Terminés', i: iss(k), detail: stBadge })),
    ...chgChanged(c).map(x => ({ g: 'Modifiés', i: iss(x.key), detail: () => what(x) })),
    ...c.removed.map(x => ({ g: 'Sortis du backlog', i: x, gone: true, detail: () => 'supprimé dans Jira ou hors de la requête' })),
  ].filter(e => e.i);
  // Périmètre : sprint actif (le ticket y est aujourd'hui, ou y était s'il est sorti) ou backlog général
  const kb = isKanban(), hasSprint = !kb && !!J().fields.sprint, scope = hasSprint ? S.settings.changes.scope : 'all';
  const inScope = v => e => v === 'all' || (v === 'sprint') === !!e.i.sprint;
  const seg = hasSprint ? `<div class="seg" role="group" aria-label="Périmètre">${[['all', 'Tous'], ['sprint', 'Sprint actif'], ['backlog', 'Backlog général']]
    .map(([v, l]) => `<button class="${scope === v ? 'on' : ''}" data-act="chg-scope" data-v="${v}">${l} (${entries.filter(inScope(v)).length})</button>`).join('')}</div>`
    : kb ? '' : '<p class="muted">Pour distinguer le sprint actif du backlog général, associez le champ « Sprint » (Configuration › Champs Jira utilisés) puis relisez le backlog.</p>';
  const item = e => {
    const i = e.i, u = jiraUrl(i.key);
    const key = !e.gone ? keyBtn(i.key) : u ? `<a class="key" href="${esc(u)}" target="_blank" rel="noopener">${esc(i.key)}</a>` : `<span class="key">${esc(i.key)}</span>`;
    return `<div class="chg-item"><div>${typeBadge(i)} ${key} ${esc(i.summary)}${scope === 'all' && !kb && i.sprint ? ` <span class="chip">${esc(i.sprint)}</span>` : ''}</div><div class="muted">${e.detail(i)}</div></div>`;
  };
  const shown = entries.filter(inScope(scope));
  const sum = hasSprint && scope === 'sprint' ? sprintSummary(c) : '';
  const groups = ['Nouveaux', 'Terminés', 'Modifiés', 'Sortis du backlog'].map(g => [g, shown.filter(e => e.g === g)]).filter(([, l]) => l.length);
  return head + seg + sum + (groups.map(([t, l]) => `<details open><summary><b>${t} (${l.length})</b></summary>${l.map(item).join('')}</details>`).join('')
    || '<p class="muted">Aucun changement dans ce périmètre.</p>');
}
// Bilan du sprint actif : tickets qui y sont, terminés, et entrées / sorties constatées depuis la lecture précédente
// (Prism ne lit que l'état actuel : un ajout entre deux lectures est vu, pas la date exacte)
function sprintSummary(c) {
  const list = ordered().filter(i => !i.subtask && i.sprint);
  if (!list.length) return '<p class="muted sprint-sum">Aucun ticket dans un sprint actif.</p>';
  const names = [...new Set(list.flatMap(i => i.sprint.split(', ')))].join(', ');
  const done = list.filter(i => i.cat === 'done').length;
  const split = v => (v || '').split(', ').filter(Boolean);
  const moved = (from, to) => split(to).some(n => !split(from).includes(n));
  const sw = x => x.what.find(w => w.f === 'sprint');
  const inn = [...c.added.filter(k => (iss(k) || {}).sprint), ...c.changed.filter(x => sw(x) && moved(sw(x).from, sw(x).to)).map(x => x.key)];
  const out = c.changed.filter(x => sw(x) && moved(sw(x).to, sw(x).from)).map(x => x.key);
  const keys = l => l.sort((a, b) => S.order.indexOf(a) - S.order.indexOf(b)).map(k => `<button class="link key" data-act="open" data-key="${esc(k)}">${esc(k)}</button>`).join(', ');
  return `<div class="sprint-sum"><b>${esc(names)}</b> : ${list.length} ticket${list.length > 1 ? 's' : ''} dans le sprint, dont ${done} terminé${done > 1 ? 's' : ''}.
    ${inn.length ? `<br>Ajoutés en cours de sprint (depuis la lecture précédente) : ${keys(inn)}` : ''}
    ${out.length ? `<br>Retirés du sprint (depuis la lecture précédente) : ${keys(out)}` : ''}</div>`;
}
// Pastille « nouveau » / « modifié » à côté d'une clé, jusqu'à la lecture suivante
let chgMarksFor = null, chgMarks = new Map();
function chgMark(k) {
  if (chgMarksFor !== S.changes) {
    chgMarksFor = S.changes; chgMarks = new Map();
    const c = S.changes;
    if (c && !c.queryChanged) { c.added.forEach(x => chgMarks.set(x, 'nouveau')); chgChanged(c).forEach(x => chgMarks.set(x.key, 'modifié')); }
  }
  const m = chgMarks.get(k);
  return m ? ` <span class="chip ${m === 'nouveau' ? 'chg-new' : 'chg-mod'}" title="Depuis la lecture précédente du backlog">${m}</span>` : '';
}
async function jiraFields() {
  try {
    const all = await jira('/rest/api/3/field');
    const j = J();
    j.allFields = all.filter(f => f.custom || f.id === 'duedate').map(f => ({ id: f.id, name: f.name, type: (f.schema && f.schema.type) || '', custom: (f.schema && f.schema.custom) || '' })).sort((a, b) => a.name.localeCompare(b.name));
    const guess = { team: [/^(team|équipe|equipe)$/i, null], sp: [/story point/i, 'number'],
      bv: [/(business value|valeur m)/i, 'number'], tc: [/(time crit|urgence|criticit)/i, 'number'], rr: [/(risk reduction|réduction|opportunit)/i, 'number'],
      js: [[/^story point estimate$/i, /story points?/i, /(job size|taille)/i], 'number'], jd: [/^effort$/i, 'number'], ws: [/^(score )?wsjf( score)?$/i, 'number'] };
    // Plusieurs noms possibles : le premier reconnu l'emporte
    Object.entries(guess).forEach(([k, [res, type]]) => {
      if (j.fields[k]) return;
      for (const re of [].concat(res)) { const m = j.allFields.find(f => re.test(f.name) && (!type || f.type === type)); if (m) { j.fields[k] = m.id; break; } }
    });
    if (!j.fields.sprint) { const m = j.allFields.find(f => /gh-sprint$/.test(f.custom) || /^sprint$/i.test(f.name)); if (m) j.fields.sprint = m.id; }
    save(); render(); toast(`${plural(j.allFields.length, 'champ')} personnalisé${sx(j.allFields.length)} trouvé${sx(j.allFields.length)}`, 'ok');
  } catch (e) { toast(e.message, 'err'); }
}
/* ---- Aide « Comment ça marche ? » de la page Configuration (fenêtre à sommaire helpModal, discovery.js ; cfgHelp), contenu statique ---- */
const JIRA_HELP = () => [
  ['connect', 'Se connecter', `<dl class="disc-help-dl"><dt>Adresse</dt><dd>Celle de votre Jira Cloud : https://votre-entreprise.atlassian.net.</dd>
    <dt>E-mail et token API</dt><dd>Votre e-mail Atlassian et un token créé sur id.atlassian.com › Sécurité › Tokens d’API.</dd></dl>
    <p>Le token reste dans le serveur de Prism, sur ce poste : il n’est jamais envoyé à la page ni mis dans les sauvegardes. Mémorisé, il est chiffré par Windows.</p>`],
  ['backlog', 'Le backlog à lire', `<p>Indiquez la clé du projet (ex. PAY), ou une requête JQL pour un périmètre plus précis. Gardez <b>ORDER BY rank</b> : Prism suit l’ordre du backlog Jira.</p>
    <p>Incluez les tickets terminés : ils servent à l’avancement des epics et features, et à la vélocité.</p>
    <p>Backlog partagé entre plusieurs équipes, chacune repérée par une étiquette Jira : créez une équipe Prism par équipe (Configuration › Équipes) et indiquez son <b>étiquette</b>. Prism ne lit alors que les tickets qui la portent (et leurs parents) ; ${isKanban() ? 'le débit ne compte qu’eux' : 'la vélocité ne compte qu’eux, et seuls les sprints de l’équipe (ou encore vides) sont proposés'}.</p>
    <p class="disc-help-tip">Ensuite, « Synchroniser » (à droite de l’engrenage) relit Jira depuis n’importe quel onglet ; Configuration › Lecture automatique le fait pour vous.</p>`],
  ['fields', 'Les champs', `<p>Les noms des champs varient d’une entreprise à l’autre : « Charger les champs Jira », puis vérifiez l’association.</p>
    <dl class="disc-help-dl">${isKanban() ? '<dt>Équipe, story points</dt><dd>Regroupements de la roadmap, estimations.</dd>' : '<dt>Équipe, story points, sprint</dt><dd>Regroupements de la roadmap, estimations, sprints et vélocité.</dd>'}
    <dt>Champs WSJF</dt><dd>Leurs valeurs servent de point de départ à vos notes.</dd></dl>`],
  ['write', 'Ce que Prism écrit', `<p>Prism lit Jira. Il n’y écrit ${isKanban() ? 'qu’une chose' : 'que deux choses'}, à votre demande, après aperçu et confirmation :</p>
    <ul class="disc-help-ul"><li>« Envoyer vers Jira » (onglet Priorisation WSJF) : vos notes et le score WSJF, dans les champs associés ici.</li>
    ${isKanban() ? '' : '<li>« Valider la séance » (Sprint planning) : le sprint des tickets retenus.</li>'}</ul>
    <p>Il ne crée jamais de ticket et ne change jamais l’ordre du backlog.</p>`],
];
// Mode de l'équipe détecté à la lecture (S.jmode, propre au poste) : rien à régler, il suit le board Jira
function jiraModeHTML() {
  const m = S.jmode || {}; if (!S.lastSync) return '';
  const how = m.from === 'board' ? `d’après le board ${m.mode === 'kanban' ? 'Kanban' : 'Scrum'} du projet dans Jira`
    : m.from === 'sprints' ? (m.mode === 'kanban' ? 'aucun board lisible, et aucun ticket dans une itération' : 'aucun board lisible, des tickets sont dans des sprints') : 'par défaut, faute de board lisible';
  return `<p class="muted" id="jira-mode">Mode de l’équipe : <b>${m.mode === 'kanban' ? 'Kanban' : 'Scrum'}</b> (${how}). Il est relu à chaque lecture du backlog.</p>`;
}
// Sections Jira de la page Configuration (reglages.js : viewConfig) ; leur id commence par « jira- » (groupe Jira du menu latéral)
function jiraBody() {
  const j = J(), f = j.fields, all = j.allFields || [];
  const sel = (k, types) => {
    // En Kanban, le champ Sprint (associé tout seul, sélecteur masqué) n'est proposé nulle part
    const opts = all.filter(x => (!types || types.includes(x.type)) && !(isKanban() && (x.id === f.sprint || /gh-sprint$/.test(x.custom))));
    return `<select class="f-input" data-jfield="${k}"><option value="">— non utilisé —</option>
      ${opts.map(x => `<option value="${esc(x.id)}" ${f[k] === x.id ? 'selected' : ''}>${esc(x.name)} (${esc(x.id)})</option>`).join('')}
      ${f[k] && !opts.some(x => x.id === f[k]) ? `<option value="${esc(f[k])}" selected>${esc(f[k])}</option>` : ''}</select>`;
  };
  const tp = typesPresent();
  return `
  <section class="panel" id="jira-cnx">
    <h2>Connexion à Jira Cloud</h2>
    <p class="sub">Prism lit Jira sans le modifier. Il n’y écrit qu’à votre demande, après aperçu : « Envoyer vers Jira » (Priorisation WSJF) écrit vos notes et le score WSJF${isKanban() ? '' : ', « Valider la séance » (Sprint planning) le sprint des tickets'}. Créer un token : <b>id.atlassian.com › Sécurité › Tokens d’API</b>.</p>
    ${jiraSess.authenticated ? `<div class="okbox">Connecté à <b>${esc(jiraSess.url)}</b> en tant que <b>${esc(jiraSess.name)}</b> (${esc(jiraSess.email)})${jiraSess.hasSavedToken ? ' · token mémorisé sur ce poste (chiffré par Windows)' : ''}.</div>
      <div class="toolbar"><button class="btn" data-act="jira-logout">Se déconnecter</button>${jiraSess.hasSavedToken ? '<button class="btn danger" data-act="jira-forget">Se déconnecter et oublier le token</button>' : ''}</div>
      ${S.lastSync ? '' : `<p class="muted" id="jira-next">Étape suivante : <a href="#jira-backlog" data-act="cfg-go" data-to="jira-backlog">indiquer le backlog à lire ${ico('next')}</a></p>`}` : `
    <div class="grid3">
      <div><label class="f">Adresse Jira</label><input type="url" class="f-input" data-j="site" value="${esc(j.site)}" placeholder="https://votre-entreprise.atlassian.net"></div>
      <div><label class="f">E-mail Atlassian</label><input type="email" class="f-input" data-j="email" value="${esc(j.email)}" placeholder="prenom.nom@entreprise.com"></div>
      <div><label class="f">Token API</label><input type="password" class="f-input" id="jira-token" autocomplete="off" placeholder="${jiraSess.hasSavedToken ? 'Token mémorisé : laissez vide' : 'Collez votre token'}"></div>
    </div>
    <div class="toolbar" style="margin-top:12px"><button class="btn primary" data-act="jira-login">Se connecter</button>
      <label class="chk"><input type="checkbox" id="jira-remember" ${jiraSess.hasSavedToken || !S.lastSync ? 'checked' : ''}> Mémoriser le token sur ce poste (chiffré par Windows pour votre compte)</label></div>`}
  </section>
  <section class="panel" id="jira-backlog">
    <h2>Backlog à lire</h2>
    <div class="grid3">
      <div><label class="f">Clé du projet</label><input type="text" class="f-input" data-j="project" value="${esc(j.project)}" placeholder="ex. PAY"></div>
      <div style="grid-column:span 2"><label class="f">Requête JQL (facultatif)</label>
        <input type="text" class="f-input" data-j="jql" value="${esc(j.jql)}" placeholder="${esc(`project = "${j.project || 'PAY'}" ORDER BY rank`)}"></div>
    </div>
    <div class="grid3" style="margin-top:10px">
      <div><label class="f">Étiquette de l’équipe (facultatif)</label><input type="text" class="f-input" data-j="label" value="${esc(j.label || '')}" placeholder="ex. equipe-reseau"></div>
      <div style="grid-column:span 2"><p class="sub" style="margin:22px 0 0">Backlog partagé entre plusieurs équipes : seuls les tickets portant cette étiquette (label Jira) sont lus, avec leurs Epics et Features parents.</p></div>
    </div>
    <div class="grid3" style="margin-top:10px">
      <div><label class="f">Tableau Jira (facultatif)</label>${jiraBoardHTML(j)}</div>
      <div style="grid-column:span 2"><p class="sub" style="margin:22px 0 0">Plusieurs espaces Jira se ressemblent (même clé, même étiquette) ? Choisissez le tableau de l’équipe : Prism lit exactement ses tickets (son filtre Jira), ${isKanban() ? 'et son mode de travail' : 'ses sprints et son mode de travail'}. <button class="btn small" data-act="jira-boards">Charger les tableaux</button></p></div>
    </div>
    <p class="muted" id="jira-query">${jiraQueryHTML()}</p>
    <p class="muted">Gardez <b>ORDER BY rank</b> pour conserver l’ordre du backlog Jira. Incluez les tickets terminés pour calculer l’avancement des epics et features.</p>
    <div class="toolbar"><button class="btn primary" data-act="jira-sync">Enregistrer et lire le backlog</button></div>
    ${jiraModeHTML()}
  </section>
  ${tp.length ? `<section class="panel" id="jira-fam">
    <h2>Familles WSJF</h2>
    <p class="sub">Hiérarchie détectée : ${tp.map(t => `${esc(t.name)} (niv. ${t.level})`).join(' · ')}. Les Epics / Features (niveau Feature ou au-dessus) sont dimensionnées en jours, les Stories / Tâches en Fibonacci, et chaque famille a son propre classement. Déplacez un type si besoin.</p>
    <div class="toolbar chips">${tp.map(t => { const def = t.level >= 1 ? 'big' : 'work', cur = (S.settings.wsjf.famTypes || {})[t.name] || '';
      return `<label class="chk">${typeBadge({ type: t.name, level: t.level })} <select data-famtype="${esc(t.name)}" aria-label="${esc('Famille WSJF : ' + t.name)}">
        <option value="">${esc(FAMS[def])} (par défaut)</option>${['big', 'work'].filter(f => f !== def).map(f => `<option value="${f}" ${cur === f ? 'selected' : ''}>${esc(FAMS[f])}</option>`).join('')}</select></label>`; }).join('')}</div>
  </section>` : ''}
  <section class="panel" id="jira-auto">
    <h2>Lecture automatique</h2>
    <p class="sub">Prism peut relire le backlog Jira tout seul, avec votre connexion. Il attend que vous ayez fini une saisie, une fenêtre ou un glisser-déposer, et rattrape la lecture quand vous revenez sur son onglet.</p>
    <div class="grid3"><div><label class="f">Rafraîchissement automatique</label>
      <select class="f-input" data-syncevery="1">${SYNC_EVERY.map(([v, l]) => `<option value="${v}" ${S.settings.sync.every === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
    <label class="chk" style="margin-top:10px"><input type="checkbox" data-jopt="autoSync" ${S.settings.jira.autoSync ? 'checked' : ''}> Lire le backlog à l’ouverture de Prism (token mémorisé sur ce poste)</label>
  </section>
  <section class="panel" id="jira-fields">
    <h2>Champs Jira utilisés</h2>
    <p class="sub">Les noms de champs varient d’une entreprise à l’autre : chargez-les, vérifiez l’association, puis relisez le backlog.</p>
    <div class="toolbar"><button class="btn" data-act="jira-fields">Charger les champs Jira</button></div>
    <h3 class="cfg-sub">Champs de lecture</h3>
    <div class="grid4">
      <div><label class="f">Équipe (regroupement)</label>${sel('team', null)}</div>
      <div><label class="f">Story points</label>${sel('sp', ['number'])}</div>
      ${isKanban() ? '' : `<div><label class="f">Sprint (sprint actif, tickets reportés)</label>${sel('sprint', ['array'])}</div>`}
    </div>
    <h3 class="cfg-sub">Champs WSJF</h3>
    <p class="muted">Leurs valeurs servent de point de départ à vos notes ; « Envoyer vers Jira » (Priorisation WSJF) y écrit vos notes et le score calculé, après aperçu.</p>
    <div class="grid4">${WSJF_FIELDS.filter(([k]) => k !== 'js').map(([k, l]) => `<div><label class="f">${l}</label>${sel(k, ['number'])}</div>`).join('')}
      <div><label class="f">Score WSJF (les deux familles)</label>${sel('ws', ['number'])}</div></div>
    <div class="grid4" style="margin-top:8px">
      <div><label class="f">Taille stories / tâches (Fibonacci)</label>${sel('js', ['number'])}</div>
      <div><label class="f">Taille epics / features (jours)</label>${sel('jd', ['number'])}</div></div>
    <p class="muted">La taille des stories / tâches est souvent le champ « Story point estimate », celui des story points : « Envoyer vers Jira » modifie alors l’estimation de l’équipe (l’aperçu le signale).</p>
  </section>`;
}
