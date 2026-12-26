// Recovery for a boot that never reaches React (#485: a failed or throwing bundle left
// "Loading Festie…" on screen for hours). Swaps the static boot shell for a message, a
// Reload button and a status link. An external file, not inline: the CSP forbids inline
// scripts and inline handlers (script-src-attr 'none').
(function () {
  var TIMEOUT_MS = 20000;
  var STATUS_URL = 'https://uhsear.github.io/upptime/';
  var failed = false;

  function show(slow) {
    var shell = document.querySelector('.boot-shell');
    // React replaces the shell when it mounts, so no shell means the app booted.
    // A start that is only slow can still fail, so a failure also replaces that message.
    if (failed || !shell) return;
    failed = slow !== true;
    var flag = shell.querySelector('.boot-flag');
    if (failed && flag) {
      // Without the animation the tall picture shows its first drawing, which is the still mark.
      flag.classList.add('still');
      flag.querySelector('svg').removeAttribute('class');
    }
    shell.setAttribute('role', 'alert');
    // The flag keeps its place in the page, so its animation does not start again.
    Array.from(shell.childNodes).forEach(function (node) {
      if (node !== flag) node.remove();
    });

    var heading = document.createElement('h1');
    heading.textContent = slow === true ? 'Still loading…' : 'Festie didn’t finish loading';
    var hint = document.createElement('p');
    hint.textContent = slow === true
      ? 'This is taking a while. Reload if it doesn’t clear, or check the status page.'
      : 'Check your connection and reload. If it keeps happening, check the status page.';
    var reload = document.createElement('button');
    reload.type = 'button';
    reload.textContent = 'Reload';
    reload.addEventListener('click', function () {
      window.location.reload();
    });
    var status = document.createElement('a');
    status.href = STATUS_URL;
    status.rel = 'noopener noreferrer';
    status.textContent = 'Status page';
    shell.append(heading, hint, reload, status);
  }

  // Capture phase also sees a failed module script (a resource error does not bubble).
  window.addEventListener(
    'error',
    function (event) {
      var target = event.target;
      if (target === window) {
        // Ignore scripts from other origins (browser extensions): they are not the app failing.
        if (event.filename && event.filename.indexOf(window.location.origin) !== 0) return;
      } else if (!(target instanceof HTMLScriptElement) || target.src.indexOf(window.location.origin) !== 0) {
        // A blocked font, stylesheet or image is not a failed boot.
        return;
      }
      show();
    },
    true,
  );
  window.addEventListener('unhandledrejection', function () {
    show();
  });
  window.setTimeout(function () {
    show(true);
  }, TIMEOUT_MS);
})();

// The flag on the boot page moves in a light breeze. All drawings go into one tall picture and CSS steps
// through it on the compositor (index.html), so the flag keeps moving while the bundle blocks the main thread.
// The first 10 drawings grow from the still logo, so nothing jumps when this script runs. The other 24 are one
// wave and repeat. The wave is a copy of packages/shared/src/brand/festieFlagWave.ts, because this
// script runs before the bundle. Change both together: boot-guard.test.tsx compares them.
(function () {
  var svg = document.querySelector('.boot-flag svg');
  if (!svg || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var GROW = 10;
  var WAVE = 24;
  var from = [0, 0];
  var points = [];

  // How far the wave carries a point: its cosine and its sine part. The pole stands still.
  function sway(x, y) {
    var u = (x - 144.5 - (460.5 - y) * 0.13) / 292;
    var a = u > 0 ? (46 * u * u) / (u + 0.35) : 0;
    return [a * Math.sin(u * 5.4), -a * Math.cos(u * 5.4)];
  }
  // A curve handle turns with the cloth at its own end point, so corners stay corners.
  function add(pre, x, y, end) {
    var a = sway(end[0], end[1]);
    var b = sway(end[0] + (x - end[0]) * 0.02, end[1] + (y - end[1]) * 0.02);
    points.push([pre + x + ' ', y, a[0] + (b[0] - a[0]) * 50, a[1] + (b[1] - a[1]) * 50]);
  }

  var path = svg.firstElementChild;
  path.getAttribute('d').replace(/([MLC])([^MLCZ]*)/g, function (_, letter, args) {
    var n = args.split(' ').map(Number);
    var end = n.slice(-2);
    if (letter === 'C') {
      add('C', n[0], n[1], from);
      add(' ', n[2], n[3], end);
    }
    add(letter === 'C' ? ' ' : letter, end[0], end[1], end);
    from = end;
  });

  var d = '';
  for (var i = 0; i < GROW + WAVE; i++) {
    var g = Math.min(1, i / GROW);
    var amount = 0.5 * g * g * (3 - 2 * g);
    var phase = i < GROW ? i * 0.264 : 2.64 + ((i - GROW) / WAVE) * 2 * Math.PI;
    var c = Math.cos(phase) * amount;
    var s = Math.sin(phase) * amount;
    points.forEach(function (p) {
      d += p[0] + Math.round((p[1] + p[2] * c + p[3] * s + i * 512) * 10) / 10;
    });
    d += 'Z';
  }
  path.setAttribute('d', d);
  svg.setAttribute('viewBox', '0 0 512 ' + 512 * (GROW + WAVE));
  svg.setAttribute('height', 64 * (GROW + WAVE));
  svg.setAttribute('class', 'waving');
})();
