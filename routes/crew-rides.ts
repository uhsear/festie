import { Router } from 'express';
import { crewMembership } from '../lib/app-context/session';
import { logCrewActivity } from '../lib/db/stores/activity';
import { crewNameOf } from '../lib/helpers/crew-name';
import { isCreatorOrOwner } from '../lib/helpers/creator-or-owner';
import { MAX_CREW_LIST_ITEMS } from '../lib/helpers/crew-list-cap';
import { randomUUID } from 'crypto';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import type { RouteDeps } from '../lib/types';
import type { Params } from '../lib/types/app-context';
import type { rideCreateSchema, rideUpdateSchema } from '../lib/schemas/crew-activity';
import type { crewIdItemIdParams, crewIdParams } from '../lib/schemas/params';

/** What the activity list calls a ride. */
const rideLabel = (offer: { driver?: string | null; depart_from?: string | null }) =>
  (offer.driver || offer.depart_from || 'Ride').slice(0, 100);

/**
 * Crew carpool / ride board (M2 logistics) — a shared "who's driving" board.
 * A new crew sub-resource cloning routes/crew-packing.ts exactly: userAuth +
 * getMember gate + rate limit + emitter.toCrew(id, event) + activity log.
 */
export default function createCrewRidesRoutes(deps: RouteDeps) {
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
    crewNotify,
  } = deps;
  const crewMember = crewMembership(deps);

  const router = Router({ mergeParams: true });

  // ── GET /:crewId/rides ─────────────────────────────────────────
  router.get(
    '/:crewId/rides',
    userAuth,
    rateLimit(120, 'crew-rides-list'),
    validateParams(schemas.crewIdParams),
    crewMember,
    async (req: Request, res: Response) => {
      try {
        const params = req.validatedParams as z.infer<typeof crewIdParams>;
        const crewId = sanitizeIdentifier(params.crewId);
        const offers = await stores.crewRides.listByCrew(crewId, req.user.userId);
        return sendSuccess(res, { offers });
      } catch (err) {
        log.error('get rides error', {
          error: (err as Error).message,
          crewId: (req.validatedParams as Params | undefined)?.crewId,
        });
        return sendError(res, 500, 'Failed to list ride offers', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── POST /:crewId/rides ────────────────────────────────────────
  router.post(
    '/:crewId/rides',
    userAuth,
    rateLimit(30, 'crew-rides-create'),
    validateParams(schemas.crewIdParams),
    validate(schemas.rideCreate),
    crewMember,
    async (req: Request, res: Response) => {
      try {
        const params = req.validatedParams as z.infer<typeof crewIdParams>;
        const body = req.validatedBody as z.infer<typeof rideCreateSchema>;
        const crewId = sanitizeIdentifier(params.crewId);
        const { driver, seats, departFrom, departAt, note, direction, departTime } = body;
        const userId = req.user.userId;

        const count = await stores.crewRides.countByCrew(crewId);
        if (count >= MAX_CREW_LIST_ITEMS)
          return sendError(res, 409, `Max ${MAX_CREW_LIST_ITEMS} ride offers per crew`, ErrorCodes.CONFLICT);

        const offer = await stores.crewRides.create({
          id: 'ride-' + randomUUID(),
          crewId,
          createdBy: userId,
          driver: driver ?? null,
          seats: seats ?? null,
          departFrom: departFrom ?? null,
          departAt: departAt ?? null,
          note: note ?? null,
          direction: direction ?? null,
          departTime: departTime ?? null,
        });

        emitter.toCrew(crewId, 'crew:ride-created', { crewId, offer });
        await logCrewActivity(deps, {
          crewId,
          userId,
          type: 'ride-created',
          detail: rideLabel(offer),
        });
        return sendSuccess(res, { offer });
      } catch (err) {
        log.error('create ride offer error', { error: (err as Error).message });
        return sendError(res, 500, 'Failed to add ride offer', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── PUT /:crewId/rides/:itemId ─────────────────────────────────
  router.put(
    '/:crewId/rides/:itemId',
    userAuth,
    rateLimit(60, 'crew-rides-update'),
    validateParams(schemas.crewIdItemIdParams),
    validate(schemas.rideUpdate),
    crewMember,
    async (req: Request, res: Response) => {
      try {
        const params = req.validatedParams as z.infer<typeof crewIdItemIdParams>;
        const body = req.validatedBody as z.infer<typeof rideUpdateSchema>;
        const crewId = sanitizeIdentifier(params.crewId);
        const itemId = sanitizeIdentifier(params.itemId);
        const userId = req.user.userId;

        const existing = await stores.crewRides.getById(itemId);
        if (!existing || existing.crew_id !== crewId) {
          return sendError(res, 404, 'Ride offer not found', ErrorCodes.NOT_FOUND);
        }
        if (!isCreatorOrOwner(existing, userId, req.membership.role)) {
          return sendError(
            res,
            403,
            'Only the person who posted this ride or the crew owner can change it.',
            ErrorCodes.FORBIDDEN,
          );
        }
        const riders = existing.passenger_ids?.length ?? 0;
        const { seats } = body;
        if (typeof seats === 'number' && seats < riders) {
          const message =
            riders === 1
              ? '1 person already has a seat. Set at least 1 seat.'
              : `${riders} people already have a seat. Set at least ${riders} seats.`;
          return sendError(res, 409, message, ErrorCodes.CONFLICT);
        }

        const offer = await stores.crewRides.update(itemId, body);
        emitter.toCrew(crewId, 'crew:ride-updated', { crewId, offer });
        return sendSuccess(res, { offer });
      } catch (err) {
        log.error('update ride offer error', { error: (err as Error).message });
        return sendError(res, 500, 'Failed to update ride offer', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── DELETE /:crewId/rides/:itemId ──────────────────────────────
  router.delete(
    '/:crewId/rides/:itemId',
    userAuth,
    rateLimit(30, 'crew-rides-delete'),
    validateParams(schemas.crewIdItemIdParams),
    crewMember,
    async (req: Request, res: Response) => {
      try {
        const params = req.validatedParams as z.infer<typeof crewIdItemIdParams>;
        const crewId = sanitizeIdentifier(params.crewId);
        const itemId = sanitizeIdentifier(params.itemId);
        const userId = req.user.userId;

        const existing = await stores.crewRides.getById(itemId);
        if (!existing || existing.crew_id !== crewId) {
          return sendError(res, 404, 'Ride offer not found', ErrorCodes.NOT_FOUND);
        }
        if (!isCreatorOrOwner(existing, userId, req.membership.role)) {
          return sendError(res, 403, 'Only creator or owner can remove offer', ErrorCodes.FORBIDDEN);
        }

        // Two people can remove the ride at the same moment: only one of them tells the riders.
        const passengers: string[] | null = await stores.crewRides.delete(itemId);
        if (!passengers) {
          return sendError(res, 404, 'Ride offer not found', ErrorCodes.NOT_FOUND);
        }
        emitter.toCrew(crewId, 'crew:ride-deleted', { crewId, itemId });
        // `driver` is usually the driver's own name. A line of someone else would keep it after a block or a purge.
        const detail = rideLabel(userId === existing.created_by ? existing : { depart_from: existing.depart_from });
        await logCrewActivity(deps, { crewId, userId, type: 'ride-removed', detail });
        // Only the riders lose something: neither the driver nor whoever removed the ride gets a message.
        const riders = passengers.filter((id) => id !== userId && id !== existing.created_by);
        if (riders.length > 0) {
          const from = existing.depart_from ? ` (from ${existing.depart_from})` : '';
          void crewNotify?.toUsers({
            crewId,
            userIds: riders,
            actorId: userId,
            text: `${crewNameOf(req.user)} removed the ride you had a seat in${from}.`,
          });
        }
        return sendSuccess(res, { deleted: true });
      } catch (err) {
        log.error('delete ride offer error', { error: (err as Error).message });
        return sendError(res, 500, 'Failed to remove ride offer', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── POST / DELETE /:crewId/rides/:itemId/seat ──────────────────
  // Take or give up a seat. The store locks the offer row, so two people
  // racing for the last seat get one 200 and one 409.
  const seatHandler = (take: boolean) => async (req: Request, res: Response) => {
    try {
      const params = req.validatedParams as z.infer<typeof crewIdItemIdParams>;
      const crewId = sanitizeIdentifier(params.crewId);
      const itemId = sanitizeIdentifier(params.itemId);
      const userId = req.user.userId;

      const existing = await stores.crewRides.getById(itemId);
      if (!existing || existing.crew_id !== crewId) {
        return sendError(res, 404, 'Ride offer not found', ErrorCodes.NOT_FOUND);
      }

      const offer = take
        ? await stores.crewRides.takeSeat(itemId, userId)
        : await stores.crewRides.leaveSeat(itemId, userId);
      if (offer === 'full') return sendError(res, 409, 'This ride is full.', ErrorCodes.CONFLICT);
      emitter.toCrew(crewId, 'crew:ride-updated', { crewId, offer });
      return sendSuccess(res, { offer });
    } catch (err) {
      log.error('ride seat error', { error: (err as Error).message, take });
      return sendError(res, 500, 'Failed to update your seat', ErrorCodes.INTERNAL_ERROR);
    }
  };
  const seatGuards = [
    userAuth,
    rateLimit(30, 'crew-rides-seat'),
    validateParams(schemas.crewIdItemIdParams),
    crewMember,
  ];
  router.post('/:crewId/rides/:itemId/seat', ...seatGuards, seatHandler(true));
  router.delete('/:crewId/rides/:itemId/seat', ...seatGuards, seatHandler(false));

  return router;
}
