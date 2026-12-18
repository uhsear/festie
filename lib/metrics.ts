/**
 * Prometheus metrics — opt-in. Safe if prom-client isn't installed
 * (returns a no-op metrics object and /metrics returns 503).
 *
 * Exports:
 *   createMetrics(ctx?) → { registry, httpHistogram, socketGauge, pgPoolGauge, ... }
 *   metricsMiddleware(metrics) → Express middleware that records HTTP latency
 *   metricsHandler(metrics) → Express route handler for GET /metrics
 */

import http from 'http';

import { loadConfig } from './config.js';
import { timingSafeEqualString } from './crypto-auth.js';
import { createLogger } from './logger.js';
import { getWorkerId } from './process-role.js';

const log = createLogger('metrics');

let _loaded: ReturnType<typeof loadConfig> | undefined;
const cfg = () => (_loaded ??= loadConfig());

let client: any = null;
let available = false;
try {
  client = (await import('prom-client')).default;
  available = true;
} catch {
  client = null;
  available = false;
}

// shortcut: process-wide metrics object, pass it explicitly if a second registry ever appears
let lastMetrics: any = null;

function createMetrics() {
  if (!available) {
    return {
      available: false,
      registry: null,
      httpHistogram: null,
      socketGauge: null,
      pgPoolTotalGauge: null,
      pgPoolIdleGauge: null,
      pgPoolWaitingGauge: null,
      errorCounter: null,
      dbQueryHistogram: null,
      rateLimitHitsCounter: null,
      pushProviderOutageCounter: null,
      pushSendHistogram: null,
      reengagementWorkerErrorsCounter: null,
      reengagementQueueDepthGauge: null,
      jobRunsCounter: null,
      jobLastSuccessGauge: null,
    };
  }

  const registry = new client.Registry();
  registry.setDefaultLabels({ service: 'festie', worker: String(getWorkerId()) });
  client.collectDefaultMetrics({ register: registry, prefix: 'festie_' });

  const httpHistogram = new client.Histogram({
    name: 'festie_http_request_duration_seconds',
    help: 'HTTP request duration in seconds',
    labelNames: ['method', 'route', 'status'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  });
  registry.registerMetric(httpHistogram);

  const httpCounter = new client.Counter({
    name: 'festie_http_requests_total',
    help: 'Total HTTP requests',
    labelNames: ['method', 'route', 'status'],
  });
  registry.registerMetric(httpCounter);

  const socketGauge = new client.Gauge({
    name: 'festie_socket_connected_clients',
    help: 'Currently connected Socket.IO clients',
  });
  registry.registerMetric(socketGauge);

  const pgPoolTotalGauge = new client.Gauge({
    name: 'festie_pg_pool_total',
    help: 'Total connections in the pg pool',
  });
  const pgPoolIdleGauge = new client.Gauge({
    name: 'festie_pg_pool_idle',
    help: 'Idle connections in the pg pool',
  });
  const pgPoolWaitingGauge = new client.Gauge({
    name: 'festie_pg_pool_waiting',
    help: 'Queries waiting for a pg connection',
  });
  registry.registerMetric(pgPoolTotalGauge);
  registry.registerMetric(pgPoolIdleGauge);
  registry.registerMetric(pgPoolWaitingGauge);

  const errorCounter = new client.Counter({
    name: 'festie_errors_total',
    help: 'Unhandled/captured errors',
    labelNames: ['kind'],
  });
  registry.registerMetric(errorCounter);

  const rateLimitFallbackCounter = new client.Counter({
    name: 'festie_rate_limit_fallback_total',
    help: 'Rate limiter failed-over to in-memory cluster-unaware fallback',
    labelNames: ['tier'],
  });
  registry.registerMetric(rateLimitFallbackCounter);

  // --- fp_* namespace: auth/db/rate-limit observability counters ---
  // Named fp_* to match the web-vitals histogram + future frontend-facing
  // metrics. Coexist with the existing festie_* series (different names).

  const dbQueryHistogram = new client.Histogram({
    name: 'fp_db_query_duration_seconds',
    help: 'Database query duration per store/method',
    labelNames: ['store', 'method'],
    buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  });
  registry.registerMetric(dbQueryHistogram);

  const rateLimitHitsCounter = new client.Counter({
    name: 'fp_rate_limit_hits_total',
    help: 'Rate-limit hits by tier and action',
    labelNames: ['tier', 'action'],
  });
  registry.registerMetric(rateLimitHitsCounter);

  // --- push / re-engagement observability ---

  /**
   * Incremented when a push-provider batch has a high failure ratio that signals
   * a provider outage rather than benign all-opt-out or zero-recipient conditions.
   * Labels: provider (fcm | apns).
   */
  const pushProviderOutageCounter = new client.Counter({
    name: 'fp_push_provider_outage_total',
    help: 'Push batches where send-errors dominate (>50% of attempted sends failed), indicating a provider outage',
    labelNames: ['provider'],
  });
  registry.registerMetric(pushProviderOutageCounter);

  /**
   * Provider round-trip per push send: one FCM sendEach batch, or one APNs or Web Push device send.
   * Labels: type (a notification type from ALLOWED_NOTIFICATION_TYPES) and provider (fcm | apns | web).
   */
  const pushSendHistogram = new client.Histogram({
    name: 'fp_push_send_seconds',
    help: 'Push provider send duration by notification type and provider',
    labelNames: ['type', 'provider'],
    buckets: [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  });
  registry.registerMetric(pushSendHistogram);

  /**
   * Incremented each time the BullMQ re-engagement worker marks a job as failed
   * (after all retry attempts are exhausted or an unrecoverable error occurs).
   */
  const reengagementWorkerErrorsCounter = new client.Counter({
    name: 'fp_reengagement_queue_worker_errors_total',
    help: 'BullMQ re-engagement worker job failures (all attempts exhausted)',
  });
  registry.registerMetric(reengagementWorkerErrorsCounter);

  /**
   * Current number of jobs waiting in the re-engagement queue (waiting + delayed).
   * Sampled periodically by startReengagementQueueSampler.
   */
  const reengagementQueueDepthGauge = new client.Gauge({
    name: 'fp_reengagement_queue_depth',
    help: 'Number of jobs currently waiting or delayed in the re-engagement BullMQ queue',
  });
  registry.registerMetric(reengagementQueueDepthGauge);

  // --- in-process background jobs (lib/background-tasks.ts leader timers), via recordJobRun ---

  const jobRunsCounter = new client.Counter({
    name: 'festie_job_runs_total',
    help: 'Background job runs by job and result (ok | error)',
    labelNames: ['job', 'result'],
  });
  registry.registerMetric(jobRunsCounter);

  const jobLastSuccessGauge = new client.Gauge({
    name: 'festie_job_last_success_timestamp_seconds',
    help: 'Unix time of the last successful run of each background job',
    labelNames: ['job'],
  });
  registry.registerMetric(jobLastSuccessGauge);

  lastMetrics = {
    available: true,
    client,
    registry,
    httpHistogram,
    httpCounter,
    socketGauge,
    pgPoolTotalGauge,
    pgPoolIdleGauge,
    pgPoolWaitingGauge,
    errorCounter,
    rateLimitFallbackCounter,
    dbQueryHistogram,
    rateLimitHitsCounter,
    pushProviderOutageCounter,
    pushSendHistogram,
    reengagementWorkerErrorsCounter,
    reengagementQueueDepthGauge,
    jobRunsCounter,
    jobLastSuccessGauge,
  };
  return lastMetrics;
}

/** Count one background job run; on success also stamp its last-success time. No-op without metrics. */
function recordJobRun(job: string, ok: boolean) {
  if (!lastMetrics) return;
  lastMetrics.jobRunsCounter.inc({ job, result: ok ? 'ok' : 'error' });
  if (ok) lastMetrics.jobLastSuccessGauge.set({ job }, Date.now() / 1000);
}

/**
 * Route template for the `route` label: mount path + route path, so `GET /` on /api/v1/festivals and
 * on /api/v1/crews stay apart. No router mounts a path parameter, so the label is bounded by the code.
 * An unmatched request keeps its mount path, or "unknown".
 */
function httpRouteLabel(req: any, matchedBase: string): string {
  const routePath = req.route?.path;
  if (routePath === undefined || routePath === null) return String(req.baseUrl || 'unknown').slice(0, 120);
  const base = matchedBase;
  return (routePath === '/' && base ? base : base + String(routePath)).slice(0, 120);
}

/** Express middleware — records timing histogram + counter per request. */
function metricsMiddleware(metrics: any) {
  if (!metrics || !metrics.available) return (req: any, res: any, next: any) => next();
  return function metricsMw(req: any, res: any, next: any) {
    const end = metrics.httpHistogram.startTimer();
    // Express 5 resets req.baseUrl to '' once a request leaves a sub-router (e.g. at the error handler)
    // but keeps req.route, so capture the mount path at the moment the route is matched.
    let route: any;
    let matchedBase = '';
    Object.defineProperty(req, 'route', {
      configurable: true,
      enumerable: true,
      get: () => route,
      set(value) {
        route = value;
        matchedBase = req.baseUrl || '';
      },
    });
    res.on('finish', () => {
      const labels = {
        method: req.method,
        route: httpRouteLabel(req, matchedBase),
        status: String(res.statusCode),
      };
      end(labels);
      metrics.httpCounter.inc(labels);
    });
    next();
  };
}

/** Value at quantile q (0..1) of a cumulative histogram, interpolated inside the bucket like PromQL histogram_quantile. */
function bucketQuantile(q: number, bounds: number[], cumulative: number[], total: number): number {
  const rank = q * total;
  const i = cumulative.findIndex((c) => c >= rank);
  if (i === -1 || i >= bounds.length) return bounds[bounds.length - 1]!;
  const lower = i === 0 ? 0 : bounds[i - 1]!;
  const below = i === 0 ? 0 : cumulative[i - 1]!;
  const inBucket = cumulative[i]! - below;
  return inBucket === 0 ? bounds[i]! : lower + ((bounds[i]! - lower) * (rank - below)) / inBucket;
}

/**
 * Per-route request count, error count and latency quantiles from the HTTP histogram, busiest first.
 * Rows merge every status of one method + route; the output is capped at `limit` rows, so it stays small.
 * Quantiles are bucket-interpolated estimates in ms; a value past the last bucket reads as that bucket's bound.
 */
async function httpRouteStats(metrics: any, limit = 100) {
  if (!metrics?.available) return [];
  const { values } = await metrics.httpHistogram.get();
  const rows = new Map<string, { method: string; route: string; count: number; errors: number; sumS: number; buckets: Map<number, number> }>();
  for (const { labels, value, metricName } of values) {
    const key = `${labels.method} ${labels.route}`;
    let row = rows.get(key);
    if (!row) rows.set(key, (row = { method: labels.method, route: labels.route, count: 0, errors: 0, sumS: 0, buckets: new Map() }));
    if (metricName.endsWith('_count')) {
      row.count += value;
      if (Number(labels.status) >= 400) row.errors += value;
    } else if (metricName.endsWith('_sum')) row.sumS += value;
    else if (labels.le !== '+Inf') row.buckets.set(Number(labels.le), (row.buckets.get(Number(labels.le)) ?? 0) + value);
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return [...rows.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((r) => {
      const bounds = [...r.buckets.keys()].sort((a, b) => a - b);
      const cumulative = bounds.map((b) => r.buckets.get(b)!);
      const ms = (q: number) => round(bucketQuantile(q, bounds, cumulative, r.count) * 1000);
      return {
        method: r.method,
        route: r.route,
        count: r.count,
        errors: r.errors,
        avgMs: round((r.sumS / r.count) * 1000),
        p50Ms: ms(0.5),
        p95Ms: ms(0.95),
        p99Ms: ms(0.99),
      };
    });
}

/** Returns a GET /metrics handler, gated on a METRICS_TOKEN bearer token. */
function metricsHandler(metrics: any) {
  return async function metricsHandlerFn(req: any, res: any) {
    if (!metrics || !metrics.available) {
      res.status(503).type('text/plain').send('metrics unavailable (prom-client not installed)');
      return;
    }
    if (!hasValidMetricsToken(req)) {
      res.status(403).type('text/plain').send('forbidden');
      return;
    }
    try {
      res.set('Content-Type', metrics.registry.contentType);
      res.end(await metrics.registry.metrics());
    } catch (err: any) {
      res.status(500).type('text/plain').send(`metrics error: ${err.message}`);
    }
  };
}

/**
 * Gate for GET /metrics: requires `Authorization: Bearer <METRICS_TOKEN>`.
 *
 * Replaces an internal-IP allowlist that was spoofable in prod: behind the
 * Cloudflare Tunnel (single-host topology, docs/adrs/014-pm2-cloudflare-tunnel-single-host.md)
 * req.ip collapses to 127.0.0.1 for ALL traffic, and any caller can force
 * that shape themselves by forging X-Forwarded-For — see the "spoofable /
 * collapsed to 127.0.0.1" analysis in docs/security/trust-proxy-hardening.md.
 * An IP check cannot tell an internal caller from a public one in this
 * topology, so it is no longer trusted as a gate on its own.
 *
 * No METRICS_TOKEN configured => deny everyone (fail closed). Real
 * Prometheus scraping uses the loopback-only per-worker listener
 * (startMetricsListener below), which needs no gate since it is never
 * reachable through the tunnel.
 */
function hasValidMetricsToken(req: any) {
  const configured = cfg().METRICS_TOKEN;
  if (!configured) return false;
  const header = req?.headers?.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const presented = header.slice('Bearer '.length);
  if (!presented) return false;
  return timingSafeEqualString(presented, configured);
}

/** Periodically sample pg pool + socket counts. Returns a stop() function. */
function startMetricsSampler(metrics: any, { pool, io }: any = {}, intervalMs = 10_000) {
  if (!metrics || !metrics.available) return () => {};
  const sample = () => {
    try {
      if (pool && typeof pool.totalCount === 'number') {
        metrics.pgPoolTotalGauge.set(pool.totalCount);
        metrics.pgPoolIdleGauge.set(pool.idleCount || 0);
        metrics.pgPoolWaitingGauge.set(pool.waitingCount || 0);
      }
      if (io && io.engine && typeof io.engine.clientsCount === 'number') {
        metrics.socketGauge.set(io.engine.clientsCount);
      }
    } catch (err: any) {
      log.warn('pg/socket gauge sampler failed', { error: err?.message });
    }
  };
  sample();
  const handle = setInterval(sample, intervalMs);
  if (typeof handle.unref === 'function') handle.unref();
  return () => clearInterval(handle);
}

/**
 * Start a dedicated per-worker metrics HTTP listener bound to 127.0.0.1.
 *
 * Rationale: PM2 cluster mode shares the main HTTP port across workers, so
 * scrapes to port 4000 hit a round-robin worker. prom-client AggregatorRegistry
 * requires the cluster primary to orchestrate, but PM2 owns the primary. The
 * simplest correct solution is to have each worker bind its own metrics port
 * (basePort + workerId) and let Prometheus scrape all N targets directly.
 *
 * Only binds to 127.0.0.1. Prometheus must run on the same host or use
 * a reverse proxy with IP allowlist.
 */
function startMetricsListener(metrics: any, { basePort = 9400, workerId = 0 }: any = {}) {
  if (!metrics || !metrics.available) return () => {};
  const port = basePort + Number(workerId);
  const handler = async (req: any, res: any) => {
    if (req.url !== '/metrics') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
      return;
    }
    try {
      res.writeHead(200, { 'Content-Type': metrics.registry.contentType });
      res.end(await metrics.registry.metrics());
    } catch (err: any) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('metrics error: ' + err.message);
    }
  };
  const srv = http.createServer(handler);
  srv.listen({ port, host: '127.0.0.1', exclusive: true });
  srv.on('error', (err: any) => {
    if (err && err.code === 'EADDRINUSE') {
      log.error('metrics listener port in use; this worker serves no scrapes', { port, workerId });
      return;
    }
    throw err;
  });
  srv.unref();
  return () => new Promise<void>((resolve) => srv.close(() => resolve()));
}

/**
 * Periodically sample the re-engagement BullMQ queue depth (waiting + delayed).
 * Call this after the queue is created; returns a stop() function.
 * `bullQueue` must expose `.getWaitingCount()` and `.getDelayedCount()` (standard BullMQ Queue API).
 * The sampler stops by itself once the queue is closing (BullMQ sets `closing`), because nothing
 * else owns its timer: a closed queue connection would otherwise warn on every tick for the rest
 * of the process, once per server that was ever created (tests and E2E build many).
 */
async function startReengagementQueueSampler(
  metrics: any,
  bullQueue: any,
  intervalMs = 15_000,
): Promise<() => void> {
  if (!metrics || !metrics.available || !bullQueue) return () => {};
  const sample = async () => {
    try {
      const [waiting, delayed] = await Promise.all([
        bullQueue.getWaitingCount(),
        bullQueue.getDelayedCount(),
      ]);
      metrics.reengagementQueueDepthGauge.set(waiting + delayed);
    } catch (err: any) {
      if (!bullQueue.closing) log.warn('reengagement queue depth sampler failed', { error: err?.message });
    }
  };
  await sample();
  const handle = setInterval(() => {
    if (bullQueue.closing) clearInterval(handle);
    else void sample();
  }, intervalMs);
  if (typeof handle.unref === 'function') handle.unref();
  return () => clearInterval(handle);
}

const __resetMetricsConfigForTests = () => {
  _loaded = undefined;
};

export {
  createMetrics,
  metricsMiddleware,
  httpRouteStats,
  metricsHandler,
  startMetricsSampler,
  startReengagementQueueSampler,
  recordJobRun,
  startMetricsListener,
  __resetMetricsConfigForTests,
};
