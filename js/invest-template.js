/* Prism — Template US de l’équipe : formulation, élisions, scénarios Gherkin, copie et export CSV vers Jira. */
'use strict';

/* ---- Template US de l'équipe (repris à l'identique du Splitter) ---- */
// Icône de chaque ton de section à l'écran (invest.js) ; sec.icon reste l'emoji écrit dans la description exportée vers Jira
const TONE_ICON = { info: 'info', success: 'check', warning: 'warn', note: 'note' };
const TEMPLATE_SECTIONS = [
  { key: 'context', label: 'Pourquoi faisons-nous cette US ? / Quel contexte ? / Faits générateurs', icon: 'ℹ️', tone: 'info', type: 'text' },
  { key: 'objective', label: 'Objectif :', icon: '✅', tone: 'success', type: 'objective' },
  { key: 'businessValue', label: 'Enjeux métier / Valeur Métier', icon: '⚠️', tone: 'warning', type: 'text' },
  { key: 'dependencies', label: 'Dépendances', icon: '⚠️', tone: 'warning', type: 'list' },
  { key: 'risks', label: 'Risques', icon: '⚠️', tone: 'warning', type: 'list' },
  { key: 'scenarios', label: "Critères d'acceptation (point de vue utilisateur)", icon: '✅', tone: 'success', type: 'scenarios' },
  { key: 'technicalInfo', label: 'Infos techniques', icon: '📝', tone: 'note', type: 'list' },
  { key: 'businessRules', label: 'Règles métier', icon: '📝', tone: 'note', type: 'list' },
  { key: 'docLinks', label: 'Liens vers la doc', icon: 'ℹ️', tone: 'info', type: 'list' },
  { key: 'dashboardLinks', label: 'Liens vers tableau de bord', icon: 'ℹ️', tone: 'info', type: 'list' }];
const LIST_FIELDS = ['dependencies', 'risks', 'technicalInfo', 'businessRules', 'docLinks', 'dashboardLinks'];
const VOWEL_START = /^[aeiouyàâäéèêëîïôöùûü]/i;
function elides(base, value) { return /e$/.test(base) && VOWEL_START.test(value); }
function withElision(base, value) { const v = String(value || '').trim(); if (!v) return base; return elides(base, v) ? base.slice(0, -1) + "'" + v : base + ' ' + v; }
function keywordHtml(base, value) { const v = String(value || '').trim(); if (!v) return `<b>${esc(base)}</b>`; return elides(base, v) ? `<b>${esc(base.slice(0, -1) + "'")}</b>${esc(v)}` : `<b>${esc(base)}</b> ${esc(v)}`; }
function formatUserStory(role, want, benefit) { return withElision('En tant que', role || 'utilisateur') + ', je veux ' + String(want || '').trim() + ', ' + withElision('afin de', benefit) + '.'; }
function shortTitle(text, max = 80) { let v = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.;:,]+$/, ''); v = v.replace(/^qu(?:e\s+|['’]\s*)/i, '').trim(); if (v.length > max) { let cut = v.lastIndexOf(' ', max); if (cut < 20) cut = max; v = v.slice(0, cut).replace(/[,;:\s]+$/, '').replace(/(\s+(de|des|du|la|le|les|à|au|aux|et|ou|en|pour|par|sur|avec|un|une))+$/i, '').replace(/[,;:\s]+$/, ''); } return v ? v[0].toUpperCase() + v.slice(1) : ''; }
const STEP_PATTERNS = [['given', /^(?:étant|etant)\s+donn[ée]e?s?\s+qu(?:e\s+|['’]\s*)/i], ['and', /^et\s+qu(?:e\s+|['’]\s*)/i], ['when', /^(?:lorsqu(?:e\s+|['’]\s*)|quand\s+)/i], ['then', /^alors\s+/i], ['et', /^et\s+/i], ['sub', /^[-•◦*]\s+/]];
function classifyStep(line) { const v = String(line || '').trim(); for (const [kind, re] of STEP_PATTERNS) { const m = v.match(re); if (m) return { kind, text: v.slice(m[0].length).trim() }; } return { kind: '', text: v }; }
const SCENARIO_HEADER = /^sc[ée]nario\b[^:]*:\s*(.*)$/i;
function parseScenarioText(text, lenient) {
  const scenarios = []; let cur = null, last = 'given';
  const open = title => { cur = { title: title || '', given: [], when: [], then: [] }; scenarios.push(cur); last = 'given'; };
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    const header = line.match(SCENARIO_HEADER); if (header) { open(header[1].trim()); continue; }
    if (!cur) open('');
    const step = classifyStep(line); if (!step.text) continue;
    // Un « Étant donné que » après « Lorsque »/« Alors » ouvre un nouveau scénario.
    if (step.kind === 'given' && (cur.when.length || cur.then.length)) open('');
    let target = last;
    if (step.kind === 'given' || step.kind === 'when' || step.kind === 'then') target = step.kind;
    else if (step.kind === 'sub') { if (!cur.then.length && !lenient) return { scenarios, error: `Scénario ${scenarios.length} : « ${line} » doit suivre une ligne « Alors ».` }; target = 'then'; }
    cur[target].push(step.text); last = target;
  }
  const kept = scenarios.filter(sc => sc.title || sc.given.length || sc.when.length || sc.then.length);
  if (!lenient) {
    if (!kept.length) return { scenarios: kept, error: 'Au moins un scénario est requis.' };
    for (let k = 0; k < kept.length; k++) if (!kept[k].when.length || !kept[k].then.length) return { scenarios: kept, error: `Le scénario ${k + 1} doit contenir au moins une ligne « Lorsque » et une ligne « Alors ».` };
  }
  return { scenarios: kept, error: '' };
}
function scenarioSteps(sc) { const out = []; (sc.given || []).forEach((t, k) => out.push({ kw: k ? 'Et que' : 'Étant donné que', text: t })); (sc.when || []).forEach((t, k) => out.push({ kw: k ? 'Et que' : 'Lorsque', text: t })); const th = sc.then || []; if (th.length) out.push({ kw: 'Alors', text: th[0], sub: th.slice(1) }); return out; }
function stepText(st) { return st.kw === 'Alors' ? 'Alors ' + st.text : withElision(st.kw, st.text); }
function scenarioText(scenarios) { return (scenarios || []).map((sc, k) => [`Scénario ${k + 1} : ${sc.title || ''}`.trim()].concat(scenarioSteps(sc).flatMap(st => [stepText(st)].concat((st.sub || []).map(x => '- ' + x)))).join('\n')).join('\n\n'); }
function normalizeGherkin(value) { if (Array.isArray(value)) return value.map(v => typeof v === 'string' ? v : (v && typeof v === 'object' ? (v.text ?? v.value ?? v.step ?? JSON.stringify(v)) : String(v))).filter(Boolean); if (value == null) return []; if (typeof value === 'string') return value.split(/\r?\n/).map(s => s.trim()).filter(Boolean); if (typeof value === 'object') { if (Array.isArray(value.steps)) return normalizeGherkin(value.steps); if (Array.isArray(value.scenarios)) return normalizeGherkin(value.scenarios); if (value.text || value.value || value.step) return [String(value.text ?? value.value ?? value.step)]; return Object.values(value).flatMap(normalizeGherkin); } return [String(value)]; }
function upgradeStory(x) {
  if (!x) return x;
  if (Array.isArray(x.scenarios)) return /^qu(?:e\s+|['’])/i.test(x.title || '') ? Object.assign({}, x, { title: shortTitle(x.title) }) : x;
  const s = Object.assign({}, x);
  const m = String(s.story || '').match(/^En tant qu(?:e\s+|['’]\s*)([^,]+),\s*je veux\s+(.+?),\s*afin (?:de\s+|d['’]\s*)(.+?)\.?$/i);
  s.role = s.role || (m ? m[1].trim() : 'utilisateur');
  s.want = s.want || s.action || (m ? m[2].trim() : String(s.story || ''));
  s.benefit = s.benefit || (m ? m[3].trim() : '');
  s.title = s.title || shortTitle(s.want);
  s.scenarios = parseScenarioText(['Scénario 1 : Cas nominal'].concat(normalizeGherkin(s.gherkin)).join('\n'), true).scenarios;
  if (Array.isArray(s.preconditions) && s.preconditions.length && s.scenarios[0]) s.scenarios[0].given = s.scenarios[0].given.concat(s.preconditions);
  ['context', 'businessValue', 'notes'].forEach(k => { if (typeof s[k] !== 'string') s[k] = ''; });
  LIST_FIELDS.forEach(k => { if (!Array.isArray(s[k])) s[k] = []; });
  s.sourceEvidence = Array.isArray(s.sourceEvidence) ? s.sourceEvidence : (s.requirement ? [s.requirement] : []);
  delete s.gherkin; delete s.preconditions; delete s.action;
  if (s.previous) s.previous = upgradeStory(s.previous);
  if (s.splitFrom) s.splitFrom = upgradeStory(s.splitFrom);
  return s;
}
function storyPayload(x) { const s = Object.assign({}, x); ['previous', 'splitFrom', 'reviewStatus', 'edited', 'regenerated', 'splitGroup', 'splitPart', 'splitTotal', 'qualityIssues', 'restoredDespiteQuality', 'rejectReason', 'replacesTitle'].forEach(k => delete s[k]); return s; }
function sectionContentHtml(sec, x) {
  if (sec.type === 'objective') return `<p>${keywordHtml('En tant que', x.role)}</p><p>${keywordHtml('Je veux', x.want)}</p><p>${keywordHtml('Afin de', x.benefit)}</p>`;
  if (sec.type === 'text') return x[sec.key] ? `<p>${esc(x[sec.key]).replace(/\n/g, '<br>')}</p>` : '';
  if (sec.type === 'list') { const items = (x[sec.key] || []).filter(Boolean); return items.length ? `<ul>${items.map(it => `<li>${esc(it)}</li>`).join('')}</ul>` : ''; }
  if (sec.type === 'scenarios') return (x.scenarios || []).map((sc, k) => `<p><u><i>Scénario ${k + 1}</i></u> : <b>${esc(sc.title || '')}</b></p><ul>${scenarioSteps(sc).map(st => `<li>${st.kw === 'Alors' ? `<b>Alors</b> ${esc(st.text)}` : keywordHtml(st.kw, st.text)}${st.sub && st.sub.length ? `<ul>${st.sub.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ul>`).join('');
  return '';
}
function sectionContentText(sec, x) {
  if (sec.type === 'objective') return [withElision('En tant que', x.role), withElision('Je veux', x.want), withElision('Afin de', x.benefit)].join('\n');
  if (sec.type === 'text') return x[sec.key] || '';
  if (sec.type === 'list') return (x[sec.key] || []).filter(Boolean).map(it => '• ' + it).join('\n');
  if (sec.type === 'scenarios') return (x.scenarios || []).map((sc, k) => [`Scénario ${k + 1} : ${sc.title || ''}`.trim()].concat(scenarioSteps(sc).flatMap(st => ['• ' + stepText(st)].concat((st.sub || []).map(t => '    ◦ ' + t)))).join('\n')).join('\n\n');
  return '';
}
function investHtml(x) { const inv = Object.entries(x.invest || {}), src = (x.sourceEvidence || []).filter(Boolean); return `<p><strong>Analyse INVEST</strong></p>${inv.length ? `<ul>${inv.map(([k, v]) => `<li>${esc(k)} : ${v ? '✓' : '!'}</li>`).join('')}</ul>` : ''}${src.length ? `<p><strong>Sources :</strong> ${esc(src.join(' | '))}</p>` : ''}${x.notes ? `<p><strong>Notes :</strong><br>${esc(x.notes).replace(/\n/g, '<br>')}</p>` : ''}`; }
function investText(x) { const out = ['Analyse INVEST']; Object.entries(x.invest || {}).forEach(([k, v]) => out.push('• ' + k + ' : ' + (v ? '✓' : '!'))); const src = (x.sourceEvidence || []).filter(Boolean); if (src.length) out.push('Sources : ' + src.join(' | ')); if (x.notes) out.push('Notes :\n' + x.notes); return out.join('\n'); }
function descriptionHtml(x) { return TEMPLATE_SECTIONS.map(sec => `<p><strong>${sec.icon} ${esc(sec.label)}</strong></p>${sectionContentHtml(sec, x)}`).join('') + '<hr>' + investHtml(x); }
function descriptionText(x) { return TEMPLATE_SECTIONS.map(sec => { const c = sectionContentText(sec, x); return sec.icon + ' ' + sec.label + (c ? '\n' + c : ''); }).join('\n\n') + '\n\n————————————\n' + investText(x); }
async function copyRich(html, text) {
  try { if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]); return; } } catch (_) {}
  await navigator.clipboard.writeText(text);
}

/* ---- Export CSV pour l'importeur CSV natif de Jira Cloud (Prism n'écrit rien dans Jira) ---- */
// Wiki markup : l'importeur le convertit lui-même en description Jira. Les liens restent tels quels (cliquables).
const wikiEsc = v => String(v || '').replace(/[\\{}\[\]|*_+^~]/g, m => '\\' + m);
const wikiItem = v => /^https?:\/\/\S+$/.test(String(v).trim()) ? String(v).trim() : wikiEsc(v);
// Mot-clé en gras ; avec élision, le gras englobe le premier mot (« *Lorsqu'il* paie ») : Jira n'ouvre ni ne ferme le gras au milieu d'un mot.
function wikiKeyword(base, value) {
  const v = String(value || '').trim();
  if (!v) return `*${base}*`;
  if (!elides(base, v)) return `*${base}* ${wikiEsc(v)}`;
  const m = v.match(/^(\S+)(.*)$/s);
  return `*${base.slice(0, -1)}'${wikiEsc(m[1])}*${wikiEsc(m[2])}`;
}
function sectionContentWiki(sec, x) {
  if (sec.type === 'objective') return [['En tant que', x.role], ['Je veux', x.want], ['Afin de', x.benefit]].map(([k, v]) => `*${k} :* ${wikiEsc(String(v || '').trim())}`).join('\n');
  if (sec.type === 'text') return wikiEsc(x[sec.key] || '').trim();
  if (sec.type === 'list') return (x[sec.key] || []).filter(Boolean).map(it => '* ' + wikiItem(it)).join('\n');
  if (sec.type === 'scenarios') return (x.scenarios || []).map((sc, k) => [`*Scénario ${k + 1} :* ${wikiEsc(sc.title || '')}`.trim()]
    .concat(scenarioSteps(sc).flatMap(st => ['* ' + (st.kw === 'Alors' ? `*Alors* ${wikiEsc(st.text)}` : wikiKeyword(st.kw, st.text))].concat((st.sub || []).map(t => '** ' + wikiEsc(t))))).join('\n')).join('\n\n');
  return '';
}
// Description d'une US au template de l'équipe, sans l'analyse INVEST
function descriptionWiki(x) { return TEMPLATE_SECTIONS.map(sec => { const c = sectionContentWiki(sec, x); return `*${sec.icon} ${sec.label}*` + (c ? '\n' + c : ''); }).join('\n\n'); }
// Construit le CSV des US gardées (acceptées et à valider) pour une Feature { key?, id?, title, level? }.
// La Feature peut venir d'ailleurs que Jira (ex. fiche Discovery sans clé) : elle n'a alors pas de Parent.
// L'importeur de Jira Cloud exige, pour rattacher un parent, une colonne « Issue ID » (ID de ticket) et, dans
// Parent, l'identifiant numérique du parent (pas sa clé). Parent renseigné seulement si la Feature est juste
// au-dessus de Story (niveau 1) et que son identifiant est connu ; sinon label feature-<clé>.
// Issue ID des US : numéros propres au fichier, préfixés pour ne jamais valoir l'identifiant d'un vrai ticket.
function jiraCsvExport(stories, feature) {
  const f = feature || {}, key = /^[A-Z][A-Z0-9_]*-\d+$/.test(String(f.key || '')) ? f.key : '';
  const kept = (stories || []).filter(x => x && x.reviewStatus !== 'rejected');
  const warnings = [];
  let parent = '';
  if (!key) warnings.push(`Pas de ticket ${lvl1Label()} dans Jira : les US seront importées sans parent. Rattachez-les à la main dans Jira.`);
  else if (f.level === 1 && /^\d+$/.test(String(f.id || ''))) parent = key;
  else if (f.level === 1) warnings.push(`Identifiant Jira de ${key} inconnu (backlog lu avant cette version de Prism) : les US sont exportées sans parent, avec le label « feature-${key} ». Relisez le backlog Jira (↻ Synchroniser) puis exportez de nouveau.`);
  else if (typeof f.level === 'number') warnings.push(`${key} n’est pas juste au-dessus des Stories dans la hiérarchie Jira (niveau ${f.level}) : Jira refuserait de l’indiquer comme parent. Les US portent le label « feature-${key} » pour les retrouver.`);
  else warnings.push(`Niveau de ${key} inconnu (ticket absent du backlog lu) : les US sont exportées sans parent, avec le label « feature-${key} ». Relisez le backlog Jira pour que Prism le connaisse.`);
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const rows = [['Summary', 'Issue Type', 'Issue ID', 'Description', 'Parent', 'Labels', 'Labels']]
    .concat(kept.map((x, n) => [String(x.title || shortTitle(x.want) || x.id || 'User Story').replace(/\s+/g, ' ').trim().slice(0, 255), 'Story', String(990000001 + n), descriptionWiki(x),
      parent ? f.id : '', 'prism', key && !parent ? 'feature-' + key : '']));
  return { csv: rows.map(r => r.map(q).join(',')).join('\r\n') + '\r\n', count: kept.length, parent, parentId: parent ? f.id : '', warnings, stories: kept };
}
