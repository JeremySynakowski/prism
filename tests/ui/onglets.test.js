// Données locales protégées : un seul onglet actif par équipe (le second en lecture seule, « Utiliser cet onglet »),
// deux équipes = deux onglets modifiables, échec d'enregistrement signalé par un bandeau persistant, stockage persistant
// et date de la dernière sauvegarde dans Réglages.
const { chromium } = require('playwright');
const fs = require('fs');
const D = __dirname, SHOT = D + '/captures/onglets', ORIGIN = `http://127.0.0.1:${process.env.PRISM_TEST_PORT || 47818}`, URL0 = ORIGIN + '/';
fs.mkdirSync(SHOT, { recursive: true });
const R = []; const ok = (n, c, x = '') => R.push(`${c ? 'PASS' : 'FAIL'}  ${n}${x ? ' — ' + x : ''}`);
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 1400, height: 900 } });
  const errors = [];
  const open = async () => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text()); });
    p.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
    await p.goto(URL0); await ready(p);
    return p;
  };
  const ready = p => p.waitForFunction(() => typeof S !== 'undefined' && S && typeof TAB === 'object' && !TAB.starting && document.querySelector('#view').children.length > 0, null, { timeout: 15000 });
  const todos = p => p.evaluate(() => S.todo.items.map(x => x.text));
  const add = (p, text, soon = false) => p.evaluate(([text, soon]) => { S.todo.items.push({ id: 't' + Math.random().toString(36).slice(2, 8), text, due: '', week: false, key: '', done: '', created: todayS() }); if (soon) saveSoon(); else save(); }, [text, soon]);
  const ro = p => p.locator('#tab-ro').isVisible();
  const home = p => p.evaluate(() => go('home'));

  // 1. Premier onglet : il a la main, aucun bandeau
  const a = await open();
  await add(a, 'Tâche saisie dans A'); await wait(200);
  ok('Premier onglet : modifiable, aucun bandeau', !await ro(a) && !await a.evaluate(() => TAB.ro));

  // 2. Deuxième onglet sur la même équipe (Lancer-Prism.cmd relancé) : lecture seule, bandeau et bouton
  const c = await open();
  ok('Deuxième onglet : bandeau « déjà ouvert dans un autre onglet » avec « Utiliser cet onglet »', await ro(c)
    && (await c.textContent('#tab-ro')).includes('Prism est déjà ouvert dans un autre onglet') && await c.locator('#tab-ro [data-act="tab-take"]').isVisible());
  ok('Deuxième onglet : il affiche les données déjà saisies', JSON.stringify(await todos(c)) === JSON.stringify(['Tâche saisie dans A']));
  ok('Premier onglet : toujours modifiable', !await ro(a));
  await c.screenshot({ path: SHOT + '/01-lecture-seule.png' });

  // Une action qui modifie est refusée (toast et bandeau), rien n'est enregistré depuis cet onglet
  await home(c); await c.waitForSelector('#home-todo');
  const btn = c.locator('#home-todo [data-act="td-open"]').first();
  if (await btn.count()) {
    await btn.click();
    ok('Lecture seule : « Ajouter une tâche » refusé avec un message', await c.locator('#toast div:has-text("lecture seule")').count() > 0 && await c.locator('#home-todo [data-td="text"]').count() === 0);
  } else ok('Lecture seule : bouton « Ajouter une tâche » présent', false);
  await add(c, 'Tâche tentée dans C (lecture seule)'); await wait(300);
  await add(a, 'Deuxième tâche de A'); await wait(300);

  // 3. « Utiliser cet onglet » : A enregistre ce qui est en attente puis cède la main ; C relit la base
  await add(a, 'Saisie en cours dans A', true);   // enregistrement différé, pas encore écrit
  await c.click('#tab-ro [data-act="tab-take"]');
  await c.waitForFunction(() => !TAB.ro, null, { timeout: 5000 });
  await a.waitForSelector('#tab-ro', { timeout: 5000 });
  ok('Transfert : l’autre onglet passe en lecture seule', await ro(a) && await a.evaluate(() => TAB.ro));
  ok('Transfert : l’onglet repris n’a plus de bandeau', !await ro(c));
  ok('Transfert : la saisie en attente de l’autre onglet est enregistrée puis relue, la tentative en lecture seule est abandonnée',
    JSON.stringify(await todos(c)) === JSON.stringify(['Tâche saisie dans A', 'Deuxième tâche de A', 'Saisie en cours dans A']), JSON.stringify(await todos(c)));
  await add(c, 'Tâche de C'); await wait(300);
  await add(a, 'Tentative de A en lecture seule'); await wait(300);
  await c.reload(); await ready(c);
  ok('Rechargement : aucune saisie perdue, rien d’écrit par l’onglet en lecture seule', JSON.stringify(await todos(c)) === JSON.stringify(['Tâche saisie dans A', 'Deuxième tâche de A', 'Saisie en cours dans A', 'Tâche de C']), JSON.stringify(await todos(c)));
  ok('Rechargement de l’onglet actif : il garde la main', !await ro(c) && await ro(a));

  // 4. L'onglet actif est fermé : « Utiliser cet onglet » reprend la main sans réponse
  await c.close();
  await a.click('#tab-ro [data-act="tab-take"]');
  await a.waitForFunction(() => !TAB.ro, null, { timeout: 5000 });
  ok('Onglet actif fermé : l’autre reprend la main', !await ro(a) && (await todos(a)).includes('Tâche de C'));

  // 5. Deux équipes : deux onglets modifiables (A ouvre une nouvelle équipe, le nouvel onglet revient sur l'équipe d'origine)
  await Promise.all([a.waitForEvent('load', { timeout: 15000 }), a.evaluate(() => teamAdd('Équipe B'))]);
  await ready(a);
  const idB = await a.evaluate(() => TEAM);
  const e = await open();
  ok('Même équipe (la nouvelle, affichée sur ce poste) : le nouvel onglet est en lecture seule', await ro(e) && await e.evaluate(() => TEAM) === idB);
  await Promise.all([e.waitForEvent('load', { timeout: 15000 }), e.selectOption('#team-sel', '')]);
  await ready(e);
  ok('Changer d’équipe reste permis en lecture seule ; sur l’autre équipe, l’onglet est modifiable', await e.evaluate(() => TEAM) === '' && !await ro(e));
  await add(a, 'Tâche de l’équipe B'); await add(e, 'Tâche de l’équipe d’origine'); await wait(300);
  ok('Deux équipes : les deux onglets sont modifiables', !await ro(a) && !await ro(e) && JSON.stringify(await todos(a)) === JSON.stringify(['Tâche de l’équipe B'])
    && (await todos(e)).includes('Tâche de l’équipe d’origine'));
  await e.close();

  // 6. Échec d'enregistrement : bandeau persistant avec « Exporter une sauvegarde », retiré au prochain enregistrement réussi
  await a.evaluate(() => { window.__pm = DB.putMany; DB.putMany = () => Promise.reject(new Error('QuotaExceededError')); });
  await add(a, 'Tâche non enregistrée'); await wait(300);
  ok('Échec d’enregistrement : bandeau d’alerte qui propose d’exporter une sauvegarde', await a.locator('#save-err[role="alert"]').isVisible()
    && (await a.textContent('#save-err')).includes('L’enregistrement sur ce poste a échoué') && (await a.textContent('#save-err')).includes('QuotaExceededError')
    && await a.locator('#save-err [data-act="backup"]').isVisible());
  await wait(4500);
  ok('Échec d’enregistrement : le bandeau reste affiché (pas un message éphémère)', await a.locator('#save-err').isVisible());
  await a.screenshot({ path: SHOT + '/02-echec-enregistrement.png' });
  await a.evaluate(() => { DB.putMany = window.__pm; save(); }); await wait(300);
  ok('Enregistrement réussi : bandeau retiré', await a.locator('#save-err').count() === 0);

  // 7. Réglages : dernière sauvegarde exportée et stockage persistant
  await a.evaluate(() => cfgOpen('set-donnees'));
  ok('Réglages : aucune sauvegarde exportée pour l’instant', (await a.textContent('#store-info')).includes('Dernière sauvegarde exportée depuis ce poste : aucune pour l’instant'));
  await a.waitForFunction(() => STORE.persisted !== null, null, { timeout: 5000 }).catch(() => {});
  ok('Réglages : stockage persistant ou non indiqué', /Stockage (non )?persistant/.test(await a.textContent('#store-info')), await a.textContent('#store-info'));
  await Promise.all([a.waitForEvent('download'), a.locator('#view [data-act="backup"]').click()]);
  await wait(200);
  const today = await a.evaluate(() => frDate(todayS()));
  ok('Réglages : date de la dernière sauvegarde exportée', (await a.textContent('#store-info')).includes('Dernière sauvegarde exportée depuis ce poste : le ' + today));

  ok('Aucune erreur JavaScript', errors.length === 0, errors.join(' | '));
  await b.close();
  console.log(R.join('\n'));
  const fail = R.filter(x => x.startsWith('FAIL')).length;
  console.log(`\n${R.length - fail}/${R.length} réussis`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
