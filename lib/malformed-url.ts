import fs from 'fs';
import path from 'path';

/** The SPA shell: the React build when it exists, else the legacy public/index.html. */
export function resolveSpaIndex(config: { WEB_DIST?: string; PUBLIC_DIR: string }): string {
  // config.WEB_DIST is the prod source; the fallback keeps partial/test configs from throwing on path.join(undefined).
  const webDist = config.WEB_DIST || path.join(config.PUBLIC_DIR, '..', 'packages', 'web', 'dist');
  const reactIndex = path.join(webDist, 'index.html');
  return fs.existsSync(reactIndex) ? reactIndex : path.join(config.PUBLIC_DIR, 'index.html');
}

/**
 * Express decodes route params while matching, so a malformed escape (`/join/%E0%A4%A`) throws a
 * URIError (status 400) before any handler runs. For a browser page navigation, answer with the SPA
 * shell (which renders its not-found page) instead of the JSON error. API paths and non-HTML clients
 * keep JSON. Returns true when it sent the response.
 */
export function serveSpaForMalformedUrl(
  error: any,
  req: { path: string; accepts: (types: string[]) => string | false },
  res: any,
  spaIndex: string,
): boolean {
  if (error?.status !== 400 || !(error instanceof URIError)) return false;
  if (res.headersSent) return false;
  if (req.path.startsWith('/api/') || req.path === '/api') return false;
  if (req.accepts(['json', 'html']) !== 'html') return false;
  res.status(404).setHeader('Cache-Control', 'no-store');
  res.sendFile(spaIndex, (err: Error | null) => {
    if (err && !res.headersSent) res.type('text/plain').send('Not found');
  });
  return true;
}
