/* Prism — Équipes : chaque équipe a son propre espace de données (périmètre Jira, backlog, roadmap, releases, Discovery,
   séances, liste « À faire », réglages), comme si elle avait son Prism. Registre et clés de stockage : stockage.js (TEAMS,
   TEAM, teamKey) ; fichiers de synchronisation par équipe : synchro.js (pcTeams, pcQ).
   Changer d'équipe enregistre l'état affiché puis recharge la page sur l'autre équipe : aucun état d'interface ne passe d'une
   équipe à l'autre. L'équipe affichée est propre au poste (localStorage « opo-team-cur »). Aucun appel à Jira ni à l'IA. */
'use strict';

const TEAM_NAME_MAX = 60;
const teamNewId = () => { let id; do { id = Math.random().toString(36).slice(2, 12).replace(/[^a-z0-9]/g, '') || 'e'; } while (TEAMS.some(t => t.id === id)); return id; };
// Nom proposé : vide refusé, unique parmi les équipes (sans tenir compte de la casse) ; renvoie le message d'erreur ou ''
function teamNameError(name, exceptId = null) {
  if (!name) return 'Indiquez le nom de l’équipe';
  if (teamsLive().some(t => t.id !== exceptId && teamName(t).toLowerCase() === name.toLowerCase())) return `Une équipe s’appelle déjà « ${name} »`;
  return '';
}
const teamNameIn = v => String(v || '').replace(/\s+/g, ' ').trim().slice(0, TEAM_NAME_MAX);

/* ------------------------------ Bandeau ------------------------------ */
// Liste des équipes dans le bandeau, à partir de deux équipes
function teamPaint() {
  const box = $('#team-sw'), sel = $('#team-sel');
  if (!box || !sel) return;
  const live = teamsLive();
  box.hidden = live.length < 2;
  if (box.hidden) return;
  // Après les équipes : la vue d'ensemble puis l'ajout (valeurs TEAM_VIEW et TEAM_ADD, jamais un identifiant d'équipe : ceux-ci
  // n'ont ni @ ni majuscule). Sur la page « Équipes », la vue d'ensemble est la sélection.
  const cur = teamSelValue(), opt = (v, label) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
  sel.innerHTML = live.map(t => opt(t.id, teamName(t))).join('') + opt(TEAM_VIEW, 'Vue d’ensemble des équipes…') + opt(TEAM_ADD, '＋ Ajouter une équipe…');
  sel.title = `Équipe affichée : ${teamName(teamById(TEAM))}`;
  topH();
}
const TEAM_ADD = '@ajouter', TEAM_VIEW = '@vue';
const teamSelValue = () => tab === 'teams' ? TEAM_VIEW : TEAM;
document.addEventListener('change', e => {
  if (!e.target || e.target.id !== 'team-sel') return;
  const v = e.target.value;
  if (v === TEAM_VIEW) return go('teams');
  if (v !== TEAM_ADD) {   // depuis la vue d'ensemble, choisir une équipe (même celle affichée) mène à son Accueil
    if (tab !== 'teams') return teamGo(v);
    return v === TEAM ? go('home') : teamGo(v, true);
  }
  e.target.value = teamSelValue();   // le sélecteur reste sur la sélection précédente : annuler n'a rien changé
  if (TAB.ro) return toast('Cet onglet est en lecture seule : ajoutez l’équipe depuis l’onglet actif', 'err');
  teamAddModal();
});

/* ------------------------------ Actions ------------------------------ */
// Ouvrir une autre équipe : état enregistré, puis page rechargée sur cette équipe ; home : arriver sur l'Accueil (carte de la
// page « Équipes »), même sans backlog lu
const TEAM_HOME = 'opo-team-home';
function teamArrivalHome() {   // demande lue une seule fois, au démarrage
  try { const v = sessionStorage.getItem(TEAM_HOME); sessionStorage.removeItem(TEAM_HOME); return !!v; } catch { return false; }
}
async function teamGo(id, home = false) {
  if (id === TEAM || !teamById(id)) return;
  clearTimeout(saveTimer); saveTimer = null;
  try { await persist(); } catch (e) { teamPaint(); return toast('Erreur de sauvegarde : ' + e.message, 'err'); }
  try { localStorage.setItem(TEAM_CUR, id); } catch {}
  if (home) try { sessionStorage.setItem(TEAM_HOME, '1'); } catch {}
  location.reload();
}
// Nouvelle équipe : espace vide (même site Jira et même adresse que l'équipe affichée), puis ouverte
function teamAddModal() {
  if (teamsLive().length >= TEAM_MAX) return toast(`${TEAM_MAX} équipes au plus`, 'err');
  const cur = teamById(TEAM), first = teamsLive().length === 1 && !cur.name;
  const m = modal('Ajouter une équipe', `<p class="sub">La nouvelle équipe a son propre espace : périmètre Jira, backlog, roadmap, releases, Discovery, séances, liste « À faire » et réglages. Rien n’est partagé avec les autres équipes.</p>
    <label class="f" for="team-new-name">Nom de la nouvelle équipe</label><input type="text" class="f-input" id="team-new-name" maxlength="${TEAM_NAME_MAX}">
    ${first ? `<label class="f" for="team-cur-name" style="margin-top:10px">Nom de l’équipe actuelle</label><input type="text" class="f-input" id="team-cur-name" maxlength="${TEAM_NAME_MAX}" value="${esc(J().project || '')}" placeholder="Mon équipe">` : ''}
    <p class="muted">Prism ouvre la nouvelle équipe : indiquez ensuite son projet Jira (Configuration). Le site et la connexion Jira restent les mêmes.</p>`, [
    { label: 'Annuler' },
    { label: 'Ajouter et ouvrir', cls: 'primary', act: async () => {
      const name = teamNameIn($('#team-new-name', m).value), curName = first ? teamNameIn($('#team-cur-name', m).value) || 'Mon équipe' : null;
      const err = teamNameError(name) || (curName !== null && curName.toLowerCase() === name.toLowerCase() ? 'Les deux équipes doivent avoir des noms différents' : '');
      if (err) { toast(err, 'err'); return false; }
      await teamAdd(name, curName);
    } },
  ]);
  setTimeout(() => { const i = $('#team-new-name', m); if (i) i.focus(); }, 0);
}
async function teamAdd(name, curName = null) {
  const id = teamNewId(), now = Date.now();
  if (curName !== null) { const c = TEAMS.find(t => t.id === TEAM); c.name = curName; c.at = now; }
  TEAMS.push({ id, name, at: now });
  const st = emptyState();
  st.settings.jira.site = J().site; st.settings.jira.email = J().email; st.savedAt = now;
  const { issues, order, ...user } = st;
  await DB.putMany('state', [[teamKey('main', id), user], [teamKey('jira', id), { issues, order }]]);
  await teamsSave();
  toast(`Équipe « ${name} » ajoutée`, 'ok');
  await teamGo(id);
}
function teamRenameModal(id) {
  const t = teamById(id); if (!t) return;
  const m = modal('Renommer l’équipe', `<label class="f" for="team-ren-name">Nom de l’équipe</label><input type="text" class="f-input" id="team-ren-name" maxlength="${TEAM_NAME_MAX}" value="${esc(teamName(t))}">`, [
    { label: 'Annuler' },
    { label: 'Enregistrer', cls: 'primary', act: async () => {
      const name = teamNameIn($('#team-ren-name', m).value), err = teamNameError(name, id);
      if (err) { toast(err, 'err'); return false; }
      if (name === t.name) return;
      t.name = name; t.at = Date.now();
      await teamsSave(); pcSoon(); teamPaint(); render();
      toast('Équipe renommée', 'ok');
    } },
  ]);
  setTimeout(() => { const i = $('#team-ren-name', m); if (i) i.select(); }, 0);
}
/* ------------------------------ Corbeille locale ------------------------------
   Avant d'effacer une équipe de ce poste (suppression ici, ou propagée depuis un autre poste par la synchronisation), sa copie
   complète sur ce poste est mise de côté 30 jours : clé IndexedDB « trash@<id> » du magasin « state »,
   { id, name, deletedAt (ms), by (nom du poste qui a supprimé), main, jira, files: { id du document: Blob } }.
   Restaurable depuis Configuration › Équipes ou depuis le message affiché après la suppression ; exportable comme une sauvegarde.
   Jamais synchronisée, ni envoyée à Jira ou à l'IA. Purgée après TRASH_DAYS jours calendaires (au démarrage). */
const TRASH_DAYS = 30, TRASH_MSG = 'opo-team-trash-msg';
const trashKey = id => 'trash@' + id;
async function trashList() {
  const keys = (await DB.keys('state')).filter(k => typeof k === 'string' && k.startsWith('trash@'));
  const out = [];
  for (const k of keys) { const x = await DB.get('state', k); if (x && typeof x === 'object' && typeof x.id === 'string') out.push(x); }
  return out.sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
}
// Copies de plus de 30 jours effacées (démarrage)
async function trashPurgeOld() {
  const min = Date.now() - TRASH_DAYS * 864e5;
  for (const x of await trashList()) if (!(x.deletedAt > min)) await DB.del('state', trashKey(x.id));
  TRASH.list = await trashList();
}
const TRASH = { list: [] };   // copies mises de côté, relues au démarrage et à chaque changement (affichage de Réglages)
/* Données d'une équipe mises à la corbeille puis effacées de ce poste : état, documents, état en attente et version
   synchronisée connue. info : { by, at, state } ; state : état en mémoire de l'équipe affichée (saisie pas encore enregistrée
   comprise), sinon l'état est lu dans la base. */
async function teamPurge(id, info = {}) {
  const t = TEAMS.find(x => x.id === id) || {}, at = info.at || Date.now();
  let main, jira;
  if (info.state) { const { issues, order, ...user } = info.state; main = user; jira = { issues, order }; }
  else {
    [main, jira] = await Promise.all([DB.get('state', teamKey('main', id)), DB.get('state', teamKey('jira', id))]);
    let pending = null; try { pending = JSON.parse(localStorage.getItem(teamKey(PENDING_KEY, id)) || 'null'); } catch {}
    if (pending && pending.user && pending.at > ((main && main.savedAt) || 0)) main = Object.assign({}, main || {}, pending.user);
  }
  const docs = main && Array.isArray(main.docs) ? main.docs : [], files = {};
  for (const d of docs) if (d && d.id) { const b = await DB.get('files', d.id); if (b) files[d.id] = b; }
  if (main || jira) await DB.put('state', trashKey(id), { id, name: teamName(t), deletedAt: at, by: info.by || '', main: main || null, jira: jira || null, files });
  for (const d of docs) if (d && d.id) await DB.del('files', d.id);
  await DB.del('state', teamKey('main', id)); await DB.del('state', teamKey('jira', id));
  try { localStorage.removeItem(teamKey(PENDING_KEY, id)); localStorage.removeItem(teamKey(PC_BASE, id)); } catch {}
  TRASH.list = await trashList();
}
// Message « supprimée depuis le poste … » : propre au poste (localStorage), affiché jusqu'à « Masquer » ou la restauration
function trashMsgs() { try { const v = JSON.parse(localStorage.getItem(TRASH_MSG) || '[]'); return Array.isArray(v) ? v.filter(x => x && typeof x.id === 'string') : []; } catch { return []; } }
function trashMsgSet(l) { try { if (l.length) localStorage.setItem(TRASH_MSG, JSON.stringify(l.slice(-10))); else localStorage.removeItem(TRASH_MSG); } catch {} }
function trashMsgAdd(x) { trashMsgSet(trashMsgs().filter(y => y.id !== x.id).concat([x])); }
function trashMsgDrop(id) { trashMsgSet(trashMsgs().filter(y => y.id !== id)); trashPaint(); }
const trashWhen = ms => new Date(ms).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
function trashPaint() {
  const box = $('#app-alerts'); if (!box) return;
  $$('[id^="trash-msg-"]', box).forEach(d => d.remove());
  trashMsgs().filter(x => TRASH.list.some(y => y.id === x.id)).forEach(x => alertSet('trash-msg-' + x.id, `<span>L’équipe <b>${esc(x.name || 'Mon équipe')}</b> a été supprimée depuis ${x.by ? `le poste <b>${esc(x.by)}</b>` : 'un autre poste'} le ${esc(trashWhen(x.at))}. Une copie de ce poste est gardée ${TRASH_DAYS} jours.</span>
    <span class="team-acts"><button class="btn small primary" data-act="trash-restore" data-team="${esc(x.id)}">Restaurer</button><button class="btn small" data-act="trash-export" data-team="${esc(x.id)}">Exporter</button><button class="btn small quiet" data-act="trash-hide" data-team="${esc(x.id)}">Masquer</button></span>`, 'warnbox', 'status'));
}
// Copie mise de côté exportée comme une sauvegarde ordinaire (documents compris)
async function trashExport(id) {
  const x = await DB.get('state', trashKey(id));
  if (!x) return toast('Cette copie n’existe plus', 'err');
  await backupDownload(Object.assign({ docs: [] }, x.main || {}, x.jira || {}), x.files, x.name || 'Mon équipe');
  toast('Sauvegarde téléchargée', 'ok');
}
/* Restauration : l'équipe revient dans le registre (même identifiant, date plus récente que la suppression, donc recopiée sur
   les autres postes), avec son état et ses documents ; sa version synchronisée est réécrite depuis ce poste. */
async function trashRestore(id) {
  const x = await DB.get('state', trashKey(id));
  if (!x) return toast('Cette copie n’existe plus', 'err');
  if (teamsLive().length >= TEAM_MAX) return toast(`${TEAM_MAX} équipes au plus : supprimez-en une avant de restaurer`, 'err');
  let name = x.name || 'Mon équipe';
  if (teamNameError(name, id)) name = teamNameIn(name.slice(0, TEAM_NAME_MAX - 12) + ' (restaurée)');
  if (!await confirmBox(`Restaurer l’équipe « ${name} » avec ses données de ce poste du ${trashWhen(x.deletedAt)} ?` + (pcOn() ? '\nElle reviendra aussi sur vos autres postes.' : ''))) return;
  const main = Object.assign({}, x.main || {}, { savedAt: Date.now() });
  await DB.putMany('state', [[teamKey('main', id), main], [teamKey('jira', id), x.jira || { issues: {}, order: [] }]]);
  for (const [k, b] of Object.entries(x.files || {})) await DB.put('files', k, b);
  // Fichier de synchronisation resté dans le dossier : la version de ce poste l'emporte (écrite à la prochaine ouverture de l'équipe)
  try { localStorage.removeItem(teamKey(PC_BASE, id)); } catch {}
  if (pcOn()) { try { const m = await pcApi('/api/sync/meta' + (id ? `?team=${encodeURIComponent(id)}` : '')); if (m.data && m.data.ok && m.data.exists) pcWrite(teamKey(PC_BASE, id), { rev: m.data.rev, hash: '' }); } catch {} }
  const now = Date.now(), t = TEAMS.find(y => y.id === id);
  if (t) { t.at = Math.max(now, (t.deleted || 0) + 1, (t.at || 0) + 1); delete t.deleted; delete t.by; t.name = name; }
  else TEAMS.push({ id, name, at: now });
  TEAMS = teamsClean(TEAMS);
  await teamsSave();
  await DB.del('state', trashKey(id));
  TRASH.list = await trashList(); trashMsgDrop(id);
  pcSoon(); teamPaint(); render();
  toast(`Équipe « ${name} » restaurée : ouvrez-la depuis la liste du bandeau`, 'ok');
}

// Suppression d'une équipe (pas celle affichée), après confirmation, avec la sauvegarde proposée avant ; copie mise à la corbeille
function teamDeleteModal(id) {
  const t = teamById(id); if (!t) return;
  if (id === TEAM) return toast('Ouvrez une autre équipe avant de supprimer celle-ci', 'err');
  modal('Supprimer une équipe', `<p>Supprimer l’équipe <b>${esc(teamName(t))}</b> et toutes ses données (notes, roadmap, releases, fiches Discovery, entretiens, séances, liste « À faire », documents, réglages) ?</p>
    <p>Jira n’est pas concerné. ${pcOn() ? 'La suppression s’applique aussi à vos autres postes : les documents importés sur ces postes y seront effacés. Chaque poste en garde une copie ' : 'Ce poste en garde une copie '}${TRASH_DAYS} jours, restaurable depuis Configuration › Équipes ; exportez sa sauvegarde pour la garder plus longtemps.</p>`, [
    { label: 'Annuler' },
    { label: 'Exporter sa sauvegarde', act: async () => { await exportBackup(id); return false; } },
    { label: 'Supprimer l’équipe', cls: 'danger', act: async () => {
      const at = Date.now(), d = pcDevice().name, by = d === 'Ce poste' ? '' : d;
      await teamPurge(id, { by, at });
      t.deleted = t.at = at; t.by = by;
      await teamsSave(); pcSoon(); teamPaint(); render();
      toast(`Équipe « ${teamName(t)} » supprimée (restaurable ${TRASH_DAYS} jours depuis la Configuration)`, 'ok');
    } },
  ]);
}

/* ------------------------------ Réglages ------------------------------ */
function teamsPanelHTML() {
  const live = teamsLive();
  return `<section class="panel" id="team-panel">
    <h2>Équipes</h2>
    <p class="sub">Chaque équipe a son propre espace : périmètre Jira, backlog, roadmap, releases, Discovery, séances, liste « À faire » et réglages (ceux de cette page compris). Rien n’est partagé entre équipes. À partir de deux équipes, la liste du bandeau permet de passer de l’une à l’autre ; l’équipe affichée est propre à ce poste.</p>
    <ul class="team-list">${live.map(t => `<li class="team-row"><span class="team-n">${esc(teamName(t))}</span>${t.id === TEAM ? ' <span class="chip">affichée</span>' : ''}
      <span class="team-acts">${t.id === TEAM ? '' : `<button class="btn small" data-act="team-go" data-team="${esc(t.id)}">Ouvrir</button>`}
      <button class="btn small" data-act="team-ren" data-team="${esc(t.id)}" aria-label="Renommer l’équipe ${esc(teamName(t))}">Renommer</button>
      ${t.id === TEAM ? '' : `<button class="btn small danger" data-act="team-del" data-team="${esc(t.id)}" aria-label="Supprimer l’équipe ${esc(teamName(t))}">Supprimer…</button>`}</span></li>`).join('')}</ul>
    <div class="toolbar"><button class="btn" data-act="team-add">Ajouter une équipe</button></div>
    ${TRASH.list.length ? `<h3>Équipes supprimées (restaurables)</h3>
    <p class="muted">Copie de ce poste, gardée ${TRASH_DAYS} jours après la suppression, documents de ce poste compris.</p>
    <ul class="team-list" id="team-trash">${TRASH.list.map(x => `<li class="team-row"><span class="team-n">${esc(x.name || 'Mon équipe')}</span>
      <span class="muted">supprimée le ${esc(trashWhen(x.deletedAt))}${x.by ? ` depuis ${esc(x.by)}` : ''}</span>
      <span class="team-acts"><button class="btn small" data-act="trash-restore" data-team="${esc(x.id)}" aria-label="Restaurer l’équipe ${esc(x.name || 'Mon équipe')}">Restaurer</button>
      <button class="btn small" data-act="trash-export" data-team="${esc(x.id)}" aria-label="Exporter la copie de l’équipe ${esc(x.name || 'Mon équipe')}">Exporter</button></span></li>`).join('')}</ul>` : ''}
  </section>`;
}

/* ------------------------------ Page « Équipes » : résumé de chaque équipe ------------------------------
   Lecture seule, sur l'état déjà enregistré : aucune requête vers Jira ou l'IA, aucune écriture. L'équipe affichée utilise l'état en
   mémoire ; une autre équipe, son état lu dans la base (main@id / jira@id, saisie en attente comprise), chargé le temps du calcul
   par teamWith (S, jiraDirty et les caches du modèle sont rétablis ensuite, sans rendu ni attente entre les deux). Une équipe dont
   l'état est absent ou abîmé n'a pas de ligne. Jamais de mesure par personne. Page interne (onglet « teams », hors bandeau). */
const TU = { loaded: false, busy: false, states: new Map() };   // states : identifiant → état lu (ou null : illisible)
// État enregistré d'une autre équipe (même lecture que readState), null s'il manque ou est abîmé
async function teamStateRead(id) {
  try {
    const [main, jira] = await Promise.all([DB.get('state', teamKey('main', id)), DB.get('state', teamKey('jira', id))]);
    if (!main || typeof main !== 'object' || main.version !== 2) return null;
    let st = Object.assign({}, main, jira && typeof jira === 'object' ? jira : {}), pending = null;
    try { pending = JSON.parse(localStorage.getItem(teamKey(PENDING_KEY, id)) || 'null'); } catch {}
    if (pending && pending.user && pending.at > (main.savedAt || 0)) st = Object.assign(st, pending.user);
    return st;
  } catch { return null; }
}
// Exécute fn avec st comme état affiché, puis rétablit l'état d'origine (synchrone : rien d'autre ne s'exécute entre les deux)
function teamWith(st, fn) {
  const keepS = S, keepJ = jiraDirty;
  try { loadState(st, true); invalidateModel(); return fn(); }
  finally { S = keepS; jiraDirty = keepJ; invalidateModel(); }
}
// Résumé de l'état affiché (S) : HTML des lignes de la carte, avec le vocabulaire de cette équipe
function teamFiguresHTML() {
  const t = todayS(), jira = S.order.length > 0, kb = isKanban(), row = (k, v) => `<div class="team-fig"><dt>${k}</dt><dd>${v}</dd></div>`, out = [];
  const r = jira ? sprintReport() : null;
  if (!jira) out.push(row('Backlog', `<span class="muted">${S.lastSync ? 'Aucun ticket à la dernière lecture de Jira.' : 'Pas encore lu : connectez Jira dans cette équipe.'}</span>`));
  else if (kb) {
    const w = kbWip(), th = kbThroughput();
    out.push(row('Travail en cours', w.lim > 0 ? `${w.n} pour une limite de ${w.lim}${w.above ? ' <b>(limite dépassée)</b>' : ''}` : `${w.n} (aucune limite fixée)`));
    out.push(row('Débit', th.total ? esc(kbRate(th.avg)) : '<span class="muted">pas encore connu</span>'));
  } else {
    const s = [...sprintIndex().values()].find(x => x.state === 'active');
    if (!s) out.push(row(voc('cur'), '<span class="muted">Aucun sprint en cours dans les tickets lus.</span>'));
    else {
      const f = sprFigures(s), m = sprTime(s, t), total = f.items.length;
      out.push(row(voc('cur'), `<b>${esc(s.name)}</b>${m.left === null ? ' · dates inconnues' : ` · ${plural(Math.max(0, m.left), 'jour ouvré', 'jours ouvrés')} restant${m.left > 1 ? 's' : ''}`}${total ? ` · ${f.done.length} sur ${plural(total, 'ticket')} terminé${f.done.length > 1 ? 's' : ''}` : ' · aucun ticket'}`));
    }
  }
  out.push(row('À faire', plural(tdOpen().length + tdAutos(t, r).open.length, 'élément')));
  if (jira) { const n = healthReport().keys.size; out.push(row('Santé du backlog', n ? `${plural(n, 'ticket')} à corriger` : 'rien à signaler')); }
  out.push(row('Dernière lecture de Jira', S.lastSync ? esc(new Date(S.lastSync).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })) : 'Jamais lu'));
  return out.join('');
}
// Lignes de la page : l'équipe affichée d'abord, puis par nom ; une équipe illisible est ignorée
function teamCards() {
  const live = teamsLive().slice().sort((a, b) => (b.id === TEAM) - (a.id === TEAM) || teamName(a).localeCompare(teamName(b), 'fr', { sensitivity: 'base' }));
  return live.map(t => {
    try {
      const st = t.id === TEAM ? null : TU.states.get(t.id);
      if (t.id !== TEAM && !st) return null;
      return { t, html: st ? teamWith(st, teamFiguresHTML) : teamFiguresHTML() };
    } catch { return null; }
  }).filter(Boolean);
}
async function teamsFetch() {
  TU.busy = true;
  try {
    const ids = teamsLive().filter(t => t.id !== TEAM).map(t => t.id);
    const l = await Promise.all(ids.map(async id => [id, await teamStateRead(id)]));
    if (tab === 'teams') { TU.states = new Map(l); TU.loaded = true; }   // page quittée pendant la lecture : résultat écarté, relu à la prochaine ouverture
  } finally { TU.busy = false; }
  if (tab === 'teams') render();
}
function viewTeams() {
  if (!TU.loaded && !TU.busy) teamsFetch();
  const head = `<div class="page-head"><h2>Équipes</h2></div><p class="sub">Un résumé de chaque équipe, calculé sur ce qui est déjà enregistré sur ce poste : rien n’est relu dans Jira, rien n’est modifié.</p>`;
  if (!TU.loaded) return `${head}<p class="muted" role="status">Lecture des équipes…</p>`;
  return `${head}<ul class="team-cards" id="team-cards">${teamCards().map(({ t, html }) => `<li class="panel team-card" data-team="${esc(t.id)}">
    <h3>${esc(teamName(t))}${t.id === TEAM ? ' <span class="chip">Affichée</span>' : ''}</h3><dl class="team-figs">${html}</dl>
    ${t.id === TEAM ? '' : `<p><button class="btn small" data-act="team-go" data-team="${esc(t.id)}" data-home="1" aria-label="Ouvrir l’équipe ${esc(teamName(t))}">Ouvrir</button></p>`}</li>`).join('')}</ul>`;
}
