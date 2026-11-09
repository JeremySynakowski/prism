// Thème : toute couleur passe par les jetons de :root (css/prism.css), les paires de texte principales atteignent 4,5:1 (WCAG AA)
// en clair comme en sombre ; typographie par les jetons (polices, échelle de tailles, deux poids) ; composants plats de la direction « Fluent sobre » ; icônes SVG à la place des emoji.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, ROOT = S + '/../..', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);

// 1. Aucune couleur écrite en dur hors des déclarations de jetons
const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(|\b(?:white|black)\b(?![-\w])/i;
const css = fs.readFileSync(ROOT + '/css/prism.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// Blocs de jetons : « :root { … } » et sa redéfinition sombre « :root:not([data-theme="light"]) { … } » (pas les règles « :root… .classe »)
const tokens = css.replace(/:root(?::not\(\[data-theme="light"\]\)|\[data-theme="dark"\])?\s*\{[^}]*\}/g, '');
const cssHits = tokens.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => COLOR.test(l.replace(/white-space/g, '')));
ok('CSS : aucune couleur en dur hors des jetons de :root', !cssHits.length, cssHits.map(([n, l]) => `${n}: ${l.trim().slice(0, 90)}`).join(' | '));
const jsFiles = ['prism.html', ...fs.readdirSync(ROOT + '/js').filter(f => f.endsWith('.js')).map(f => 'js/' + f)];
const jsHits = [];
for (const f of jsFiles) fs.readFileSync(ROOT + '/' + f, 'utf8').split('\n').forEach((l, i) => {
  // Attribut SVG (fill="#fff") ou propriété de style (color: #c00) suivi d'une couleur hexadécimale, ou fonction de couleur
  if (/\b(?:fill|stroke|color|background(?:-color)?|border(?:-color)?|stop-color)\s*[:=]\s*["'`]?\s*#[0-9a-f]{3,8}\b/i.test(l)
    || /\b(?:rgba?|hsla?)\(/.test(l)) jsHits.push(`${f}:${i + 1}`);
});
ok('HTML et JS : aucune couleur en dur (passer par var(--…))', !jsHits.length, jsHits.join(' | '));

// Typographie : tailles prises dans l'échelle (--t-…), deux poids seulement (400 et 600), polices par les jetons
const sizeHits = [], weightHits = [], fontHits = [];
const scan = (f, txt, tokensOnly) => txt.split('\n').forEach((l, i) => {
  if (/font-size:\s*[0-9.]+(?:px|rem|em|pt)/.test(l)) sizeHits.push(`${f}:${i + 1}`);
  for (const m of l.matchAll(/font-weight:\s*([\w]+)/g)) if (!['400', '600', 'inherit', 'normal'].includes(m[1])) weightHits.push(`${f}:${i + 1} (${m[1]})`);
  if (/(?<![-\w])font-family:(?!\s*(?:var\(|inherit))|(?<![-\w])font:(?!\s*(?:inherit|var\())[^;]*[a-z]{3,}/i.test(l)) fontHits.push(`${f}:${i + 1} ${l.trim().slice(0, 60)}`);
});
scan('css/prism.css', tokens);
for (const f of jsFiles) scan(f, fs.readFileSync(ROOT + '/' + f, 'utf8').replace(/<script[^>]*src=[^>]*>/g, ''));
ok('Typographie : tailles de police par l’échelle (var(--t-…))', !sizeHits.length, sizeHits.join(' | '));
ok('Typographie : deux poids seulement (400 et 600)', !weightHits.length, weightHits.join(' | '));
ok('Typographie : familles de police par les jetons (--font, --font-title, --font-mono)', !fontHits.length, fontHits.join(' | '));

// Icônes : SVG en ligne (ico(), commun.js) à la place des emoji. Seul le gabarit des US (invest-template.js) garde ses emoji :
// ils sont écrits dans la description exportée vers Jira (contenu, pas interface).
const EMOJI = /[⚠⚕↻✂✦↶✅📝ℹ]|\p{Extended_Pictographic}️/u;
const emojiHits = [];
for (const f of jsFiles.filter(f => f !== 'js/invest-template.js')) fs.readFileSync(ROOT + '/' + f, 'utf8').split('\n').forEach((l, i) => {
  if (EMOJI.test(l)) emojiHits.push(`${f}:${i + 1} ${l.trim().slice(0, 50)}`);
});
ok('Icônes : plus d’emoji dans l’interface (HTML et JS)', !emojiHits.length, emojiHits.join(' | '));
// Glyphes servant d'icônes (coche, croix, flèches de bouton, triangles, losange, crayon, chiffres cerclés…) : ico() ou stepNo() à la place.
// Restent permis : « → » dans le texte (Epic → Feature, début → fin), « ↳ » dans les listes déroulantes (<option>, sans SVG possible).
const GLYPH = /[✓✔✗✘▾▴▸◂▲▼◆✎↺↻⇄⤓↗←↑↓①-⑳]|\p{Extended_Pictographic}|→\s*<\/(?:button|a)>/u;
const glyphHits = [];
for (const f of jsFiles.filter(f => f !== 'js/invest-template.js')) fs.readFileSync(ROOT + '/' + f, 'utf8').split('\n').forEach((l, i) => {
  if (GLYPH.test(l)) glyphHits.push(`${f}:${i + 1} ${l.trim().slice(0, 60)}`);
});
const cssGlyph = [...css.matchAll(/content:\s*(["'])([^"']*)\1/g)].map(m => m[2]).filter(t => GLYPH.test(t));
ok('Icônes : plus de glyphe ni d’emoji servant d’icône (HTML, JS et contenus CSS)', !glyphHits.length && !cssGlyph.length, [...glyphHits, ...cssGlyph].join(' | '));

// 2. Contrastes des paires de jetons, en clair et en sombre
const PAIRS = [
  ['text', 'bg'], ['text', 'panel'], ['text', 'panel2'], ['muted', 'bg'], ['muted', 'panel'], ['muted', 'panel2'],
  ['accent', 'panel'], ['accent', 'bg'], ['accent', 'accent-soft'], ['muted', 'accent-soft'], ['text', 'accent-soft'], ['on-accent', 'accent'],
  ['ok', 'panel'], ['ok', 'ok-soft'], ['on-ok', 'ok'],
  ['warn', 'panel'], ['warn', 'warn-soft'],
  ['danger', 'panel'], ['danger', 'danger-soft'], ['on-danger', 'danger'], ['on-danger', 'today'],
  ['info', 'panel'], ['info', 'info-soft'], ['note', 'panel'], ['note', 'note-soft'],
  ['ms', 'panel'], ['ms', 'bg'], ['text', 'info-soft'], ['muted', 'info-soft'],
  ['on-bar', 'st-new'], ['on-bar', 'st-ind'], ['on-bar', 'st-done'], ['toast-text', 'toast-bg'],
];
(async () => {
  const b = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: scheme });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(URL0); await p.waitForSelector('nav.tabs');
    const res = await p.evaluate(pairs => {
      const cs = getComputedStyle(document.documentElement);
      const rgb = n => { const v = cs.getPropertyValue('--' + n).trim(); const m = v.match(/^#([0-9a-f]{6})$/i); return m ? [0, 2, 4].map(i => parseInt(m[1].substr(i, 2), 16)) : null; };
      const lum = c => { const [r, g, b] = c.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      return pairs.map(([f, g]) => {
        const a = rgb(f), c = rgb(g);
        if (!a || !c) return { f, g, ratio: 0, missing: true };
        const l1 = lum(a), l2 = lum(c);
        return { f, g, ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05) };
      });
    }, PAIRS);
    const name = scheme === 'light' ? 'clair' : 'sombre';
    const bad = res.filter(r => r.ratio < 4.5).map(r => r.missing ? `--${r.f} / --${r.g} : jeton absent ou pas en #rrggbb` : `--${r.f} sur --${r.g} : ${r.ratio.toFixed(2)}:1`);
    ok(`Contrastes ${name} : ${PAIRS.length} paires de jetons à 4,5:1 au moins`, !bad.length, bad.join(' | '));
    // Contraste réel d'éléments affichés : l'orange sur orange pâle (avertissement) et le bouton principal
    const real = await p.evaluate(() => {
      const box = document.createElement('div');
      box.innerHTML = '<span class="home-stale">Lecture ancienne</span><button class="btn primary">Envoyer</button><span class="type t-big">Epic</span><span class="iv-tag ai">IA</span>';
      document.querySelector('main').appendChild(box);
      const parse = s => s.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
      const lum = c => { const [r, g, b] = c.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const out = [...box.children].map(el => { const s = getComputedStyle(el), l1 = lum(parse(s.color)), l2 = lum(parse(s.backgroundColor)); return [el.className, (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)]; });
      box.remove(); return out;
    });
    const realBad = real.filter(([, r]) => r < 4.5).map(([c, r]) => `${c} : ${r.toFixed(2)}:1`);
    ok(`Contrastes ${name} : pastille d'avertissement, bouton principal, types, étiquette IA à 4,5:1 au moins`, !realBad.length, realBad.join(' | '));
    // Contrôles natifs dans le thème affiché ; story terminée de la story map et bouton inactif lisibles (AA), sans opacité
    const nat = await p.evaluate(() => {
      const box = document.createElement('div');
      box.innerHTML = '<div class="panel"><div class="scard done"><div><button class="link">Story terminée</button></div><div class="m"><span>PAY-1</span></div></div>'
        + '<button class="btn" disabled>Inactif</button><button class="btn primary" disabled>Principal inactif</button></div>';
      document.querySelector('main').appendChild(box);
      const parse = s => s.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
      const lum = c => { const [r, g, b] = c.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const bgOf = el => { for (; el; el = el.parentElement) { const c = getComputedStyle(el).backgroundColor; if (!/rgba\(.*,\s*0\)$|transparent/.test(c)) return c; } return 'rgb(255,255,255)'; };
      const ratio = el => { const l1 = lum(parse(getComputedStyle(el).color)), l2 = lum(parse(bgOf(el))); return +((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2); };
      const card = box.querySelector('.scard'), [b1, b2] = box.querySelectorAll('.btn');
      const out = { scheme: getComputedStyle(document.documentElement).colorScheme, cardOp: getComputedStyle(card).opacity, cardBorder: getComputedStyle(card).borderTopStyle,
        title: ratio(card.querySelector('.link')), key: ratio(card.querySelector('.m span')), b1: ratio(b1), b2: ratio(b2),
        b1Op: getComputedStyle(b1).opacity, b2Op: getComputedStyle(b2).opacity, b1Border: getComputedStyle(b1).borderTopStyle, b2Border: getComputedStyle(b2).borderTopStyle };
      box.remove(); return out;
    });
    ok(`Thème ${name} : contrôles natifs du navigateur dans le thème (color-scheme)`, nat.scheme === scheme, nat.scheme);
    ok(`Story map ${name} : story terminée sans opacité, en tirets, textes à 4,5:1 au moins`, nat.cardOp === '1' && nat.cardBorder === 'dashed' && nat.title >= 4.5 && nat.key >= 4.5, JSON.stringify(nat));
    ok(`Composants ${name} : bouton inactif (simple et principal) sans opacité, en tirets, texte à 4,5:1 au moins`,
      nat.b1Op === '1' && nat.b2Op === '1' && nat.b1Border === 'dashed' && nat.b2Border === 'dashed' && nat.b1 >= 4.5 && nat.b2 >= 4.5, JSON.stringify(nat));
    if (scheme === 'light') {
      const ty = await p.evaluate(() => ({ body: getComputedStyle(document.body).fontFamily, size: getComputedStyle(document.body).fontSize,
        b: getComputedStyle(document.querySelector('main').appendChild(document.createElement('b'))).fontWeight }));
      ok('Typographie : Segoe UI Variable en tête, repli Segoe UI, corps à 14 px', /^"?Segoe UI Variable Text"?, "?Segoe UI"?/.test(ty.body) && ty.size === '14px', JSON.stringify(ty));
      ok('Typographie : le gras vaut 600', ty.b === '600', ty.b);
      const ic = await p.evaluate(() => {
        const d = document.createElement('div'); d.innerHTML = ico('warn') + ico('sync', 'Synchroniser') + ico('inconnue'); document.querySelector('main').appendChild(d);
        const [a, b] = d.querySelectorAll('svg'), r = a.getBoundingClientRect();
        const out = { deco: a.getAttribute('aria-hidden') === 'true' && !a.hasAttribute('role'), labelled: b.getAttribute('role') === 'img' && b.getAttribute('aria-label') === 'Synchroniser' && !b.hasAttribute('aria-hidden'),
          size: Math.round(r.width), stroke: getComputedStyle(a).stroke === getComputedStyle(d).color, unknown: d.querySelectorAll('svg')[2].innerHTML === '',
          esc: ico('x', '<img>').includes('&lt;img&gt;'), sync: !!document.querySelector('header [data-act="jira-sync"] svg.ico[aria-hidden="true"]') };
        d.remove(); return out;
      });
      ok('Icônes : décoratives (aria-hidden) par défaut, libellé accessible si demandé, libellé échappé', ic.deco && ic.labelled && ic.esc, JSON.stringify(ic));
      ok('Icônes : à la taille du texte, de la couleur du texte', ic.size >= 14 && ic.size <= 20 && ic.stroke, JSON.stringify(ic));
      ok('Icônes : nom inconnu sans erreur ; bouton « Synchroniser » du bandeau avec son icône', ic.unknown && ic.sync, JSON.stringify(ic));
      const ic2 = await p.evaluate(() => {
        const names = ['caret', 'next', 'right', 'left', 'up', 'down', 'ext', 'swap', 'download', 'reset', 'clip', 'docs', 'idea', 'diamond'];
        const d = document.createElement('div'); d.innerHTML = stepNo(3) + stepNo('<b>'); document.querySelector('main').appendChild(d);
        const n = d.querySelector('.step-no'), r = n.getBoundingClientRect();
        const out = { missing: names.filter(k => !ICONS[k]), step: n.textContent, round: getComputedStyle(n).borderTopLeftRadius !== '0px' && Math.abs(r.width - r.height) < 2,
          esc: d.innerHTML.includes('&lt;b&gt;'), carets: document.querySelectorAll('.tab-group-btn svg.ico, .hdr-caret svg.ico').length };
        d.remove(); return out;
      });
      ok('Icônes : flèches, menus, lien externe, losange… dans ico() ; menus du bandeau avec leur flèche SVG', !ic2.missing.length && ic2.carets === 6, JSON.stringify(ic2));
      ok('Numéro d’étape (stepNo) : chiffre dans un rond, échappé', ic2.step === '3' && ic2.round && ic2.esc, JSON.stringify(ic2));
    }
    // Composants : surfaces plates, ombre réservée à ce qui flotte, cibles de 32 px, segment choisi lisible sans la couleur
    const co = await p.evaluate(() => {
      const box = document.createElement('div');
      box.innerHTML = '<div class="panel">x</div><div class="modal">x</div><button class="btn">Bouton</button>'
        + '<div class="seg"><button class="on">Choisi</button><button>Autre</button></div>';
      document.querySelector('main').appendChild(box);
      const st = sel => getComputedStyle(box.querySelector(sel));
      const out = { panel: st('.panel').boxShadow, modal: st('.modal').boxShadow, btn: box.querySelector('.btn').getBoundingClientRect().height,
        onW: st('.seg .on').fontWeight, offW: st('.seg button:not(.on)').fontWeight, onBg: st('.seg .on').backgroundColor, segBg: st('.seg').backgroundColor };
      box.remove(); return out;
    });
    ok(`Composants ${name} : cartes sans ombre, fenêtre avec ombre`, co.panel === 'none' && co.modal !== 'none', JSON.stringify(co));
    ok(`Composants ${name} : boutons de 32 px de haut au moins`, co.btn >= 32, String(co.btn));
    ok(`Composants ${name} : segment choisi en semi-gras et en relief (pas seulement par la couleur)`, co.onW === '600' && co.offW === '400' && co.onBg !== co.segBg, JSON.stringify(co));
    ok(`Aucune erreur JavaScript (${name})`, !errors.length, errors.join(' | '));
    await ctx.close();
  }
  // Mouvement réduit demandé par le système : transitions et animations coupées, sauf le sablier qui tourne toujours
  {
    const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    await p.goto(URL0); await p.waitForSelector('nav.tabs');
    const mv = await p.evaluate(() => {
      const box = document.createElement('div');
      box.innerHTML = '<div class="iv-bar"><i style="width:50%"></i></div><span class="spinner"></span>';
      document.querySelector('main').appendChild(box);
      const bar = getComputedStyle(box.querySelector('.iv-bar i')), sp = getComputedStyle(box.querySelector('.spinner'));
      const out = { bar: bar.transitionDuration, spin: sp.animationIterationCount, spinDur: sp.animationDuration };
      box.remove(); return out;
    });
    ok('Mouvement réduit : transitions coupées, le sablier tourne toujours', mv.bar.split(',').every(d => parseFloat(d) === 0) && mv.spin === 'infinite' && parseFloat(mv.spinDur) > 0, JSON.stringify(mv));
    await ctx.close();
  }
  // Bouton de thème du bandeau : bascule clair / sombre, choix mémorisé (opo-theme) et repris au rechargement
  {
    const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark' });
    const p = await ctx.newPage();
    await p.goto(URL0); await p.waitForSelector('nav.tabs');
    const bg = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const lab0 = await p.getAttribute('#theme-btn', 'aria-label'), bg0 = await bg();
    await p.click('#theme-btn');
    const lab1 = await p.getAttribute('#theme-btn', 'aria-label'), bg1 = await bg();
    const saved = await p.evaluate(() => localStorage.getItem('opo-theme'));
    await p.reload(); await p.waitForSelector('nav.tabs');
    const bg2 = await bg();
    await p.click('#theme-btn');
    const bg3 = await bg();
    ok('Bouton de thème : sombre → clair → sombre, choix mémorisé et repris au rechargement',
      lab0 === 'Passer en mode clair' && lab1 === 'Passer en mode sombre' && bg0 === 'rgb(15, 18, 24)' && bg1 === 'rgb(246, 247, 249)' && saved === 'light' && bg2 === bg1 && bg3 === bg0,
      JSON.stringify({ lab0, lab1, bg0, bg1, saved, bg2, bg3 }));
    await ctx.close();
  }
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
