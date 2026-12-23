// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Read-only enforcement for archived festivals (festivals.archived_at, lib/festival-archive.ts).
 *
 * One middleware, mounted once on /api/v1 before every router. A write (anything but GET, HEAD, OPTIONS) that
 * targets an archived festival answers 409 FESTIVAL_ARCHIVED, whichever router would have served it. The festival
 * is found from the path (a festival, crew, profile or set id) or from the body (a crew create or a profile join,
 * which carry a festival id; a crew join, which carries an invite code). A crew reform is checked by its target
 * festival, because it only reads the source crew. A platform admin passes, so an admin can still edit and unarchive.
 *
 * To cover a new festival-scoped write route, make sure its path or body is matched in `lookupFor`.
 * Live location over Socket.IO is ephemeral, not stored, and is not covered.
 */

import { sanitizeIdentifier } from './helpers/sanitize';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const ARCHIVED = 'f.archived_at IS NOT NULL AND f.deleted_at IS NULL';
const BY_FESTIVAL = `SELECT f.id FROM festivals f WHERE f.id = $1 AND ${ARCHIVED}`;
const BY_CREW = `SELECT f.id FROM crews c JOIN festivals f ON f.id = c.festival_id WHERE c.id = $1 AND ${ARCHIVED}`;
const BY_INVITE = `SELECT f.id FROM crews c JOIN festivals f ON f.id = c.festival_id WHERE c.invite_code = $1 AND ${ARCHIVED}`;
const BY_PROFILE = `SELECT f.id FROM festival_profiles p JOIN festivals f ON f.id = p.festival_id WHERE p.id = $1 AND ${ARCHIVED}`;
const BY_SET = `SELECT f.id FROM festival_sets s JOIN festivals f ON f.id = s.festival_id WHERE s.id = $1 AND ${ARCHIVED}`;

type Lookup = { sql: string; param: string };

const text = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : null);

// Express matches routes case-insensitively and decodes params with decodeURIComponent, so the guard must too,
// or `/Crews/%63rew-1/polls` reaches the real handler while the guard sees no festival. A bad escape is a 400 from the route.
const decoded = (raw: string | undefined): string | null => {
  if (raw === undefined) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
};

/** The query that tells whether the request's festival is archived, or null when the request names no festival. */
export function lookupFor(method: string, path: string, body: any): Lookup | null {
  const make = (sql: string, raw: unknown): Lookup | null => {
    const param = text(raw);
    return param ? { sql, param } : null;
  };
  const makeFromPath = (sql: string, raw: string | undefined): Lookup | null => make(sql, decoded(raw));
  let match = /^\/(?:(?:manage|admin)\/)?festivals\/([^/]+)(?:\/|$)/i.exec(path);
  if (match) return makeFromPath(BY_FESTIVAL, match[1]);
  match = /^\/crews(?:\/([^/]+))?(?:\/|$)/i.exec(path);
  if (match) {
    if (!match[1]) return method === 'POST' ? make(BY_FESTIVAL, body?.festivalId) : null;
    const segment = decoded(match[1]);
    if (segment?.toLowerCase() === 'join') return make(BY_INVITE, typeof body?.inviteCode === 'string' ? body.inviteCode.toUpperCase().trim() : null);
    // Normalized the way the route does it, so both see the same festival. Without a usable target, check the source crew.
    const target = method === 'POST' && /^\/crews\/[^/]+\/reform\/?$/i.test(path) ? sanitizeIdentifier(body?.targetFestivalId, 100) : null;
    return target ? make(BY_FESTIVAL, target) : make(BY_CREW, segment);
  }
  match = /^\/profiles(?:\/([^/]+))?\/?$/i.exec(path);
  if (match) return match[1] ? makeFromPath(BY_PROFILE, match[1]) : make(BY_FESTIVAL, body?.festivalId);
  match = /^\/ratings\/([^/]+)(?:\/|$)/i.exec(path);
  if (match) return makeFromPath(BY_SET, match[1]);
  match = /^\/calendar-sync\/([^/]+)\/?$/i.exec(path);
  if (match) return makeFromPath(BY_FESTIVAL, match[1]);
  return null;
}

export function createArchivedGuard({ stores, resolveUserRequestSession, log, sendError, ErrorCodes }: any) {
  return async (req: any, res: any, next: any) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const lookup = lookupFor(req.method, req.path, req.body);
    if (!lookup) return next();
    try {
      // No session: skip, so the route answers 401 and an anonymous caller cannot probe archived status.
      const resolved = await resolveUserRequestSession(req);
      if (!resolved) return next();
      const { rows } = await stores.pool.query(lookup.sql, [lookup.param]);
      if (rows.length === 0) return next();
      if (await stores.roles.hasRole(resolved.session.userId, 'admin')) return next();
      return sendError(res, 409, 'This festival is archived and read-only.', ErrorCodes.FESTIVAL_ARCHIVED, { festivalId: rows[0].id });
    } catch (err: any) {
      log.error('archived guard failed', { error: err.message, path: req.path });
      return sendError(res, 500, 'Failed to check the festival. Try again.', ErrorCodes.INTERNAL_ERROR);
    }
  };
}
