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
  sel.innerHTML = live.map(t => `<option value="${esc(t.id)}"${t.id === TEAM ? ' selected' : ''}>${esc(teamName(t))}</option>`).join('');
  sel.title = `Équipe affichée : ${teamName(teamById(TEAM))}`;
  topH();
}
document.addEventListener('change', e => { if (e.target && e.target.id === 'team-sel') teamGo(e.target.value); });

/* ------------------------------ Actions ------------------------------ */
// Ouvrir une autre équipe : état enregistré, puis page rechargée sur cette équipe
async function teamGo(id) {
  if (id === TEAM || !teamById(id)) return;
  clearTimeout(saveTimer); saveTimer = null;
  try { await persist(); } catch (e) { teamPaint(); return toast('Erreur de sauvegarde : ' + e.message, 'err'); }
  try { localStorage.setItem(TEAM_CUR, id); } catch {}
  location.reload();
}
// Nouvelle équipe : espace vide (même site Jira et même adresse que l'équipe affichée), puis ouverte
function teamAddModal() {
  if (teamsLive().length >= TEAM_MAX) return toast(`${TEAM_MAX} équipes au plus`, 'err');
  const cur = teamById(TEAM), first = teamsLive().length === 1 && !cur.name;
  const m = modal('Ajouter une équipe', `<p class="sub">La nouvelle équipe a son propre espace : périmètre Jira, backlog, roadmap, releases, Discovery, séances, liste « À faire » et réglages. Rien n’est partagé avec les autres équipes.</p>
    <label class="f" for="team-new-name">Nom de la nouvelle équipe</label><input type="text" class="f-input" id="team-new-name" maxlength="${TEAM_NAME_MAX}">
    ${first ? `<label class="f" for="team-cur-name" style="margin-top:10px">Nom de l’équipe actuelle</label><input type="text" class="f-input" id="team-cur-name" maxlength="${TEAM_NAME_MAX}" value="${esc(J().project || '')}" placeholder="Mon équipe">` : ''}
    <p class="muted">Prism ouvre la nouvelle équipe : indiquez ensuite son projet Jira (onglet Jira). Le site et la connexion Jira restent les mêmes.</p>`, [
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
// Données d'une équipe effacées de ce poste : état, documents, état en attente et version synchronisée connue
async function teamPurge(id) {
  const main = await DB.get('state', teamKey('main', id));
  for (const d of (main && Array.isArray(main.docs) ? main.docs : [])) if (d && d.id) await DB.del('files', d.id);
  await DB.del('state', teamKey('main', id)); await DB.del('state', teamKey('jira', id));
  try { localStorage.removeItem(teamKey(PENDING_KEY, id)); localStorage.removeItem(teamKey(PC_BASE, id)); } catch {}
}
// Suppression d'une équipe (pas celle affichée), après confirmation, avec la sauvegarde proposée avant
function teamDeleteModal(id) {
  const t = teamById(id); if (!t) return;
  if (id === TEAM) return toast('Ouvrez une autre équipe avant de supprimer celle-ci', 'err');
  modal('Supprimer une équipe', `<p>Supprimer l’équipe <b>${esc(teamName(t))}</b> et toutes ses données (notes, roadmap, releases, fiches Discovery, entretiens, séances, liste « À faire », documents, réglages) ?</p>
    <p>Jira n’est pas concerné. Cette action est définitive${pcOn() ? ' et s’applique aussi à vos autres postes' : ''} : exportez d’abord sa sauvegarde si vous voulez la garder.</p>`, [
    { label: 'Annuler' },
    { label: 'Exporter sa sauvegarde', act: async () => { await exportBackup(id); return false; } },
    { label: 'Supprimer l’équipe', cls: 'danger', act: async () => {
      await teamPurge(id);
      t.deleted = t.at = Date.now();
      await teamsSave(); pcSoon(); teamPaint(); render();
      toast(`Équipe « ${teamName(t)} » supprimée`, 'ok');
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
  </section>`;
}
