// Admin and organizer chunks stay out of the install-time precache: they need the API, so offline they have nothing to show.
// They reach the cache on first online use through the assets-cache rule in @festie/shared/pwa/runtimeCaching.
// A name match is not enough. Rolldown also puts shared code into chunks that carry an admin name, and a kept chunk that
// imports one statically would fail to load offline, so a candidate that a kept chunk imports stays precached.

// Admin* route chunks, the admin-* and adminQueries/adminStyles/festivalAdmin/adminFestivalTools shared chunks, and the
// festival editor chunks that only those load (FestivalEditForm, FestivalMapEditor, LineupImport, SetTimeReleasePanel).
// The organizer route (manage) and the FestivalArtists and SelectionBar chunks it shares with admin are left out too.
export const ADMIN_CHUNK = /^assets\/(?:[Aa]dmin\w*|festivalAdmin|FestivalEditForm|FestivalMapEditor|[Ll]ineupImport\w*|SetTimeReleasePanel|setArtists|manage|FestivalArtists|SelectionBar)-[\w-]+\.js$/;

const STATIC_IMPORT = /(?:from|import)\s*["']\.\/([\w.-]+\.js)["']/g;

interface Entry {
  url: string;
}

/** URLs to leave out of the precache. `readText` returns a chunk's source, or undefined when the file is missing. */
export function adminOnlyUrls(entries: readonly Entry[], readText: (url: string) => string | undefined): Set<string> {
  const dropped = new Set(entries.map((e) => e.url).filter((url) => ADMIN_CHUNK.test(url)));
  const queue = entries.map((e) => e.url).filter((url) => url.endsWith('.js') && !dropped.has(url));
  for (let url = queue.pop(); url !== undefined; url = queue.pop()) {
    const source = readText(url);
    if (source === undefined) continue;
    for (const [, name] of source.matchAll(STATIC_IMPORT)) {
      const imported = `assets/${name}`;
      if (dropped.delete(imported)) queue.push(imported);
    }
  }
  return dropped;
}
