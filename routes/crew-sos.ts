// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { Router } from 'express';
import { crewMembership } from '../lib/app-context/session';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import type { RouteDeps } from '../lib/types';
import type { crewIdParams, sosClearSchema, sosLocationSchema, sosRaiseSchema, sosSeenSchema } from '../lib/schemas';
import {
  SOS_RAISE_LIMIT,
  SOS_RAISE_MIN_GAP,
  clearSosActive,
  listActiveSos,
  isSosActive,
  markSosSeen,
  updateSosPosition,
  listSosSeen,
  clearSosSeen,
} from '../lib/rate-limiting.js';
import { sanitizeString } from '../lib/helpers/sanitize.js';
import { coarse, createSosRaiser } from '../lib/sos-raise.js';

/**
 * Crew SOS (Live Location + SOS, safety-critical path).
 *
 * DESIGN DEVIATION (justified): SOS raise/clear are HTTP POSTs, NOT socket
 * events. A safety feature must not be a fire-and-forget emit — it must be
 * reliable, validated, offline-detectable, and produce the durable side-effects
 * transactionally: one crew_activity row + a crew-wide socket broadcast + a
 * best-effort push fan-out. The socket only carries the resulting
 * `sos:raised` / `sos:cleared` broadcasts (clients never emit these).
 *
 * Ephemerality exception: live GPS is never persisted, but an SOS MAY attach a
 * single coarse coordinate (≈4 decimals, ~11m) to the activity row + push so the
 * crew can actually find the person. This is the only location datum that becomes
 * durable; it is opt-in (the user pressed SOS), capped, and crew-scoped.
 * A check-in timer (routes/crew-checkin.ts) also keeps one coarse position in
 * Redis until the timer ends plus one hour, so a missed timer can raise an SOS.
 *
 * Five endpoints, mounted by routes/crews.ts alongside status/meeting-point:
 *   POST /:crewId/sos        — raise an SOS (side effects in lib/sos-raise.ts)
 *   POST /:crewId/sos/location — add the raiser's late fix to their active SOS; broadcasts `sos:location`, no second push
 *   POST /:crewId/sos/clear  — clear one raiser's SOS ("I'm safe" or any crew member)
 *   POST /:crewId/sos/seen   — ack that the caller saw a raiser's SOS; broadcasts `sos:seen`
 *   GET  /:crewId/sos        — the active SOS entries with `seenBy`, for clients that join late
 */
export default function createCrewSosRoutes(deps: RouteDeps) {
  const {
    log,
    config,
    userAuth,
    sanitizeIdentifier,
    sendSuccess,
    sendError,
    ErrorCodes,
    rateLimit,
    stores,
    schemas,
    validate,
    validateParams,
    redis,
    emitter,
  } = deps;
  const crewMember = crewMembership(deps);

  const router = Router({ mergeParams: true });
  const sosRaiser = createSosRaiser(deps);

  // Members the raiser blocked never learn about the SOS (owner decision 3). A failed
  // lookup returns [] so the rest of the crew still gets every clear and ack.
  async function raiserBlockedIds(crewId: string, raiserId: string): Promise<string[]> {
    try {
      return (await stores.moderation?.blockedIds(raiserId)) ?? [];
    } catch (err: any) {
      log.warn('sos block lookup failed, sending to the whole crew', { error: err?.message, crewId });
      return [];
    }
  }

  // ── POST /:crewId/sos — raise an SOS ─────────────────────────────
  router.post(
    '/:crewId/sos',
    userAuth,
    rateLimit(10, 'crew-sos-raise'),
    validateParams(schemas.crewIdParams),
    validate(schemas.sosRaise),
    crewMember,
    async (req: Request, res: Response) => {
      try {
        if (config?.SOS_ENABLED === false) {
          return sendError(res, 503, 'SOS is currently unavailable', ErrorCodes.SERVICE_UNAVAILABLE);
        }
        const params = req.validatedParams as z.infer<typeof crewIdParams>;
        const body = req.validatedBody as z.infer<typeof sosRaiseSchema>;
        const crewId = sanitizeIdentifier(params.crewId);
        const userId = req.user.userId;
        const username = req.user.username || 'A crew member';


        // Precise per-user-per-crew throttle (1 per 120s), reset when the SOS is
        // cleared. Defense-in-depth on top of the coarse Redis-backed rateLimit()
        // middleware above.
        // The bucket is per PM2 worker, so a clear handled by another worker
        // cannot reset it; Redis is the cluster-wide source of truth.
        if ((await isSosActive(redis, crewId, userId)) === false) {
          SOS_RAISE_LIMIT.release(`${crewId}:${userId}`);
        }
        const gap = SOS_RAISE_MIN_GAP.consume(userId);
        const limit = gap.allowed ? SOS_RAISE_LIMIT.consume(`${crewId}:${userId}`) : gap;
        if (!limit.allowed) {
          const waitSeconds = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000));
          res.setHeader('Retry-After', String(waitSeconds));
          return sendError(
            res,
            429,
            `You just sent an SOS. Wait ${waitSeconds} seconds before sending another.`,
            ErrorCodes.RATE_LIMITED,
          );
        }

        // L1: run the SOS message through sanitizeString (NFC + strip control/
        // bidi/zero-width chars + cap) — matching every other crew free-text
        // field — before it reaches crew_activity.detail, the socket payload, and
        // the push body. Prevents RTL-override / zero-width spoofing on a
        // safety-critical surface.
        const message = sanitizeString(body.message, 280) || undefined;
        const position = body.position
          ? {
              lat: coarse(body.position.lat),
              lng: coarse(body.position.lng),
              accuracy: body.position.accuracy,
              capturedAt: body.position.capturedAt,
            }
          : undefined;

        const { activityId, raisedAt } = await sosRaiser.raise({ crewId, userId, username, message, position });
        return sendSuccess(res, { code: 'OK', activityId: activityId || null, raisedAt });
      } catch (err) {
        log.error('sos raise failed', { error: (err as Error).message, crewId: (req.validatedParams as any)?.crewId });
        return sendError(res, 500, 'Failed to raise SOS', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── POST /:crewId/sos/location — late fix for the caller's own SOS ──
  // The SOS goes out at once without waiting for GPS; the fix follows here. It only
  // ever updates the caller's own active SOS and sends no second push.
  router.post(
    '/:crewId/sos/location',
    userAuth,
    rateLimit(10, 'crew-sos-location'),
    validateParams(schemas.crewIdParams),
    crewMember,
    validate(schemas.sosLocation),
    async (req: Request, res: Response) => {
      try {
        const params = req.validatedParams as z.infer<typeof crewIdParams>;
        const body = req.validatedBody as z.infer<typeof sosLocationSchema>;
        const crewId = sanitizeIdentifier(params.crewId);
        const userId = req.user.userId;
        const position = {
          lat: coarse(body.position.lat),
          lng: coarse(body.position.lng),
          accuracy: body.position.accuracy,
          capturedAt: body.position.capturedAt,
        };

        // Redis unknown (down) fails open, as clear does: the raiser's own fix still reaches the crew.
        const updated = await updateSosPosition(redis, crewId, userId, position);
        if ('active' in updated && updated.active === false) {
          return sendError(res, 409, 'No active SOS to add a location to', ErrorCodes.ALREADY_EXISTS);
        }

        const blockedIds = await raiserBlockedIds(crewId, userId);
        if (emitter) emitter.toCrew(crewId, 'sos:location', { _v: 1, crewId, userId, position }, blockedIds);
        log.info('crew:sos-location', { crewId, userId });
        return sendSuccess(res, { code: 'OK' });
      } catch (err) {
        log.error('sos location failed', { error: (err as Error).message, crewId: (req.validatedParams as any)?.crewId });
        return sendError(res, 500, 'Failed to add SOS location', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── POST /:crewId/sos/clear — clear an SOS ───────────────────────
  router.post(
    '/:crewId/sos/clear',
    userAuth,
    rateLimit(20, 'crew-sos-clear'),
    validateParams(schemas.crewIdParams),
    validate(schemas.sosClear),
    crewMember,
    async (req: Request, res: Response) => {
      try {
        const params = req.validatedParams as z.infer<typeof crewIdParams>;
        const body = req.validatedBody as z.infer<typeof sosClearSchema>;
        const crewId = sanitizeIdentifier(params.crewId);
        const userId = req.user.userId;
        const username = req.user.username || 'A crew member';
        const raiserId = body.raiserId ?? userId;


        // Clearing someone else's SOS: they must be in this crew, and their
        // username goes on the activity row so the feed shows who cleared it.
        let raiserUsername: string | null = null;
        if (raiserId !== userId) {
          const members = await stores.crews.getMembers(crewId);
          const raiser = members.find((m: any) => m.userId === raiserId);
          if (raiser) {
            raiserUsername = raiser.username || 'A crew member';
          } else {
            // A raiser who left, was kicked or deleted their account keeps the
            // hash field until its TTL; still let the crew dismiss that SOS.
            const stale = (await listActiveSos(redis, crewId, Date.now())).find((e: any) => e.userId === raiserId);
            if (!stale) return sendError(res, 404, 'That person is not in this crew', ErrorCodes.NOT_FOUND);
            raiserUsername = stale.username || 'A crew member';
          }
        }

        // L3: only clear if this raiser's SOS is actually active. This blocks
        // clear-spam (each clear is a DND-adjacent crew-wide broadcast). The
        // check is atomic per raiser (HDEL returns whether the field existed).
        // When Redis is unavailable (`unknown`) we fail-open and proceed — a
        // safety-critical "I'm safe" must never be silently swallowed by a
        // degraded cache.
        // A member the raiser blocked gets the same answer as for no SOS, so the
        // response does not reveal that the raiser has an active one.
        const blockedIds = await raiserBlockedIds(crewId, raiserId);
        if (raiserId !== userId && blockedIds.includes(userId)) {
          return sendError(res, 409, 'No active SOS to clear', ErrorCodes.ALREADY_EXISTS);
        }

        const cleared = await clearSosActive(redis, crewId, raiserId);
        if (cleared.wasActive === false) {
          return sendError(res, 409, 'No active SOS to clear', ErrorCodes.ALREADY_EXISTS);
        }
        await clearSosSeen(redis, crewId, raiserId);
        // Cleared SOS: the raiser may raise again right away (e.g. a false alarm).
        SOS_RAISE_LIMIT.release(`${crewId}:${raiserId}`);

        // user_id = the clearer; detail = the raiser's username when someone
        // else cleared it, null for a self-clear.
        const detail = raiserId === userId ? null : raiserUsername;

        let activityId: string | null = null;
        try {
          activityId = (await stores.activity.log({ crewId, userId, type: 'sos_cleared', detail })) as string;
        } catch (err: any) {
          log.error('sos clear activity log failed', { error: err?.message, crewId, userId });
        }

        const clearedAt = new Date().toISOString();
        if (emitter) {
          emitter.toCrew(crewId, 'sos:cleared', {
            _v: 1,
            crewId,
            userId: raiserId,
            clearedBy: username,
            activityId: activityId || undefined,
            clearedAt,
          }, blockedIds);
        }

        if (activityId) {
          try {
            emitter.crewActivityLogged({
              crewId,
              item: { id: activityId, crewId, userId, type: 'sos_cleared', detail },
              exceptUserIds: blockedIds,
            });
          } catch {
            // As above: the clear is already broadcast; the feed must not fail it.
          }
        }

        log.info('crew:sos-cleared', { crewId, userId, raiserId });
        return sendSuccess(res, { code: 'OK', activityId: activityId || null, clearedAt });
      } catch (err) {
        log.error('sos clear failed', { error: (err as Error).message, crewId: (req.validatedParams as any)?.crewId });
        return sendError(res, 500, 'Failed to clear SOS', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── POST /:crewId/sos/seen — "seen by" ack ───────────────────────
  router.post(
    '/:crewId/sos/seen',
    userAuth,
    rateLimit(60, 'crew-sos-seen'),
    validateParams(schemas.crewIdParams),
    validate(schemas.sosSeen),
    crewMember,
    async (req: Request, res: Response) => {
      try {
        const params = req.validatedParams as z.infer<typeof crewIdParams>;
        const body = req.validatedBody as z.infer<typeof sosSeenSchema>;
        const crewId = sanitizeIdentifier(params.crewId);
        const userId = req.user.userId;
        const username = req.user.username || 'A crew member';
        const { raiserId } = body;


        // The raiser never counts as a viewer of their own SOS.
        if (raiserId === userId) return sendSuccess(res, { seenBy: await listSosSeen(redis, crewId, raiserId) });

        // A member the raiser blocked gets the same 404 as for an inactive SOS.
        const blockedIds = await raiserBlockedIds(crewId, raiserId);
        // `null` = Redis down: carry on so the raiser still hears the ack live.
        if (blockedIds.includes(userId) || (await isSosActive(redis, crewId, raiserId)) === false) {
          return sendError(res, 404, 'That SOS is no longer active.', ErrorCodes.NOT_FOUND);
        }

        const seenBy = (await markSosSeen(redis, crewId, raiserId, { userId, username })) ?? [{ userId, username }];
        if (emitter) emitter.toCrew(crewId, 'sos:seen', { _v: 1, crewId, raiserId, seenBy }, blockedIds);
        return sendSuccess(res, { seenBy });
      } catch (err) {
        log.error('sos seen failed', { error: (err as Error).message, crewId: (req.validatedParams as any)?.crewId });
        return sendError(res, 500, 'Failed to mark SOS seen', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── GET /:crewId/sos — active SOS entries (late-joiner read) ─────
  router.get(
    '/:crewId/sos',
    userAuth,
    rateLimit(60, 'crew-sos-list'),
    validateParams(schemas.crewIdParams),
    crewMember,
    async (req: Request, res: Response) => {
      try {
        // SOS positions must never be cached (browser, proxy or service worker).
        res.setHeader('Cache-Control', 'no-store');
        if (config?.SOS_ENABLED === false) return sendSuccess(res, { sos: [] });
        const params = req.validatedParams as z.infer<typeof crewIdParams>;
        const crewId = sanitizeIdentifier(params.crewId);


        // An SOS from a member who blocked the viewer stays hidden from the viewer (owner decision 3).
        // A failed block lookup shows every SOS, as sos-raise does: a database hiccup must never hide an emergency.
        const blockerLookup = stores.moderation.blockerIds(req.user.userId).catch((err: Error) => {
          log.warn('sos list block lookup failed, showing every SOS', { error: err.message, crewId });
          return [] as string[];
        });
        const [active, blockerIds] = await Promise.all([listActiveSos(redis, crewId, Date.now()), blockerLookup]);
        const hidden = new Set(blockerIds);
        const entries = active.filter((entry: any) => !hidden.has(entry.userId));
        const sos = await Promise.all(
          entries.map(async (entry: any) => ({ ...entry, seenBy: await listSosSeen(redis, crewId, entry.userId) })),
        );
        return sendSuccess(res, { sos });
      } catch (err) {
        log.error('sos list failed', { error: (err as Error).message, crewId: (req.validatedParams as any)?.crewId });
        return sendError(res, 500, 'Failed to load SOS', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  return router;
}
