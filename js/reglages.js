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
    <h2>Données</h2>
    <p class="sub">Vos notes WSJF, dates, jalons, tranches et documents sont enregistrés dans le navigateur de ce poste (http://localhost:47815). Les tickets sont relus depuis Jira à chaque synchronisation.</p>
    <div class="toolbar">
      <button class="btn" data-act="backup">Télécharger une sauvegarde</button>
      <button class="btn" data-act="restore">Restaurer une sauvegarde</button>
      <button class="btn danger" data-act="wipe">Effacer toutes les données</button>
    </div>
    <p class="muted">${S.order.length} ticket(s) Jira · ${Object.keys(S.local).length} ticket(s) annoté(s) · ${S.milestones.length} jalon(s) · ${S.docs.length} document(s)</p>
  </section>`;
}
