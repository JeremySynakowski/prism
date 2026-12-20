/* Prism — Recherche globale (palette de commandes) : Ctrl + K ou bouton de la loupe dans le bandeau.
   Retrouve en quelques frappes un onglet, un ticket, une fiche, un entretien, un élément du plan d'exploration, une release, un sprint,
   un indicateur, une décision, une tâche, un document, et y va en réutilisant les fonctions d'ouverture de chaque onglet.
   L'index est calculé à l'ouverture, à partir de l'état en mémoire : jamais stocké dans S ni dans les sauvegardes, aucun appel réseau
   (ni Jira, ni IA). Entretiens : pseudonyme et thèmes seulement, jamais le contenu des propos. */
'use strict';

const PAL_CAP = 8;                    // résultats affichés par groupe
const PAL_RECENT = 'opo-palette-recent';   // derniers éléments ouverts (localStorage, confort de ce poste : jamais dans S)
const PAL_RECENT_MAX = 6;
// Groupes, dans l'ordre d'affichage : [clé, libellé, icône]
const PAL_GROUPS = [
  ['tab', 'Onglets', 'go'], ['issue', 'Tickets Jira', 'note'], ['fiche', 'Fiches de cadrage', 'edit'], ['plan', 'Plan d’exploration', 'idea'],
  ['itw', 'Entretiens', 'user'], ['rel', 'Releases', 'flag'], ['sprint', 'Sprints', 'diamond'], ['met', 'Indicateurs', 'chart'],
  ['dec', 'Décisions', 'note'], ['todo', 'À faire', 'check'], ['doc', 'Documents', 'docs'], ['act', 'Actions', 'right'],
];
const PAL = { root: null, idx: [], list: [], cur: 0, prev: null, q: '' };

// Sans casse ni accents : « Réglages » se trouve avec « reglages »
const palNorm = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const palItem = (grp, id, label, sub, go, lead = '', more = '') => ({ grp, id: grp + ':' + id, label: String(label || ''), sub: sub || '', lead, go,
  nl: palNorm(label), nk: palNorm(lead), hay: palNorm([lead, label, more].join(' ')) });

/* ------------------------------ Index ------------------------------ */
// Texte d'un bouton du bandeau, sans le libellé court du menu courant ni la flèche
const palBtnText = b => { const c = b.cloneNode(true); $$('.cur, svg', c).forEach(x => x.remove()); return c.textContent.replace(/\s+/g, ' ').trim(); };
function palTabs() {
  return $$('nav.tabs button[data-tab]').filter(b => !b.hidden).map(b => {
    const g = b.closest('.tab-group'), gl = g ? palBtnText($('.tab-group-btn', g)) : '';
    return palItem('tab', b.dataset.tab, palBtnText(b), gl ? 'Menu ' + gl : 'Onglet', () => go(b.dataset.tab), '', gl);
  }).concat(palItem('tab', 'config', 'Configuration', 'Engrenage du bandeau', () => go('config'), '', 'réglages jira'),
    // Chaque section de la page Configuration (reglages.js), ouverte directement
    cfgSections().map(x => palItem('tab', 'cfg-' + x.id, x.title, 'Configuration', () => cfgOpen(x.id), '', 'configuration réglages')));
}
const PAL_SPRINT = { active: 'en cours', future: 'à venir', closed: 'terminé' };
const PAL_SOURCES = [
  palTabs,
  () => Object.values(S.issues).map(i => palItem('issue', i.key, i.summary || i.key, [i.type, i.status].filter(Boolean).join(' · '), () => openDrawer(i.key), i.key)),
  () => S.discovery.map(f => palItem('fiche', f.id, discTitle(f) || 'Sans titre', (DISC_STATUS.find(s => s[0] === f.status) || [0, ''])[1], () => discOpen(f.id))),
  () => {
    const many = S.opp.plans.length > 1, out = [];
    S.opp.plans.forEach(p => p.nodes.forEach(n => {
      const where = many ? ' · ' + short(oppPlanLabel(p), 40) : '';
      out.push(palItem('plan', n.id, n.text, (n.kind === 'idea' ? 'Idée' : 'Problème') + where, () => oppReveal(n)));
      if (n.kind === 'idea') n.fiches.forEach(fid => { const f = oppFicheOf(fid); if (f) out.push(palItem('plan', 't' + fid, oppTitle(f), `Test de l’idée « ${short(n.text, 40)} »` + where, () => oppShow(fid))); });
    }));
    return out;
  },
  () => {
    const th = new Map();   // entretien → libellés de ses thèmes
    itwThemes().forEach(t => t.itws.forEach(x => { if (!th.has(x)) th.set(x, []); th.get(x).push(t.label); }));
    return S.interviews.map(x => { const t = th.get(x) || []; return palItem('itw', x.id, itwLabel(x), t.length ? 'Thèmes : ' + t.slice(0, 3).join(', ') : '', () => itwOpen(x.id), '', t.join(' ')); });
  },
  () => S.slices.map(r => palItem('rel', r.id, r.name, r.delivered ? 'livrée le ' + frDate(r.delivered) : r.date ? 'prévue le ' + frDate(r.date) : 'sans date', () => go('releases'))),
  () => isKanban() ? [] : [...sprintIndex().values()].map(s => palItem('sprint', s.name, s.name, (PAL_SPRINT[s.state] || s.state || '') + (s.end ? ' · fin le ' + frDate(s.end) : ''),
    () => s.state === 'closed' ? rvOpen(s.name) : s.state === 'future' ? plOpen(s.name) : go('suivi'))),
  () => [
    ...metCalcOn().filter(m => !metSetting(m.id).hidden).map(m => palItem('met', m.id, m.label, (MET_SHORT[m.persp] || '') + ' · calculé', () => homeMetGo(m.persp), '', m.question)),
    ...S.metrics.items.filter(x => !x.archived).map(x => palItem('met', 'item:' + x.id, x.name, (MET_SHORT[x.persp] || '') + ' · saisi', () => homeMetGo(x.persp))),
  ],
  () => S.metrics.decisions.map(d => {
    const m = MET_CALC.find(c => c.id === d.metric) || null, it = String(d.metric).startsWith('item:') ? metItem(String(d.metric).slice(5)) : null;
    return palItem('dec', d.id, short(d.text, 90), [d.date && frDate(d.date), m ? m.label : it ? it.name : 'indicateur disparu'].filter(Boolean).join(' · '), () => homeMetGo('tools'), '', d.text);
  }),
  () => S.todo.items.filter(x => !x.done).map(x => palItem('todo', x.id, x.text, x.due ? 'pour le ' + frDate(x.due) : '', () => go('home'))),
  () => S.docs.map(d => palItem('doc', d.id, d.name, d.key || '', () => previewDoc(d))),
  () => [
    palItem('act', 'theme', 'Changer de thème (clair ou sombre)', 'Action', () => toggleTheme()),
    palItem('act', 'health', 'Santé du backlog', 'Action · ouvre le panneau', () => openHealth()),
    palItem('act', 'changes', 'Changements depuis la dernière lecture', 'Action · ouvre le panneau', () => openChanges()),
    isKanban() ? palItem('act', 'sprint', 'Prêt à tirer : le haut du backlog et la Definition of Ready', 'Action · ouvre le panneau', () => openSprint())
      : palItem('act', 'sprint', 'Prochain sprint : charge et Definition of Ready', 'Action · ouvre le panneau', () => openSprint()),
    palItem('act', 'about', 'À propos de Prism', 'Action', () => aboutPrism()),
    ...(teamsLive().length > 1 ? [palItem('act', 'teams', 'Vue d’ensemble des équipes', 'Action · une carte par équipe', () => go('teams'))] : []),
    ...teamsLive().filter(t => t.id !== TEAM).map(t => palItem('act', 'team:' + t.id, 'Changer d’équipe : ' + teamName(t), 'Action · recharge Prism sur cette équipe', () => teamGo(t.id))),
  ],
];
// Un module en échec (donnée abîmée) ne prive pas des autres
function palIndex() { return PAL_SOURCES.flatMap(f => { try { return f(); } catch (e) { return []; } }); }

/* ------------------------------ Recherche ------------------------------ */
// Rang d'une réponse : 0 = commence par la saisie, 1 = début d'un mot, 2 = ailleurs (la clé exacte d'un ticket passe avant : -1)
function palRank(it, toks, q) {
  if (it.nk && it.nk === q) return -1;
  const t = toks[0];
  if (it.nl.startsWith(t) || (it.nk && it.nk.startsWith(t))) return 0;
  return (' ' + it.nl).includes(' ' + t) || (' ' + it.nk).includes(' ' + t) ? 1 : 2;
}
// Résultats pour une saisie : [{ grp, items (au plus PAL_CAP), total }] dans l'ordre des groupes
function palSearch(idx, query) {
  const q = palNorm(query), toks = q.split(' ').filter(Boolean);
  if (!toks.length) return [];
  const by = new Map();
  idx.forEach(it => { if (toks.every(t => it.hay.includes(t))) { if (!by.has(it.grp)) by.set(it.grp, []); by.get(it.grp).push({ it, r: palRank(it, toks, q) }); } });
  return PAL_GROUPS.filter(g => by.has(g[0])).map(g => {
    const l = by.get(g[0]).sort((a, b) => a.r - b.r);   // tri stable : l'ordre d'origine départage
    return { grp: g[0], items: l.slice(0, PAL_CAP).map(x => x.it), total: l.length };
  });
}
function palRecent() { try { const v = JSON.parse(localStorage.getItem(PAL_RECENT)); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; } }
function palRecentAdd(id) { try { localStorage.setItem(PAL_RECENT, JSON.stringify([id, ...palRecent().filter(x => x !== id)].slice(0, PAL_RECENT_MAX))); } catch { /* stockage indisponible : rien n'est mémorisé */ } }
const PAL_QUICK = ['tab:home', 'tab:wsjf', 'tab:roadmap', 'tab:planning', 'tab:pilot', 'tab:docs'];
// Sans saisie : les derniers éléments ouverts (ceux qui existent encore), puis des raccourcis
function palStart(idx) {
  const by = new Map(idx.map(it => [it.id, it])), rec = palRecent().map(id => by.get(id)).filter(Boolean), quick = PAL_QUICK.map(id => by.get(id)).filter(Boolean);
  return [rec.length ? { grp: '@recent', label: 'Récents', items: rec, total: rec.length } : null, { grp: '@quick', label: 'Accès rapide', items: quick, total: quick.length }].filter(x => x && x.items.length);
}

/* ------------------------------ Affichage ------------------------------ */
const palGrp = k => PAL_GROUPS.find(g => g[0] === k) || [k, k, 'go'];
function palRender() {
  const q = $('#pal-q').value, groups = palNorm(q) ? palSearch(PAL.idx, q) : palStart(PAL.idx);
  PAL.list = groups.flatMap(g => g.items); PAL.q = q;
  if (PAL.cur >= PAL.list.length) PAL.cur = 0;
  let n = 0;
  const html = groups.map(g => {
    const meta = g.grp.startsWith('@'), gi = meta ? ['', g.label, ''] : palGrp(g.grp), gid = 'pal-g-' + (meta ? g.grp.slice(1) : g.grp);
    const rows = g.items.map(it => {
      const k = n++;
      return `<div class="pal-o${k === PAL.cur ? ' on' : ''}" role="option" id="pal-o-${k}" data-i="${k}" aria-selected="${k === PAL.cur}">${ico(palGrp(it.grp)[2])}<span class="pal-t">${it.lead ? `<b class="pal-k">${esc(it.lead)}</b> ` : ''}${esc(it.label)}${it.sub ? `<span class="pal-s">${esc(it.sub)}</span>` : ''}</span>${ico('go')}</div>`;
    }).join('');
    const rest = g.total - g.items.length, more = rest > 0 ? `<div class="pal-more" aria-hidden="true">+ ${rest} autre${rest > 1 ? 's' : ''} : précisez la recherche</div>` : '';
    return `<div role="group" aria-labelledby="${gid}" class="pal-g"><div class="pal-gh" id="${gid}">${meta ? '' : ico(gi[2])}${esc(gi[1])}${rest > 0 ? ` <span class="pal-n">(${g.total})</span>` : ''}</div>${rows}${more}</div>`;
  }).join('');
  $('#pal-list').innerHTML = html || `<p class="pal-none">Aucun résultat pour « ${esc(q.trim())} ». Essayez un autre mot, ou une partie de la clé d’un ticket.</p>`;
  $('#pal-q').setAttribute('aria-activedescendant', PAL.list.length ? 'pal-o-' + PAL.cur : '');
  $('#pal-live').textContent = !palNorm(q) ? '' : PAL.list.length ? `${plural(groups.reduce((a, g) => a + g.total, 0), 'résultat')} dans ${plural(groups.length, 'groupe')}` : 'Aucun résultat';
}
function palMove(k, scroll = true) {
  if (!PAL.list.length) return;
  PAL.cur = (k + PAL.list.length) % PAL.list.length;
  $$('.pal-o', PAL.root).forEach(o => { const on = +o.dataset.i === PAL.cur; o.classList.toggle('on', on); o.setAttribute('aria-selected', String(on)); if (on && scroll) o.scrollIntoView({ block: 'nearest' }); });
  $('#pal-q').setAttribute('aria-activedescendant', 'pal-o-' + PAL.cur);
}
function palOpen() {
  if (PAL.root) return $('#pal-q').focus();
  if ($('#modal-root .modal-back')) return;   // une boîte de dialogue est ouverte : on ne l'empile pas
  PAL.prev = document.activeElement; PAL.idx = palIndex(); PAL.cur = 0;
  const root = document.createElement('div'); root.className = 'pal-back'; root.id = 'pal-back';
  root.innerHTML = `<div class="pal" role="dialog" aria-modal="true" aria-label="Recherche dans Prism">
    <div class="pal-top">${ico('search')}<input id="pal-q" type="text" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list" aria-activedescendant="" autocomplete="off" spellcheck="false" aria-label="Rechercher dans Prism" placeholder="Rechercher un ticket, une fiche, un onglet…">
      <button type="button" class="hdr-ico" id="pal-x" aria-label="Fermer la recherche" title="Fermer (Échap)">${ico('x')}</button></div>
    <div class="pal-list" id="pal-list" role="listbox" aria-label="Résultats"></div>
    <div class="pal-foot"><span><kbd>Flèches</kbd> choisir</span><span><kbd>Entrée</kbd> ouvrir</span><span><kbd>Échap</kbd> fermer</span><span class="grow"></span><span>Recherche sur ce poste : rien n’est envoyé</span></div>
    <div class="sr-only" id="pal-live" role="status" aria-live="polite"></div></div>`;
  document.body.appendChild(root); PAL.root = root;
  root.addEventListener('mousedown', e => { if (e.target === root) palClose(true); });
  root.addEventListener('click', e => {
    if (e.target.closest('#pal-x')) return palClose(true);
    const o = e.target.closest('.pal-o'); if (o) palGo(PAL.list[+o.dataset.i]);
  });
  root.addEventListener('mouseover', e => { const o = e.target.closest('.pal-o'); if (o && +o.dataset.i !== PAL.cur) palMove(+o.dataset.i, false); });
  root.addEventListener('input', () => { PAL.cur = 0; palRender(); });
  root.addEventListener('keydown', palDialogKey);
  palRender(); $('#pal-q').focus();
}
function palClose(restore) {
  if (!PAL.root) return;
  PAL.root.remove(); PAL.root = null; PAL.idx = []; PAL.list = [];
  const p = PAL.prev; PAL.prev = null;
  if (restore && p && p.isConnected && p.focus) p.focus();
}
function palGo(it) {
  if (!it) return;
  palRecentAdd(it.id); palClose(false);
  it.go();
}
// Clavier dans la boîte : flèches, Entrée, Échap ; Tab reste entre la saisie et le bouton Fermer
function palDialogKey(e) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return palClose(true); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); return palMove(PAL.cur + (e.key === 'ArrowDown' ? 1 : -1)); }
  if (e.key === 'Enter' && e.target.id === 'pal-q') { e.preventDefault(); return palGo(PAL.list[PAL.cur]); }
  if (e.key === 'Tab') {
    const f = [$('#pal-q'), $('#pal-x')], i = f.indexOf(document.activeElement);
    e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
  }
}
// Ctrl + K (Cmd + K sur Mac) : ouvre ou ferme la recherche, sauf dans un texte enrichi (contenteditable) ou un champ qui garde ce raccourci (data-no-palette)
function palKey(e) {
  if (e.key.toLowerCase() !== 'k' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.defaultPrevented) return;
  const t = e.target;
  if (t && t.closest && t.closest('[contenteditable=""], [contenteditable="true"], [data-no-palette]')) return;
  e.preventDefault();
  if (PAL.root) palClose(true); else palOpen();
}
