/**
 * Copyright (c) 2026 Asir Khan. All rights reserved.
 * All Rights Reserved. See the LICENSE file.
 */
/**
 * Festie Server — v3.0.0
 *
 * Orchestrator: creates app context, wires middleware, routes, sockets, and shutdown.
 * See lib/app-context/index.ts for infrastructure setup and utility functions.
 *
 * ARCHITECTURE:
 *   server.ts ─── orchestrator (this file)
 *   lib/app-context/index.ts ─── config, DB, Redis, caches, auth, sessions, utilities
 *   lib/middleware.ts ──── Express middleware (security, CORS, parsing, metrics, rate limits)
 *   lib/socket-setup.ts ─ Socket.IO server, Redis adapter, push notifications
 *   lib/background-tasks.ts + lib/shutdown.ts ── cleanup timers; graceful shutdown
 *   routes/pages.ts ───── static pages, password reset forms, SPA catch-all
 *   routes/*.ts ────────── API route modules (auth, profiles, crews, etc.)
 */

import 'dotenv/config';

import { loadConfig as _loadConfigEarly } from './lib/config';
const _bootConfig = _loadConfigEarly();

/**
 * True for Postgres "relation does not exist" (42P01) errors — the shape
 * the startup token purge hits when it races ahead of the background
 * migration runner (migrations apply async; the purge doesn't await them,
 * see lib/planner-db-pg.ts). Used to keep that benign, self-healing race
 * out of the warn-level boot log.
 */
function isMissingTableError(err: any): boolean {
  return !!err && err.code === '42P01';
}

/**
 * Startup configuration validator.
 * Fails fast on misconfiguration before any middleware/socket/DB init runs.
 * Called immediately after loadConfig() at boot time.
 */
function validateStartupConfig(config: any) {
  const isProd = config.NODE_ENV === 'production';

  // 1. Production requires PUBLIC_ORIGIN (cookies, CORS, absolute links all depend on it)
  if (isProd && !config.PUBLIC_ORIGIN) {
    throw new Error(
      'Startup validation failed: PUBLIC_ORIGIN is required in production. Set it in .env (e.g. https://festie.us).',
    );
  }

  // 2. FCM retry webhook requires an HMAC key to sign payloads
  if (config.FCM_RETRY_WEBHOOK_URL && !config.WEBHOOK_TOKEN_HMAC_KEY) {
    throw new Error('Startup validation failed: WEBHOOK_TOKEN_HMAC_KEY is required when FCM_RETRY_WEBHOOK_URL is set.');
  }

  // 3. Production must not ship weak/default SESSION_SECRET (only enforced when key exists on config).
  // NOTE: SESSION_SECRET keys the HMAC of client IPs in the per-IP login lockout. Rotating it resets those
  // counters. Session tokens are opaque random strings hashed with SHA-256, not signed. See ADR-004.
  if (isProd && Object.prototype.hasOwnProperty.call(config, 'SESSION_SECRET')) {
    if (!config.SESSION_SECRET || config.SESSION_SECRET === 'change-me') {
      throw new Error(
        'Startup validation failed: SESSION_SECRET must be set to a strong random value in production (not empty, not "change-me").',
      );
    }
  }

  // 4. Production sender must be an on-brand festie.us address (never a personal
  //    or off-domain email).
  if (
    isProd &&
    typeof config.EMAIL_FROM === 'string' &&
    config.EMAIL_FROM.trim() !== '' &&
    !config.EMAIL_FROM.includes('@festie.us')
  ) {
    throw new Error(
      'Startup validation failed: EMAIL_FROM must use a festie.us sender address in production (e.g. "Festie <no-reply@festie.us>").',
    );
  }
}

validateStartupConfig(_bootConfig);

// Sentry. Position of this call is NOT what it looks like: this package is
// "type": "module", so every import in this file is hoisted and evaluated
// before any statement here runs. initSentry() therefore always runs AFTER
// express has been imported. @sentry/node 11 injects its tracing channels only
// into modules that load after Sentry.init, so this call alone records no
// Express spans. Error capture still works: setupExpressErrorHandler (below) is
// a plain express error middleware.
//
// Production runs the esbuild bundle (dist/server.js) under plain node, not tsx.
// When PM2 passes `--import ./dist/instrument.js`, that preload initializes
// Sentry before express loads and Express tracing works. Without it, the call
// below is the fallback and behaves as before. initSentry is idempotent across
// the two bundles: this copy adopts the preload's client instead of calling
// Sentry.init again. tests/sentry-preload.test.ts proves both cases.
import { initSentry, sentry } from './lib/sentry';
initSentry({ release: _bootConfig.SENTRY_RELEASE || _bootConfig.APP_VERSION || 'dev' });

import { createAppContext, buildContentSecurityPolicy, collectInlineHashes, loadConfig } from './lib/app-context';
import { configureMiddleware } from './lib/middleware';
import { buildFestivalMounts } from './lib/festival-mounts';
import { createArchivedGuard } from './lib/archived-guard';
import { configureSocketIO } from './lib/socket-setup';
import { createBackgroundTasks } from './lib/background-tasks';
import { createCloseHandler } from './lib/shutdown';
import { startFestivalMapWarmer, prewarmPool } from './lib/boot-warm';
import { createVenueGeocoder, backfillVenueCoords } from './lib/geocode';
import { createReminderScheduler } from './lib/reminder-scheduler';
import { createCrewNotifier } from './lib/notifications/crew-notify';
import { createPollCloser } from './lib/poll-close';
import { createSosRaiser } from './lib/sos-raise';
import { createCheckinScheduler } from './lib/checkin';
import { createAnnouncer } from './lib/announcements';
import { createReengagementTriggers } from './lib/notifications/reengagement';
import { createReengagementQueue } from './lib/notifications/reengagement-queue';
import createPageRoutes from './routes/pages';
import { resolveSpaIndex, serveSpaForMalformedUrl } from './lib/malformed-url';
import { createLogger } from './lib/logger';
import { redactInviteCodePath } from './lib/helpers/sanitize';
import { isLeader, getWorkerId } from './lib/process-role';
import {
  createMetrics,
  metricsMiddleware,
  metricsHandler,
  startMetricsSampler,
  startMetricsListener,
  startReengagementQueueSampler,
} from './lib/metrics';
import express from 'express';
import createAuthRoutes from './routes/auth';
import createEmailAuthRoutes from './routes/email-auth';
import createOAuthRoutes from './routes/oauth';
import createIdentityRoutes from './routes/identities';
import createDiscordOAuthRoutes from './routes/oauth-discord';
import createAccountRoutes from './routes/account';
import createBotRoutes from './routes/bot';
import createAdminRoutes from './routes/admin';
import createArtistsRoutes from './routes/artists';
import createProfileRoutes from './routes/profiles';
import createExportRoutes from './routes/export';
import createNotificationRoutes from './routes/notifications';
import createCrewRoutes from './routes/crews';
import { createInterestConversion } from './lib/lineup';
import createShareRoutes from './routes/share';
import { createRatingsRoutes } from './routes/ratings';
import { createWeatherRoutes } from './routes/weather';
import createExpenseRoutes from './routes/expenses';
import createActivityRoutes from './routes/activity';
import createModerationRoutes from './routes/moderation';
import createCalendarSyncRoutes, { createCalendarFeedRoute } from './routes/calendar-sync';
import createAnalyticsInstallRoutes from './routes/analytics-install';
import createClientMetricsRoutes from './routes/client-metrics';
import createSpotifyRoutes from './routes/spotify';
import createHealthRoutes from './routes/health';
import createSocketHandlers from './routes/socket';
import createDeepLinkRoutes from './routes/deep-links';

import type { Express, Request, Response, NextFunction } from 'express';
import type { AppContext, RouteDeps } from './lib/types/app-context';

const metrics = createMetrics();
const workerId = getWorkerId();

const log = createLogger();

type SocketSetup = ReturnType<typeof configureSocketIO>;

/**
 * Builds the services that sit on top of Socket.IO (re-engagement, reminders, crew
 * notifications, poll closing, check-ins, announcements) and registers each one on
 * `ctx` (read by background tasks and shutdown) and on `deps` (read by route modules).
 */
function wireServices(ctx: AppContext, deps: RouteDeps, { emitter, notificationService }: SocketSetup) {
  const { config, pool, redis } = ctx;

  // M3 re-engagement triggers (event-gated push+email): lineup_drop / crew_reformed / wrap_ready.
  // The executor does the real fan-out (deduped, opt-out/DND-respecting). When Redis
  // is up it's wrapped by a durable BullMQ queue (issue #20) so triggers enqueue and
  // an in-process worker drains them in the background with retries + restart survival;
  // when Redis is down the dispatcher falls back to running the executor inline.
  const reengagementExecutor = createReengagementTriggers({
    stores: ctx.stores,
    config,
    log,
    notificationService,
    redis,
  });
  const reengagementQueue = createReengagementQueue({
    executor: reengagementExecutor,
    log,
    redisUrl: config.REDIS_URL,
    enabled: config.REDIS_ENABLED,
    bullPrefix: `${config.REDIS_PREFIX || ''}bull`,
    promMetrics: metrics,
  });
  if (reengagementQueue) {
    log.info('reengagement: durable queue active (in-process worker)');
    // Start periodic queue-depth sampling (fp_reengagement_queue_depth gauge).
    // _queue is the raw BullMQ Queue instance exposed for instrumentation.
    startReengagementQueueSampler(metrics, reengagementQueue._queue).catch(() => {});
  }
  const reengagement = reengagementQueue || reengagementExecutor;
  deps.reengagement = reengagement;
  deps.reengagementExecutor = reengagementExecutor;
  ctx.reengagement = reengagement; // also exposed to background tasks (wrap_ready sweep)
  ctx.reengagementQueue = reengagementQueue; // for graceful shutdown
  ctx.reengagementExecutor = reengagementExecutor; // inline path for the shutdown sweep

  // Phase 1A: Reminder scheduler for set notifications
  const reminderScheduler = createReminderScheduler({
    pool,
    stores: ctx.stores,
    notificationService,
    log,
    config,
  });
  ctx.reminderScheduler = reminderScheduler;
  deps.emitter = emitter;
  // Turns interest marks on announced acts into picks after any writer that adds sets or names.
  deps.interestConversion = createInterestConversion({ pool, stores: ctx.stores, emitter, log, config });
  const crewNotify = createCrewNotifier({ stores: ctx.stores, notificationService, log, config });
  const pollCloser = createPollCloser({
    stores: ctx.stores,
    emitter,
    crewNotify,
    createOpaqueId: ctx.createOpaqueId,
    log,
  });
  deps.crewNotify = crewNotify;
  ctx.crewNotify = crewNotify;
  deps.pollCloser = pollCloser;
  ctx.pollCloser = pollCloser;
  // Check-in timers: a missed timer raises an SOS through the same code as POST /sos.
  const sosRaiser = createSosRaiser(deps);
  ctx.checkinScheduler = createCheckinScheduler({
    redis,
    stores: ctx.stores,
    raiser: sosRaiser,
    notificationService,
    log,
    config,
  });
  const announcer = createAnnouncer({ stores: ctx.stores, notificationService, config, log });
  deps.announcer = announcer;
  ctx.announcer = announcer;
  // Venue geocoding (OpenStreetMap Nominatim). Off under test so suites make no network calls.
  if (config.NODE_ENV !== 'test') deps.geocodeVenue = createVenueGeocoder({ log }).geocodeVenue;

  return { crewNotify, reengagementQueue };
}

/** Constructs every route module from `deps` and mounts it on the app. Returns the health readiness setter. */
function mountRoutes(app: Express, ctx: AppContext, deps: RouteDeps) {
  const authRoutes = createAuthRoutes(deps);
  const emailAuthRoutes = createEmailAuthRoutes(deps);
  const oauthRoutes = createOAuthRoutes(deps);
  const identityRoutes = createIdentityRoutes(deps);
  const discordOAuthRoutes = createDiscordOAuthRoutes(deps);
  const accountRoutes = createAccountRoutes(deps);
  const botRoutes = createBotRoutes(deps);
  const adminRoutes = createAdminRoutes(deps);
  const artistRoutes = createArtistsRoutes(deps);
  const profileRoutes = createProfileRoutes(deps);
  const exportRoutes = createExportRoutes(deps);
  const notificationRoutes = createNotificationRoutes(deps);
  const crewRoutes = createCrewRoutes(deps);
  const shareRoutes = createShareRoutes(deps);
  const ratingsRoutes = createRatingsRoutes(deps);
  const weatherRoutes = createWeatherRoutes(deps);
  const expenseRoutes = createExpenseRoutes(deps);
  const activityRoutes = createActivityRoutes(deps);
  const moderationRoutes = createModerationRoutes(deps);
  const calendarSyncRoutes = createCalendarSyncRoutes(deps);
  const analyticsInstallRoutes = createAnalyticsInstallRoutes(deps);
  const clientMetricsRoutes = createClientMetricsRoutes(deps);
  const calendarFeedRoutes = createCalendarFeedRoute(deps);
  const spotifyRoutes = createSpotifyRoutes(deps);
  const healthRoutesModule = createHealthRoutes(deps);
  const healthRoutes = healthRoutesModule.router;
  const setHealthReady = healthRoutesModule.setReady;

  // Writes to an archived festival answer 409 before any router sees them (lib/archived-guard.ts).
  app.use('/api/v1', createArchivedGuard(deps));
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/auth', emailAuthRoutes);
  app.use('/api/v1/auth', oauthRoutes);
  app.use('/api/v1/auth', discordOAuthRoutes);
  app.use('/api/v1/auth', identityRoutes);
  app.use('/api/v1/account', accountRoutes);
  app.use('/api/v1/bot', botRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/admin/artists', deps.adminAuth, artistRoutes);
  for (const { prefix, guards, router } of buildFestivalMounts(deps)) app.use(prefix, ...guards, router);
  app.use('/api/v1/profiles', profileRoutes);
  app.use('/api/v1', exportRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  app.use('/api/v1', spotifyRoutes);
  app.use('/api/v1/crews', crewRoutes);
  app.use('/s', shareRoutes);
  app.use('/api/v1/ratings', ratingsRoutes);
  app.use('/api/v1/weather', weatherRoutes);
  app.use('/api/v1', expenseRoutes);
  app.use('/api/v1', activityRoutes);
  app.use('/api/v1/moderation', moderationRoutes);
  app.use('/api/v1', calendarSyncRoutes);
  app.use('/api/v1/analytics', analyticsInstallRoutes);
  // The beacon parser's size error gets the same coded 413 as the JSON parser's.
  app.use(
    '/api/v1/metrics',
    (req: Request, res: Response, next: any) =>
      express.text({ type: '*/*', limit: '2kb' })(req, res, (err: any) => {
        if (err?.type === 'entity.too.large') {
          return ctx.sendError(res, 413, 'Request body too large', ctx.ErrorCodes.INVALID_INPUT);
        }
        next(err);
        return undefined;
      }),
    clientMetricsRoutes,
  );
  app.use(calendarFeedRoutes);

  // Health & metrics (available at both /api/v1 and /api for load balancer probes)
  app.use('/api/v1', healthRoutes);
  app.use('/api', healthRoutes);

  app.use('/api', ((_req: Request, res: Response) => {
    ctx.sendError(res, 404, 'Not found', ctx.ErrorCodes.NOT_FOUND);
  }) as any);

  // Deep linking routes for iOS and Android
  const deepLinkRoutes = createDeepLinkRoutes(deps);
  app.use('/.well-known', deepLinkRoutes);

  // Page routes (join, reset, static pages, SPA catch-all)
  app.use(createPageRoutes(deps));

  return { setHealthReady };
}

interface ErrorFingerprint {
  count: number;
  firstSeen: number;
  message: string;
  path: string;
}

/** Installs the Sentry handler and the final Express error handler, with 5xx log deduplication. */
function installErrorHandling(app: Express, ctx: AppContext) {
  const { config, state } = ctx;
  const _errorFingerprints = new Map<string, ErrorFingerprint>();
  const ERROR_DEDUP_WINDOW = config.ERROR_DEDUP_WINDOW;
  const ERROR_DEDUP_MAX = config.ERROR_DEDUP_MAX;
  const _errorDedupCleanup = setInterval(() => {
    const now = Date.now();
    for (const [fp, entry] of _errorFingerprints) {
      if (now - entry.firstSeen > ERROR_DEDUP_WINDOW) {
        if (entry.count > 1) {
          log.warn('deduplicated error summary', {
            fingerprint: fp,
            count: entry.count,
            message: entry.message,
            path: entry.path,
          });
        }
        _errorFingerprints.delete(fp);
      }
    }
  }, config.ERROR_DEDUP_CLEANUP_INTERVAL_MS);
  _errorDedupCleanup.unref();
  state.timers.push(_errorDedupCleanup);

  sentry.setupExpressErrorHandler(app);

  const spaIndex = resolveSpaIndex(config);
  app.use(((error: any, req: Request, res: Response, _next: NextFunction) => {
    if (serveSpaForMalformedUrl(error, req, res, spaIndex)) {
      log.warn('request error', { error: 'malformed URL encoding', method: req.method, path: redactInviteCodePath(req.path), reqId: (req as any).id, status: 404 });
      return;
    }
    const status = error.status || error.statusCode || 500;

    if (status >= 500) {
      metrics.errorCounter?.inc({ kind: 'http_5xx' });
      const fingerprint = `${status}:${error.message || 'unknown'}`;
      const existing = _errorFingerprints.get(fingerprint);
      if (existing) {
        existing.count += 1;
        if (existing.count % 10 === 0) {
          log.error('unhandled request error (repeated)', {
            error: error.message,
            method: req.method,
            path: redactInviteCodePath(req.path),
            reqId: (req as any).id,
            traceId: (req as any).traceId,
            status,
            repeatCount: existing.count,
          });
        }
      } else {
        if (_errorFingerprints.size >= ERROR_DEDUP_MAX) {
          const oldestKey = _errorFingerprints.keys().next().value;
          _errorFingerprints.delete(oldestKey!);
        }
        _errorFingerprints.set(fingerprint, {
          count: 1,
          firstSeen: Date.now(),
          message: error.message,
          path: redactInviteCodePath(req.path),
        });
        const meta: any = {
          error: error.message,
          method: req.method,
          path: redactInviteCodePath(req.path),
          reqId: (req as any).id,
          traceId: (req as any).traceId,
          status,
          // First occurrence of each 5xx fingerprint carries its stack in every environment.
          stack: error.stack,
        };
        log.error('unhandled request error', meta);
      }
    } else {
      const meta: any = {
        error: error.message,
        method: req.method,
        path: redactInviteCodePath(req.path),
        reqId: (req as any).id,
        traceId: (req as any).traceId,
        status,
      };
      if (config.NODE_ENV !== 'production') meta.stack = error.stack;
      log.warn('request error', meta);
    }

    if (res.headersSent) return;
    const message = status < 500 ? error.message : 'Internal server error';
    const codeMap: Record<number, string> = {
      400: ctx.ErrorCodes.INVALID_INPUT,
      401: ctx.ErrorCodes.AUTH_REQUIRED,
      403: ctx.ErrorCodes.FORBIDDEN,
      404: ctx.ErrorCodes.NOT_FOUND,
      409: ctx.ErrorCodes.VERSION_MISMATCH,
      429: ctx.ErrorCodes.RATE_LIMITED,
    };
    const code = status >= 500 ? ctx.ErrorCodes.INTERNAL_ERROR : codeMap[status] || undefined;
    const details = config.NODE_ENV === 'production' ? null : { stack: error.stack };
    ctx.sendError(res, status, message, code, details);
  }) as any);

}

/** Boot-time DB housekeeping: expired-token purge and venue coordinate backfill (leader instance only). */
function runStartupJobs(ctx: AppContext, deps: RouteDeps) {
  const { pool, config } = ctx;

  // ── Startup token purge ──────────────────────────────────────────
  // Same leader-election guard as the periodic token cleanup in
  // createBackgroundTasks (lib/background-tasks.ts): PM2 sets NODE_APP_INSTANCE to
  // '0'..'N-1', so only instance 0 (or non-cluster mode where it's undefined)
  // runs the boot-time purge — avoids N workers issuing identical DELETEs.
  const _isPurgeLeader = isLeader();
  if (_isPurgeLeader) {
    Promise.all([
      pool.query('DELETE FROM password_reset_tokens WHERE expires_at < NOW()'),
      pool.query('DELETE FROM email_verification_tokens WHERE expires_at < NOW()'),
      pool.query('DELETE FROM refresh_tokens WHERE expires_at < NOW() OR (revoked = TRUE AND rotated_at IS NULL)'),
      pool.query(
        "DELETE FROM login_failure_ips WHERE last_failure_at < NOW() - make_interval(secs => $1) AND (locked_until IS NULL OR locked_until < NOW())",
        [config.LOGIN_LOCKOUT_MS / 1000],
      ),
    ])
      .then((purged: any[]) => {
        log.info('startup token purge completed', {
          resetTokens: purged[0].rowCount,
          verifyTokens: purged[1].rowCount,
          refreshTokens: purged[2].rowCount,
          loginFailureIps: purged[3].rowCount,
        });
      })
      .catch((err: any) => {
        // Migrations run asynchronously in the background (see the
        // `migrationsReady` promise in lib/planner-db-pg.ts) and this purge
        // does not wait on them, so on a fresh boot it can race ahead of the
        // migration that creates these tables. That's expected and
        // self-heals on the very next boot — not a real failure, so don't
        // warn. Anything else (bad connection, permissions, etc.) is real.
        if (isMissingTableError(err)) {
          log.info('startup token purge skipped: table not ready yet', { error: err.message });
          return;
        }
        log.warn('startup token purge failed', { error: err.message });
      });
  }

  // Fill venue coordinates for festivals saved before geocoding existed. Waits for
  // migrations so the festivals table is ready; leader only, like the purge above.
  if (_isPurgeLeader && deps.geocodeVenue) {
    Promise.resolve(ctx.migrationsReady)
      .then(() =>
        backfillVenueCoords({ pool, geocodeVenue: deps.geocodeVenue, redis: deps.redis, log, onUpdated: deps.invalidateFestivalCache }),
      )
      .catch((err: any) => log.warn('venue backfill failed', { error: err.message }));
  }

}

async function createFestieApp(overrides: any = {}) {
  // 1. Create application context (config, DB, Redis, state, all utility functions)
  const ctx = await createAppContext({ ...overrides, promMetrics: metrics });
  const { config, state, pool, redis, cacheBus, avatarPool } = ctx;

  // Re-run startup validation against the fully-resolved app-context config
  // (overrides from tests/harness may have changed what the boot-time check saw).
  validateStartupConfig(config);

  // 2. Create Express app + configure all middleware
  const app = express();
  app.use(metricsMiddleware(metrics));
  app.get('/metrics', metricsHandler(metrics));
  const { inFlightRequests } = configureMiddleware(app, ctx);

  // 3. Create HTTP server + Socket.IO
  const socketSetup = configureSocketIO(app, ctx);
  const { server, io, emitter, notificationService } = socketSetup;
  ctx.setIO(io);

  // 4. Build deps object for route modules
  const deps: RouteDeps = {
    express,
    ...ctx,
    io,
    emitter,
    metrics: state.metrics,
    promMetrics: metrics,
    notificationService,
  };

  // 5. Services, routes, error handling, socket handlers, startup jobs
  const { crewNotify, reengagementQueue } = wireServices(ctx, deps, socketSetup);
  const { setHealthReady } = mountRoutes(app, ctx, deps);
  installErrorHandling(app, ctx);
  createSocketHandlers(deps);
  runStartupJobs(ctx, deps);
  // Not under test: suites insert festival rows with raw SQL after boot and rely on the lazy first read.
  if (config.NODE_ENV !== 'test') {
    startFestivalMapWarmer({ getFestivalMap: ctx.getFestivalMap, migrationsReady: ctx.migrationsReady, timers: state.timers, log });
    prewarmPool(pool, config.PG_POOL_MIN, log);
  }

  // 6. Background tasks (session/avatar/token cleanup, memory monitoring)
  createBackgroundTasks(ctx, { io });
  startMetricsSampler(metrics, { pool, io }, 10_000);

  // 7. Graceful shutdown handler
  const close = createCloseHandler({
    server,
    io,
    config,
    state,
    log,
    pool,
    redis,
    cacheBus,
    emitter,
    crewNotify,
    clearPresenceTimers: ctx.clearPresenceTimers,
    avatarPool,
    inFlightRequests,
    sentry,
    reengagementQueue,
  });

  return { app, server, io, config, state, close, setHealthReady, migrationsReady: ctx.migrationsReady };
}

// ── Main entry point ──────────────────────────────────────────────────────
// PM2 fork mode with a `node` interpreter runs its own ProcessContainerFork.js as
// argv[1] and passes the real entry path in pm_exec_path (pm2/lib/God/ForkMode.js:58).
// Its container even fakes process.mainModule to look like a direct launch, but it
// never sets argv[1] — so argv[1] cannot match the built bundle, this guard was
// false, and the whole boot below was skipped: the module body ran, the event loop
// drained, and the process exited 0 with no log at all.
//
// The third clause only ever matched because tsx is a non-node interpreter, which
// skips the container and leaves argv[1] as server.ts. It is structurally incapable
// of matching the built server.js.
//
// pm_exec_path is set by PM2 only, so the new clause is inert when it is unset —
// `node dist/server.js`, and tests. Under PM2 it holds the path PM2 was asked to
// run, which is what "am I the entry point" actually means there.
const isMainModule =
  import.meta.filename === process.argv[1] ||
  import.meta.filename === process.env.pm_exec_path ||
  process.argv[1]?.endsWith('server.ts');

if (isMainModule) {
  // `planner` is assigned AFTER the crash handlers below are registered, and
  // stays null until then — see the ordering note at the registrations.
  // `any` rather than the inferred type: `shutdown` closes over this binding, and
  // TS cannot narrow a closure-captured `let` after the null guard inside it.
  let planner: any = null;
  let shuttingDown = false;

  const shutdown = (signal: string, error: any = null) => {
    if (shuttingDown) return;
    shuttingDown = true;
    const meta: any = {
      signal,
      uptime: Math.round(process.uptime()),
      connections: (planner?.io as any)?.engine?.clientsCount || 0,
      totalRequests: planner?.state?.metrics?.totalRequests || 0,
    };
    log.info('shutdown initiated', meta);
    if (error) {
      const errMeta: any = { signal, error: error.message, stack: error.stack };
      if (error.code) errMeta.code = error.code;
      log.error('shutdown error', errMeta);
    }
    // Died before the app finished constructing: there is nothing to drain, and
    // planner.config/planner.close() do not exist yet. Exit immediately rather
    // than throwing a TypeError inside the crash handler and losing the original
    // error. Logged distinctly so a boot-window death is obvious in the log.
    if (!planner) {
      log.error('shutdown before the app finished constructing — nothing to close', { signal });
      process.exit(1);
    }
    // Must exceed the graceful-drain budget (SHUTDOWN_TIMEOUT_MS) plus the other
    // bounded waits inside close() (io.engine close ~2s, sentry.close ~2s) so a
    // longer-than-default SHUTDOWN_TIMEOUT_MS can't get cut off mid-drain.
    const forceExitTimer = setTimeout(() => process.exit(1), planner.config.SHUTDOWN_TIMEOUT_MS + 10_000);
    forceExitTimer.unref();
    planner
      .close()
      .then(() => process.exit(0))
      .catch((err: any) => {
        log.error('shutdown unclean', { error: err.message });
        process.exit(1);
      });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGQUIT', () => shutdown('SIGQUIT'));
  process.on('uncaughtException', (error) => shutdown('UNCAUGHT_EXCEPTION', error));
  // DELIBERATE fail-fast policy: an unhandled promise rejection means the
  // worker has reached an unknown/inconsistent state, so we intentionally tear
  // it down via the graceful-shutdown path rather than swallowing the error and
  // continuing. PM2 (cluster) or the process supervisor restarts a clean worker,
  // and the load balancer drains the dying one. Do NOT "soften" this to a
  // log-and-continue — keeping a process alive after an unhandled rejection
  // risks serving corrupted state. Keep bringing the worker down.
  process.on('unhandledRejection', (error) => shutdown('UNHANDLED_REJECTION', error));
  process.on('warning', (warning) => {
    log.warn('node process warning', {
      name: warning.name,
      message: warning.message,
      code: (warning as any).code,
      stack: warning.stack,
    });
  });

  // Construct the app ONLY AFTER the handlers above are installed.
  //
  // This used to be the first statement in the block, which left the entire boot
  // — app context, middleware, Socket.IO adapter attach, route factories — in a
  // window with NO unhandledRejection/uncaughtException handler. A rejection
  // there was killed by Node's default handling: no `shutdown initiated` line,
  // no uptime/connection counts, no Sentry flush, and nothing for
  // scripts/deploy/verify_staging.py to match on (it greps for exactly those two
  // markers, so a boot-window death could pass the staging gate).
  //
  // That window is where the 2026-08-19 outage lived: the Socket.IO Redis
  // adapter rejected during construction. Registering first means the next one
  // is reported through the same path as any other crash.
  planner = await createFestieApp();
  // Only the real entry point binds the scrape port; importing server.ts (tests) must not.
  // METRICS_PORT lets a second instance on the same host (staging) keep off production's port.
startMetricsListener(metrics, { basePort: Number(process.env.METRICS_PORT) || 9400, workerId });

  async function listenWithRetry(server: any, port: number, host: string, maxRetries = 5, initialDelay = 1000) {
    const isCluster = typeof process.send === 'function';

    async function attemptListen() {
      if (server.listening) {
        log.warn('server already listening, skipping listen call', { port, host });
        return;
      }
      await new Promise<void>((resolve, reject) => {
        const onError = (err: any) => {
          server.removeListener('listening', onSuccess);
          reject(err);
        };
        const onSuccess = () => {
          server.removeListener('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onSuccess);
        server.listen(port, host);
      });
      log.info('server started', { bind: host, port, origin: planner.config.PUBLIC_ORIGIN || 'not set' });

      // Readiness is gated on migrations, liveness is NOT. The runner stays
      // fire-and-forget so a slow migration cannot stop the process listening,
      // but until 2026-08-22 nothing consumed its promise at all: a failed
      // migration logged one line, readiness flipped true anyway, and production
      // served a half-migrated schema — surfacing hours later as scattered
      // 42P01/42703 500s with no boot failure to correlate against.
      //
      // Gating readiness makes that a deploy-time failure instead: deploy.py
      // polls /api/ready and aborts (printing the rollback command) rather than
      // leaving a broken schema live. Almost always already resolved by now, so
      // this adds no measurable boot latency.
      const markReady = () => {
        if (planner.setHealthReady) planner.setHealthReady(true);
        if (isCluster) process.send!('ready');
      };
      if (planner.migrationsReady && typeof planner.migrationsReady.then === 'function') {
        planner.migrationsReady.then(markReady, (err: any) => {
          log.error('migrations failed — NOT marking ready; /api/ready will report unhealthy', {
            error: err?.message,
            version: err?.migrationVersion,
            file: err?.migrationFile,
          });
        });
      } else {
        markReady();
      }
    }

    if (isCluster) {
      await attemptListen();
      return;
    }

    let retries = 0;
    let currentDelay = initialDelay;
    while (retries < maxRetries) {
      try {
        await attemptListen();
        return;
      } catch (error: any) {
        if (error.code === 'EADDRINUSE') {
          retries++;
          if (retries >= maxRetries) {
            log.error('max retries exceeded for EADDRINUSE', { port, host, retries });
            throw error;
          }
          log.warn('port in use, retrying', { port, host, retries, delay_ms: currentDelay });
          await new Promise<void>((resolve) => setTimeout(resolve, currentDelay));
          currentDelay *= 2;
        } else {
          throw error;
        }
      }
    }
  }

  listenWithRetry(planner.server, planner.config.PORT, planner.config.BIND_ADDRESS).catch((error: any) => {
    log.error('failed to start server', { error: error.message, code: error.code });
    shutdown('LISTEN_ERROR', error);
  });
}

export {
  buildContentSecurityPolicy,
  collectInlineHashes,
  createFestieApp,
  createFestieApp as createFestivalPlanner, // backward compat alias
  isMissingTableError,
  loadConfig,
  validateStartupConfig,
};
