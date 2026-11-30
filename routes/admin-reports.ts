// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
/**
 * Admin view of member reports. Mounts: GET /reports, POST /reports/:id/resolve.
 * Items carry usernames, reason, details and crew name; never an email address.
 */
import type { AdminMountArgs } from '../lib/types/admin-ctx.js';
import { AUDIT_ACTIONS } from '../lib/audit-actions.js';
import { createAdminAuditWriter } from '../lib/audit-middleware.js';

export default function mountAdminReportRoutes({ router, deps, ctx }: AdminMountArgs<'adminWriteLimit'>): void {
  const { log, setNoStore, sendSuccess, sendError, ErrorCodes, adminAuth, getRequestIp, stores, schemas, validate, validateQuery, validateParams } = deps;
  const { adminWriteLimit } = ctx;
  const writeAdminAudit = createAdminAuditWriter({ stores, log, getRequestIp });

  router.get('/reports', adminAuth, validateQuery(schemas.adminReportList), async (req: any, res: any) => {
    try {
      setNoStore(res);
      const { status, cursor, limit } = req.validatedQuery;
      return sendSuccess(res, await stores.moderation.listReports({ status, cursor, limit }));
    } catch (error: any) {
      log.error('admin reports list failed', { error: error.message });
      return sendError(res, 500, 'Failed to list reports', ErrorCodes.INTERNAL_ERROR);
    }
  });

  router.post('/reports/:id/resolve', adminAuth, adminWriteLimit, validateParams(schemas.reportIdParams), validate(schemas.adminReportResolve), async (req: any, res: any) => {
    try {
      const { id } = req.validatedParams;
      const { status, note } = req.validatedBody;
      const resolved: any = await stores.moderation.resolveReport({ id, status, note: note ?? null, adminId: req.user.userId });
      if (!resolved) {
        await writeAdminAudit(req, res, { action: AUDIT_ACTIONS.REPORT_RESOLVED, targetType: 'report', targetId: id, details: { reportId: id, status }, status: 'failure' });
        return sendError(res, 409, 'That report is missing or already resolved.', ErrorCodes.ALREADY_EXISTS);
      }
      await writeAdminAudit(req, res, {
        action: AUDIT_ACTIONS.REPORT_RESOLVED,
        targetType: 'user',
        targetId: resolved.reportedUserId ?? id,
        details: { reportId: id, status },
      });
      return sendSuccess(res, { id, status });
    } catch (error: any) {
      log.error('admin report resolve failed', { error: error.message });
      return sendError(res, 500, 'Failed to resolve the report', ErrorCodes.INTERNAL_ERROR);
    }
  });
}
