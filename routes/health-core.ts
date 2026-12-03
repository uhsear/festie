// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
//
// Core health & liveness routes:
//   GET  /health               — simple uptime JSON (5s cache)
//   GET  /ready                — readiness probe (db + redis checks)
//
// The heavier admin HTML/status endpoints and the Prometheus `/metrics`
// exposition live in `admin-status.js` and `admin-metrics.js` respectively
// (split 2026-04-14 to keep this module focused and <200 lines).

import { Router, json } from 'express';
import type { RouteDeps } from '../lib/types';

// A CSP report's URLs can carry query strings (invite or friend-link tokens).
// Log only the directive fields, with each URL cut back to origin and path.
const CSP_REPORT_FIELDS = [
  'violated-directive', 'effective-directive', 'blocked-uri', 'document-uri', 'source-file',
  'disposition', 'status-code', 'line-number', 'column-number',
];

function stripUrlQuery(value: any) {
  if (typeof value !== 'string') return value;
  return value.replace(/[?#].*$/, '');
}

export function redactCspReport(body: any) {
  const report = body && typeof body === 'object' ? body['csp-report'] ?? body : {};
  const out: Record<string, any> = {};
  for (const field of CSP_REPORT_FIELDS) {
    if (report[field] !== undefined) out[field] = stripUrlQuery(report[field]);
  }
  return out;
}

export default function createHealthRoutes(deps: RouteDeps) {
  const {
    log,
    stores, pool,
    sendSuccess, sendError, ErrorCodes, rateLimit,
  } = deps;

  const router = Router();
  const config = deps.config;

  let isReady = false;

  router.get('/health', rateLimit(120, 'health'), (req: any, res: any) => {
    res.setHeader('Cache-Control', 'public, max-age=5');
    return sendSuccess(res, { status: 'ok', uptime: Math.round(process.uptime()) });
  });

  router.post('/csp-report', rateLimit(30, 'csp-report'), json({ type: ['application/csp-report', 'application/json'], limit: '2kb' }), (req: any, res: any) => {
    log.warn('csp-violation', { report: redactCspReport(req.body) });
    res.status(204).end();
  });

  router.get('/ready', rateLimit(60, 'ready'), async (req: any, res: any) => {
    if (!isReady) {
      // data.status stays 'not_ready': health probes read it, so error is added beside it.
      const message = 'Server is still initializing';
      return sendError(res, 503, message, ErrorCodes.SERVICE_UNAVAILABLE, null, { status: 'not_ready', message });
    }

    // Perform dependency checks on ready probe
    const checks: Record<string, string> = {
      database: 'ok',
      redis: 'ok',
    };

    // Check database connectivity
    try {
      if (stores && stores.pool && typeof stores.pool.query === 'function') {
        await stores.pool.query('SELECT 1');
      } else {
        checks.database = 'degraded';
      }
    } catch {
      checks.database = 'failed';
    }

    // Check Redis connectivity if enabled
    if (config.REDIS_ENABLED && deps.redis) {
      try {
        const status = deps.redis.status || 'unknown';
        checks.redis = status === 'ready' ? 'ok' : 'degraded';
      } catch {
        checks.redis = 'degraded';
      }
    } else {
      checks.redis = 'disabled';
    }

    const hasFailures = Object.values(checks).some(v => v === 'failed');
    if (hasFailures) {
      const message = 'Dependency check failed';
      return sendError(res, 503, message, ErrorCodes.SERVICE_UNAVAILABLE, null, { status: 'not_ready', message, checks });
    }

    res.setHeader('Cache-Control', 'public, max-age=5');
    return sendSuccess(res, { status: 'ready', uptime: Math.round(process.uptime()), checks });
  });

  // Silence lint for intentionally-unused destructures kept for API-compat parity
  // with the original createHealthRoutes signature.
  void pool;

  return {
    router,
    setReady: (ready: boolean) => { isReady = ready; },
  };
}
