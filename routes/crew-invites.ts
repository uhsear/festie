import { Router } from 'express';
import { generateUniqueInviteCode, inviteExpiryFor } from '../lib/invite-code.js';
import { ensureFestivalProfile, profileRefusal } from '../lib/festival-profile.js';
import { logCrewActivity } from '../lib/db/stores/activity.js';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import type { RouteDeps } from '../lib/types';
import type { Params } from '../lib/types/app-context';
import type { crewJoinSchema } from '../lib/schemas/crew';
import type { crewIdParams } from '../lib/schemas/params';
import { crewNameOf } from '../lib/helpers/crew-name';

export default function createCrewInviteRoutes(deps: RouteDeps) {
  const {
    log,
    userAuth,
    sanitizeIdentifier,
    getFestivalById,
    sendSuccess,
    sendError,
    ErrorCodes,
    rateLimit,
    stores,
    schemas,
    validate,
    validateParams,
    emitter,
    io,
    crewNotify,
  } = deps;

  const { resolveCrewOwnership, serializeCrewWithMembers, MAX_CREWS_PER_USER_PER_FESTIVAL } = deps._crewHelpers;

  const router = Router({ mergeParams: true });

  function refuseLocked(res: Response,crewId: string, userId: string) {
    log.info('crew:join-refused-locked', { crewId, userId });
    return sendError(res, 403, "This crew isn't taking new members.", ErrorCodes.CREW_LOCKED);
  }

  // ── POST /join — Join a crew via invite code ────────────────────
  router.post('/join', userAuth, rateLimit(10, 'crew-join'), validate(schemas.crewJoin), async (req: Request, res: Response) => {
    try {
      const code = (req.validatedBody as z.infer<typeof crewJoinSchema>).inviteCode.toUpperCase().trim();

      const crew = await stores.crews.getByInviteCode(code);
      if (!crew) {
        // Check if code exists but is expired
        const expiredCrew = await stores.crews.getExpiredByInviteCode(code);
        if (expiredCrew)
          return sendError(
            res,
            410,
            'This invite has expired. Ask the crew owner for a new link.',
            ErrorCodes.NOT_FOUND,
          );
        return sendError(res, 404, 'Invalid invite code', ErrorCodes.NOT_FOUND);
      }

      // Already a member: succeed so a retried or replayed offline join is
      // idempotent. No crew:member-joined broadcast, since nothing changed.
      const existing = await stores.crews.getMember(crew.id, req.user.userId);
      if (existing) {
        const members = await stores.crews.getMembers(crew.id);
        return sendSuccess(res, { ...serializeCrewWithMembers(crew, members, req.user.userId), alreadyMember: true });
      }

      // T54: a locked crew refuses invite joins. 403, never 423: clients read
      // 423 as an account lockout. Runs before ensureFestivalProfile, so a
      // refused join leaves no stray profile.
      if (crew.inviteLocked) return refuseLocked(res, crew.id, req.user.userId);

      // Limit crews per user per festival
      const userCrews = await stores.crews.listByUserAndFestival(req.user.userId, crew.festivalId);
      const crewCapMessage = `You're already in ${MAX_CREWS_PER_USER_PER_FESTIVAL} crews for this festival. Leave one to join this crew.`;
      if (userCrews.length >= MAX_CREWS_PER_USER_PER_FESTIVAL) {
        return sendError(res, 400, crewCapMessage, ErrorCodes.MAX_LIMIT_REACHED);
      }

      // Check member cap (fast pre-check; addMember enforces it atomically below).
      const memberCount = await stores.crews.getMemberCount(crew.id);
      if (memberCount >= crew.maxMembers) {
        return sendError(res, 400, 'Crew is full', ErrorCodes.MAX_LIMIT_REACHED);
      }

      // Create the caller's profile in the crew's festival if it is missing.
      // Runs after the cap checks so a refused join leaves no stray profile.
      const profileResult = await ensureFestivalProfile(deps, req.user, crew.festivalId);
      if (profileResult.error) {
        const denied = profileRefusal(profileResult.error);
        return sendError(res, denied.status, denied.message, denied.code);
      }

      // Pass the cap so the insert closes the count-then-insert race under a row
      // lock. inviteJoin re-reads the lock under that row lock, so a lock flip
      // between the check above and here still refuses the join.
      const joinResult = await stores.crews.addMember(
        { crewId: crew.id, userId: req.user.userId, role: 'member' },
        crew.maxMembers,
        { inviteJoin: true, maxCrewsPerFestival: MAX_CREWS_PER_USER_PER_FESTIVAL },
      );
      if (joinResult === 'crew-limit') {
        return sendError(res, 400, crewCapMessage, ErrorCodes.MAX_LIMIT_REACHED);
      }
      if (joinResult === 'locked') return refuseLocked(res, crew.id, req.user.userId);
      if (joinResult === 'full') {
        return sendError(res, 400, 'Crew is full', ErrorCodes.MAX_LIMIT_REACHED);
      }

      // A concurrent join of the same user won the insert: report it as a repeat, with no side effects.
      if (joinResult === 'already') {
        const members = await stores.crews.getMembers(crew.id);
        return sendSuccess(res, { ...serializeCrewWithMembers(crew, members, req.user.userId), alreadyMember: true });
      }

      // A first-time joiner has no crew yet when ensureFestivalProfile emits profile:created, so crew mates
      // learn of them through crew:member-joined and the presence update below, not through that event.
      deps.emitPresence?.(crew.festivalId, io);
      const members = await stores.crews.getMembers(crew.id);

      // Broadcast new member to crew room
      if (emitter) {
        emitter.toCrew(crew.id, 'crew:member-joined', {
          crewId: crew.id,
          userId: req.user.userId,
          username: req.user.username,
        });
      }

      await logCrewActivity(deps, { crewId: crew.id, userId: req.user.userId, type: 'member-joined' });
      crewNotify?.queue({
        crewId: crew.id,
        actorId: req.user.userId,
        kind: 'member',
        text: `${crewNameOf(req.user)} joined`,
      });

      log.info('crew:joined', { crewId: crew.id, festivalId: crew.festivalId, userId: req.user.userId });
      return sendSuccess(res, serializeCrewWithMembers(crew, members, req.user.userId));
    } catch (error) {
      log.error('crew join failed', { error: (error as Error).message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to join crew', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── POST /:crewId/invite — Regenerate invite code (owner only) ─
  router.post(
    '/:crewId/invite',
    userAuth,
    rateLimit(5, 'crew-invite'),
    validateParams(schemas.crewIdParams),
    async (req: Request, res: Response) => {
      try {
        const params = req.validatedParams as z.infer<typeof crewIdParams>;
        const crewId = sanitizeIdentifier(params.crewId, 100);
        if (!crewId) return sendError(res, 400, 'Invalid crew ID', ErrorCodes.INVALID_INPUT);

        const resolved = await resolveCrewOwnership(res, crewId, req.user.userId, 'regenerate invite codes');
        if (!resolved) return;

        const newCode = await generateUniqueInviteCode(stores);
        const inviteExpiresAt = inviteExpiryFor(await getFestivalById(resolved.crew.festivalId));
        await stores.crews.regenerateInviteCode(crewId, newCode, inviteExpiresAt);

        // Members hold the old code; the payload carries no code, so they refetch it.
        if (emitter) {
          const crew = (await stores.crews.getById(crewId)) ?? resolved.crew;
          const broadcastData = serializeCrewWithMembers(crew, await stores.crews.getMembers(crewId), null);
          delete broadcastData.inviteCode;
          emitter.toCrew(crewId, 'crew:updated', broadcastData);
        }

        log.info('crew:invite-regenerated', { crewId, userId: req.user.userId });
        return sendSuccess(res, { inviteCode: newCode, inviteExpiresAt });
      } catch (error) {
        log.error('crew invite regen failed', {
          error: (error as Error).message,
          crewId: (req.validatedParams as Params | undefined)?.crewId,
        });
        return sendError(res, 500, 'Failed to regenerate invite code', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── GET /join/:inviteCode — Moved to the /join/:code invite page ─
  router.get('/join/:inviteCode', rateLimit(30, 'crew-invite-page'), (req: Request, res: Response) => {
    const code = String(req.params.inviteCode || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
    return res.redirect(301, code ? `/join/${encodeURIComponent(code)}` : '/');
  });

  return router;
}
