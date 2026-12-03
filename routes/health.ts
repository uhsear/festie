// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
//
// Health-route composer (2026-04-14 split).
//
// Historically this file contained every liveness / admin / Prometheus
// route on a single router. It was split into three focused modules:
//
//   ./health-core.js    — /health, /csp-report, /ready
//   ./admin-status.js   — /admin/health, /admin/status, /admin/analytics
//   ./admin-metrics.js  — /metrics, /internal/metrics-json
//
// To keep `server.js` byte-identical (it still calls
// `require('./routes/health')(deps)` and mounts the returned router on
// `/api/v1` and `/api`), this module is now a thin composer: it
// instantiates all three sub-factories and mounts them onto a parent
// Express router. Every previous URL continues to resolve exactly as
// before.

import { Router } from 'express';
import createHealthCoreRoutes from './health-core.js';
import createAdminStatusRoutes from './admin-status.js';
import createAdminMetricsRoutes from './admin-metrics.js';
import type { RouteDeps } from '../lib/types';

export default function createHealthRoutes(deps: RouteDeps) {
  const router = Router();

  // 1. Health-core: liveness and readiness.
  const healthCore = createHealthCoreRoutes(deps);

  // 2. Admin status dashboard — independent of client metrics.
  const adminStatus = createAdminStatusRoutes(deps);

  // 3. Admin metrics (Prometheus).
  const adminMetrics = createAdminMetricsRoutes(deps);

  // Mount all three sub-routers at the root of this composer router.
  // server.js then mounts the whole thing on `/api/v1` and `/api`,
  // yielding identical final URLs to the pre-split implementation.
  router.use('/', healthCore.router);
  router.use('/', adminStatus.router);
  router.use('/', adminMetrics.router);

  return {
    router,
    setReady: healthCore.setReady,
  };
}
