/* Prism — Synchronisation entre postes : vos données recopiées par le serveur local dans un dossier
   synchronisé (OneDrive par exemple), et reprises sur vos autres postes.
   Hors du fichier : tickets Jira (relus sur chaque poste), token Jira (serveur), clé IA (localStorage),
   contenu des documents (restent sur leur poste).
   Versions : chaque écriture porte un numéro (rev) et celui de la version qu'elle remplace (parentRev).
   Ce poste retient la dernière version écrite ou reprise (base) et l'empreinte de ses données à ce
   moment-là : version plus récente ailleurs et rien modifié ici → reprise automatique ; modifications
   des deux côtés → l'utilisateur choisit, l'autre version est copiée dans le dossier « conflits ». */
'use strict';

const SYNC_SKIP = ['issues', 'order', 'lastSync', 'lastJql', 'changes', 'sprintVel', 'boardSprints', 'jmode', 'savedAt'];   // propres à ce poste
const PC_BASE = 'opo-sync-base', PC_DEVICE = 'opo-device', PC_DELAY = 3000;
const PC = { cfg: null, state: 'off', msg: '', at: null, timer: null, busy: false, again: false, conflict: null };

function pcRead(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } }
function pcWrite(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch {} }
const pcOn = () => !!(PC.cfg && PC.cfg.folder);
function pcDevice() {
  let d = pcRead(PC_DEVICE);
  if (!d || !d.id) { d = { id: uid(), name: '' }; pcWrite(PC_DEVICE, d); }
  return { id: d.id, name: d.name || (PC.cfg && PC.cfg.computer) || 'Ce poste' };
}
function pcRename(name) { const d = pcDevice(); pcWrite(PC_DEVICE, { id: d.id, name: name.trim() }); }
const pcName = f => (f && f.device && f.device.name) || 'inconnu';
const pcWhen = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }); };

// Données synchronisées (sans les tickets Jira de ce poste) et partie conservée lors d'une reprise
function pcPart(st = S) { const o = {}; Object.keys(st).forEach(k => { if (!SYNC_SKIP.includes(k)) o[k] = st[k]; }); return o; }
function pcLocalOnly() { const o = {}; SYNC_SKIP.forEach(k => { o[k] = S[k]; }); return o; }
// JSON aux clés triées : même contenu, même texte, quel que soit l'ordre des propriétés
function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(x => x === undefined ? 'null' : canon(x)).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
async function pcHash(part) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canon(part)));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const pcEmpty = () => !Object.keys(S.local).length && !S.milestones.length && !S.discovery.length && !S.refinement.sessions.length && !Object.keys(S.refinement.maps).length && !S.interviews.length && S.opp.plans.every(p => !p.outcome.text && !p.outcome.metric && !p.nodes.length) && !S.invClosed.length && !S.scrum.plans.length && !S.scrum.reviews.length && !S.metrics.items.length && !S.metrics.decisions.length && !Object.keys(S.metrics.calc).length && !S.todo.items.length && !S.home.layout && !(S.home.saved || []).length && !S.docs.length && !Object.keys(S.analyses).length;
// En-tête d'abord, « state » en dernier : le serveur lit l'en-tête sans analyser tout le fichier.
// « exported » : date lue par « Restaurer une sauvegarde », qui accepte aussi ce fichier.
function pcFile(part, parentRev) {
  const now = new Date().toISOString();
  return { app: 'outil-po', kind: 'synchro', version: 2, rev: uid(), parentRev: parentRev || null, device: pcDevice(), savedAt: now, exported: now, state: part };
}
async function pcApi(path, opt = {}) {
  const r = await fetch(path, { method: opt.body === undefined ? 'GET' : 'POST', headers: Object.assign({ 'X-Outil-Key': KEY, 'Content-Type': 'application/json' }, opt.headers || {}), body: opt.body });
  const text = await r.text();
  let data = null;
  if (!opt.raw) { try { data = text ? JSON.parse(text) : null; } catch { data = { ok: false, error: text }; } }
  return { status: r.status, data, text };
}
const pcErr = r => new Error((r.data && r.data.error) || `erreur ${r.status}`);
// Route absente (404) : serveur lancé avant la mise à jour de Prism, à redémarrer pour qu’il la connaisse
const PC_RESTART = 'le serveur de Prism doit être redémarré après la mise à jour : fermez la fenêtre noire du serveur et relancez « Lancer-Prism.cmd »';
const pcFail = r => r.status === 404 ? new Error(PC_RESTART) : pcErr(r);
/* Équipes (equipes.js) : un fichier par équipe dans le dossier synchronisé (« prism-synchro.json » pour l'équipe d'origine,
   « prism-synchro-<id>.json » pour une autre, paramètre team des routes) et une version connue par équipe sur ce poste
   (« opo-sync-base », « opo-sync-base@<id> »). Le registre des équipes est dans « prism-equipes.json », fusionné à chaque contrôle. */
const pcBaseKey = (id = TEAM) => teamKey(PC_BASE, id);
const pcQ = p => TEAM ? `${p}?team=${encodeURIComponent(TEAM)}` : p;
// Registre trivial (seulement l'équipe d'origine, jamais nommée) : rien à écrire dans le dossier
const pcTeamsTrivial = l => l.length === 1 && !l[0].name && !l[0].at;
// Fusion du registre des équipes avec celui du dossier ; renvoie false si l'équipe affichée a été supprimée ailleurs (la page est rechargée)
async function pcTeams() {
  const r = await pcApi('/api/sync/teams');
  if (!r.data || !r.data.ok) throw pcFail(r);
  const remote = teamsClean(r.data.teams), local = teamsClean(TEAMS), merged = teamsMerge(local, remote);
  if (canon(merged) !== canon(local)) {
    const gone = merged.filter(t => t.deleted && local.some(x => x.id === t.id && !x.deleted));
    const names = Object.fromEntries(local.map(t => [t.id, t.name]));
    TEAMS = merged; await teamsSave();
    // Équipe affichée supprimée ailleurs : rien ne doit plus être écrit pour elle (l'état en mémoire, saisie en attente comprise,
    // part à la corbeille), puis retour à une équipe qui existe
    if (!teamById(TEAM)) { clearTimeout(saveTimer); saveTimer = null; jiraDirty = false; }
    for (const t of gone) {
      // Avant d'effacer : copie de ce poste mise de côté (equipes.js), message affiché sur ce poste
      await teamPurge(t.id, { by: t.by || '', at: t.deleted, state: t.id === TEAM ? S : null });
      trashMsgAdd({ id: t.id, name: names[t.id] || t.name, by: t.by || '', at: t.deleted });
    }
    if (gone.length) trashPaint();
    if (!teamById(TEAM)) { try { localStorage.removeItem(TEAM_CUR); } catch {} location.reload(); return false; }
    if (tab === 'teams') TU.loaded = false;   // vue d'ensemble : états relus (équipe ajoutée ou supprimée ailleurs)
    teamPaint(); if (tab === 'config' || tab === 'teams') render();
  }
  if (canon(merged) !== canon(remote) && !(pcTeamsTrivial(merged) && !r.data.exists)) {
    const w = await pcApi('/api/sync/teams', { body: JSON.stringify({ app: 'outil-po', kind: 'equipes', teams: merged }) });
    if (!w.data || !w.data.ok) throw pcFail(w);
  }
  return true;
}

/* ------------------------------ Démarrage ------------------------------ */
async function pcInit() {
  if (!HAS_PROXY) return;
  try { const r = await pcApi('/api/sync/config'); if (r.data && r.data.ok) PC.cfg = r.data; } catch {}
  if (pcOn()) pcSet('ok');
  if (tab === 'config') render(); else pcPaint();
  if (pcOn()) pcCheck();
}
// Après chaque enregistrement (persist) : contrôle différé, une seule écriture pour une série de saisies
function pcSoon() {
  if (!pcOn() || PC.conflict || TAB.ro) return;
  clearTimeout(PC.timer);
  PC.timer = setTimeout(() => { PC.timer = null; pcCheck(); }, PC_DELAY);
}
// Contrôle périodique (30 s) et au retour sur l'onglet : version plus récente sur un autre poste ?
function pcTick() { if (pcOn() && !PC.conflict && !PC.timer && document.visibilityState === 'visible') pcCheck(); }

/* ------------------------------ Contrôle ------------------------------ */
async function pcCheck(manual = false) {
  if (TAB.starting) await TAB.ready;
  if (!pcOn() || TAB.ro) return;   // onglet en lecture seule : l'onglet actif synchronise (stockage.js)
  if (PC.conflict) { if (manual) pcConflictBox(); return; }
  if (PC.busy) { PC.again = true; return; }
  PC.busy = true;
  try {
    if (!await pcTeams()) return;
    const m = await pcApi(pcQ('/api/sync/meta'));
    if (!m.data || !m.data.ok) throw pcErr(m);
    const part = clone(pcPart()), hash = await pcHash(part), base = pcRead(pcBaseKey());
    const changed = base ? hash !== base.hash : !pcEmpty();
    if (!m.data.exists || (base && m.data.rev === base.rev)) {
      if (changed || !m.data.exists) await pcPush(part, hash, m.data.exists ? base.rev : '');
      else pcSet('ok');
    } else if (userBusy() && !manual) {
      // Saisie, fenêtre ou glisser-déposer en cours : la reprise attend
      pcSet('wait', 'Version plus récente sur un autre poste : reprise dès que vous aurez fini');
      clearTimeout(PC.timer); PC.timer = setTimeout(() => { PC.timer = null; pcCheck(); }, PC_DELAY);
    } else if (!changed) {
      const remote = await pcFetch();
      await pcApply(remote.file);
      toast(`Données reprises du poste ${pcName(remote.file)} (${pcWhen(remote.file.savedAt)})`, 'ok');
    } else await pcConflict();
  } catch (e) {
    pcSet('err', e.message);
    if (manual) toast('Synchronisation entre postes : ' + e.message, 'err');
  } finally {
    PC.busy = false;
    if (PC.again) { PC.again = false; pcSoon(); }
  }
}
// Écriture conditionnelle : refusée (409) si le fichier n'est plus la version attendue
async function pcPush(part, hash, expect) {
  const file = pcFile(part, expect);
  const r = await pcApi(pcQ('/api/sync/state'), { body: JSON.stringify(file), headers: { 'X-Sync-Expect': expect || '' } });
  if (r.status === 409) return pcConflict();
  if (!r.data || !r.data.ok) throw pcErr(r);
  pcWrite(pcBaseKey(), { rev: file.rev, hash, at: Date.now() });
  PC.at = Date.now(); pcSet('ok');
}
async function pcFetch() {
  const r = await pcApi(pcQ('/api/sync/state'), { raw: true });
  if (r.status !== 200) { let d = null; try { d = JSON.parse(r.text); } catch {} throw pcErr({ status: r.status, data: d }); }
  let f = null; try { f = JSON.parse(r.text); } catch {}
  if (!f || f.app !== 'outil-po' || f.kind !== 'synchro' || !f.state || typeof f.state !== 'object' || Array.isArray(f.state)) throw new Error('fichier de synchronisation illisible');
  return { file: f, text: r.text };
}
// Reprise d'une version : tickets Jira de ce poste conservés ; documents ajoutés ici depuis la
// dernière synchronisation et inconnus de l'autre poste gardés (puis envoyés à la prochaine écriture)
async function pcApply(f) {
  const base = pcRead(pcBaseKey()), since = base ? base.at : 0;
  const theirs = new Set((Array.isArray(f.state.docs) ? f.state.docs : []).map(d => d.id));
  const mine = S.docs.filter(d => !theirs.has(d.id) && d.added > since);
  loadState(Object.assign({ version: 2 }, f.state, pcLocalOnly()));
  pcWrite(pcBaseKey(), { rev: f.rev, hash: await pcHash(clone(pcPart())), at: Date.now() });
  if (mine.length) S.docs.push(...mine);
  await persist();
  tlScroll = null; PC.at = Date.now(); pcSet('ok');
  render(); if (drawerKey) renderDrawer();
  checkDocsAbsent();
}

/* ------------------------------- Conflits ------------------------------- */
async function pcConflict() {
  const remote = await pcFetch();
  // Même contenu des deux côtés (par exemple les mêmes notes reprises de Jira) : pas de conflit
  if (!pcDiff(pcPart(), remote.file.state).length) {
    pcWrite(pcBaseKey(), { rev: remote.file.rev, hash: await pcHash(clone(pcPart())), at: Date.now() });
    PC.at = Date.now(); return pcSet('ok');
  }
  PC.conflict = remote; clearTimeout(PC.timer); PC.timer = null;
  pcSet('conflict', `Modifications sur ce poste et sur ${pcName(remote.file)}`);
  pcConflictBox();
}
// Différences entre deux états, pour aider à choisir
function pcDiff(a, b) {
  const byId = v => Object.fromEntries((Array.isArray(v) ? v : []).map(x => [x && x.id, x]));
  const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const bySprint = v => Object.fromEntries((Array.isArray(v) ? v : []).map(x => [x && x.sprint, x]));
  const n = (x, y) => new Set([...Object.keys(x), ...Object.keys(y)].filter(k => canon(x[k]) !== canon(y[k]))).size;
  // Plans d'exploration : ancienne forme { outcome, nodes } (un plan) ou { plans: [...] } ; nœuds de tous les plans, objectifs comparés dans l'ordre
  const oppPl = x => { const q = obj(x.opp); return Array.isArray(q.plans) ? q.plans.filter(p => p && typeof p === 'object') : [q]; };
  const oppNd = x => oppPl(x).flatMap(p => Array.isArray(p.nodes) ? p.nodes : []);
  const oppOut = x => oppPl(x).map(p => { const c = obj(p.outcome); return String(c.text || '') + '|' + String(c.metric || ''); }).join('¤');
  const set = v => canon(deepMerge(clone(DEFAULT_SETTINGS), obj(v)));
  return [
    [n(obj(a.local), obj(b.local)), ['ticket annoté différemment (WSJF, dates, release, notes)', 'tickets annotés différemment (WSJF, dates, release, notes)']],
    [n(byId(a.discovery), byId(b.discovery)), ['fiche Discovery', 'fiches Discovery']],
    [n(byId(obj(a.refinement).sessions), byId(obj(b.refinement).sessions)), ['séance de refinement', 'séances de refinement']],
    [n(obj(obj(a.refinement).maps), obj(obj(b.refinement).maps)), ['Story à l’Example Mapping différent', 'Stories à l’Example Mapping différent']],
    [n(byId(a.interviews), byId(b.interviews)), ['entretien', 'entretiens']],
    [n(byId(oppNd(a)), byId(oppNd(b))) + (oppOut(a) !== oppOut(b) ? 1 : 0), ['élément du plan d’exploration différent', 'éléments du plan d’exploration différents']],
    [n(byId(a.invClosed), byId(b.invClosed)), ['découpage INVEST terminé', 'découpages INVEST terminés']],
    [n(bySprint(obj(a.scrum).plans), bySprint(obj(b.scrum).plans)), isKanban() ? ['préparation de séance', 'préparations de séance'] : ['préparation de sprint planning', 'préparations de sprint planning']],
    [n(bySprint(obj(a.scrum).reviews), bySprint(obj(b.scrum).reviews)), isKanban() ? ['revue de période', 'revues de période'] : ['sprint review', 'sprint reviews']],
    [n(byId(obj(a.metrics).items), byId(obj(b.metrics).items)) + n(byId(obj(a.metrics).decisions), byId(obj(b.metrics).decisions)) + n(obj(obj(a.metrics).calc), obj(obj(b.metrics).calc)), ['indicateur ou décision de pilotage différent', 'indicateurs ou décisions de pilotage différents']],
    [n(byId(obj(a.todo).items), byId(obj(b.todo).items)), ['tâche à faire', 'tâches à faire']],
    [n({ l: obj(a.home).layout }, { l: obj(b.home).layout }) + n(byId(obj(a.home).saved), byId(obj(b.home).saved)), ['disposition de l’Accueil différente', 'dispositions de l’Accueil différentes']],
    [n(byId(a.milestones), byId(b.milestones)), ['jalon', 'jalons']],
    [n(byId(a.slices), byId(b.slices)), ['release', 'releases']],
    [n(obj(a.smSteps), obj(b.smSteps)), ['activité aux étapes de story map différentes', 'activités aux étapes de story map différentes']],
    [n(obj(a.analyses), obj(b.analyses)), ['analyse INVEST', 'analyses INVEST']],
    [n(byId(a.docs), byId(b.docs)), ['document', 'documents']],
    [set(a.settings) !== set(b.settings) ? 1 : 0, ['réglages']],
  ].filter(([k]) => k).map(([k, l]) => l[0] === 'réglages' ? 'Réglages différents' : plural(k, l[0], l[1]));
}
function pcConflictBox() {
  const c = PC.conflict;
  if (!c || $('#pc-conflict')) return;
  const r = c.file, who = pcName(r), diff = pcDiff(pcPart(), r.state);
  let chosen = false;
  modal('Modifications sur deux postes', `<div id="pc-conflict">
    <p>Vos données ont été modifiées sur ce poste <b>et</b> sur le poste <b>${esc(who)}</b> (${esc(pcWhen(r.savedAt))}) depuis la dernière synchronisation.</p>
    ${diff.length ? `<p>Différences entre les deux versions :</p><ul>${diff.map(d => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
    <p class="muted">Choisissez la version à garder. L’autre est copiée dans le dossier « conflits » du dossier synchronisé : vous pourrez la rouvrir avec « Restaurer une sauvegarde » (Configuration › Données). Les tickets Jira ne sont pas concernés.</p></div>`, [
    { label: 'Plus tard' },
    { label: 'Garder la version de ce poste', act: () => { chosen = true; pcResolve('mine'); } },
    { label: `Prendre la version de ${who}`, cls: 'primary', act: () => { chosen = true; pcResolve('theirs'); } },
  ], () => { if (!chosen) pcPaint(); });
}
async function pcResolve(side) {
  const c = PC.conflict;
  if (!c || PC.busy) return;
  PC.busy = true;
  try {
    const base = pcRead(pcBaseKey()), who = pcName(c.file);
    const part = clone(pcPart());
    const loser = side === 'mine' ? c.text : JSON.stringify(pcFile(part, base ? base.rev : null));
    const r = await pcApi(pcQ('/api/sync/conflict'), { body: loser });
    if (!r.data || !r.data.ok) throw pcErr(r);
    PC.conflict = null;
    if (side === 'mine') {
      await pcPush(part, await pcHash(part), c.file.rev);
      if (!PC.conflict) toast(`Version de ce poste gardée ; celle de ${who} est copiée dans « conflits/${r.data.name} »`, 'ok');
    } else {
      await pcApply(c.file);
      toast(`Version de ${who} reprise ; celle de ce poste est copiée dans « conflits/${r.data.name} »`, 'ok');
    }
  } catch (e) {
    pcSet('err', e.message); toast('Synchronisation entre postes : ' + e.message, 'err');
  } finally { PC.busy = false; }
}

/* ------------------------------ Affichage ------------------------------ */
function pcSet(state, msg = '') { PC.state = state; PC.msg = msg; pcPaint(); }
function pcLine() {
  if (!pcOn()) return 'Désactivée : vos données restent dans le navigateur de ce poste.';
  const at = PC.at ? ` à ${new Date(PC.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : '';
  return { ok: `Activée${PC.at ? ` · dernière synchronisation${at}` : ''}.`, wait: PC.msg || 'Modifications en attente d’écriture…',
    conflict: `Conflit : ${PC.msg}. Cliquez sur « Conflit » dans le bandeau pour choisir la version à garder.`, err: `Erreur : ${PC.msg}` }[PC.state] || 'Activée.';
}
function pcPaint() {
  const el = $('#pc-status'), line = $('#pc-line'), row = $('#st-pc'), btn = $('#st-pc-btn');
  if (line) line.textContent = pcLine();
  if (row) row.textContent = pcLine();
  if (btn) btn.innerHTML = PC.conflict ? 'Choisir la version à garder' : 'Configuration ' + ico('next');
  if (!el) return;
  // Bandeau : seulement quand il faut agir (conflit, erreur) ; sinon l'état est dans le panneau de l'indicateur d'état
  el.hidden = !pcOn() || !['conflict', 'err'].includes(PC.state);
  if (el.hidden) return;
  el.className = 'pc-pill ' + PC.state;
  el.innerHTML = ico('swap') + (PC.state === 'conflict' ? ' Conflit' : ' Postes !');
  el.title = `Synchronisation entre postes : ${pcLine()}`;
}
function viewPostes() {
  if (!HAS_PROXY) return '';
  const c = PC.cfg || {}, dev = pcDevice();
  return `
  <section class="panel" id="pc-panel">
    <h2>Synchronisation entre postes</h2>
    <p class="sub">Vous travaillez sur plusieurs postes ? Prism recopie vos données (notes WSJF, dates, jalons, releases, fiches Discovery, analyses INVEST, réglages) dans un dossier synchronisé par OneDrive, et reprend sur chaque poste les modifications faites sur un autre. Les tickets sont relus dans Jira sur chaque poste ; le token Jira et la clé IA ne quittent pas ce poste. Les documents restent sur le poste où vous les avez ajoutés. Avec plusieurs équipes, chacune a son propre fichier dans ce dossier, et la liste des équipes y est aussi recopiée.</p>
    ${PC.cfg ? '' : '<div class="warnbox">Serveur local injoignable : relancez Prism avec « Lancer-Prism.cmd ».</div>'}
    <div class="grid2">
      <div><label class="f" for="pc-folder">Dossier synchronisé (le même sur chaque poste)</label>
        <input type="text" class="f-input" id="pc-folder" value="${esc(c.folder || '')}" placeholder="${esc(c.suggested || 'C:\\Users\\vous\\OneDrive\\Prism')}">
        ${c.suggested && c.suggested !== c.folder ? `<p class="muted" style="margin:4px 0 0">OneDrive détecté : <button class="link" data-act="pc-suggest">${esc(c.suggested)}</button></p>` : ''}</div>
      <div><label class="f" for="pc-name">Nom de ce poste</label><input type="text" class="f-input" id="pc-name" data-pc="name" value="${esc(dev.name)}"></div>
    </div>
    <div class="toolbar" style="margin-top:10px">
      <button class="btn primary" data-act="pc-folder">${c.folder ? 'Changer de dossier' : 'Activer la synchronisation'}</button>
      ${c.folder ? '<button class="btn" data-act="pc-now">Synchroniser maintenant</button><button class="btn" data-act="pc-off">Désactiver</button>' : ''}
    </div>
    <p class="muted" id="pc-line">${esc(pcLine())}</p>
  </section>`;
}
// Activation, changement de dossier ou désactivation (chemin vide)
async function pcSetFolder(folder) {
  let r;
  try { r = await pcApi('/api/sync/config', { body: JSON.stringify({ folder }) }); } catch (e) { return toast('Serveur local injoignable : ' + e.message, 'err'); }
  if (!r.data || !r.data.ok) return toast(pcErr(r).message, 'err');
  const was = PC.cfg && PC.cfg.folder;
  PC.cfg = r.data;
  // Autre dossier, autre fichier : la version connue ne vaut plus
  if (was !== PC.cfg.folder) { TEAMS.forEach(t => pcWrite(pcBaseKey(t.id), null)); PC.at = null; }
  PC.conflict = null; clearTimeout(PC.timer); PC.timer = null;
  pcSet(pcOn() ? 'ok' : 'off');
  render();
  toast(pcOn() ? 'Synchronisation entre postes activée' : 'Synchronisation entre postes désactivée', 'ok');
  if (pcOn()) pcCheck(true);
}
