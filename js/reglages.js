/* Prism — Page Configuration (engrenage du bandeau) : sections Jira (jira.js) et réglages. */
'use strict';

/* ----------------------------- Réglages ----------------------------- */
/* ---- Aide « Comment ça marche ? » de la page Configuration (fenêtre à sommaire helpModal, discovery.js ; cfgHelp), contenu statique ---- */
const CFG_HELP_BTN = '<button class="btn small disc-help-btn" data-act="cfg-help" title="Se connecter à Jira, ce que Prism y écrit, ce que règle chaque section, où vont vos données">Comment ça marche ?</button>';
const SET_HELP = () => [
  ['save', 'Enregistrement', `<p>Tout réglage est enregistré dès que vous le modifiez, dans le navigateur de ce poste : pas de bouton « Enregistrer ».</p>`],
  ['sections', 'Les réglages de l’équipe', `<dl class="disc-help-dl"><dt>Roadmap et story map</dt><dd>Cadence des PI (échelle « PI »), colonnes de la vue « Maintenant / Ensuite / Plus tard », releases.</dd>
    <dt>Santé du backlog</dt><dd>Les règles comptées par la pastille de santé du bandeau ; décochez celles qui ne vous concernent pas.</dd>
    <dt>Pilotage</dt><dd>La fenêtre des mesures de flux, les noms des types « Bug » et le statut de départ du cycle time.</dd>
    ${isKanban() ? '<dt>Équipe Kanban</dt><dd>La durée des périodes de revue, leur premier jour et la limite de travail en cours ; la prévision de release suit le débit lu dans Jira.</dd>' : '<dt>Prévision de release</dt><dd>La vélocité utilisée : historique des sprints Jira, ou la vôtre.</dd>'}
</dl>`],
  ['poste', 'Ce poste', `<dl class="disc-help-dl"><dt>Équipes</dt><dd>Un espace complet par équipe : périmètre Jira, backlog, roadmap, releases, Discovery, séances, liste « À faire » et réglages ; la liste du bandeau change d’équipe.</dd>
    <dt>Synchronisation entre postes</dt><dd>Vos données recopiées dans un dossier OneDrive, pour travailler sur plusieurs postes.</dd></dl>`],
  ['data', 'Vos données', `<p>« Exporter une sauvegarde » crée un fichier .json de toutes vos données, documents compris ; « Restaurer une sauvegarde » le recharge, y compris sur un autre poste.</p>
    <p>Le token Jira et la clé IA ne sont jamais dans une sauvegarde.</p>
    <p class="disc-help-tip">« Effacer toutes les données » demande une confirmation et ne touche pas à Jira.</p>`],
];
// Une seule aide pour la page : rubriques Jira (jira.js : JIRA_HELP) puis réglages
function cfgHelp() { helpModal('cfg-help', 'Configuration : comment ça marche', [...JIRA_HELP(), ...SET_HELP()], null, [{ label: 'Fermer' }]); }

/* ---- Page Configuration (#250) : ouverte par l'engrenage du bandeau, un menu latéral, une section affichée à la fois ----
   Sections Jira (jira.js : jiraBody) puis réglages (settingsBody). Le menu latéral est construit à partir des sections
   de la page (une seule source) : chaque <section class="panel"> suivie de son <h2> reçoit un id (l'existant est gardé),
   un groupe (Jira, Équipe, Ce poste) et, sauf la section ouverte, l'attribut hidden ; son titre devient focalisable. */
const CFG = { sec: '' };   // section ouverte (propre à la session, non enregistrée)
const CFG_HOME = { jira: 'jira-cnx', settings: 'set-roadmap-et-story-map' };   // anciens onglets : section d'arrivée
const SET_KEEP = ['team-panel', 'pc-panel', 'set-donnees'];   // groupe « Ce poste »
const cfgGroup = id => id.startsWith('jira-') ? 'jira' : SET_KEEP.includes(id) ? 'poste' : 'team';
const setSlug = t => 'set-' + t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// Ouvre la page Configuration sur une section (id), ou sur la dernière consultée
function cfgOpen(sec) { if (sec) CFG.sec = sec; go('config'); }
function setAnchors(html, cur) {
  const secs = [];
  html = html.replace(/<section class="panel"( id="([^"]+)")?>(\s*)<h2>([^<]+)<\/h2>/g, (m, _a, id, sp, title) => {
    id = id || setSlug(title);
    secs.push({ id, title, grp: cfgGroup(id) });
    return `<section class="panel set-sec" id="${id}" aria-labelledby="${id}-h"${id === cur ? '' : ' hidden'}>${sp}<h2 id="${id}-h" tabindex="-1">${title}</h2>`;
  });
  return { html, secs };
}
// Sections de la page, sans l'afficher (menu latéral, recherche globale)
const cfgSections = () => setAnchors(jiraBody() + settingsBody()).secs;
const cfgGroups = () => [['jira', 'Jira'], ['team', teamsLive().length > 1 ? `Équipe « ${teamName(teamById(TEAM))} »` : 'Équipe'], ['poste', 'Ce poste']];
function viewConfig() {
  let secs = cfgSections();
  if (!secs.some(x => x.id === CFG.sec)) CFG.sec = secs[0].id;
  const body = setAnchors(jiraBody() + settingsBody(), CFG.sec);
  secs = body.secs;
  return `${pageHead({ title: 'Configuration', help: CFG_HELP_BTN,
    sub: 'Connexion à Jira, réglages de l’équipe et de ce poste, enregistrés dès que vous les modifiez. Au quotidien, relisez Jira avec « Synchroniser », à droite de l’engrenage.' })}
  ${HAS_PROXY ? '' : `<div class="warnbox"><b>Connexion Jira indisponible.</b> Prism a été ouvert directement. Fermez cet onglet et lancez <b>Lancer-Prism.cmd</b>.</div>`}
  <div class="cfg">${cfgNavHTML(secs, teamsLive().length)}<div class="cfg-main">${body.html}</div></div>`;
}
function cfgNavHTML(secs, nTeams) {
  const link = x => `<li><a href="#${x.id}" data-act="cfg-go" data-to="${x.id}"${x.id === CFG.sec ? ' aria-current="true"' : ''}>${x.id === 'team-panel' && nTeams < 2 ? 'Équipes : ajouter une équipe' : x.title}</a></li>`;
  return `<nav class="cfg-nav" id="cfg-nav" aria-label="Sections de la configuration">${cfgGroups().map(([g, name]) => {
    const list = secs.filter(x => x.grp === g);
    return list.length ? `<div class="cfg-grp"><span class="cfg-grp-lbl" id="cfg-grp-${g}">${esc(name)}</span><ul aria-labelledby="cfg-grp-${g}">${list.map(link).join('')}</ul></div>` : '';
  }).join('')}</nav>`;
}
// Lien du menu latéral : la section s'affiche (sans redessiner la page), le focus va sur son titre
function cfgGo(a) {
  const id = a.dataset.to, sec = document.getElementById(id); if (!sec) return;
  CFG.sec = id;
  $$('.cfg-main > .set-sec').forEach(x => { x.hidden = x.id !== id; });
  $$('#cfg-nav a[data-to]').forEach(x => { if (x.dataset.to === id) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); });
  window.scrollTo(0, 0);
  const h = document.getElementById(id + '-h'); if (h) h.focus({ preventScroll: true });
}
function settingsBody() {
  const s = S.settings;
  return `
  <section class="panel">
    <h2>Roadmap et story map</h2>
    <p class="sub">Cadence des PI, colonnes de la vue « Maintenant / Ensuite / Plus tard » et releases de la story map.</p>
    <div class="grid3">
      <div><h3>Cadence des PI (échelle « PI » de la roadmap)</h3>
        <label class="f">Début d’un PI de référence</label><input type="date" class="f-input" data-pi="start" value="${esc(s.pi.start)}">
        <div class="grid2"><div><label class="f">Durée (semaines)</label><input type="number" min="1" max="26" class="f-input" data-pi="weeks" value="${esc(s.pi.weeks)}"></div>
        <div><label class="f">Numéro de ce PI</label><input type="number" min="0" class="f-input" data-pi="first" value="${esc(s.pi.first)}"></div></div></div>
      <div><label class="f">Colonnes de la vue « Maintenant / Ensuite / Plus tard » (une par ligne)</label>
        <textarea rows="6" data-set="columns">${esc(s.roadmap.columns.join('\n'))}</textarea></div>
      <div><h3>Releases de la story map</h3><p class="muted">${S.slices.map(x => esc(x.name)).join(' · ') || 'Aucune'}</p><button class="btn" data-act="sm-slices">Gérer les releases</button></div>
    </div>
  </section>
  <section class="panel">
    <h2>Santé du backlog</h2>
    <p class="sub">Règles appliquées aux tickets lus dans Jira : la pastille de santé du bandeau compte les tickets à corriger, détaillés en cliquant dessus. Décochez les règles qui ne vous concernent pas.</p>
    <div class="grid3">${healthRules().map(r => `<label class="chk" title="${esc(r.hint)}"><input type="checkbox" data-hrule="${r.id}" ${healthOff().includes(r.id) ? '' : 'checked'}> ${esc(r.label)}</label>`).join('')}</div>
    <div class="grid3"><div><label class="f">Ticket ancien : ouvert depuis plus de (jours)</label>
      <input type="number" min="1" class="f-input" data-hdays="1" value="${esc(s.health.oldDays)}"></div>
      ${isKanban() ? '' : `<div><label class="f">Ticket reporté : encore ouvert après (sprints terminés)</label>
      <input type="number" min="1" class="f-input" data-hsprints="1" value="${esc(minSprints())}"></div>`}</div>
  </section>
  <section class="panel" id="prep-settings">
    <h2>Préparation du backlog</h2>
    <p class="sub">Réglages de l’onglet Préparation (menu Backlog).</p>
    <div class="grid3"><div><label class="f" for="prep-max">Ticket trop gros : au-dessus de (story points)</label>
      <input type="number" min="1" step="1" class="f-input" id="prep-max" data-prep="maxSp" value="${esc(s.prep.maxSp)}"></div>
      <div><label class="f" for="prep-min">Autonomie minimale du backlog (${isKanban() ? 'semaines' : 'sprints'} de travail prêt)</label>
      <input type="number" min="0" step="0.5" class="f-input" id="prep-min" data-prep="minAutonomy" value="${esc(s.prep.minAutonomy)}"></div></div>
  </section>
  ${pilotSettingsHTML()}
  ${isKanban() ? kbSettingsHTML() : fcSettingsHTML()}
  ${teamsPanelHTML()}
  ${viewPostes()}
  <section class="panel">
    <h2>Données</h2>
    <p class="sub">Vos notes WSJF, dates, jalons, releases, fiches Discovery et documents sont enregistrés automatiquement dans le navigateur de ce poste (http://localhost:47815) : rien à faire pour enregistrer. Exportez une sauvegarde pour en garder une copie ou les reprendre sur un autre poste. Les tickets sont relus depuis Jira à chaque synchronisation.</p>
    ${storeInfoHTML()}
    <div class="toolbar">
      <button class="btn" data-act="backup" title="Fichier JSON de toutes vos données, à garder ou à restaurer sur un autre poste">Exporter une sauvegarde</button>
      <button class="btn" data-act="restore">Restaurer une sauvegarde</button>
      <button class="btn danger" data-act="wipe">Effacer toutes les données</button>
    </div>
    <p class="muted">${plural(S.order.length, 'ticket')} Jira · ${plural(Object.keys(S.local).length, 'ticket')} annoté${sx(Object.keys(S.local).length)} · ${plural(S.milestones.length, 'jalon')} · ${plural(S.discovery.length, 'fiche')} Discovery · ${plural(S.interviews.length, 'entretien')} · ${plural(S.docs.length, 'document')}</p>
  </section>`;
}
// Dernière sauvegarde exportée depuis ce poste et stockage persistant ou non (stockage.js : backupAt, STORE)
function storeInfoHTML() {
  const at = backupAt(), mo = STORE.usage ? ` · ${(STORE.usage / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo utilisés dans ce navigateur` : '';
  const kept = STORE.persisted === true ? 'Stockage persistant : le navigateur n’effacera pas vos données de lui-même.'
    : STORE.persisted === false ? `Stockage non persistant : le navigateur peut effacer vos données s’il manque d’espace disque. ${pcOn() ? 'La synchronisation entre postes en garde une copie.' : 'Activez la synchronisation entre postes ou exportez régulièrement une sauvegarde.'}` : '';
  return `<ul class="muted" id="store-info"><li>Dernière sauvegarde exportée depuis ce poste : ${at ? 'le ' + esc(frDate(at)) : 'aucune pour l’instant'}${mo}</li>${kept ? `<li>${esc(kept)}</li>` : ''}</ul>`;
}
