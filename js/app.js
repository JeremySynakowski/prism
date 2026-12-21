/* Prism — Navigation, rendu, actions et événements, démarrage (chargé en dernier). */
'use strict';

/* =====================================================================
   Navigation et rendu
   ===================================================================== */
let tab = 'home';   // page d'arrivée (Configuration, section Connexion, tant que le backlog n'a pas été lu)
let drawerKey = null;
let tlScroll = null;
let lastModel = null;
const filters = { q: '' };
// Anciens onglets Jira et Réglages : page Configuration, sur leur section d'arrivée (reglages.js)
function go(t) { if (CFG_HOME[t]) { CFG.sec = CFG_HOME[t]; t = 'config'; } tab = t; render(); window.scrollTo(0, 0); }
function render() {
  if (SEA.kind && SEA.kind !== tab) { seaReset(); fullscreenOff(); }   // changement d'onglet pendant une présentation : elle se ferme
  invalidateModel();
  if (tab === 'planning' && isKanban()) tab = 'suivi';   // équipe Kanban : pas de sprint planning (kanban.js)
  vocPaint();
  // Onglet affiché : couleur (classe on) et, pour les lecteurs d'écran, aria-current="page"
  $$('nav.tabs button[data-tab]').forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  const cfgB = $('#cfg-btn'); cfgB.classList.toggle('on', tab === 'config'); if (tab === 'config') cfgB.setAttribute('aria-current', 'page'); else cfgB.removeAttribute('aria-current');
  $$('nav.tabs .tab-group').forEach(g => {
    const cur = $(`[data-tab="${tab}"]`, g);
    g.classList.toggle('on', !!cur); $('.tab-group-btn', g).classList.toggle('on', !!cur);
    $('.cur', g).textContent = cur ? cur.dataset.short : '';
  });
  if (tab !== 'teams') TU.loaded = false;   // la page « Équipes » relit l'état enregistré des équipes à chaque ouverture (equipes.js)
  paintSync(); paintHealth(); pcPaint(); teamPaint();
  const v = $('#view');
  v.innerHTML = VIEWS[tab]();
  if (BIND[tab]) BIND[tab](v);
  topH();
}
// Hauteur du bandeau : les en-têtes de tableau collants (prévision de release) se placent dessous (--top-h)
function topH() { const h = $('header.top'); if (h) document.documentElement.style.setProperty('--top-h', h.offsetHeight + 'px'); }
window.addEventListener('resize', topH);
function needJira() {
  return `<div class="empty">Aucun ticket Jira pour l’instant.<br><br>
    <button class="btn primary" data-act="goto" data-tab="jira">Connecter Jira et lire le backlog</button></div>`;
}

/* ------------------------------- Actions ------------------------------- */
const ACT = {
  'open': a => openDrawer(a.dataset.key),
  'changes': () => openChanges(),
  'chg-scope': a => { S.settings.changes.scope = a.dataset.v; save(); renderDrawer(); },
  'health': () => openHealth(),
  'palette': () => palOpen(),
  'sprint': () => openSprint(),
  'pl-open': a => plOpen(a.dataset.name),
  'pl-new': () => plNew(),
  'pl-more': () => { PL.more++; render(); },
  'prep-more': a => { PREP.more[a.dataset.col] = (PREP.more[a.dataset.col] || 0) + 1; render(); },
  'pl-jira': () => plFromJira(),
  'pl-goal-jira': () => plGoalJira(),
  'pl-commit': () => plCommit(),
  'pl-reopen': () => plReopen(),
  'pl-sync': () => plSyncNow(),
  'pl-add': a => plAdd(a.dataset.key || ($('#pl-add') || {}).value),
  'pl-remove': a => plToggle(a.dataset.key, false),
  'pl-copy': () => plCopy(),
  'pl-del': () => plDelete(),
  'pl-help': a => plHelp(a.dataset.sec),
  'su-help': a => suHelp(a.dataset.sec),
  'kb-flow-help': a => kbFlowHelp(a.dataset.sec),
  'rv-open': a => rvOpen(a.dataset.name),
  'rv-verdict': a => { rvVerdict(a.dataset.v); if (SEA.kind) { const b = $(`#sea [data-act="rv-verdict"][data-v="${a.dataset.v}"]`); if (b) b.focus(); } },
  'sea-start': a => seaStart(a.dataset.kind),
  'sea-off': () => seaOff(),
  'sea-prev': () => seaStep(-1),
  'sea-next': () => seaStep(1),
  'sea-goto': a => seaGo(+a.dataset.i),
  'sea-demo': a => seaDemo(SEA.demo + +a.dataset.d),
  'sea-demo-go': a => seaDemo(+a.dataset.i),
  'sea-copy': () => seaCopy(),
  'sea-export': () => seaExport(),
  'sea-print': () => seaPrint(),
  'sea-validate': () => seaValidate(),
  'rv-fb-add': () => rvFbAdd(),
  'rv-fb-del': a => { rvFbDel(a.dataset.id); if (SEA.kind) { const t = $('#rv-fb-text'); if (t) t.focus(); } },
  'rv-carry': a => rvCarry(a.dataset.key, a.dataset.c),
  'rv-copy': () => rvCopy(),
  'rv-dec-pick': a => rvDecPick(a.dataset.key),
  'rv-dec-add': () => rvDecAdd(),
  'rv-validate': () => rvValidate(),
  'rv-reopen': () => rvReopen(),
  'rv-unit': a => rvUnit(a.dataset.u),
  'su-unit': a => suUnit(a.dataset.u),
  'met-help': a => metHelp(a.dataset.sec),
  'met-set': a => metEdit(a.dataset.id),
  'met-cancel': () => { MET_UI.edit = null; MET_UI.read = null; MET_UI.dec = null; render(); },
  'met-dec-new': a => metDecOpen(a.dataset.key),
  'met-dec-save': a => metDecSave(a.dataset.key),
  'met-dec-del': a => metDecDel(a.dataset.id),
  'met-dec-fold': () => metDecFold(),
  'met-read': a => { MET_UI.read = a.dataset.id; MET_UI.edit = null; render(); const v = $('#mr-v-' + a.dataset.id); if (v) v.focus(); },
  'met-new': () => metItemOpen(),
  'met-edit-item': a => metItemOpen(a.dataset.id),
  'met-arch': a => metArchive(a.dataset.id, true),
  'met-unarch': a => metArchive(a.dataset.id, false),
  'met-read-save': a => metReadSave(a.dataset.id),
  'met-read-del': a => metReadDel(a.dataset.id, a.dataset.date),
  'met-save': a => metSave(a.dataset.id),
  'met-detail': a => metDetail(a.dataset.id),
  'met-hide': a => metSet(a.dataset.id, { hidden: true }),
  'met-unhide': a => metSet(a.dataset.id, { hidden: false }),
  'met-seg': a => metSegSet(a.dataset.seg),
  'met-q': a => { const q = $('#met-q-' + a.getAttribute('aria-controls').slice(6)); if (!q) return; q.hidden = !q.hidden; a.setAttribute('aria-expanded', String(!q.hidden)); },
  'rv-help': a => rvHelp(a.dataset.sec),
  'hw-edit': () => homeEdit(false),
  'hw-edit-add': () => homeEdit(true),
  'hw-done': () => homeDone(),
  'hw-add-open': () => homeAddOpen(),
  'hw-add': a => homeAdd(a.dataset.id),
  'hw-del': a => homeDel(a.dataset.id),
  'hw-size': a => homeSize(a.dataset.id),
  'hw-reset': () => homeReset(),
  'hw-undo': () => homeUndo(),
  'hw-redo': () => homeRedo(),
  'hw-pre-open': () => homePreOpen(),
  'hw-preset': a => homePreset(a.dataset.id),
  'hw-save': () => homeSave(),
  'hw-saved-apply': a => homeSavedApply(a.dataset.id),
  'hw-saved-ren': a => homeSavedRename(a.dataset.id),
  'hw-saved-del': a => homeSavedDelete(a.dataset.id),
  'td-open': () => todoToggleForm(),
  'td-add': () => todoAdd(),
  'td-cancel': () => todoCancel(),
  'td-move': a => todoMove(a.dataset.id, a.dataset.to),
  'td-del': a => todoDel(a.dataset.id),
  'td-more': () => todoMore(),
  'td-done': () => todoDoneToggle(),
  'td-auto': a => todoAuto(a.dataset.id, a.dataset.do),
  'td-ref': a => todoRef(a.dataset.id),
  'td-disc': a => todoDisc(a.dataset.id, a.dataset.part),
  'health-settings': () => { closeDrawer(); cfgOpen('set-sante-du-backlog'); },
  'close-drawer': () => closeDrawer(),
  'goto': a => go(a.dataset.tab),
  'home-met': a => homeMetGo(a.dataset.persp),
  'filters-clear': () => { filters.q = ''; render(); },
  'wsjf-showdone': () => { S.settings.wsjf.showDone = true; save(); render(); },
  'wsjf-sort': a => { S.settings.wsjf.sort = a.dataset.v; save(); render(); },
  'wsjf-family': a => { S.settings.wsjf.family = a.dataset.v; save(); render(); },
  'wsjf-csv': () => wsjfCSV(),
  'wsjf-push': () => wsjfPush(),
  'wsjf-help': () => wsjfHelp(),
  'rm-set': a => { S.settings.roadmap[a.dataset.k] = a.dataset.v; if (a.dataset.k === 'scale') tlScroll = null; save(); render(); },
  'fc-settings': () => cfgOpen('fc-settings'),
  'rm-rank': () => { const r = S.settings.roadmap.rank; r.show = !r.show; save(); render(); },
  'rm-rank-set': a => { S.settings.roadmap.rank[a.dataset.k] = a.dataset.k === 'level' ? +a.dataset.v : a.dataset.v; save(); render(); },
  'rm-export': () => download(new Blob([roadmapExport()], { type: 'text/html' }), `roadmap-${todayS()}.html`),
  'rm-print': () => printDoc(roadmapExport()),
  'rm-help': a => rmHelp(a.dataset.sec),
  'rel-help': a => relHelp(a.dataset.sec),
  'tl-place': a => { const l = L(a.dataset.key), s = todayS(); l.start = s; l.end = addWorkDays(s, 40); save(); render(); },
  'ms-new': () => msModal(null),
  'ms-edit': a => msModal(S.milestones.find(m => m.id === a.dataset.ms)),
  'ms-versions': () => versionsToMilestones(),
  'rel-edit': a => relModal(a.dataset.id),
  'rel-close': a => relCloseModal(a.dataset.id),
  'rel-del': a => relSet(a.dataset.key, ''),
  'rel-hist': a => { relHistSet(a.getAttribute('aria-expanded') !== 'true'); render(); const b = $('[data-act="rel-hist"]'); if (b) b.focus({ preventScroll: true }); },
  'rel-reopen': async a => {
    const r = relById(a.dataset.id); if (!r || !relClosed(r)) return;
    if (!await confirmBox(`Rouvrir la release « ${r.name} » ?\nSa date de livraison (${frDate(r.delivered)}) est effacée : elle redevient ouverte, de nouveau prévue et ouverte aux rattachements. Rien n’est écrit dans Jira.`)) return;
    if (relSetDelivered(r, '')) { save(); render(); }
  },
  'rel-burn': a => { const id = a.dataset.id; if (!relBurnOpen.delete(id)) relBurnOpen.add(id); render(); },
  'sm-slices': () => slicesModal(),
  'sm-versions': () => slicesFromVersions(),
  'sm-auto': () => { Object.assign(S.settings.storymap, { act: null, step: null, levels: null }); save(); render(); },
  'sm-fold': a => { smToggleFold(a.dataset.fold); save(); render(); },
  'sm-levels': a => { S.settings.storymap.levels = +a.dataset.v; save(); render(); },
  'sm-steps': a => stepsModal(a.dataset.key),
  'sm-export': () => download(new Blob([storymapExport()], { type: 'text/html' }), `story-map-${todayS()}.html`),
  'sm-print': () => printDoc(storymapExport()),
  'dates-reset': () => { const l = L(drawerKey); delete l.start; delete l.end; save(); renderDrawer(); },
  'dep-add': () => { const v = $('#dep-add').value; if (!v) return; const l = L(drawerKey); l.deps = [...(l.deps || []), v]; save(); renderDrawer(); },
  'dep-del': a => { const l = L(drawerKey); l.deps = (l.deps || []).filter(x => x !== a.dataset.dep); save(); renderDrawer(); },
  'attach': () => $('#file-attach').click(),
  'pick-docs': () => $('#file-docs').click(),
  'doc-preview': a => previewDoc(S.docs.find(d => d.id === a.dataset.doc)),
  'doc-download': async a => { const d = S.docs.find(x => x.id === a.dataset.doc); try { download(await docBlob(d), d.name); } catch (e) { toast(e.message, 'err'); } },
  'doc-unlink': a => { S.docs.find(x => x.id === a.dataset.doc).key = null; save(); renderDrawer(); },
  'doc-delete': async a => {
    const d = S.docs.find(x => x.id === a.dataset.doc);
    if (!await confirmBox(`Supprimer le document « ${d.name} » ?`)) return;
    await DB.del('files', d.id); S.docs = S.docs.filter(x => x.id !== d.id); save(); render();
  },
  'jira-login': async () => { const t = $('#jira-token'), rem = $('#jira-remember'); if (await jiraLogin(t ? t.value.trim() : '', rem && rem.checked)) render(); },
  'jira-logout': async () => { await api('/api/jira/logout', { forget: false }); await jiraRefresh(); render(); toast('Déconnecté de Jira'); },
  'jira-forget': async () => { if (!await confirmBox('Se déconnecter et supprimer le token mémorisé sur ce poste ?')) return; await api('/api/jira/logout', { forget: true }); await jiraRefresh(); render(); toast('Token oublié', 'ok'); },
  'iv-go': () => ivAnalyze(),
  'iv-reset': async () => { if (IV.cur && !await confirmBox(`Réinitialiser l’écran ? Le ticket ${lvl1Label()}, la sélection de documents et le résultat affiché seront effacés.\nLes analyses enregistrées restent disponibles.`)) return; ivReset(); },
  'iv-aitest': () => ivAiTest(),
  'iv-cover': a => ivCover(Number(a.dataset.n)),
  'iv-cover-keep': () => ivCoverKeep(),
  'iv-cover-drop': () => ivCoverDrop(),
  'iv-story': a => ivStoryOp(a.dataset.op, Number(a.dataset.index), a),
  'iv-goto': a => ivSelect(Number(a.dataset.index), 'item'),
  'iv-step': a => ivStep(Number(a.dataset.dir), `[data-act="iv-step"][data-dir="${a.dataset.dir}"]`),
  'iv-accnext': () => ivAccNext(),
  'iv-filter': a => { IV.filter = a.dataset.f; render(); const f = $(`.iv-filter[data-f="${IV.filter}"]`); if (f) f.focus({ preventScroll: true }); },
  'iv-copyall': () => ivCopyAll(),
  'iv-csv': () => ivCsv(),
  'iv-open': a => ivOpen(a.dataset.k),
  'iv-finish': () => ivFinish(),
  'iv-link': a => ivLink(a.dataset.k),
  'iv-reopen': a => ivReopen(a.dataset.id),
  'ivc-view': a => ivcView(a.dataset.id),
  'ivc-copy': a => ivcCopy(a.dataset.id, +a.dataset.index, a.dataset.op),
  'iv-del': async a => { if (ivcOpenFor(a.dataset.k)) return toast('Découpage terminé : rouvrez-le avant de supprimer l’analyse', 'err'); if (!await confirmBox('Supprimer cette analyse enregistrée ?')) return; delete S.analyses[a.dataset.k]; if (IV.cur && IV.cur.featureKey === a.dataset.k) IV.cur = null; save(); render(); },
  'iv-adddoc': () => $('#file-ivdocs').click(),
  'qrej-open': () => openQrej(),
  'qrej-restore': a => qrejRestore(Number(a.dataset.index)),
  'iv-cut': a => { IV.input = a.dataset.key; IV.picked = {}; if (!IV.running) { const prev = analysesOf(a.dataset.key); IV.cur = prev ? Object.assign({}, prev, { stories: prev.stories.map(upgradeStory) }) : null; IV.msg = null; ivResetUi(); } drawerKey = null; $('#drawer-root').innerHTML = ''; go('invest'); },
  'disc-new': () => discNew(),
  'home-disc-new': () => { tab = 'discovery'; discNew(); window.scrollTo(0, 0); },
  'disc-sel': a => discSel(a.dataset.id),
  'disc-del': () => discDelete(),
  'disc-copy': () => discCopy(),
  'disc-cut': () => discCut(),
  'disc-validate': () => discValidate(),
  'disc-open': a => discOpen(a.dataset.id),
  'disc-rev-drop': a => discRevDrop(a.dataset.crit),
  'disc-pick': () => discPick(),
  'disc-unlink': () => discUnlink(),
  'disc-export': () => discExport(),
  'disc-import': () => $('#file-disc').click(),
  'disc-hyp-add': () => discHypAdd(),
  'disc-hyp-del': a => discHypDel(a.dataset.id),
  'disc-hyp-sel': a => discHypSel(a.dataset.id),
  'disc-seg': a => discSeg(a),
  'disc-tab': a => discTab(a.dataset.card, a.dataset.focus ? 'field' : null),
  'sm-help': () => smHelp(),
  'iv-help': () => ivHelp(),
  'ref-help': () => refHelp(),
  'itw-help': () => itwHelp(),
  'opp-help': () => oppHelp(),
  'doc-help': () => docHelp(),
  'cfg-help': () => cfgHelp(),
  'cfg-go': a => cfgGo(a),
  'disc-help-sec': a => helpShow(a.closest('.disc-help-root'), a.dataset.sec),
  'disc-guide': a => discHelp(a.dataset.sec),
  'disc-go': a => discGo(a.dataset.part),
  'disc-filter': a => { DISC.list = a.dataset.v; render(); const b = $(`.disc-filter [data-v="${a.dataset.v}"]`); if (b) b.focus(); },
  'exp-next': a => discNextFrom(a.dataset.id, a.dataset.hid),
  'exp-open': a => { if (a.tagName === 'ARTICLE' && String(window.getSelection())) return; expOpen(a.dataset.id, a.dataset.hid); },   // carte entière cliquable, sauf pendant une sélection de texte
  'exp-f-clear': () => expFClear(),
  'itw-new': a => itwNew(a.dataset.fiche),
  'itw-sel': a => { ITW.sel = a.dataset.id; render(); },
  'itw-del': () => itwDelete(),
  'itw-open': a => itwOpen(a.dataset.id),
  'itw-uncite': a => itwUnciteOne(a.dataset.hid, a.dataset.id),
  'itw-synth': () => { ITW.synth = !ITW.synth; render(); window.scrollTo(0, 0); },
  'itw-theme-fiche': a => itwThemeFiche(a.dataset.theme),
  'opp-goal': () => { const i = $('[data-opp-in="outcome"]'); if (i) oppCommit(i, true); },
  'opp-add': a => oppAddAt(a.dataset.id, a.dataset.kind),
  'opp-toggle': a => oppToggle(a.dataset.id),
  'opp-fold': a => oppFoldAll(a.dataset.v === '1'),
  'opp-menu': a => OPP_UI.menu === a.dataset.id ? oppMenuClose(true) : oppMenuOpen(a.dataset.id),
  'opp-edit': a => oppDo('opp-edit', a.dataset.id),
  'opp-m-rename': a => oppDo('opp-m-rename', a.dataset.id),
  'opp-m-addidea': a => oppDo('opp-m-addidea', a.dataset.id),
  'opp-m-addsub': a => oppDo('opp-m-addsub', a.dataset.id),
  'opp-m-up': a => oppDo('opp-m-up', a.dataset.id),
  'opp-m-down': a => oppDo('opp-m-down', a.dataset.id),
  'opp-m-move': a => oppDo('opp-m-move', a.dataset.id),
  'opp-m-back': a => oppDo('opp-m-back', a.dataset.id),
  'opp-moveto': a => oppDo('opp-moveto', a.dataset.id, a.dataset.to),
  'opp-m-del': a => oppDo('opp-m-del', a.dataset.id),
  'opp-test': a => oppTestMenu(a.dataset.id),
  'opp-newfiche': a => oppDo('opp-newfiche', a.dataset.id),
  'opp-pickfiche': a => oppDo('opp-pickfiche', a.dataset.id),
  'opp-test-back': a => oppDo('opp-test-back', a.dataset.id),
  'opp-attach': a => oppDo('opp-attach', a.dataset.id, a.dataset.to),
  'opp-open': a => { OPP_UI.menu = null; OPP_UI.test = null; oppOpenFiche(a.dataset.id); },
  'opp-detach': a => oppDetach(a.dataset.id),
  'opp-itw-open': a => oppItwOpen(a.dataset.id),
  'opp-itw-tog': a => oppItwTog(a.dataset.id, a.dataset.itw),
  'opp-itw-off': a => oppItwOff(a.dataset.id, a.dataset.itw),
  'opp-itw-go': () => { OPP_UI.menu = null; OPP_UI.test = null; go('interviews'); },
  'opp-menu-close': () => oppMenuClose(true),
  'opp-theme-open': () => oppThemeOpen(),
  'opp-theme': a => oppFromTheme(a.dataset.id),
  'opp-attn': () => oppAttnToggle(),
  'opp-met-pick': () => oppMetPick(),
  'opp-met-set': a => oppMetSet(a.dataset.id),
  'opp-met-off': () => oppMetSet(''),
  'opp-met-go': () => oppMetGo(),
  'opp-show': a => oppShow(a.dataset.id),
  'opp-view': a => oppViewSet(a.dataset.v),
  'fr-show': a => frShow(a.dataset.id),
  'fr-fiche': a => oppOpenFiche(a.dataset.id),
  'fr-issue': a => openDrawer(a.dataset.key),
  'fr-go': a => go(a.dataset.tab),
  'fr-bilan': a => todoDisc(a.dataset.id, 'review'),
  'fr-tree': a => frTree(a.dataset.id),
  'opp-plan-new': () => oppPlanNew(),
  'opp-plan-sel': a => oppPlanSel(a.dataset.id),
  'opp-plan-del': () => oppPlanDel(),
  'ref-new': () => refNew(),
  'ref-sel': a => { REF.sel = a.dataset.id; REF.cur = null; REF.q = ''; render(); },
  'ref-del': () => refDelete(),
  'ref-add': a => refAdd(a.dataset.key),
  'ref-pick': a => { REF.cur = a.dataset.key; render(); },
  'ref-move': a => refMove(a.dataset.key, +a.dataset.d),
  'ref-remove': a => refRemove(a.dataset.key),
  'ref-status': a => refSetStatus(a.dataset.key, a.dataset.v),
  'ref-sug': () => { REF.sug = !REF.sug; render(); },
  'ref-copy': a => refCopy(a.dataset.key),
  'ref-show': () => refShow(),
  'ref-show-off': () => refShowOff(),
  'ref-prev': () => refStep(-1),
  'ref-next': () => refStep(1),
  'map-rule-add': a => mapRuleAdd(a),
  'map-rule-del': a => mapRuleDel(a),
  'map-ex-add': a => mapExAdd(a),
  'map-ex-del': a => mapExDel(a),
  'map-q-add': a => mapQAdd(a),
  'map-q-del': a => mapQDel(a),
  'jira-fields': () => jiraFields(),
  'jira-boards': () => jiraBoardsLoad(),
  'jira-sync': () => jiraSync(),
  'quit': () => quitPrism(),
  'about': () => aboutPrism(),

  'status-pop': () => statusPop(),
  'theme': () => toggleTheme(),
  'backup': () => exportBackup(),
  'restore': () => $('#file-backup').click(),
  'tab-take': () => tabTake(),
  'pc-status': () => { if (PC.conflict) pcConflictBox(); else cfgOpen('pc-panel'); },
  'pc-suggest': () => { $('#pc-folder').value = PC.cfg.suggested; },
  'pc-folder': () => pcSetFolder($('#pc-folder').value.trim()),
  'pc-now': () => pcCheck(true),
  'pc-off': () => pcSetFolder(''),
  'team-add': () => teamAddModal(),
  'team-go': a => teamGo(a.dataset.team, !!a.dataset.home),
  'team-ren': a => teamRenameModal(a.dataset.team),
  'team-del': a => teamDeleteModal(a.dataset.team),
  'trash-restore': a => trashRestore(a.dataset.team),
  'trash-export': a => trashExport(a.dataset.team),
  'trash-hide': a => trashMsgDrop(a.dataset.team),
  'wipe': async () => {
    if (!await confirmBox('Effacer TOUTES les données ' + (teamsLive().length > 1 ? `de l’équipe « ${teamName(teamById(TEAM))} »` : 'de l’outil') + ' (notes WSJF, dates, jalons, releases, fiches Discovery, entretiens, séances de refinement, ' + (isKanban() ? 'revues de période' : 'préparations de sprint, sprint reviews') + ', liste À faire, documents, réglages) ?\nJira n’est pas concerné. Cette action est définitive.'
      + (pcOn() ? '\nLa synchronisation entre postes est activée : vos autres postes reprendront aussi cet état vide.' : ''))) return;
    await clearTeamFiles(); loadState(null); await persist(); tlScroll = null; render(); toast('Données effacées', 'ok');
  },
};
document.addEventListener('click', e => {
  // Panneau d'état du bandeau : refermé par un clic ailleurs ou par une de ses actions
  if (!e.target.closest('#sync-info') && (!e.target.closest('#status-pop') || e.target.closest('[data-act]'))) statusPop(false);
  const gb = e.target.closest('.tab-group-btn');
  if (gb) return toggleMenu(gb.parentElement);
  const t = e.target.closest('nav.tabs button[data-tab]');
  if (t) { closeMenus(true); return go(t.dataset.tab); }
  if (!e.target.closest('.tab-group')) closeMenus();
  const a = e.target.closest('[data-act]');
  if (a && !a.disabled && ACT[a.dataset.act]) {
    e.preventDefault();
    if (!tabActOk(a.dataset.act)) return tabBlocked();   // onglet en lecture seule (stockage.js)
    ACT[a.dataset.act](a, e);
  }
});
// Onglet en lecture seule : les saisies dans la page, le tiroir et les fenêtres sont refusées (la recherche reste permise)
['input', 'change'].forEach(ev => document.addEventListener(ev, e => {
  const el = e.target;
  if (!TAB.ro || !el || !el.closest || el.dataset.filter || el.dataset.expf || el.id === 'hw-q' || !el.closest('#view, #drawer-root, .modal-back')) return;
  e.stopImmediatePropagation(); tabBlocked(); render();
}, true));
document.addEventListener('input', e => {
  const el = e.target, d = el.dataset;
  if (el.id === 'hw-q') return homeFilter(el.value);   // recherche du panneau « Ajouter un composant » (Accueil)
  if (d.filter === 'q') { filters.q = el.value; const pos = el.selectionStart; render(); const n = $('[data-filter="q"]'); n.focus(); n.setSelectionRange(pos, pos); return; }
  if (d.lf) { L(drawerKey)[d.lf] = el.value; saveSoon(); return; }
  if (d.rm === 'title') { S.settings.roadmap.title = el.value; saveSoon(); return; }
  if (d.j) { J()[d.j] = d.j === 'project' ? el.value.trim().toUpperCase() : el.value.trim(); const q = $('#jira-query'); if (q) q.innerHTML = jiraQueryHTML(); saveSoon(); return; }
  if (d.iv === 'input') { IV.input = el.value; return; }
  if (d.td) { tdDraft()[d.td] = el.value; return; }
  if (d.disc) { discInput(el); return; }
  if (d.hyp) { discHypInput(el); return; }
  if (d.expf) { expFInput(el); return; }   // filtre de l'onglet Expériences (listes et recherche)
  if (d.bil) { discRevInput(el); return; }
  if (d.ref) { refInput(el); return; }
  if (d.pl) { plInput(el); return; }
  if (d.rv) { rvInput(el); return; }
  if (d.itw) { itwInput(el); return; }
  if (d.map) { mapInput(el); return; }
  if (el.id === 'iv-aikey') { try { localStorage.setItem(AI_KEY_STORE, el.value.trim()); } catch {} return; }
  if (d.ivai === 'endpoint' || d.ivai === 'model') { S.settings.ai[d.ivai] = el.value; saveSoon(); return; }
  if (d.pc === 'name') { pcRename(el.value); pcPaint(); return; }
});
document.addEventListener('change', async e => {
  const el = e.target, d = el.dataset;
  if (d.wsjf || d.wsjfd) {
    const k = d.key;
    if (d.wsjfd) {
      // Taille en jours : nombre positif (demi-journées acceptées) ; sinon la saisie est refusée
      const r = parseDays(el.value);
      if (r.err) { el.value = fmtDays(num(LV(k).jd)); return toast('Taille en jours : indiquez un nombre positif (demi-journées acceptées, ex. 4,5)', 'err'); }
      L(k).jd = r.v; el.value = fmtDays(r.v);
    } else L(k)[d.wsjf] = num(el.value);
    save(); invalidateModel();   // les couleurs des scores sont relatives à la famille
    $$(`[data-score="${CSS.escape(k)}"]`).forEach(c => c.innerHTML = scoreHTML(k));
    if (tab === 'wsjf' && !drawerKey) render(); else paintHealth();
    if (tab === 'roadmap') paintRank();
    return;
  }
  if (d.ivai === 'provider') {
    const p = AI_PROVIDERS[el.value] || AI_PROVIDERS.custom, a = S.settings.ai, defaults = Object.values(AI_PROVIDERS).map(x => x.model);
    a.provider = el.value; a.endpoint = p.endpoint; if (!a.model || defaults.includes(a.model)) a.model = p.model; save(); render(); return;
  }
  if (d.ivai === 'enabled') { S.settings.ai.enabled = el.checked; save(); render(); return; }
  if (el.id === 'iv-aikey') { paintInvest(); return; }
  if (d.ivai) { save(); return; }
  if (d.iv === 'input') { paintInvest(); return; }
  if (d.td === 'due') { tdDraft().due = el.value; $('#td-date').hidden = el.value !== 'date'; return; }
  if (d.tdCheck) { todoCheck(d.tdCheck, el.checked); return; }
  if (d.oppIdea !== undefined) { oppIdeaChange(el); return; }
  if (d.oppPlan !== undefined) { oppPlanSel(el.value, true); return; }
  if (d.disc) { discChange(el); return; }
  if (d.hyp) { discHypChange(el); return; }
  if (d.bil) { discRevChange(el); return; }
  if (d.ref) { refChange(el); return; }
  if (d.pl) { plChange(el); return; }
  if (d.rv) { rvChange(el); return; }
  if (d.su) { suChange(el); return; }
  if (d.plkey) { plToggle(d.plkey, el.checked); return; }
  if (d.itw || d.itwf || d.itwt) { itwChange(el); return; }
  if (d.map) { mapChange(el); return; }
  if (d.ivpick) { if (el.value) { IV.input = el.value; IV.picked = {}; } render(); return; }
  if (d.ivdoc) { IV.picked[d.ivdoc] = el.checked; return; }
  if (d.ivrej) { ivSetReason(Number(d.ivrej) - 1, el.value); return; }
  if (el.id === 'file-ivdocs') {
    const before = new Set(S.docs.map(x => x.id));
    await addFiles([...el.files].filter(f => { if (f.size > 20 * 1024 * 1024) { toast(`${f.name} dépasse 20 Mo`, 'err'); return false; } return true; }), ivKey() || null);
    S.docs.filter(x => !before.has(x.id)).forEach(x => { IV.picked[x.id] = true; }); el.value = ''; render(); return;
  }
  if (d.jopt) { J()[d.jopt] = el.checked; save(); return; }
  if (d.jboard) { jiraBoardPick(el.value); return; }
  if (d.hrule) {
    const off = healthOff().filter(x => x !== d.hrule); if (!el.checked) off.push(d.hrule);
    S.settings.health.off = off; save(); render(); return;
  }
  if (d.hdays) { S.settings.health.oldDays = Math.max(1, Math.round(+el.value) || 90); save(); render(); return; }
  if (d.prep) { const v = +String(el.value).replace(',', '.'); S.settings.prep = prepClean(Object.assign({}, S.settings.prep, { [d.prep]: v })); save(); render(); return; }
  if (d.mi) { miChange(el); return; }
  if (d.mc) { MET_UI.cmp[d.mc === 'a' ? 0 : 1] = el.value; render(); return; }
  if (d.pil || d.pilst !== undefined) { pilChange(el); return; }
  if (d.hsprints) { S.settings.health.sprints = Math.max(1, Math.round(+el.value) || 2); save(); render(); return; }
  if (d.syncevery) { S.settings.sync.every = +el.value; save(); paintSync(); toast('Réglage enregistré', 'ok'); return; }
  if (d.wsjfopt) { S.settings.wsjf[d.wsjfopt] = el.checked; save(); render(); return; }
  if (d.famtype) {
    const ft = S.settings.wsjf.famTypes = S.settings.wsjf.famTypes || {};
    if (el.value) ft[d.famtype] = el.value; else delete ft[d.famtype];
    save(); render(); toast(`${d.famtype} : famille ${FAMS[famOfType(d.famtype, (typesPresent().find(t => t.name === d.famtype) || {}).level)]}`, 'ok'); return;
  }
  if (d.wtype) {
    let t = wsjfTypes().slice(); if (el.checked) t.push(d.wtype); else t = t.filter(x => x !== d.wtype);
    S.settings.wsjf.types = t; save(); render(); return;
  }
  if (d.rmtype) {
    let t = rmTypes().slice(); if (el.checked) t.push(d.rmtype); else t = t.filter(x => x !== d.rmtype);
    S.settings.roadmap.types = t; save(); render(); return;
  }
  if (d.fc) { fcSet(d.fc, el.value); return; }
  if (d.kb) { kbSet(d.kb, el.value); return; }
  if (d.fcdate) { fcSetTarget(d.fcdate, el.value); return; }
  // Releases : rattacher une Epic / Feature (tableau de prévision, frise, détail du ticket), date prévue
  if (d.fcadd) { if (el.value) relSet(el.value, d.fcadd); return; }
  if (d.fcrel || d.rmrel) { relSet(d.fcrel || d.rmrel, el.value); return; }
  if (d.lrel) { relSet(drawerKey, el.value); return; }
  if (d.reldate) { relSetDate(d.reldate, el.value); return; }
  if (d.rmrank) { S.settings.roadmap.rank[d.rmrank] = el.checked; save(); render(); return; }
  if (d.rmopt) { S.settings.roadmap[d.rmopt] = el.checked; save(); render(); return; }
  if (d.rmsel) { S.settings.roadmap[d.rmsel] = el.value; if (d.rmsel !== 'group') tlScroll = null; save(); render(); return; }
  if (d.smopt) { S.settings.storymap[d.smopt] = el.checked; save(); render(); return; }
  if (d.smsel) { S.settings.storymap[d.smsel] = el.value; save(); render(); return; }
  if (d.smtypes) { S.settings.storymap[d.smtypes] = [...el.selectedOptions].map(o => o.value); save(); render(); return; }
  if (d.ld) {
    // Seule la date saisie est enregistrée : la fin venue de Jira (échéance, version) reste suivie ; un début vide reste vide
    const l = L(drawerKey), cur = itemDates(iss(drawerKey));
    if (!isDate(el.value)) return;
    l[d.ld] = el.value;
    // Début saisi sur des dates déduites (enfants, estimation) : leur fin est fixée aussi
    if (d.ld === 'start' && !l.end && (cur.rollup || cur.est) && cur.e) l.end = cur.e;
    if (l.start && l.end && l.end < l.start) { if (d.ld === 'start') l.end = l.start; else l.start = l.end; }
    save(); renderDrawer(); if (tab === 'roadmap') paintRank(); return;
  }
  if (d.lh) { L(drawerKey).horizon = el.value === '' ? null : +el.value; save(); return; }
  if (d.lslice) { if (smSetSlice(drawerKey, el.value)) save(); else renderDrawer(); return; }
  if (d.lf || d.rm === 'title') { save(); return; }
  if (d.doclink) {
    const doc = S.docs.find(x => x.id === d.doclink), v = el.value.trim().toUpperCase();
    doc.key = v || null; save(); render();
    if (v && !iss(v)) toast(`${v} n’est pas dans le backlog synchronisé`, 'err');
    return;
  }
  if (d.j === 'site') { J().site = normSite(el.value); el.value = J().site; save(); return; }
  if (d.jfield) { J().fields[d.jfield] = el.value; save(); toast('Champ enregistré : relancez une lecture du backlog pour l’appliquer'); return; }
  if (d.pi) { S.settings.pi[d.pi] = d.pi === 'start' ? el.value : Math.max(d.pi === 'weeks' ? 1 : 0, +el.value || 0); save(); toast('Réglage enregistré', 'ok'); return; }
  if (d.set === 'columns') {
    const lines = el.value.split('\n').map(s => s.trim()).filter(Boolean);
    if (!lines.length) return toast('Il faut au moins une colonne', 'err');
    S.settings.roadmap.columns = lines; save(); toast('Réglage enregistré', 'ok'); return;
  }
  if (el.id === 'file-docs') { await addFiles([...el.files]); el.value = ''; return; }
  if (el.id === 'file-attach') { await addFiles([...el.files], drawerKey); el.value = ''; return; }
  if (el.id === 'file-disc') { if (el.files[0]) await discImport(el.files[0]); el.value = ''; return; }
  if (el.id === 'file-backup') { if (el.files[0]) await restoreBackup(el.files[0]); el.value = ''; return; }
});
// Bouton de la souris enfoncé (glisser-déposer possible) : la lecture automatique attend
document.addEventListener('pointerdown', () => { pointerHeld = true; }, true);
// Légende des voyants de l'onglet Releases : son état ouvert / replié survit aux rendus de la visite (prevision.js)
document.addEventListener('toggle', e => { if (!e.target.classList) return; if (e.target.classList.contains('fc-legend-box')) fcLegendOpen = e.target.open; else if (e.target.classList.contains('sm-hist')) relHistSet(e.target.open); }, true);
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { pointerHeld = false; }, true));
// Panneau d'état : refermé quand le focus clavier quitte l'indicateur et son panneau
$('.hdr-status').addEventListener('focusout', e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) statusPop(false); });
/* Menus du bandeau (voir .tab-group dans prism.css) */
function closeMenus(shut = false) {
  $$('nav.tabs .tab-group').forEach(g => { g.classList.remove('open'); $('.tab-group-btn', g).setAttribute('aria-expanded', 'false'); if (shut) g.classList.add('shut'); });
  if (document.activeElement && document.activeElement.closest('nav.tabs')) document.activeElement.blur();
}
function toggleMenu(g) {
  const open = !g.classList.contains('open');
  closeMenus(); g.classList.remove('shut'); g.classList.toggle('open', open);
  $('.tab-group-btn', g).setAttribute('aria-expanded', String(open));
}
// Survol : le menu reste ouvert un court instant après la sortie du curseur, le temps de rejoindre une entrée
const TAB_LINGER_MS = 150;
$$('nav.tabs .tab-group').forEach(g => {
  g.addEventListener('mouseleave', () => {
    const shut = g.classList.contains('shut');   // refermé par un choix ou Échap : il ne réapparaît pas
    g.classList.remove('shut');
    if (shut || g.classList.contains('open')) return;
    g.classList.add('linger'); clearTimeout(g._linger);
    g._linger = setTimeout(() => g.classList.remove('linger'), TAB_LINGER_MS);
  });
  g.addEventListener('mouseenter', () => $$('nav.tabs .tab-group.linger').forEach(o => { if (o !== g) { clearTimeout(o._linger); o.classList.remove('linger'); } }));
  g.addEventListener('mouseover', e => { if (e.target.closest('.tab-group-btn')) g.classList.remove('shut'); });   // retour sur le titre du menu
});
/* Clavier du bandeau (rôles menu / menuitem) : sur un titre de menu, Entrée, Espace ou Flèche bas ouvrent le menu sur sa
   première entrée (Flèche haut : la dernière) ; dans le menu, flèches haut / bas, Début et Fin parcourent, Échap ferme et
   rend le focus au titre ; Flèche gauche / droite passent à l'élément voisin du bandeau (et ouvrent son menu depuis une entrée). */
const navTop = () => $$('nav.tabs > button, nav.tabs > .tab-group > .tab-group-btn');
const menuItems = g => $$('.tab-menu [role="menuitem"]', g).filter(b => !b.hidden);   // Kanban : le sprint planning est caché
function openMenuAt(g, last = false) {
  $$('nav.tabs .tab-group').forEach(o => { o.classList.remove('open', 'linger'); $('.tab-group-btn', o).setAttribute('aria-expanded', 'false'); });
  g.classList.remove('shut'); g.classList.add('open'); $('.tab-group-btn', g).setAttribute('aria-expanded', 'true');
  const it = menuItems(g); if (it.length) it[last ? it.length - 1 : 0].focus();
}
function shutMenu(g) {
  g.classList.remove('open', 'linger'); g.classList.add('shut');
  const b = $('.tab-group-btn', g); b.setAttribute('aria-expanded', 'false'); b.focus();
}
$('nav.tabs').addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const k = e.key, el = e.target, g = el.closest('.tab-group');
  const title = el.classList.contains('tab-group-btn'), item = el.getAttribute('role') === 'menuitem';
  const top = navTop(), at = el.closest('.tab-menu') ? top.indexOf($('.tab-group-btn', g)) : top.indexOf(el);
  if ((k === 'ArrowLeft' || k === 'ArrowRight') && at >= 0) {
    e.preventDefault();
    const nx = top[(at + (k === 'ArrowRight' ? 1 : -1) + top.length) % top.length], ng = nx.closest('.tab-group');
    if (item && ng) return openMenuAt(ng);
    closeMenus(); if (ng) ng.classList.add('shut');
    return nx.focus();
  }
  if (title && k === 'Escape') { e.preventDefault(); e.stopPropagation(); return shutMenu(g); }
  if (title && (k === 'Enter' || k === ' ' || k === 'ArrowDown' || k === 'ArrowUp')) { e.preventDefault(); return openMenuAt(g, k === 'ArrowUp'); }
  if (!item) return;
  const it = menuItems(g), i = it.indexOf(el);
  if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); return it[(i + (k === 'ArrowDown' ? 1 : -1) + it.length) % it.length].focus(); }
  if (k === 'Home' || k === 'End') { e.preventDefault(); return it[k === 'Home' ? 0 : it.length - 1].focus(); }
  if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); return shutMenu(g); }
});
// Accueil personnalisable : glisser-déposer des composants (accueil.js)
document.addEventListener('pointerdown', homePtrDown);
document.addEventListener('pointermove', homePtrMove);
document.addEventListener('pointerup', homePtrUp);
document.addEventListener('pointercancel', homePtrCancel);
document.addEventListener('keydown', homeKeyDown);
// Recherche globale : Ctrl + K (recherche.js)
document.addEventListener('keydown', palKey);
// Onglet Opportunités : arbre au clavier, saisie en place, menu ⋯ (opportunites.js)
document.addEventListener('keydown', oppKey);
document.addEventListener('focusin', oppFocusIn);
document.addEventListener('focusout', oppBlur);
document.addEventListener('click', oppClickAway);
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.dataset && e.target.dataset.ref === 'q') { e.preventDefault(); return refAddFirst(); }
  // Liste « À faire » de l'Accueil : Entrée ajoute la tâche, Échap ferme la saisie
  if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.dataset.td) { e.preventDefault(); return todoAdd(); }
  if (e.key === 'Escape' && e.target.closest && e.target.closest('#home-todo-form') && !$('#modal-root .modal-back')) { e.preventDefault(); return todoCancel(); }
  if (e.key === 'Enter' && e.target.id === 'pl-new') { e.preventDefault(); return plNew(); }
  if (e.key === 'Enter' && e.target.id === 'pl-add') { e.preventDefault(); return plAdd(e.target.value); }
  if (e.key === 'Enter' && (e.target.id === 'rv-fb-text' || e.target.id === 'rv-fb-key')) { e.preventDefault(); return rvFbAdd(); }
  // Mode présentation de la séance : flèches gauche / droite pour changer de Story (hors saisie)
  if (REF.show && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.target.closest('input, textarea, select') && !$('#modal-root .modal-back')) return refStep(e.key === 'ArrowLeft' ? -1 : 1);
  // Séance de présentation (planning, review) : mêmes flèches, hors saisie
  if (SEA.kind && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.target.closest('input, textarea, select') && !$('#modal-root .modal-back')) return seaStep(e.key === 'ArrowLeft' ? -1 : 1);
  // Séance plein écran (refinement, présentation) : Tab reste dans la séance, la page dessous est cachée
  if (e.key === 'Tab' && !$('#modal-root .modal-back') && !$('#pal-back') && (SEA.kind || REF.show) && trapTab(e, $('#sea') || $('#ref-show'))) return;
  if (e.key !== 'Escape') return;
  if (!$('#status-pop').hidden) { statusPop(false); return $('#sync-info').focus(); }
  if ($('nav.tabs .tab-group.open, nav.tabs .tab-group:focus-within')) return closeMenus(true);
  const m = $('#modal-root .modal-back:last-child');
  if (m) return m._close();
  if (SEA.kind && e.target.closest && e.target.closest('input, textarea') && e.target.value) return e.target.blur();   // un retour en cours de saisie n'est pas perdu : Échap sort d'abord du champ
  if (SEA.kind) return seaOff();
  if (REF.show) return refShowOff();
  if (drawerKey) closeDrawer();
});
// Plein écran quitté par le navigateur (Échap, F11) : le mode présentation de la séance se ferme aussi
// Fenêtre redimensionnée : la frise de la roadmap est recalculée pour remplir son cadre (bindRoadmap)
let resizeTimer = 0;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { const sc = $('#tl-scroll'); if (sc && Math.abs(sc.clientWidth - tlAvail) > 1) render(); }, 150); });
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) { if (REF.show) refShowOff(); if (SEA.kind) seaOff(); } });

const VIEWS = { home: viewHome, prep: viewPrep, wsjf: viewWsjf, roadmap: viewRoadmap, releases: viewReleases, storymap: viewStorymap, discovery: viewDiscovery, experiences: viewExperiences, refinement: viewRefinement, planning: viewPlanning, suivi: viewSuivi, review: viewReview, interviews: viewInterviews, opportunities: viewOpportunities, invest: viewInvest, docs: viewDocs, config: viewConfig, pilot: viewPilotage, teams: viewTeams };
const BIND = { opportunities: bindOpportunities, roadmap: bindRoadmap, discovery: bindDiscovery, storymap: bindStorymap, refinement: bindRefinement, docs: bindDocs };

/* ------------------------------ Thème clair / sombre ------------------------------ */
// Choix du PO dans le bandeau (localStorage « opo-theme » : 'light' ou 'dark') ; sans choix, Prism suit le thème du système.
function themeNow() {
  const t = document.documentElement.getAttribute('data-theme');
  return t === 'light' || t === 'dark' ? t : (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}
function themeBtn() {
  const b = $('#theme-btn'); if (!b) return;
  const dark = themeNow() === 'dark', label = dark ? 'Passer en mode clair' : 'Passer en mode sombre';
  b.title = label; b.setAttribute('aria-label', label);
  b.innerHTML = dark
    ? '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="2.8"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/></svg>'
    : '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M13.5 9.6A5.7 5.7 0 0 1 6.4 2.5a5.7 5.7 0 1 0 7.1 7.1z"/></svg>';
}
function toggleTheme() {
  const next = themeNow() === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try { localStorage.setItem('opo-theme', next); } catch (e) {}
  themeBtn();
}

/* ------------------------------ Arrêt de l'outil ------------------------------ */
// Bouton ⏻ du bandeau : enregistre, demande au serveur de s'arrêter (POST /api/quit), puis remplace la page par un message
async function quitPrism() {
  if (!HAS_PROXY) return toast('Prism n’a pas été ouvert par « Lancer-Prism.cmd » : fermez simplement cet onglet.');
  const busy = jiraBusy || IV.running;
  if (!await confirmBox('Arrêter Prism ?\n\nVos données sont enregistrées sur ce poste : vous les retrouverez au prochain lancement.' + (busy ? '\n\nAttention : une lecture ou une analyse est en cours, elle sera interrompue.' : ''))) return;
  clearTimeout(saveTimer); saveTimer = null;
  try { if (DB.db) await persist(); } catch (e) { return toast('Erreur de sauvegarde, Prism reste ouvert : ' + e.message, 'err'); }
  try { await api('/api/quit', {}); } catch { /* le serveur se ferme : la réponse peut ne pas arriver */ }
  const logo = ($('.brand .logo') || {}).outerHTML || '';
  document.title = 'Prism arrêté';
  document.body.innerHTML = `<main class="bye"><section class="bye-card" role="status"><h1>${logo} À bientôt !</h1>
    <p>Prism est arrêté. Vous pouvez fermer cet onglet.</p>
    <p class="muted">Vos données sont enregistrées sur ce poste. Pour reprendre, relancez « Lancer-Prism.cmd ».</p></section></main>`;
}

/* ------------------------------ À propos ------------------------------ */
// Icône ⓘ du bandeau : auteur, version (js/version.js) et deux textes dépliables
function aboutPrism() {
  const logo = ($('.brand .logo') || {}).outerHTML || '';
  modal('À propos', `<div class="about">${logo}<h2>Prism</h2><p class="muted">Le compagnon du Product Owner</p>
    <p class="by">Conçu et développé par</p><p class="who">Jérémy Synakowski</p>
    <p class="by">Version</p><p class="who" id="about-version">${esc(PRISM_VERSION)}</p>
    <details><summary>Pourquoi Prism ?</summary>
      <p>Un prisme décompose une lumière blanche en un spectre de couleurs : ce que l’œil voit en bloc devient lisible, couleur par couleur.</p>
      <p>C’est le travail du Product Owner : prendre un backlog Jira touffu, des idées, des entretiens et des Features trop grosses, puis les décomposer en priorités claires, en Stories prêtes à développer et en une trajectoire que toute l’équipe comprend. Prism porte ce nom pour cette idée de clarté par la décomposition.</p></details>
    <details><summary>Que fait Prism ?</summary>
      <p>Prism lit votre backlog Jira (en lecture seule) et vous aide à :</p>
      <ul><li>préparer vos produits : Discovery, hypothèses et entretiens ;</li>
        <li>prioriser avec le WSJF, puis envoyer les notes vers Jira après aperçu et confirmation ;</li>
        <li>découper les Features en User Stories INVEST, avec l’IA ou le moteur local, et affiner en séance (Example Mapping) ;</li>
        <li>construire la roadmap, la story map, les releases et leur prévision ;</li>
        <li>${isKanban() ? 'suivre le flux et conduire la revue de période' : 'conduire le sprint : planning, suivi et review'} ;</li>
        <li>garder un œil sur la santé du backlog et sur vos documents.</li></ul>
      <p>Tout reste sur votre poste : vos données et votre token Jira ne sont jamais envoyés ailleurs que vers Jira (et vers l’IA si vous la configurez).</p></details>
  </div>`, [{ label: 'Fermer', cls: 'primary' }]);
}

/* ------------------------------ Démarrage ------------------------------ */
(async () => {
  themeBtn();
  // Un autre onglet a-t-il déjà la main sur cette équipe ? (stockage.js) Réponse attendue pendant le premier affichage
  let lock = Promise.resolve();
  try { await DB.open(); await teamsLoad(); lock = TAB.ready = tabLockInit(); loadState(await readState()); }
  catch (e) { loadState(null); toast('Stockage local indisponible : ' + e.message, 'err'); }
  if (!teamArrivalHome() && !S.order.length) { CFG.sec = CFG_HOME.jira; tab = 'config'; }
  render();
  lock.then(() => { if (pendingRestored && !TAB.ro) save(); });
  // Synchronisation entre postes (si activée sur ce poste) et documents restés sur un autre poste
  pcInit(); checkDocsAbsent(); storeInit();
  // Corbeille des équipes supprimées : copies de plus de 30 jours effacées, message d'une suppression venue d'un autre poste (equipes.js)
  trashPurgeOld().then(() => { trashPaint(); if (tab === 'config') render(); }).catch(() => {});
  // Reconnexion automatique à Jira si un token est mémorisé sur ce poste
  await jiraRefresh();
  if (!jiraSess.authenticated && jiraSess.hasSavedToken) {
    if (!J().site) { J().site = jiraSess.url; J().email = jiraSess.email; }
    await jiraLogin('', true, true);
  }
  render();
  // Lecture du backlog à l'ouverture, si demandée (Configuration) et possible sans ressaisie
  if (J().autoSync && jiraSess.authenticated && S.order.length) jiraSync(true);
  // Rafraîchissement automatique (Réglages) : contrôle toutes les 30 s, et au retour sur l'onglet
  setInterval(() => { autoSyncTick(); pcTick(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { autoSyncTick(); pcTick(); } });
})();
