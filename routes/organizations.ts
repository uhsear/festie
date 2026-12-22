// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * Admin routes for organizations, mounted at /api/v1/admin/organizations behind adminAuth
 * (lib/festival-mounts.ts). Only a platform admin creates or activates an organization, adds an owner,
 * sets verified_at or suspends. Member changes need a recent password, as other destructive admin actions do.
 * The review queue lives here too: publish requests that wait for a decision, and the attendee alerts that an
 * organizer's save held. An admin releases a held alert, which sends it, or discards it (plan-v3 6.2).
 */

import { AUDIT_ACTIONS } from '../lib/audit-actions.js';
import { createAdminAuditWriter } from '../lib/audit-middleware.js';
import { CAP_REACHED } from '../lib/response.js';
import { heldAlertPeople, heldQueueGroup, reconcileHeldAlert } from '../lib/db/stores/festival-review.js';
import { OrganizationError } from '../lib/db/stores/organizations.js';
import { sendOrganizationMemberEmail, sendOrganizationStatusEmail } from '../lib/email.js';

export default function createOrganizationsRoutes(deps: any) {
  const {
    express,
    log,
    config,
    stores,
    emitter,
    festivalAccess,
    schemas,
    validate,
    validateQuery,
    validateParams,
    rateLimit,
    requireRecentAuth,
    createOpaqueId,
    getRequestIp,
    setNoStore,
    sendSuccess,
    sendError,
    ErrorCodes,
  } = deps;

  const router = express.Router();
  const writeAdminAudit = createAdminAuditWriter({ stores, log, getRequestIp });
  const audit = (req: any, res: any, action: string, organizationId: string, details: Record<string, unknown> = {}) =>
    writeAdminAudit(req, res, { action, targetType: 'organization', targetId: organizationId, organizationId, details });

  // A store refusal (missing organization, last owner, duplicate member) keeps its status; anything else is a 500.
  function fail(res: any, error: unknown, what: string) {
    if (error instanceof OrganizationError) return sendError(res, error.status, error.message, ErrorCodes[error.code], error.status === 429 ? CAP_REACHED : null);
    log.error(`${what} failed`, { error: (error as Error).message });
    return sendError(res, 500, `Failed to ${what}`, ErrorCodes.INTERNAL_ERROR);
  }

  const notFound = (res: any) => sendError(res, 404, 'Organization not found.', ErrorCodes.NOT_FOUND);

  router.post('/', rateLimit(20, 'admin-org-create'), validate(schemas.organizationCreate), async (req: any, res: any) => {
    try {
      const { name, kind, website } = req.validatedBody;
      const organization = await stores.organizations.create({
        id: createOpaqueId('org'),
        name,
        kind,
        website: website ?? null,
        status: 'pending',
        createdBy: req.user.userId,
      });
      await audit(req, res, AUDIT_ACTIONS.ORGANIZATION_CREATED, organization.id, { name, kind });
      res.status(201);
      return sendSuccess(res, organization);
    } catch (error) {
      return fail(res, error, 'create organization');
    }
  });

  router.get('/', rateLimit(60, 'admin-org-list'), validateQuery(schemas.organizationList), async (req: any, res: any) => {
    try {
      setNoStore(res);
      const { status, ownerless } = req.validatedQuery;
      return sendSuccess(res, await stores.organizations.list({ status, ownerless: ownerless === 'true' }));
    } catch (error) {
      return fail(res, error, 'list organizations');
    }
  });

  // What waits for an admin: publish requests (decide with POST /admin/festivals/:id/publish or .../publish/decline)
  // and held attendee alerts, plus what members changed on live festivals lately. Declared before '/:id', which would take 'review-queue' for an organization id.
  router.get('/review-queue', rateLimit(60, 'admin-review-queue'), async (_req: any, res: any) => {
    try {
      setNoStore(res);
      const [requests, heldGroups, recentEdits] = await Promise.all([
        stores.festivalReview.reviewQueue(),
        stores.festivalReview.listHeld(),
        stores.festivalReview.recentOrganizerEdits(),
      ]);
      // One festival at a time, so a long queue does not take every pool connection.
      const held = [];
      for (const group of heldGroups) held.push(heldQueueGroup(group, await stores.festivals.getById(group.festivalId)));
      return sendSuccess(res, { requests, held, recentEdits });
    } catch (error) {
      return fail(res, error, 'load the review queue');
    }
  });

  // Sends the held alerts of a festival once. The delete is the claim, so a second press finds nothing.
  router.post(
    '/held-alerts/:festivalId/release',
    festivalAccess({ action: 'alert.release', param: 'festivalId' }),
    rateLimit(10, 'admin-held-release'),
    async (req: any, res: any) => {
      try {
        const festivalId = req.festivalId;
        const { rows, alert: claimed } = await stores.festivalReview.claimHeld(festivalId);
        if (rows === 0) return sendError(res, 404, 'No alerts are held for this festival.', ErrorCodes.NOT_FOUND);
        const festival = claimed ? await stores.festivals.getById(festivalId) : null;
        const alert = reconcileHeldAlert(claimed, festival);
        const released = alert?.changes.length ?? 0;
        const people = alert ? heldAlertPeople(alert) : 0;
        if (alert) {
          // The rows were deleted to claim them, so a send that failed as a whole puts them back for another try.
          const result = await emitter.scheduleChanged({ festival, ...alert });
          if (result?.ok === false) {
            await stores.festivalReview.hold(festivalId, alert);
            return sendError(res, 503, 'The alerts could not be sent. They are held again. Try again in a few minutes.', ErrorCodes.SERVICE_UNAVAILABLE);
          }
        }
        await writeAdminAudit(req, res, {
          action: AUDIT_ACTIONS.FESTIVAL_ALERT_RELEASED,
          targetType: 'festival',
          targetId: festivalId,
          details: { held: rows, sent: released, people },
        });
        return sendSuccess(res, { released, people });
      } catch (error) {
        return fail(res, error, 'send the held alerts');
      }
    },
  );

  // Drops the held alerts without sending them.
  router.delete(
    '/held-alerts/:festivalId',
    festivalAccess({ action: 'alert.release', param: 'festivalId' }),
    rateLimit(10, 'admin-held-discard'),
    async (req: any, res: any) => {
      try {
        const { rows } = await stores.festivalReview.claimHeld(req.festivalId);
        if (rows === 0) return sendError(res, 404, 'No alerts are held for this festival.', ErrorCodes.NOT_FOUND);
        await writeAdminAudit(req, res, {
          action: AUDIT_ACTIONS.FESTIVAL_ALERT_DISCARDED,
          targetType: 'festival',
          targetId: req.festivalId,
          details: { held: rows },
        });
        return sendSuccess(res, { discarded: rows });
      } catch (error) {
        return fail(res, error, 'discard the held alerts');
      }
    },
  );

  router.get('/:id', rateLimit(60, 'admin-org-get'), validateParams(schemas.organizationIdParams), async (req: any, res: any) => {
    try {
      setNoStore(res);
      const { id } = req.validatedParams;
      const organization = await stores.organizations.getById(id);
      if (!organization) return notFound(res);
      const [members, pending, festivals, usage] = await Promise.all([
        stores.organizations.listMembers(id),
        stores.organizations.listPending(id),
        stores.organizations.listFestivals([id]),
        stores.organizations.usage(id),
      ]);
      return sendSuccess(res, { ...organization, members, pending, festivals, usage });
    } catch (error) {
      return fail(res, error, 'load organization');
    }
  });

  // The owners hear a suspension, or the return to active, by email. Fire and forget: the status is already saved,
  // so a mail failure only logs.
  function emailOwnersOfStatus(organizationId: string, organizationName: string, status: string, reason?: string) {
    void (async () => {
      const owners: string[] = await stores.organizations.ownerEmails(organizationId);
      // A test seam: deps.sendOrganizationStatusEmail replaces the mail send.
      const send = deps.sendOrganizationStatusEmail ?? sendOrganizationStatusEmail;
      for (const to of owners) await send({ to, organizationName, status, reason, config, log });
    })().catch((error: Error) => log.warn('organization status email failed', { organizationId, error: error.message }));
  }

  router.put(
    '/:id/status',
    rateLimit(30, 'admin-org-write'),
    validateParams(schemas.organizationIdParams),
    validate(schemas.organizationStatus),
    async (req: any, res: any) => {
      try {
        const { id } = req.validatedParams;
        const { status, reason } = req.validatedBody;
        // The prior status only decides whether to send mail, so a failed lookup must not block the change.
        let lookupFailed = false;
        const before = await stores.organizations.getById(id).catch((error: Error) => {
          lookupFailed = true;
          log.error('organization status lookup failed', { organizationId: id, error: error.message });
          return null;
        });
        const organization = await stores.organizations.setStatus(id, status);
        if (!organization) return notFound(res);
        await audit(
          req,
          res,
          status === 'active' ? AUDIT_ACTIONS.ORGANIZATION_ACTIVATED : AUDIT_ACTIONS.ORGANIZATION_SUSPENDED,
          id,
          reason ? { reason } : {},
        );
        if (!lookupFailed && before?.status !== status) emailOwnersOfStatus(id, organization.name, status, reason);
        return sendSuccess(res, organization);
      } catch (error) {
        return fail(res, error, 'change organization status');
      }
    },
  );

  // Moves an existing festival into this organization, or hands it back to the platform. The festival keeps its data and
  // publish state. Only an admin may, because it gives a live festival to new editors. Each move is audited with both owners.
  async function moveFestival(req: any, res: any, festivalId: string, target: string | null, from?: string) {
    const moved = await stores.organizations.transferFestival(festivalId, target, from);
    deps.invalidateFestivalCache?.();
    deps.invalidateFestivalListCache?.();
    await writeAdminAudit(req, res, {
      action: AUDIT_ACTIONS.FESTIVAL_TRANSFERRED,
      targetType: 'festival',
      targetId: festivalId,
      organizationId: target ?? moved.from ?? undefined,
      details: moved,
    });
    return sendSuccess(res, { festivalId, ...moved });
  }

  router.post(
    '/:id/festivals',
    rateLimit(30, 'admin-org-write'),
    requireRecentAuth,
    validateParams(schemas.organizationIdParams),
    validate(schemas.organizationTransfer),
    async (req: any, res: any) => {
      try {
        return await moveFestival(req, res, req.validatedBody.festivalId, req.validatedParams.id);
      } catch (error) {
        return fail(res, error, 'move the festival');
      }
    },
  );

  router.delete(
    '/:id/festivals/:festivalId',
    rateLimit(30, 'admin-org-write'),
    requireRecentAuth,
    validateParams(schemas.organizationFestivalParams),
    async (req: any, res: any) => {
      try {
        return await moveFestival(req, res, req.validatedParams.festivalId, null, req.validatedParams.id);
      } catch (error) {
        return fail(res, error, 'hand the festival back');
      }
    },
  );

  router.put(
    '/:id/verified',
    rateLimit(30, 'admin-org-write'),
    validateParams(schemas.organizationIdParams),
    validate(schemas.organizationVerified),
    async (req: any, res: any) => {
      try {
        const { id } = req.validatedParams;
        const { verified } = req.validatedBody;
        const organization = await stores.organizations.setVerified(id, verified);
        if (!organization) return notFound(res);
        await audit(req, res, verified ? AUDIT_ACTIONS.ORGANIZATION_VERIFIED : AUDIT_ACTIONS.ORGANIZATION_UNVERIFIED, id);
        return sendSuccess(res, organization);
      } catch (error) {
        return fail(res, error, 'change organization verification');
      }
    },
  );

  // A confirmed account joins at once. Any other address is stored as pending and claimed through GET /manage/me.
  router.post(
    '/:id/members',
    rateLimit(30, 'admin-org-write'),
    requireRecentAuth,
    validateParams(schemas.organizationIdParams),
    validate(schemas.organizationMemberAdd),
    async (req: any, res: any) => {
      try {
        const { id } = req.validatedParams;
        const { email, role } = req.validatedBody;
        const added = await stores.organizations.addByEmail(id, email, role, req.user.userId);
        if (added.kind === 'member') {
          await audit(req, res, AUDIT_ACTIONS.ORGANIZATION_MEMBER_ADDED, id, { userId: added.userId, role, via: 'admin' });
        } else {
          await audit(req, res, AUDIT_ACTIONS.ORGANIZATION_PENDING_MEMBER_ADDED, id, { email, role });
        }
        // The person hears about /manage from the same fixed-template email an owner's add sends. A failed mail only logs.
        let emailed = false;
        try {
          const organization = await stores.organizations.getById(id);
          // A test seam: deps.sendOrganizationMemberEmail replaces the mail send.
          const send = deps.sendOrganizationMemberEmail ?? sendOrganizationMemberEmail;
          emailed = !!(await send({ to: email, organizationName: organization?.name, role, config, log }));
        } catch (error) {
          log.warn('admin member email failed', { error: (error as Error).message });
        }
        res.status(201);
        return sendSuccess(res, { ...added, emailed });
      } catch (error) {
        return fail(res, error, 'add member');
      }
    },
  );

  router.put(
    '/:id/members/:userId',
    rateLimit(30, 'admin-org-write'),
    requireRecentAuth,
    validateParams(schemas.organizationMemberParams),
    validate(schemas.organizationMemberRole),
    async (req: any, res: any) => {
      try {
        const { id, userId } = req.validatedParams;
        const { role } = req.validatedBody;
        const changed = await stores.organizations.changeRole(id, userId, role);
        await audit(req, res, AUDIT_ACTIONS.ORGANIZATION_MEMBER_ROLE_CHANGED, id, changed);
        return sendSuccess(res, changed);
      } catch (error) {
        return fail(res, error, 'change member role');
      }
    },
  );

  router.delete(
    '/:id/members/:userId',
    rateLimit(30, 'admin-org-write'),
    requireRecentAuth,
    validateParams(schemas.organizationMemberParams),
    async (req: any, res: any) => {
      try {
        const { id, userId } = req.validatedParams;
        const removed = await stores.organizations.removeMember(id, userId);
        await audit(req, res, AUDIT_ACTIONS.ORGANIZATION_MEMBER_REMOVED, id, removed);
        return sendSuccess(res, removed);
      } catch (error) {
        return fail(res, error, 'remove member');
      }
    },
  );

  router.delete(
    '/:id/pending-members/:email',
    rateLimit(30, 'admin-org-write'),
    requireRecentAuth,
    validateParams(schemas.organizationPendingParams),
    async (req: any, res: any) => {
      try {
        const { id, email } = req.validatedParams;
        if (!(await stores.organizations.removePending(id, email))) {
          return sendError(res, 404, 'No pending member with that email.', ErrorCodes.NOT_FOUND);
        }
        await audit(req, res, AUDIT_ACTIONS.ORGANIZATION_PENDING_MEMBER_REMOVED, id, { email });
        return sendSuccess(res, { email });
      } catch (error) {
        return fail(res, error, 'remove pending member');
      }
    },
  );

  return router;
}
