/**
 * Copyright (c) 2026 Asir Khan. All rights reserved.
 * All Rights Reserved. See the LICENSE file.
 */
/**
 * Provider sign-in pieces shared by routes/oauth.ts and routes/oauth-discord.ts.
 */

import crypto from 'crypto';
import type { Identity, IdentityProvider } from '../db/stores/identities';
import { usernameTaken } from './sign-in';

/** The public shape of a linked identity: no subject, no token. */
export const publicIdentity = (i: Identity) => ({
  provider: i.provider,
  email: i.email,
  isPrivateEmail: i.isPrivateEmail,
  createdAt: i.createdAt,
});

export interface PendingSignup {
  provider: IdentityProvider;
  subject: string;
  email: string | null;
  emailVerified: boolean;
  isPrivateEmail: boolean;
  appleRefreshTokenEnc: string | null;
  name: string | null;
  /** Discord only: the CDN avatar URL to import once the account exists. */
  avatarUrl?: string | null;
  /** The anonymous ?ref= of the Discord flow; /oauth/complete counts it when the body has none. */
  ref?: string;
}

/** A username suggestion only: the given name, else the email local part. */
function usernameBase(name: string | null, email: string | null): string {
  const source = name || (email ? email.split('@')[0] : '') || '';
  const base = source.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 30);
  return base.length >= 2 ? base : 'festie-fan';
}

export function createIdentityHelpers(deps: any) {
  const { stores, getUserById } = deps;

  // The identity's user, or the soft-deleted user inside its 30-day window (login reactivates it).
  async function loadIdentityUser(identity: { userId: string }) {
    const active = await getUserById(identity.userId);
    if (active) return active;
    const username = await stores.users.findRecentlyDeletedUsername(identity.userId);
    if (!username) return null;
    const deleted = await stores.users.findDeletedByUsername(username);
    return deleted?.id === identity.userId ? deleted : null;
  }

  async function suggestUsername(name: string | null, email: string | null): Promise<string> {
    const base = usernameBase(name, email);
    let candidate = base;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (!(await usernameTaken(candidate, stores))) return candidate;
      const digits = String(crypto.randomInt(10, 10_000));
      candidate = `${base.slice(0, 30 - digits.length)}${digits}`;
    }
    return candidate;
  }

  return { loadIdentityUser, suggestUsername };
}
