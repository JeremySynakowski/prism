/* Prism — Tiroir de détail d’un ticket. */
'use strict';

/* ------------------------- Tiroir de détail ------------------------- */
// Le tiroir montre un ticket, la liste des changements (CHANGES), la santé du backlog (HEALTH,
// sante.js) ou le prochain sprint (SPRINT, sprint.js) ; un ticket ouvert depuis une de ces listes garde un lien de retour (drawerFrom)
const CHANGES = '#changes';
let drawerFrom = null;
function openDrawer(k) { drawerFrom = drawerKey === CHANGES ? 'changes' : drawerKey === HEALTH ? 'health' : drawerKey === SPRINT ? 'sprint' : drawerKey ? drawerFrom : null; drawerKey = k; renderDrawer(); }
function openChanges() { drawerKey = CHANGES; drawerFrom = null; renderDrawer(); }
function closeDrawer() { drawerKey = null; drawerFrom = null; $('#drawer-root').innerHTML = ''; render(); }
function renderChanges() {
  $('#drawer-root').innerHTML = `
  <div class="drawer-back" data-act="close-drawer"></div>
  <aside class="drawer" id="changes" role="dialog" aria-label="Changements depuis la lecture précédente">
    <header><h3>Changements depuis la lecture précédente</h3><button class="btn small" data-act="close-drawer">Fermer</button></header>
    <div class="body">${changesHTML()}</div>
  </aside>`;
}
function renderDrawer() {
  if (drawerKey === CHANGES) return renderChanges();
  if (drawerKey === HEALTH) return renderHealth();
  if (drawerKey === SPRINT) return renderSprint();
  if (drawerKey === QREJ) return renderQrej();
  const i = iss(drawerKey);
  if (!i) { $('#drawer-root').innerHTML = ''; return; }
  const l = LV(i.key), d = itemDates(i), p = progress(i.key), par = i.parent && iss(i.parent);
  const docs = S.docs.filter(x => x.key === i.key);
  const jEdges = edgesAll().filter(e => e.src === 'jira' && (e.from === i.key || e.to === i.key));
  const deps = l.deps || [];
  const kids = (children()[i.key] || []);
  const cands = roadmapIssues().filter(x => x.key !== i.key && !deps.includes(x.key));
  const url = jiraUrl(i.key);
  $('#drawer-root').innerHTML = `
  <div class="drawer-back" data-act="close-drawer"></div>
  <aside class="drawer" role="dialog" aria-label="Détail du ticket">
    <header>${drawerFrom === 'changes' ? `<button class="btn small" data-act="changes">${ico('left')} Changements</button>` : drawerFrom === 'health' ? `<button class="btn small" data-act="health">${ico('left')} Santé</button>` : drawerFrom === 'sprint' ? `<button class="btn small" data-act="sprint">${ico('left')} Prochain sprint</button>` : ''}${typeBadge(i)}<h3><span class="key">${esc(i.key)}</span> · ${esc(i.summary)}</h3><button class="btn small" data-act="close-drawer">Fermer</button></header>
    <div class="body">
      <h4>Dans Jira (lecture seule)</h4>
      <dl class="kv">
        <dt>Statut</dt><dd>${stBadge(i)}</dd>
        ${par ? `<dt>Parent</dt><dd><button class="link" data-act="open" data-key="${esc(par.key)}">${esc(par.key)} · ${esc(par.summary)}</button></dd>` : i.parent ? `<dt>Parent</dt><dd>${esc(i.parent)}</dd>` : ''}
        ${kids.length ? `<dt>Enfants</dt><dd>${plural(kids.length, 'ticket')}</dd>` : ''}
        ${p ? `<dt>Avancement</dt><dd>${p.done}/${p.total} stories terminées (${p.pct} %)<div class="prog" style="margin-top:4px"><i style="width:${p.pct}%"></i></div></dd>` : ''}
        ${(i.fixVersions || []).length ? `<dt>Versions</dt><dd>${i.fixVersions.map(v => esc(v.name) + (v.date ? ` <span class="muted">(${frDate(v.date)})</span>` : '')).join(', ')}</dd>` : ''}
        ${i.team ? `<dt>Équipe</dt><dd>${esc(i.team)}</dd>` : ''}
        ${(i.components || []).length ? `<dt>Composants</dt><dd>${esc(i.components.join(', '))}</dd>` : ''}
        ${(i.labels || []).length ? `<dt>Labels</dt><dd>${esc(i.labels.join(', '))}</dd>` : ''}
        ${(i.sprints || []).length && !isKanban() ? `<dt>Sprints</dt><dd>${i.sprints.map(s => esc(s.name) + (SPRINT_STATES[s.state] ? ` <span class="muted">(${SPRINT_STATES[s.state]})</span>` : '')).join(', ')}${carriedChip(i)}</dd>` : ''}
        ${i.sp !== null && i.sp !== undefined ? `<dt>Story points</dt><dd>${esc(i.sp)}</dd>` : ''}
        ${relDoneInfo(i) ? `<dt>Clôture Jira</dt><dd>${relDoneInfo(i)}</dd>` : ''}
        <dt>Échéance Jira</dt><dd>${i.due ? frDate(i.due) : '<span class="muted">pas d’échéance</span>'}</dd>
      </dl>
      ${url ? `<p><a href="${esc(url)}" target="_blank" rel="noopener">Ouvrir dans Jira ${ico('ext')}</a></p>` : ''}
      ${i.level >= 1 ? (() => { const an = analysesOf(i.key); return `<h4>Découpage INVEST</h4>${an ? `<p class="muted" style="margin:4px 0">Analyse du ${new Date(an.savedAt).toLocaleDateString('fr-FR')} : ${an.stories.length} US, dont ${plural(an.stories.filter(x => x.reviewStatus === 'accepted').length, 'acceptée')}.</p>` : ''}
        <button class="btn primary small" data-act="iv-cut" data-key="${esc(i.key)}">${ico('cut')} ${an ? 'Ouvrir le découpage' : 'Découper en User Stories'}</button>`; })() : ''}
      ${discOf(i.key).length ? `<h4>Discovery</h4>${discOf(i.key).map(f => `<p style="margin:4px 0"><button class="link" data-act="disc-open" data-id="${esc(f.id)}">Cadrage Discovery : ${esc(f.title || 'Sans titre')}</button> <span class="disc-st ${esc(f.status)}">${esc(discStatus(f.status))}</span></p>`).join('')}` : ''}

      <h4>Priorisation WSJF <span class="muted" style="font-weight:400">· ${esc(FAMS[famOf(i)])}</span></h4>
      <div class="wsjf-box">
        ${wsjfFieldsOf(i).map(([f, lb, a, ds]) => `<div title="${esc(lb + ' : ' + ds)}"><small class="muted">${f === 'rr' ? 'Risque / opp.' : lb}</small>${wsjfInput(i.key, f)}</div>`).join('')}
        <div class="res"><small class="muted">WSJF</small><b data-score="${esc(i.key)}">${scoreHTML(i.key)}</b></div>
      </div>

      <h4>Roadmap</h4>
      <div class="grid2">
        <div><label class="f">Début sur la roadmap</label><input type="date" class="f-input" data-ld="start" value="${esc(d.pt && d.ptAt === 'e' ? '' : d.s)}"></div>
        <div><label class="f">Fin sur la roadmap</label><input type="date" class="f-input" data-ld="end" value="${esc(d.pt && d.ptAt === 's' ? '' : d.e)}"></div>
      </div>
      <p class="muted" style="margin:4px 0">${d.ovr ? 'Dates ajustées dans l’outil. <button class="btn small" data-act="dates-reset">Revenir aux dates Jira</button>' : d.est ? 'Dates estimées : pas de dates dans Jira, position d’après sa release et la vélocité de la prévision.' : d.ns ? 'Travaux non démarrés : pas de date estimée tant qu’aucune story n’est en cours ou terminée.'
        : d.pt && d.ptAt === 'e' ? 'Fin : échéance Jira (ou date de version). Pas de début : saisissez-le ici, ou tirez le repère ' + ico('diamond') + ' vers la gauche sur la frise.'
        : d.rollup ? 'Dates d’après ses éléments enfants datés.' : d.e ? 'Fin : échéance Jira (ou date de version).' : 'Pas de dates : placez-la sur la frise ou saisissez ses dates ici.'}</p>
      ${relDrawerHTML(i)}
      <div class="grid2">
        <div><label class="f">Objectif / thème</label><input type="text" class="f-input" data-lf="objective" value="${esc(l.objective || '')}" placeholder="ex. Réduire le churn"></div>
        <div><label class="f">Colonne (vue Maintenant / Ensuite)</label><select class="f-input" data-lh="horizon"><option value="">À planifier</option>${S.settings.roadmap.columns.map((c, n) => `<option value="${n}" ${l.horizon === n ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
      </div>
      ${i.level <= 0 ? `<label class="f">Release (story map)</label><select class="f-input" data-lslice="1"${smDoneRel(i.key) ? ` disabled title="${esc('Release livrée : rattachement figé')}"` : ''}><option value="">À découper</option>${S.slices.map(s => `<option value="${esc(s.id)}" ${l.slice === s.id ? 'selected' : ''}${relClosed(s) && l.slice !== s.id ? ' disabled' : ''}>${esc(s.name + (relClosed(s) ? ' (livrée)' : ''))}</option>`).join('')}</select>
        ${smDoneRel(i.key) ? `<p class="muted" style="margin:4px 0">Dans ${esc(relById(smDoneRel(i.key)).name)}, release livrée : release figée (effacez sa date de livraison pour la rouvrir).</p>` : ''}` : ''}

      <h4>Dépendances</h4>
      ${jEdges.map(e => `<div class="attach"><span class="chip">Jira</span><span class="n">${e.from === i.key ? 'Bloque' : 'Bloqué par'} <b>${esc(e.from === i.key ? e.to : e.from)}</b> · ${esc((iss(e.from === i.key ? e.to : e.from) || {}).summary || '')}</span></div>`).join('')}
      ${deps.map(k2 => `<div class="attach"><span class="chip">Outil</span><span class="n">Dépend de <b>${esc(k2)}</b> · ${esc((iss(k2) || {}).summary || '')}</span><button class="btn small" data-act="dep-del" data-dep="${esc(k2)}">Retirer</button></div>`).join('')}
      ${!jEdges.length && !deps.length ? '<p class="muted">Aucune dépendance.</p>' : ''}
      ${cands.length ? `<div class="toolbar" style="margin-top:6px"><select id="dep-add" style="flex:1" aria-label="Ajouter une dépendance : dépend de…"><option value="">Ajouter : dépend de…</option>${cands.map(c => `<option value="${esc(c.key)}">${esc(c.key + ' · ' + short(c.summary, 60))}</option>`).join('')}</select><button class="btn small" data-act="dep-add">Ajouter</button></div>` : ''}

      <h4>Notes</h4>
      <textarea rows="4" data-lf="notes" aria-label="Notes personnelles (non envoyées à Jira)" placeholder="Notes personnelles (non envoyées à Jira)">${esc(l.notes || '')}</textarea>

      <h4>Documents</h4>
      ${docs.map(x => `<div class="attach"><span class="kind">${x.kind}</span><span class="n" title="${esc(x.name)}">${esc(x.name)}</span>${absentTag(x)}
        <button class="btn small" data-act="doc-preview" data-doc="${x.id}">Voir</button><button class="btn small" data-act="doc-unlink" data-doc="${x.id}">Retirer</button></div>`).join('') || '<p class="muted">Aucun document.</p>'}
      <button class="btn small" data-act="attach">+ Joindre des fichiers</button>
    </div>
  </aside>`;
}

/* ---- US rejetées par le contrôle qualité (consultation ; Découpage INVEST) ---- */
// Les US rejetées sont rangées dans l'analyse enregistrée (IV.cur.rejectedByQuality, 30 au plus). Le panneau les montre avec
// leurs motifs ; la correspondance avec les lettres INVEST est indicative. « Rétablir » ajoute l'US, à valider, au découpage.
const QREJ = '#qrej';
const QREJ_INVEST = [
  [/scénario|Lorsque|Alors|titre absent|vérifiable/i, 'T (Testable)'],
  [/recopie la User Story|User Story au lieu/i, 'N (Négociable)'],
  [/action absente|trop courte|troncature/i, 'E (Estimable)'],
  [/critère d.acceptation|scénario Gherkin/i, 'S (Small)'],
  [/comportement fonctionnel|consigne|règle documentaire|documentaire|pagination|numéro de section|question/i, 'V (Valuable)'],
];
const qrejLetters = issues => { const out = []; (issues || []).forEach(m => QREJ_INVEST.forEach(([re, l]) => { if (re.test(m) && !out.includes(l)) out.push(l); })); return out; };
const qrejList = () => (IV.cur && Array.isArray(IV.cur.rejectedByQuality)) ? IV.cur.rejectedByQuality : null;
function openQrej() { if (!IV.cur || IV.running) return; drawerKey = QREJ; drawerFrom = null; renderDrawer(); }
// `actions` : boutons de l'article (par défaut « Rétablir dans le découpage » du panneau)
function qrejStoryHTML(r, i, actions) {
  const sc = Array.isArray(r.scenarios) ? r.scenarios : [], iss = Array.isArray(r.qualityIssues) ? r.qualityIssues : [], letters = qrejLetters(iss);
  return `<article class="qrej-item"><h4><span class="key">${esc(r.id || 'US')}</span> · ${esc(r.title || '')}</h4>
    <p>${esc(r.story || '')}</p>
    ${Number.isInteger(r.coverFor) && r.coverFor > 0 ? `<p class="muted">Proposée pour l’exigence E${r.coverFor} de la Feature.</p>` : ''}
    <details><summary>${sc.length ? plural(sc.length, 'scénario') : 'Aucun scénario'}</summary>${sc.map(s => `<div class="qrej-sc"><b>${esc(s.title || '(sans titre)')}</b><ul>${(s.given || []).map(t => `<li>Étant donné que ${esc(t)}</li>`).join('')}${(s.when || []).map(t => `<li>Lorsque ${esc(t)}</li>`).join('')}${(s.then || []).map(t => `<li>Alors ${esc(t)}</li>`).join('')}</ul></div>`).join('')}</details>
    <div class="qrej-why"><b>Motifs du rejet</b><ul>${iss.map(m => `<li>${esc(m)}</li>`).join('') || '<li>Cause non précisée</li>'}</ul>
      ${letters.length ? `<p class="muted" title="Correspondance approximative, donnée à titre indicatif">Lettres INVEST peut-être concernées (indicatif) : ${letters.map(esc).join(', ')}</p>` : ''}</div>
    ${ivLocked() ? '' : `<div class="toolbar" style="margin:8px 0 0">${actions || `<button class="btn small" data-act="qrej-restore" data-index="${i}" title="Ajoute cette US au découpage, à valider, avec la mention « rétablie malgré le contrôle qualité »">Rétablir dans le découpage</button>`}</div>`}</article>`;
}
function qrejHTML() {
  const list = qrejList();
  if (!list) return `<p class="muted">Non conservé pour cette analyse (relancez-la).</p>`;
  if (!list.length) return `<p class="muted">Aucune US rejetée à examiner pour cette analyse.</p>`;
  return `<p class="muted">Le contrôle qualité a écarté ${plural(list.length, 'US', 'US')}. Rien n’est envoyé à Jira.</p>${list.map((r, i) => qrejStoryHTML(r, i)).join('')}`;
}
function renderQrej() {
  $('#drawer-root').innerHTML = `
  <div class="drawer-back" data-act="close-drawer"></div>
  <aside class="drawer" id="qrej" role="dialog" aria-label="US rejetées par le contrôle qualité">
    <header><h3>US rejetées par le contrôle qualité</h3><button class="btn small" data-act="close-drawer">Fermer</button></header>
    <div class="body">${qrejHTML()}</div>
  </aside>`;
}
// US du découpage tirée d'une US rejetée par le contrôle qualité (à valider, marquée « rétablie malgré le contrôle qualité »)
function qrejToStory(r) {
  const m =String(r.story || '').match(/^En tant qu(?:e\s+|['’]\s*)([^,]+),\s*je veux\s+(.+?),\s*afin (?:de\s+|d['’]\s*)(.+?)\.?$/i);
  const x = { id: '', title: r.title || '', story: r.story || '', role: m ? m[1].trim() : 'utilisateur', want: m ? m[2].trim() : String(r.story || ''), benefit: m ? m[3].trim() : '',
    context: '', businessValue: '', notes: '', sourceEvidence: [], scenarios: (r.scenarios || []).map(s => ({ title: s.title || '', given: s.given || [], when: s.when || [], then: s.then || [] })),
    quality: IV.cur.result && IV.cur.result.aiUsed ? 'Générée par IA' : '', reviewStatus: 'pending', restoredDespiteQuality: true };
  LIST_FIELDS.forEach(k => { x[k] = []; });
  return x;
}
function qrejRestore(i) {
  const list = qrejList(), r = list && list[i]; if (!r || !IV.cur || ivLocked()) return;
  const x = qrejToStory(r); if (Number.isInteger(r.coverFor) && r.coverFor > 0) x.covers = [r.coverFor];
  IV.cur.stories.push(x); list.splice(i, 1); renumberStories(); IV.filter = 'all'; IV.sel = IV.cur.stories.length - 1;
  saveAnalysis(); toast('US rétablie dans le découpage (à valider)', 'ok');
  if (list.length) { render(); renderDrawer(); } else closeDrawer();
}
