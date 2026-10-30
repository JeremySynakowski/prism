/* Prism — Onglet Documents : bibliothèque, rattachement aux tickets, aperçus. */
'use strict';

/* ----------------------------- Documents ----------------------------- */
function kindOf(name) {
  const e = name.toLowerCase().split('.').pop();
  if (['csv', 'xlsx', 'xls'].includes(e)) return 'tableur';
  if (e === 'docx') return 'word';
  if (e === 'pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(e)) return 'image';
  if (e === 'json') return 'json';
  return 'autre';
}
function viewDocs() {
  const keys = ordered();
  const rows = S.docs.slice().reverse().map(d => {
    const i = d.key && iss(d.key);
    return `<tr>
      <td><span class="kind">${d.kind}</span></td>
      <td><button class="link" data-act="doc-preview" data-doc="${d.id}">${esc(d.name)}</button>${absentTag(d)}<div class="muted" style="font-size:var(--t-xs)">${fmtSize(d.size)} · ajouté le ${frDate(new Date(d.added).toISOString().slice(0, 10))}</div></td>
      <td><input list="keys" placeholder="Clé Jira (ex. PAY-12)" data-doclink="${d.id}" value="${esc(d.key || '')}" style="width:150px">
        ${i ? `<div class="muted" style="font-size:var(--t-xs)">${esc(short(i.summary, 50))}</div>` : d.key ? '<div class="muted" style="font-size:var(--t-xs)">ticket absent de la dernière synchro</div>' : ''}</td>
      <td style="white-space:nowrap"><button class="btn small" data-act="doc-download" data-doc="${d.id}">Télécharger</button>
        <button class="btn small danger" data-act="doc-delete" data-doc="${d.id}">Supprimer</button></td>
    </tr>`;
  }).join('');
  return `${pageHead({ title: 'Documents', help: DOC_HELP_BTN,
    sub: 'Specs, comptes rendus, maquettes… rattachés à un ticket Jira (epic, feature ou story). Ils restent sur votre poste.' })}
  <section class="panel">
    <div class="drop" id="drop" data-act="pick-docs"><b>Glissez vos fichiers ici</b> ou cliquez pour les choisir<br><small>Word, PDF, images, Excel… (une sauvegarde .json de l’outil est proposée à la restauration)</small></div>
  </section>
  <section class="panel">
    <h3>Bibliothèque <span class="muted">(${S.docs.length})</span></h3>
    <datalist id="keys">${keys.map(i => `<option value="${esc(i.key)}">${esc(short(i.summary, 60))}</option>`).join('')}</datalist>
    ${S.docs.length ? `<div class="tablewrap"><table class="grid"><thead><tr><th>Type</th><th>Fichier</th><th>Ticket Jira</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">Aucun document pour l’instant.</p>'}
  </section>`;
}
/* ---- Aide « Comment ça marche ? » de l'onglet (fenêtre à sommaire helpModal, discovery.js), contenu statique ---- */
const DOC_HELP_BTN = '<button class="btn small disc-help-btn" data-act="doc-help" title="Ajouter, rattacher à un ticket, retrouver, où vont les fichiers">Comment ça marche ?</button>';
const DOC_HELP = () => [
  ['why', 'À quoi ça sert', `<p>Gardez à portée de main les specs, comptes rendus et maquettes de vos tickets, sans les chercher dans un dossier partagé.</p>
    <p>Un document rattaché à un ticket apparaît dans son détail (clic sur la clé, n’importe où dans Prism) et sert au découpage INVEST comme document métier.</p>`],
  ['add', 'Ajouter', `<ul class="disc-help-ul"><li>Glissez vos fichiers dans le cadre, ou cliquez dessus pour les choisir.</li>
    <li>Saisissez ensuite la clé du ticket (ex. PAY-12) dans la colonne « Ticket Jira » : la liste propose les tickets lus.</li>
    <li>Depuis le détail d’un ticket, les fichiers ajoutés lui sont rattachés directement.</li></ul>
    <p class="disc-help-tip">Une sauvegarde de Prism (.json) déposée ici est proposée à la restauration.</p>`],
  ['where', 'Où vont les fichiers', `<p>Ils restent <b>dans le navigateur de ce poste</b> : rien n’est envoyé dans Jira.</p>
    <p>Ils partent dans les sauvegardes, mais pas dans la synchronisation entre postes : sur un autre poste, un document est marqué « absent sur ce poste ».</p>`],
];
function docHelp() { helpModal('doc-help', 'Documents : comment ça marche', DOC_HELP(), null, [{ label: 'Fermer' }]); }
function bindDocs(v) {
  const drop = $('#drop', v);
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('on'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('on'); }));
  drop.addEventListener('drop', e => addFiles([...e.dataTransfer.files]));
}
async function addFiles(files, key = null) {
  let n = 0;
  for (const f of files) {
    const kind = kindOf(f.name);
    if (kind === 'json' && !key) { await restoreBackup(f); continue; }
    const d = { id: uid(), name: f.name, kind, size: f.size, added: Date.now(), key };
    await DB.put('files', d.id, f);
    S.docs.push(d); n++;
  }
  if (n) { save(); toast(`${plural(n, 'fichier')} ajouté${sx(n)}`, 'ok'); }
  if (drawerKey) renderDrawer(); else render();
}
// SheetJS et mammoth (1,6 Mo) ne sont chargés qu'au premier aperçu Excel ou Word
const libs = {};
function loadLib(src) {
  return libs[src] = libs[src] || new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res;
    s.onerror = () => { delete libs[src]; s.remove(); rej(new Error('bibliothèque ' + src + ' introuvable')); };
    document.head.appendChild(s);
  });
}
async function docBlob(d) {
  const b = await DB.get('files', d.id);
  if (!b) throw new Error(docsAbsent.has(d.id) ? `${d.name} : document absent sur ce poste (ajouté sur un autre poste). Ajoutez-le aussi ici, ou ouvrez-le sur son poste d’origine.` : 'Fichier introuvable dans le stockage local');
  return b;
}
/* Documents connus par la synchronisation entre postes mais dont le fichier est resté sur un autre poste */
let docsAbsent = new Set();
async function checkDocsAbsent() {
  const miss = new Set();
  try { for (const d of S.docs) if (!await DB.get('files', d.id)) miss.add(d.id); } catch { return; }
  const changed = miss.size !== docsAbsent.size || [...miss].some(id => !docsAbsent.has(id));
  docsAbsent = miss;
  if (changed) { render(); if (drawerKey) renderDrawer(); }
}
const absentTag = d => docsAbsent.has(d.id) ? ' <span class="chip chg-mod" title="Ajouté sur un autre poste : le fichier n’est pas sur celui-ci">absent sur ce poste</span>' : '';
async function previewDoc(d) {
  try {
    const blob = await docBlob(d);
    if (d.kind === 'image') {
      const url = URL.createObjectURL(blob);
      modal(d.name, `<img src="${url}" alt="${esc(d.name)}" style="max-width:100%;border-radius:8px">`, [{ label: 'Fermer' }], () => URL.revokeObjectURL(url));
    } else if (d.kind === 'pdf') {
      window.open(URL.createObjectURL(new Blob([blob], { type: 'application/pdf' })), '_blank');
    } else if (d.kind === 'word') {
      await loadLib('lib/mammoth.browser.min.js');
      const r = await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() });
      const div = document.createElement('div'); div.innerHTML = r.value;
      div.querySelectorAll('script,iframe,object,embed').forEach(x => x.remove());
      div.querySelectorAll('*').forEach(x => [...x.attributes].forEach(a => { if (/^on/i.test(a.name)) x.removeAttribute(a.name); }));
      modal(d.name, `<div style="max-height:62vh;overflow:auto">${div.innerHTML}</div>`, [{ label: 'Fermer' }]);
    } else if (d.kind === 'tableur') {
      await loadLib('lib/xlsx.full.min.js');
      const wb = XLSX.read(await blob.arrayBuffer(), { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: false });
      modal(d.name, `<div class="tablewrap"><table class="grid">${rows.slice(0, 30).map((r, n) => `<tr>${r.map(c => n ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`).join('')}</tr>`).join('')}</table></div>
        <p class="muted">${plural(Math.max(0, rows.length - 1), 'ligne')} · aperçu des 30 premières.</p>`, [{ label: 'Fermer' }]);
    } else download(blob, d.name);
  } catch (e) { toast('Aperçu impossible : ' + e.message, 'err'); }
}
