/**
 * Copyright (c) 2026 Asir Khan. All rights reserved.
 * All Rights Reserved. See the LICENSE file.
 */
/**
 * Provider identity pieces shared by routes/oauth.ts, routes/oauth-discord.ts and routes/identities.ts.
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

export const PROVIDER_ALREADY_LINKED_MESSAGE = 'You already linked an account from this provider. Unlink it first.';

interface LinkInput {
  userId: string;
  provider: IdentityProvider;
  subject: string;
  email: string | null;
  emailVerified: boolean;
  isPrivateEmail?: boolean;
  appleRefreshTokenEnc?: string | null;
}

type LinkResult =
  | { kind: 'existing' | 'created'; identity: Identity }
  | { kind: 'elsewhere' }
  | { kind: 'provider-taken' };

/**
 * Attach a provider identity to a signed-in user. An identity never moves between accounts: one that another
 * account holds is refused, and one that this user already holds makes the call idempotent.
 */
export async function linkIdentity(input: LinkInput, stores: any): Promise<LinkResult> {
  const { userId, provider, subject, appleRefreshTokenEnc } = input;

  const findLinked = async (): Promise<LinkResult | null> => {
    const identity: Identity | null = await stores.identities.findBySubject(provider, subject);
    if (!identity) return null;
    if (identity.userId !== userId) return { kind: 'elsewhere' };
    await stores.identities.touch(identity.id, appleRefreshTokenEnc);
    return { kind: 'existing', identity };
  };

  const linked = await findLinked();
  if (linked) return linked;
  try {
    return { kind: 'created', identity: await stores.identities.create(input) };
  } catch (err: any) {
    if (err?.code !== '23505') throw err;
    // Either a parallel link of the same subject won, or this user already has the provider.
    return (await findLinked()) ?? { kind: 'provider-taken' };
  }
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
    return (await getUserById(identity.userId)) ?? stores.users.findDeletedById(identity.userId);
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
