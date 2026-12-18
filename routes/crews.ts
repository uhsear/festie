import type { Crew, CrewMember } from '../lib/types';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import type { RouteDeps } from '../lib/types';
import type { Params, Query } from '../lib/types/app-context';

import { DEFAULT_CREW_MAX_MEMBERS, MAX_CREWS_PER_FESTIVAL } from '../lib/constants.js';
import { planReformRoster } from '../lib/crew-reform.js';
import { ensureFestivalProfile } from '../lib/festival-profile.js';
import { generateUniqueInviteCode, inviteExpiryFor } from '../lib/invite-code.js';
import { loadInvitePreview } from '../lib/invite-preview.js';
import createInviteRoutes from './crew-invites.js';
import createMeetingPointRoutes from './crew-meeting-points.js';
import createPollRoutes from './crew-polls.js';
import createPackingRoutes from './crew-packing.js';
import createRidesRoutes from './crew-rides.js';
import createStatusRoutes from './crew-status.js';
import createCrewDaysRoutes from './crew-days.js';
import createSosRoutes from './crew-sos.js';
import createLiveLocationRoutes from './crew-live-location.js';
import { evictCrewRoomSockets } from '../lib/presence.js';
import { festivalExistsOr404 } from '../lib/helpers/festival-exists.js';
import createCheckinRoutes from './crew-checkin.js';
import createCrewNudgeRoutes from './crew-nudge.js';
import createCrewMemberRoutes from './crew-members.js';

/**
 * The crew shape this route actually serializes: the shared `Crew` minus
 * `members` (added by serializeCrewWithMembers), plus backend-only extras
 * (`createdBy`, `maxMembers`) and the membership-conditional fields
 * (`role`, `joinedAt`, and the invite code and its expiry). Typing the literal against this catches drift such as the historical
 * "Crew serialized without `owner`" bug at compile time.
 */
type SerializedCrew = Omit<Crew, 'members'> & {
  createdBy: string;
  maxMembers?: number;
  role?: string;
  joinedAt?: string;
  inviteExpiresAt?: string | null;
  // Totem (snake on the wire since the Crew domain object is camelCase):
  // the crowd-finding sign/emoji a crew rallies to. Nullable.
  totem_name: string | null;
  totem_emoji: string | null;
};

/**
 * The member shape this route emits. It is a superset of the shared
 * `CrewMember` (carries `avatarKey`/`avatarVersion`/`joinedAt` and uses
 * `username` as the display `name`) — kept explicit so the serializer is honest
 * about what crosses the wire rather than pretending to be a bare CrewMember.
 */
type SerializedCrewMember = Pick<CrewMember, 'userId' | 'username' | 'name' | 'role'> & {
  avatarKey: string | null;
  avatarVersion: string | null;
  joinedAt?: string;
};

export default function createCrewRoutes(deps: RouteDeps) {
  const {
    express,
    log,
    pool,
    config,
    reengagement,
    userAuth,
    setNoStore,
    sanitizeString,
    sanitizeIdentifier,
    createOpaqueId,
    getFestivalById,
    sendSuccess,
    sendError,
    ErrorCodes,
    rateLimit,
    stores,
    schemas,
    validate,
    validateQuery,
    validateParams,
    io,
    emitter,
    crewNotify,
  } = deps;

  const router = express.Router();

  // ── Helpers ────────────────────────────────────────────────────────
  const CREW_CAP_MESSAGE = `You're already in ${MAX_CREWS_PER_FESTIVAL} crews for this festival. Leave one to start another.`;

  /**
   * Resolve a crew by ID and verify the requesting user is the owner.
   * Returns { crew, membership } on success, or null if an error response was already sent.
   */
  async function resolveCrewOwnership(res: Response, crewId: any, userId: any, actionLabel: any) {
    const crew = await stores.crews.getById(crewId);
    if (!crew) {
      sendError(res, 404, 'Crew not found', ErrorCodes.NOT_FOUND);
      return null;
    }
    const membership = await stores.crews.getMember(crewId, userId);
    if (!membership || membership.role !== 'owner') {
      sendError(res, 403, `Only the crew owner can ${actionLabel}`, ErrorCodes.FORBIDDEN);
      return null;
    }
    return { crew, membership };
  }

  /**
   * H1 (owner whole-crew delete): evict EVERY member's live socket(s) from the
   * crew room before the row + its members cascade away (crew_members.crew_id
   * REFERENCES crews(id) ON DELETE CASCADE — migrations/004_postgresql_baseline.sql:174).
   * Without this, a member who was live-location-sharing when the owner deleted
   * the crew keeps receiving live location/SOS/status broadcasts for a crew that
   * no longer exists, and keeps a stamped sharingCrewId they could inject from,
   * until they happen to disconnect. Uses evictCrewRoomSockets from lib/presence.ts. The crew:deleted event is already emitted by the delete
   * handler (with festivalId), so it is not re-emitted here.
   *
   * Best-effort: a failure must never fail the HTTP delete (the DB rows are
   * already gone); io may be absent in some test/CLI contexts.
   */
  async function evictAllFromCrewRoom(crewId: string) {
    if (!io || typeof io.in !== 'function') return;
    try {
      await evictCrewRoomSockets(io, crewId);
    } catch (error) {
      log.warn('crew room full eviction failed', { error: (error as NodeJS.ErrnoException)?.message, crewId });
    }
  }

  function serializeCrew(crew: any, membership: any): SerializedCrew {
    const result: SerializedCrew = {
      id: crew.id,
      festivalId: crew.festivalId,
      name: crew.name,
      // `owner` is what the shared Crew type and clients read for ownership
      // checks; keep `createdBy` for backward compat.
      owner: crew.createdBy,
      createdBy: crew.createdBy,
      maxMembers: crew.maxMembers,
      // Lineage: which crew this one was reformed from (M3). Nullable; absent on
      // crews created the normal way. Lets the UI show "your crew last year".
      reformedFrom: crew.reformedFrom ?? crew.reformed_from ?? null,
      createdAt: crew.createdAt,
      updatedAt: crew.updatedAt,
      homeBaseLocation: crew.homeBaseLocation || crew.home_base_location || null,
      homeBaseTime: crew.homeBaseTime || crew.home_base_time || null,
      homeBaseUpdatedAt: crew.homeBaseUpdatedAt || crew.home_base_updated_at || null,
      // M6 Crew Photo Wall (Phase 1): shared-album link-out URL.
      photoAlbumUrl: crew.photoAlbumUrl || crew.photo_album_url || null,
      // Crew totem: crowd-finding sign name + emoji. Snake-cased on the wire.
      totem_name: crew.totemName ?? null,
      totem_emoji: crew.totemEmoji ?? null,
      // T54: members see the lock live through crew:updated; Plan B never leaves the crew room.
      inviteLocked: !!crew.inviteLocked,
      homeBasePlanB: crew.homeBasePlanB ?? null,
    };
    // Every member can share the invite; only the owner can regenerate it.
    // Broadcasts pass no requester, so they never carry the code.
    if (membership) {
      result.role = membership.role || crew.role;
      result.joinedAt = membership.joinedAt || crew.joinedAt;
      result.inviteCode = crew.inviteCode;
      result.inviteExpiresAt = crew.inviteExpiresAt || null;
    }
    return result;
  }

  function serializeCrewWithMembers(crew: any, members: any, requestingUserId: any) {
    const membership = members.find((m: any) => m.userId === requestingUserId);
    const base = serializeCrew(crew, membership);
    const serializedMembers: SerializedCrewMember[] = members.map((m: any) => ({
      userId: m.userId,
      username: m.username,
      name: m.username,
      avatarKey: m.avatarKey || null,
      avatarVersion: m.avatarVersion || null,
      role: m.role,
      joinedAt: m.joinedAt,
    }));
    return { ...base, members: serializedMembers, memberCount: members.length };
  }

  // Share helpers with sub-routers via deps
  const _crewHelpers = {
    resolveCrewOwnership,
    serializeCrew,
    serializeCrewWithMembers,
    MAX_CREWS_PER_USER_PER_FESTIVAL: MAX_CREWS_PER_FESTIVAL,
  };
  const subDeps = { ...deps, _crewHelpers };

  // ── GET /join-preview/:inviteCode — Public invite context (no auth) ─
  // Lets a guest see what they are joining before signing up: crew, owner
  // display name, size, festival and dates (lib/invite-preview.ts). Registered
  // ahead of the sub-routers so no `/:crewId/...` pattern can shadow it.
  router.get(
    '/join-preview/:inviteCode',
    rateLimit(30, 'crew-join-preview'),
    validateParams(schemas.crewInviteCodeParams),
    async (req: Request, res: Response) => {
      try {
        const result = await loadInvitePreview({ stores, getFestivalById }, (req.validatedParams as Params).inviteCode);
        if (result.status === 'expired') return sendError(res, 410, 'Invite code has expired', ErrorCodes.NOT_FOUND);
        if (result.status === 'invalid') return sendError(res, 404, 'Invalid invite code', ErrorCodes.NOT_FOUND);
        if (result.status === 'locked')
          return sendError(res, 403, "This crew isn't taking new members.", ErrorCodes.CREW_LOCKED);
        res.setHeader('Cache-Control', 'no-store');
        return sendSuccess(res, result.preview);
      } catch (error) {
        log.error('crew join preview failed', { error: (error as NodeJS.ErrnoException).message });
        return sendError(res, 500, 'Failed to load invite', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── Mount sub-routers ──────────────────────────────────────────────
  const inviteRoutes = createInviteRoutes(subDeps);
  const meetingPointRoutes = createMeetingPointRoutes(subDeps);
  const pollRoutes = createPollRoutes(subDeps);
  const packingRoutes = createPackingRoutes(subDeps);
  const ridesRoutes = createRidesRoutes(subDeps);
  const statusRoutes = createStatusRoutes(subDeps);
  const daysRoutes = createCrewDaysRoutes(subDeps);
  const sosRoutes = createSosRoutes(subDeps);
  const liveLocationRoutes = createLiveLocationRoutes(subDeps);
  const checkinRoutes = createCheckinRoutes(subDeps);
  const nudgeRoutes = createCrewNudgeRoutes(subDeps);
  const memberRoutes = createCrewMemberRoutes(subDeps);

  router.use('/', inviteRoutes);
  router.use('/', meetingPointRoutes);
  router.use('/', pollRoutes);
  router.use('/', packingRoutes);
  router.use('/', ridesRoutes);
  router.use('/', statusRoutes);
  router.use('/', daysRoutes);
  router.use('/', sosRoutes);
  router.use('/', liveLocationRoutes);
  router.use('/', checkinRoutes);
  router.use('/', nudgeRoutes);
  router.use('/', memberRoutes);

  // ── Crew creation helpers ────────────────────────────────────────
  // Returns the refusal to send, or null when the create may go ahead. The
  // caller's festival profile is not checked here: POST / creates it after this.
  async function validateCrewCreation(
    req: Request,
    cleanFestivalId: any,
  ): Promise<{ status: number; code: string; message: string } | null> {
    const { rows: festivalRows } = await pool.query('SELECT 1 FROM festivals WHERE id = $1 AND deleted_at IS NULL', [
      cleanFestivalId,
    ]);
    if (festivalRows.length === 0) return { status: 404, code: ErrorCodes.NOT_FOUND, message: 'Festival not found' };

    const existingCrews = await stores.crews.listByUserAndFestival(req.user.userId, cleanFestivalId);
    if (!Array.isArray(existingCrews) || existingCrews.length >= MAX_CREWS_PER_FESTIVAL) {
      return { status: 400, code: ErrorCodes.MAX_LIMIT_REACHED, message: CREW_CAP_MESSAGE };
    }
    return null;
  }

  // Returns 'crew-limit' when the atomic per-festival cap refused the insert.
  async function persistCrew(crewData: any) {
    if (stores.crews.createWithOwner) {
      const result = await stores.crews.createWithOwner(crewData, { maxCrewsPerFestival: MAX_CREWS_PER_FESTIVAL });
      if (result === 'crew-limit') return 'crew-limit' as const;
    } else {
      await stores.crews.create(crewData);
      await stores.crews.addMember({ crewId: crewData.id, userId: crewData.createdBy, role: 'owner' });
    }
    return undefined;
  }

  // ── POST / — Create a crew ──────────────────────────────────────
  router.post('/', userAuth, rateLimit(10, 'crew-create'), validate(schemas.crewCreate), async (req: Request, res: Response) => {
    try {
      const { name, festivalId, totemName, totemEmoji } = req.validatedBody as z.infer<typeof schemas.crewCreate>;
      const cleanName = sanitizeString(name, 60);
      const cleanFestivalId = sanitizeIdentifier(festivalId, 100);
      const cleanTotemName = totemName !== undefined ? sanitizeString(totemName, 40) : undefined;
      const cleanTotemEmoji = totemEmoji !== undefined ? sanitizeString(totemEmoji, 16) : undefined;

      if (!cleanName) return sendError(res, 400, 'Crew name required', ErrorCodes.MISSING_FIELD);
      if (!cleanFestivalId) return sendError(res, 400, 'Festival ID required', ErrorCodes.MISSING_FIELD);

      const refusal = await validateCrewCreation(req, cleanFestivalId);
      if (refusal) return sendError(res, refusal.status, refusal.message, refusal.code);

      // Create the caller's profile in this festival if it is missing, as join
      // does. Runs after the cap check so a refused create leaves no stray profile.
      const profileResult = await ensureFestivalProfile(deps, req.user, cleanFestivalId);
      if (profileResult.error === 'festival-unavailable') {
        return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
      }
      if (profileResult.error === 'limit') {
        return sendError(
          res,
          400,
          'This festival has reached its member limit on Festie.',
          ErrorCodes.MAX_LIMIT_REACHED,
        );
      }
      if (profileResult.error === 'user-missing') {
        return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
      }

      const crewId = createOpaqueId('crew');
      const inviteCode = await generateUniqueInviteCode(stores);
      const crewData = {
        id: crewId,
        festivalId: cleanFestivalId,
        name: cleanName,
        createdBy: req.user.userId,
        inviteCode,
        inviteExpiresAt: inviteExpiryFor(await getFestivalById(cleanFestivalId)),
        maxMembers: DEFAULT_CREW_MAX_MEMBERS,
        totemName: cleanTotemName,
        totemEmoji: cleanTotemEmoji,
      };

      if ((await persistCrew(crewData)) === 'crew-limit') {
        return sendError(res, 400, CREW_CAP_MESSAGE, ErrorCodes.MAX_LIMIT_REACHED);
      }
      const crew = await stores.crews.getById(crewId);
      const members = await stores.crews.getMembers(crewId);

      if (!crew || !Array.isArray(members)) {
        log.error('crew creation incomplete', { crewId });
        // Compensating cleanup: persistCrew already committed the crew row + owner
        // membership, so delete it to avoid an orphaned crew (crew_members cascades
        // via ON DELETE CASCADE). Cleanup failure still returns 500.
        try {
          await stores.crews.delete(crewId);
        } catch (cleanupError) {
          log.error('crew creation cleanup failed', { crewId, error: (cleanupError as NodeJS.ErrnoException).message });
        }
        return sendError(res, 500, 'Failed to create crew', ErrorCodes.INTERNAL_ERROR);
      }

      log.info('crew:created', { crewId, festivalId: cleanFestivalId, userId: req.user.userId });
      res.status(201);
      return sendSuccess(res, serializeCrewWithMembers(crew, members, req.user.userId));
    } catch (error) {
      log.error('crew create failed', { error: (error as NodeJS.ErrnoException).message, userId: req.user.userId });
      return sendError(res, 500, 'Failed to create crew', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── POST /:crewId/reform — Reform this crew for another festival ──
  //
  // Crews are festival-scoped, so "reform" creates a NEW crew in
  // targetFestivalId and brings the prior roster across. Consent-safe:
  //   • requester → owner of the new crew
  //   • prior members who already have a profile in the target festival →
  //     auto-added (they could join anyway; no consent gap)
  //   • everyone else → invited via the returned link, never silently added
  // Idempotent: if a crew already reformed FROM this source INTO this target by
  // this requester exists, we return it (and top up any newly-eligible
  // auto-adds) instead of creating a duplicate. The guarantee is the DB's, not
  // the read's: crews_reform_idem_uidx (migration 061) is UNIQUE on
  // (created_by, festival_id, reformed_from), so a concurrent/retried request
  // that the read below can't yet see loses on the index and is re-read, never
  // duplicated.
  router.post(
    '/:crewId/reform',
    userAuth,
    rateLimit(10, 'crew-reform'),
    validateParams(schemas.crewIdParams),
    validate(schemas.crewReform),
    async (req: Request, res: Response) => {
      try {
        const sourceCrewId = sanitizeIdentifier((req.validatedParams as Params).crewId, 100);
        const targetFestivalId = sanitizeIdentifier((req.validatedBody as z.infer<typeof schemas.crewReform>).targetFestivalId, 100);
        if (!sourceCrewId) return sendError(res, 400, 'Invalid crew ID', ErrorCodes.INVALID_INPUT);
        if (!targetFestivalId) return sendError(res, 400, 'Target festival ID required', ErrorCodes.MISSING_FIELD);

        // Source crew must exist and the requester must be a member of it.
        const sourceCrew = await stores.crews.getById(sourceCrewId);
        if (!sourceCrew) return sendError(res, 404, 'Crew not found', ErrorCodes.NOT_FOUND);
        const membership = await stores.crews.getMember(sourceCrewId, req.user.userId);
        if (!membership) return sendError(res, 403, 'Not a member of this crew', ErrorCodes.FORBIDDEN);

        // Reform moves a crew to ANOTHER festival; the same one would duplicate it.
        if (targetFestivalId === sourceCrew.festivalId) {
          return sendError(res, 400, 'Choose a different festival to reform this crew into', ErrorCodes.INVALID_INPUT);
        }

        // Target festival must exist (and not be deleted).
        const { rows: festivalRows } = await pool.query(
          'SELECT 1 FROM festivals WHERE id = $1 AND deleted_at IS NULL AND published_at IS NOT NULL',
          [targetFestivalId],
        );
        if (!(await festivalExistsOr404(res, festivalRows.length > 0))) return;

        const sourceMembers = await stores.crews.getMembers(sourceCrewId);
        const targetProfileUserIds = await stores.profiles.userIdsByFestival(targetFestivalId);

        // ── Idempotency: reuse an existing reform of this source by this
        // requester in the target festival rather than creating a duplicate. ──
        // This read is the fast path, NOT the guarantee — it cannot see a
        // concurrent request's uncommitted crew. crews_reform_idem_uidx
        // (migration 061) is the guarantee; the persist below absorbs its 23505.
        const requesterTargetCrews = await stores.crews.listByUserAndFestival(req.user.userId, targetFestivalId);
        let newCrew = (requesterTargetCrews || []).find(
          (c: any) => c.reformedFrom === sourceCrewId && c.createdBy === req.user.userId,
        );

        if (!newCrew) {
          // Honor the per-festival crew cap for the requester.
          if ((requesterTargetCrews || []).length >= MAX_CREWS_PER_FESTIVAL) {
            return sendError(res, 400, CREW_CAP_MESSAGE, ErrorCodes.MAX_LIMIT_REACHED);
          }
          // Owning a crew there needs a profile: create it as POST / and join do, instead
          // of refusing. After the cap check, so a refused reform leaves no stray profile.
          const profileResult = await ensureFestivalProfile(deps, req.user, targetFestivalId);
          if (profileResult.error === 'festival-unavailable') {
            return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
          }
          if (profileResult.error === 'limit') {
            return sendError(
              res,
              400,
              'This festival has reached its member limit on Festie.',
              ErrorCodes.MAX_LIMIT_REACHED,
            );
          }
          if (profileResult.error === 'user-missing') {
            return sendError(res, 404, 'User not found', ErrorCodes.NOT_FOUND);
          }
          const newCrewId = createOpaqueId('crew');
          const inviteCode = await generateUniqueInviteCode(stores);
          const findReformed = async () =>
            ((await stores.crews.listByUserAndFestival(req.user.userId, targetFestivalId)) || []).find(
              (c: any) => c.reformedFrom === sourceCrewId && c.createdBy === req.user.userId,
            );
          try {
            const persisted = await persistCrew({
              id: newCrewId,
              festivalId: targetFestivalId,
              name: sanitizeString(sourceCrew.name, 60) || sourceCrew.name,
              createdBy: req.user.userId,
              inviteCode,
              inviteExpiresAt: inviteExpiryFor(await getFestivalById(targetFestivalId)),
              maxMembers: sourceCrew.maxMembers || DEFAULT_CREW_MAX_MEMBERS,
              reformedFrom: sourceCrewId,
            });
            if (persisted === 'crew-limit') {
              // A concurrent reform may have filled the cap with this very crew: reuse it.
              newCrew = await findReformed();
              if (!newCrew) return sendError(res, 400, CREW_CAP_MESSAGE, ErrorCodes.MAX_LIMIT_REACHED);
            } else {
              newCrew = await stores.crews.getById(newCrewId);
            }
          } catch (persistErr) {
            // Lost the reform race: a concurrent/retried request already inserted
            // the crew for this (createdBy, festivalId, reformedFrom) and won the
            // unique key on crews_reform_idem_uidx (migration 061), so our INSERT
            // raised 23505 and rolled back cleanly (createWithOwner is
            // transactional — no orphan crew or member row). Re-read and reuse
            // the winner so the losing request returns the same crew instead of
            // 500ing. Any non-23505 error (or a 23505 with no matching winner,
            // e.g. an unrelated unique collision) is unexpected — rethrow to the
            // outer 500 handler.
            if ((persistErr as NodeJS.ErrnoException)?.code !== '23505') throw persistErr;
            newCrew = await findReformed();
            if (!newCrew) throw persistErr;
          }
          if (!newCrew) {
            log.error('crew reform creation incomplete', { sourceCrewId, targetFestivalId });
            return sendError(res, 500, 'Failed to reform crew', ErrorCodes.INTERNAL_ERROR);
          }
        }

        // Plan the roster split. Pass the NEW crew's CURRENT members as the
        // already-member set so re-running reform never double-adds (idempotent).
        const existingNewMembers = await stores.crews.getMembers(newCrew.id);
        const existingMemberUserIds = existingNewMembers.map((m: any) => m.userId);
        const memberCap = newCrew.maxMembers || DEFAULT_CREW_MAX_MEMBERS;
        const { toAutoAdd, toInvite } = planReformRoster(
          sourceMembers,
          req.user.userId,
          targetProfileUserIds,
          existingMemberUserIds,
        );

        // Auto-add eligible prior members up to the member cap. Each add is
        // best-effort + idempotent at the DB layer guard above; a duplicate-key
        // race is swallowed so one stragler can't fail the whole reform.
        // The capped addMember re-checks the cap under a crews row lock, so
        // concurrent reforms/joins cannot overshoot it; 'full' means skip.
        const added: string[] = [];
        const skippedFull: string[] = [];
        for (const uid of toAutoAdd) {
          if (skippedFull.length > 0) {
            skippedFull.push(uid);
            continue;
          }
          try {
            const result = await stores.crews.addMember({ crewId: newCrew.id, userId: uid, role: 'member' }, memberCap);
            if (result === 'full') skippedFull.push(uid);
            else added.push(uid);
          } catch (addErr) {
            log.warn('crew reform auto-add skipped', { crewId: newCrew.id, userId: uid, error: (addErr as Error)?.message });
          }
        }

        const finalCrew = await stores.crews.getById(newCrew.id);
        const finalMembers = await stores.crews.getMembers(newCrew.id);

        // Members are still in the SOURCE crew room (nobody can have joined the
        // brand-new room yet), so target both; the new room covers a re-run.
        if (emitter) {
          emitter.toRoom([`crew:${sourceCrewId}`, `crew:${newCrew.id}`], 'crew:reformed', {
            crewId: newCrew.id,
            reformedFrom: sourceCrewId,
            festivalId: targetFestivalId,
          });
        }

        log.info('crew:reformed', {
          sourceCrewId,
          newCrewId: newCrew.id,
          targetFestivalId,
          userId: req.user.userId,
          autoAdded: added.length,
          invited: toInvite.length,
        });

        // M3 re-engagement: notify the INVITED prior members (those without a
        // target-festival profile). Event-gated, per-type opt-out + DND + deduped
        // inside the trigger. Best-effort + fire-and-forget so a notify failure
        // never fails the reform itself.
        if (reengagement?.sendCrewReformed && toInvite.length > 0) {
          const origin = config?.PUBLIC_ORIGIN || `${req.protocol}://${req.get('host')}`;
          const inviteUrl = finalCrew?.inviteCode
            ? `${origin}/join/${encodeURIComponent(finalCrew.inviteCode)}`
            : undefined;
          let festivalName = '';
          try {
            const { rows } = await pool.query('SELECT name FROM festivals WHERE id = $1', [targetFestivalId]);
            festivalName = rows[0]?.name || '';
          } catch {
            /* name is optional for the notification */
          }
          reengagement
            .sendCrewReformed({
              newCrewId: newCrew.id,
              crewName: finalCrew?.name || sourceCrew.name,
              festivalName,
              invitedUserIds: toInvite,
              inviteUrl,
            })
            .catch((err: Error) => log.warn('crew_reformed notify failed', { error: err?.message }));
        }

        const serialized = serializeCrewWithMembers(finalCrew, finalMembers, req.user.userId);
        return sendSuccess(res, {
          ...serialized,
          reformedFrom: sourceCrewId,
          // Roster outcome so the UI can say "N added, M to invite" and surface
          // the invite link for the rest.
          reform: {
            autoAdded: added,
            invited: toInvite,
            skippedFull,
          },
        });
      } catch (error) {
        log.error('crew reform failed', { error: (error as NodeJS.ErrnoException).message, crewId: (req.validatedParams as Params)?.crewId });
        return sendError(res, 500, 'Failed to reform crew', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── GET / — List my crews (optionally filtered by festivalId) ───
  router.get(
    '/',
    userAuth,
    rateLimit(120, 'crew-list'),
    validateQuery(schemas.crewListQuery),
    async (req: Request, res: Response) => {
      try {
        setNoStore(res);
        const festivalId = (req.validatedQuery as Query).festivalId
          ? sanitizeIdentifier((req.validatedQuery as Query).festivalId, 100)
          : null;

        let crews;
        if (festivalId) {
          crews = await stores.crews.listByUserAndFestival(req.user.userId, festivalId);
        } else {
          crews = await stores.crews.listByUser(req.user.userId);
        }

        // Batch-load members for all crews in a single query (avoids N+1)
        const crewIds = crews.map((c: any) => c.id);
        const membersByCrewId = await stores.crews.getMembersForCrews(crewIds);

        const result = crews.map((crew: any) => {
          const members = membersByCrewId.get(crew.id) || [];
          return serializeCrewWithMembers(crew, members, req.user.userId);
        });
        return sendSuccess(res, result);
      } catch (error) {
        log.error('crew list failed', { error: (error as NodeJS.ErrnoException).message, userId: req.user.userId });
        return sendError(res, 500, 'Failed to list crews', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── GET /:crewId — Get crew details with members ───────────────
  router.get(
    '/:crewId',
    userAuth,
    rateLimit(120, 'crew-get'),
    validateParams(schemas.crewIdParams),
    async (req: Request, res: Response) => {
      try {
        setNoStore(res);
        const crewId = sanitizeIdentifier((req.validatedParams as Params).crewId, 100);
        if (!crewId) return sendError(res, 400, 'Invalid crew ID', ErrorCodes.INVALID_INPUT);

        // The three reads are independent: start them together, then check in the
        // original order (404 before 403). A non-member's members read is discarded.
        const [crew, membership, members] = await Promise.all([
          stores.crews.getById(crewId),
          stores.crews.getMember(crewId, req.user.userId),
          stores.crews.getMembers(crewId),
        ]);
        if (!crew) return sendError(res, 404, 'Crew not found', ErrorCodes.NOT_FOUND);
        if (!membership) return sendError(res, 403, 'Not a member of this crew', ErrorCodes.FORBIDDEN);

        return sendSuccess(res, serializeCrewWithMembers(crew, members, req.user.userId));
      } catch (error) {
        log.error('crew get failed', { error: (error as NodeJS.ErrnoException).message, crewId: (req.validatedParams as Params)?.crewId });
        return sendError(res, 500, 'Failed to get crew', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── PUT /:crewId — Update crew (owner only) ────────────────────
  router.put(
    '/:crewId',
    userAuth,
    rateLimit(10, 'crew-update'),
    validateParams(schemas.crewIdParams),
    validate(schemas.crewUpdate),
    async (req: Request, res: Response) => {
      try {
        const crewId = sanitizeIdentifier((req.validatedParams as Params).crewId, 100);
        if (!crewId) return sendError(res, 400, 'Invalid crew ID', ErrorCodes.INVALID_INPUT);

        const resolved = await resolveCrewOwnership(res, crewId, req.user.userId, 'update');
        if (!resolved) return;
        const { crew } = resolved;

        const body = req.validatedBody as z.infer<typeof schemas.crewUpdate>;
        const updateData: any = { id: crewId };
        if (body.name !== undefined) {
          updateData.name = sanitizeString(body.name, 60);
        } else {
          updateData.name = crew.name;
        }
        if (body.maxMembers !== undefined) {
          const memberCount = await stores.crews.getMemberCount(crewId);
          if (body.maxMembers < memberCount) {
            return sendError(
              res,
              400,
              `The crew already has ${memberCount} members. Remove members first, or set the limit to ${memberCount} or more.`,
              ErrorCodes.INVALID_INPUT,
            );
          }
          updateData.maxMembers = body.maxMembers;
        } else {
          updateData.maxMembers = crew.maxMembers;
        }
        // Totem: keep existing when the field is omitted (undefined → unchanged),
        // mirroring name/maxMembers above. The store only writes a column when
        // its value is supplied, so passing the prior value is a harmless no-op.
        if (body.totemName !== undefined) {
          updateData.totemName = sanitizeString(body.totemName, 40);
        } else {
          updateData.totemName = (crew as { totemName?: string | null }).totemName ?? null;
        }
        if (body.totemEmoji !== undefined) {
          updateData.totemEmoji = sanitizeString(body.totemEmoji, 16);
        } else {
          updateData.totemEmoji = (crew as { totemEmoji?: string | null }).totemEmoji ?? null;
        }
        // Lock: only written when sent. It never touches invite_code or invite_expires_at.
        const inviteLocked = body.inviteLocked;
        if (inviteLocked !== undefined) updateData.inviteLocked = inviteLocked;

        await stores.crews.update(updateData);
        if (inviteLocked !== undefined && inviteLocked !== !!crew.inviteLocked) {
          log.info('crew:lock-changed', { crewId, userId: req.user.userId, inviteLocked });
        }
        const updated = await stores.crews.getById(crewId);
        const members = await stores.crews.getMembers(crewId);

        if (emitter) {
          const broadcastData = serializeCrewWithMembers(updated, members, null);
          delete broadcastData.inviteCode;
          emitter.toCrew(crewId, 'crew:updated', broadcastData);
        }

        log.info('crew:updated', { crewId, userId: req.user.userId });
        return sendSuccess(res, serializeCrewWithMembers(updated, members, req.user.userId));
      } catch (error) {
        log.error('crew update failed', { error: (error as NodeJS.ErrnoException).message, crewId: (req.validatedParams as Params)?.crewId });
        return sendError(res, 500, 'Failed to update crew', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // ── DELETE /:crewId — Delete crew (owner only) ──────────────────
  router.delete(
    '/:crewId',
    userAuth,
    rateLimit(5, 'crew-delete'),
    validateParams(schemas.crewIdParams),
    async (req: Request, res: Response) => {
      try {
        const crewId = sanitizeIdentifier((req.validatedParams as Params).crewId, 100);
        if (!crewId) return sendError(res, 400, 'Invalid crew ID', ErrorCodes.INVALID_INPUT);

        const resolved = await resolveCrewOwnership(res, crewId, req.user.userId, 'delete');
        if (!resolved) return;
        const { crew } = resolved;

        const members = await stores.crews.getMembers(crewId);
        if (emitter)
          emitter.toCrew(crewId, 'crew:deleted', {
            crewId,
            festivalId: crew.festivalId,
            deletedBy: req.user.userId,
          });
        // H1: force every remaining member's still-connected socket(s) out of the
        // crew room so they stop receiving live location/SOS/status broadcasts for
        // a crew that's about to vanish and can no longer inject into it. Mirrors
        // kick/leave (routes/crew-members.ts) and admin whole-crew delete
        // (routes/admin-bulk.ts). Must run BEFORE the cascade, while the room
        // still holds its sockets.
        await evictAllFromCrewRoom(crewId);

        await stores.crews.delete(crewId);
        deps.emitPresence?.(crew.festivalId, io);

        crewNotify?.toUsers({
          crewId,
          crewName: crew.name,
          userIds: members.map((m: any) => m.userId).filter((id: string) => id !== req.user.userId),
          kind: 'member',
          gone: true,
          text: `${crew.name} was deleted by its owner.`,
        });

        log.info('crew:deleted', { crewId, festivalId: crew.festivalId, userId: req.user.userId });
        return sendSuccess(res, { success: true });
      } catch (error) {
        log.error('crew delete failed', { error: (error as NodeJS.ErrnoException).message, crewId: (req.validatedParams as Params)?.crewId });
        return sendError(res, 500, 'Failed to delete crew', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  return router;
}
