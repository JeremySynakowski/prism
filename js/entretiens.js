/* Prism — Onglet Entretiens (menu Discovery) : synthèses d’entretien utilisateur, preuves des hypothèses. */
'use strict';

/* =====================================================================
   S.interviews : [{ id, date, who (pseudonyme, ex. P7), segment, quotes, pains, needs, opps,
   fiches: [identifiants de fiches de cadrage], created, updated }] (forme contrôlée au chargement : itwClean).
   Une hypothèse d'une fiche cite des entretiens en preuve : h.interviews = [identifiants d'entretien].
   Citer un entretien le rattache à la fiche ; détacher une fiche ou supprimer un entretien retire ses citations.
   Rien n'est envoyé à Jira ni au fournisseur d'IA. Les liens vers une fiche ou un entretien disparus sont ignorés.
   Synthèse par thème (carte d'affinité) : x.themes = { 'champ|ligne normalisée': libellé du thème }, champ absent
   sans thème. La clé suit le texte de la ligne, pas son rang : ajouter, retirer ou déplacer d'autres lignes,
   changer la casse ou les espaces ne fait pas perdre le thème ; réécrire la ligne, si (elle redevient « sans thème »).
   ===================================================================== */
const ITW_TEXT = [
  ['quotes', 'Citations marquantes (une par ligne)', 'Les mots du participant, ex. « Au-delà de 300 €, je repousse l’achat »'],
  ['pains', 'Douleurs (une par ligne)', 'Ce qui le gêne, ce qu’il contourne'],
  ['needs', 'Besoins (un par ligne)', 'Ce qu’il cherche à obtenir'],
  ['opps', 'Opportunités repérées (une par ligne)', 'Les pistes que cet entretien ouvre'],
];
const ITW = { sel: null, synth: false };   // entretien affiché ; vue « Synthèse » par thème
const itwOf = id => S.interviews.find(x => x.id === id);
const itwCur = () => itwOf(ITW.sel) || itwSorted()[0] || null;
const itwName = x => String(x.who || '').trim() || 'Sans pseudonyme';
const itwFicheIds = x => Array.isArray(x.fiches) ? x.fiches : [];
// Fiches de cadrage encore présentes auxquelles l'entretien est rattaché
const itwFiches = x => itwFicheIds(x).map(id => S.discovery.find(f => f.id === id)).filter(Boolean);
const itwOfFiche = f => itwSorted().filter(x => itwFicheIds(x).includes(f.id));
// Du plus récent au plus ancien, puis par pseudonyme (P2 avant P10)
const itwSorted = () => S.interviews.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || itwName(a).localeCompare(itwName(b), 'fr', { numeric: true }));
const itwLabel = x => itwName(x) + (x.date ? ' · ' + frDate(x.date) : '');
// Entretiens cités en preuve d'une hypothèse (ceux qui existent encore), par pseudonyme
const itwCited = h => (Array.isArray(h && h.interviews) ? h.interviews : []).map(itwOf).filter(Boolean)
  .sort((a, b) => itwName(a).localeCompare(itwName(b), 'fr', { numeric: true }));
// Hypothèses que l'entretien étaye : [fiche, rang de l'hypothèse]
const itwUses = x => S.discovery.flatMap(f => discHyps(f).map((h, i) => itwCited(h).includes(x) ? [f, i] : null).filter(Boolean));
// Pseudonyme suivant : P1, P2… après le plus grand numéro déjà utilisé
function itwNext() {
  const n = S.interviews.map(x => /^P(\d+)$/i.exec(String(x.who || '').trim())).filter(Boolean).map(m => +m[1]);
  return 'P' + (n.length ? Math.max(...n) + 1 : 1);
}

function itwNew(ficheId) {
  const x = { id: uid(), date: todayS(), who: itwNext(), segment: '', quotes: '', pains: '', needs: '', opps: '',
    fiches: ficheId && S.discovery.some(f => f.id === ficheId) ? [ficheId] : [], created: Date.now(), updated: Date.now() };
  S.interviews.unshift(x); ITW.sel = x.id; ITW.synth = false; save(); go('interviews');
  const t = $('[data-itw="who"]'); if (t) { t.focus(); t.select(); }
}
function itwOpen(id) { ITW.sel = id; ITW.synth = false; go('interviews'); }
// Retire les citations d'un entretien dans les hypothèses (de toutes les fiches, ou d'une seule)
function itwUncite(x, f) {
  (f ? [f] : S.discovery).forEach(g => discHyps(g).forEach(h => { if (Array.isArray(h.interviews)) h.interviews = h.interviews.filter(i => i !== x.id); }));
}
async function itwDelete() {
  const x = itwCur(); if (!x) return;
  const n = itwUses(x).length, np = oppOfItw(x.id).length;
  if (!await confirmBox(`Supprimer l’entretien « ${itwName(x)} » ?${n ? `\nIl n’étaiera plus les ${plural(n, 'hypothèse')} qui le citent.` : ''}${np ? `\nIl sera retiré de ${plural(np, 'problème')} de l’arbre d’opportunités.` : ''}`)) return;
  itwUncite(x); oppForgetItw(x.id); S.interviews = S.interviews.filter(y => y !== x); ITW.sel = null; save(); render();
}
// Saisie : enregistrée pendant la frappe, sans redessiner (le curseur reste en place)
function itwInput(el) {
  const x = itwCur(), k = el.dataset.itw; if (!x || !['who', 'segment', ...ITW_TEXT.map(t => t[0])].includes(k)) return;
  x[k] = el.value; x.updated = Date.now(); saveSoon();
  const it = $(`.itw-item[data-id="${CSS.escape(x.id)}"]`); if (!it) return;
  if (k === 'who') $('.disc-t', it).textContent = itwName(x);
  if (k === 'segment') $('.itw-seg', it).textContent = x.segment;
}
function itwChange(el) {
  if (el.dataset.itwt) { itwThemeSet(el); return; }
  const x = itwCur(); if (!x) return;
  if (el.dataset.itwf) {
    const id = el.dataset.itwf, f = S.discovery.find(g => g.id === id);
    x.fiches = itwFicheIds(x).filter(i => i !== id);
    if (el.checked) x.fiches.push(id);
    else if (f && itwUses(x).some(([g]) => g === f)) { itwUncite(x, f); toast(`« ${itwName(x)} » n’étaie plus les hypothèses de la fiche « ${f.title || 'Sans titre'} »`); }
    x.updated = Date.now(); save(); render(); return;
  }
  if (el.dataset.itw === 'date') { if (el.value && !isDate(el.value)) return; x.date = el.value; x.updated = Date.now(); save(); render(); return; }
  save();
}

/* ---- Preuves d'une hypothèse (onglet Discovery) ---- */
// Citer un entretien le rattache aussi à la fiche de l'hypothèse
function itwCite(f, h, id) {
  const x = itwOf(id); if (!f || !h || !x) return;
  h.interviews = (Array.isArray(h.interviews) ? h.interviews : []).filter(i => itwOf(i) && i !== id).concat(id);
  if (!itwFicheIds(x).includes(f.id)) x.fiches = itwFicheIds(x).concat(f.id);
  f.updated = Date.now(); save(); render();
}
function itwUnciteOne(hid, id) {
  const f = discCur(), h = discHypOf(hid); if (!h) return;
  h.interviews = (Array.isArray(h.interviews) ? h.interviews : []).filter(i => i !== id);
  f.updated = Date.now(); save(); render();
}
function itwHypHTML(h, i) {
  const cited = itwCited(h), free = itwSorted().filter(x => !cited.includes(x));
  const chips = cited.map(x => `<button class="itw-chip" data-act="itw-uncite" data-hid="${esc(h.id)}" data-id="${esc(x.id)}" title="Retirer ${esc(itwName(x))} des preuves de H${i + 1}">${esc(itwName(x))}</button>`).join(', ');
  const pick = free.length ? `<select class="f-input" data-hyp="cite" data-id="${esc(h.id)}" aria-label="Citer un entretien en preuve de H${i + 1}"><option value="">+ Citer un entretien</option>${free.map(x => `<option value="${esc(x.id)}">${esc(itwLabel(x))}</option>`).join('')}</select>` : '';
  if (!cited.length && !pick) return '';
  return `<div class="itw-cite">${cited.length ? `<span>Étayée par ${chips}</span>` : '<span class="muted">Aucun entretien cité en preuve.</span>'}${pick}</div>`;
}
// Section « Entretiens » de la fiche de cadrage
function itwFicheHTML(f) {
  const list = itwOfFiche(f);
  return `<div id="disc-itws">${list.length ? `<ul class="itw-of">${list.map(x => `<li><button class="link" data-act="itw-open" data-id="${esc(x.id)}">${esc(itwLabel(x))}</button>${x.segment ? ` <span class="muted">· ${esc(short(x.segment, 80))}</span>` : ''}</li>`).join('')}</ul>`
    : '<p class="muted" style="margin:0">Aucun entretien rattaché à cette fiche.</p>'}
    <div class="toolbar" style="margin-top:8px"><button class="btn" data-act="itw-new" data-fiche="${esc(f.id)}">+ Nouvel entretien pour cette fiche</button></div></div>`;
}

/* ---- Synthèse par thème (carte d'affinité) ----
   Toutes les douleurs, besoins et opportunités repérées de tous les entretiens (pas les citations) ; le PO donne
   un thème à chaque ligne. Un thème se mesure en participants distincts (pseudonyme) et en segments. */
const ITW_LINES = [['pains', 'Douleur'], ['needs', 'Besoin'], ['opps', 'Opportunité']];
const itwNorm = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
const itwThemeOf = (x, key) => x.themes && typeof x.themes[key] === 'string' ? x.themes[key].trim() : '';
// Lignes à classer d'un entretien : une seule fois par texte identique dans un même champ
function itwLines(x) {
  const seen = new Set();
  return ITW_LINES.flatMap(([k, type]) => discLines(x[k]).map(text => ({ x, k, type, text, key: k + '|' + itwNorm(text) })))
    .filter(l => !seen.has(l.key) && seen.add(l.key)).map(l => Object.assign(l, { theme: itwThemeOf(x, l.key) }));
}
const itwWho = x => itwNorm(x.who) || 'id:' + x.id;   // participant : même pseudonyme = même personne
// Thèmes, du plus fréquent (participants distincts, puis segments) au moins fréquent
function itwThemes() {
  const m = new Map();
  itwSorted().forEach(x => itwLines(x).forEach(l => {
    if (!l.theme) return;
    const id = itwNorm(l.theme);
    if (!m.has(id)) m.set(id, { id, label: l.theme, lines: [] });
    m.get(id).lines.push(l);
  }));
  return [...m.values()].map(t => {
    const itws = [...new Set(t.lines.map(l => l.x))];
    const who = [...new Map(itws.map(x => [itwWho(x), itwName(x)])).values()].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
    return Object.assign(t, { itws, who, segs: new Set(itws.map(x => itwNorm(x.segment)).filter(Boolean)).size });
  }).sort((a, b) => b.who.length - a.who.length || b.segs - a.segs || a.label.localeCompare(b.label, 'fr'));
}
const itwN = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
// Thème saisi pour une ligne : un thème existant (casse et espaces ignorés) garde son libellé ; vide = retiré
function itwThemeSet(el) {
  const x = itwOf(el.dataset.id), key = el.dataset.itwt; if (!x || !key) return;
  const v = String(el.value || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const known = v && itwThemes().find(t => t.id === itwNorm(v)), label = known ? known.label : v;
  const th = Object.assign({}, x.themes && typeof x.themes === 'object' ? x.themes : {});
  if (label) th[key] = label; else delete th[key];
  if (Object.keys(th).length) x.themes = th; else delete x.themes;
  el.value = label; x.updated = Date.now(); save();
  itwSynthPaint();   // sans redessiner les lignes : le curseur reste où le PO l'a mis
}
// Fiche de cadrage créée depuis un thème : seulement son libellé et les liens vers ses entretiens.
// Aucun propos de participant n'est recopié : rien ne part dans l'export de la fiche ni chez l'IA (découpage INVEST).
function itwThemeFiche(id) {
  const t = itwThemes().find(y => y.id === id); if (!t) return;
  discNew();
  const f = discCur(); f.title = t.label;
  t.itws.forEach(x => { if (!itwFicheIds(x).includes(f.id)) { x.fiches = itwFicheIds(x).concat(f.id); x.updated = Date.now(); } });
  save(); go('discovery');
  toast(`Fiche « ${t.label} » créée, ${itwN(t.itws.length, 'entretien')} rattaché${t.itws.length > 1 ? 's' : ''}`, 'ok');
}
function itwSumHTML() {
  const ts = itwThemes(), left = S.interviews.reduce((n, x) => n + itwLines(x).filter(l => !l.theme).length, 0);
  const cards = ts.map(t => `<div class="itw-theme"><div class="toolbar"><strong>${esc(t.label)}</strong><span class="grow"></span>
      <button class="btn" data-act="itw-theme-fiche" data-theme="${esc(t.id)}" title="Nouvelle fiche au titre de ce thème, rattachée à ses entretiens (sans recopier leurs propos)">Créer une fiche de cadrage</button></div>
    <p class="itw-count">${esc(`${itwN(t.who.length, 'participant')} / ${itwN(t.segs, 'segment')} : ${t.who.join(', ')}`)}</p>
    <ul class="itw-of">${t.lines.map(l => `<li><span class="muted">${esc(itwName(l.x))} · ${esc(l.type)} :</span> ${esc(l.text)}</li>`).join('')}</ul></div>`).join('');
  return (cards || '<p class="muted" style="margin:0">Aucun thème pour l’instant : donnez un thème aux lignes ci-dessous.</p>')
    + `<p class="muted itw-left">${left ? esc(`${left} ligne${left > 1 ? 's' : ''} sans thème.`) : 'Toutes les lignes ont un thème.'}</p>`;
}
const itwThemeOpts = () => itwThemes().map(t => `<option value="${esc(t.label)}"></option>`).join('');
function itwSynthPaint() {
  const s = $('#itw-sum'), d = $('#itw-themes');
  if (s) s.innerHTML = itwSumHTML();
  if (d) d.innerHTML = itwThemeOpts();
}
function viewItwSynth(head) {
  const list = itwSorted().filter(x => itwLines(x).length);
  const rows = list.map(x => `<tr class="grp"><td colspan="3"><button class="link" data-act="itw-open" data-id="${esc(x.id)}">${esc(itwLabel(x))}</button>${x.segment ? ` <span class="muted">· ${esc(x.segment)}</span>` : ''}</td></tr>`
    + itwLines(x).map(l => `<tr><td class="muted">${esc(l.type)}</td><td>${esc(l.text)}</td>
      <td><input type="text" class="f-input" list="itw-themes" data-itwt="${esc(l.key)}" data-id="${esc(x.id)}" value="${esc(l.theme)}" placeholder="Thème…" aria-label="Thème de la ligne « ${esc(short(l.text, 60))} »"></td></tr>`).join('')).join('');
  return `${head}
  <section class="panel"><h3>Thèmes</h3><p class="sub">Les thèmes qui reviennent chez le plus de participants d’abord. « Créer une fiche de cadrage » reprend le libellé du thème et y rattache ses entretiens, sans recopier leurs propos.</p><div id="itw-sum">${itwSumHTML()}</div></section>
  <section class="panel"><div class="toolbar"><h3 style="margin:0">Lignes à classer</h3><span class="grow"></span><button class="btn primary small" data-act="itw-new">+ Nouvel entretien</button></div>
    <p class="sub">Douleurs, besoins et opportunités repérées de tous les entretiens. Choisissez un thème existant ou tapez-en un nouveau, puis Entrée. Effacez-le pour le retirer.</p>
    <datalist id="itw-themes">${itwThemeOpts()}</datalist>
    ${rows ? `<table class="grid" id="itw-lines"><thead><tr><th>Type</th><th>Ligne</th><th>Thème</th></tr></thead><tbody>${rows}</tbody></table>`
      : '<div class="empty">Aucune ligne à classer : remplissez les douleurs, besoins et opportunités de vos entretiens.</div>'}
  </section>`;
}

/* ---- Rendu de l'onglet ---- */
/* ---- Aide « Comment ça marche ? » de l'onglet (fenêtre à sommaire helpModal, discovery.js), contenu statique ---- */
const ITW_HELP_BTN = '<button class="btn disc-help-btn" data-act="itw-help" title="Saisir un entretien, le rattacher aux fiches, citer une preuve, la synthèse par thème">Comment ça marche ?</button>';
const ITW_HELP = () => [
  ['why', 'À quoi ça sert', `<p>Garder une synthèse d’une page par entretien utilisateur, et s’en servir comme preuve : une hypothèse « étayée par P3, P7 » vaut mieux qu’une intuition.</p>`],
  ['write', 'Saisir un entretien', `<dl class="disc-help-dl"><dt>Participant</dt><dd>Un pseudonyme (P1, P2…) et un segment, jamais un nom, un e-mail ou une entreprise.</dd>
    <dt>Ce qu’il a dit</dt><dd>Les citations marquantes, ses douleurs, ses besoins, les opportunités repérées : une idée par ligne.</dd></dl>`],
  ['link', 'Fiches et preuves', `<p>Rattachez l’entretien aux fiches de cadrage qu’il nourrit. Dans une fiche, chaque hypothèse peut citer des entretiens en preuve ; citer un entretien le rattache à la fiche.</p>`],
  ['synth', 'Synthèse par thème', `<p>« Synthèse » reprend les douleurs, besoins et opportunités de tous les entretiens. Donnez un thème à chaque ligne : les thèmes s’affichent du plus fréquent au moins fréquent, avec les participants et les segments concernés.</p>
    <p>« Créer une fiche de cadrage » depuis un thème prérempli son titre et rattache les entretiens, sans recopier leurs propos.</p>`],
  ['privacy', 'Confidentialité', `<p>Les entretiens restent dans ce navigateur. Ils partent dans les sauvegardes et la synchronisation entre postes, mais jamais vers Jira ni vers l’IA, ni dans l’export d’une fiche.</p>`],
];
function itwHelp() { helpModal('itw-help', 'Entretiens : comment ça marche', ITW_HELP(), null, [{ label: 'Fermer' }]); }
function viewInterviews() {
  const x = itwCur(); if (x) ITW.sel = x.id;
  const intro = `Une synthèse par entretien : qui (sous pseudonyme), quand, ce qu’il a dit, ses douleurs, ses besoins, les opportunités. Rattachez-la aux fiches qu’elle nourrit, puis citez-la en preuve de leurs hypothèses. Les entretiens restent dans ce navigateur. Rien n’est envoyé à Jira ni au fournisseur d’IA.`;
  const warn = `<div class="warnbox warn-compact" id="itw-warn"><b>Pas de données personnelles.</b> Un pseudonyme (P1, P2…) et un segment, jamais le nom, l’adresse e-mail ou l’entreprise. Les entretiens partent dans les sauvegardes et la synchronisation entre postes.</div>`;
  // « + Nouvel entretien » est dans la page (liste, synthèse ou invitation si aucun), pas dans le bloc titre, pour ne pas l'afficher deux fois
  const head = pageHead({ title: 'Entretiens', help: ITW_HELP_BTN, sub: intro, extra: warn,
    actions: `${x ? `<button class="btn" data-act="itw-synth" title="${ITW.synth ? 'Revenir à la saisie des entretiens' : 'Regrouper par thème les douleurs, besoins et opportunités de tous les entretiens'}">${ITW.synth ? 'Retour aux entretiens' : 'Synthèse'}</button>` : ''}` });
  if (x && ITW.synth) return viewItwSynth(head);
  if (!x) return head + `<section class="panel"><div class="empty"><b>Aucun entretien pour l’instant.</b><br>Après chaque entretien utilisateur, notez en quelques minutes qui c’était (un pseudonyme), ce qu’il a dit, ses douleurs, ses besoins et les opportunités repérées.<br>Rattachez-le ensuite à une fiche de cadrage pour l’utiliser en preuve d’une hypothèse${S.discovery.length ? '' : ' (créez d’abord une fiche dans « Fiches de cadrage »)'}.<br><br><button class="btn primary" data-act="itw-new">+ Nouvel entretien</button></div></section>`;
  const txt = (k, label, ph) => `<label class="f" for="itw-${k}">${esc(label)}</label><textarea class="f-input" rows="3" id="itw-${k}" data-itw="${k}" placeholder="${esc(ph)}">${esc(x[k] || '')}</textarea>`;
  const fs = S.discovery, on = itwFicheIds(x), uses = itwUses(x);
  return `${head}
  <div class="disc-grid">
    <section class="panel disc-list itw-list"><h3>Entretiens <span class="muted">(${S.interviews.length})</span></h3>
      <div class="toolbar list-act"><button class="btn primary small" data-act="itw-new">+ Nouvel entretien</button></div>
      ${itwSorted().map(y => { const n = itwFiches(y).length; return `<button class="disc-item itw-item ${y === x ? 'on' : ''}" data-act="itw-sel" data-id="${esc(y.id)}"><span class="disc-t">${esc(itwName(y))}</span>
        <span class="chips">${y.date ? `<span class="chip">${esc(frDate(y.date))}</span>` : ''}${n ? `<span class="disc-st">${esc(n > 1 ? n + ' fiches' : '1 fiche')}</span>` : ''}</span><small class="itw-seg">${esc(y.segment || '')}</small></button>`; }).join('')}
    </section>
    <section class="panel disc-edit">
      <div class="grid3"><div><label class="f" for="itw-who">Participant (pseudonyme)</label><input type="text" class="f-input" id="itw-who" data-itw="who" value="${esc(x.who || '')}" placeholder="ex. P7"></div>
        <div><label class="f" for="itw-date">Date</label><input type="date" class="f-input" id="itw-date" data-itw="date" value="${esc(x.date || '')}"></div>
        <div><label class="f" for="itw-segment">Segment</label><input type="text" class="f-input" id="itw-segment" data-itw="segment" value="${esc(x.segment || '')}" placeholder="ex. Client particulier, panier > 300 €"></div></div>
      ${txt(...ITW_TEXT[0])}
      <div class="grid2"><div>${txt(...ITW_TEXT[1])}</div><div>${txt(...ITW_TEXT[2])}</div></div>
      ${txt(...ITW_TEXT[3])}
      <h4>Fiches de cadrage</h4>
      ${fs.length ? `<div class="itw-fiches">${fs.map(f => `<label class="itw-f"><input type="checkbox" data-itwf="${esc(f.id)}" ${on.includes(f.id) ? 'checked' : ''}> ${esc(f.title || 'Sans titre')} <span class="disc-st ${esc(f.status)}">${esc(discStatus(f.status))}</span></label>`).join('')}</div>`
        : '<p class="muted" style="margin:0">Aucune fiche de cadrage : créez-en une dans « Fiches de cadrage » pour y rattacher cet entretien.</p>'}
      <h4>Preuve des hypothèses</h4>
      <div id="itw-uses">${uses.length ? `<ul class="itw-of">${uses.map(([f, i]) => `<li><button class="link" data-act="disc-open" data-id="${esc(f.id)}">${esc(f.title || 'Sans titre')}</button> · H${i + 1} « ${esc(short(discHyps(f)[i].text, 90))} »</li>`).join('')}</ul>`
        : '<p class="muted" style="margin:0">Cet entretien n’étaie encore aucune hypothèse : citez-le depuis une hypothèse de la fiche de cadrage.</p>'}</div>
      <div class="toolbar" style="margin-top:12px"><span class="grow"></span><button class="btn danger" data-act="itw-del">Supprimer l’entretien</button></div>
    </section>
  </div>`;
}
