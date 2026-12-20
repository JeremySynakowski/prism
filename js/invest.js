/* Prism — Onglet Découpage INVEST : IA, progression, revue des User Stories. */
'use strict';

/* =====================================================================
   Découpage INVEST d'une Feature en User Stories (ex-Jira INVEST Splitter)
   ===================================================================== */
const AI_PROVIDERS = {
  openrouter: { endpoint: 'https://openrouter.ai/api/v1/chat/completions', model: 'openrouter/free', key: 'sk-or-v1-…', help: 'OpenRouter permet d’utiliser des modèles gratuits via une API compatible OpenAI. Le mode gratuit est limité en volume ; <b>openrouter/free</b> sélectionne automatiquement un modèle gratuit disponible. Clé API : <b>openrouter.ai › Keys</b>.' },
  openai: { endpoint: 'https://api.openai.com/v1/responses', model: 'gpt-5.6-luna', key: 'sk-…', help: 'Clé API : <b>platform.openai.com › API keys</b>. Les PDF non lisibles localement sont transmis à l’IA.' },
  anthropic: { endpoint: 'https://api.anthropic.com/v1/messages', model: 'claude-opus-5-5', key: 'sk-ant-…', help: 'Claude (Anthropic) : créez une clé sur <b>console.anthropic.com › Settings › API Keys</b> (facturation à l’usage : ajoutez des crédits dans <b>Settings › Billing</b>). Modèle par défaut <b>claude-opus-5-5</b> ; les PDF scannés et les images sont lus directement par Claude.' },
  custom: { endpoint: '', model: '', key: 'Clé API', help: 'Endpoint compatible avec l’API OpenAI Responses.' },
};
const AI_KEY_STORE = 'opo-ai-key';
const aiKey = () => { try { return localStorage.getItem(AI_KEY_STORE) || ''; } catch { return ''; } };
function aiCfg() { const a = S.settings.ai; return { enabled: !!a.enabled, provider: a.provider, endpoint: (a.endpoint || '').trim(), model: (a.model || '').trim(), apiKey: aiKey().trim() }; }
const aiReady = () => { const c = aiCfg(); return c.enabled && !!c.apiKey; };
const RUN_STEPS = [['Lecture du ticket', 'Récupération et préparation du besoin.'], ['Analyse des documents', 'Extraction des règles et contraintes.'],
  ['Analyse métier par l’IA', 'Compréhension fonctionnelle et découpage.'], ['Génération des User Stories', 'Création des US et critères testables.'], ['Contrôle qualité', 'Validation INVEST et cohérence Gherkin.']];
const REVIEW_LABELS = { pending: 'À VALIDER', accepted: ico('check') + ' ACCEPTÉE', rejected: ico('x') + ' REJETÉE' };
const MAX_ANALYSES = 30;
const QREJ_MAX = 30;
/* ---- Rejet par le PO : motif facultatif, mémoire d'une analyse à la suivante ---- */
// Codes rangés dans `rejectReason` des US et dans `rejectMemory` de l'analyse (jamais envoyés à Jira). « hors périmètre » et « doublon » : pas de remplaçante proposée.
const IV_REJ_REASONS = [['scope', 'Hors périmètre'], ['dup', 'Doublon'], ['big', 'Trop gros'], ['value', 'Pas de valeur'], ['covered', 'Déjà couvert ailleurs'], ['other', 'Autre']];
const IV_REJ_NO_REPLACE = ['scope', 'dup'];
const IV_REJMEM_MAX = 30;
const ivRejCode = c => IV_REJ_REASONS.some(r => r[0] === c) ? c : '';
const ivRejLabel = c => (IV_REJ_REASONS.find(r => r[0] === c) || [0, 'Sans motif'])[1];
const ivNorm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const ivRejItem = m => ({ title: String(m.title || '').slice(0, 300), story: String(m.story || '').slice(0, 1000), reason: ivRejCode(m.reason) });
// Rejets à retenir d'une analyse : ses US rejetées, plus la mémoire déjà là (sauf une US qui y a été rétablie), 30 au plus, sans doublon. Forme contrôlée : analyses anciennes sans mémoire.
function ivRejMemory(a) {
  if (!a || !Array.isArray(a.stories)) return [];
  const stories = a.stories.filter(x => x && typeof x === 'object');
  const back = new Set(stories.filter(x => x.reviewStatus !== 'rejected').map(x => ivNorm(x.title || x.story)));
  const now = stories.filter(x => x.reviewStatus === 'rejected').map(x => ivRejItem({ title: x.title, story: x.story, reason: x.rejectReason }));
  const old = (Array.isArray(a.rejectMemory) ? a.rejectMemory : []).filter(m => m && typeof m === 'object' && !back.has(ivNorm(m.title || m.story))).map(ivRejItem);
  const seen = new Set(), out = [];
  now.concat(old).forEach(m => { const k = ivNorm(m.title || m.story); if (k && !seen.has(k)) { seen.add(k); out.push(m); } });
  return out.slice(0, IV_REJMEM_MAX);
}
function ivSetReason(i, code) {
  const x = ivStories()[i]; if (!x || x.reviewStatus !== 'rejected' || ivLocked()) return;
  if (ivRejCode(code)) x.rejectReason = code; else delete x.rejectReason;
  saveAnalysis(); render();
}
// Bilan sobre : rejets de l'analyse affichée par motif, et rejets mémorisés d'analyses précédentes
function ivRejBilanHTML(st) {
  const rej = st.filter(x => x.reviewStatus === 'rejected'), mem = IV.cur && Array.isArray(IV.cur.rejectMemory) ? IV.cur.rejectMemory.length : 0;
  if (!rej.length && !mem) return '';
  const n = {}; rej.forEach(x => { const c = ivRejCode(x.rejectReason); n[c] = (n[c] || 0) + 1; });
  const parts = IV_REJ_REASONS.map(r => r[0]).concat(['']).filter(c => n[c]).map(c => `${esc(ivRejLabel(c))} ${n[c]}`);
  return `<p class="muted iv-rejbilan" style="margin:4px 0 8px">${rej.length ? `Rejets par motif : ${parts.join(' · ')}.` : ''}${mem ? ` ${plural(mem, 'rejet mémorisé', 'rejets mémorisés')} d’une analyse précédente (non reproposé${sx(mem)}).` : ''}</p>`;
}
/* ---- Couverture de la Feature : exigences (extraites par le serveur, `result.requirements`) couvertes ou non par les US retenues ---- */
// Une US dit les exigences qu'elle couvre par `covers` (numéros 1..n) ; absent, vide ou abîmé : rattachement par recoupement de mots (au moins deux mots de 5 lettres ou plus en commun). Une US rejetée ne compte pas.
const IV_STOP = new Set(['avoir', 'doit', 'doivent', 'peut', 'peuvent', 'permet', 'permettre', 'pouvoir', 'afin', 'lorsque', 'quand', 'cette', 'comme', 'entre', 'leurs', 'ainsi', 'utilisateur', 'application', 'systeme']);
const ivWords = t => new Set(ivNorm(t).split(' ').filter(w => w.length >= 5 && !IV_STOP.has(w)).map(w => w.replace(/[sx]$/, '')));
const ivReqs = () => { const r = IV.cur && IV.cur.result && IV.cur.result.requirements; return Array.isArray(r) ? r.filter(t => typeof t === 'string').slice(0, 20) : []; };
function ivCoverOf(x, reqs) {
  if (!x || typeof x !== 'object') return [];
  const n = Array.isArray(x.covers) ? [...new Set(x.covers.filter(v => Number.isInteger(v) && v >= 1 && v <= reqs.length))] : [];
  if (n.length) return n.map(v => v - 1);
  const b = ivWords([x.title, x.want, x.benefit].join(' '));
  return reqs.map((t, k) => { const a = ivWords(t); let c = 0; a.forEach(w => { if (b.has(w)) c++; }); return c >= 2 && c / Math.min(a.size, b.size) >= 0.3 ? k : -1; }).filter(k => k >= 0);
}
function ivCoverRows(st) {
  const reqs = ivReqs(), kept = st.filter(x => x.reviewStatus !== 'rejected');
  return reqs.map((text, k) => ({ n: k + 1, text, by: kept.filter(x => ivCoverOf(x, reqs).includes(k)) }));
}
function ivCoverHTML(st) {
  const rows = ivCoverRows(st); if (!rows.length) return '';
  const ok = rows.filter(r => r.by.length).length, busy = IV.ui.coverBusy || 0, note = IV.ui.coverNote;
  return `<details class="iv-cover" open><summary><b>Couverture de la Feature</b> : ${plural(ok, 'exigence')} sur ${rows.length} couverte${sx(ok)} par les US retenues</summary>
    <ul class="iv-cover-list">${rows.map(r => `<li class="${r.by.length ? 'on' : 'off'}"><span class="iv-cover-n">E${r.n}</span><span class="iv-cover-t">${esc(r.text)}</span>${r.by.length
      ? `<span class="iv-cover-by">${ico('check')} ${r.by.map(x => esc(x.id || 'US')).join(', ')}</span>`
      : `<span class="iv-cover-by none">Non couverte</span>${ivLocked() ? '' : `<button class="btn small" data-act="iv-cover" data-n="${r.n}" ${busy || IV.running ? 'disabled' : ''} title="Ajoute au découpage une US qui couvre cette exigence (IA si activée, sinon moteur local)">${busy === r.n ? 'Recherche…' : 'Proposer une US pour cette exigence'}</button>`}`}</li>`).join('')}</ul>
    ${note ? `<div class="${note.kind === 'err' ? 'errbox' : 'hint'}" style="margin:6px 0 0">${esc(note.text)}</div>${note.rej ? `<details class="iv-cover-rej" style="margin:6px 0 0" open><summary>Voir l’US rejetée</summary>${qrejStoryHTML(note.rej.story, 0, ivLocked() ? '' : `<button class="btn small primary" data-act="iv-cover-keep" title="Ajoute cette US au découpage, à valider, rattachée à l’exigence E${note.rej.n}, avec la mention « rétablie malgré le contrôle qualité »">Garder cette US</button><button class="btn small" data-act="iv-cover-drop">Ignorer</button>`)}</details>` : ''}` : ''}</details>`;
}
// « Garder cette US » : l'US rejetée par le contrôle qualité entre dans le découpage (à valider) et couvre l'exigence demandée
function ivCoverKeep() {
  const rej = IV.ui.coverNote && IV.ui.coverNote.rej; if (!IV.cur || !rej || ivLocked()) return;
  const x = Object.assign(qrejToStory(rej.story), { covers: [rej.n] }), st = ivStories();
  ivCoverUnstash(rej.story); st.push(x); renumberStories(); IV.filter = 'all'; IV.sel = st.length - 1; IV.ui.coverNote = null;
  saveAnalysis(); toast(`US gardée pour l’exigence E${rej.n} (à valider)`, 'ok'); render();
}
// L'US rejetée par le contrôle qualité pour l'exigence n est conservée dans le panneau des rejets (QREJ_MAX au plus, sans doublon de titre).
// Elle n'entre pas dans la mémoire des rejets du PO : le rejet vient de la machine, l'US peut être reproposée. Retourne false si la liste est pleine.
function ivCoverStash(n, q) {
  const a = IV.cur; if (!a || !q || typeof q !== 'object' || ivLocked()) return true;
  if (!Array.isArray(a.rejectedByQuality)) a.rejectedByQuality = [];
  const list = a.rejectedByQuality, k = ivNorm(q.title || q.story), same = list.find(x => x && ivNorm(x.title || x.story) === k);
  if (same) { if (!Number.isInteger(same.coverFor)) same.coverFor = n; return true; }
  if (list.length >= QREJ_MAX) return false;
  list.push(Object.assign({}, q, { coverFor: n })); return true;
}
// Retire du panneau des rejets l'entrée de même titre (l'US vient d'entrer dans le découpage)
function ivCoverUnstash(q) {
  const list = IV.cur && IV.cur.rejectedByQuality; if (!Array.isArray(list) || !q) return;
  const k = ivNorm(q.title || q.story), i = list.findIndex(x => x && ivNorm(x.title || x.story) === k); if (i >= 0) list.splice(i, 1);
}
function ivCoverDrop() { IV.ui.coverNote = null; render(); }
async function ivCover(n) {
  const reqs = ivReqs(), c = aiCfg(), r0 = (IV.cur && IV.cur.result) || {};
  if (!IV.cur || !reqs[n - 1] || IV.ui.coverBusy || ivLocked()) return;
  IV.ui.coverBusy = n; IV.ui.coverNote = null; render();
  try {
    const others = ivStories().filter(s => (s.reviewStatus || 'pending') !== 'rejected').map(s => s.story);
    const body = { analysisId: r0.analysisId, title: r0.title, key: r0.key, description: r0.description, replacement: true, coverRequirement: n, requirements: reqs, otherStories: others, rejectedStories: ivRejMemory(IV.cur), ai: c };
    const r = await api('/api/invest/regenerate', body), d = r.data || {};
    if (!d.ok) { const e = Error(d.error || 'Proposition impossible'); const q = Array.isArray(d.rejectedStories) && d.rejectedStories[0]; if (q && typeof q === 'object') e.rejected = q; throw e; }
    const st = ivStories(); if (!IV.cur || IV.cur.result !== r0) return;
    st.push(Object.assign({}, upgradeStory(d.story), { reviewStatus: 'pending' }));
    renumberStories(); IV.filter = 'all'; IV.sel = st.length - 1;
    toast(`US ajoutée pour l’exigence E${n} (à valider)`, 'ok');
  } catch (e) {
    let full = false; if (e.rejected && IV.cur && IV.cur.result === r0 && !ivLocked()) full = !ivCoverStash(n, e.rejected);
    IV.ui.coverNote = { kind: 'err', text: `Proposition pour l’exigence E${n} impossible : ${e.message}${full ? ` L’US rejetée n’est pas conservée dans le panneau des rejets (${QREJ_MAX} au plus).` : e.rejected ? ' L’US rejetée est conservée dans le panneau des US rejetées par le contrôle qualité.' : ''}`, rej: e.rejected ? { n, story: e.rejected } : null };
  }
  finally { IV.ui.coverBusy = 0; saveAnalysis(); render(); }
}
const IV = {
  input: '', picked: {}, running: false, controller: null, runId: 0, msg: null, aiMsg: null, run: null, timer: null, early: null,
  cur: null, sel: 0, filter: 'all', ui: { editing: -1, regen: -1, busy: -1, regenText: '', split: -1, splitCount: 2, splitText: '', notes: {} },
};
function ivResetUi() { IV.ui = { editing: -1, regen: -1, busy: -1, regenText: '', split: -1, splitCount: 2, splitText: '', notes: {}, more: {}, coverBusy: 0, coverNote: null }; }

function featureKeyOf(input, key) { const m = String(key || input || '').match(/\b([A-Z][A-Z0-9]+-\d+)\b/i); if (m) return m[1].toUpperCase(); let h = 0; for (const c of String(input || '')) h = (h * 31 + c.charCodeAt(0)) | 0; return 'libre:' + (h >>> 0).toString(36); }
function hasReviewWork(s) { return !!(s && Array.isArray(s.stories) && s.stories.some(x => (x.reviewStatus && x.reviewStatus !== 'pending') || x.edited || x.regenerated || x.splitGroup)); }
const ivStories = () => (IV.cur && IV.cur.stories) || [];
function renumberStories() { ivStories().forEach((s, k) => { s.id = 'US-' + String(k + 1).padStart(2, '0'); }); }
function saveAnalysis() {
  if (!IV.cur) return;
  IV.cur.savedAt = new Date().toISOString();
  S.analyses[IV.cur.featureKey] = IV.cur;
  Object.keys(S.analyses).sort((a, b) => String(S.analyses[b].savedAt).localeCompare(String(S.analyses[a].savedAt))).slice(MAX_ANALYSES).forEach(k => delete S.analyses[k]);
  save();
}
function analysesOf(k) { const a = S.analyses[k]; return a && Array.isArray(a.stories) ? a : null; }

/* ---- Documents envoyés à l'analyse : ceux de la bibliothèque ---- */
function ivKey() { const m = String(IV.input || '').match(/\b([A-Z][A-Z0-9]+-\d+)\b/i); return m ? m[1].toUpperCase() : ''; }
function ivDocChecked(d) { if (d.id in IV.picked) return IV.picked[d.id]; const k = ivKey(); return !!k && d.key === k; }
function ivPickedDocs() { return S.docs.filter(ivDocChecked); }

/* ---- Progression (événements NDJSON du serveur) ---- */
function avgRun() { try { const n = Number(localStorage.getItem('opo-invest-avg')); return Number.isFinite(n) && n >= 10 ? Math.min(600, Math.max(20, n)) : 60; } catch { return 60; } }
function fmtDur(sec) { sec = Math.max(0, Math.round(sec)); if (sec < 60) return sec + ' s'; return Math.floor(sec / 60) + ' min ' + String(sec % 60).padStart(2, '0') + ' s'; }
function runStart(mode) {
  IV.run = { started: Date.now(), expected: avgRun(), pct: 3, stage: 1, message: mode === 'IA avancée' ? 'Démarrage de l’analyse IA et du contrôle qualité…' : 'Démarrage de l’analyse locale et du contrôle qualité…',
    hint: 'En attente du premier état envoyé par le serveur.', eta: 'Temps restant estimé : ' + fmtDur(avgRun()), state: 'running', server: false, lastAt: 0, lastPct: 0, lastMsg: '' };
  clearInterval(IV.timer); IV.timer = setInterval(runTick, 500); paintRun();
}
function runServer(ev) {
  const r = IV.run; if (!r) return;
  r.server = true; r.pct = Math.max(r.pct, Math.max(1, Math.min(99, Number(ev.percent) || 1))); r.lastAt = Date.now(); r.lastPct = r.pct; r.lastMsg = String(ev.message || '');
  r.message = ev.message || 'Traitement serveur en cours…'; r.hint = 'Progression transmise par le serveur — les étapes reflètent les opérations réellement atteintes.';
  r.stage = Math.max(1, Math.min(5, Number(ev.stage) || 1));
  const el = (Date.now() - r.started) / 1000, rate = r.pct / Math.max(1, el);
  r.eta = 'Temps restant estimé : ' + fmtDur(Math.max(1, Math.min(600, rate > 0 ? (100 - r.pct) / rate : r.expected)));
  paintRun();
}
function runTick() {
  const r = IV.run; if (!r || r.state !== 'running') return;
  const sec = (Date.now() - r.started) / 1000;
  if (r.server) {
    const stalled = (Date.now() - r.lastAt) / 1000;
    if (/analyse du besoin métier en cours|analyse métier par l.?IA|appel du moteur IA/i.test(r.lastMsg)) {
      // Pendant l'appel IA, la progression est estimée, sans dépasser 99 %.
      const est = Math.min(99, r.lastPct + Math.floor(stalled / 4)); if (est > r.pct) r.pct = est;
      r.hint = 'Analyse métier par l’IA — progression estimée pendant l’attente de la réponse.';
      r.eta = r.pct >= 99 ? 'Temps restant estimé : réponse IA en attente' : 'Temps restant estimé : calcul en cours…';
    } else if (stalled > 20) { r.hint = 'Le serveur poursuit une opération longue sans nouvelle étape (par exemple, attente de la réponse IA)…'; r.eta = 'Temps restant estimé : recalcul en attente de la prochaine étape'; }
  } else {
    r.pct = Math.min(35, Math.round(3 + 32 * Math.min(1, sec / r.expected)));
    r.eta = 'Temps restant estimé : ' + fmtDur(Math.max(1, r.expected - sec)); r.hint = 'Connexion au serveur et démarrage du traitement…';
  }
  paintRun();
}
function runEnd(ok) {
  clearInterval(IV.timer); IV.timer = null;
  const r = IV.run; if (!r) return;
  const el = Math.max(1, (Date.now() - r.started) / 1000);
  if (ok) {
    try { const old = Number(localStorage.getItem('opo-invest-avg')); localStorage.setItem('opo-invest-avg', String(Math.min(600, Math.max(10, Number.isFinite(old) && old >= 10 ? old * .7 + el * .3 : el)))); } catch {}
    Object.assign(r, { state: 'done', pct: 100, stage: 6, eta: 'Temps restant estimé : 0 s', message: 'Analyse terminée.', hint: 'Traitement terminé — durée réelle : ' + fmtDur(el) + '.' });
  } else Object.assign(r, { state: 'error', message: 'Le traitement a rencontré une erreur.', eta: 'Temps restant estimé : indisponible', hint: `Consultez le message d’erreur affiché sous le ticket ${lvl1Label()} à découper.` });
  paintRun();
}
function runHTML() {
  const r = IV.run; if (!r) return '';
  const sec = Math.floor(((r.state === 'running' ? Date.now() : r.ended || Date.now()) - r.started) / 1000);
  const elapsed = String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  return `<div class="iv-run ${r.state}">
    <div class="iv-run-top"><div><div class="iv-run-title">${r.state === 'running' ? '<span class="spinner"></span> Analyse en cours' : r.state === 'done' ? `${ico('check')} Analyse terminée` : `${ico('warn')} Analyse interrompue`}</div>
      <div class="muted">${esc(r.message)}</div></div>
      <div class="iv-clock">Écoulé : <b>${elapsed}</b><small>${esc(r.eta)}</small></div></div>
    <div class="iv-steps">${RUN_STEPS.map(([t, d], n) => { const k = n + 1, st = r.state === 'done' || k < r.stage ? 'done' : k === r.stage ? (r.state === 'error' ? 'error' : 'active') : ''; return `<div class="iv-step ${st}"><span class="ic">${st === 'done' ? ico('check', 'Fait') : st === 'error' ? '!' : k}</span><b>${esc(n ? t : t + ' ' + lvl1Label())}</b><span>${d}</span></div>`; }).join('')}</div>
    <div class="iv-bar"><i style="width:${r.pct}%"></i></div>
    <div class="iv-run-foot"><span>${esc(r.hint)}</span><b>${r.pct} %</b></div></div>`;
}
function paintRun() { const el = $('#iv-run'); if (el) el.innerHTML = runHTML(); if (IV.run && IV.run.state !== 'running' && !IV.run.ended) IV.run.ended = Date.now(); }

/* ---- Appels serveur ---- */
async function readNdjson(response, onEvent) {
  if (!response.ok && !response.body) throw Error('Erreur HTTP ' + response.status);
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8'); let buffer = '', result = null;
  const handle = line => { let ev; try { ev = JSON.parse(line); } catch (_) { return; } if (ev.type === 'result') result = ev.data; else if (ev.type === 'error') throw Error(ev.message || 'Erreur serveur'); else onEvent(ev); };
  for (;;) {
    const part = await reader.read(); buffer += decoder.decode(part.value || new Uint8Array(), { stream: !part.done });
    let nl; while ((nl = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, nl).trim(); buffer = buffer.slice(nl + 1); if (line) handle(line); }
    if (part.done) break;
  }
  if (buffer.trim()) handle(buffer.trim());
  if (!result) throw Error(response.ok ? 'Le serveur a interrompu le flux de progression avant de transmettre les résultats.' : 'Erreur HTTP ' + response.status);
  return result;
}
async function ivAnalyze() {
  const input = String(IV.input || '').trim(), docsSel = ivPickedDocs();
  if (!input && !docsSel.length) { IV.msg = { kind: 'err', text: 'Saisissez une clé Jira, une URL, une description ou ajoutez au moins un document.' }; return render(); }
  const lockedBy = ivcOpenFor(featureKeyOf(input));
  if (lockedBy) { IV.msg = { kind: 'err', text: `Le découpage de cette Feature est terminé (${ivcDate(lockedBy.at)}) : il est figé. Rouvrez-le d’abord (liste « Découpages terminés ») si vous voulez le relancer.` }; return render(); }
  const prev = S.analyses[featureKeyOf(input)], memory = ivRejMemory(prev);
  if (hasReviewWork(prev) && !await confirmBox(`Ce ticket ${lvl1Label()} a déjà des User Stories acceptées, rejetées ou modifiées.\nRelancer l’analyse remplacera ce travail. Continuer ?`)) return;
  const c = aiCfg(), mode = c.enabled && c.apiKey ? 'IA avancée' : 'moteur local';
  if (ivKey() && !jiraSess.authenticated) toast(`Non connecté à Jira : le ticket ${lvl1Label()} ne sera pas lu (Configuration)`, 'err');
  const documents = [];
  for (const d of docsSel) {
    if (d.size > 20 * 1024 * 1024) { toast(`${d.name} dépasse 20 Mo : ignoré`, 'err'); continue; }
    try { const b = await docBlob(d); documents.push({ name: d.name, type: b.type || '', data: await blobToDataURL(b) }); } catch (e) { toast(`${d.name} : ${e.message}`, 'err'); }
  }
  IV.running = true; IV.early = null; IV.msg = { kind: 'info', text: `Récupération Jira, documents puis analyse avec ${mode}…` };
  const runId = ++IV.runId, ctrl = IV.controller = new AbortController();
  runStart(mode); render();
  let ok = false;
  try {
    const r = await fetch('/api/invest/analyze', { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json', 'X-Outil-Key': KEY }, body: JSON.stringify({ input, ai: c, documents, rejectedStories: memory }) });
    const d = await readNdjson(r, ev => {
      if (runId !== IV.runId) return;
      if (ev.type === 'progress') runServer(ev);
      else if (ev.type === 'feature') { IV.early = Object.assign(IV.early || {}, { title: ev.title }); if (tab === 'invest') render(); }
      else if (ev.type === 'context') { IV.early = ev.data; if (tab === 'invest') render(); }
    });
    if (!d.ok) throw Error(d.error || 'Analyse impossible');
    if (runId !== IV.runId) return;
    const stories = (Array.isArray(d.stories) ? d.stories : (d.stories ? [d.stories] : [])).map(x => Object.assign({}, upgradeStory(x), { reviewStatus: 'pending' }));
    const result = Object.assign({}, d); delete result.stories; delete result.qualityRejectedStories;
    // US rejetées par le contrôle qualité : conservées pour consultation (30 au plus), remplacées à chaque relance
    const rejectedByQuality = (Array.isArray(d.qualityRejectedStories) ? d.qualityRejectedStories : []).slice(0, QREJ_MAX);
    IV.cur = { featureKey: featureKeyOf(input, d.key), input, result, stories, rejectedByQuality };
    if (memory.length) IV.cur.rejectMemory = memory; IV.sel = 0; IV.filter = 'all'; ivResetUi(); saveAnalysis();
    const disc = discLinkAnalysis(input, IV.cur.featureKey);
    let extra = d.aiError ? ` IA indisponible ou contrôle qualité : ${d.aiError}` : ''; if (d.contextWarning) extra += ` Attention : ${d.contextWarning}`; if (disc) extra += ' ' + disc;
    IV.msg = { kind: 'ok', text: `Analyse terminée : ${plural(stories.length, 'US', 'US')} validée${sx(stories.length)}, ${plural(d.qualityRejected || 0, 'rejetée')} par le contrôle qualité, ${plural(d.documentsAnalyzed || 0, 'document')} analysé(s), ${plural(d.imageDocuments || 0, 'image')}, ${plural(d.fileDocuments || 0, 'fichier')} transmis à l’IA.${d.previouslyRejected ? ` ${plural(d.previouslyRejected, 'US')} déjà rejetée${sx(d.previouslyRejected)} par vous non reproposée${sx(d.previouslyRejected)}.` : ''}${extra}` };
    ok = true;
  } catch (e) {
    if (runId === IV.runId && e.name !== 'AbortError') IV.msg = { kind: 'err', text: 'Erreur : ' + e.message };
  } finally {
    if (runId === IV.runId) { runEnd(ok); IV.running = false; IV.controller = null; IV.early = null; if (tab === 'invest') render(); else if (ok) toast('Découpage INVEST terminé', 'ok'); }
  }
}
async function ivAiTest() {
  const c = aiCfg();
  if (!c.apiKey) { IV.aiMsg = { kind: 'err', text: 'Saisissez une clé API IA.' }; return render(); }
  IV.aiMsg = { kind: 'info', text: 'Test de connexion IA…' }; render();
  try {
    const r = await api('/api/invest/ai-test', { ai: c });
    if (!r.data || !r.data.ok) throw Error((r.data && r.data.error) || 'Test IA échoué');
    IV.aiMsg = { kind: 'ok', text: r.data.message };
  } catch (e) { IV.aiMsg = { kind: 'err', text: 'IA indisponible : ' + e.message }; }
  render();
}
async function ivRegen(i, split) {
  const st = ivStories(), x = st[i], c = aiCfg(), r0 = (IV.cur && IV.cur.result) || {};
  IV.ui.busy = i; delete IV.ui.notes[i]; render();
  try {
    const others = st.filter((s, k) => k !== i && (s.reviewStatus || 'pending') !== 'rejected').map(s => s.story);
    const body = { analysisId: r0.analysisId, title: r0.title, key: r0.key, description: r0.description, story: storyPayload(x), otherStories: split ? others : others, instruction: split ? IV.ui.splitText : IV.ui.regenText, rejectedStories: ivRejMemory(IV.cur), ai: c };
    if (split) body.splitCount = IV.ui.splitCount;
    const r = await api('/api/invest/regenerate', body), d = r.data || {};
    if (!d.ok) throw Error(d.error || (split ? 'Découpage impossible' : 'Régénération impossible'));
    if (ivStories()[i] !== x) return;
    if (split) {
      const original = Object.assign({}, x), group = 'split-' + Date.now().toString(36), parts = d.stories || [];
      st.splice(i, 1, ...parts.map((s, k) => Object.assign({}, upgradeStory(s), { reviewStatus: 'pending', splitGroup: group, splitPart: k + 1, splitTotal: parts.length, splitFrom: original })));
      renumberStories(); ivResetUi();
    } else {
      const previous = Object.assign({}, x); delete previous.previous;
      st[i] = Object.assign({}, upgradeStory(d.story), { id: x.id, reviewStatus: 'pending', regenerated: true, edited: false, previous, splitGroup: x.splitGroup, splitPart: x.splitPart, splitTotal: x.splitTotal, splitFrom: x.splitFrom });
      IV.ui.regen = -1; IV.ui.regenText = '';
    }
    if (d.warning) IV.ui.notes[i] = { kind: 'info', text: d.warning };
  } catch (e) { IV.ui.notes[i] = { kind: 'err', text: (split ? 'Découpage impossible : ' : 'Régénération impossible : ') + e.message }; }
  finally { IV.ui.busy = -1; saveAnalysis(); render(); }
}
// « Proposer une remplaçante » : une US rejetée par le PO, jamais écrasée ; la nouvelle s'ajoute à la fin, à valider (IA si activée, sinon moteur local)
async function ivReplace(i) {
  const st = ivStories(), x = st[i], c = aiCfg(), r0 = (IV.cur && IV.cur.result) || {};
  if (!x || x.reviewStatus !== 'rejected' || IV_REJ_NO_REPLACE.includes(ivRejCode(x.rejectReason))) return;
  IV.ui.busy = i; delete IV.ui.notes[i]; render();
  try {
    const others = st.filter((s, k) => k !== i && (s.reviewStatus || 'pending') !== 'rejected').map(s => s.story);
    const body = { analysisId: r0.analysisId, title: r0.title, key: r0.key, description: r0.description, story: storyPayload(x), otherStories: others, replacement: true, rejectReason: ivRejCode(x.rejectReason), rejectedStories: ivRejMemory(IV.cur), ai: c };
    const r = await api('/api/invest/regenerate', body), d = r.data || {};
    if (!d.ok) throw Error(d.error || 'Proposition impossible');
    if (ivStories()[i] !== x) return;
    st.push(Object.assign({}, upgradeStory(d.story), { reviewStatus: 'pending', replacesTitle: x.title || x.story || '' }));
    renumberStories(); IV.filter = 'all'; IV.sel = st.length - 1;
    toast('Remplaçante ajoutée au découpage (à valider)', 'ok');
  } catch (e) { IV.ui.notes[i] = { kind: 'err', text: 'Remplaçante impossible : ' + e.message }; }
  finally { IV.ui.busy = -1; saveAnalysis(); render(); }
}
function ivUnsplit(i) {
  const st = ivStories(), group = st[i].splitGroup, original = st[i].splitFrom; if (!group || !original) return;
  const first = st.findIndex(s => s.splitGroup === group);
  IV.cur.stories = st.filter(s => s.splitGroup !== group); IV.cur.stories.splice(first, 0, original); IV.sel = first;
  renumberStories(); ivResetUi();
}
function ivStoryOp(op, i, btn) {
  const st = ivStories(), x = st[i]; if (!x) return;
  const u = IV.ui;
  if (ivLocked() && !['csv', 'copy-title', 'copy-desc'].includes(op)) return;
  switch (op) {
    case 'accept': x.reviewStatus = 'accepted'; break;
    case 'reject': x.reviewStatus = 'rejected'; if (u.editing === i) u.editing = -1; if (u.regen === i) u.regen = -1; if (u.split === i) u.split = -1; break;
    case 'restore': x.reviewStatus = 'pending'; delete x.rejectReason; break;
    case 'replace': return ivReplace(i);
    case 'edit': u.editing = i; u.regen = u.split = -1; break;
    case 'cancel': u.editing = -1; break;
    case 'save': {
      const val = k => document.getElementById('edit-' + k + '-' + i).value;
      const lines = k => val(k).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      const fail = text => { const el = document.getElementById('edit-error-' + i); el.textContent = text; el.className = 'errbox'; };
      const want = val('want').trim();
      if (!want) return fail('Le champ « Je veux » est obligatoire.');
      const parsed = parseScenarioText(val('scenarios'));
      if (parsed.error) return fail(parsed.error);
      const role = val('role').trim() || 'utilisateur', benefit = val('benefit').trim();
      const updated = { title: val('title').trim() || shortTitle(want), context: val('context').trim(), role, want, benefit, businessValue: val('businessValue').trim(), scenarios: parsed.scenarios };
      LIST_FIELDS.forEach(k => { updated[k] = lines(k); });
      const keys = Object.keys(updated), before = JSON.stringify(keys.map(k => x[k]));
      Object.assign(x, updated); x.story = formatUserStory(role, want, benefit);
      if (JSON.stringify(keys.map(k => x[k])) !== before) x.edited = true;
      u.editing = -1; break;
    }
    case 'regen-open': u.regen = i; u.editing = u.split = -1; u.regenText = ''; delete u.notes[i]; break;
    case 'regen-cancel': u.regen = -1; break;
    case 'regen-run': u.regenText = document.getElementById('regen-' + i).value.trim(); return ivRegen(i, false);
    case 'split-open': u.split = i; u.editing = u.regen = -1; u.splitText = ''; u.splitCount = 2; delete u.notes[i]; break;
    case 'split-cancel': u.split = -1; break;
    case 'split-run': u.splitCount = Number(document.getElementById('split-count-' + i).value) || 2; u.splitText = document.getElementById('split-' + i).value.trim(); return ivRegen(i, true);
    case 'unsplit': ivUnsplit(i); break;
    case 'undo': if (x.previous) st[i] = Object.assign({}, x.previous, { id: x.id, reviewStatus: 'pending' }); delete u.notes[i]; break;
    case 'copy-title': navigator.clipboard.writeText(x.title || '').then(() => toast('Titre copié', 'ok')).catch(() => toast('Copie impossible', 'err')); return;
    case 'csv': ivCsv(x); return;
    case 'copy-desc': copyRich(descriptionHtml(x), descriptionText(x)).then(() => toast('Description copiée : collez-la dans Jira', 'ok')).catch(() => toast('Copie impossible', 'err')); return;
    default: return;
  }
  saveAnalysis(); render();
}
function ivCopyAll() {
  const kept = ivStories().filter(x => x.reviewStatus !== 'rejected');
  copyRich(kept.map(x => `<h3>${esc(x.id)} — ${esc(x.title || '')}</h3>${descriptionHtml(x)}`).join('<hr>'), kept.map(x => `${x.id} — ${x.title || ''}\n\n${descriptionText(x)}`).join('\n\n════════════════\n\n'))
    .then(() => toast(`${plural(kept.length, 'US', 'US')} copiée${sx(kept.length)}`, 'ok')).catch(() => toast('Copie impossible', 'err'));
}
// Export CSV pour l'importeur de Jira : aperçu, puis téléchargement (aucun appel à Jira)
function ivFeatureRef() {
  const k = IV.cur && IV.cur.featureKey, i = k && !k.startsWith('libre:') ? iss(k) : null, res = (IV.cur && IV.cur.result) || {};
  return { key: k && !k.startsWith('libre:') ? k : '', id: i ? i.id || '' : '', title: (i && i.summary) || res.title || '', level: i ? i.level : undefined };
}
// one : une seule US (bouton « Exporter cette US (CSV) » de sa carte) ; sinon toutes les US gardées
function ivCsv(one) {
  const f = ivFeatureRef(), ex = jiraCsvExport(one ? [one] : ivStories(), f);
  if (!ex.count) return toast('Aucune US à exporter', 'err');
  const day = new Date().toISOString().slice(0, 10), name = `US-${f.key || 'libre'}${one ? '-' + String(one.id || 'US').replace(/[^A-Za-z0-9-]+/g, '-') : ''}-${day}.csv`;
  const c = { accepted: 0, pending: 0 }; ex.stories.forEach(x => { if (x.reviewStatus === 'accepted') c.accepted++; else c.pending++; });
  modal(one ? 'Exporter cette US pour Jira (CSV)' : 'Exporter pour Jira (CSV)', `<p>${one ? `Une seule US (${c.accepted ? 'acceptée' : 'à valider'}), pratique pour un premier essai d’import` : `${ex.count} US (${plural(c.accepted, 'acceptée')}, ${c.pending} à valider ; les US rejetées sont exclues)`}, au format de l’importeur CSV de Jira. Prism n’écrit rien dans Jira : c’est vous qui importez le fichier.</p>
    <p>Parent : ${ex.parent ? `<b>${esc(ex.parent)}</b> — ${esc(f.title)} <span class="muted">(identifiant Jira ${esc(ex.parentId)})</span>` : '<b>aucun</b>'} · Type : Story · Labels : prism${f.key && !ex.parent ? ', feature-' + esc(f.key) : ''}</p>
    ${ex.warnings.map(w => `<div class="warnbox">${esc(w)}</div>`).join('')}
    <div style="max-height:40vh;overflow:auto"><table class="grid"><tbody>${ex.stories.map(x => `<tr><td class="key">${esc(x.id || '')}</td><td>${esc(x.title || '')}</td><td class="muted">${x.reviewStatus === 'accepted' ? 'acceptée' : 'à valider'}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted">Dans Jira : importez le fichier depuis l’import CSV (encodage UTF-8, séparateur virgule), puis faites correspondre les colonnes Summary → Résumé, Issue Type → Type de ticket (Work Type), Issue ID → ID de ticket (Work item ID), Description → Description, Parent → Parent, Labels → Étiquettes. Fichier : ${esc(name)}</p>`, [
    { label: 'Annuler' },
    { label: 'Télécharger le CSV', cls: 'primary', act: () => { download(new Blob([ex.csv], { type: 'text/csv;charset=utf-8' }), name); toast(`${plural(ex.count, 'US', 'US')} exportée${sx(ex.count)} : importez le fichier dans Jira`, 'ok'); } },
  ]);
}
function ivOpen(k) { const a = analysesOf(k); if (!a) return; IV.sel = 0; IV.filter = 'all'; IV.cur = Object.assign({}, a, { stories: a.stories.map(upgradeStory) }); IV.input = a.input || ''; ivResetUi(); IV.msg = { kind: 'info', text: `Reprise de l’analyse « ${(a.result && a.result.title) || a.featureKey} » du ${new Date(a.savedAt).toLocaleString('fr-FR')}, avec vos validations et modifications.` }; go('invest'); }
function ivReset() {
  IV.runId++; if (IV.controller) IV.controller.abort();
  clearInterval(IV.timer); IV.timer = null;
  Object.assign(IV, { input: '', picked: {}, running: false, controller: null, msg: null, run: null, early: null, cur: null, sel: 0, filter: 'all' }); ivResetUi(); render();
}

/* ---- Rendu de l'onglet ---- */
function editFormHtml(x, i) {
  const field = (k, label, value, kind) => `<label class="f" for="edit-${k}-${i}">${esc(label)}</label>${kind ? `<textarea class="f-input${kind === 'scenarios' ? ' iv-sc' : ''}" rows="${kind === 'scenarios' ? 10 : 3}" id="edit-${k}-${i}">${esc(value)}</textarea>` : `<input type="text" class="f-input" id="edit-${k}-${i}" value="${esc(value)}">`}`;
  const list = k => (x[k] || []).join('\n');
  return `<div class="iv-body">${field('title', 'Titre', x.title || '')}${field('context', 'Pourquoi faisons-nous cette US ? / Quel contexte ? / Faits générateurs', x.context || '', 'text')}
    <div class="grid3">${['role', 'want', 'benefit'].map((k, n) => `<div>${field(k, ['En tant que', 'Je veux', 'Afin de'][n], x[k] || '')}</div>`).join('')}</div>
    ${field('businessValue', 'Enjeux métier / Valeur Métier', x.businessValue || '', 'text')}
    <div class="grid2"><div>${field('dependencies', 'Dépendances (une par ligne)', list('dependencies'), 'text')}</div><div>${field('risks', 'Risques (un par ligne)', list('risks'), 'text')}</div></div>
    ${field('scenarios', "Critères d'acceptation (point de vue utilisateur)", scenarioText(x.scenarios), 'scenarios')}
    <p class="muted">Une ligne « Scénario n : titre » par scénario, puis « Étant donné que », « Et que », « Lorsque », « Alors » ; « - » détaille le résultat.</p>
    <div class="grid2"><div>${field('technicalInfo', 'Infos techniques (une par ligne)', list('technicalInfo'), 'text')}</div><div>${field('businessRules', 'Règles métier (une par ligne)', list('businessRules'), 'text')}</div>
    <div>${field('docLinks', 'Liens vers la doc (un par ligne)', list('docLinks'), 'text')}</div><div>${field('dashboardLinks', 'Liens vers tableau de bord (un par ligne)', list('dashboardLinks'), 'text')}</div></div>
    <div id="edit-error-${i}"></div>
    <div class="toolbar" style="margin-top:10px"><button class="btn primary" data-act="iv-story" data-op="save" data-index="${i}">Enregistrer</button><button class="btn" data-act="iv-story" data-op="cancel" data-index="${i}">Annuler</button></div></div>`;
}
const IV_MAIN = ['objective', 'businessValue', 'scenarios'];
const IV_SHORT = { context: 'Contexte', dependencies: 'Dépendances', risks: 'Risques', technicalInfo: 'Infos techniques', businessRules: 'Règles métier', docLinks: 'Liens doc', dashboardLinks: 'Tableau de bord' };
const IV_ST_ICON = { pending: '<span class="iv-toc-o" aria-hidden="true"></span>', accepted: ico('check'), rejected: ico('x') };
const IV_ST_LABEL = { pending: 'À valider', accepted: 'Acceptée', rejected: 'Rejetée' };
const IV_FILTERS = [['all', 'Toutes'], ['pending', 'À valider'], ['accepted', 'Acceptées'], ['rejected', 'Rejetées']];
const ivStatus = x => (x && x.reviewStatus) || 'pending';
// US affichée à droite (index), toujours dans les bornes : le découpage, l'annulation et la suppression changent la liste
const ivSel = () => Math.min(Math.max(IV.sel || 0, 0), Math.max(ivStories().length - 1, 0));
// US du sommaire : celles du filtre, plus l'US affichée même si elle n'y est plus (on vient de l'accepter, par exemple)
const ivVisible = () => ivStories().map((x, k) => k).filter(k => IV.filter === 'all' || ivStatus(ivStories()[k]) === IV.filter || k === ivSel());
function ivSideHTML(st) {
  const c = { pending: 0, accepted: 0, rejected: 0 }; st.forEach(x => c[ivStatus(x)]++); const n = { all: st.length, ...c }, sel = ivSel();
  const list = ivVisible();
  return `<aside class="iv-side"><nav aria-label="Sommaire des User Stories">
    <div class="iv-filters" role="group" aria-label="Filtrer les User Stories">${IV_FILTERS.map(([f, l]) => `<button class="iv-filter" data-act="iv-filter" data-f="${f}" aria-pressed="${IV.filter === f}">${l} <span class="iv-filter-n">${n[f]}</span></button>`).join('')}</div>
    <ul class="iv-toc-list">${list.map(k => { const x = st[k], r = ivStatus(x);
      return `<li><button class="iv-toc-i rv-${r}" data-act="iv-goto" data-index="${k}" ${k === sel ? 'aria-current="true"' : ''}>${IV_ST_ICON[r]}<span class="iv-toc-id">${esc(x.id || 'US')}</span><span class="iv-toc-t">${esc(x.title || '')}</span><span class="iv-toc-s">${IV_ST_LABEL[r]}</span></button></li>`; }).join('') || '<li class="muted iv-toc-none">Aucune US dans ce filtre.</li>'}</ul></nav></aside>`;
}
function ivDetailBarHTML(st) {
  const sel = ivSel(), x = st[sel], r = ivStatus(x), vis = ivVisible(), pos = vis.indexOf(sel), hasPending = st.some(s => ivStatus(s) === 'pending');
  const b = (act, label, extra = '', cls = '') => `<button class="btn small ${cls}" data-act="${act}" ${extra}>${label}</button>`;
  return `<div class="iv-dbar"><span class="iv-dpos" aria-hidden="true">${esc(x.id || 'US')} · ${pos + 1} / ${vis.length}</span>
    ${b('iv-step', `${ico('down')}`, `data-dir="-1" aria-label="US précédente" title="US précédente (K, ou flèche haut dans le sommaire)" ${pos > 0 ? '' : 'disabled'}`, 'iv-prev')}${b('iv-step', ico('down'), `data-dir="1" aria-label="US suivante" title="US suivante (J, ou flèche bas dans le sommaire)" ${pos < vis.length - 1 ? '' : 'disabled'}`, 'iv-nextb')}
    <span class="grow"></span>
    ${ivLocked() ? '' : `${r !== 'rejected' ? `<button class="btn small" data-act="iv-story" data-op="reject" data-index="${sel}" title="Rejeter (R)">${ico('x')} Rejeter</button>` : ''}
    ${r !== 'accepted' && r !== 'rejected' ? `<button class="btn small ok" data-act="iv-story" data-op="accept" data-index="${sel}" title="Accepter (A)">${ico('check')} Accepter</button>` : ''}
    ${r !== 'rejected' ? `<button class="btn small primary" data-act="iv-accnext" ${hasPending || r === 'pending' ? '' : 'disabled'} title="${r === 'pending' ? 'Accepter cette US et aller à la prochaine à valider' : 'Aller à la prochaine à valider'}">${r === 'pending' ? 'Accepter et suivante' : 'Suivante à valider'} ${ico('down')}</button>` : ''}`}</div>`;
}
function ivLive(text) {
  let el = document.getElementById('iv-live');
  if (!el) { el = document.createElement('div'); el.id = 'iv-live'; el.className = 'sr-only'; el.setAttribute('aria-live', 'polite'); document.body.appendChild(el); }
  el.textContent = text;
}
// Affiche l'US i : le détail est redessiné, le focus revient là où l'utilisateur agissait, la page remonte au détail si besoin
function ivSelect(i, focus) {
  const n = ivStories().length; if (!n) return;
  IV.sel = Math.min(Math.max(i, 0), n - 1); const x = ivStories()[IV.sel];
  render();
  const sel = ivSel(), q = focus === 'card' ? '#iv-us-' + sel : focus === 'item' ? `.iv-side [data-index="${sel}"]` : focus;
  const f = q && $(q); if (f && !f.disabled) f.focus({ preventScroll: true });
  const d = $('.iv-detail'), top = $('header.top');
  if (d && d.getBoundingClientRect().top < (top ? top.offsetHeight : 0)) scrollTo({ top: Math.max(0, d.getBoundingClientRect().top + scrollY - (top ? top.offsetHeight : 0) - 12), behavior: 'auto' });
  ivLive(`${x.id || 'US'} sur ${n}, ${IV_ST_LABEL[ivStatus(x)].toLowerCase()} : ${x.title || ''}`);
}
function ivStep(dir, focus) { const vis = ivVisible(), p = vis.indexOf(ivSel()), k = vis[p + dir]; if (k !== undefined) ivSelect(k, focus); }
// Prochaine US à valider après l'US affichée (en repartant du début s'il n'y en a plus après)
function ivNextPending() { const st = ivStories(), sel = ivSel(), order = st.map((x, k) => k); return order.slice(sel + 1).concat(order.slice(0, sel)).find(k => ivStatus(st[k]) === 'pending'); }
function ivAccNext() {
  const st = ivStories(), sel = ivSel(); if (!st[sel] || ivLocked()) return;
  if (ivStatus(st[sel]) === 'pending') { st[sel].reviewStatus = 'accepted'; saveAnalysis(); }
  const k = ivNextPending();
  if (k === undefined) { render(); toast('Toutes les US sont traitées', 'ok'); return; }
  ivSelect(k, 'card');
}
// Clavier : flèches haut et bas (ou K et J) changent d'US, A accepte, R rejette ; jamais pendant une saisie, une modification, une régénération ou une fenêtre ouverte
document.addEventListener('keydown', e => {
  if (tab !== 'invest' || IV.running || !ivStories().length || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
  if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]') || $('#modal-root .modal-back')) return;
  const u = IV.ui, k = e.key.toLowerCase(), sel = ivSel(), x = ivStories()[sel];
  if (u.editing >= 0 || u.regen >= 0 || u.split >= 0 || u.busy >= 0) return;
  const locked = ivLocked(), where = e.target.closest && e.target.closest('.iv-side') ? 'item' : 'card';
  // Les flèches ne servent qu'au sommaire (ailleurs elles font défiler la page) ; J et K marchent partout
  const arrows = where === 'item';
  if (k === 'j' || (arrows && k === 'arrowdown')) { e.preventDefault(); ivStep(1, where); }
  else if (k === 'k' || (arrows && k === 'arrowup')) { e.preventDefault(); ivStep(-1, where); }
  else if (locked) return;
  else if (k === 'a' && ivStatus(x) === 'pending') { e.preventDefault(); ivStoryOp('accept', sel); ivSelect(sel, where); }
  else if (k === 'r' && ivStatus(x) !== 'rejected') { e.preventDefault(); ivStoryOp('reject', sel); ivSelect(sel, where); }
});
document.addEventListener('toggle', e => { const d = e.target; if (d.matches && d.matches('details.iv-more') && IV.ui) IV.ui.more[d.dataset.index] = d.open; }, true);
function ivCoverTag(x) {
  const reqs = ivReqs(); if (!reqs.length) return '';
  const k = ivCoverOf(x, reqs); if (!k.length) return '';
  return `<span class="iv-tag" title="${esc(k.map(v => `E${v + 1} : ${reqs[v]}`).join(' / '))}">COUVRE ${k.map(v => 'E' + (v + 1)).join(', ')}</span>`;
}
function storyCardHTML(x, i) {
  const u = IV.ui, locked = ivLocked(), st = x.reviewStatus || 'pending', isAi = Boolean(x.quality && String(x.quality).includes('IA')), ready = aiReady(), busy = u.busy === i;
  const head = `<div class="iv-head"><span class="iv-id">${esc(x.id || 'US')}</span><span class="iv-title">${esc(x.title || '')}</span>
    <span class="iv-tag ${isAi ? 'ai' : ''}">${isAi ? `${ico('ai')} IA` : 'LOCAL'}</span><span class="iv-tag rv-${st}">${REVIEW_LABELS[st]}</span>
    ${x.restoredDespiteQuality ? '<span class="iv-tag ed" title="Cette US avait été rejetée par le contrôle qualité ; vous l’avez rétablie">RÉTABLIE MALGRÉ LE CONTRÔLE QUALITÉ</span>' : ''}${ivCoverTag(x)}${x.replacesTitle ? `<span class="iv-tag ai" title="Proposée pour remplacer : ${esc(x.replacesTitle)}">REMPLAÇANTE</span>` : ''}${x.edited ? '<span class="iv-tag ed">MODIFIÉE</span>' : ''}${x.regenerated ? '<span class="iv-tag ed">RÉGÉNÉRÉE</span>' : ''}
    ${x.splitGroup ? `<span class="iv-tag ai" title="Issue du découpage de : ${esc(x.splitFrom && (x.splitFrom.title || x.splitFrom.story) || '')}">${ico('cut')} DÉCOUPAGE ${x.splitPart}/${x.splitTotal}</span>` : ''}</div>`;
  if (st === 'rejected') {
    const rc = ivRejCode(x.rejectReason), rnote = u.notes[i];
    return `<div class="iv-story rejected" id="iv-us-${i}" tabindex="-1">${head}<div class="toolbar" style="padding:8px 14px;margin:0"><span class="muted" style="flex:1">${esc(x.story || '')}</span>
      <select class="f-input" style="width:auto" data-ivrej="${i + 1}" aria-label="Motif du rejet (facultatif)" ${busy || locked ? 'disabled' : ''}><option value="">Motif du rejet (facultatif)</option>${IV_REJ_REASONS.map(([c, l]) => `<option value="${c}" ${c === rc ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
      ${locked || IV_REJ_NO_REPLACE.includes(rc) ? '' : `<button class="btn small" data-act="iv-story" data-op="replace" data-index="${i}" ${busy ? 'disabled' : ''} title="Ajoute une autre US au découpage (IA si activée, sinon moteur local), sans toucher à celle-ci">${busy ? 'Recherche…' : 'Proposer une remplaçante'}</button>`}
      ${locked ? '' : `<button class="btn small" data-act="iv-story" data-op="restore" data-index="${i}" ${busy ? 'disabled' : ''}>Rétablir</button>`}</div>${rnote ? `<div class="${rnote.kind === 'err' ? 'errbox' : 'hint'}" style="margin:0 14px 8px">${esc(rnote.text)}</div>` : ''}</div>`;
  }
  if (u.editing === i) return `<div class="iv-story ${st}" id="iv-us-${i}" tabindex="-1">${head}${editFormHtml(x, i)}</div>`;
  const note = u.notes[i];
  const regen = u.regen === i ? `<div class="iv-panel"><label class="f" for="regen-${i}">Consigne pour l’IA (facultatif)</label><input type="text" class="f-input" id="regen-${i}" value="${esc(u.regenText)}" placeholder="Ex. : découper plus finement, ajouter les cas d’erreur, rôle = gestionnaire…" ${busy ? 'disabled' : ''}>
    <div class="toolbar" style="margin:8px 0 0"><button class="btn primary small" data-act="iv-story" data-op="regen-run" data-index="${i}" ${busy ? 'disabled' : ''}>${busy ? 'Régénération en cours…' : 'Lancer la régénération'}</button><button class="btn small" data-act="iv-story" data-op="regen-cancel" data-index="${i}" ${busy ? 'disabled' : ''}>Annuler</button></div></div>` : '';
  const split = u.split === i ? `<div class="iv-panel"><label class="chk">Nombre d’US <select id="split-count-${i}" ${busy ? 'disabled' : ''}>${[2, 3, 4, 5, 6].map(n => `<option value="${n}" ${n === u.splitCount ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="f" for="split-${i}">Consigne pour l’IA (facultatif)</label><input type="text" class="f-input" id="split-${i}" value="${esc(u.splitText)}" placeholder="Ex. : par type de client, séparer le cas nominal des cas d’erreur…" ${busy ? 'disabled' : ''}>
    <div class="toolbar" style="margin:8px 0 0"><button class="btn primary small" data-act="iv-story" data-op="split-run" data-index="${i}" ${busy ? 'disabled' : ''}>${busy ? 'Découpage en cours…' : 'Lancer le découpage'}</button><button class="btn small" data-act="iv-story" data-op="split-cancel" data-index="${i}" ${busy ? 'disabled' : ''}>Annuler</button></div></div>` : '';
  const b = (op, label, extra = '', cls = '') => `<button class="btn small ${cls}" data-act="iv-story" data-op="${op}" data-index="${i}" ${extra}>${label}</button>`;
  const aiAttr = ready && !busy ? '' : `disabled title="Activez l’analyse IA et renseignez une clé API"`;
  const actions = `<div class="toolbar" style="margin:12px 0 0">${locked ? '' : `${st !== 'accepted' ? b('accept', `${ico('check')} Accepter`, '', 'ok') : ''}${b('reject', `${ico('x')} Rejeter`)}${b('edit', `${ico('edit')} Modifier`)}
    ${b('regen-open', `${ico('sync')} Régénérer`, aiAttr)}${b('split-open', `${ico('cut')} Découper`, aiAttr)}${x.previous ? b('undo', `${ico('undo')} Version précédente`) : ''}${x.splitGroup ? b('unsplit', `${ico('undo')} Annuler le découpage`) : ''}`}
    <span class="grow"></span>${b('csv', 'Exporter (CSV)', 'title="Exporter cette seule US pour l’importeur CSV de Jira"')}${b('copy-title', 'Copier le titre')}${b('copy-desc', 'Copier la description', '', 'primary')}</div>`;
  const src = (x.sourceEvidence || []).filter(Boolean).join(' | ') || x.requirement || x.source || '';
  const invest = `<details class="iv-invest"><summary>Analyse INVEST</summary><div class="chips" style="margin:8px 0">${Object.entries(x.invest || {}).map(([k, v]) => `<span class="iv-tag ${v ? 'rv-accepted' : 'rv-pending'}">${esc(k)} ${v ? ico('check', 'respecté') : '!'}</span>`).join('')}</div>${src ? `<div class="muted">Sources : ${esc(src)}</div>` : ''}${x.notes ? `<div class="iv-notes">${ico('idea')} ${esc(x.notes)}</div>` : ''}</details>`;
  const tplSec = sec => { const c = sectionContentHtml(sec, x); return `<div class="tpl-sec tone-${sec.tone}"><div class="tpl-label">${ico(TONE_ICON[sec.tone] || 'note')} ${esc(sec.label)}</div>${c || '<div class="muted">—</div>'}</div>`; };
  // L'essentiel se lit d'abord (objectif, valeur, critères d'acceptation) ; le reste est replié, sans section vide
  const main = IV_MAIN.map(k => TEMPLATE_SECTIONS.find(sec => sec.key === k)), more = TEMPLATE_SECTIONS.filter(sec => !IV_MAIN.includes(sec.key) && sectionContentHtml(sec, x));
  const moreHtml = more.length ? `<details class="iv-more" data-index="${i}" ${u.more[i] ? 'open' : ''}><summary>Plus de détails : ${more.map(sec => esc(IV_SHORT[sec.key] || sec.label)).join(', ')}</summary><div class="tpl">${more.map(tplSec).join('')}</div></details>` : '';
  return `<div class="iv-story ${st}" id="iv-us-${i}" tabindex="-1">${head}<div class="iv-body"><div class="tpl">${main.map(tplSec).join('')}</div>${moreHtml}
    ${invest}${note ? `<div class="${note.kind === 'err' ? 'errbox' : 'hint'}" style="margin-top:10px">${esc(note.text)}</div>` : ''}${regen}${split}${actions}</div></div>`;
}
function contextHTML(d) {
  if (!d) return '';
  const at = d.attachments || [];
  return `<details class="iv-context" ${IV.running ? 'open' : ''}><summary><b>${ico('note')} Contexte de l’analyse</b> · ${esc(d.key || 'Description libre')} · ${d.mode === 'jira' ? `ticket ${esc(lvl1Label())} lu dans Jira` : 'sans Jira'} · ${d.aiUsed ? 'IA' : 'moteur local'}</summary>
    <div class="iv-ctx-text">${esc(d.description || 'Aucune description')}</div>
    ${at.length ? `<div style="margin-top:8px"><b style="font-size:var(--t-xs)">${ico('clip')} Sources Jira et documents</b>${at.map(a => `<div class="attach"><span class="n">${esc(a.name)} <span class="muted">${esc(a.mimeType || 'fichier')}</span></span><span class="iv-tag ${/prêt|extrait/.test(String(a.status || '')) ? 'rv-accepted' : /IA/.test(String(a.status || '')) ? 'ai' : 'rv-pending'}">${esc(a.status || '')}</span></div>`).join('')}</div>` : ''}</details>`;
}
function ivFeatInfoHTML() { const kf = ivKey() && iss(ivKey()); return kf ? `<p class="muted" style="margin:6px 0 0">${typeBadge(kf)} ${esc(kf.summary)} · ${stBadge(kf)}</p>` : ''; }
function ivDocsHTML() {
  const key = ivKey();
  const linked = S.docs.filter(d => key && d.key === key), others = S.docs.filter(d => !(key && d.key === key));
  const docRow = d => `<label class="attach" style="cursor:pointer"><input type="checkbox" data-ivdoc="${d.id}" ${ivDocChecked(d) ? 'checked' : ''} ${IV.running ? 'disabled' : ''}><span class="kind">${d.kind}</span><span class="n">${esc(d.name)}</span><span class="muted">${d.key ? esc(d.key) : ''}</span></label>`;
  return (linked.length ? linked.map(docRow).join('') : `<p class="muted">${key ? 'Aucun document rattaché à ' + esc(key) + '.' : 'Aucun document rattaché.'}</p>`) +
    (others.length ? `<details style="margin-top:6px"><summary class="muted" style="cursor:pointer">Autres documents de la bibliothèque (${others.length})</summary>${others.map(docRow).join('')}</details>` : '');
}
function qrejTile(view) {
  const n = (!IV.running && IV.cur && view === IV.cur.result && Array.isArray(IV.cur.rejectedByQuality)) ? IV.cur.rejectedByQuality.length : ((view && view.qualityRejected) || 0), inner = `<span class="tile-l">Rejetées par le contrôle qualité</span><span class="tile-v">${n ? ico('warn') + ' ' : ''}${n}</span>`;
  // Avec des US rejetées, la tuile est un bouton qui ouvre le panneau de consultation (jamais sur cet écran)
  if (n && !IV.running) return `<button type="button" class="tile tile-btn bad" data-act="qrej-open" title="Consulter les US rejetées par le contrôle qualité">${inner}<span class="tile-s">Voir le détail</span></button>`;
  return `<div class="tile${n ? ' bad' : ''}">${inner}</div>`;
}
function ivResultsHTML() {
  const st = ivStories(), c = { pending: 0, accepted: 0, rejected: 0 }; st.forEach(x => c[x.reviewStatus || 'pending']++);
  const res = IV.cur && IV.cur.result, view = IV.early && IV.running ? IV.early : res;
  if (!view) return '';
  return `<section class="panel">
    <div class="tiles">
      ${statTile('US validées', res && !IV.running ? st.length : 0, res && !IV.running ? homeStack([['acceptées', c.accepted, 'c-done'], ['à valider', c.pending, 'c-new']]) : '')}
      ${qrejTile(view)}
      ${statTile('Documents analysés', (view && view.documentsAnalyzed) || 0)}
    </div>
    <div class="toolbar" style="justify-content:space-between"><div><h2 style="margin:0">User Stories générées</h2><div class="muted">${esc((view && view.title) || '')}${res && !IV.running ? ` · ${st.length} US · ${res.aiUsed ? 'IA' : 'moteur local'} · ${plural(c.accepted, 'acceptée')}, ${plural(c.rejected, 'rejetée')}, ${c.pending} à valider` : ''}</div></div>
      <div class="toolbar" style="margin:0"><button class="btn" data-act="iv-copyall" ${res && !IV.running && st.length ? '' : 'disabled'}>Copier tout</button>
      ${res && !IV.running && !ivLocked() ? `<button class="btn" data-act="iv-finish" ${st.length ? '' : 'disabled'} title="Fige ce découpage et le range dans les découpages terminés : plus aucune modification">${ico('check')} Terminer le découpage</button>` : ''}<button class="btn" data-act="iv-csv" title="Fichier CSV à importer dans Jira (import CSV natif) : une Story par US gardée, rattachée au ticket ${esc(lvl1Label())} si possible" ${res && !IV.running && st.length ? '' : 'disabled'}>Exporter pour Jira (CSV)</button></div></div>
    ${res && !IV.running ? ivBannerHTML() : ''}
    ${res && !IV.running ? ivRejBilanHTML(st) : ''}
    ${res && !IV.running ? ivCoverHTML(st) : ''}
    ${contextHTML(view)}
    ${IV.running ? `<div class="empty">Ticket ${esc(lvl1Label())} récupéré. Analyse des documents et génération des User Stories en cours…</div>` : st.length ? `<div class="iv-md">${ivSideHTML(st)}<div class="iv-detail">${ivDetailBarHTML(st)}${storyCardHTML(st[ivSel()], ivSel())}</div></div>` : '<div class="empty">Aucune User Story validée n’a été générée.</div>'}
  </section>`;
}
function paintInvest() { [['#iv-featinfo', ivFeatInfoHTML], ['#iv-docs', ivDocsHTML], ['#iv-results', ivResultsHTML]].forEach(([id, f]) => { const el = $(id); if (el) el.innerHTML = f(); }); }
/* ---- Aide « Comment ça marche ? » de l'onglet (fenêtre à sommaire helpModal, discovery.js), contenu statique ---- */
const IV_HELP_BTN = '<button class="btn small disc-help-btn" data-act="iv-help" title="Avec ou sans IA, documents métier, revue des User Stories, passage dans Jira">Comment ça marche ?</button>';
const IV_HELP = () => [
  ['why', 'À quoi ça sert', `<p>Découper un ticket ${esc(lvl1Label())} en User Stories <b>INVEST</b> (indépendantes, négociables, porteuses de valeur, estimables, petites, testables), rédigées au format du template de l’équipe.</p>
    <p>Choisissez le ticket dans la liste, saisissez sa clé, ou décrivez la ${esc(lvl1Label())} si elle n’existe pas encore dans Jira, puis « Générer les User Stories ».</p>`],
  ['engine', 'Avec ou sans IA', `<dl class="disc-help-dl"><dt>Sans IA</dt><dd>Le moteur local de Prism propose un premier découpage, à partir des comportements attendus (un par ligne : un acteur, une action).</dd>
    <dt>Avec l’IA</dt><dd>Cochez « Activer l’analyse IA avancée », choisissez le fournisseur et collez votre clé API, puis « Tester l’IA ».</dd></dl>
    <p class="disc-help-tip">La clé IA reste dans ce navigateur, hors sauvegardes. Le contenu du ticket et des documents part chez le fournisseur choisi : respectez les règles de votre entreprise.</p>`],
  ['docs', 'Documents métier', `<p>Les pièces jointes du ticket sont lues dans Jira. Ajoutez vos specs, comptes rendus ou maquettes : ils sont rangés dans l’onglet Documents, rattachés au ticket, et nourrissent le découpage.</p>`],
  ['review', 'Revue et passage dans Jira', `<p>Chaque User Story passe un contrôle qualité. Acceptez-la, modifiez-la, régénérez-la ou découpez-la encore.</p>
    <p>Puis copiez-collez-les dans Jira, ou « Exporter pour Jira (CSV) » pour l’importeur CSV de Jira. Prism ne crée rien dans Jira : c’est vous qui importez.</p>`],
];
function ivHelp() { helpModal('iv-help', 'Découpage INVEST : comment ça marche', IV_HELP(), null, [{ label: 'Fermer' }]); }
function viewInvest() {
  const a = S.settings.ai, prov = AI_PROVIDERS[a.provider] || AI_PROVIDERS.custom, key = ivKey();
  const feats = ordered().filter(i => i.level >= 1 && !i.subtask);
  const view = IV.early && IV.running ? IV.early : IV.cur && IV.cur.result;
  const hist = Object.values(S.analyses).filter(x => x && Array.isArray(x.stories) && !ivcOpenFor(x.featureKey)).sort((x, y) => String(y.savedAt).localeCompare(String(x.savedAt)));
  return `${pageHead({ title: `Découpage INVEST d’un ticket ${lvl1Label()}`, help: IV_HELP_BTN,
    actions: `<label class="chk iv-switch"><input type="checkbox" data-ivai="enabled" ${a.enabled ? 'checked' : ''} ${IV.running ? 'disabled' : ''}> Activer l’analyse IA avancée</label>`,
    sub: `Transforme un ticket ${esc(lvl1Label())} de Jira (ou une description) en User Stories au format du template de l’équipe, à copier-coller dans Jira ou à importer en CSV. Sans IA, un moteur local fait un premier découpage.` })}
  <section class="panel">
    <h3>Fournisseur d’IA</h3>
    <div class="iv-ai">
      <div><label class="f">Fournisseur</label><select class="f-input" data-ivai="provider" ${IV.running ? 'disabled' : ''}>${[['openrouter', 'OpenRouter · gratuit'], ['openai', 'OpenAI'], ['anthropic', 'Anthropic Claude'], ['custom', 'Endpoint compatible']].map(([v, l]) => `<option value="${v}" ${a.provider === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div><label class="f">Endpoint API</label><input type="text" class="f-input" data-ivai="endpoint" value="${esc(a.endpoint)}" placeholder="${esc(prov.endpoint || 'https://…')}" ${IV.running ? 'disabled' : ''}></div>
      <div><label class="f">Modèle</label><input type="text" class="f-input" data-ivai="model" value="${esc(a.model)}" placeholder="${esc(prov.model || 'modèle')}" ${IV.running ? 'disabled' : ''}></div>
      <div><label class="f">Clé API</label><input type="password" class="f-input" id="iv-aikey" value="${esc(aiKey())}" placeholder="${esc(prov.key)}" autocomplete="off" ${IV.running ? 'disabled' : ''}></div>
      <div style="align-self:end"><button class="btn" data-act="iv-aitest" ${IV.running ? 'disabled' : ''}>Tester l’IA</button></div>
    </div>
    ${IV.aiMsg ? `<div class="${IV.aiMsg.kind === 'err' ? 'errbox' : IV.aiMsg.kind === 'ok' ? 'okbox' : 'hint'}" style="margin-top:10px">${esc(IV.aiMsg.text)}</div>` : ''}
    <p class="muted" style="margin:8px 0 0">${prov.help} · La clé IA reste dans ce navigateur (hors sauvegardes). Le contenu du ticket ${esc(lvl1Label())} et des documents est envoyé au fournisseur d’IA choisi : respectez les règles de votre entreprise.</p>
  </section>
  <div class="iv-grid">
    <section class="panel">
      <h3>${ico('cut')} ${esc(lvl1Label())} à découper</h3>
      ${feats.length ? `<select class="f-input" data-ivpick="1" aria-label="${esc('Choisir un ticket ' + lvl1Label() + ' du backlog Jira')}" ${IV.running ? 'disabled' : ''} style="margin-bottom:8px"><option value="">Choisir un ticket ${esc(lvl1Label())} du backlog Jira…</option>${feats.map(i => `<option value="${esc(i.key)}" ${key === i.key ? 'selected' : ''}>${esc(i.key + ' · ' + short(i.summary, 70))}</option>`).join('')}</select>` : ''}
      <textarea class="f-input" rows="7" data-iv="input" aria-label="${esc(lvl1Label() + ' à découper : clé, URL Jira ou description')}" ${IV.running ? 'disabled' : ''} placeholder="Clé ou URL Jira (ex. PAY-12)&#10;&#10;ou décrivez votre ${esc(lvl1Label())} ici…">${esc(IV.running && view && view.title ? view.title + '\n\nTraitement en cours…' : IV.input)}</textarea>
      <div id="iv-featinfo">${ivFeatInfoHTML()}</div>
      <div class="toolbar" style="margin:10px 0 0"><button class="btn primary" data-act="iv-go" ${IV.running ? 'disabled' : ''}>${ico('ai')} Générer les User Stories</button>
        <button class="btn" data-act="iv-reset" title="Effacer le ticket ${esc(lvl1Label())}, la sélection de documents, la progression et le résultat affiché">${ico('reset')} Tout réinitialiser</button></div>
      ${IV.msg ? `<div class="${IV.msg.kind === 'err' ? 'errbox' : IV.msg.kind === 'ok' ? 'okbox' : 'hint'}" style="margin-top:10px">${esc(IV.msg.text)}</div>` : ''}
    </section>
    <section class="panel">
      <h3>${ico('docs')} Documents métier</h3>
      <p class="muted" style="margin-top:0">Les pièces jointes du ticket ${esc(lvl1Label())} sont lues automatiquement dans Jira. Ajoutez vos specs, comptes rendus ou maquettes : ils sont rangés dans la bibliothèque, rattachés à ce ticket.</p>
      <div id="iv-docs">${ivDocsHTML()}</div>
      <button class="btn small" data-act="iv-adddoc" ${IV.running ? 'disabled' : ''} style="margin-top:8px">+ Ajouter des documents</button>
      <p class="muted">PDF, Word, Excel, PowerPoint, TXT, CSV, Markdown, JSON, XML, RTF et images · 20 Mo max. par fichier.</p>
    </section>
  </div>
  <div id="iv-run">${runHTML()}</div>
  <div id="iv-results">${ivResultsHTML()}</div>
  ${hist.length ? `<section class="panel"><h3>Analyses enregistrées <span class="muted">(${hist.length})</span></h3><div class="tablewrap"><table class="grid"><tbody>
    ${hist.map(h => { const cc = { accepted: 0, rejected: 0 }; h.stories.forEach(x => { if (cc[x.reviewStatus] !== undefined) cc[x.reviewStatus]++; }); const l = ivLabel(h.featureKey, h.result && h.result.title, h.ficheId); const ro = ivcReopenedOf(h.featureKey)[0]; return `<tr>${ivLabelCell(l, h.featureKey).replace(/<\/td>$/, ro ? `<br><small class="muted">Rouvert le ${esc(ivcDate(ro.reopenedAt))} depuis un découpage terminé le ${esc(ivcDate(ro.at))} · <a href="#" data-act="ivc-view" data-id="${esc(ro.id)}">consulter cette version</a></small></td>` : '</td>')}<td class="muted">${h.stories.length} US · ${plural(cc.accepted, 'acceptée')} · ${plural(cc.rejected, 'rejetée')}</td><td class="muted">${new Date(h.savedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</td>
      <td style="text-align:right;white-space:nowrap"><button class="btn small" data-act="iv-open" data-k="${esc(h.featureKey)}">Ouvrir</button> <button class="btn small danger" data-act="iv-del" data-k="${esc(h.featureKey)}">Supprimer</button></td></tr>`; }).join('')}
  </tbody></table></div></section>` : ''}
  ${ivcHistHTML()}`;
}
