/**
 * Copyright (c) 2026 Asir Khan. All rights reserved.
 * All Rights Reserved. See the LICENSE file.
 */
/**
 * Deep linking routes for iOS and Android universal links
 * GET /.well-known/apple-app-site-association - iOS Universal Links
 * GET /.well-known/assetlinks.json - Android App Links
 */

import { Router } from 'express';
import type { RouteDeps } from '../lib/types';

// Paths the app opens. Android intent filters in packages/mobile/app.json follow at the next native build; /wrap and /rate are iOS-only until then. /verify-email opens the app from 1.7.0 on; merge only once 1.7.0 is live in both stores, because 1.6.0 has no screen for it.
// /f/* and /discord/* open the app from 1.7.0 plus its OTA on; merge only once the owner confirms 1.7.0 is live in both stores and the OTA is out, because 1.6.0 has no screen for them. The Apple CDN caches the AASA, so this is slow to undo.
const APP_PATHS = ['/set/*', '/reset-password', '/join/*', '/s/*', '/compare', '/crew', '/crew-plan', '/friend-picks', '/wrap', '/rate', '/verify-email', '/f/*', '/discord/*'];

export default function createDeepLinkRoutes(deps: RouteDeps) {
  const { config, sendError, ErrorCodes } = deps;
  const router = Router();

  // Apple App Site Association for universal links (iOS deep linking)
  // APPLE_TEAM_ID comes from the Apple Developer account (for example 10ABCDEFGH).
  // While it is unset, this route returns 503 and iOS universal links stay off.
  router.get('/apple-app-site-association', (req: any, res: any) => {
    // SECURITY: Validate that APPLE_TEAM_ID is configured (not placeholder/default)
    if (!config.APPLE_TEAM_ID || config.APPLE_TEAM_ID === 'TEAMID' || config.APPLE_TEAM_ID.trim() === '') {
      // Use the shared error envelope so the code is machine-readable and
      // retryable-classified, matching every other route (see lib/response.ts).
      return sendError(res, 503, 'Apple Team ID not configured', ErrorCodes.SERVICE_UNAVAILABLE);
    }
    // Envelope exception (see lib/response.ts): Apple fixes this file's bare JSON shape.
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.json({
      applinks: {
        apps: [],
        details: [
          {
            appIDs: [`${config.APPLE_TEAM_ID}.us.festie.app`],
            paths: APP_PATHS,
            components: APP_PATHS.map((p) => ({ '/': p })),
          },
        ],
      },
      webcredentials: {
        apps: [`${config.APPLE_TEAM_ID}.us.festie.app`],
      },
    });
  });

  // Android App Links for the Festie app (us.festie.app). Fingerprints come from
  // ANDROID_CERT_FINGERPRINTS (comma-separated SHA-256 in colon-hex): the built-in
  // Play App Signing and EAS upload certs (ANDROID_APP_SIGNING_CERTS in lib/config.ts)
  // plus any the env adds. They are public, not secrets. 503 when empty so we never
  // serve an empty allowlist.
  router.get('/assetlinks.json', (req: any, res: any) => {
    if (!config.ANDROID_CERT_FINGERPRINTS || config.ANDROID_CERT_FINGERPRINTS.trim() === '') {
      return sendError(res, 503, 'Android certificate fingerprints not configured', ErrorCodes.SERVICE_UNAVAILABLE);
    }
    // Envelope exception (see lib/response.ts): Android fixes this file's bare JSON shape.
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'us.festie.app',
          sha256_cert_fingerprints: config.ANDROID_CERT_FINGERPRINTS.split(',')
            .map((s: string) => s.trim())
            .filter(Boolean),
        },
      },
    ]);
  });

  return router;
}
