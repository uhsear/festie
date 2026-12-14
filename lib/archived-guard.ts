// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Read-only enforcement for archived festivals (festivals.archived_at, lib/festival-archive.ts).
 *
 * One middleware, mounted once on /api/v1 before every router. A write (anything but GET, HEAD, OPTIONS) that
 * targets an archived festival answers 409 FESTIVAL_ARCHIVED, whichever router would have served it. The festival
 * is found from the path (a festival, crew, profile or set id) or from the body (a crew create or a profile join,
 * which carry a festival id; a crew join, which carries an invite code). A platform admin passes, so an admin can
 * still edit and unarchive.
 *
 * To cover a new festival-scoped write route, make sure its path or body is matched in `lookupFor`.
 * Live location over Socket.IO is ephemeral, not stored, and is not covered.
 */

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const ARCHIVED = 'f.archived_at IS NOT NULL AND f.deleted_at IS NULL';
const BY_FESTIVAL = `SELECT 1 FROM festivals f WHERE f.id = $1 AND ${ARCHIVED}`;
const BY_CREW = `SELECT 1 FROM crews c JOIN festivals f ON f.id = c.festival_id WHERE c.id = $1 AND ${ARCHIVED}`;
const BY_INVITE = `SELECT 1 FROM crews c JOIN festivals f ON f.id = c.festival_id WHERE c.invite_code = $1 AND ${ARCHIVED}`;
const BY_PROFILE = `SELECT 1 FROM festival_profiles p JOIN festivals f ON f.id = p.festival_id WHERE p.id = $1 AND ${ARCHIVED}`;
const BY_SET = `SELECT 1 FROM festival_sets s JOIN festivals f ON f.id = s.festival_id WHERE s.id = $1 AND ${ARCHIVED}`;

type Lookup = { sql: string; param: string };

const text = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : null);

/** The query that tells whether the request's festival is archived, or null when the request names no festival. */
export function lookupFor(method: string, path: string, body: any): Lookup | null {
  const make = (sql: string, raw: unknown): Lookup | null => {
    const param = text(raw);
    return param ? { sql, param } : null;
  };
  let match = /^\/(?:(?:manage|admin)\/)?festivals\/([^/]+)(?:\/|$)/.exec(path);
  if (match) return make(BY_FESTIVAL, match[1]);
  match = /^\/crews(?:\/([^/]+))?(?:\/|$)/.exec(path);
  if (match) {
    if (!match[1]) return method === 'POST' ? make(BY_FESTIVAL, body?.festivalId) : null;
    if (match[1] === 'join') return make(BY_INVITE, typeof body?.inviteCode === 'string' ? body.inviteCode.toUpperCase().trim() : null);
    return make(BY_CREW, match[1]);
  }
  match = /^\/profiles(?:\/([^/]+))?\/?$/.exec(path);
  if (match) return match[1] ? make(BY_PROFILE, match[1]) : make(BY_FESTIVAL, body?.festivalId);
  match = /^\/ratings\/([^/]+)(?:\/|$)/.exec(path);
  if (match) return make(BY_SET, match[1]);
  match = /^\/calendar-sync\/([^/]+)\/?$/.exec(path);
  if (match) return make(BY_FESTIVAL, match[1]);
  return null;
}

export function createArchivedGuard({ stores, resolveUserRequestSession, log, sendError, ErrorCodes }: any) {
  return async (req: any, res: any, next: any) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const lookup = lookupFor(req.method, req.path, req.body);
    if (!lookup) return next();
    try {
      const { rows } = await stores.pool.query(lookup.sql, [lookup.param]);
      if (rows.length === 0) return next();
      const resolved = await resolveUserRequestSession(req);
      if (resolved && (await stores.roles.hasRole(resolved.session.userId, 'admin'))) return next();
      return sendError(res, 409, 'This festival is archived and read-only.', ErrorCodes.FESTIVAL_ARCHIVED);
    } catch (err: any) {
      log.error('archived guard failed', { error: err.message, path: req.path });
      return sendError(res, 500, 'Failed to check the festival. Try again.', ErrorCodes.INTERNAL_ERROR);
    }
  };
}
