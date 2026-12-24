// Apply the persisted theme before first paint (no flash). Reads the zustand-persist
// entry of @festie/shared uiStore (THEME_STORAGE_KEY). An external file, not inline:
// the CSP has no 'unsafe-inline' and only hashes inline scripts under the root public/.

// The boot page waits this long before it shows, so a fast start does not flash it (index.html).
if (performance.now() < 300) document.documentElement.style.setProperty('--boot-wait', 300 - performance.now() + 'ms');
try {
  var t = JSON.parse(localStorage.getItem('festie-ui-theme-v1') || 'null');
  var s = t && t.state;
  var daylight = !s || s.followSystemTheme === true
    ? window.matchMedia('(prefers-color-scheme: light)').matches
    : s.theme === 'daylight';
  if (daylight) {
    document.documentElement.dataset.theme = 'daylight';
    document.documentElement.style.colorScheme = 'light';
  }
  // iOS standalone reads this meta at first paint; white status text needs the dark Stage ground.
  var bar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (bar) bar.setAttribute('content', daylight ? 'default' : 'black-translucent');
  // Both media-scoped metas follow the chosen theme, not the OS scheme.
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', daylight ? '#f4f4f7' : '#0a0a0a');
} catch (e) {
  /* storage unavailable or malformed: keep the default stage theme */
}
