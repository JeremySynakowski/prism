/* Prism — Constantes, utilitaires (échappement, dates), notifications, modales, export HTML. */
'use strict';

/* =====================================================================
   Constantes et utilitaires
   ===================================================================== */
const KEY = window.OUTIL_PO_KEY;
const HAS_PROXY = typeof KEY === 'string' && !KEY.startsWith('__');
const FIB = [1, 2, 3, 5, 8, 13, 20];
const WSJF_FIELDS = [
  ['bv', 'Valeur métier', 'VM', 'quelle valeur pour l’utilisateur ou l’entreprise ?'],
  ['tc', 'Urgence', 'Urg.', 'la valeur baisse-t-elle si on attend ? Y a-t-il une échéance ?'],
  ['rr', 'Réduction de risque / opportunité', 'RR|OE', 'réduit-il un risque, ou ouvre-t-il une opportunité (technique, commerciale, réglementaire) ?'],
  ['js', 'Taille', 'Taille', 'quel effort, comparé aux autres tickets du même parent ? (Fibonacci)'],
];
// Deux familles de tickets pour le WSJF : les gros éléments, dont la taille est en jours (clé « jd »),
// et les éléments de travail, en Fibonacci (clé « js »). Les deux unités ne sont jamais mélangées.
const FAMS = { big: 'Epics / Features', work: 'Stories / Tâches' };
const WSJF_JD = ['jd', 'Taille (jours)', 'Taille (j)', 'combien de jours de travail pour l’epic ou la feature ? (demi-journées acceptées)'];
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const GROUPS = [['release', 'Release'], ['none', 'Aucun regroupement'], ['parent', 'Parent (epic)'], ['team', 'Équipe'], ['component', 'Composant'], ['label', 'Label'], ['objective', 'Objectif (outil)'], ['type', 'Type de ticket']];
const MS_KINDS = ['Release', 'Démo', 'Échéance', 'PI Planning', 'Autre'];
const DEFAULT_SETTINGS = {
  jira: { site: '', email: '', project: '', jql: '', label: '', board: 0, boardName: '', boardFilter: 0, autoSync: false, fields: { start: '', team: '', sp: '', sprint: '', bv: '', tc: '', rr: '', js: '', jd: '', ws: '' }, allFields: [] },
  sync: { every: 0 },
  changes: { scope: 'all' },   // panneau des changements : all, sprint (sprint actif) ou backlog   // rafraîchissement automatique, en minutes (0 : désactivé)
  health: { off: [], oldDays: 90, sprints: 2 },   // santé du backlog : règles désactivées, ancienneté (jours) d'un ticket « ancien », sprints terminés d'un ticket « reporté »
  prep: { maxSp: 13, minAutonomy: 2 },   // préparation du backlog : points au-dessus desquels un ticket est « trop gros », autonomie minimale (sprints de travail prêt)
  wsjf: { types: null, showDone: false, sort: 'jira', family: 'big', famTypes: {} },   // famTypes : famille choisie par type (sinon selon le niveau)
  roadmap: { title: 'Roadmap produit', view: 'timeline', scale: 'month', group: 'release', types: null, showDone: true, simple: false, deps: true,
             from: '', to: '', columns: ['Maintenant', 'Ensuite', 'Plus tard'],
             rank: { show: false, level: null, sort: 'jira', showDone: false } },   // classement à côté de la roadmap (level : niveau de hiérarchie, null = le plus haut)
  pi: { start: '', weeks: 10, first: 1 },
  // Prévision de release (onglet Releases ; show : ancien affichage du panneau dans la Roadmap, gardé mais inutilisé) : vélocité de l'historique des sprints (« auto », sinon la saisie) ou saisie (« manual »),
  // sprints terminés pris en compte, vélocité moyenne saisie (`vel`, points par sprint ; anciennes saisies basse / haute reprises par fcClean), durée d'un sprint si Jira ne la donne pas, dates prévues saisies par périmètre
  forecast: { show: false, source: 'auto', sprints: 3, vel: null, weeks: 2, targets: {} },
  storymap: { act: null, step: null, levels: null, filter: '', showDone: true, simple: false, folded: [] },   // levels : 2 ou 3 niveaux (null = selon la hiérarchie Jira) ; folded : releases pliées ('' = backlog)
  // Pilotage (onglet Pilotage) : fenêtre des indicateurs de flux en jours (30 à 365), statuts de départ du cycle time (vide : première entrée en cours dans Jira), motif des types « Bug »
  pilotage: { win: 90, minTickets: 5, minSmall: 3, startStatuses: [], bugRe: 'bug|anomalie|défaut|incident' },
  // Équipe Kanban (kanban.js) : périodes de `weeks` semaines (1, 2, 3, 4 ou 6) à partir du lundi `start` ('' : 2024-01-01, le même sur chaque poste),
  // limite de travail en cours (0 : aucune)
  kanban: { weeks: 2, start: '', wip: 0 },
  ai: { enabled: false, provider: 'openrouter', endpoint: 'https://openrouter.ai/api/v1/chat/completions', model: 'openrouter/free' },
};
const DEFAULT_SLICES = () => [{ id: uid(), name: 'MVP', date: '', delivered: '' }, { id: uid(), name: 'Release 2', date: '', delivered: '' }, { id: uid(), name: 'Release 3', date: '', delivered: '' }];

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Icônes de l'interface : SVG en ligne (trait de la couleur du texte, 16 × 16), sans dépendance ; à la place des emoji, dont le dessin
   et la couleur changent d'un poste à l'autre. Décoratives (aria-hidden) : le texte voisin porte le sens ; ico(nom, libellé) pour une
   icône seule, lue par les lecteurs d'écran. */
const ICONS = {
  sync: '<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M13.5 2v3.5H10"/>',
  warn: '<path d="M8 2.2 14.6 13.6H1.4z"/><path d="M8 6.4v3.4"/><path d="M8 11.8v.1"/>',
  health: '<path d="M1.5 8.5h3l1.5-3.5 2.5 7 1.5-3.5h4.5"/>',
  cut: '<circle cx="4.5" cy="11.8" r="2"/><circle cx="11.5" cy="11.8" r="2"/><path d="M5.9 10.3 12.5 2.5M10.1 10.3 3.5 2.5"/>',
  edit: '<path d="M10.6 2.4l3 3-8.1 8.1H2.5v-3z"/><path d="M9 4l3 3"/>',
  ai: '<path class="f" d="M7 1.5c.5 3 1.5 4 4.5 4.5-3 .5-4 1.5-4.5 4.5-.5-3-1.5-4-4.5-4.5 3-.5 4-1.5 4.5-4.5z"/><path class="f" d="M12.5 9.5c.25 1.4.6 1.75 2 2-1.4.25-1.75.6-2 2-.25-1.4-.6-1.75-2-2 1.4-.25 1.75-.6 2-2z"/>',
  check: '<path d="M3 8.5l3.2 3.2L13 4.8"/>',
  x: '<path d="M4 4l8 8M12 4l-8 8"/>',
  undo: '<path d="M5.5 3.5 2.5 6.5l3 3"/><path d="M2.5 6.5h7a3.5 3.5 0 0 1 0 7H7"/>',
  note: '<path d="M4 1.5h5.5l3 3v10H4z"/><path d="M6.5 8h4M6.5 11h4"/>',
  info: '<circle cx="8" cy="8" r="6.5"/><path d="M8 7.2v4"/><path d="M8 4.8v.1"/>',
  caret: '<path d="M4.5 6.5 8 10l3.5-3.5"/>',
  next: '<path d="M6.5 4 10.5 8l-4 4"/>',
  right: '<path d="M2.5 8h11M9.5 4l4 4-4 4"/>',
  go: '<path d="M3.5 8h9M9 4.5 12.5 8 9 11.5"/>',
  left: '<path d="M13.5 8h-11M6.5 4l-4 4 4 4"/>',
  grip: '<path d="M6 3.5h.01M10 3.5h.01M6 8h.01M10 8h.01M6 12.5h.01M10 12.5h.01" stroke-width="2.6"/>',
  up: '<path d="M8 13.5v-11M4 6.5l4-4 4 4"/>',
  down: '<path d="M8 2.5v11M4 9.5l4 4 4-4"/>',
  ext: '<path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5"/><path d="M11.5 9.5v4h-9v-9h4"/>',
  swap: '<path d="M2.5 5.5h11M10.5 2.5l3 3-3 3"/><path d="M13.5 10.5h-11M5.5 7.5l-3 3 3 3"/>',
  download: '<path d="M8 2v8.5M4.5 7 8 10.5 11.5 7"/><path d="M2.5 13.5h11"/>',
  reset: '<path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9"/><path d="M2.5 2v3.5H6"/>',
  clip: '<path d="M10.5 4.8 6 9.3a1.3 1.3 0 0 0 1.9 1.9l4.6-4.6a2.7 2.7 0 0 0-3.8-3.8L4 7.4a4.1 4.1 0 0 0 5.8 5.8l3.4-3.4"/>',
  docs: '<path d="M2.5 2.5h3.5v11H2.5zM6 2.5h3.5v11H6z"/><path d="M10.2 3.4l2.9-.8 2.3 10.4-2.9.8z"/>',
  idea: '<path d="M6 13.5h4M6.3 11.5h3.4"/><path d="M8 1.8a4 4 0 0 0-2.4 7.2c.5.4.7.8.7 1.4v1.1h3.4v-1.1c0-.6.2-1 .7-1.4A4 4 0 0 0 8 1.8z"/>',
  diamond: '<path class="f" d="M8 2.6 13.4 8 8 13.4 2.6 8z"/>',
  search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/>',
  user: '<circle cx="8" cy="5.5" r="2.7"/><path d="M2.8 14c.4-3 2.5-4.5 5.2-4.5s4.8 1.5 5.2 4.5"/>',
  flag: '<path d="M3.5 14V2.5"/><path d="M3.5 3h8l-1.8 3 1.8 3h-8"/>',
  chart: '<path d="M2.5 13.5h11M4.5 11V8M8 11V4M11.5 11V6.5"/>',
  bell: '<path d="M3.5 11.5h9l-1.2-1.7V7a3.3 3.3 0 0 0-6.6 0v2.8z"/><path d="M6.6 13.5a1.5 1.5 0 0 0 2.8 0"/>',
};
const ico = (n, label = '') => `<svg class="ico" viewBox="0 0 16 16" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'} focusable="false">${ICONS[n] || ''}</svg>`;
// Bouton de navigation (« aller voir ailleurs ») : une seule convention, le libellé suivi d'une flèche dans un rond plein d'accent ; la flèche est décorative (aria-hidden), le libellé se lit sans elle.
// attrs : attributs HTML déjà échappés (data-act, data-tab…) ; cls : classes en plus (« small »).
const goBtn = (label, attrs = '', cls = '') => `<button type="button" class="btn go${cls ? ' ' + cls : ''}" ${attrs}><span>${esc(label)}</span><span class="go-ico" aria-hidden="true">${ico('go')}</span></button>`;
// Numéro d'étape dans un rond (parcours d'une fiche Discovery, aide), à la place des chiffres cerclés Unicode, dessinés autrement d'une police à l'autre
const stepNo = n => `<span class="step-no">${esc(n)}</span>`;
function uid() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2); }
// Nombre accordé : plural(2, 'story', 'stories') → « 2 stories », plural(1, 'ticket') → « 1 ticket » (0 est singulier, comme en français) ; pluriel par défaut : + « s ».
const plural = (n, one, many) => `${n} ${n > 1 ? (many || one + 's') : one}`;
// Accord de la fin d'une phrase : « ticket${sx(n)} ouvert${sx(n)} »
const sx = n => n > 1 ? 's' : '';
const clone = o => JSON.parse(JSON.stringify(o));
const num = v => (v === null || v === undefined || v === '' || isNaN(+v)) ? null : +v;
const fmtSize = b => b < 1024 ? b + ' o' : b < 1048576 ? (b / 1024).toFixed(0) + ' Ko' : (b / 1048576).toFixed(1) + ' Mo';
const short = (s, n = 70) => (s = String(s || '')).length > n ? s.slice(0, n - 1).trim() + '…' : s;
const fr1 = v => v.toFixed(1).replace('.', ',');

/* Dates : chaînes AAAA-MM-JJ, calculs en jours entiers (UTC) */
const DAY = 86400000;
const d2n = s => Math.floor(Date.parse(s + 'T00:00:00Z') / DAY);
const n2d = n => new Date(n * DAY).toISOString().slice(0, 10);
const addDays = (s, k) => n2d(d2n(s) + k);
/* Jours ouvrés : du lundi au vendredi (jours fériés non pris en compte). isWorkDay est le seul endroit qui décide : un jour férié s'y ajouterait.
   Un samedi ou un dimanche compte comme le vendredi précédent (rien ne s'écoule). Les durées affichées sont en jours ouvrés. */
const isWorkDay = s => ((d2n(s) + 3) % 7 + 7) % 7 < 5;
// Rang d'un jour dans la suite des jours ouvrés (le week-end prend le rang du vendredi)
const workIdx = s => { const m = d2n(s) + 3, w = Math.floor(m / 7); return w * 5 + Math.min(m - w * 7, 4); };
// Jours ouvrés de a à b (négatif si b précède a) : lundi → mardi = 1, vendredi → lundi = 1, samedi → lundi = 1
const workDays = (a, b) => workIdx(b) - workIdx(a);
// Date k jours ouvrés après s (avant si k < 0) : jamais un samedi ni un dimanche
const addWorkDays = (s, k) => { const i = workIdx(s) + k, w = Math.floor(i / 5); return n2d(w * 7 + (i - w * 5) - 3); };
// Jours ouvrés de t à d pour l'affichage : jamais 0 si la date n'est pas aujourd'hui (une échéance un week-end reste « demain », pas « aujourd'hui »)
const daysUntil = (d, t = todayS()) => { const k = workDays(t, d); return k || (d > t ? 1 : d < t ? -1 : 0); };
const todayS = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const frDate = s => s ? new Date(String(s).length === 10 ? s + 'T12:00:00' : s).toLocaleDateString('fr-FR') : '';
const monthStart = s => s.slice(0, 8) + '01';
const addMonths = (s, k) => { let [y, m] = s.split('-').map(Number); m += k; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1; return `${y}-${String(m).padStart(2, '0')}-01`; };
const monthEnd = s => addDays(addMonths(monthStart(s), 1), -1);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

/* Mode de travail de l'équipe affichée, lu dans Jira à chaque lecture du backlog (jiraMode, jira.js) : S.jmode = { mode, from, at }.
   Équipe Kanban : ni sprint planning, ni sprint ; des périodes de revue et un débit (kanban.js). Aucun « sprint » à l'écran :
   les libellés qui changent d'un mode à l'autre sont dans VOC, lus par voc(). Les identifiants internes ne changent pas. */
const isKanban = () => typeof S !== 'undefined' && !!S && !!S.jmode && S.jmode.mode === 'kanban';
const VOC = {
  scrum: { menu: 'Sprint', suivi: 'Suivi du sprint', suiviShort: 'Suivi', review: 'Sprint review', reviewShort: 'Review', next: 'Prochain sprint', cur: 'Sprint en cours',
    iter: 'sprint', iters: 'sprints', perIter: 'par sprint', vel: 'Vélocité', reviewOf: 'la sprint review du', readyTitle: 'Prochain sprint : est-il prêt ?' },
  kanban: { menu: 'Flux', suivi: 'Suivi du flux', suiviShort: 'Suivi du flux', review: 'Revue de période', reviewShort: 'Revue', next: 'Prêt à tirer', cur: 'Période en cours',
    iter: 'période', iters: 'périodes', perIter: 'par semaine', vel: 'Débit', reviewOf: 'la revue de la', readyTitle: 'Prêt à tirer : le haut du backlog est-il prêt ?' },
};
const voc = k => VOC[isKanban() ? 'kanban' : 'scrum'][k];

/* Notifications en bas à droite : TOAST_MAX au plus (les succès les plus anciens partent d'abord) ;
   un message identique déjà affiché est relancé (durée, place du plus récent) au lieu d'être répété ;
   les erreurs restent plus longtemps et se ferment au clic. */
const TOAST_MAX = 3, TOAST_MS = { ok: 3000, '': 4000, err: 10000 };
function toast(msg, cls = '') {
  const box = $('#toast'); msg = String(msg);
  let d = [...box.children].find(x => x._msg === msg && x._cls === cls);
  if (!d) {
    d = document.createElement('div');
    d._msg = msg; d._cls = cls; if (cls) d.className = cls;
    const t = document.createElement('span'); t.className = 'toast-msg'; t.textContent = msg; d.appendChild(t);
    if (cls === 'err') {
      d.setAttribute('role', 'alert');
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'toast-close'; x.textContent = '×'; x.title = 'Fermer ce message';
      x.setAttribute('aria-label', 'Fermer ce message');
      d.appendChild(x);
      d.addEventListener('click', () => d.remove());
    }
  }
  clearTimeout(d._t);
  box.appendChild(d);   // le plus récent en bas
  d._t = setTimeout(() => d.remove(), TOAST_MS[cls] || TOAST_MS['']);
  while (box.children.length > TOAST_MAX) {
    const old = [...box.children].filter(x => x !== d);
    (old.find(x => x._cls !== 'err') || old[0]).remove();
  }
}
// Ajuste un export à la largeur de la page imprimée (variable --fit) ; inséré tel quel dans les exports HTML
function exportFit(d) { var f = d.querySelector('.fit'); if (f) d.documentElement.style.setProperty('--fit', Math.min(1, 1040 / (f.scrollWidth || 1))); }
// Ouvre un export HTML dans un nouvel onglet et lance l'impression. La page ouverte (blob:) hérite de la politique
// de sécurité du contenu de Prism, qui y bloquerait le script en ligne de l'export : il est retiré, et l'ajustement
// et l'impression sont lancés d'ici (même origine).
function printDoc(html) {
  const w = window.open(URL.createObjectURL(new Blob([html.replace(/<script>[\s\S]*?<\/script>/g, '')], { type: 'text/html' })), '_blank');
  if (!w) { toast('Autorisez les fenêtres pop-up pour imprimer', 'err'); return; }
  const t = setInterval(() => {
    let ready = false;
    try { if (w.closed) return clearInterval(t); ready = w.location.protocol === 'blob:' && w.document.readyState === 'complete'; } catch (e) { return clearInterval(t); }
    if (!ready) return;
    clearInterval(t);
    w.addEventListener('beforeprint', () => exportFit(w.document));
    exportFit(w.document);
    setTimeout(() => { try { w.print(); } catch (e) {} }, 300);
  }, 100);
}
// Plein écran du navigateur pour un mode présentation (Refinement, séances de planning et de review) ; sinon, le calque couvre la fenêtre
function fullscreenOn() { const el = document.documentElement; if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().catch(() => {}); }
function fullscreenOff() { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); }
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); });

function exportDoc(title, inner, extraCSS = '') {
  const sheet = [...document.styleSheets].find(s => /prism\.css$/.test(s.href || '')) || document.styleSheets[0];
  const css = [...sheet.cssRules].map(r => r.cssText).join('\n');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><style>${css}
body{padding:24px;background:var(--panel)} .xhead{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:16px}
.xhead h1{margin:0;font-size:var(--t-2xl);font-family:var(--font-title)} ${extraCSS}
@media print{body{padding:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}.tl-scroll,.sm-scroll,.board{overflow:visible}@page{size:landscape;margin:10mm}.fit{zoom:var(--fit,1)}}
</style></head><body><div class="xhead"><h1>${esc(title)}</h1><span class="muted">Mise à jour du ${frDate(todayS())}</span></div>
<div class="fit">${inner}</div>
<script>(function(){var fit=function(){(${exportFit})(document);};window.addEventListener('beforeprint',fit);})();<\/script>
</body></html>`;
}

/* ------------------ Défilement pendant un glisser-déposer ------------------ */
// Le glisser-déposer HTML5 ne fait pas défiler la page de lui-même : son bord haut est caché par le bandeau collant, et sous
// Windows la molette reste sans effet pendant le glisser. dragScroll(box), appelée au dragstart, fait défiler la fenêtre quand
// le pointeur approche du haut (sous le bandeau) ou du bas de la vue, et box (conteneur à défilement horizontal, facultatif)
// près de ses bords gauche et droit, d'autant plus vite que le pointeur est près du bord. Le pointeur est suivi par dragover :
// sans dragover depuis 0,3 s (pointeur hors de la fenêtre), rien ne défile. Arrêt au dépôt ou à l'abandon (dragend).
const DRAG_EDGE = 80, DRAG_SPEED = 28;   // largeur de la zone sensible (px), défilement maximal par image (px)
let dragScrollStop = null;
function dragScroll(box) {
  if (dragScrollStop) dragScrollStop();
  let x = 0, y = 0, seen = false, last = Date.now(), raf = 0;   // seen : position connue (premier dragover reçu)
  const speed = d => d >= DRAG_EDGE ? 0 : Math.ceil(DRAG_SPEED * ((DRAG_EDGE - Math.max(d, 0)) / DRAG_EDGE) ** 2);
  const step = (lo, hi) => speed(lo) ? -speed(lo) : speed(hi);   // vers le début près du bord bas de la plage, sinon vers la fin
  const over = e => { x = e.clientX; y = e.clientY; seen = true; last = Date.now(); };
  const tick = () => {
    const idle = Date.now() - last;
    if (idle > 10000) return stop();   // sécurité : glisser perdu sans dragend
    if (seen && idle < 300) {
      const head = $('header.top'), top = head ? Math.max(0, head.getBoundingClientRect().bottom) : 0;
      const dy = step(y - top, window.innerHeight - y);
      if (dy) window.scrollBy(0, dy);
      if (box && box.isConnected && box.scrollWidth > box.clientWidth) {
        const r = box.getBoundingClientRect();
        if (y >= r.top && y <= r.bottom) { const dx = step(x - r.left, r.right - x); if (dx) box.scrollLeft += dx; }
      }
    }
    raf = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(raf); dragScrollStop = null;
    document.removeEventListener('dragover', over, true);
    ['drop', 'dragend'].forEach(ev => document.removeEventListener(ev, stop, true));
  };
  document.addEventListener('dragover', over, true);
  ['drop', 'dragend'].forEach(ev => document.addEventListener(ev, stop, true));
  dragScrollStop = stop; raf = requestAnimationFrame(tick);
}

/* ------------------------- Libellés des champs -------------------------- */
/* Un libellé de formulaire (<label class="f">) sans « for » est relié au champ qui le suit immédiatement (input, select,
   textarea) : le champ prend le libellé comme nom accessible et un clic sur le libellé y place le focus. Les gabarits
   n'ont donc pas à répéter des paires for / id ; un libellé suivi d'autre chose (groupe de cases, texte) est laissé tel quel. */
let fieldSeq = 0;
function linkLabels(root) {
  if (!root || root.nodeType !== 1) return;
  const list = root.matches('label.f:not([for])') ? [root] : $$('label.f:not([for])', root);
  list.forEach(l => {
    if (l.control) return;   // champ déjà imbriqué dans le libellé
    const f = l.nextElementSibling;
    if (!f || !f.matches('input:not([type="hidden"]), select, textarea')) return;
    if (!f.id) f.id = 'fld-' + (++fieldSeq);
    l.htmlFor = f.id;
  });
}
linkLabels(document.body);
new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(linkLabels))).observe(document.body, { childList: true, subtree: true });

/* ------------------------------- Modales ------------------------------- */
/* Accessibilité : la fenêtre porte son titre comme nom (aria-labelledby), prend le focus à l'ouverture (premier champ,
   sinon le bouton le moins engageant : « Annuler », « Fermer »), le garde (Tab et Maj+Tab bouclent), rend inerte tout ce
   qui est dessous, et rend le focus au déclencheur à la fermeture (ou au contenu principal s'il a disparu). */
let modalSeq = 0;
const MODAL_UNDER = ['header.top', '#app-alerts', '#view', '#drawer-root'];
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
// Éléments focalisables visibles d'un conteneur, dans l'ordre du document
function focusables(box) {
  return $$(FOCUSABLE, box).filter(el => !el.closest('[inert], [hidden]') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
}
// Tab et Maj+Tab bouclent dans « box » (fenêtre modale, séance plein écran) : renvoie true si la touche a été prise en charge
function trapTab(e, box) {
  if (e.key !== 'Tab' || !box) return false;
  const f = focusables(box); if (!f.length) { e.preventDefault(); return true; }
  const i = f.indexOf(document.activeElement), first = f[0], last = f[f.length - 1];
  if (i < 0) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return true; }
  if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); first.focus(); return true; }
  if (e.shiftKey && i === 0) { e.preventDefault(); last.focus(); return true; }
  return false;
}
// Seule la fenêtre du dessus reste atteignable ; sans fenêtre, tout redevient actif
function modalInert() {
  const backs = $$('#modal-root .modal-back'), top = backs[backs.length - 1];
  MODAL_UNDER.forEach(sel => { const el = $(sel); if (el) el.inert = !!top; });
  backs.forEach(b => { b.inert = b !== top; });
}
function modalFocusFirst(root) {
  const field = focusables($('.body', root)).find(el => el.matches('input, select, textarea, [contenteditable="true"]'));
  const btns = $$('footer button', root);
  const el = field || btns.find(b => !/\b(primary|danger)\b/.test(b.className)) || btns[0] || focusables(root)[0];
  if (el) el.focus();
}
function modalRestore(prev) {
  const view = $('#view');
  const back = () => { if (!view) return; if (!view.hasAttribute('tabindex')) view.tabIndex = -1; view.focus({ preventScroll: true }); };
  if (prev && prev.isConnected && !prev.closest('[inert]')) prev.focus({ preventScroll: true });
  else if (!$('#modal-root .modal-back')) back();
  // Le déclencheur peut être redessiné juste après la fermeture (render) : le focus ne reste pas perdu sur la page
  setTimeout(() => { if ((!document.activeElement || document.activeElement === document.body) && !$('#modal-root .modal-back')) back(); }, 0);
}
function modal(title, html, buttons = [{ label: 'Fermer' }], onClose) {
  const root = document.createElement('div');
  const tid = 'modal-t-' + (++modalSeq);
  const prev = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
  root.className = 'modal-back';
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="${tid}"><header id="${tid}">${esc(title)}</header><div class="body">${html}</div><footer></footer></div>`;
  let closed = false;
  const close = () => { if (closed) return; closed = true; root.remove(); modalInert(); modalRestore(prev); if (onClose) onClose(); };
  buttons.forEach(b => {
    const el = document.createElement('button');
    el.className = 'btn ' + (b.cls || ''); el.textContent = b.label;
    el.onclick = async () => { if (b.act) { const r = await b.act(); if (r === false) return; } close(); };
    $('footer', root).appendChild(el);
  });
  root.addEventListener('mousedown', e => { if (e.target === root) close(); });
  root.addEventListener('keydown', e => trapTab(e, $('.modal', root)));
  root._close = close;
  $('#modal-root').appendChild(root);
  modalInert(); modalFocusFirst(root);
  return root;
}
function confirmBox(msg) {
  // Réponse donnée à la fermeture, une fois la page redevenue active : l'appelant peut y poser le focus
  return new Promise(res => {
    let yes = false;
    modal('Confirmation', `<p style="white-space:pre-wrap">${esc(msg)}</p>`, [
      { label: 'Annuler' },
      { label: 'Confirmer', cls: 'primary', act: () => { yes = true; } },
    ], () => res(yes));
  });
}

/* En-tête commun des onglets (l'Accueil garde son bandeau) : titre, phrase d'explication, actions de la page,
   et l'aide « Comment ça marche ? » toujours au même endroit, en haut à droite.
   o = { title (texte, échappé ici) ou titleHtml, sub (HTML déjà échappé), actions (HTML), help (bouton d'aide), extra (HTML sous l'explication),
       topClass (classe ajoutée à la ligne du titre) } */
/* Tuile d'indicateur des onglets, même ossature que celles de l'Accueil : libellé, chiffre clé (HTML déjà échappé), visuel
   facultatif (homeBar / homeStack, accueil.js) et phrase de pied ; cls 'bad' : à regarder (toujours dit aussi par une icône). */
const statTile = (label, value, viz = '', sub = '', cls = '') => `<div class="tile${cls ? ' ' + cls : ''}"><span class="tile-l">${label}</span><span class="tile-v">${value}</span>${viz}${sub ? `<span class="tile-s">${sub}</span>` : ''}</div>`;
/* État vide : une phrase qui dit pourquoi (texte déjà échappé) et, au plus, une action de sortie (HTML d'un bouton data-act). */
const emptyBlock = (text, act = '') => `<div class="empty-state" role="status">${ico('info')}<p>${text}</p>${act}</div>`;
function pageHead(o) {
  return `<section class="panel page-head">
    <div class="page-head-top${o.topClass ? ' ' + o.topClass : ''}">${o.titleHtml || `<h2>${esc(o.title)}</h2>`}<span class="grow"></span>${o.actions ? `<div class="page-head-act">${o.actions}</div>` : ''}${o.help || ''}</div>
    ${o.sub ? `<p class="sub page-head-sub">${o.sub}</p>` : ''}${o.extra || ''}
  </section>`;
}
// Onglet qui a besoin du backlog Jira, pas encore lu : son en-tête, puis l'invitation à connecter Jira
const pageNeedJira = o => pageHead(o) + `<section class="panel">${needJira()}</section>`;
