/* Prism — Découpage INVEST terminé : le PO fige un découpage, qui est historisé et n'est plus modifiable.
   S.invClosed = [{ id, featureKey, ficheId, title, at, stories, rejectedByQuality, requirements, coverage, reopenedAt }] (forme contrôlée par ivcClean, stockage.js).
   Un découpage est figé tant qu'une entrée de sa Feature n'a pas de `reopenedAt`. Rien n'est envoyé à Jira ni à l'IA. */
'use strict';

/* Fiche Discovery d'un découpage (terminé ou analyse). Par ordre : l'identifiant mémorisé (fait foi) ; la fiche dont la clé d'analyse est celle du découpage ;
   la fiche portant cette clé Jira ; le texte envoyé au découpage, s'il commence exactement comme une seule fiche. Plusieurs candidats ou aucun : null (jamais de choix au hasard ;
   pour une clé « libre », l'utilisateur rattache lui-même, ivLink). */
function ivFicheOf(featureKey, ficheId) {
  const L = S.discovery || [], k = String(featureKey || '');
  const byId = ficheId && L.find(f => f.id === ficheId); if (byId) return byId;
  const one = l => l.length === 1 ? l[0] : null;
  const ak = L.filter(f => f.analysisKey === k); if (ak.length) return one(ak);
  if (!k.startsWith('libre:')) { const jk = L.filter(f => discKey(f) === k); if (jk.length) return one(jk); }
  const a = S.analyses[k], inp = a ? String(a.input || '').trim() : '';
  return inp ? one(L.filter(f => discHeads(f).some(h => inp.startsWith(h + '\n\n')))) : null;
}
// Clé et titre affichés d'un découpage : jamais « Feature saisie libre » quand une fiche porte un titre ; une clé libre s'affiche « libre »
function ivLabel(featureKey, title, ficheId) {
  const f = ivFicheOf(featureKey, ficheId), libre = String(featureKey).startsWith('libre:'), t = title && title !== 'Feature saisie libre' ? title : f ? f.title || 'Sans titre' : title || '';
  return { key: libre ? 'libre' : featureKey, title: t, fiche: f, orphan: libre && !f && (S.discovery || []).length > 0 };
}
const ivLabelCell = (l, k) => `<td class="key">${esc(l.key)}</td><td>${esc(l.title)}${l.fiche && (l.fiche.title || 'Sans titre') !== l.title ? `<br><small class="muted">Fiche Discovery : ${esc(l.fiche.title || 'Sans titre')}</small>` : ''}${l.orphan ? `<br><button class="btn small" data-act="iv-link" data-k="${esc(k)}" title="Choisir la fiche Discovery de ce découpage : son étape « Découper en User Stories » sera validée">Rattacher à une fiche…</button>` : ''}</td>`;
// Rattachement explicite d'un découpage « libre » ancien à une fiche, choisie par l'utilisateur
function ivLink(k) {
  const L = S.discovery || []; if (!L.length) return;
  const body = `<p>Ce découpage a été lancé sans clé Jira : Prism ne peut pas deviner à quelle fiche il appartient. Choisissez la fiche : son étape « Découper en User Stories » sera validée si le découpage est terminé.</p>
    <label class="f" for="iv-link-pick">Fiche Discovery</label><select class="f-input" id="iv-link-pick"><option value="">Choisir une fiche…</option>${L.map(f => `<option value="${esc(f.id)}">${esc(f.title || 'Sans titre')}${discKey(f) ? ' (' + esc(discKey(f)) + ')' : ''}</option>`).join('')}</select>`;
  modal('Rattacher à une fiche', body, [{ label: 'Annuler' }, { label: 'Rattacher', cls: 'primary', act: () => {
    const id = $('#iv-link-pick').value, f = L.find(x => x.id === id); if (!f) { toast('Choisissez une fiche', 'err'); return false; }
    S.invClosed.forEach(c => { if (c.featureKey === k) c.ficheId = f.id; });
    if (S.analyses[k]) S.analyses[k].ficheId = f.id;
    if (IV.cur && IV.cur.featureKey === k) IV.cur.ficheId = f.id;
    f.analysisKey = k; save(); render(); toast(`Découpage rattaché à la fiche « ${f.title || 'Sans titre'} »`, 'ok');
  } }]);
}
const ivcOpenFor = k => (S.invClosed || []).find(c => c.featureKey === k && !c.reopenedAt) || null;
const ivLocked = () => !!(IV.cur && ivcOpenFor(IV.cur.featureKey));
const ivcDate = iso => iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
const ivcCounts = c => { const n = { accepted: 0, pending: 0, rejected: 0 }; c.stories.forEach(x => { n[x.reviewStatus || 'pending']++; }); return n; };

async function ivFinish() {
  const a = IV.cur, u = IV.ui; if (!a || IV.running || ivLocked()) return;
  const st = ivStories();
  if (!st.length) return toast('Aucune US à figer', 'err');
  if (u.editing >= 0 || u.regen >= 0 || u.split >= 0 || u.busy >= 0 || u.coverBusy) return toast('Terminez d’abord la modification ou la génération en cours', 'err');
  const n = { accepted: 0, pending: 0, rejected: 0 }; st.forEach(x => { n[x.reviewStatus || 'pending']++; });
  const fiche = ivFicheOf(a.featureKey, a.ficheId);
  const ok = await confirmBox(`Terminer le découpage de ${a.featureKey.startsWith('libre:') ? 'cette Feature' : a.featureKey} ?\n\n${plural(n.accepted, 'US acceptée')}, ${plural(n.pending, 'US à valider', 'US à valider')}, ${plural(n.rejected, 'US rejetée')}.\nLe travail sera figé et historisé : plus de génération, de rejet, de rétablissement, de remplacement ni de modification d’US. Vous pourrez le consulter dans « Découpages terminés » ; le rouvrir demandera une confirmation et restera tracé.${fiche ? `\n\nL’étape « Découper en User Stories » de la fiche Discovery « ${fiche.title || 'Sans titre'} » sera validée.` : ''}`);
  if (!ok || !IV.cur || IV.cur !== a || ivLocked()) return;
  const rows = ivCoverRows(st);
  S.invClosed.unshift({
    id: uid(), featureKey: a.featureKey, ficheId: fiche ? fiche.id : '', title: String(ivLabel(a.featureKey, a.result && a.result.title, a.ficheId).title || a.featureKey).slice(0, 300), at: new Date().toISOString(), reopenedAt: '',
    stories: JSON.parse(JSON.stringify(st)), rejectedByQuality: JSON.parse(JSON.stringify(Array.isArray(a.rejectedByQuality) ? a.rejectedByQuality : [])),
    requirements: ivReqs(), coverage: rows.map(r => ({ n: r.n, text: r.text, by: r.by.map(x => x.id || 'US') })),
  });
  if (fiche) { fiche.analysisKey = a.featureKey; a.ficheId = fiche.id; }   // fiche liée par sa clé Jira ou son texte : on mémorise le lien, par identifiant
  IV.ui.coverNote = null; saveAnalysis();   // enregistre aussi l'état (save)
  toast(fiche ? 'Découpage terminé et figé ; étape « Découper » de la fiche Discovery validée' : 'Découpage terminé et figé', 'ok');
  render();
}
async function ivReopen(id) {
  const c = (S.invClosed || []).find(x => x.id === id); if (!c || c.reopenedAt) return;
  if (!await confirmBox(`Rouvrir le découpage de ${c.featureKey.startsWith('libre:') ? 'cette Feature' : c.featureKey}, terminé le ${ivcDate(c.at)} ?\n\nIl redeviendra modifiable. Cette version terminée reste dans l’historique, marquée « rouverte » avec la date. L’étape « Découper » de la fiche Discovery liée redeviendra à faire jusqu’au prochain « Terminer le découpage ».`)) return;
  c.reopenedAt = new Date().toISOString(); save(); render();
  toast('Découpage rouvert : il est de nouveau modifiable', 'ok');
}
function ivBannerHTML() {
  const c = IV.cur && ivcOpenFor(IV.cur.featureKey); if (!c) return '';
  return `<div class="okbox iv-closed" id="iv-closed"><b>${ico('check')} Découpage terminé le ${esc(ivcDate(c.at))}.</b> Il est figé et historisé : génération, rejet, rétablissement, remplacement et modification d’US sont désactivés. Vous pouvez encore le lire, copier les US et les exporter en CSV.
    <button class="btn small" data-act="iv-reopen" data-id="${esc(c.id)}" title="Redonne la main sur ce découpage, après confirmation ; la version terminée reste tracée">Rouvrir le découpage…</button></div>`;
}
// Consultation en lecture seule d'un découpage terminé (instantané pris au moment de « Terminer »)
function ivcView(id) {
  const c = (S.invClosed || []).find(x => x.id === id); if (!c) return;
  const n = ivcCounts(c), lbl = { pending: 'À valider', accepted: 'Acceptée', rejected: 'Rejetée' };
  const body = `<p class="muted">Terminé le ${esc(ivcDate(c.at))}${c.reopenedAt ? ` · rouvert le ${esc(ivcDate(c.reopenedAt))}` : ''} · ${plural(n.accepted, 'acceptée')}, ${n.pending} à valider, ${plural(n.rejected, 'rejetée')}. Lecture seule : vous pouvez copier le titre et la description de chaque US pour créer vos tickets dans Jira.</p>
    ${c.coverage.length ? `<h4>Couverture de la Feature</h4><ul class="iv-cover-list">${c.coverage.map(r => `<li class="${r.by.length ? 'on' : 'off'}"><span class="iv-cover-n">E${r.n}</span><span class="iv-cover-t">${esc(r.text)}</span><span class="iv-cover-by${r.by.length ? '' : ' none'}">${r.by.length ? esc(r.by.join(', ')) : 'Non couverte'}</span></li>`).join('')}</ul>` : ''}
    <h4>User Stories</h4>${c.stories.map((x, i) => `<article class="qrej-item"><h4><span class="key">${esc(x.id || 'US')}</span> · ${esc(x.title || '')} <span class="iv-tag rv-${esc(x.reviewStatus || 'pending')}">${esc(lbl[x.reviewStatus || 'pending'] || '')}</span></h4><p>${esc(x.story || '')}</p>${x.reviewStatus === 'rejected' && x.rejectReason ? `<p class="muted">Motif du rejet : ${esc(ivRejLabel(ivRejCode(x.rejectReason)))}</p>` : ''}
      <div class="toolbar" style="margin:8px 0 0"><button class="btn small" data-act="ivc-copy" data-op="title" data-id="${esc(c.id)}" data-index="${i}">Copier le titre</button><button class="btn small primary" data-act="ivc-copy" data-op="desc" data-id="${esc(c.id)}" data-index="${i}">Copier la description</button></div></article>`).join('') || '<p class="muted">Aucune US.</p>'}
    ${c.rejectedByQuality.length ? `<h4>Rejetées par le contrôle qualité (${c.rejectedByQuality.length})</h4><ul>${c.rejectedByQuality.map(x => `<li>${esc(x.title || x.story || '')}${Number.isInteger(x.coverFor) && x.coverFor > 0 ? ` <span class="muted">(proposée pour l’exigence E${x.coverFor})</span>` : ''}</li>`).join('')}</ul>` : ''}`;
  modal(`Découpage terminé · ${c.featureKey.startsWith('libre:') ? 'libre' : c.featureKey}`, body, [{ label: 'Fermer' }]);
}
// Copie d'une US de l'instantané : mêmes fonctions et même format que dans le moteur de découpage (ivStoryOp)
function ivcCopy(id, i, op) {
  const c = (S.invClosed || []).find(x => x.id === id), x = c && c.stories[i]; if (!x) return;
  if (op === 'title') navigator.clipboard.writeText(x.title || '').then(() => toast('Titre copié', 'ok')).catch(() => toast('Copie impossible', 'err'));
  else if (op === 'desc') { const u = upgradeStory(x); copyRich(descriptionHtml(u), descriptionText(u)).then(() => toast('Description copiée : collez-la dans Jira', 'ok')).catch(() => toast('Copie impossible', 'err')); }
}
// Une version rouverte dont l'analyse est en cours (« Analyses enregistrées ») n'est plus listée comme terminée : l'analyse la remplace, sa trace reste consultable depuis la ligne de l'analyse
const ivcReopenedOf = k => (S.invClosed || []).filter(c => c.featureKey === k && c.reopenedAt);
const ivcListed = () => (S.invClosed || []).filter(c => !(c.reopenedAt && S.analyses[c.featureKey] && Array.isArray(S.analyses[c.featureKey].stories)));
function ivcHistHTML() {
  const list = ivcListed(); if (!list.length) return '';
  return `<section class="panel" id="iv-closed-list"><h3>Découpages terminés <span class="muted">(${list.length})</span></h3><div class="tablewrap"><table class="grid"><tbody>
    ${list.map(c => { const n = ivcCounts(c), l = ivLabel(c.featureKey, c.title, c.ficheId); return `<tr>${ivLabelCell(l, c.featureKey)}<td class="muted">${plural(c.stories.length, 'US', 'US')} · ${plural(n.accepted, 'acceptée')} · ${plural(n.rejected, 'rejetée')}</td>
      <td class="muted">Terminé le ${esc(ivcDate(c.at))}${c.reopenedAt ? ` · <b>rouvert le ${esc(ivcDate(c.reopenedAt))}</b>` : ''}</td>
      <td style="text-align:right;white-space:nowrap"><button class="btn small" data-act="ivc-view" data-id="${esc(c.id)}">Consulter</button>${c.reopenedAt ? '' : ` <button class="btn small" data-act="iv-reopen" data-id="${esc(c.id)}">Rouvrir…</button>`}</td></tr>`; }).join('')}
  </tbody></table></div></section>`;
}
