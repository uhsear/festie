// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { AUDIT_ACTIONS } from '../lib/audit-actions.js';
import { createAdminAuditWriter } from '../lib/audit-middleware.js';
import { sendPublishDecisionEmail } from '../lib/email.js';
import { ENGAGEMENT_MIN_COUNT, organizerAudience } from '../lib/organizer-engagement.js';
import { festivalPublishQuery } from '../lib/schemas/query.js';
import type { Request, Response } from 'express';
import type { RouteDeps } from '../lib/types';
import type { Params, Query } from '../lib/types/app-context';
import { evictCrewRoomSockets } from '../lib/presence.js';

type LifecycleHelpers = {
  isMemberReq: (req: Request) => boolean;
  refusal: (message: string) => { status: number; code: 'FORBIDDEN'; message: string };
  ambiguousNamesOf: (festival: any, req: Request) => Promise<number>;
  invalidateFestivalListCache: () => void;
};

// The festival lifecycle routes: impact, publish, publish/decline, restore and delete. They register on the router of
// routes/festivals.ts, in the order they had there, so every mount and the access-matrix test see one router.
export function registerFestivalLifecycleRoutes(
  router: any,
  deps: RouteDeps,
  { isMemberReq, refusal, ambiguousNamesOf, invalidateFestivalListCache }: LifecycleHelpers,
) {
  const {
    config,
    log,
    festivalAccess,
    requireRecentAuth,
    getFestivalById,
    publishChecklist,
    removeFestivalSockets,
    getRequestIp,
    sendSuccess,
    sendError,
    ErrorCodes,
    rateLimit,
    io,
    stores,
    emitter,
    schemas,
    validate,
    validateQuery,
    validateParams,
    invalidateFestivalCache,
  } = deps;
  const writeAdminAudit = createAdminAuditWriter({ stores, log, getRequestIp });

  /**
   * H1 (festival hard delete): evict members from every `crew:${crewId}` room under a
   * festival before its crews are cascaded away. removeFestivalSockets only
   * drops sockets from the festival-presence room (socket.leave(festivalId)) —
   * it does NOT touch the crew rooms, so without this every connected crew
   * member keeps receiving live location/SOS/status broadcasts for a crew whose
   * festival no longer exists, and keeps a stamped sharingCrewId, until they
   * disconnect. Uses evictCrewRoomSockets from lib/presence.ts.
   *
   * Best-effort: a failure must never fail the HTTP delete (DB rows are already
   * gone / about to go); io may be absent in some test/CLI contexts.
   */
  async function evictFestivalCrewRooms(festivalId: string) {
    if (!io || typeof io.in !== 'function' || !stores.crews?.listByFestival) return;
    try {
      const crews: { id: string }[] = await stores.crews.listByFestival(festivalId);
      const crewIds = crews.map((crew) => crew?.id).filter(Boolean);
      // Together, not in turn: in a Redis outage every eviction waits for its timeout, and the HTTP delete waits for them all.
      const evictions = await Promise.allSettled(crewIds.map(async (crewId) => {
        emitter.toCrew(crewId, 'crew:deleted', { crewId, festivalId });
        await evictCrewRoomSockets(io, crewId);
      }));
      evictions.forEach((result, i) => {
        if (result.status === 'rejected') log.warn('festival crew room eviction failed', { error: result.reason?.message, festivalId, crewId: crewIds[i] });
      });
    } catch (error) {
      log.warn('festival crew room eviction failed', { error: (error as NodeJS.ErrnoException)?.message, festivalId });
    }
  }

  // How many people, crews and picks lose access if this festival is deleted.
  router.get('/:id/impact', festivalAccess({ action: 'festival.impact' }), validateParams(schemas.genericIdParams), async (req: Request, res: Response) => {
    try {
      const festival = await getFestivalById((req.validatedParams as Params).id);
      if (!festival) return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
      const impact = await stores.festivals.countImpact(festival.id);
      if (!isMemberReq(req)) return sendSuccess(res, impact);
      // An organizer learns who uses a live festival only from ENGAGEMENT_MIN_JOINED joined users up, and no single
      // count under ENGAGEMENT_MIN_COUNT (owner decision 4). A hidden count reads 0.
      const open = organizerAudience(impact.profiles) !== null;
      const shown = (n: number) => (open && n >= ENGAGEMENT_MIN_COUNT ? n : 0);
      return sendSuccess(res, { profiles: open ? impact.profiles : 0, crews: shown(impact.crews), picks: shown(impact.picks) });
    } catch (error) {
      log.error('festival impact failed', { error: (error as NodeJS.ErrnoException).message, festivalId: (req.validatedParams as Params)?.id });
      return sendError(res, 500, 'Failed to count who uses this festival', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // The member who submitted the request, read from the audit row the submit wrote. Null when the row is gone
  // (the log is pruned) or the member has no confirmed email.
  async function requesterEmail(festivalId: string): Promise<string | null> {
    const { rows } = await stores.auditLog.query({ targetId: festivalId, actions: [AUDIT_ACTIONS.FESTIVAL_PUBLISH_REQUESTED], limit: 1 });
    const actorId = rows[0]?.actorId;
    if (!actorId) return null;
    const user = await stores.users.getById(actorId);
    return user?.email && user.emailVerifiedAt ? user.email : null;
  }

  // The owners of an organization, and the member who submitted the request, hear the decision on a publish
  // request by email. Fire and forget: the decision is already saved, so a mail failure only logs.
  function emailDecision(organizationId: string | null | undefined, festivalId: string, festivalName: string, decision: 'approved' | 'declined', note?: string) {
    if (!organizationId) return;
    void (async () => {
      const [organization, owners, requester] = await Promise.all([
        stores.organizations.getById(organizationId),
        stores.organizations.ownerEmails(organizationId),
        requesterEmail(festivalId).catch((err: Error) => {
          log.warn('publish requester lookup failed', { festivalId, error: err.message });
          return null;
        }),
      ]);
      if (!organization) return;
      // A test seam: deps.sendPublishDecisionEmail replaces the mail send.
      const send = deps.sendPublishDecisionEmail ?? sendPublishDecisionEmail;
      const requesterOnly = requester && !owners.some((owner: string) => owner.toLowerCase() === requester.toLowerCase()) ? requester : null;
      const recipients = [...owners.map((to: string) => ({ to, recipientRole: 'owner' })), ...(requesterOnly ? [{ to: requesterOnly, recipientRole: 'requester' }] : [])];
      for (const { to, recipientRole } of recipients) {
        await send({ to, recipientRole, organizationName: organization.name, festivalName, decision, note, config, log });
      }
    })().catch((err: Error) => log.warn('publish decision email failed', { organizationId, error: err.message }));
  }

  const noRequestWaiting = (res: Response) => sendError(res, 409, 'No review request is waiting for this festival.', ErrorCodes.CONFLICT);

  // Publish a draft once the checklist has no 'todo' item. There is no unpublish:
  // it would cut off attendees with picks. Delete and Restore cover mistakes.
  // An admin publishes any festival and so approves a request. An organization publishes its own only once Festie
  // has verified it (owner decision 8); every other organization submits for review instead.
  // The review queue sends ?review=1, so a stale queue cannot publish a draft whose request is gone.
  router.post(
    '/:id/publish',
    festivalAccess({
      action: 'publish.direct',
      allow: (_req, _festival, membership) =>
        membership.verified ? true : refusal('Festie checks the first publish of your organization. Submit this festival for review.'),
    }),
    rateLimit(10, 'festival-publish'),
    validateParams(schemas.genericIdParams),
    validateQuery(festivalPublishQuery),
    async (req: Request, res: Response) => {
      try {
        const festival = await getFestivalById((req.validatedParams as Params).id);
        if (!festival) return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
        const checklist = publishChecklist(config, festival, { ambiguousNames: await ambiguousNamesOf(festival, req) });
        if (festival.publishedAt) return sendSuccess(res, { publishedAt: festival.publishedAt, checklist });
        const byAdmin = !isMemberReq(req);
        // Read before the publish, which clears the request.
        const waiting = byAdmin && !!(await stores.festivalReview?.reviewState?.(festival.id))?.requestedAt;
        const review = byAdmin && (req.validatedQuery as Query | undefined)?.review === '1';
        if (review && !waiting) return noRequestWaiting(res);
        if (checklist.some((item: any) => item.status === 'todo')) {
          return sendError(res, 409, 'Finish the checklist before you publish.', ErrorCodes.PUBLISH_BLOCKED, {
            checklist,
          });
        }
        const userId = req.user?.userId ?? null;
        const row = review
          ? await stores.festivals.publish(festival.id, userId, { requestedOnly: true })
          : await stores.festivals.publish(festival.id, userId);
        if (!row && review) return noRequestWaiting(res);
        if (!row) return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
        invalidateFestivalCache();
        invalidateFestivalListCache();
        await writeAdminAudit(req, res, {
          action: AUDIT_ACTIONS.FESTIVAL_PUBLISHED,
          targetType: 'festival',
          targetId: festival.id,
          details: {
            name: festival.name,
            warnings: checklist.filter((item: any) => item.status === 'warn').map((item: any) => item.key),
          },
        });
        log.info('festival:published', { festivalId: festival.id, name: festival.name });
        emitter.festivalCreated({ id: festival.id, name: festival.name });
        if (waiting) emailDecision((req as any).organizationId, festival.id, festival.name, 'approved');
        return sendSuccess(res, { publishedAt: row.publishedAt, checklist });
      } catch (error) {
        log.error('festival publish failed', { error: (error as NodeJS.ErrnoException).message, festivalId: (req.validatedParams as Params)?.id });
        return sendError(res, 500, 'Failed to publish festival', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // Decline a publish request with a note the organization's owners read. The festival stays a draft, and
  // submitting again clears the note. Only a platform admin: the manage mount does not list this route.
  router.post(
    '/:id/publish/decline',
    festivalAccess({ action: 'publish.decide' }),
    rateLimit(10, 'festival-publish-decline'),
    validateParams(schemas.genericIdParams),
    validate(schemas.publishDecline),
    async (req: Request, res: Response) => {
      try {
        const id = (req.validatedParams as Params).id as string;
        const { note } = req.validatedBody as { note: string };
        const declined = await stores.festivalReview.declinePublish(id, note);
        if (!declined) {
          const festival = await getFestivalById(id);
          if (!festival) return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
          return noRequestWaiting(res);
        }
        await writeAdminAudit(req, res, { action: AUDIT_ACTIONS.FESTIVAL_PUBLISH_DECLINED, targetType: 'festival', targetId: id, details: { name: declined.name, note } });
        log.info('festival:publish-declined', { festivalId: id });
        emailDecision(declined.organizationId, id, declined.name, 'declined', note);
        return sendSuccess(res, { declined: true });
      } catch (error) {
        log.error('festival publish decline failed', { error: (error as NodeJS.ErrnoException).message, festivalId: (req.validatedParams as Params)?.id });
        return sendError(res, 500, 'Failed to decline the request', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // Bring a soft-deleted festival back. It keeps its published state.
  router.post(
    '/:id/restore',
    festivalAccess({ action: 'festival.restore' }),
    rateLimit(10, 'festival-restore'),
    validateParams(schemas.genericIdParams),
    async (req: Request, res: Response) => {
      try {
        const id = (req.validatedParams as Params).id as string;
        const row = await stores.festivals.restore(id, req.user?.userId ?? null);
        if (!row) return sendError(res, 404, 'This festival is not in Deleted.', ErrorCodes.NOT_FOUND);
        invalidateFestivalCache();
        invalidateFestivalListCache();
        const festival = await getFestivalById(id);
        const name = festival?.name ?? '';
        await writeAdminAudit(req, res, { action: AUDIT_ACTIONS.FESTIVAL_RESTORED, targetType: 'festival', targetId: id, details: { name } });
        log.info('festival:restored', { festivalId: id, name });
        const published = !!row.publishedAt;
        if (published) emitter.festivalCreated({ id, name });
        return sendSuccess(res, { id, published });
      } catch (error) {
        log.error('festival restore failed', { error: (error as NodeJS.ErrnoException).message, festivalId: (req.validatedParams as Params)?.id });
        return sendError(res, 500, 'Failed to restore festival', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // Archive a festival now, or bring it back to the main list. Archived is not deleted: the festival stays readable
  // and read-only (lib/archived-guard.ts). An unarchive also exempts the festival from the auto-archive job, so it
  // stays active until an admin archives it again.
  for (const [path, archived] of [['archive', true], ['unarchive', false]] as const) {
    router.post(
      `/:id/${path}`,
      festivalAccess({ action: 'festival.archive' }),
      rateLimit(10, `festival-${path}`),
      requireRecentAuth,
      validateParams(schemas.genericIdParams),
      async (req: Request, res: Response) => {
        try {
          const id = (req.validatedParams as Params).id as string;
          const row = await stores.festivals.setArchived(id, archived);
          if (!row) return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
          invalidateFestivalCache();
          invalidateFestivalListCache();
          const festival = await getFestivalById(id);
          await writeAdminAudit(req, res, { action: archived ? AUDIT_ACTIONS.FESTIVAL_PAST_ARCHIVED : AUDIT_ACTIONS.FESTIVAL_UNARCHIVED, targetType: 'festival', targetId: id, details: { name: festival?.name ?? null } });
          log.info(`festival:${path}d`, { festivalId: id });
          return sendSuccess(res, { id, archivedAt: row.archivedAt });
        } catch (error) {
          log.error(`festival ${path} failed`, { error: (error as NodeJS.ErrnoException).message, festivalId: (req.validatedParams as Params)?.id });
          return sendError(res, 500, `Failed to ${path} festival`, ErrorCodes.INTERNAL_ERROR);
        }
      },
    );
  }

  // P3.18: Soft-delete (default). Pass ?hard=true for permanent removal.
  router.delete(
    '/:id',
    festivalAccess({
      action: 'festival.delete',
      // A member may delete a draft softly. A live festival and a permanent delete stay with Festie.
      allow: (req, festival) => {
        if (festival.publishedAt) return refusal('Only Festie can delete a festival that is live. Contact Festie.');
        if (req.query?.hard === 'true') return refusal('Only Festie can delete a festival permanently.');
        return true;
      },
    }),
    rateLimit(5, 'festival-delete'),
    requireRecentAuth,
    validateParams(schemas.genericIdParams),
    validateQuery(schemas.festivalDeleteQuery),
    async (req: Request, res: Response) => {
      try {
        const festival = await getFestivalById((req.validatedParams as Params).id);
        if (!festival) return sendError(res, 404, 'Festival not found', ErrorCodes.NOT_FOUND);
        const festivalId = festival.id;
        const hardDelete = (req.validatedQuery as Query).hard === 'true';

        if (hardDelete) {
          // H1: on hard delete, evict crew-room sockets BEFORE the cascade, while
          // listByFestival can still resolve the crews. Soft delete keeps the crews
          // (still readable and joinable) for restore, so their rooms stay intact.
          // removeFestivalSockets below only clears the festival-presence room.
          await evictFestivalCrewRooms(festivalId);
          // Hard delete: permanently remove all data (including crew children)
          // inside a single transaction. Migration 031 changed all festival FKs
          // from CASCADE to RESTRICT, so hardDelete deletes child rows
          // explicitly in dependency order.
          await stores.festivals.hardDelete(festivalId);
        } else {
          // Soft-delete: mark as deleted, preserve data for potential restore
          await stores.festivals.softDelete(festivalId);
        }
        invalidateFestivalCache();

        await removeFestivalSockets(festivalId, io);
        invalidateFestivalListCache();
        await writeAdminAudit(req, res, {
          action: hardDelete ? AUDIT_ACTIONS.FESTIVAL_PURGED : AUDIT_ACTIONS.FESTIVAL_DELETED,
          targetType: 'festival',
          targetId: festivalId,
          details: { name: festival.name },
        });
        log.info('admin:delete-festival', {
          festivalId,
          festivalName: festival.name,
          hard: hardDelete,
          ip: getRequestIp(req),
        });
        emitter.festivalDeleted({ id: festivalId });
        return sendSuccess(res, { success: true, softDeleted: !hardDelete });
      } catch (error) {
        log.error('festival delete failed', { error: (error as NodeJS.ErrnoException).message, festivalId: (req.validatedParams as Params)?.id });
        return sendError(res, 500, 'Failed to delete festival', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );
}
