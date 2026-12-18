// Warms the web app for a visitor on the public festival page. Once the page has loaded and gone
// idle, it preloads the app's first-paint scripts (data-warm on this tag, space separated), so the
// "Plan your days in Festie" tap opens the app with them cached. rel=prefetch is not used: the app
// does not reuse a prefetched module. A visitor who asked to save data, or is on a 2G link, gets nothing.
(function () {
  var connection = navigator.connection;
  if (connection && (connection.saveData || connection.effectiveType === 'slow-2g' || connection.effectiveType === '2g')) return;
  var script = document.currentScript;
  var hrefs = ((script && script.getAttribute('data-warm')) || '').split(' ').filter(function (href) {
    // Same-origin script paths only, whatever the attribute holds.
    return /^\/(?!\/)[\w.\/-]+\.js$/.test(href);
  });
  if (!hrefs.length) return;

  function preload() {
    hrefs.forEach(function (href) {
      var link = document.createElement('link');
      link.rel = 'modulepreload';
      // Anonymous, to match the crossorigin script tags of the app shell; otherwise the cache entry is not reused.
      link.crossOrigin = '';
      link.href = href;
      document.head.appendChild(link);
    });
  }

  function whenIdle() {
    setTimeout(function () {
      if (window.requestIdleCallback) window.requestIdleCallback(preload);
      else preload();
    }, 500);
  }

  if (document.readyState === 'complete') whenIdle();
  else window.addEventListener('load', whenIdle);
})();
