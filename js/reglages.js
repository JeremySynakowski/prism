/* Prism — Onglet Réglages. */
'use strict';

/* ----------------------------- Réglages ----------------------------- */
function viewSettings() {
  const s = S.settings;
  return `
  <section class="panel">
    <h2>Réglages</h2>
    <div class="grid3">
      <div><h3>Cadence des PI (échelle « PI » de la roadmap)</h3>
        <label class="f">Début d’un PI de référence</label><input type="date" class="f-input" data-pi="start" value="${esc(s.pi.start)}">
        <div class="grid2"><div><label class="f">Durée (semaines)</label><input type="number" min="1" max="26" class="f-input" data-pi="weeks" value="${esc(s.pi.weeks)}"></div>
        <div><label class="f">Numéro de ce PI</label><input type="number" min="0" class="f-input" data-pi="first" value="${esc(s.pi.first)}"></div></div></div>
      <div><label class="f">Colonnes de la vue « Maintenant / Ensuite / Plus tard » (une par ligne)</label>
        <textarea rows="6" data-set="columns">${esc(s.roadmap.columns.join('\n'))}</textarea></div>
      <div><h3>Tranches de la story map</h3><p class="muted">${S.slices.map(x => esc(x.name)).join(' · ') || 'Aucune'}</p><button class="btn" data-act="sm-slices">Gérer les tranches</button></div>
    </div>
  </section>
  <section class="panel">
    <h2>Synchronisation avec Jira</h2>
    <p class="sub">Prism relit le backlog Jira tout seul, avec la connexion de l’onglet Jira. Il attend que vous ayez fini une saisie, une fenêtre ou un glisser-déposer, et rattrape la lecture quand vous revenez sur son onglet.</p>
    <div class="grid3"><div><label class="f">Rafraîchissement automatique</label>
      <select class="f-input" data-syncevery="1">${SYNC_EVERY.map(([v, l]) => `<option value="${v}" ${s.sync.every === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
    <label class="chk" style="margin-top:10px"><input type="checkbox" data-jopt="autoSync" ${s.jira.autoSync ? 'checked' : ''}> Lire le backlog à l’ouverture de Prism (token mémorisé sur ce poste)</label>
  </section>
  <section class="panel">
    <h2>Santé du backlog</h2>
    <p class="sub">Règles appliquées aux tickets lus dans Jira : la pastille ⚕︎ du bandeau compte les tickets à corriger, détaillés en cliquant dessus. Décochez les règles qui ne vous concernent pas.</p>
    <div class="grid3">${HEALTH_RULES.map(r => `<label class="chk" title="${esc(r.hint)}"><input type="checkbox" data-hrule="${r.id}" ${healthOff().includes(r.id) ? '' : 'checked'}> ${esc(r.label)}</label>`).join('')}</div>
    <div class="grid3"><div><label class="f">Ticket ancien : ouvert depuis plus de (jours)</label>
      <input type="number" min="1" class="f-input" data-hdays="1" value="${esc(s.health.oldDays)}"></div>
      <div><label class="f">Ticket reporté : encore ouvert après (sprints terminés)</label>
      <input type="number" min="1" class="f-input" data-hsprints="1" value="${esc(minSprints())}"></div></div>
  </section>
  ${fcSettingsHTML()}
  ${viewPostes()}
  <section class="panel">
    <h2>Données</h2>
    <p class="sub">Vos notes WSJF, dates, jalons, tranches, fiches Discovery et documents sont enregistrés automatiquement dans le navigateur de ce poste (http://localhost:47815) : rien à faire pour enregistrer. Exportez une sauvegarde pour en garder une copie ou les reprendre sur un autre poste. Les tickets sont relus depuis Jira à chaque synchronisation.</p>
    <div class="toolbar">
      <button class="btn" data-act="backup" title="Fichier JSON de toutes vos données, à garder ou à restaurer sur un autre poste">Exporter une sauvegarde</button>
      <button class="btn" data-act="restore">Restaurer une sauvegarde</button>
      <button class="btn danger" data-act="wipe">Effacer toutes les données</button>
    </div>
    <p class="muted">${S.order.length} ticket(s) Jira · ${Object.keys(S.local).length} ticket(s) annoté(s) · ${S.milestones.length} jalon(s) · ${S.discovery.length} fiche(s) Discovery · ${S.interviews.length} entretien(s) · ${S.docs.length} document(s)</p>
  </section>`;
}
