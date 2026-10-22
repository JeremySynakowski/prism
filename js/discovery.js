/* Prism — Onglet Discovery : fiches de cadrage d’une opportunité, avant Jira. */
'use strict';

/* =====================================================================
   Fiches de cadrage (S.discovery) : problème, persona, job à accomplir,
   résultat visé, solution, comportements attendus, hors périmètre, critères de succès, statut.
   Rien n'est écrit dans Jira : la Feature se crée à la main (« Copier pour Jira »).
   ===================================================================== */
const DISC_STATUS = [['explore', 'À explorer'], ['test', 'En test'], ['valid', 'Validée'], ['drop', 'Abandonnée']];
const DISC_TEXT = [
  ['problem', 'Énoncé du problème', 'Quel problème rencontrent les utilisateurs ? Qu’observez-vous aujourd’hui ?'],
  ['persona', 'Persona', 'Pour qui ? ex. Client particulier, achat ponctuel'],
  ['outcome', 'Résultat visé', 'Quel changement mesurable attendez-vous ?'],
  ['solution', 'Solution retenue', 'La piste choisie pour répondre au problème'],
  ['outOfScope', 'Hors périmètre (un point par ligne)', 'Ce que cette opportunité ne traite pas'],
  ['success', 'Critères de succès (un par ligne)', 'Définis à l’avance : ex. Taux d’abandon < 20 %'],
  // Capacités de la solution, formulées avec un acteur et une action : c'est ce que le découpage INVEST
  // (y compris le moteur local, sans IA) transforme en User Stories
  ['behaviors', 'Comportements attendus (un par ligne)', 'Ce que l’utilisateur pourra faire, ex. :\nLe client doit pouvoir choisir le nombre d’échéances\nLe système doit afficher l’échéancier avant la validation'],
];
const DISC = { sel: null, cut: null };   // fiche affichée ; fiche envoyée au découpage INVEST
const discStatus = v => (DISC_STATUS.find(s => s[0] === v) || DISC_STATUS[0])[1];
const discCur = () => S.discovery.find(f => f.id === DISC.sel) || S.discovery[0] || null;
const discOf = k => S.discovery.filter(f => k && f.jiraKey === k);
const discLines = s => String(s || '').split(/\r?\n/).map(x => x.trim().replace(/^[-•*]\s*/, '')).filter(Boolean);

function discNew() {
  const f = { id: uid(), title: '', problem: '', persona: '', job: { when: '', want: '', so: '' }, outcome: '', solution: '', behaviors: '', outOfScope: '', success: '',
    status: 'explore', jiraKey: '', analysisKey: '', created: Date.now(), updated: Date.now() };
  S.discovery.unshift(f); DISC.sel = f.id; save(); render();
  const t = $('[data-disc="title"]'); if (t) t.focus();
}
// « Quand…, je veux…, afin de… » : les mots déjà tapés par l'utilisateur ne sont pas doublés
function discJob(j) {
  const w = String(j.when || '').trim().replace(/^quand\s+/i, ''), v = String(j.want || '').trim().replace(/^je veux\s+/i, ''), a = String(j.so || '').trim().replace(/^afin (de |d[’'])\s*/i, '');
  const parts = [w && 'Quand ' + w, v && 'je veux ' + v, a && (/^[aeiouyéèêàâîôûh]/i.test(a) ? 'afin d’' : 'afin de ') + a].filter(Boolean);
  if (!parts.length) return '';
  const s = parts.join(', ').replace(/[\s.]+$/, '');
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}
// Sections de la description de Feature : [titre, texte] ou [titre, liste]
function discSections(f) {
  return [['Problème', f.problem], ['Persona', f.persona], ['Job à accomplir', discJob(f.job || {})], ['Résultat visé', f.outcome], ['Solution retenue', f.solution],
    ['Comportements attendus', discLines(f.behaviors)], ['Hors périmètre', discLines(f.outOfScope)], ['Critères de succès', discLines(f.success)]]
    .filter(([, v]) => Array.isArray(v) ? v.length : String(v || '').trim());
}
const discText = f => discSections(f).map(([t, v]) => `${t}\n${Array.isArray(v) ? v.map(x => '- ' + x).join('\n') : String(v).trim()}`).join('\n\n');
const discHtml = f => discSections(f).map(([t, v]) => `<h3>${esc(t)}</h3>${Array.isArray(v) ? `<ul>${v.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${esc(String(v).trim()).replace(/\n/g, '<br>')}</p>`}`).join('');
// Copie pour Jira : le titre de la fiche (résumé de la Feature) en première ligne, puis la description
const discTitle = f => String(f.title || '').trim();
const discCopyText = f => (discTitle(f) ? discTitle(f) + '\n\n' : '') + discText(f);
const discCopyHtml = f => (discTitle(f) ? `<h2>${esc(discTitle(f))}</h2>` : '') + discHtml(f);
const discHead = f => 'Feature : ' + (String(f.title || '').trim() || 'Sans titre');

function discCopy() {
  const f = discCur(); if (!f) return;
  if (!discSections(f).length) return toast('La fiche est vide : rien à copier', 'err');
  copyRich(discCopyHtml(f), discCopyText(f)).then(() => toast('Titre et description de Feature copiés : collez-les dans Jira', 'ok')).catch(() => toast('Copie impossible', 'err'));
}
// Envoie le texte de la fiche au découpage INVEST (description libre) ; retrouve le découpage déjà fait
function discCut() {
  const f = discCur(); if (!f) return;
  if (!discSections(f).length) return toast('Complétez la fiche avant de la découper', 'err');
  if (IV.running) { toast('Une analyse est déjà en cours dans le Découpage INVEST', 'err'); return go('invest'); }
  const text = discHead(f) + '\n\n' + discText(f), prev = f.analysisKey && analysesOf(f.analysisKey);
  DISC.cut = { id: f.id, head: discHead(f) };
  IV.input = text; IV.picked = {}; ivResetUi();
  IV.cur = prev ? Object.assign({}, prev, { stories: prev.stories.map(upgradeStory) }) : null;
  const when = prev ? new Date(prev.savedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
  IV.msg = { kind: 'info', text: !prev ? `Texte de la fiche « ${f.title || 'Sans titre'} » repris en description libre : complétez-le si besoin, puis lancez « Générer les User Stories ».`
    : prev.input === text ? `Découpage de la fiche « ${f.title || 'Sans titre'} » du ${when}.`
    : `La fiche a changé depuis son découpage du ${when} : le texte ci-dessus est à jour, relancez « Générer les User Stories » pour refaire le découpage.` };
  go('invest');
}
// Appelée par le découpage INVEST à la fin d'une analyse : relie l'analyse à la fiche qui l'a lancée.
// Renvoie la phrase à ajouter au message de fin d'analyse ('' si l'analyse ne vient pas d'une fiche).
function discLinkAnalysis(input, key) {
  const c = DISC.cut; if (!c || !String(input || '').startsWith(c.head)) return '';
  const f = S.discovery.find(x => x.id === c.id); if (!f) return '';
  f.analysisKey = key; save();
  const t = f.title || 'Sans titre', miss = discMissing(f);
  return miss.length ? `Découpage rattaché à la fiche « ${t} » ; reste à compléter : ${miss.join(', ')}.` : `Fiche « ${t} » : Discovery terminée.`;
}
function discOpen(id) { DISC.sel = id; drawerKey = null; drawerFrom = null; $('#drawer-root').innerHTML = ''; go('discovery'); }
async function discDelete() {
  const f = discCur(); if (!f) return;
  if (!await confirmBox(`Supprimer la fiche « ${f.title || 'Sans titre'} » ?\nLe découpage INVEST éventuel reste dans les analyses enregistrées.`)) return;
  S.discovery = S.discovery.filter(x => x !== f); DISC.sel = null; save(); render();
}
// Saisie : enregistrée pendant la frappe, sans redessiner l'onglet (le curseur reste en place)
function discInput(el) {
  const f = discCur(), k = el.dataset.disc; if (!f) return;
  if (['when', 'want', 'so'].includes(k)) { f.job = f.job || {}; f.job[k] = el.value; const j = $('#disc-job'); if (j) j.textContent = discJob(f.job) || '—'; }
  else f[k] = el.value;
  f.updated = Date.now(); saveSoon();
  if (k === 'title') { const t = $(`.disc-item[data-id="${CSS.escape(f.id)}"] .disc-t`); if (t) t.textContent = f.title || 'Sans titre'; }
}
function discChange(el) {
  const f = discCur(), k = el.dataset.disc; if (!f) return;
  if (k === 'jiraKey') {
    f.jiraKey = el.value.trim().toUpperCase(); el.value = f.jiraKey; save();
    const j = $('#disc-jira'); if (j) j.innerHTML = discJiraHTML(f);
    const pth = $('.disc-path-wrap'); if (pth) pth.outerHTML = discPathHTML(f);
    const ch = $(`.disc-item[data-id="${CSS.escape(f.id)}"] .chips`); if (ch) ch.innerHTML = discChipsHTML(f);
    return;
  }
  if (k === 'status') { f.status = el.value; save(); render(); return; }
  save();
}
function discJiraHTML(f) {
  if (!f.jiraKey) return '<span class="muted">Créez la Feature dans Jira (« Copier pour Jira »), puis saisissez sa clé : son détail affichera un lien vers cette fiche.</span>';
  const i = iss(f.jiraKey);
  return i ? `<button class="link" data-act="open" data-key="${esc(i.key)}">${typeBadge(i)} ${esc(i.key)} · ${esc(i.summary)}</button> ${stBadge(i)}`
    : `<span class="muted">${esc(f.jiraKey)} n’est pas dans le backlog synchronisé.</span>`;
}

/* ---- Export et import de fiches (fichier JSON à partager) ----
   Seuls les champs de la fiche voyagent : ni identifiant, ni lien vers un découpage de ce poste.
   À l'import, chaque fiche est ajoutée (jamais écrasée) et ses valeurs sont contrôlées. */
const DISC_FIELDS = ['title', 'problem', 'persona', 'outcome', 'solution', 'behaviors', 'outOfScope', 'success'];
const discSlug = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'fiche';
function discExport() {
  const f = discCur(); if (!f) return;
  const j = f.job || {};
  const out = { ...Object.fromEntries(DISC_FIELDS.map(k => [k, f[k] || ''])), job: { when: j.when || '', want: j.want || '', so: j.so || '' }, status: f.status || 'explore', jiraKey: f.jiraKey || '' };
  download(new Blob([JSON.stringify({ app: 'outil-po', type: 'fiche-cadrage', version: 1, exported: new Date().toISOString(), fiches: [out] }, null, 2)], { type: 'application/json' }),
    `fiche-cadrage-${discSlug(f.title)}.json`);
  toast('Fiche exportée', 'ok');
}
const discStr = v => typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 20000) : '';
function discClean(x) {
  const j = x.job && typeof x.job === 'object' ? x.job : {}, key = discStr(x.jiraKey).trim().toUpperCase();
  return { id: uid(), ...Object.fromEntries(DISC_FIELDS.map(k => [k, discStr(x[k])])), job: { when: discStr(j.when), want: discStr(j.want), so: discStr(j.so) },
    status: DISC_STATUS.some(s => s[0] === x.status) ? x.status : 'explore', jiraKey: /^[A-Z][A-Z0-9_]*-\d+$/.test(key) ? key : '',
    analysisKey: '', created: Date.now(), updated: Date.now() };
}
async function discImport(file) {
  const bad = 'Ce fichier n’est pas une fiche de cadrage exportée par Prism';
  let data; try { data = JSON.parse(await file.text()); } catch { return toast(bad, 'err'); }
  const list = data && data.app === 'outil-po' && data.type === 'fiche-cadrage' && Array.isArray(data.fiches) ? data.fiches.filter(x => x && typeof x === 'object') : [];
  if (!list.length) return toast(bad, 'err');
  const added = list.slice(0, 200).map(discClean);
  S.discovery.unshift(...added); DISC.sel = added[0].id; save(); render();
  toast(`${added.length} fiche(s) importée(s)`, 'ok');
}

/* ---- Parcours de la fiche : ① Cadrer → ② Valider → ③ Créer dans Jira → ④ Découper ---- */
const DISC_STEPS = [['Cadrer', 'Problème, persona, résultat visé'], ['Valider', 'Statut « Validée »'],
  ['Créer dans Jira', 'Copier-coller, puis saisir la clé'], ['Découper en User Stories', 'Découpage INVEST rattaché']];
// Le découpage compte dès que sa clé est sur la fiche, même si l'analyse a été purgée depuis (30 au plus)
const discFacts = f => [false, f.status === 'valid', !!f.jiraKey, !!f.analysisKey];
// Étape la plus avancée réellement faite (1 à 4), 0 sans fiche
function discStep(f) {
  if (!f) return 0;
  const k = discFacts(f).lastIndexOf(true);
  return k < 0 ? 1 : k + 1;
}
// Ce qui manque à une fiche découpée pour terminer sa Discovery (critère strict : Validée, clé Jira, découpage)
const discMissing = f => [f.status !== 'valid' && 'statut « Validée »', !f.jiraKey && 'clé Jira de la Feature'].filter(Boolean);
const discDone = f => !!(f && f.analysisKey) && !discMissing(f).length;
// État de chaque étape : done (faite), todo (sautée alors qu'une suivante est faite : à compléter, non bloquant),
// on (prochaine étape à faire), '' (à venir). ① Cadrer est faite dès qu'une étape suivante l'est.
function discStepStates(f) {
  if (!f) return ['', '', '', ''];
  const n = discStep(f), facts = discFacts(f);
  return facts.map((x, i) => i === 0 ? (n > 1 ? 'done' : 'on') : x ? 'done' : i + 1 < n ? 'todo' : n > 1 && i === n ? 'on' : '');
}
function discPathHTML(f) {
  const st = discStepStates(f), an = f && f.analysisKey && analysesOf(f.analysisKey), miss = f ? discMissing(f) : [];
  const end = !f || !f.analysisKey ? ''
    : discDone(f) ? `<p class="disc-end ok" id="disc-end">Discovery terminée${an ? ` : découpage du ${new Date(an.savedAt).toLocaleDateString('fr-FR')}, ${an.stories.length} US` : ''}.</p>`
    : `<p class="disc-end" id="disc-end">Découpage fait ; reste à compléter : ${esc(miss.join(', '))}.</p>`;
  return `<div class="disc-path-wrap"><ol class="disc-path">${DISC_STEPS.map(([t, d], i) => `<li class="${st[i]}"><b>${st[i] === 'done' ? '✓' : '①②③④'[i]}</b> ${esc(t)}<small>${esc(st[i] === 'todo' ? 'À compléter : ' + d.charAt(0).toLowerCase() + d.slice(1) : d)}</small></li>`).join('')}</ol>${end}</div>`;
}
const discChipsHTML = x => `<span class="disc-st ${esc(x.status)}">${esc(discStatus(x.status))}</span>${discDone(x) ? '<span class="disc-st done" title="Validée, Feature créée dans Jira et découpée en User Stories">Discovery terminée</span>' : ''}${x.jiraKey ? `<span class="chip">${esc(x.jiraKey)}</span>` : ''}`;

/* ---- Rendu de l'onglet ---- */
function viewDiscovery() {
  const f = discCur(); if (f) DISC.sel = f.id;
  const intro = `<p class="sub">Une fiche cadre une opportunité avant d’en faire un ticket : problème, persona, job à accomplir, résultat visé et critères de succès. Une fois l’opportunité validée, sa sortie est une Feature dans Jira, que vous créez vous-même par copier-coller, puis son découpage en User Stories. Les fiches restent dans ce navigateur (et dans les sauvegardes) ; rien n’est envoyé à Jira.</p>${discPathHTML(f)}`;
  if (!f) return `<section class="panel"><h2>Discovery</h2>${intro}<div class="empty">Aucune fiche de cadrage pour l’instant.<br><br><button class="btn primary" data-act="disc-new">+ Nouvelle fiche</button> <button class="btn" data-act="disc-import">Importer une fiche</button></div></section>`;
  const an = f.analysisKey && analysesOf(f.analysisKey), j = f.job || {};
  const txt = (k, label, ph) => `<label class="f" for="disc-${k}">${esc(label)}</label><textarea class="f-input" rows="3" id="disc-${k}" data-disc="${k}" placeholder="${esc(ph)}">${esc(f[k] || '')}</textarea>`;
  const jobIn = (k, label, ph) => `<div><label class="f" for="disc-${k}">${label}</label><input type="text" class="f-input" id="disc-${k}" data-disc="${k}" value="${esc(j[k] || '')}" placeholder="${esc(ph)}"></div>`;
  return `
  <section class="panel"><div class="toolbar" style="justify-content:space-between;margin-bottom:4px"><h2 style="margin:0">Discovery</h2><span class="grow"></span><button class="btn" data-act="disc-import" title="Ajouter une fiche exportée depuis Prism (fichier .json)">Importer une fiche</button><button class="btn primary" data-act="disc-new">+ Nouvelle fiche</button></div>${intro}</section>
  <div class="disc-grid">
    <section class="panel disc-list"><h3>Fiches <span class="muted">(${S.discovery.length})</span></h3>
      ${S.discovery.map(x => `<button class="disc-item ${x === f ? 'on' : ''}" data-act="disc-sel" data-id="${esc(x.id)}"><span class="disc-t">${esc(x.title || 'Sans titre')}</span>
        <span class="chips">${discChipsHTML(x)}</span></button>`).join('')}
    </section>
    <section class="panel disc-edit">
      <div class="grid2"><div><label class="f" for="disc-title">Titre de l’opportunité</label><input type="text" class="f-input" id="disc-title" data-disc="title" value="${esc(f.title)}" placeholder="ex. Paiement fractionné"></div>
        <div><label class="f" for="disc-status">Statut</label><select class="f-input" id="disc-status" data-disc="status">${DISC_STATUS.map(([v, l]) => `<option value="${v}" ${f.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
      ${txt(...DISC_TEXT[0])}${txt(...DISC_TEXT[1])}
      <h4>Job à accomplir</h4>
      <div class="grid3">${jobIn('when', 'Quand…', 'la situation')}${jobIn('want', 'je veux…', 'la motivation')}${jobIn('so', 'afin de…', 'le bénéfice attendu')}</div>
      <p class="muted" style="margin:6px 0 0" id="disc-job">${esc(discJob(j) || '—')}</p>
      ${txt(...DISC_TEXT[2])}${txt(...DISC_TEXT[3])}
      ${txt(...DISC_TEXT[6])}
      <p class="muted" style="margin:4px 0 0">Un comportement par ligne, avec un acteur et une action (« Le client doit pouvoir… », « Le système doit… ») : le découpage INVEST en fait des User Stories, même sans IA.</p>
      <div class="grid2"><div>${txt(...DISC_TEXT[4])}</div><div>${txt(...DISC_TEXT[5])}</div></div>
      <h4>Passage à la Delivery</h4>
      <p class="muted" style="margin:0 0 8px">Cette fiche deviendra une Feature dans Jira : « Copier pour Jira » copie son titre et sa description, à coller dans une nouvelle Feature (Prism ne la crée pas), puis saisissez ci-dessous la clé de cette Feature.</p>
      ${f.status !== 'valid' ? `<div class="warnbox" id="disc-warn">Cette fiche n’est pas encore « Validée » (statut : ${esc(discStatus(f.status))}). Vous pouvez déjà la copier ou la découper, mais d’ordinaire on attend que l’opportunité soit validée.</div>` : ''}
      <div class="toolbar"><button class="btn primary" data-act="disc-copy" title="Copier une description de Feature à coller dans Jira">Copier pour Jira</button>
        <button class="btn" data-act="disc-cut" title="Ouvrir le Découpage INVEST avec le texte de la fiche">✂ Découper en User Stories</button>
        ${an ? `<span class="muted">Découpage du ${new Date(an.savedAt).toLocaleDateString('fr-FR')} : ${an.stories.length} US, dont ${an.stories.filter(x => x.reviewStatus === 'accepted').length} acceptée(s)</span>` : ''}
        <span class="grow"></span><button class="btn" data-act="disc-export" title="Télécharger la fiche (fichier .json) pour la partager ou l’importer ailleurs">Exporter la fiche</button><button class="btn danger" data-act="disc-del">Supprimer la fiche</button></div>
      <div class="grid2" style="margin-top:8px"><div><label class="f" for="disc-jiraKey">Clé Jira de la Feature</label><input type="text" class="f-input" id="disc-jiraKey" data-disc="jiraKey" value="${esc(f.jiraKey || '')}" placeholder="ex. PAY-12"></div>
        <div id="disc-jira" style="align-self:end">${discJiraHTML(f)}</div></div>
    </section>
  </div>`;
}
