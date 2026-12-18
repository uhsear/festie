// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
//
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);

// Injected by scripts/build.mjs (esbuild define); undefined when running from source under tsx.
declare const __APP_VERSION__: string | undefined;
// Same mechanism: the git sha the bundle was built from, so Sentry events match the deploy marker.
declare const __GIT_SHA__: string | undefined;

/**
 * SHA-256 certificates allowed to open festie.us links in the Android app (us.festie.app).
 * Public values: every signed APK carries them. The first is the Play App Signing key
 * (installs from Google Play), read from the Play Developer API generatedApks for
 * versionCodes 7 and 10. The second is the EAS upload key (sideloaded and internal
 * builds), read with `keytool -printcert -jarfile` from EAS build 43bb1aa4 (2026-11-05).
 */
export const ANDROID_APP_SIGNING_CERTS = [
  '74:83:26:AB:CA:AB:28:60:4D:87:9C:13:CE:18:CC:8B:08:0B:5F:D0:5C:B4:7A:0B:96:48:1C:13:7E:8D:60:47',
  '0C:49:FB:87:94:C5:D4:39:F8:BE:BD:D1:D3:78:B9:CD:B8:40:7E:4E:4C:A3:73:96:73:57:13:79:B8:92:6D:01',
] as const;

// Fixed schedule of the leader-only background sweeps (lib/background-tasks.ts).
// One key per job so tuning one never moves another.
export const JOB_INTERVALS_MS = {
  AVATAR_CLEANUP: 6 * 60 * 60 * 1000,
  TOKEN_CLEANUP: 6 * 60 * 60 * 1000,
  AUDIT_CLEANUP: 6 * 60 * 60 * 1000,
  RETENTION: 24 * 60 * 60 * 1000,
  RETENTION_FIRST_RUN: 10 * 60 * 1000,
  POLL_EXPIRY: 5 * 1000,
  ANNOUNCEMENTS: 60 * 1000,
  WRAP_READY: 60 * 60 * 1000,
  RATE_PROMPT: 60 * 60 * 1000,
  FESTIVAL_ARCHIVE: 60 * 60 * 1000,
} as const;

export const DEFAULTS = {
  PORT: 4000,
  RATE_LIMIT_WINDOW: 60_000,
  RATE_LIMIT_MAX: 120,
  MAX_RATE_LIMIT_ENTRIES: 10_000,
  AUTH_RATE_LIMIT_WINDOW: 300_000,
  AUTH_RATE_LIMIT_MAX: 10,
  // Per-IP cap on POST /auth/login attempts per AUTH_RATE_LIMIT_WINDOW. Looser than AUTH_RATE_LIMIT_MAX because
  // the per-(IP, username) route bucket already holds one account to 10 tries; this only bounds one IP across accounts.
  AUTH_LOGIN_IP_RATE_LIMIT_MAX: 30,
  SESSION_CLEANUP_INTERVAL_MS: 60_000,
  SESSION_TTL: 24 * 60 * 60 * 1000,
  SOCKET_CONNECT_WINDOW: 60_000,
  // Shared festival wifi (NAT) and mobile carrier CGNAT put dozens of distinct
  // real users behind one IP, so a per-IP connect limit must stay generous or it
  // throttles exactly the scenario this product exists for. Raised 30 -> 300 on
  // 2026-08-19.
  //
  // Honest note on what does and does not backstop this: the real control is the
  // 5s post-connect auth timeout (lib/socket-setup.ts AUTH_TIMEOUT_MS), which
  // disconnects any socket that never joins a festival room. There is NO general
  // per-user concurrent-socket cap — registerSharingSocket caps concurrent
  // LIVE-LOCATION sharing only, not connections. So the worst case here is ~25
  // unauthenticated sockets per IP alive at once (300/min each held <=5s).
  // Bounded and modest, but it IS a widening; tighten via env if abuse appears.
  //
  // Read together with the 2026-08-19 handshake fix: this limiter used to key on
  // the raw TCP peer, which behind the Cloudflare Tunnel is 127.0.0.1 for EVERY
  // user, so the cap was effectively global. It is now per real client IP, which
  // means this 10x raise compounds with that repair.
  SOCKET_CONNECT_RATE_LIMIT: 300,
  SOCKET_HEADERS_TIMEOUT: 66_000,
  SOCKET_KEEPALIVE_TIMEOUT: 65_000,
  SOCKET_MAX_HTTP_BUFFER: 100_000,
  SOCKET_PING_INTERVAL: 25_000,
  SOCKET_PING_TIMEOUT: 60_000,
  SOCKET_EVENT_WINDOW: 10_000,
  SOCKET_JOIN_RATE_LIMIT: 12,
  SOCKET_LOCATION_SHARE_RATE_LIMIT: 12,
  SOCKET_LOCATION_SYNC_RATE_LIMIT: 12,
  SOCKET_LEAVE_RATE_LIMIT: 20,
  JSON_LIMIT: '256kb',
  // Total REGISTERED accounts, enforced at signup (checkRegistrationConflicts in lib/auth/sign-in.ts). Raised
  // 200 -> 2000 on 2026-08-22, after measuring rather than guessing. The old 200
  // existed only because the box had never been load-tested, and a earlier
  // attempt to test it accidentally measured a bug instead: the socket connect
  // limiter keyed on the raw tunnel peer, so the run flat-lined at exactly 30.
  //
  // What WAS measured (staging, same hardware as prod): 2000 concurrent
  // Socket.IO connections at 100% success, connect p95 2ms, RSS flat at 58MB,
  // CPU ~0%. No ceiling was reached — 2000 was simply where the ramp stopped.
  // Storage is not the constraint either: 34 users occupy ~21MB total, and the
  // disk has 737GB free.
  //
  // What was NOT measured, and why this is not unlimited: those were idle
  // connections, not users actively streaming GPS, and this is one PM2 fork
  // worker on a single host with no autoscaling.
  // A finite cap also stops a runaway signup script growing the DB without
  // bound. Env-overridable; raise again with fresh measurements, not optimism.
  MAX_USERS: 2000,
  PG_POOL_MIN: 10,
  PG_POOL_MAX: 20,
  MAX_PROFILES_PER_FESTIVAL: 2000,
  MAX_STAGES: 20,
  MAX_DAYS: 10,
  MAX_SETS_PER_DAY: 200,
  MAX_PICKS: 500,
  MAX_NOTES: 500,
  MAX_NOTE_LENGTH: 1000,
  MAX_STATUS_TEXT: 120,
  AVATAR_SIZE: 256,
  AVATAR_MAX_UPLOAD_BYTES: 5 * 1024 * 1024,
  AVATAR_MAX_PIXELS: 16_000_000,
  AVATAR_WEBP_QUALITY: 82,
  USER_SESSION_MAX: 10,
  MAX_CONCURRENT_EXPORTS: 4,
  MAX_CREW_IN_EXPORT: 20,
  EXPORT_COOLDOWN_MS: 5000,
  EXPORT_TIMEOUT_MS: 10_000,
  AUDIT_LOG_RETENTION_DAYS: 90,
  // A festival leaves the main list this many days after its last day ends. The longest post-festival job is the 3-day wrap_ready window.
  FESTIVAL_ARCHIVE_GRACE_DAYS: 30,
  SHUTDOWN_TIMEOUT_MS: 30_000,
  REQUEST_TIMEOUT_MS: 30_000,
  ROOM_CAPACITY_LIMIT: 2000,
  MAX_HEAP_BYTES: 512 * 1024 * 1024,
  FCM_REQUEST_TIMEOUT_MS: 10_000,
  API_VERSION: '1',
  REFRESH_TOKEN_TTL: 90 * 24 * 60 * 60 * 1000,
  MAX_LOGIN_FAILURES: 10,
  LOGIN_GLOBAL_LOCK_FAILURES: 50,
  LOGIN_LOCKOUT_MS: 15 * 60 * 1000,
  PROFILE_RATE_LIMIT_MAX: 60,
  OVERLAP_RATE_LIMIT_MAX: 30,
  ADMIN_WRITE_RATE_LIMIT_MAX: 30,
  DRAIN_BATCH_SIZE: 50,
  DRAIN_BATCH_DELAY_MS: 100,
  IDEMPOTENCY_TTL: 300_000,
  IDEMPOTENCY_MAX_ENTRIES: 5000,
  ERROR_DEDUP_WINDOW: 60_000,
  ERROR_DEDUP_MAX: 500,
  ERROR_DEDUP_CLEANUP_INTERVAL_MS: 30_000,
  RESET_TOKEN_TTL: 60 * 60 * 1000,
  EMAIL_VERIFY_TOKEN_TTL_HOURS: 24,
  MAX_IMPORT_SETS: 500,
  MAX_REMINDERS: 200,
  SPOTIFY_CACHE_TTL_MS: 86_400_000,
  SPOTIFY_CACHE_MAX: 500,
  MAX_EXPORT_COOLDOWN_ENTRIES: 1_000,
  MEMORY_WARNING_MB: 512,
  MEMORY_CHECK_INTERVAL_MS: 120_000,
  WEBHOOK_TOKEN_HMAC_KEY: '', // REQUIRED when FCM_RETRY_WEBHOOK_URL is set; startup validator enforces
  FCM_RETRY_WEBHOOK_URL: '', // optional; triggers WEBHOOK_TOKEN_HMAC_KEY requirement when set
  TOKEN_CLEANUP_INTERVAL_MS: 300_000,
  WEATHER_API_TIMEOUT_MS: 8_000,
  WEBHOOK_RETRY_TIMEOUT_MS: 5_000,
  SPOTIFY_CLIENT_ID: '',
  SPOTIFY_CLIENT_SECRET: '',
  CLUSTER_SIZE: 1, // matches the single PM2 fork worker; ecosystem.config.cjs sets CLUSTER_SIZE=1 to keep the in-memory rate-limit divisor accurate
  // Live Location + SOS kill switches. Both default ON; flip to false (env
  // LIVE_LOCATION_ENABLED / SOS_ENABLED) to dark-ship or disable in an incident.
  // Live location is ephemeral (socket-only, never persisted); SOS writes one
  // crew_activity row + pushes safety-critical alerts.
  LIVE_LOCATION_ENABLED: true,
  SOS_ENABLED: true,
  // Cancel alerts for marked acts stay dark until the owner turns them on (LINEUP_CANCEL_ALERTS_ENABLED=true).
  LINEUP_CANCEL_ALERTS_ENABLED: false,
  // The organizer platform (/api/v1/manage). Inert until an admin creates an organization; false unmounts it and
  // refuses every organizer role, so each route is admin-only again.
  ORGANIZER_PLATFORM_ENABLED: true,
  // Festivals an organization may hold: drafts while it is pending, and live (not deleted) festivals once active.
  ORGANIZER_PENDING_FESTIVAL_CAP: 2,
  ORGANIZER_ACTIVE_FESTIVAL_CAP: 20,
  // Membership emails an organization's owners trigger per rolling day, and the megabytes of site-plan images it may store.
  ORGANIZER_MEMBER_ADD_DAILY_CAP: 10,
  ORGANIZER_UPLOAD_MB_CAP: 200,
  // Verified organizations: announcements per organization per rolling day, and moved-set alert runs per festival per hour.
  ORGANIZER_ANNOUNCEMENT_DAILY_CAP: 3,
  ORGANIZER_SCHEDULE_ALERT_HOURLY_CAP: 3,
  // The window must exceed the tick interval so two ticks never leave a gap between their scans.
  REMINDER_TICK_INTERVAL_MS: 15_000,
  REMINDER_FIRE_WINDOW_MS: 20_000,
  REMINDER_DEDUP_TTL_MS: 7_200_000,
  REDIS_PREFIX: 'fp:',
  LOG_LEVEL: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
  SENTRY_DSN: '',
  METRICS_TOKEN: '',
  SENTRY_TRACES_RATE: 0.05,
  SENTRY_PROFILES_RATE: 0,
  SENTRY_RELEASE: '', // env, else the build-time git sha; Sentry falls back to APP_VERSION
  FESTIE_ENV_LABEL: '',
  APP_VERSION: '', // loaded from package.json at boot
} as const;

function readInt(value: any, fallback: number, min = 0, max = Infinity): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

function readBool(value: any, fallback: boolean): boolean {
  if (value === undefined || value === null || value === '') return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

function readList(value: any): string[] {
  if (!value) return [];
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

// Express 'trust proxy' accepts boolean | number | preset string
// ('loopback' | 'linklocal' | 'uniquelocal'). We pass those preset strings
// through unchanged so production can run with 'loopback' (defense in depth:
// only loopback peers are trusted to set X-Forwarded-* even though the
// hardened getRequestIp no longer relies on XFF). See
// docs/security/trust-proxy-hardening.md.
const TRUST_PROXY_PRESETS = ['loopback', 'linklocal', 'uniquelocal'] as const;

function readTrustProxy(value: any, fallback: boolean | number | string = false): boolean | number | string {
  if (value === undefined || value === null || value === '') return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (['false', 'off', 'no'].includes(normalized)) return false;
  if (['true', 'on', 'yes'].includes(normalized)) return true;
  if ((TRUST_PROXY_PRESETS as readonly string[]).includes(normalized)) return normalized;
  const parsed = Number.parseInt(normalized, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeSameSite(value: any): 'strict' | 'lax' | 'none' {
  const normalized = String(value || 'lax')
    .trim()
    .toLowerCase();
  if (normalized === 'strict') return 'strict';
  if (normalized === 'none') return 'none';
  return 'lax';
}

export type AppConfig = ReturnType<typeof loadConfig>;

interface OAuthSettings {
  GOOGLE_WEB_CLIENT_ID: string;
  GOOGLE_IOS_CLIENT_ID: string;
  GOOGLE_ANDROID_CLIENT_IDS: string[];
  APPLE_TEAM_ID: string;
  APPLE_SERVICES_ID: string;
  APPLE_SIGNIN_KEY_ID: string;
  APPLE_SIGNIN_KEY_PATH: string;
  APPLE_WEB_REDIRECT_URI: string;
  OAUTH_TOKEN_KEY: string;
  DISCORD_CLIENT_ID: string;
  DISCORD_CLIENT_SECRET: string;
  DISCORD_REDIRECT_URI: string;
}

function isReadableFile(filePath: string): boolean {
  try {
    fs.accessSync(filePath, fs.constants.R_OK);
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * Sign in with Google, Apple and Discord: the settings are the switch, no flag.
 * A half-configured provider stays off and reports the missing setting names
 * (names only, never values); it never fails boot (2026-08-22 boot-path audit).
 * APPLE_TEAM_ID alone does not count as half-configured: the AASA file uses it.
 */
function oauthProviderStatus(s: OAuthSettings) {
  const google: string[] = [];
  if (!s.GOOGLE_WEB_CLIENT_ID && (s.GOOGLE_IOS_CLIENT_ID || s.GOOGLE_ANDROID_CLIENT_IDS.length > 0)) {
    google.push('GOOGLE_WEB_CLIENT_ID');
  }

  const apple = (['APPLE_TEAM_ID', 'APPLE_SIGNIN_KEY_ID', 'APPLE_SIGNIN_KEY_PATH', 'OAUTH_TOKEN_KEY'] as const).filter(
    (name) => !s[name],
  ) as string[];
  if (s.APPLE_SIGNIN_KEY_PATH && !isReadableFile(s.APPLE_SIGNIN_KEY_PATH)) apple.push('APPLE_SIGNIN_KEY_PATH (unreadable)');
  if (s.OAUTH_TOKEN_KEY && Buffer.from(s.OAUTH_TOKEN_KEY, 'base64').length !== 32) {
    apple.push('OAUTH_TOKEN_KEY (not 32 bytes)');
  }
  const appleEnabled = apple.length === 0;
  if (s.APPLE_SERVICES_ID && !s.APPLE_WEB_REDIRECT_URI) apple.push('APPLE_WEB_REDIRECT_URI');
  const appleTouched = Boolean(s.APPLE_SIGNIN_KEY_ID || s.APPLE_SIGNIN_KEY_PATH || s.OAUTH_TOKEN_KEY || s.APPLE_SERVICES_ID);

  // Discord needs all three; any one alone reports the other two by name.
  const discordNames = ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_REDIRECT_URI'] as const;
  const discordMissing = discordNames.filter((name) => !s[name]) as string[];
  const discordTouched = discordMissing.length < discordNames.length;

  return {
    OAUTH_GOOGLE_ENABLED: Boolean(s.GOOGLE_WEB_CLIENT_ID),
    OAUTH_APPLE_ENABLED: appleEnabled,
    OAUTH_APPLE_WEB_ENABLED: appleEnabled && Boolean(s.APPLE_SERVICES_ID && s.APPLE_WEB_REDIRECT_URI),
    OAUTH_DISCORD_ENABLED: discordMissing.length === 0,
    OAUTH_CONFIG_MISSING: {
      google,
      apple: appleTouched ? apple : [],
      discord: discordTouched ? discordMissing : [],
    },
  };
}

// Every real config key is SCREAMING_SNAKE_CASE. A camelCase override (e.g. "databaseUrl"
// instead of "DATABASE_URL") is silently ignored by the `overrides.KEY ||` reads below and
// falls back to process.env/defaults — in a test harness that can mean connecting to
// production. Catch that whole class of typo loudly instead of one at a time.
function assertNoMiscasedOverrides(overrides: Record<string, any>, resultKeys: readonly string[]) {
  const knownKeys = new Set(resultKeys);
  for (const key of Object.keys(overrides)) {
    if (!/[a-z]/.test(key)) continue; // already SCREAMING_SNAKE_CASE
    const screaming = key.replace(/([A-Z])/g, '_$1').toUpperCase();
    if (screaming !== key && knownKeys.has(screaming)) {
      throw new Error(
        `loadConfig: override key "${key}" is not a real config key and is silently ignored — did you mean "${screaming}"?`,
      );
    }
  }
}

export function loadConfig(overrides: Record<string, any> = {}): {
  NODE_ENV: string;
  PORT: number;
  BIND_ADDRESS: string;
  TRUST_PROXY: boolean | number | string;
  DATABASE_URL: string;
  PUBLIC_DIR: string;
  TILES_DIR: string;
  WEB_DIST: string;
  PUBLIC_ORIGIN: string;
  ALLOWED_ORIGINS: string[];
  USER_SESSION_COOKIE: string;
  ADMIN_SESSION_COOKIE: string;
  COOKIE_SAME_SITE: 'strict' | 'lax' | 'none';
  COOKIE_SECURE: boolean;
  RATE_LIMIT_WINDOW: number;
  RATE_LIMIT_MAX: number;
  MAX_RATE_LIMIT_ENTRIES: number;
  AUTH_RATE_LIMIT_WINDOW: number;
  AUTH_RATE_LIMIT_MAX: number;
  AUTH_LOGIN_IP_RATE_LIMIT_MAX: number;
  SESSION_CLEANUP_INTERVAL_MS: number;
  SESSION_TTL: number;
  SOCKET_CONNECT_WINDOW: number;
  SOCKET_HEADERS_TIMEOUT: number;
  SOCKET_KEEPALIVE_TIMEOUT: number;
  SOCKET_MAX_HTTP_BUFFER: number;
  SOCKET_PING_INTERVAL: number;
  SOCKET_PING_TIMEOUT: number;
  SOCKET_CONNECT_RATE_LIMIT: number;
  SOCKET_EVENT_WINDOW: number;
  SOCKET_JOIN_RATE_LIMIT: number;
  SOCKET_LOCATION_SHARE_RATE_LIMIT: number;
  SOCKET_LOCATION_SYNC_RATE_LIMIT: number;
  SOCKET_LEAVE_RATE_LIMIT: number;
  JSON_LIMIT: string;
  MAX_USERS: number;
  MAX_PROFILES_PER_FESTIVAL: number;
  MAX_STAGES: number;
  MAX_DAYS: number;
  MAX_SETS_PER_DAY: number;
  MAX_PICKS: number;
  MAX_NOTES: number;
  MAX_NOTE_LENGTH: number;
  MAX_STATUS_TEXT: number;
  AVATAR_SIZE: number;
  AVATAR_MAX_UPLOAD_BYTES: number;
  AVATAR_MAX_PIXELS: number;
  AVATAR_WEBP_QUALITY: number;
  USER_SESSION_MAX: number;
  MAX_CONCURRENT_EXPORTS: number;
  MAX_CREW_IN_EXPORT: number;
  EXPORT_COOLDOWN_MS: number;
  EXPORT_TIMEOUT_MS: number;
  AUDIT_LOG_RETENTION_DAYS: number;
  FESTIVAL_ARCHIVE_GRACE_DAYS: number;
  SHUTDOWN_TIMEOUT_MS: number;
  DRAIN_BATCH_SIZE: number;
  DRAIN_BATCH_DELAY_MS: number;
  REQUEST_TIMEOUT_MS: number;
  ROOM_CAPACITY_LIMIT: number;
  MAX_HEAP_BYTES: number;
  FCM_REQUEST_TIMEOUT_MS: number;
  API_VERSION: string;
  MOBILE_ORIGINS: string[];
  FIREBASE_CREDENTIALS_PATH: string;
  APNS_KEY_PATH: string;
  APNS_KEY_ID: string;
  APNS_TEAM_ID: string;
  APNS_BUNDLE_ID: string;
  APNS_PRODUCTION: boolean;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  VAPID_SUBJECT: string;
  REDIS_URL: string;
  REDIS_ENABLED: boolean;
  REDIS_PREFIX: string;
  APPLE_TEAM_ID: string;
  ANDROID_CERT_FINGERPRINTS: string;
  GOOGLE_WEB_CLIENT_ID: string;
  GOOGLE_IOS_CLIENT_ID: string;
  GOOGLE_ANDROID_CLIENT_IDS: string[];
  APPLE_BUNDLE_ID: string;
  APPLE_SERVICES_ID: string;
  APPLE_SIGNIN_KEY_ID: string;
  APPLE_SIGNIN_KEY_PATH: string;
  APPLE_WEB_REDIRECT_URI: string;
  OAUTH_TOKEN_KEY: string;
  OAUTH_GOOGLE_ENABLED: boolean;
  OAUTH_APPLE_ENABLED: boolean;
  OAUTH_APPLE_WEB_ENABLED: boolean;
  OAUTH_DISCORD_ENABLED: boolean;
  DISCORD_CLIENT_ID: string;
  DISCORD_CLIENT_SECRET: string;
  DISCORD_REDIRECT_URI: string;
  DISCORD_BOT_API_KEY_SHA256: string;
  OAUTH_CONFIG_MISSING: { google: string[]; apple: string[]; discord: string[] };
  RESEND_API_KEY: string;
  EMAIL_FROM: string;
  EMAIL_POSTAL_ADDRESS: string;
  EMAIL_UNSUBSCRIBE_SECRET: string;
  REFRESH_TOKEN_TTL: number;
  MAX_LOGIN_FAILURES: number;
  LOGIN_GLOBAL_LOCK_FAILURES: number;
  LOGIN_LOCKOUT_MS: number;
  PROFILE_RATE_LIMIT_MAX: number;
  OVERLAP_RATE_LIMIT_MAX: number;
  ADMIN_WRITE_RATE_LIMIT_MAX: number;
  IDEMPOTENCY_TTL: number;
  IDEMPOTENCY_MAX_ENTRIES: number;
  ERROR_DEDUP_WINDOW: number;
  ERROR_DEDUP_MAX: number;
  ERROR_DEDUP_CLEANUP_INTERVAL_MS: number;
  PG_POOL_MIN: number;
  PG_POOL_MAX: number;
  EMAIL_VERIFY_TOKEN_TTL_HOURS: number;
  RESET_TOKEN_TTL: number;
  MAX_IMPORT_SETS: number;
  MAX_REMINDERS: number;
  SPOTIFY_CACHE_TTL_MS: number;
  SPOTIFY_CACHE_MAX: number;
  MAX_EXPORT_COOLDOWN_ENTRIES: number;
  MEMORY_WARNING_MB: number;
  MEMORY_CHECK_INTERVAL_MS: number;
  REMINDER_TICK_INTERVAL_MS: number;
  REMINDER_FIRE_WINDOW_MS: number;
  REMINDER_DEDUP_TTL_MS: number;
  TOKEN_CLEANUP_INTERVAL_MS: number;
  WEATHER_API_TIMEOUT_MS: number;
  WEBHOOK_TOKEN_HMAC_KEY: string;
  WEBHOOK_RETRY_TIMEOUT_MS: number;
  FCM_RETRY_WEBHOOK_URL: string;
  SPOTIFY_CLIENT_ID: string;
  SPOTIFY_CLIENT_SECRET: string;
  CLUSTER_SIZE: number;
  LIVE_LOCATION_ENABLED: boolean;
  SOS_ENABLED: boolean;
  LINEUP_CANCEL_ALERTS_ENABLED: boolean;
  ORGANIZER_PLATFORM_ENABLED: boolean;
  ORGANIZER_PENDING_FESTIVAL_CAP: number;
  ORGANIZER_ACTIVE_FESTIVAL_CAP: number;
  ORGANIZER_MEMBER_ADD_DAILY_CAP: number;
  ORGANIZER_UPLOAD_MB_CAP: number;
  ORGANIZER_ANNOUNCEMENT_DAILY_CAP: number;
  ORGANIZER_SCHEDULE_ALERT_HOURLY_CAP: number;
  LOG_LEVEL: string;
  SENTRY_DSN: string;
  METRICS_TOKEN: string;
  SENTRY_TRACES_RATE: number;
  SENTRY_PROFILES_RATE: number;
  SENTRY_RELEASE: string;
  FESTIE_ENV_LABEL: string;
  APP_VERSION: string;
  SESSION_SECRET: string;
} {
  const APP_VERSION: string =
    typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : require('../package.json').version;

  const maxLoginFailures = readInt(
    overrides.MAX_LOGIN_FAILURES || process.env.MAX_LOGIN_FAILURES,
    DEFAULTS.MAX_LOGIN_FAILURES,
    1,
  );
  const nodeEnv = overrides.NODE_ENV || process.env.NODE_ENV || 'development';
  const publicDir = path.resolve(
    overrides.PUBLIC_DIR || process.env.PUBLIC_DIR || path.join(import.meta.dirname, '..', 'public'),
  );
  const rawTilesDir = overrides.TILES_DIR ?? process.env.TILES_DIR ?? '';
  const tilesDir = rawTilesDir ? path.resolve(rawTilesDir) : '';
  const webDist = path.resolve(
    overrides.WEB_DIST || process.env.WEB_DIST || path.join(publicDir, '..', 'packages', 'web', 'dist'),
  );
  const databaseUrl = overrides.DATABASE_URL || process.env.DATABASE_URL || 'postgresql://localhost/festival_planner';
  if (!process.env.DATABASE_URL && !overrides.DATABASE_URL && process.env.NODE_ENV === 'production') {
    throw new Error('DATABASE_URL environment variable is required in production. Set it in .env.');
  }
  // The implicit fallback above points at localhost:5432. On a developer machine that port is
  // routinely an SSH tunnel to PRODUCTION, so a test run that simply FORGETS to set DATABASE_URL
  // silently aims mutating suites at real user data — mis-casing the key (caught above) is only
  // one way to end up here. Refuse the implicit fallback whenever this looks like a test process.
  // Node's own runner does not set NODE_ENV, so detect --test and TEST_DATABASE_URL as well.
  if (!process.env.DATABASE_URL && !overrides.DATABASE_URL) {
    const looksLikeTest =
      process.env.NODE_ENV === 'test' ||
      Boolean(process.env.TEST_DATABASE_URL) ||
      process.execArgv.some((a) => a === '--test' || a.startsWith('--test-'));
    if (looksLikeTest) {
      throw new Error(
        'loadConfig: refusing the implicit "postgresql://localhost/festival_planner" fallback in a test ' +
          'process — localhost:5432 is a production tunnel on developer machines. Pass DATABASE_URL ' +
          'explicitly (tests should use the same value as TEST_DATABASE_URL).',
      );
    }
  }
  const publicOrigin = 'PUBLIC_ORIGIN' in overrides ? overrides.PUBLIC_ORIGIN || '' : process.env.PUBLIC_ORIGIN || '';
  const allowedOrigins = new Set([...readList(process.env.ALLOWED_ORIGINS), ...readList(overrides.ALLOWED_ORIGINS)]);
  if (publicOrigin) allowedOrigins.add(publicOrigin);
  const cookieSecureDefault = publicOrigin.startsWith('https://');

  const port = readInt(overrides.PORT || process.env.PORT, DEFAULTS.PORT, 1, 65535);
  const sessionTtl = readInt(overrides.SESSION_TTL || process.env.SESSION_TTL, DEFAULTS.SESSION_TTL, 60000);
  const maxUsers = readInt(overrides.MAX_USERS || process.env.MAX_USERS, DEFAULTS.MAX_USERS, 1);
  const avatarSize = readInt(overrides.AVATAR_SIZE || process.env.AVATAR_SIZE, DEFAULTS.AVATAR_SIZE, 32, 1024);
  // `??`, not `||`: an explicit '' override turns a provider off even when the env sets it.
  const oauth: OAuthSettings = {
    GOOGLE_WEB_CLIENT_ID: overrides.GOOGLE_WEB_CLIENT_ID ?? process.env.GOOGLE_WEB_CLIENT_ID ?? '',
    GOOGLE_IOS_CLIENT_ID: overrides.GOOGLE_IOS_CLIENT_ID ?? process.env.GOOGLE_IOS_CLIENT_ID ?? '',
    GOOGLE_ANDROID_CLIENT_IDS: readList(overrides.GOOGLE_ANDROID_CLIENT_IDS ?? process.env.GOOGLE_ANDROID_CLIENT_IDS),
    APPLE_TEAM_ID: overrides.APPLE_TEAM_ID || process.env.APPLE_TEAM_ID || '',
    APPLE_SERVICES_ID: overrides.APPLE_SERVICES_ID ?? process.env.APPLE_SERVICES_ID ?? '',
    APPLE_SIGNIN_KEY_ID: overrides.APPLE_SIGNIN_KEY_ID ?? process.env.APPLE_SIGNIN_KEY_ID ?? '',
    APPLE_SIGNIN_KEY_PATH: overrides.APPLE_SIGNIN_KEY_PATH ?? process.env.APPLE_SIGNIN_KEY_PATH ?? '',
    APPLE_WEB_REDIRECT_URI:
      overrides.APPLE_WEB_REDIRECT_URI ?? process.env.APPLE_WEB_REDIRECT_URI ?? (publicOrigin ? `${publicOrigin}/login` : ''),
    OAUTH_TOKEN_KEY: overrides.OAUTH_TOKEN_KEY ?? process.env.OAUTH_TOKEN_KEY ?? '',
    DISCORD_CLIENT_ID: overrides.DISCORD_CLIENT_ID ?? process.env.DISCORD_CLIENT_ID ?? '',
    DISCORD_CLIENT_SECRET: overrides.DISCORD_CLIENT_SECRET ?? process.env.DISCORD_CLIENT_SECRET ?? '',
    DISCORD_REDIRECT_URI: overrides.DISCORD_REDIRECT_URI ?? process.env.DISCORD_REDIRECT_URI ?? '',
  };
  // The hex SHA-256 of the bot key. A malformed value reads as unset, so /api/v1/bot/* answers 404.
  const botKeyHash = String(overrides.DISCORD_BOT_API_KEY_SHA256 ?? process.env.DISCORD_BOT_API_KEY_SHA256 ?? '').trim().toLowerCase();

  const result = {
    NODE_ENV: nodeEnv,
    PORT: port,
    BIND_ADDRESS: overrides.BIND_ADDRESS || process.env.BIND_ADDRESS || '127.0.0.1',
    TRUST_PROXY: readTrustProxy(overrides.TRUST_PROXY || process.env.TRUST_PROXY, false),
    DATABASE_URL: databaseUrl,
    PUBLIC_DIR: publicDir,
    // Directory of self-hosted .pmtiles files served at /tiles/<name>.pmtiles. Empty = feature off (404).
    TILES_DIR: tilesDir,
    WEB_DIST: webDist,
    PUBLIC_ORIGIN: publicOrigin,
    ALLOWED_ORIGINS: [...allowedOrigins],
    USER_SESSION_COOKIE: overrides.USER_SESSION_COOKIE || process.env.USER_SESSION_COOKIE || 'festie_session',
    ADMIN_SESSION_COOKIE:
      overrides.ADMIN_SESSION_COOKIE || process.env.ADMIN_SESSION_COOKIE || 'festival_admin_session',
    COOKIE_SAME_SITE: normalizeSameSite(overrides.COOKIE_SAME_SITE || process.env.COOKIE_SAME_SITE),
    COOKIE_SECURE: readBool(overrides.COOKIE_SECURE || process.env.COOKIE_SECURE, cookieSecureDefault),
    RATE_LIMIT_WINDOW: readInt(
      overrides.RATE_LIMIT_WINDOW || process.env.RATE_LIMIT_WINDOW,
      DEFAULTS.RATE_LIMIT_WINDOW,
    ),
    RATE_LIMIT_MAX: readInt(overrides.RATE_LIMIT_MAX || process.env.RATE_LIMIT_MAX, DEFAULTS.RATE_LIMIT_MAX),
    MAX_RATE_LIMIT_ENTRIES: readInt(
      overrides.MAX_RATE_LIMIT_ENTRIES || process.env.MAX_RATE_LIMIT_ENTRIES,
      DEFAULTS.MAX_RATE_LIMIT_ENTRIES,
      1,
    ),
    AUTH_RATE_LIMIT_WINDOW: readInt(
      overrides.AUTH_RATE_LIMIT_WINDOW || process.env.AUTH_RATE_LIMIT_WINDOW,
      DEFAULTS.AUTH_RATE_LIMIT_WINDOW,
    ),
    AUTH_RATE_LIMIT_MAX: readInt(
      overrides.AUTH_RATE_LIMIT_MAX || process.env.AUTH_RATE_LIMIT_MAX,
      DEFAULTS.AUTH_RATE_LIMIT_MAX,
    ),
    AUTH_LOGIN_IP_RATE_LIMIT_MAX: readInt(
      overrides.AUTH_LOGIN_IP_RATE_LIMIT_MAX || process.env.AUTH_LOGIN_IP_RATE_LIMIT_MAX,
      DEFAULTS.AUTH_LOGIN_IP_RATE_LIMIT_MAX,
    ),
    SESSION_CLEANUP_INTERVAL_MS: readInt(
      overrides.SESSION_CLEANUP_INTERVAL_MS || process.env.SESSION_CLEANUP_INTERVAL_MS,
      DEFAULTS.SESSION_CLEANUP_INTERVAL_MS,
      1000,
    ),
    SESSION_TTL: sessionTtl,
    SOCKET_CONNECT_WINDOW: readInt(
      overrides.SOCKET_CONNECT_WINDOW || process.env.SOCKET_CONNECT_WINDOW,
      DEFAULTS.SOCKET_CONNECT_WINDOW,
    ),
    SOCKET_HEADERS_TIMEOUT: readInt(
      overrides.SOCKET_HEADERS_TIMEOUT || process.env.SOCKET_HEADERS_TIMEOUT,
      DEFAULTS.SOCKET_HEADERS_TIMEOUT,
      1000,
    ),
    SOCKET_KEEPALIVE_TIMEOUT: readInt(
      overrides.SOCKET_KEEPALIVE_TIMEOUT || process.env.SOCKET_KEEPALIVE_TIMEOUT,
      DEFAULTS.SOCKET_KEEPALIVE_TIMEOUT,
      1000,
    ),
    SOCKET_MAX_HTTP_BUFFER: readInt(
      overrides.SOCKET_MAX_HTTP_BUFFER || process.env.SOCKET_MAX_HTTP_BUFFER,
      DEFAULTS.SOCKET_MAX_HTTP_BUFFER,
      1000,
    ),
    SOCKET_PING_INTERVAL: readInt(
      overrides.SOCKET_PING_INTERVAL || process.env.SOCKET_PING_INTERVAL,
      DEFAULTS.SOCKET_PING_INTERVAL,
      1000,
    ),
    SOCKET_PING_TIMEOUT: readInt(
      overrides.SOCKET_PING_TIMEOUT || process.env.SOCKET_PING_TIMEOUT,
      DEFAULTS.SOCKET_PING_TIMEOUT,
      1000,
    ),
    SOCKET_CONNECT_RATE_LIMIT: readInt(
      overrides.SOCKET_CONNECT_RATE_LIMIT || process.env.SOCKET_CONNECT_RATE_LIMIT,
      DEFAULTS.SOCKET_CONNECT_RATE_LIMIT,
    ),
    SOCKET_EVENT_WINDOW: readInt(
      overrides.SOCKET_EVENT_WINDOW || process.env.SOCKET_EVENT_WINDOW,
      DEFAULTS.SOCKET_EVENT_WINDOW,
    ),
    SOCKET_JOIN_RATE_LIMIT: readInt(
      overrides.SOCKET_JOIN_RATE_LIMIT || process.env.SOCKET_JOIN_RATE_LIMIT,
      DEFAULTS.SOCKET_JOIN_RATE_LIMIT,
    ),
    SOCKET_LOCATION_SHARE_RATE_LIMIT: readInt(
      overrides.SOCKET_LOCATION_SHARE_RATE_LIMIT || process.env.SOCKET_LOCATION_SHARE_RATE_LIMIT,
      DEFAULTS.SOCKET_LOCATION_SHARE_RATE_LIMIT,
    ),
    SOCKET_LOCATION_SYNC_RATE_LIMIT: readInt(
      overrides.SOCKET_LOCATION_SYNC_RATE_LIMIT || process.env.SOCKET_LOCATION_SYNC_RATE_LIMIT,
      DEFAULTS.SOCKET_LOCATION_SYNC_RATE_LIMIT,
    ),
    SOCKET_LEAVE_RATE_LIMIT: readInt(
      overrides.SOCKET_LEAVE_RATE_LIMIT || process.env.SOCKET_LEAVE_RATE_LIMIT,
      DEFAULTS.SOCKET_LEAVE_RATE_LIMIT,
    ),
    JSON_LIMIT: overrides.JSON_LIMIT || process.env.JSON_LIMIT || DEFAULTS.JSON_LIMIT,
    MAX_USERS: maxUsers,
    MAX_PROFILES_PER_FESTIVAL: readInt(
      overrides.MAX_PROFILES_PER_FESTIVAL || process.env.MAX_PROFILES_PER_FESTIVAL,
      DEFAULTS.MAX_PROFILES_PER_FESTIVAL,
    ),
    MAX_STAGES: readInt(overrides.MAX_STAGES || process.env.MAX_STAGES, DEFAULTS.MAX_STAGES),
    MAX_DAYS: readInt(overrides.MAX_DAYS || process.env.MAX_DAYS, DEFAULTS.MAX_DAYS),
    MAX_SETS_PER_DAY: readInt(overrides.MAX_SETS_PER_DAY || process.env.MAX_SETS_PER_DAY, DEFAULTS.MAX_SETS_PER_DAY),
    MAX_PICKS: readInt(overrides.MAX_PICKS || process.env.MAX_PICKS, DEFAULTS.MAX_PICKS),
    MAX_NOTES: readInt(overrides.MAX_NOTES || process.env.MAX_NOTES, DEFAULTS.MAX_NOTES),
    MAX_NOTE_LENGTH: readInt(overrides.MAX_NOTE_LENGTH || process.env.MAX_NOTE_LENGTH, DEFAULTS.MAX_NOTE_LENGTH),
    MAX_STATUS_TEXT: readInt(overrides.MAX_STATUS_TEXT || process.env.MAX_STATUS_TEXT, DEFAULTS.MAX_STATUS_TEXT),
    AVATAR_SIZE: avatarSize,
    AVATAR_MAX_UPLOAD_BYTES: readInt(
      overrides.AVATAR_MAX_UPLOAD_BYTES || process.env.AVATAR_MAX_UPLOAD_BYTES,
      DEFAULTS.AVATAR_MAX_UPLOAD_BYTES,
    ),
    AVATAR_MAX_PIXELS: readInt(
      overrides.AVATAR_MAX_PIXELS || process.env.AVATAR_MAX_PIXELS,
      DEFAULTS.AVATAR_MAX_PIXELS,
    ),
    AVATAR_WEBP_QUALITY: readInt(
      overrides.AVATAR_WEBP_QUALITY || process.env.AVATAR_WEBP_QUALITY,
      DEFAULTS.AVATAR_WEBP_QUALITY,
    ),
    USER_SESSION_MAX: readInt(overrides.USER_SESSION_MAX || process.env.USER_SESSION_MAX, DEFAULTS.USER_SESSION_MAX),
    MAX_CONCURRENT_EXPORTS: readInt(
      overrides.MAX_CONCURRENT_EXPORTS || process.env.MAX_CONCURRENT_EXPORTS,
      DEFAULTS.MAX_CONCURRENT_EXPORTS,
    ),
    MAX_CREW_IN_EXPORT: readInt(
      overrides.MAX_CREW_IN_EXPORT || process.env.MAX_CREW_IN_EXPORT,
      DEFAULTS.MAX_CREW_IN_EXPORT,
    ),
    EXPORT_COOLDOWN_MS: readInt(
      overrides.EXPORT_COOLDOWN_MS || process.env.EXPORT_COOLDOWN_MS,
      DEFAULTS.EXPORT_COOLDOWN_MS,
    ),
    EXPORT_TIMEOUT_MS: readInt(
      overrides.EXPORT_TIMEOUT_MS || process.env.EXPORT_TIMEOUT_MS,
      DEFAULTS.EXPORT_TIMEOUT_MS,
    ),
    AUDIT_LOG_RETENTION_DAYS: readInt(
      overrides.AUDIT_LOG_RETENTION_DAYS || process.env.AUDIT_LOG_RETENTION_DAYS,
      DEFAULTS.AUDIT_LOG_RETENTION_DAYS,
    ),
    FESTIVAL_ARCHIVE_GRACE_DAYS: readInt(
      overrides.FESTIVAL_ARCHIVE_GRACE_DAYS || process.env.FESTIVAL_ARCHIVE_GRACE_DAYS,
      DEFAULTS.FESTIVAL_ARCHIVE_GRACE_DAYS,
      4,
    ),
    SHUTDOWN_TIMEOUT_MS: readInt(
      overrides.SHUTDOWN_TIMEOUT_MS || process.env.SHUTDOWN_TIMEOUT_MS,
      DEFAULTS.SHUTDOWN_TIMEOUT_MS,
    ),
    DRAIN_BATCH_SIZE: readInt(overrides.DRAIN_BATCH_SIZE || process.env.DRAIN_BATCH_SIZE, DEFAULTS.DRAIN_BATCH_SIZE, 1),
    DRAIN_BATCH_DELAY_MS: readInt(
      overrides.DRAIN_BATCH_DELAY_MS || process.env.DRAIN_BATCH_DELAY_MS,
      DEFAULTS.DRAIN_BATCH_DELAY_MS,
      0,
    ),

    REQUEST_TIMEOUT_MS: readInt(
      overrides.REQUEST_TIMEOUT_MS || process.env.REQUEST_TIMEOUT_MS,
      DEFAULTS.REQUEST_TIMEOUT_MS,
    ),
    ROOM_CAPACITY_LIMIT: readInt(
      overrides.ROOM_CAPACITY_LIMIT || process.env.ROOM_CAPACITY_LIMIT,
      DEFAULTS.ROOM_CAPACITY_LIMIT,
      1,
    ),
    MAX_HEAP_BYTES: readInt(overrides.MAX_HEAP_BYTES || process.env.MAX_HEAP_BYTES, DEFAULTS.MAX_HEAP_BYTES, 1),
    FCM_REQUEST_TIMEOUT_MS: readInt(
      overrides.FCM_REQUEST_TIMEOUT_MS || process.env.FCM_REQUEST_TIMEOUT_MS,
      DEFAULTS.FCM_REQUEST_TIMEOUT_MS,
      1000,
    ),
    API_VERSION: overrides.API_VERSION || process.env.API_VERSION || DEFAULTS.API_VERSION,

    // Mobile app origins (TWA or custom schemes)
    MOBILE_ORIGINS: readList(overrides.MOBILE_ORIGINS || process.env.MOBILE_ORIGINS),

    // Firebase Cloud Messaging (optional — push notifications disabled when unset)
    FIREBASE_CREDENTIALS_PATH: overrides.FIREBASE_CREDENTIALS_PATH || process.env.FIREBASE_CREDENTIALS_PATH || '',

    // Apple Push Notification service (optional — iOS direct push disabled when unset).
    // expo-notifications returns a RAW APNs device token on iOS, which firebase-admin
    // cannot send. These enable a direct APNs/2 sender for iOS device tokens.
    // All empty/unset = APNs disabled (iOS tokens are skipped, never deleted).
    APNS_KEY_PATH: overrides.APNS_KEY_PATH || process.env.APNS_KEY_PATH || '',
    APNS_KEY_ID: overrides.APNS_KEY_ID || process.env.APNS_KEY_ID || '',
    APNS_TEAM_ID: overrides.APNS_TEAM_ID || process.env.APNS_TEAM_ID || '',
    APNS_BUNDLE_ID: overrides.APNS_BUNDLE_ID || process.env.APNS_BUNDLE_ID || 'us.festie.app',
    APNS_PRODUCTION: readBool(overrides.APNS_PRODUCTION ?? process.env.APNS_PRODUCTION, true),

    // Web Push VAPID keys (optional — web push disabled unless both keys are set).
    // base64url P-256 keys: the public key is the 65-byte uncompressed point, the
    // private key is the 32-byte scalar. Unset = web device tokens are skipped.
    VAPID_PUBLIC_KEY: overrides.VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY || '',
    VAPID_PRIVATE_KEY: overrides.VAPID_PRIVATE_KEY || process.env.VAPID_PRIVATE_KEY || '',
    VAPID_SUBJECT: overrides.VAPID_SUBJECT || process.env.VAPID_SUBJECT || publicOrigin || 'https://festie.us',

    // Redis (optional — falls back to in-memory when unset or disabled)
    REDIS_URL: overrides.REDIS_URL || process.env.REDIS_URL || 'redis://127.0.0.1:6379',
    REDIS_ENABLED: readBool(overrides.REDIS_ENABLED || process.env.REDIS_ENABLED, true),
    REDIS_PREFIX: overrides.REDIS_PREFIX || process.env.REDIS_PREFIX || DEFAULTS.REDIS_PREFIX,

    // Live Location + SOS kill switches (default ON; see DEFAULTS).
    LIVE_LOCATION_ENABLED: readBool(
      overrides.LIVE_LOCATION_ENABLED ?? process.env.LIVE_LOCATION_ENABLED,
      DEFAULTS.LIVE_LOCATION_ENABLED,
    ),
    SOS_ENABLED: readBool(overrides.SOS_ENABLED ?? process.env.SOS_ENABLED, DEFAULTS.SOS_ENABLED),
    LINEUP_CANCEL_ALERTS_ENABLED: readBool(
      overrides.LINEUP_CANCEL_ALERTS_ENABLED ?? process.env.LINEUP_CANCEL_ALERTS_ENABLED,
      DEFAULTS.LINEUP_CANCEL_ALERTS_ENABLED,
    ),
    ORGANIZER_PLATFORM_ENABLED: readBool(
      overrides.ORGANIZER_PLATFORM_ENABLED ?? process.env.ORGANIZER_PLATFORM_ENABLED,
      DEFAULTS.ORGANIZER_PLATFORM_ENABLED,
    ),
    ORGANIZER_PENDING_FESTIVAL_CAP: readInt(
      overrides.ORGANIZER_PENDING_FESTIVAL_CAP || process.env.ORGANIZER_PENDING_FESTIVAL_CAP,
      DEFAULTS.ORGANIZER_PENDING_FESTIVAL_CAP,
      0,
    ),
    ORGANIZER_ACTIVE_FESTIVAL_CAP: readInt(
      overrides.ORGANIZER_ACTIVE_FESTIVAL_CAP || process.env.ORGANIZER_ACTIVE_FESTIVAL_CAP,
      DEFAULTS.ORGANIZER_ACTIVE_FESTIVAL_CAP,
      1,
    ),
    ORGANIZER_MEMBER_ADD_DAILY_CAP: readInt(
      overrides.ORGANIZER_MEMBER_ADD_DAILY_CAP || process.env.ORGANIZER_MEMBER_ADD_DAILY_CAP,
      DEFAULTS.ORGANIZER_MEMBER_ADD_DAILY_CAP,
      1,
    ),
    ORGANIZER_UPLOAD_MB_CAP: readInt(
      overrides.ORGANIZER_UPLOAD_MB_CAP || process.env.ORGANIZER_UPLOAD_MB_CAP,
      DEFAULTS.ORGANIZER_UPLOAD_MB_CAP,
      1,
    ),
    ORGANIZER_ANNOUNCEMENT_DAILY_CAP: readInt(
      overrides.ORGANIZER_ANNOUNCEMENT_DAILY_CAP || process.env.ORGANIZER_ANNOUNCEMENT_DAILY_CAP,
      DEFAULTS.ORGANIZER_ANNOUNCEMENT_DAILY_CAP,
      1,
    ),
    ORGANIZER_SCHEDULE_ALERT_HOURLY_CAP: readInt(
      overrides.ORGANIZER_SCHEDULE_ALERT_HOURLY_CAP || process.env.ORGANIZER_SCHEDULE_ALERT_HOURLY_CAP,
      DEFAULTS.ORGANIZER_SCHEDULE_ALERT_HOURLY_CAP,
      1,
    ),

    // Deep linking (AASA and assetlinks). The built-in Android certs are always served;
    // APPLE_TEAM_ID comes from `...oauth` below; the AASA file and Apple sign-in share it.
    // The env list adds to the built-in certs; it never removes them.
    ANDROID_CERT_FINGERPRINTS:
      overrides.ANDROID_CERT_FINGERPRINTS ??
      [...new Set([...ANDROID_APP_SIGNING_CERTS, ...(process.env.ANDROID_CERT_FINGERPRINTS || '').split(',')]
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean))].join(','),

    // Sign in with Google, Apple and Discord (see oauthProviderStatus).
    ...oauth,
    APPLE_BUNDLE_ID: overrides.APPLE_BUNDLE_ID || process.env.APPLE_BUNDLE_ID || 'us.festie.app',
    ...oauthProviderStatus(oauth),
    DISCORD_BOT_API_KEY_SHA256: /^[0-9a-f]{64}$/.test(botKeyHash) ? botKeyHash : '',

    // Resend transactional email (optional — email features disabled when unset)
    // `??`, not `||`: an explicit '' override means "outbound email is off".
    // With `||` an empty override fell through to the ambient key, so a test
    // that passed '' to disable sending got the real key and hit the provider.
    RESEND_API_KEY: overrides.RESEND_API_KEY ?? process.env.RESEND_API_KEY ?? '',
    EMAIL_FROM: overrides.EMAIL_FROM || process.env.EMAIL_FROM || 'Festie <no-reply@festie.us>',
    // CAN-SPAM postal address for the re-engagement footer. Kept out of the public repo; unset omits the line.
    EMAIL_POSTAL_ADDRESS: (overrides.EMAIL_POSTAL_ADDRESS ?? process.env.EMAIL_POSTAL_ADDRESS ?? '').trim(),
    // Signs the unsubscribe links in marketing email. Separate from SESSION_SECRET so rotating that does not break links already sent; unset falls back to it.
    EMAIL_UNSUBSCRIBE_SECRET: overrides.EMAIL_UNSUBSCRIBE_SECRET || process.env.EMAIL_UNSUBSCRIBE_SECRET || '',

    REFRESH_TOKEN_TTL: readInt(
      overrides.REFRESH_TOKEN_TTL || process.env.REFRESH_TOKEN_TTL,
      DEFAULTS.REFRESH_TOKEN_TTL,
      60000,
    ),
    MAX_LOGIN_FAILURES: maxLoginFailures,
    // Account-wide lock across all IPs. Kept above MAX_LOGIN_FAILURES so it never pre-empts the per-IP lock.
    LOGIN_GLOBAL_LOCK_FAILURES: Math.max(
      readInt(
        overrides.LOGIN_GLOBAL_LOCK_FAILURES || process.env.LOGIN_GLOBAL_LOCK_FAILURES,
        DEFAULTS.LOGIN_GLOBAL_LOCK_FAILURES,
        1,
      ),
      maxLoginFailures + 1,
    ),
    LOGIN_LOCKOUT_MS: readInt(
      overrides.LOGIN_LOCKOUT_MS || process.env.LOGIN_LOCKOUT_MS,
      DEFAULTS.LOGIN_LOCKOUT_MS,
      1000,
    ),
    PROFILE_RATE_LIMIT_MAX: readInt(
      overrides.PROFILE_RATE_LIMIT_MAX || process.env.PROFILE_RATE_LIMIT_MAX,
      DEFAULTS.PROFILE_RATE_LIMIT_MAX,
      1,
    ),
    OVERLAP_RATE_LIMIT_MAX: readInt(
      overrides.OVERLAP_RATE_LIMIT_MAX || process.env.OVERLAP_RATE_LIMIT_MAX,
      DEFAULTS.OVERLAP_RATE_LIMIT_MAX,
      1,
    ),
    ADMIN_WRITE_RATE_LIMIT_MAX: readInt(
      overrides.ADMIN_WRITE_RATE_LIMIT_MAX || process.env.ADMIN_WRITE_RATE_LIMIT_MAX,
      DEFAULTS.ADMIN_WRITE_RATE_LIMIT_MAX,
      1,
    ),
    IDEMPOTENCY_TTL: readInt(overrides.IDEMPOTENCY_TTL || process.env.IDEMPOTENCY_TTL, DEFAULTS.IDEMPOTENCY_TTL, 1000),
    IDEMPOTENCY_MAX_ENTRIES: readInt(
      overrides.IDEMPOTENCY_MAX_ENTRIES || process.env.IDEMPOTENCY_MAX_ENTRIES,
      DEFAULTS.IDEMPOTENCY_MAX_ENTRIES,
      100,
    ),
    ERROR_DEDUP_WINDOW: readInt(
      overrides.ERROR_DEDUP_WINDOW || process.env.ERROR_DEDUP_WINDOW,
      DEFAULTS.ERROR_DEDUP_WINDOW,
      1000,
    ),
    ERROR_DEDUP_MAX: readInt(overrides.ERROR_DEDUP_MAX || process.env.ERROR_DEDUP_MAX, DEFAULTS.ERROR_DEDUP_MAX, 10),
    ERROR_DEDUP_CLEANUP_INTERVAL_MS: readInt(
      overrides.ERROR_DEDUP_CLEANUP_INTERVAL_MS || process.env.ERROR_DEDUP_CLEANUP_INTERVAL_MS,
      DEFAULTS.ERROR_DEDUP_CLEANUP_INTERVAL_MS,
      1000,
    ),
    PG_POOL_MIN: readInt(overrides.PG_POOL_MIN || process.env.PG_POOL_MIN, DEFAULTS.PG_POOL_MIN, 1, 20),
    PG_POOL_MAX: readInt(overrides.PG_POOL_MAX || process.env.PG_POOL_MAX, DEFAULTS.PG_POOL_MAX, 2, 50),
    EMAIL_VERIFY_TOKEN_TTL_HOURS: readInt(
      overrides.EMAIL_VERIFY_TOKEN_TTL_HOURS || process.env.EMAIL_VERIFY_TOKEN_TTL_HOURS,
      DEFAULTS.EMAIL_VERIFY_TOKEN_TTL_HOURS,
      1,
      168,
    ),

    RESET_TOKEN_TTL: readInt(overrides.RESET_TOKEN_TTL || process.env.RESET_TOKEN_TTL, DEFAULTS.RESET_TOKEN_TTL, 60_000),
    MAX_IMPORT_SETS: readInt(overrides.MAX_IMPORT_SETS || process.env.MAX_IMPORT_SETS, DEFAULTS.MAX_IMPORT_SETS, 1),
    MAX_REMINDERS: readInt(overrides.MAX_REMINDERS || process.env.MAX_REMINDERS, DEFAULTS.MAX_REMINDERS, 1),
    SPOTIFY_CACHE_TTL_MS: readInt(
      overrides.SPOTIFY_CACHE_TTL_MS || process.env.SPOTIFY_CACHE_TTL_MS,
      DEFAULTS.SPOTIFY_CACHE_TTL_MS,
      1000,
    ),
    SPOTIFY_CACHE_MAX: readInt(
      overrides.SPOTIFY_CACHE_MAX || process.env.SPOTIFY_CACHE_MAX,
      DEFAULTS.SPOTIFY_CACHE_MAX,
      1,
    ),
    MAX_EXPORT_COOLDOWN_ENTRIES: readInt(
      overrides.MAX_EXPORT_COOLDOWN_ENTRIES || process.env.MAX_EXPORT_COOLDOWN_ENTRIES,
      DEFAULTS.MAX_EXPORT_COOLDOWN_ENTRIES,
      1,
    ),
    MEMORY_WARNING_MB: readInt(
      overrides.MEMORY_WARNING_MB || process.env.MEMORY_WARNING_MB,
      DEFAULTS.MEMORY_WARNING_MB,
      64,
    ),
    MEMORY_CHECK_INTERVAL_MS: readInt(
      overrides.MEMORY_CHECK_INTERVAL_MS || process.env.MEMORY_CHECK_INTERVAL_MS,
      DEFAULTS.MEMORY_CHECK_INTERVAL_MS,
      1000,
    ),
    REMINDER_TICK_INTERVAL_MS: readInt(
      overrides.REMINDER_TICK_INTERVAL_MS || process.env.REMINDER_TICK_INTERVAL_MS,
      DEFAULTS.REMINDER_TICK_INTERVAL_MS,
      1000,
    ),
    REMINDER_FIRE_WINDOW_MS: readInt(
      overrides.REMINDER_FIRE_WINDOW_MS || process.env.REMINDER_FIRE_WINDOW_MS,
      DEFAULTS.REMINDER_FIRE_WINDOW_MS,
      1000,
    ),
    REMINDER_DEDUP_TTL_MS: readInt(
      overrides.REMINDER_DEDUP_TTL_MS || process.env.REMINDER_DEDUP_TTL_MS,
      DEFAULTS.REMINDER_DEDUP_TTL_MS,
      1000,
    ),
    TOKEN_CLEANUP_INTERVAL_MS: readInt(
      overrides.TOKEN_CLEANUP_INTERVAL_MS || process.env.TOKEN_CLEANUP_INTERVAL_MS,
      DEFAULTS.TOKEN_CLEANUP_INTERVAL_MS,
      1000,
    ),
    WEATHER_API_TIMEOUT_MS: readInt(
      overrides.WEATHER_API_TIMEOUT_MS || process.env.WEATHER_API_TIMEOUT_MS,
      DEFAULTS.WEATHER_API_TIMEOUT_MS,
      1000,
    ),

    // Webhook / FCM retry integration
    WEBHOOK_TOKEN_HMAC_KEY:
      overrides.WEBHOOK_TOKEN_HMAC_KEY || process.env.WEBHOOK_TOKEN_HMAC_KEY || DEFAULTS.WEBHOOK_TOKEN_HMAC_KEY,
    WEBHOOK_RETRY_TIMEOUT_MS: readInt(
      overrides.WEBHOOK_RETRY_TIMEOUT_MS || process.env.WEBHOOK_RETRY_TIMEOUT_MS,
      DEFAULTS.WEBHOOK_RETRY_TIMEOUT_MS,
      1000,
    ),
    FCM_RETRY_WEBHOOK_URL:
      overrides.FCM_RETRY_WEBHOOK_URL || process.env.FCM_RETRY_WEBHOOK_URL || DEFAULTS.FCM_RETRY_WEBHOOK_URL,

    // Spotify (optional — lineup import / search disabled when unset)
    SPOTIFY_CLIENT_ID: overrides.SPOTIFY_CLIENT_ID || process.env.SPOTIFY_CLIENT_ID || DEFAULTS.SPOTIFY_CLIENT_ID,
    SPOTIFY_CLIENT_SECRET:
      overrides.SPOTIFY_CLIENT_SECRET || process.env.SPOTIFY_CLIENT_SECRET || DEFAULTS.SPOTIFY_CLIENT_SECRET,

    // Cluster / observability
    CLUSTER_SIZE: Number(readInt(overrides.CLUSTER_SIZE || process.env.CLUSTER_SIZE, DEFAULTS.CLUSTER_SIZE, 1, 64)),
    LOG_LEVEL: overrides.LOG_LEVEL || process.env.LOG_LEVEL || DEFAULTS.LOG_LEVEL,
    SENTRY_DSN: overrides.SENTRY_DSN || process.env.SENTRY_DSN || DEFAULTS.SENTRY_DSN,
    METRICS_TOKEN: overrides.METRICS_TOKEN || process.env.METRICS_TOKEN || DEFAULTS.METRICS_TOKEN,
    SENTRY_TRACES_RATE: Number(
      overrides.SENTRY_TRACES_RATE ?? process.env.SENTRY_TRACES_RATE ?? DEFAULTS.SENTRY_TRACES_RATE,
    ),
    SENTRY_PROFILES_RATE: Number(
      overrides.SENTRY_PROFILES_RATE ?? process.env.SENTRY_PROFILES_RATE ?? DEFAULTS.SENTRY_PROFILES_RATE,
    ),
    SENTRY_RELEASE: String(
      overrides.SENTRY_RELEASE || process.env.SENTRY_RELEASE
        || (typeof __GIT_SHA__ === 'string' ? __GIT_SHA__ : '') || DEFAULTS.SENTRY_RELEASE,
    ).trim(),
    FESTIE_ENV_LABEL: String(
      overrides.FESTIE_ENV_LABEL ?? process.env.FESTIE_ENV_LABEL ?? DEFAULTS.FESTIE_ENV_LABEL,
    ).trim().toUpperCase().slice(0, 20),
    APP_VERSION: overrides.APP_VERSION || process.env.APP_VERSION || APP_VERSION || DEFAULTS.APP_VERSION,

    // SESSION_SECRET keys the HMAC that hashes client IPs for the per-IP login lockout (lib/helpers/ip-key.ts).
    // Rotating it resets every per-IP lockout counter. Session tokens themselves are random opaque
    // strings stored server-side (SHA-256 hashed), not signed with it.
    // See ADR-004 for the CSRF/session security design rationale.
    SESSION_SECRET: overrides.SESSION_SECRET || process.env.SESSION_SECRET || '',
  };

  assertNoMiscasedOverrides(overrides, Object.keys(result));
  return result;
}
