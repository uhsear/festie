// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
//
// AUDIT FIX (2026-04-14, DEFERRED FIX AGENT 1):
//   Added per-email password-reset limiter (`passwordResetRateLimit`) to
//   `/users/:id/reset-link` alongside the existing `adminWriteLimit`. Preserves
//   Agent E's earlier edits:
//     - PUBLIC_ORIGIN throw on /users/:id/reset-link (lines guarded below)
//   Also owns GET /festivals/:id/set-engagement (per-set picks and reminders).
//
// AUDIT FIX (2026-04-14, DEFERRED FIX AGENT 6):
//   Split 716-line file into four modules. This file now owns the dashboard
//   routes and delegates user/role, audit, and bulk/crew moderation routes to
//   sibling modules.
//
//   Sub-routers mounted here (in original declaration order):
//     ./admin-users.js   → /users, /users/:id/roles, /users/:id/reset-link,
//                          /users/:id/reset-password, /users/:id
//     ./admin-audit.js   → /audit
//     ./admin-bulk.js    → /bulk/*, /crews, /crews/:id(/members(/:userId)?)?
//
//   Agent 1's passwordResetRateLimit is constructed here and passed via `ctx`
//   so admin-users.js can attach it to the reset routes.
import { createPasswordResetRateLimit } from '../lib/rate-limiting.js';
import { parsePageParams, paginateArray } from '../lib/pagination.js';
import mountAdminUserRoutes from './admin-users.js';
import mountAdminAuditRoutes from './admin-audit.js';
import mountAdminBulkRoutes from './admin-bulk.js';
import mountAdminPolicyNoticeRoutes from './admin-policy-notice.js';
import mountAdminReportRoutes from './admin-reports.js';
import { recentRequestTotals } from '../lib/recent-requests.js';
import { festivalExistsOr404 } from '../lib/helpers/festival-exists.js';
import type { Router } from 'express';
import type { Request, Response } from 'express';
import type { RouteDeps } from '../lib/types';
import type { Query } from '../lib/types/app-context';

export default function createAdminRoutes(deps: RouteDeps): Router {
  const {
    express,
    config,
    log,
    setNoStore,
    sendSuccess,
    sendError,
    ErrorCodes,
    adminAuth,
    io,
    stores,
    rateLimit,
    schemas,
    validateQuery,
  } = deps;

  const router = express.Router();
  const adminWriteLimit = rateLimit(config.ADMIN_WRITE_RATE_LIMIT_MAX, 'admin-write');
  const passwordResetRateLimit = createPasswordResetRateLimit(config, {
    log,
    sendError,
    ErrorCodes,
    redis: deps.redis,
    paramKey: 'id',
  });

  // One place adds the display fields to audit rows, so the dashboard, the audit list and
  // the user detail page show the same actor names. An unknown actor falls back to its id.
  const enrichAuditEntries = async (rows: any[]) => {
    const actorIds = [...new Set<string>(rows.map((r: any) => r.actorId).filter(Boolean))];
    const users: Map<string, any> = await stores.users.getByIds(actorIds);
    // A row about an organization or a festival can carry its id only; the admin reads the name.
    const namelessIds = (types: string[]) => [
      ...new Set<string>(rows.filter((r: any) => types.includes(r.targetType) && r.targetId && !r.details?.name).map((r: any) => r.targetId)),
    ];
    const organizationIds = namelessIds(['organization']);
    const organizationNames = organizationIds.length > 0 ? await stores.organizations.namesByIds(organizationIds) : new Map<string, string>();
    // The generic middleware names the type after the route: 'festivals' for a save, 'import-lineup' for an import.
    const festivalTypes = ['festival', 'festivals', 'import-lineup'];
    const festivalIds = namelessIds(festivalTypes);
    const festivalNames = festivalIds.length > 0 ? await stores.festivals.namesByIds(festivalIds) : new Map<string, string>();
    return rows.map((row: any) => ({
      ...row,
      actorUsername: users.get(row.actorId)?.username || row.actorId,
      // The generic middleware writes targetType 'unknown' for routes it cannot name; a label would just say "unknown".
      targetLabel:
        row.targetType === 'unknown'
          ? null
          : row.details?.targetUsername ||
            row.details?.name ||
            (row.targetType === 'organization' && organizationNames.get(row.targetId)) ||
            (festivalTypes.includes(row.targetType) && festivalNames.get(row.targetId)) ||
            `${row.targetType} ${row.targetId ?? ''}`.trim(),
    }));
  };

  // POST /login, /verify, /logout removed — admin auth is role-based via user session (v2.1)

  // ── GET /dashboard — aggregated stats for admin dashboard ────────────
  router.get('/dashboard', adminAuth, async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const mem = process.memoryUsage();
      const pgPool = stores.pool;
      const poolStats = pgPool
        ? {
            totalCount: pgPool.totalCount,
            idleCount: pgPool.idleCount,
            waitingCount: pgPool.waitingCount,
          }
        : null;

      const [userCount, festivalCount, profileCounts, recentActivity] = await Promise.all([
        stores.users.count(),
        stores.festivals.count(),
        stores.profiles.countAll(),
        stores.auditLog.query({ limit: 20, actorType: 'admin' }).then(({ rows }: any) => rows),
      ]);

      // The dashboard shows no network details, so those stay on the audit page.
      const dashboardActivity = (await enrichAuditEntries(recentActivity)).map(
        ({ ip: _ip, userAgent: _userAgent, detailsJson: _detailsJson, ...entry }: any) => entry,
      );

      return sendSuccess(res, {
        stats: {
          users: userCount,
          festivals: festivalCount,
          profiles: profileCounts.profiles,
          picks: profileCounts.picks,
        },
        health: {
          uptime: Math.round(process.uptime()),
          memory: {
            rss: Math.round(mem.rss / 1024 / 1024),
            heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
            heapTotal: Math.round(mem.heapTotal / 1024 / 1024),
          },
          database: poolStats,
          connections: io.engine?.clientsCount || 0,
          onlineRooms: deps.state.onlineUsers.size,
          recent: recentRequestTotals(deps.state?.metrics),
        },
        recentActivity: dashboardActivity,
      });
    } catch (error) {
      log.error('admin dashboard load failed', { error: (error as NodeJS.ErrnoException).message });
      return sendError(res, 500, 'Failed to load dashboard', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // Mount sibling route modules in original declaration order.
  // Declaration order matters only because Express matches in the order
  // registered — all paths here are unique so order-reshuffling within a
  // single router is safe, but we preserve the original order to make diffs
  // trivial to audit.
  const ctx = {
    adminWriteLimit,
    passwordResetRateLimit,
    parsePageParams,
    paginateArray,
    enrichAuditEntries,
  };
  mountAdminUserRoutes({ router, deps, ctx }); // /users, /users/:id/*
  mountAdminAuditRoutes({ router, deps, ctx }); // /audit
  mountAdminBulkRoutes({ router, deps, ctx }); // /bulk/*, /crews*
  mountAdminPolicyNoticeRoutes({ router, deps, ctx }); // /policy-notice
  mountAdminReportRoutes({ router, deps, ctx }); // /reports

  // ── GET /growth — read-only growth report: sign-ups by ref, follows, and people reached by news pushes, emails and held pushes ──
  // Every ref count is a floor: mobile sign-ups and visitors who cleared storage carry no ref.
  router.get('/growth', adminAuth, validateQuery(schemas.adminRefCountsQuery), async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const growth = await stores.analytics.growth((req.validatedQuery as Query).days as number);
      const newsBy = (channel: string) =>
        growth.news.filter((row: any) => row.channel === channel).map(({ type, count }: any) => ({ type, count }));
      return sendSuccess(res, {
        days: (req.validatedQuery as Query).days,
        signupsByRef: growth.signups,
        followsPerDay: growth.followsPerDay,
        followers: growth.followers,
        newsPushes: newsBy('push'),
        newsEmails: newsBy('email'),
        newsHeld: newsBy('held'),
        generatedAt: new Date().toISOString(),
      });
    } catch (error) {
      log.error('admin growth report failed', { error: (error as NodeJS.ErrnoException).message });
      return sendError(res, 500, 'Failed to load the growth report', ErrorCodes.INTERNAL_ERROR);
    }
  });

  // ── GET /festivals/:id/set-engagement — picks and reminders per set ──
  // Reminders live in festival_profiles.reminders_json (no table since migration 013).
  router.get('/festivals/:id/set-engagement', adminAuth, async (req: Request, res: Response) => {
    try {
      setNoStore(res);
      const festivalId = req.params.id;
      if (!(await festivalExistsOr404(res, stores.festivals.exists(festivalId as string)))) return;

      const { picks, reminders } = await stores.analytics.setEngagement(festivalId as string);
      // A Map, because reminder keys come from user data and could be "__proto__".
      const engagement = new Map<string, { picks: number; reminders: number }>();
      for (const row of picks) engagement.set(row.setId, { picks: row.picks, reminders: 0 });
      for (const row of reminders) {
        engagement.set(row.setId, { picks: engagement.get(row.setId)?.picks ?? 0, reminders: row.reminders });
      }
      return sendSuccess(res, Object.fromEntries(engagement));
    } catch (error) {
      log.error('admin set engagement failed', { error: (error as NodeJS.ErrnoException).message, festivalId: req.params.id });
      return sendError(res, 500, 'Failed to load set engagement', ErrorCodes.INTERNAL_ERROR);
    }
  });

  return router;
}
