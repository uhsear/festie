// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { Router } from 'express';
import { crewMembership } from '../lib/app-context/session';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import type { RouteDeps } from '../lib/types';
import type { checkinStartSchema, crewIdParams } from '../lib/schemas';
import { clearCheckin, getCheckin, startCheckin } from '../lib/checkin.js';
import { logCrewActivity } from '../lib/db/stores/activity.js';
import { coarsePosition } from '../lib/sos-raise.js';
import { crewNameOf } from '../lib/helpers/crew-name';

/**
 * Crew check-in timers. A member starts a timer before walking somewhere alone;
 * if they do not tap "I'm OK" in time, the scheduler in lib/checkin.ts raises a
 * normal SOS for them. Like SOS, these are online-only HTTP calls.
 *
 *   POST /:crewId/checkin       — start (or restart) the caller's timer
 *   POST /:crewId/checkin/done  — "I'm OK": cancel the caller's timer
 *   GET  /:crewId/checkin       — the caller's active timer, or null
 */
export default function createCrewCheckinRoutes(deps: RouteDeps) {
  const {
    log,
    config,
    userAuth,
    sanitizeIdentifier,
    sendSuccess,
    sendError,
    ErrorCodes,
    rateLimit,
    schemas,
    validate,
    validateParams,
    redis,
  } = deps;
  const crewMember = crewMembership(deps);

  const router = Router({ mergeParams: true });
  const UNAVAILABLE = 'Check-in timers are not available right now.';

  router.post(
    '/:crewId/checkin',
    userAuth,
    rateLimit(20, 'crew-checkin'),
    validateParams(schemas.crewIdParams),
    validate(schemas.checkinStart),
    crewMember,
    async (req: Request, res: Response) => {
      try {
        if (config?.SOS_ENABLED === false || !redis) {
          return sendError(res, 503, UNAVAILABLE, ErrorCodes.SERVICE_UNAVAILABLE);
        }
        const params = req.validatedParams as z.infer<typeof crewIdParams>;
        const body = req.validatedBody as z.infer<typeof checkinStartSchema>;
        const crewId = sanitizeIdentifier(params.crewId);
        const userId = req.user.userId;
        const username = crewNameOf(req.user, 'A crew member');


        const position = body.position ? coarsePosition(body.position) : undefined;

        const started = await startCheckin(redis, { crewId, userId, username, minutes: body.minutes, position });
        if (!started) return sendError(res, 503, UNAVAILABLE, ErrorCodes.SERVICE_UNAVAILABLE);

        await logCrewActivity(deps, { crewId, userId, type: 'checkin-started', detail: `${body.minutes} min` });
        return sendSuccess(res, { dueAt: new Date(started.dueAt).toISOString(), minutes: body.minutes });
      } catch (err) {
        log.error('checkin start failed', {
          error: (err as Error).message,
          crewId: (req.validatedParams as any)?.crewId,
        });
        return sendError(res, 500, 'Failed to start the check-in timer', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  router.post(
    '/:crewId/checkin/done',
    userAuth,
    rateLimit(20, 'crew-checkin'),
    validateParams(schemas.crewIdParams),
    crewMember,
    async (req: Request, res: Response) => {
      try {
        // No SOS_ENABLED gate: cancelling a running timer must always work, or
        // flipping the flag off would strand timers that still fire.
        const params = req.validatedParams as z.infer<typeof crewIdParams>;
        const crewId = sanitizeIdentifier(params.crewId);
        const userId = req.user.userId;


        const cleared = await clearCheckin(redis, crewId, userId);
        if (cleared) await logCrewActivity(deps, { crewId, userId, type: 'checkin-done', detail: null });
        return sendSuccess(res, { cleared });
      } catch (err) {
        log.error('checkin done failed', {
          error: (err as Error).message,
          crewId: (req.validatedParams as any)?.crewId,
        });
        return sendError(res, 500, 'Failed to stop the check-in timer', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  router.get(
    '/:crewId/checkin',
    userAuth,
    rateLimit(60, 'crew-checkin-read'),
    validateParams(schemas.crewIdParams),
    crewMember,
    async (req: Request, res: Response) => {
      try {
        res.setHeader('Cache-Control', 'no-store');
        if (config?.SOS_ENABLED === false) {
          return sendError(res, 503, UNAVAILABLE, ErrorCodes.SERVICE_UNAVAILABLE);
        }
        const params = req.validatedParams as z.infer<typeof crewIdParams>;
        const crewId = sanitizeIdentifier(params.crewId);
        const userId = req.user.userId;


        const timer = await getCheckin(redis, crewId, userId);
        return sendSuccess(res, {
          checkin: timer ? { dueAt: new Date(timer.dueAt).toISOString(), minutes: timer.minutes } : null,
        });
      } catch (err) {
        log.error('checkin read failed', {
          error: (err as Error).message,
          crewId: (req.validatedParams as any)?.crewId,
        });
        return sendError(res, 500, 'Failed to load the check-in timer', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  return router;
}
