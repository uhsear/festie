// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { z } from 'zod';
import { signupRef } from './auth';

// ════════════════════════════════════════════════════════════════════════════════
// Sign in with Discord (authorization code + PKCE; routes/oauth-discord.ts)
// ════════════════════════════════════════════════════════════════════════════════

const NEXT_PATTERN = /^\/(?![/\\])[A-Za-z0-9/_\-.?=&%#]*$/;
// Only the origin matters for the same-origin check; the real PUBLIC_ORIGIN can be empty in dev.
const NEXT_BASE = 'https://festie.invalid';

function isSafeNext(next: string): boolean {
  if (next.length > 512 || !NEXT_PATTERN.test(next)) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return false;
  }
  if (!NEXT_PATTERN.test(decoded)) return false;
  try {
    return new URL(next, NEXT_BASE).origin === NEXT_BASE;
  } catch {
    return false;
  }
}

// base64url of 32 random bytes or of a SHA-256 digest is always 43 characters.
const token43 = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const nextPath = z.string().max(512).refine(isSafeNext, 'Invalid next path');
// RFC 7636: 43 to 128 characters from the unreserved set.
const appVerifier = z.string().regex(/^[A-Za-z0-9\-._~]{43,128}$/);

export const discordStartQuerySchema = z
  .object({
    intent: z.enum(['login', 'link', 'reauth']),
    platform: z.enum(['web', 'app']),
    ticket: token43.optional(),
    app_challenge: token43.optional(),
    next: nextPath.optional(),
    ref: signupRef,
  })
  .superRefine((q, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (q.platform === 'app') {
      if (!q.app_challenge) issue('app_challenge', 'app_challenge is required for the app');
      if (q.next !== undefined) issue('next', 'next is for the web only');
      if (q.intent !== 'login' && !q.ticket) issue('ticket', 'ticket is required to link or confirm in the app');
      if (q.intent === 'login' && q.ticket) issue('ticket', 'ticket is for link and reauth only');
    } else {
      if (q.app_challenge) issue('app_challenge', 'app_challenge is for the app only');
      if (q.ticket) issue('ticket', 'ticket is for the app only');
    }
  });

export const discordCallbackQuerySchema = z
  .object({
    state: z.string().regex(/^[A-Za-z0-9_-]{20,128}$/),
    code: z.string().min(1).max(512).optional(),
    error: z.string().min(1).max(100).optional(),
    // RFC 9207 issuer. Optional, because Discord does not send it today; wrong when present means a mix-up.
    iss: z.literal('https://discord.com').optional(),
  })
  .refine((q) => q.code !== undefined || q.error !== undefined, 'code or error is required');

export const discordRedeemSchema = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{20,128}$/),
  app_verifier: appVerifier.optional(),
});

export const discordLinkTicketSchema = z.object({ intent: z.enum(['link', 'reauth']) });
