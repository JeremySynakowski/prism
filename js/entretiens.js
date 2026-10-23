/* Prism — Onglet Entretiens (menu Discovery) : synthèses d’entretien utilisateur, preuves des hypothèses. */
'use strict';

/* =====================================================================
   S.interviews : [{ id, date, who (pseudonyme, ex. P7), segment, quotes, pains, needs, opps,
   fiches: [identifiants de fiches de cadrage], created, updated }] (forme contrôlée au chargement : itwClean).
   Une hypothèse d'une fiche cite des entretiens en preuve : h.interviews = [identifiants d'entretien].
   Citer un entretien le rattache à la fiche ; détacher une fiche ou supprimer un entretien retire ses citations.
   Rien n'est envoyé à Jira ni au fournisseur d'IA. Les liens vers une fiche ou un entretien disparus sont ignorés.
   ===================================================================== */
const ITW_TEXT = [
  ['quotes', 'Citations marquantes (une par ligne)', 'Les mots du participant, ex. « Au-delà de 300 €, je repousse l’achat »'],
  ['pains', 'Douleurs (une par ligne)', 'Ce qui le gêne, ce qu’il contourne'],
  ['needs', 'Besoins (un par ligne)', 'Ce qu’il cherche à obtenir'],
  ['opps', 'Opportunités repérées (une par ligne)', 'Les pistes que cet entretien ouvre'],
];
const ITW = { sel: null };   // entretien affiché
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
  S.interviews.unshift(x); ITW.sel = x.id; save(); go('interviews');
  const t = $('[data-itw="who"]'); if (t) { t.focus(); t.select(); }
}
function itwOpen(id) { ITW.sel = id; go('interviews'); }
// Retire les citations d'un entretien dans les hypothèses (de toutes les fiches, ou d'une seule)
function itwUncite(x, f) {
  (f ? [f] : S.discovery).forEach(g => discHyps(g).forEach(h => { if (Array.isArray(h.interviews)) h.interviews = h.interviews.filter(i => i !== x.id); }));
}
async function itwDelete() {
  const x = itwCur(); if (!x) return;
  const n = itwUses(x).length;
  if (!await confirmBox(`Supprimer l’entretien « ${itwName(x)} » ?${n ? `\nIl n’étaiera plus les ${n} hypothèse(s) qui le citent.` : ''}`)) return;
  itwUncite(x); S.interviews = S.interviews.filter(y => y !== x); ITW.sel = null; save(); render();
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

/* ---- Rendu de l'onglet ---- */
function viewInterviews() {
  const x = itwCur(); if (x) ITW.sel = x.id;
  const intro = `<p class="sub">Une synthèse par entretien utilisateur : qui (sous pseudonyme), quand, ce qu’il a dit, ses douleurs, ses besoins et les opportunités repérées. Rattachez-la aux fiches de cadrage qu’elle nourrit, puis citez-la en preuve de leurs hypothèses (« H2 étayée par P3, P7 »). Les entretiens restent dans ce navigateur. Rien n’est envoyé à Jira ni au fournisseur d’IA.</p>
    <div class="warnbox" id="itw-warn">Utilisez un pseudonyme (P1, P2…) et un segment, jamais le nom, l’adresse e-mail ou l’entreprise du participant : pas de données personnelles. Les entretiens partent dans les sauvegardes et la synchronisation entre postes.</div>`;
  const head = `<section class="panel"><div class="toolbar" style="margin-bottom:4px"><h2 style="margin:0">Entretiens</h2><span class="grow"></span><button class="btn primary" data-act="itw-new">+ Nouvel entretien</button></div>${intro}</section>`;
  if (!x) return head + '<section class="panel"><div class="empty">Aucun entretien pour l’instant.<br><br><button class="btn primary" data-act="itw-new">+ Nouvel entretien</button></div></section>';
  const txt = (k, label, ph) => `<label class="f" for="itw-${k}">${esc(label)}</label><textarea class="f-input" rows="3" id="itw-${k}" data-itw="${k}" placeholder="${esc(ph)}">${esc(x[k] || '')}</textarea>`;
  const fs = S.discovery, on = itwFicheIds(x), uses = itwUses(x);
  return `${head}
  <div class="disc-grid">
    <section class="panel disc-list itw-list"><h3>Entretiens <span class="muted">(${S.interviews.length})</span></h3>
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
