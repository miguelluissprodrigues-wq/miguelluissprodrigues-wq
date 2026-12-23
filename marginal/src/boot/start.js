/*
 * Second and last boot script of a page (classic): preloads the libraries the import map
 * points at, then imports src/main.js and boots it. `data-mode` on the script tag is
 * "game" (index.html, default) or "harness". Reports a failed module load on the page,
 * because nothing else is alive to do it.
 */
(function () {
  var mode = document.currentScript.getAttribute('data-mode') || 'game';
  var map = JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports;
  var urls = [map.three, map.three.replace('three.module.js', 'three.core.js')];
  if (mode === 'game' || /[?&]sys=[^&]*physics/.test(location.search)) urls.push(map['@dimforge/rapier3d-compat']);
  urls.forEach(function (href) {
    var link = document.createElement('link');
    link.rel = 'modulepreload';
    link.href = href;
    document.head.appendChild(link);
  });
  import(window.__MARGINAL_ROOT__ + 'src/main.js')
    .then(function (main) { return main.boot({ mode: mode }); })
    .catch(function (error) {
      console.error(error);
      var status = document.getElementById('card-status');
      if (status && !document.querySelector('.core-error')) {
        status.textContent = 'O jogo não arrancou. Recarrega a página. / The game did not start. Reload the page.';
      }
    });
})();
