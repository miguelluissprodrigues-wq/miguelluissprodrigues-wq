/*
 * Import map (DESIGN 1.2). Classic script; the first script of every page and the only
 * place where library versions and CDN paths are written.
 */
(function () {
  var VERSIONS = { three: '0.187.0', rapier: '0.21.0' };
  var script = document.currentScript;
  var root = new URL('../../', script.src).href;      // repo root from any page depth
  var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  var cdn = 'https://cdn.jsdelivr.net/npm/';
  if (local) {                                          // tests only: simulate hosted mode
    var m = /[?&]cdn=([^&]+)/.exec(location.search);
    if (m) { cdn = decodeURIComponent(m[1]); local = false; }
  }
  var beside = script.getAttribute('data-cdn');         // hosted smoke only (section 10)
  if (beside) { cdn = new URL(beside, root).href; local = false; }
  var three = local ? root + 'node_modules/three/' : cdn + 'three@' + VERSIONS.three + '/';
  var rapier = local ? root + 'node_modules/@dimforge/rapier3d-compat/'
                     : cdn + '@dimforge/rapier3d-compat@' + VERSIONS.rapier + '/';
  var el = document.createElement('script');
  el.type = 'importmap';
  el.textContent = JSON.stringify({ imports: {
    'three': three + 'build/three.module.js',
    'three/addons/': three + 'examples/jsm/',
    '@dimforge/rapier3d-compat': rapier + 'dist/rapier.mjs'
  } });
  script.after(el);
  window.__MARGINAL_ROOT__ = root;
})();
