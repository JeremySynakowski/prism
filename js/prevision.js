/* Prism — Prévision de release (panneau de l'onglet Roadmap) : versions Jira et tranches de la story map. */
'use strict';

/* ------------------------- Prévision de release ------------------------- */
// Calculée sur les tickets déjà lus (story points, versions, historique des sprints) : aucune requête ni écriture Jira.
// Travail compté : stories, bugs, tâches (niveau 0, hors sous-tâches) ; une epic ou une feature rattachée à une
// version apporte ses stories ; une tranche compte aussi les stories restantes des features concernées (fcSliceMap). Date probable = aujourd'hui + sprints restants × durée d'un sprint,
// en fourchette : vélocité haute (date optimiste) et basse (date pessimiste).
const FC = () => S.settings.forecast;
const FC_LIGHTS = { ok: 'Dans les temps', risk: 'À risque', late: 'En retard', nodate: 'Sans date prévue', unknown: 'Vélocité inconnue', noest: 'Rien d’estimé' };
const fcNum = v => { const n = num(v); return n !== null && n > 0 ? n : null; };
const fcPts = n => String(Math.round(n * 10) / 10).replace('.', ',');
const fcSprintWord = n => `${n} sprint${n > 1 ? 's' : ''}`;
// Sprints terminés, du plus ancien au plus récent (date de fin, sinon nom : « Sprint 9 » avant « Sprint 10 »),
// avec les points des tickets terminés dont c'est le dernier sprint
function fcHistory() {
  const m = new Map();
  Object.values(S.issues).forEach(i => {
    if (i.subtask || !Array.isArray(i.sprints)) return;
    i.sprints.filter(s => s.state === 'closed').forEach(s => {
      const x = m.get(s.name) || { name: s.name, start: '', end: '', pts: 0 };
      x.start = x.start || s.start || ''; x.end = x.end || s.end || ''; m.set(s.name, x);
    });
    const last = i.sprints[i.sprints.length - 1];
    if (i.cat === 'done' && i.level <= 0 && last && last.state === 'closed' && num(i.sp) !== null) m.get(last.name).pts += num(i.sp);
  });
  return [...m.values()].sort((a, b) => a.end.localeCompare(b.end) || a.name.localeCompare(b.name, 'fr', { numeric: true }));
}
// Durée d'un sprint : médiane des sprints terminés datés dans Jira, sinon celle des Réglages
function fcDays(hist) {
  const d = hist.filter(x => x.start && x.end).map(x => d2n(x.end) - d2n(x.start)).filter(n => n > 0).sort((a, b) => a - b);
  if (d.length) return { n: d[Math.floor(d.length / 2)], jira: true };
  return { n: Math.max(1, Math.round(+FC().weeks) || 2) * 7, jira: false };
}
// Vélocité utilisée : { low, high, src: 'history' | 'manual' | null, … }
function fcVelocity() {
  const f = FC(), hist = fcHistory(), n = Math.max(1, Math.round(+f.sprints) || 3), used = hist.slice(-n), days = fcDays(hist);
  const lo = fcNum(f.low), hi = fcNum(f.high);
  const manual = lo || hi ? { low: Math.min(lo || hi, hi || lo), high: Math.max(lo || hi, hi || lo) } : null;
  const auto = used.some(x => x.pts > 0);
  if (f.source !== 'manual' && auto) {
    const p = used.map(x => x.pts);
    return { src: 'history', low: Math.min(...p), high: Math.max(...p), avg: p.reduce((a, x) => a + x, 0) / p.length, used, days };
  }
  if (manual) return { src: 'manual', fallback: f.source !== 'manual', ...manual, days };
  return { src: null, days };
}
// Tranche de chaque story, bug ou tâche pour la prévision : celle où il est posé sur la story map ; sinon celle de
// son parent le plus proche qui en a une. Un parent (Feature, Epic…) a la tranche où il est lui-même posé ; le parent
// direct prend sinon la plus prioritaire (la plus haute dans « Gérer les tranches ») des tranches où ses stories sont
// posées. Ainsi une tranche compte toutes les stories restantes des features concernées, même non posées, et une
// story posée explicitement compte toujours dans sa tranche à elle (jamais deux fois).
function fcSliceMap() {
  const rank = new Map(S.slices.map((s, n) => [s.id, n])), ch = children(), via = new Map();
  const own = k => { const s = LV(k).slice; return s && rank.has(s) ? s : ''; };
  const best = l => l.filter(Boolean).sort((a, b) => rank.get(a) - rank.get(b))[0] || '';
  const viaStories = k => { if (!via.has(k)) via.set(k, best((ch[k] || []).filter(c => !c.subtask && c.level <= 0).map(c => own(c.key)))); return via.get(k); };
  const m = new Map();
  ordered().forEach(i => {
    if (i.subtask || i.level > 0) return;
    const placed = own(i.key), seen = new Set([i.key]);
    let slice = placed, feat = null, p = iss(i.parent);
    while (p && !seen.has(p.key)) {
      seen.add(p.key);
      if (p.level > 0) {
        if (!feat) { feat = p; if (!slice) slice = own(p.key) || viaStories(p.key); }
        else if (!slice) slice = own(p.key);
      }
      p = iss(p.parent);
    }
    m.set(i.key, { slice, placed: !!placed, feat });
  });
  return m;
}
// Parent le plus proche de niveau Feature ou au-dessus (null : ticket sans parent)
function fcFeat(i) {
  const seen = new Set([i.key]);
  for (let p = iss(i.parent); p && !seen.has(p.key); p = iss(p.parent)) { seen.add(p.key); if (p.level > 0) return p; }
  return null;
}
// Périmètres : versions Jira (date de livraison lue avec les tickets) puis tranches de la story map
function fcScopes() {
  const vers = new Map();
  ordered().forEach(i => {
    if (i.subtask) return;
    (i.fixVersions || []).forEach(v => {
      const x = vers.get(v.name) || { id: 'v:' + v.name, kind: 'version', name: v.name, jira: '', items: [] };
      if (isDate(v.date) && v.date > x.jira) x.jira = v.date;
      x.items.push(i); vers.set(v.name, x);
    });
  });
  const byDate = (a, b) => (a.jira || '9999').localeCompare(b.jira || '9999') || a.name.localeCompare(b.name, 'fr', { numeric: true });
  const sm = fcSliceMap(), work = ordered().filter(i => sm.has(i.key));
  const slices = S.slices.map(s => ({ id: 's:' + s.id, kind: 'slice', name: s.name, jira: '', items: work.filter(i => sm.get(i.key).slice === s.id), sm }));
  return [...[...vers.values()].sort(byDate), ...slices];
}
// Tickets de travail d'un périmètre (sans doublon)
function fcWork(items) {
  const m = new Map();
  items.forEach(i => (i.level <= 0 ? [i] : leaves(i.key)).forEach(x => { if (!x.subtask) m.set(x.key, x); }));
  return [...m.values()];
}
function fcRow(sc, v, today) {
  const work = fcWork(sc.items), open = work.filter(i => i.cat !== 'done');
  const sum = l => l.reduce((a, i) => a + (num(i.sp) || 0), 0);
  const r = { sc, work: open, n: work.length, open: open.length, done: sum(work.filter(i => i.cat === 'done')), left: sum(open), unest: open.filter(i => num(i.sp) === null).length,
    target: sc.jira || (isDate(FC().targets[sc.id]) ? FC().targets[sc.id] : '') };
  if (!v.src) return Object.assign(r, { light: 'unknown' });
  if (!r.left) return Object.assign(r, { light: 'noest' });
  r.optN = Math.ceil(r.left / v.high); r.opt = addDays(today, r.optN * v.days.n);
  // Un sprint sans aucun point terminé dans l'historique : pas de date pessimiste
  if (v.low > 0) { r.pesN = Math.ceil(r.left / v.low); r.pes = addDays(today, r.pesN * v.days.n); }
  r.light = !r.target ? 'nodate' : r.pes && r.pes <= r.target ? 'ok' : r.opt <= r.target ? 'risk' : 'late';
  return r;
}
function fcVelHTML(v) {
  const days = `sprints de ${v.days.n} jours (${v.days.jira ? 'dates des sprints Jira' : 'durée saisie dans Réglages'})`;
  const set = '<button class="link" data-act="fc-settings">Réglages</button>';
  const pace = () => `<b>Vélocité : ${v.low === v.high ? fcPts(v.low) : `${fcPts(v.low)} à ${fcPts(v.high)}`} points par sprint</b>`;
  if (v.src === 'history') {
    const n = v.used.length;
    return `<div>${pace()}${n > 1 ? ` (moyenne ${fcPts(v.avg)})` : ''}</div>
      <div class="muted">Points des tickets terminés sur ${n > 1 ? `les ${n} derniers sprints terminés` : 'le dernier sprint terminé'} : ${v.used.map(x => `${esc(x.name)} : ${fcPts(x.pts)}`).join(' · ')} · ${days} · ${set}</div>`;
  }
  if (v.src === 'manual') return `<div>${pace()}, saisie dans Réglages</div>
    <div class="muted">${v.fallback ? 'Faute d’historique des sprints exploitable (champ Sprint associé, tickets terminés et estimés lus dans Jira). ' : ''}${days} · ${set}</div>`;
  return `<div><b>Vélocité inconnue</b> : les dates ne peuvent pas être calculées, les points restent affichés.</div>
    <div class="muted">${FC().source === 'manual' ? 'Saisissez-la' : 'Pas d’historique des sprints exploitable (associez le champ « Sprint » dans l’onglet Jira et lisez les tickets terminés), ou saisissez-la'} dans ${set}.</div>`;
}
// D'où viennent les tickets ouverts d'une ligne : regroupés par feature (parent de niveau Feature ou au-dessus)
function fcFromHTML(r) {
  if (!r.work.length) return '';
  const g = new Map(), slice = r.sc.kind === 'slice';
  r.work.forEach(i => {
    const f = slice ? r.sc.sm.get(i.key).feat : fcFeat(i), k = f ? f.key : '';
    const x = g.get(k) || { f, n: 0, loose: 0 }; x.n++; if (slice && !r.sc.sm.get(i.key).placed) x.loose++; g.set(k, x);
  });
  const feats = [...g.values()].filter(x => x.f), solo = g.get(''), loose = feats.reduce((a, x) => a + x.loose, 0);
  const plural = (n, w) => `${n} ${w}${n > 1 && !/[sx]$/i.test(w) ? 's' : ''}`;
  const types = new Map(); feats.forEach(x => types.set(x.f.type, (types.get(x.f.type) || 0) + 1));
  const parts = [...[...types].map(([t, n]) => esc(plural(n, t))), solo ? `${solo.n} sans parent` : '', loose ? `dont ${loose} non posée${loose > 1 ? 's' : ''} sur la story map` : ''].filter(Boolean);
  const li = x => `<li><button class="link" data-act="open" data-key="${esc(x.f.key)}">${esc(x.f.key)}</button> ${esc(short(x.f.summary, 60))}
    <span class="muted">· ${x.n} ouvert${x.n > 1 ? 's' : ''}${x.loose ? `, dont ${x.loose} non posée${x.loose > 1 ? 's' : ''} sur la story map` : ''}</span></li>`;
  const soloLi = solo ? `<li>${solo.n} ticket${solo.n > 1 ? 's' : ''} sans parent${slice ? ` posé${solo.n > 1 ? 's' : ''} dans la tranche` : ''}</li>` : '';
  return `<details class="fc-from"><summary>${parts.join(' · ')}</summary><ul>${feats.map(li).join('')}${soloLi}</ul></details>`;
}
function forecastHTML() {
  const head = '<h2>Prévision de release</h2>';
  if (!J().fields.sp) return `<section class="panel" id="forecast">${head}<div class="hint">Associez le champ « Story points » (onglet Jira, « Champs Jira utilisés ») puis relisez le backlog : la prévision repose sur les estimations.</div></section>`;
  const v = fcVelocity(), today = todayS(), all = fcScopes().map(sc => fcRow(sc, v, today));
  const shown = all.filter(r => r.open), doneV = all.filter(r => !r.open && r.n && r.sc.kind === 'version').length;
  const dd = s => s ? frDate(s) : '';
  const cell = (c, html, cls = '') => `<td data-c="${c}"${cls ? ` class="${cls}"` : ''}>${html}</td>`;
  const tr = r => {
    const pct = r.open ? Math.round(r.unest / r.open * 100) : 0;
    const sprints = r.optN === undefined ? '–' : r.pesN === r.optN ? fcSprintWord(r.optN) : r.pesN === undefined ? `${fcSprintWord(r.optN)} ou plus` : `${r.optN} à ${fcSprintWord(r.pesN)}`;
    const date = r.opt === undefined ? '<span class="muted">–</span>' : r.opt === r.pes ? dd(r.opt) : r.pes ? `${dd(r.opt)} – ${dd(r.pes)}` : `à partir du ${dd(r.opt)}`;
    const target = r.sc.jira ? `${dd(r.sc.jira)} <span class="muted">(Jira)</span>`
      : `<input type="date" class="f-input" data-fcdate="${esc(r.sc.id)}" value="${esc(r.target)}" aria-label="${esc('Date prévue : ' + r.sc.name)}">`;
    const tip = r.unest ? `Prévision optimiste : ${r.unest} ticket${r.unest > 1 ? 's' : ''} sans estimation ne ${r.unest > 1 ? 'sont' : 'est'} pas compté${r.unest > 1 ? 's' : ''}` : '';
    return `<tr data-fc="${esc(r.sc.id)}" data-light="${r.light}">
      ${cell('name', `${r.sc.kind === 'version' ? 'Version' : 'Tranche'} <b>${esc(r.sc.name)}</b>${fcFromHTML(r)}`)}
      ${cell('open', r.open, 'num')}${cell('done', fcPts(r.done), 'num')}${cell('left', fcPts(r.left), 'num')}
      ${cell('unest', r.unest ? `${r.unest} / ${r.open} <span class="muted">(${pct} %)</span>` : '<span class="muted">0</span>', `num${pct >= 20 ? ' fc-warn' : ''}`)}
      ${cell('sprints', sprints)}${cell('date', date)}${cell('target', target)}
      ${cell('state', `<span class="fc-light ${r.light}"${tip ? ` title="${esc(tip)}"` : ''}>${esc(FC_LIGHTS[r.light])}${r.unest && r.optN !== undefined ? ' *' : ''}</span>`)}
    </tr>`;
  };
  const group = (kind, title) => { const l = shown.filter(r => r.sc.kind === kind); return l.length ? `<tr class="grp"><td colspan="9"><b>${title}</b></td></tr>${l.map(tr).join('')}` : ''; };
  const rows = group('version', 'Versions Jira') + group('slice', 'Tranches de la story map');
  const th = (t, tip = '', isNum = false) => `<th${isNum ? ' class="num"' : ''}${tip ? ` title="${esc(tip)}"` : ''}>${t}</th>`;
  const lg = (l, t) => `<li><span class="fc-light ${l}">${esc(FC_LIGHTS[l])}</span> ${t}</li>`;
  return `<section class="panel" id="forecast">${head}
    <p class="sub">Pour chaque release encore ouverte : le travail qui reste, le nombre de sprints qu’il faut à l’équipe à son rythme actuel et la date de fin probable, comparée à la date prévue.</p>
    <ul class="fc-legend">
      ${lg('ok', 'finie à temps, même au rythme le plus lent de l’équipe')}
      ${lg('risk', 'finie à temps seulement au rythme le plus rapide')}
      ${lg('late', 'en retard, même au rythme le plus rapide')}
      ${lg('nodate', '(gris) pas de date prévue, vélocité inconnue ou rien d’estimé')}
    </ul>
    <p class="muted fc-note">* Des tickets ouverts n’ont pas de story points : ils ne sont pas comptés, la date est donc trop optimiste.</p>
    <div class="hint fc-vel">${fcVelHTML(v)}</div>
    <div class="fc-origin muted">
      <p>Les lignes s’ajoutent seules : une par <b>version Jira</b> (champ fixVersion des tickets lus) et une par <b>tranche de la story map</b> (MVP, Release 2… : onglet Story map) qui ont des tickets ouverts.
        <button class="btn small" data-act="sm-slices">Gérer les tranches</button></p>
      <p>Une tranche compte les stories qui y sont posées et toutes les stories restantes de leurs features, même pas encore posées sur la story map. Feature répartie sur plusieurs tranches : ses stories non posées comptent dans la plus prioritaire (la plus haute dans « Gérer les tranches ») ; une story posée compte toujours dans sa tranche.</p>
    </div>
    <div class="tablewrap"><table class="grid fc-table">
      <thead><tr>${th('Périmètre')}${th('Ouverts', 'Stories, bugs et tâches non terminés', true)}${th('Points terminés', '', true)}${th('Points restants', '', true)}${th('Non estimés', 'Tickets ouverts sans story points', true)}
        ${th('Sprints restants')}${th('Date probable')}${th('Date prévue')}${th('Voyant')}</tr></thead>
      <tbody>${rows || `<tr><td colspan="9" class="empty">Aucune release à prévoir pour l’instant.<br>Pour faire apparaître une ligne : dans Jira, renseignez une version (fixVersion) sur des tickets puis relisez le backlog ;
        ou, dans Prism, posez des stories dans une tranche de la story map (onglet Story map, ou fiche du ticket).</td></tr>`}</tbody>
    </table></div>
    ${doneV ? `<p class="muted">${doneV} version${doneV > 1 ? 's' : ''} terminée${doneV > 1 ? 's' : ''} masquée${doneV > 1 ? 's' : ''}.</p>` : ''}
  </section>`;
}
// Réglages (onglet Réglages) : source et paramètres de la vélocité
function fcSettingsHTML() {
  const f = FC(), v = x => x === null || x === undefined ? '' : esc(x);
  return `<section class="panel" id="fc-settings">
    <h2>Prévision de release</h2>
    <p class="sub">Panneau « Prévision de release » de l’onglet Roadmap. Par défaut, la vélocité vient de l’historique des sprints lu dans Jira (points des tickets terminés, champ « Sprint » associé) ; la vélocité saisie ici sert quand cet historique manque, ou toujours si vous la choisissez.</p>
    <div class="grid3">
      <div><label class="f">Vélocité utilisée</label><select class="f-input" data-fc="source">
        <option value="auto" ${f.source !== 'manual' ? 'selected' : ''}>Historique des sprints Jira (sinon la vélocité saisie)</option>
        <option value="manual" ${f.source === 'manual' ? 'selected' : ''}>Vélocité saisie ci-dessous</option></select></div>
      <div><label class="f">Sprints terminés pris en compte (les plus récents)</label><input type="number" min="1" max="20" class="f-input" data-fc="sprints" value="${v(f.sprints)}"></div>
      <div><label class="f">Durée d’un sprint (semaines), si Jira ne donne pas les dates des sprints</label><input type="number" min="1" max="8" class="f-input" data-fc="weeks" value="${v(f.weeks)}"></div>
    </div>
    <div class="grid3">
      <div><label class="f">Vélocité saisie : basse (points par sprint)</label><input type="number" min="0" step="any" class="f-input" data-fc="low" value="${v(f.low)}"></div>
      <div><label class="f">Vélocité saisie : haute (points par sprint)</label><input type="number" min="0" step="any" class="f-input" data-fc="high" value="${v(f.high)}"></div>
    </div>
  </section>`;
}
function fcSet(k, value) {
  const f = FC();
  if (k === 'source') f.source = value === 'manual' ? 'manual' : 'auto';
  else if (k === 'sprints') f.sprints = Math.max(1, Math.round(+value) || 3);
  else if (k === 'weeks') f.weeks = Math.max(1, Math.round(+value) || 2);
  else if (k === 'low' || k === 'high') f[k] = fcNum(String(value).replace(',', '.'));
  save(); toast('Réglage enregistré', 'ok');
}
function fcSetTarget(id, value) {
  const t = FC().targets = FC().targets || {};
  if (isDate(value)) t[id] = value; else delete t[id];
  save(); render();
}
