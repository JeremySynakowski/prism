/* Prism — Prévision de release (panneau de l'onglet Roadmap) : versions Jira et tranches de la story map. */
'use strict';

/* ------------------------- Prévision de release ------------------------- */
// Calculée sur les tickets déjà lus (story points, versions, historique des sprints) : aucune requête ni écriture Jira.
// Travail compté : stories, bugs, tâches (niveau 0, hors sous-tâches) ; une epic ou une feature rattachée à une
// version ou à une tranche apporte ses stories. Date probable = aujourd'hui + sprints restants × durée d'un sprint,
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
  const slices = S.slices.map(s => ({ id: 's:' + s.id, kind: 'slice', name: s.name, jira: '', items: ordered().filter(i => !i.subtask && LV(i.key).slice === s.id) }));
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
  const r = { sc, n: work.length, open: open.length, done: sum(work.filter(i => i.cat === 'done')), left: sum(open), unest: open.filter(i => num(i.sp) === null).length,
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
  if (v.src === 'history') {
    const n = v.used.length;
    return `Vélocité utilisée : <b>${fcPts(v.low)} à ${fcPts(v.high)} points par sprint</b> (moyenne ${fcPts(v.avg)}), calculée sur ${n > 1 ? `les ${n} derniers sprints terminés` : 'le dernier sprint terminé'}
      (${v.used.map(x => `${esc(x.name)} : ${fcPts(x.pts)}`).join(' · ')}) · ${days}. Points des tickets terminés, comptés dans leur dernier sprint. ${set}`;
  }
  if (v.src === 'manual') return `Vélocité utilisée : <b>${fcPts(v.low)} à ${fcPts(v.high)} points par sprint</b>, saisie dans Réglages${v.fallback ? ', faute d’historique des sprints exploitable (champ Sprint associé, tickets terminés et estimés lus dans Jira)' : ''} · ${days}. ${set}`;
  return `<b>Vélocité inconnue</b> : ${FC().source === 'manual' ? 'saisissez-la' : 'pas d’historique des sprints exploitable (associez le champ « Sprint » dans l’onglet Jira et lisez les tickets terminés), ou saisissez-la'} dans ${set}. Les points restent affichés.`;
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
      ${cell('name', `${r.sc.kind === 'version' ? 'Version' : 'Tranche'} <b>${esc(r.sc.name)}</b>`)}
      ${cell('open', r.open, 'num')}${cell('done', fcPts(r.done), 'num')}${cell('left', fcPts(r.left), 'num')}
      ${cell('unest', r.unest ? `${r.unest} / ${r.open} <span class="muted">(${pct} %)</span>` : '<span class="muted">0</span>', `num${pct >= 20 ? ' fc-warn' : ''}`)}
      ${cell('sprints', sprints)}${cell('date', date)}${cell('target', target)}
      ${cell('state', `<span class="fc-light ${r.light}"${tip ? ` title="${esc(tip)}"` : ''}>${esc(FC_LIGHTS[r.light])}${r.unest && r.optN !== undefined ? ' *' : ''}</span>`)}
    </tr>`;
  };
  const group = (kind, title) => { const l = shown.filter(r => r.sc.kind === kind); return l.length ? `<tr class="grp"><td colspan="9"><b>${title}</b></td></tr>${l.map(tr).join('')}` : ''; };
  const rows = group('version', 'Versions Jira') + group('slice', 'Tranches de la story map');
  return `<section class="panel" id="forecast">${head}
    <p class="sub">Les versions Jira et les tranches de la story map encore ouvertes : date probable à partir d’aujourd’hui (vélocité haute, puis basse), comparée à la date prévue (celle de la version Jira, sinon celle que vous saisissez).
      Vert : même au rythme bas ; orange : seulement au rythme haut ; rouge : même au rythme haut, c’est trop tard. La prévision ne vaut pas mieux que les estimations : * = tickets non estimés, non comptés.</p>
    <div class="hint fc-vel">${fcVelHTML(v)}</div>
    <div class="tablewrap"><table class="grid fc-table">
      <thead><tr><th>Périmètre</th><th title="Stories, bugs et tâches non terminés">Ouverts</th><th>Points terminés</th><th>Points restants</th><th title="Tickets ouverts sans story points">Non estimés</th>
        <th>Sprints restants</th><th>Date probable</th><th>Date prévue</th><th>Voyant</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="9" class="empty">Aucune version Jira ni tranche de la story map avec des tickets ouverts.</td></tr>'}</tbody>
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
