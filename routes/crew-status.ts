import { Router } from 'express';
import { crewMembership } from '../lib/app-context/session';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import type { RouteDeps } from '../lib/types';
import type { Params } from '../lib/types/app-context';
import type { crewStatusSchema } from '../lib/schemas/crew-activity';
import type { crewIdParams } from '../lib/schemas/params';

/**
 * Crew member status (M5: last-synced "on my way / ETA to [meeting point]").
 *
 * CARDINAL RULE: this is offline-DEGRADED-SYNCS, NOT live GPS streaming. A row
 * is a snapshot the member set (often offline) that delivers on the next signal
 * blip; the UI renders `updated_at` as honest staleness ("as of N ago") and
 * NEVER implies real-time. Clients capture the status offline; the offline queue
 * collapses toggles on a deterministic clientId and replays the latest on
 * reconnect (PUT is idempotent — one row per crew member, upsert-replaced).
 *
 * A new crew sub-resource cloning routes/crew-polls.ts / routes/crew-packing.ts:
 * userAuth + getMember gate + rate limit + emitter.toCrew(id, event). Mounted by
 * routes/crews.ts. Two endpoints:
 *   PUT  /:crewId/status  — upsert MY own status (the member can only set their own)
 *   GET  /:crewId/status  — list the crew's statuses (honest staleness rendered client-side)
 */
export default function createCrewStatusRoutes(deps: RouteDeps) {
  const {
    log,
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
    emitter,
  } = deps;
  const crewMember = crewMembership(deps);

  const router = Router({ mergeParams: true });

  // ── GET /:crewId/status — list crew member statuses ────────────
  router.get(
    '/:crewId/status',
    userAuth,
    rateLimit(120, 'crew-status-list'),
    validateParams(schemas.crewIdParams),
    crewMember,
    async (req: Request, res: Response) => {
      try {
        const params = req.validatedParams as z.infer<typeof crewIdParams>;
        const crewId = sanitizeIdentifier(params.crewId);
        const statuses = await stores.crewStatus.listByCrew(crewId, req.user.userId);
        return sendSuccess(res, { statuses });
      } catch (err) {
        log.error('get crew status error', {
          error: (err as Error).message,
          crewId: (req.validatedParams as Params | undefined)?.crewId,
        });
        return sendError(res, 500, 'Failed to list crew status', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── PUT /:crewId/status — upsert MY OWN status ─────────────────
  // The member can only set their own status (keyed on req.user.userId), so no
  // ownership check beyond crew membership. Idempotent: re-running with the same
  // body lands the same row (offline replay-safe).
  router.put(
    '/:crewId/status',
    userAuth,
    rateLimit(60, 'crew-status-update'),
    validateParams(schemas.crewIdParams),
    validate(schemas.crewStatus),
    crewMember,
    async (req: Request, res: Response) => {
      try {
        const params = req.validatedParams as z.infer<typeof crewIdParams>;
        const body = req.validatedBody as z.infer<typeof crewStatusSchema>;
        const crewId = sanitizeIdentifier(params.crewId);
        const userId = req.user.userId;
        const { status, targetMeetingPointId, etaMinutes, note, position, capturedAt } = body;

        // The column has no FK (a point deactivated later may dangle), but a new
        // reference must name a point that belongs to THIS crew. Inactive points
        // pass so an offline replay of a since-deactivated target still lands. Known limit: a point hard-deleted
        // with its creator, or whose queued create failed, now 404s a replay.
        if (targetMeetingPointId) {
          const point = await stores.crews.meetingPoints.getById(targetMeetingPointId);
          if (!point || point.crew_id !== crewId) {
            return sendError(res, 404, 'Meeting point not found', ErrorCodes.NOT_FOUND);
          }
        }
        // 055: optional offline presence breadcrumb. NOT live GPS — a last-known
        // coord the member captured (often offline) that syncs on the next blip.
        // When a position arrives without an offline-stamped capturedAt, default
        // location_captured_at to now() so the UI always has an honest "as of"
        // timestamp. A status-only update (no position) leaves the prior
        // breadcrumb untouched (the store COALESCEs it).
        const row = await stores.crewStatus.upsert({
          crewId,
          userId,
          status: status ?? null,
          targetMeetingPointId: targetMeetingPointId ?? null,
          etaMinutes: etaMinutes ?? null,
          note: note ?? null,
          capturedAt: capturedAt ?? null,
          latitude: position ? position.lat : null,
          longitude: position ? position.lng : null,
          locationCapturedAt: position ? (position.capturedAt ?? new Date().toISOString()) : null,
        });

        // Broadcast to the crew room so any open client patches in place. The
        // payload IS the upserted row (snake_case) so the client can render it
        // with honest staleness from `updated_at`.
        // A status can carry a position, so members this user blocked do not get it.
        emitter.toCrew(crewId, 'crew:status-updated', { crewId, status: row }, await stores.moderation.blockedIds(userId));
        return sendSuccess(res, { status: row });
      } catch (err) {
        log.error('update crew status error', { error: (err as Error).message });
        return sendError(res, 500, 'Failed to update crew status', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  return router;
}
