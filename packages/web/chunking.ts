// Chunking and service-worker lists that vite.config.ts uses. They live apart from the config so a test can import them.

// planSnapshot, planImport, email and sharing build zod schemas at load, which is a side effect rolldown cannot drop.
// This list keeps them out of the festie-shared group, so zod follows them into the lazy chunks that import them, not onto first paint.
export const LAZY_ONLY_SHARED = /[\\/]shared[\\/]src[\\/](utils[\\/](lineup(Import|Paste)|lockscreen(Model|Poster)|scheduleImage|crewWrapPoster|festivalAdmin|adminFestivalTools|planSnapshot|planImport|email|admin|auditActions|analyticsNormalize|pickInsight)|hooks[\\/]useAdminUserList|services[\\/](lineupImport|adminArtists|sharing|admin)|constants[\\/](manageTeamCopy|discordCopy))\.ts$/;

// Every shared module except zodJitless is free of import-time side effects that the app needs when nothing else imports it.
// Treeshake uses this list, so a module whose exports the first-paint graph never uses leaves that graph and loads with the lazy route
// that uses it. zodJitless is the one module imported only for its effect. The offline create reconcilers register when crewStore
// and festivalDataStore evaluate; a store that is not loaded has no optimistic rows to reconcile.
export const SHARED_SIDE_EFFECT_FREE = /[\\/]shared[\\/]src[\\/](?!zodJitless\.ts$)/;

// Navigations the service worker must leave to the network. Exported so a test can pin it.
export const NAVIGATE_FALLBACK_DENYLIST = [
  /^\/privacy/,
  /^\/delete-account/,
  /^\/support/,
  /^\/terms/,
  /^\/dmca/,
  /^\/security-whitepaper/,
  /\.html$/,
  /^\/third-party-notices\.txt$/,
  /^\/api/,
  /^\/\.well-known/,
  // Server-owned flows: password reset and crew-join links must hit the
  // network so the server can validate tokens / redirect correctly.
  // Without these the installed PWA intercepts them and serves index.html,
  // which means the token never reaches the server and the flow breaks.
  /^\/reset(\/|-password)/,
  /^\/join\//,
  // Server-rendered share pages and calendar feeds (/s/<token>, /s/u/<username>, /f/<slug>, /cal/<token>.ics).
  /^\/s\//,
  /^\/f\//,
  /^\/cal\//,
  // Discord bot links. /discord/signin becomes a server-side redirect (P-14); /discord/link stays on the server's SPA catch-all.
  // Either way the SW sends both to the network instead of serving the cached shell.
  /^\/discord\//,
  // Files the server owns: crawlers, user uploads and Prometheus scrapes must not get the SPA shell.
  /^\/robots\.txt$/,
  /^\/sitemap\.xml$/,
  /^\/uploads\//,
  /^\/metrics/,
];
