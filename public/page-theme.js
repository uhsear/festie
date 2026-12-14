// Applies the theme the visitor chose in the app to the server-rendered pages (legal, offline,
// invite, festival), which otherwise follow only the system colour scheme. Reads the zustand-persist
// entry of @festie/shared uiStore (THEME_STORAGE_KEY), as packages/web/public/theme-init.js does.
// An external file: the CSP has no 'unsafe-inline' for scripts. When the visitor follows the system
// or nothing is stored, it does nothing and the prefers-color-scheme rules apply.
try {
  var t = JSON.parse(localStorage.getItem('festie-ui-theme-v1') || 'null');
  var s = t && t.state;
  if (s && s.followSystemTheme === false && (s.theme === 'stage' || s.theme === 'daylight')) {
    document.documentElement.dataset.theme = s.theme;
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', s.theme === 'daylight' ? '#f4f4f7' : '#0a0a0a');
  }
} catch (e) {
  /* storage unavailable or malformed: keep the system scheme */
}
