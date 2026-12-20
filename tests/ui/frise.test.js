// Frise de la roadmap : elle occupe toute la largeur de son cadre, quelle que soit l'échelle (mois, trimestres, PI)
// et la largeur de l'écran (1280, 1440, 1920 px) ; elle ne défile que si la période l'exige (largeur minimale d'un
// jour par échelle), est redessinée quand la fenêtre change de taille, et glisser, étirer et dépendances restent justes.
const { chromium } = require('playwright');
const fs = require('fs');
const S = __dirname, SHOT = S + '/captures/frise', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
(async () => {
  await fetch(ORIGIN + '/__test/jira', { method: 'POST', body: JSON.stringify({ variant: 'default' }), headers: { 'Content-Type': 'application/json' } });
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
  p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
  const st = () => p.evaluate(() => S);

  // Connexion et lecture du backlog
  await p.goto(URL0); await p.waitForSelector('text=Connexion à Jira Cloud');
  await p.fill('[data-j="site"]', 'monentreprise.atlassian.net'); await p.locator('[data-j="site"]').blur();
  await p.fill('[data-j="email"]', 'po@entreprise.com'); await p.fill('#jira-token', 'bon-token'); await p.click('[data-act="jira-login"]');
  await p.waitForSelector('.okbox:has-text("Connecté à")');
  await p.click('#cfg-nav [data-to="jira-fields"]'); await p.click('[data-act="jira-fields"]'); await p.waitForFunction(() => S.settings.jira.allFields.length > 0);
  await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.click('#cfg-nav [data-to="jira-backlog"]'); await p.fill('[data-j="project"]', 'PAY'); await p.locator('.panel [data-act="jira-sync"]').click();
  await p.waitForFunction(() => !jiraBusy && S.order.length > 0, null, { timeout: 15000 });
  // Quelques barres placées sur la roadmap ; PAY-10 bloque PAY-12 (dépendance ajoutée dans Prism)
  await p.evaluate(() => { [['PAY-10', '2026-09-01'], ['PAY-11', '2026-11-01'], ['PAY-12', '2026-10-15']].forEach(([k, d]) => { L(k).start = d; });
    S.settings.roadmap.deps = true; save(); go('roadmap'); });
  await p.waitForSelector('#tl-scroll');
  const measure = () => p.evaluate(() => { const sc = $('#tl-scroll'), cv = $('.tl-canvas'); return { sc: sc.clientWidth, cv: cv.offsetWidth, sw: sc.scrollWidth, ppd: lastModel.ppd, min: PPD[S.settings.roadmap.scale] }; });
  const scale = async v => { await p.click(`[data-act="rm-set"][data-k="scale"][data-v="${v}"]`); await p.waitForSelector('#tl-scroll'); };
  const period = (from, to) => p.evaluate(([f, t]) => { S.settings.roadmap.from = f; S.settings.roadmap.to = t; save(); render(); }, [from, to]);

  // 1. Période courte (6 mois) : la frise remplit son cadre à chaque échelle et à chaque largeur, sans défilement
  await period('2026-09', '2027-02');
  for (const w of [1280, 1440, 1920]) {
    await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(400);
    for (const [v, l] of [['month', 'Mois'], ['quarter', 'Trimestres'], ['pi', 'PI']]) {
      await scale(v);
      const m = await measure();
      ok(`${w} px, échelle « ${l} » : frise sur toute la largeur du cadre, sans vide à droite`, Math.abs(m.cv - m.sc) <= 1 && m.ppd > m.min, JSON.stringify(m));
      if (v === 'month') await p.locator('.tl-wrap').screenshot({ path: `${SHOT}/01-courte-${w}.png` });
    }
  }
  // 2. Période longue (5 ans) : largeur minimale d'un jour gardée, la frise défile
  await p.setViewportSize({ width: 1440, height: 900 }); await p.waitForTimeout(400);
  await period('2026-01', '2030-12');
  for (const [v, l] of [['month', 'Mois'], ['quarter', 'Trimestres'], ['pi', 'PI']]) {
    await scale(v);
    const m = await measure();
    ok(`Période longue, échelle « ${l} » : largeur minimale d’un jour gardée, la frise défile`, m.ppd === m.min && m.cv > m.sc && m.sw === m.cv, JSON.stringify(m));
  }
  // 3. Fenêtre redimensionnée : la frise suit
  await period('2026-09', '2027-02'); await scale('month');
  const before = await measure();
  await p.setViewportSize({ width: 1920, height: 900 }); await p.waitForTimeout(600);
  const after = await measure();
  ok('Fenêtre agrandie : la frise est redessinée et remplit de nouveau son cadre', after.sc > before.sc && Math.abs(after.cv - after.sc) <= 1 && after.ppd > before.ppd, JSON.stringify([before, after]));
  await p.setViewportSize({ width: 1280, height: 900 }); await p.waitForTimeout(600);
  const back = await measure();
  ok('Fenêtre réduite : la frise se resserre', Math.abs(back.cv - back.sc) <= 1 && back.ppd < after.ppd, JSON.stringify(back));
  // Classement affiché à côté : la frise remplit la place qui lui reste
  await p.click('[data-act="rm-rank"]'); await p.waitForSelector('#tl-scroll'); await p.waitForTimeout(300);
  const rank = await measure();
  ok('Classement affiché à côté : la frise remplit la place restante (ou défile, à la largeur minimale)', rank.cv >= rank.sc - 1 && (rank.cv - rank.sc <= 1 || rank.ppd === rank.min), JSON.stringify(rank));
  await p.click('[data-act="rm-rank"]'); await p.waitForSelector('#tl-scroll');

  // 4. Positions justes à l'échelle étirée : barre, dépendance, glisser, étirer
  await p.setViewportSize({ width: 1440, height: 900 }); await p.waitForTimeout(600);
  const pos = await p.evaluate(() => { const m = lastModel, r = m.rows.find(x => x.i.key === 'PAY-11'), bar = $('.bar[data-bar="PAY-11"]');
    return { left: parseFloat(bar.style.left), x: m.X(r.s), w: parseFloat(bar.style.width), wx: (d2n(r.e) - d2n(r.s) + 1) * m.ppd, ppd: m.ppd }; });
  ok('Barre placée et dimensionnée à l’échelle étirée', Math.abs(pos.left - pos.x) < 0.5 && Math.abs(pos.w - pos.wx) < 0.5 && pos.ppd > 4, JSON.stringify(pos));
  const dep = await p.evaluate(() => { const path = $('svg.deps path[d]:not([d^="M0"])'); if (!path) return null; const d = path.getAttribute('d').match(/^M([\d.]+),[\d.]+ C.* ([\d.]+),[\d.]+$/);
    const m = lastModel, e = m.edges[0]; return { x1: +d[1], end: m.X(e.a.e) + m.ppd, x2: +d[2], start: m.X(e.b.s) }; });
  ok('Dépendance : flèche de la fin du prérequis au début du ticket bloqué', dep && Math.abs(dep.x1 - dep.end) < 0.5 && Math.abs(dep.x2 - dep.start) < 0.5, JSON.stringify(dep));
  const s0 = (await st()).local['PAY-11'] || {}, d0 = await p.evaluate(() => itemDates(iss('PAY-11')));
  const bar = p.locator('.bar[data-bar="PAY-11"]'), bb = await bar.boundingBox();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.mouse.down();
  await p.mouse.move(bb.x + bb.width / 2 + 10 * pos.ppd, bb.y + bb.height / 2, { steps: 6 }); await p.mouse.up();
  const d1 = await p.evaluate(() => itemDates(iss('PAY-11')));
  const plus = (s, k) => p.evaluate(([s, k]) => addDays(s, k), [s, k]);
  ok('Glisser une barre de 10 jours à l’échelle étirée : dates décalées de 10 jours', d1.s === await plus(d0.s, 10) && d1.e === await plus(d0.e, 10), JSON.stringify([s0, d0, d1]));
  const h = p.locator('.bar[data-bar="PAY-11"] .h.r'), hb = await h.boundingBox();
  await p.mouse.move(hb.x + 3, hb.y + 5); await p.mouse.down(); await p.mouse.move(hb.x + 3 - 5 * pos.ppd, hb.y + 5, { steps: 4 }); await p.mouse.up();
  const d2 = await p.evaluate(() => itemDates(iss('PAY-11')));
  ok('Étirer la fin de 5 jours à l’échelle étirée', d2.s === d1.s && d2.e === await plus(d1.e, -5), JSON.stringify(d2));
  // Export HTML : largeur minimale d'un jour (page autonome, largeur inconnue)
  const html = await p.evaluate(() => roadmapExport());
  const days = await p.evaluate(() => d2n(lastModel.hi) - lastModel.n0 + 1);
  ok('Export HTML : frise à la largeur minimale de l’échelle', html.includes(`width:${Math.round(days * 4)}px`), String(days));

  ok('Aucune erreur JavaScript', !errors.length, errors.join(' | '));
  await b.close();
  console.log(R.join('\n')); console.log(`\n${R.filter(r => r.startsWith('PASS')).length}/${R.length} réussis`);
  if (R.some(r => r.startsWith('FAIL'))) process.exitCode = 1;
})().catch(e => { console.log(R.join('\n')); console.error('CRASH', e.message.slice(0, 700)); process.exit(1); });
