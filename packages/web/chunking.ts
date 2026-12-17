// Chunking and service-worker lists that vite.config.ts uses. They live apart from the config so a test can import them.

// Empty-state art: 5.9 KiB gzip of path data. It leaves festie-shared and lands in the chunk of EmptyState, its only web user.
export const ILLUSTRATION_ART = /[\\/]shared[\\/]src[\\/]illustrations[\\/]svgs\.ts$/;
// planSnapshot, planImport, email and sharing build zod schemas at load, which is a side effect rolldown cannot drop.
// They are declared pure here so zod follows them into the routes that use it, not onto first paint.
export const LAZY_ONLY_SHARED = /[\\/]shared[\\/]src[\\/](utils[\\/](lineup(Import|Paste)|lockscreen(Model|Poster)|scheduleImage|crewWrapPoster|festivalAdmin|adminFestivalTools|planSnapshot|planImport|email)|services[\\/](lineupImport|adminArtists|sharing)|constants[\\/](manageTeamCopy|discordCopy))\.ts$/;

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
  // Discord bot links (/discord/signin, /discord/link): the server owns the redirect, so the SW must not serve the SPA shell first.
  /^\/discord\//,
  // Files the server owns: crawlers, user uploads and Prometheus scrapes must not get the SPA shell.
  /^\/robots\.txt$/,
  /^\/sitemap\.xml$/,
  /^\/uploads\//,
  /^\/metrics/,
];
