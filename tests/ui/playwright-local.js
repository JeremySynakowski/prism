// Préchargé par tests/run-all.sh (NODE_OPTIONS=--require) quand PRISM_PW_DIR est défini : redirige require('playwright')
// vers une copie de node_modules sur le disque Linux. Sous WSL, charger Playwright depuis /mnt/c prend 20 à 30 s
// par suite (système de fichiers Windows), contre 1 s sur le disque Linux. Sans PRISM_PW_DIR, ce fichier ne fait rien.
const base = process.env.PRISM_PW_DIR;
if (base) {
  const Module = require('module'), resolve = Module._resolveFilename;
  Module._resolveFilename = function (request, ...reste) {
    if (request === 'playwright' || request.startsWith('playwright/')) request = base + '/node_modules/' + request;
    return resolve.call(this, request, ...reste);
  };
}
