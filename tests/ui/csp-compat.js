// Préchargé par run-tests.sh et inspecter.sh (node --require). Le faux serveur envoie la même politique de sécurité du
// contenu que serveur-prism.ps1 (sans 'unsafe-eval'). Playwright 1.48 (version des tests, CI comprise) évalue le prédicat
// de waitForFunction() par eval() dans la page, ce que cette politique refuse sous Chromium 130. Même attente ici,
// fondée sur evaluate() (exécuté par le protocole du navigateur, non soumis à la politique).
const { chromium } = require('playwright');
const patched = new Set();
async function waitForFunction(fn, arg, options = {}) {
  const timeout = options.timeout ?? 30000, every = typeof options.polling === 'number' ? options.polling : 50, end = Date.now() + timeout;
  for (;;) {
    let ok = false;
    try { ok = await this.evaluate(fn, arg); }
    catch (e) { if (!/Execution context was destroyed|navigation/i.test(e.message)) throw e; }   // page en cours de rechargement : on réessaie
    if (ok) return this.evaluateHandle(v => v, ok);
    if (timeout && Date.now() > end) throw new Error(`waitForFunction: Timeout ${timeout}ms exceeded.`);
    await new Promise(r => setTimeout(r, every));
  }
}
function patch(page) {
  for (const o of [page, page.mainFrame()]) {
    const proto = Object.getPrototypeOf(o);
    if (!patched.has(proto)) { patched.add(proto); proto.waitForFunction = waitForFunction; }
  }
}
const launch = chromium.launch.bind(chromium);
chromium.launch = async (...args) => {
  const browser = await launch(...args);
  const newContext = browser.newContext.bind(browser), newPage = browser.newPage.bind(browser);
  browser.newContext = async (...a) => { const ctx = await newContext(...a); ctx.on('page', patch); return ctx; };
  browser.newPage = async (...a) => { const p = await newPage(...a); patch(p); return p; };
  return browser;
};
