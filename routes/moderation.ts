// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { crewNameOf } from '../lib/helpers/crew-name';
import { sendReportNoticeEmail } from '../lib/moderation-email';
import { isSosActive } from '../lib/sos-state';
import type { RouteDeps } from '../lib/types';

/**
 * Report and block another member. Mounted at /api/v1/moderation.
 *   POST   /reports        { reportedUserId, crewId, reason, details? }  both users must be in the crew
 *   POST   /set-reports    { festivalId, setId, reason, details? }  a problem with a set; same queue and notice
 *   POST   /blocks         { userId }   idempotent
 *   DELETE /blocks/:userId              idempotent
 *   GET    /blocks
 * Online only: none of these paths is in the offline queue. A mail failure never fails a report, and
 * `details` is never logged.
 */
export default function createModerationRoutes(deps: RouteDeps) {
  const { log, config, userAuth, sanitizeIdentifier, sendSuccess, sendError, ErrorCodes, rateLimit, stores, schemas, validate, validateParams, getUserById, redis } = deps as any;
  const sendNotice = (deps as any).sendReportNoticeEmail ?? sendReportNoticeEmail;
  const router = Router();

  /** A live share caches who to leave out; a block change must reach it. Never fails the request. */
  async function clearBlockCache(userId: string) {
    try {
      await deps.emitter?.clearBlockCache(userId);
    } catch (error: any) {
      log.warn('moderation:block-cache-clear-failed', { error: error?.message });
    }
  }

  /**
   * The clear of an SOS skips the members the raiser blocked, so an alert that the blocked member already sees must go now.
   * It looks like the raiser's own clear, and only the blocked member gets it. Never fails the request.
   */
  async function hideActiveSos(blocker: any, blockedId: string) {
    try {
      const { userId } = blocker;
      for (const { id: crewId } of await stores.crews.listByUser(userId)) {
        if (!(await isSosActive(redis, crewId, userId)) || !(await stores.crews.getMember(crewId, blockedId))) continue;
        deps.emitter?.toRoom('user:' + blockedId, 'sos:cleared', {
          _v: 1,
          crewId,
          userId,
          clearedBy: crewNameOf(blocker, 'A crew member'),
          clearedById: userId,
          clearedAt: new Date().toISOString(),
        });
      }
    } catch (error: any) {
      log.warn('moderation:block-sos-hide-failed', { error: error?.message });
    }
  }

  router.post('/reports', userAuth, rateLimit(10, 'moderation-report'), validate(schemas.reportCreate), async (req: any, res: any) => {
    try {
      const reporterId = req.user.userId;
      const { reason, details } = req.validatedBody;
      const reportedUserId = sanitizeIdentifier(req.validatedBody.reportedUserId);
      const crewId = sanitizeIdentifier(req.validatedBody.crewId);
      if (reportedUserId === reporterId) return sendError(res, 400, 'You cannot report yourself.', ErrorCodes.INVALID_INPUT);

      const [callerMember, targetMember] = await Promise.all([stores.crews.getMember(crewId, reporterId), stores.crews.getMember(crewId, reportedUserId)]);
      if (!callerMember || !targetMember) return sendError(res, 403, 'You can only report a member of a crew you are in.', ErrorCodes.FORBIDDEN);

      const [crew, reporter, reported] = await Promise.all([stores.crews.getById(crewId), getUserById(reporterId), getUserById(reportedUserId)]);
      if (!reported) return sendError(res, 404, 'That member was not found.', ErrorCodes.NOT_FOUND);

      const report = {
        id: `rep-${randomUUID()}`,
        reporterId,
        reportedUserId,
        reporterUsername: reporter?.username ?? req.user.username ?? '',
        reportedUsername: reported.username,
        crewId,
        crewName: crew?.name ?? '',
        reason,
        details,
      };
      const { id, created } = await stores.moderation.createReport(report);
      if (created) {
        try {
          await sendNotice({ report: { id, reason }, config, log });
        } catch (error: any) {
          log.warn('moderation:report-email-failed', { reportId: id, error: error?.message });
        }
      }
      log.info('moderation:report', { reportId: id, crewId });
      res.status(created ? 201 : 200);
      return sendSuccess(res, { id });
    } catch (error: any) {
      log.error('moderation report error', { error: error.message });
      return sendError(res, 500, 'Failed to send the report', ErrorCodes.INTERNAL_ERROR);
    }
  });

  router.post('/set-reports', userAuth, rateLimit(10, 'moderation-set-report'), validate(schemas.setReportCreate), async (req: any, res: any) => {
    try {
      const reporterId = req.user.userId;
      const { reason, details } = req.validatedBody;
      const festivalId = sanitizeIdentifier(req.validatedBody.festivalId);
      const setId = sanitizeIdentifier(req.validatedBody.setId);
      const result = await stores.moderation.createSetReport({
        id: `rep-${randomUUID()}`,
        reporterId,
        reporterUsername: req.user.username ?? (await getUserById(reporterId))?.username ?? '',
        festivalId,
        setId,
        reason,
        details,
      });
      if (!result) return sendError(res, 404, 'That set was not found.', ErrorCodes.NOT_FOUND);
      if (result.created) {
        try {
          await sendNotice({ report: { id: result.id, reason }, config, log });
        } catch (error: any) {
          log.warn('moderation:report-email-failed', { reportId: result.id, error: error?.message });
        }
      }
      log.info('moderation:set-report', { reportId: result.id, festivalId, setId });
      res.status(result.created ? 201 : 200);
      return sendSuccess(res, { id: result.id });
    } catch (error: any) {
      log.error('moderation set report error', { error: error.message });
      return sendError(res, 500, 'Failed to send the report', ErrorCodes.INTERNAL_ERROR);
    }
  });

  router.post('/blocks', userAuth, rateLimit(30, 'moderation-block'), validate(schemas.blockCreate), async (req: any, res: any) => {
    try {
      const blockedId = sanitizeIdentifier(req.validatedBody.userId);
      if (blockedId === req.user.userId) return sendError(res, 400, 'You cannot block yourself.', ErrorCodes.INVALID_INPUT);
      if (!(await getUserById(blockedId))) return sendError(res, 404, 'That member was not found.', ErrorCodes.NOT_FOUND);
      await stores.moderation.block(req.user.userId, blockedId);
      await Promise.all([clearBlockCache(req.user.userId), hideActiveSos(req.user, blockedId)]);
      return sendSuccess(res, { blocked: true });
    } catch (error: any) {
      log.error('moderation block error', { error: error.message });
      return sendError(res, 500, 'Failed to block the member', ErrorCodes.INTERNAL_ERROR);
    }
  });

  router.delete('/blocks/:userId', userAuth, rateLimit(30, 'moderation-unblock'), validateParams(schemas.blockUserParams), async (req: any, res: any) => {
    try {
      await stores.moderation.unblock(req.user.userId, sanitizeIdentifier(req.validatedParams.userId));
      await clearBlockCache(req.user.userId);
      return sendSuccess(res, { blocked: false });
    } catch (error: any) {
      log.error('moderation unblock error', { error: error.message });
      return sendError(res, 500, 'Failed to unblock the member', ErrorCodes.INTERNAL_ERROR);
    }
  });

  router.get('/blocks', userAuth, rateLimit(60, 'moderation-block-list'), async (req: any, res: any) => {
    try {
      return sendSuccess(res, { blocks: await stores.moderation.listBlocks(req.user.userId, 200) });
    } catch (error: any) {
      log.error('moderation block list error', { error: error.message });
      return sendError(res, 500, 'Failed to list blocked members', ErrorCodes.INTERNAL_ERROR);
    }
  });

  return router;
}
