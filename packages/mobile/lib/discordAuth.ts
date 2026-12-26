import { useAuthStore } from '@festie/shared/stores';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import {
  getProviders,
  isApiClientError,
  mapErrorToUserMessage,
  redeemDiscordCode,
  type ReauthBody,
} from '@festie/shared/services';
import { createDiscordLinkTicket } from '@festie/shared/services/discordSharing';
import type { ProviderSignInResult, ProviderSignupPayload } from '@festie/shared/types';
import { appleAvailable, discordSignIn } from './nativeProviders';

// Own keys only: a festie:// link can carry any string as the error, and 'constructor' must not read as copy.
const knownErrorCopy = (code: string | undefined): string | undefined =>
  code !== undefined && Object.hasOwn(DISCORD_MOBILE_COPY.errors, code) ? DISCORD_MOBILE_COPY.errors[code] : undefined;

/** Words for a Discord flow error code (from the redirect or from /redeem). */
export function discordErrorMessage(code: string | undefined): string {
  return knownErrorCopy(code) ?? DISCORD_MOBILE_COPY.failed;
}

const failureMessage = (err: unknown) =>
  (isApiClientError(err) ? knownErrorCopy(err.code) : undefined) ?? mapErrorToUserMessage(err, DISCORD_MOBILE_COPY.failed);

/** The server offers Discord only when its OAuth is configured. A failed read throws, so the caller shows the network message. */
export async function discordOffered(): Promise<boolean> {
  return (await getProviders()).discord != null;
}

/** Why a /discord/<action> link cannot start, as user copy, or null when it can. Sign-in on iOS needs Sign in with Apple beside it (App Store 4.8), as the buttons do. */
export async function discordStartBlock(action: 'signin' | 'link', platform: string): Promise<string | null> {
  if (!(await discordOffered())) return action === 'link' ? DISCORD_MOBILE_COPY.linkUnavailable : DISCORD_MOBILE_COPY.unavailable;
  if (action === 'signin' && platform === 'ios' && !(await appleAvailable())) return DISCORD_MOBILE_COPY.unavailable;
  return null;
}

/** App Store 4.8: on iOS a third-party sign-in only appears beside a working Sign in with Apple button. */
export function discordSignInVisible(mode: 'signin' | 'link' | 'reauth', platform: string, discordOk: boolean, appleOk: boolean): boolean {
  return mode === 'signin' && discordOk && (platform !== 'ios' || appleOk);
}

export type DiscordLoginOutcome =
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string }
  | { kind: 'signed-in'; reactivated: boolean }
  | { kind: 'needs-signup'; payload: ProviderSignupPayload };

/** Trades a finished login code for a session. Shared by the button, the festie:// route and /discord/signin. */
export async function redeemDiscordLogin(code: string, appVerifier: string): Promise<DiscordLoginOutcome> {
  try {
    const result: ProviderSignInResult = await useAuthStore.getState().redeemDiscord(code, appVerifier);
    return result.status === 'needs-signup'
      ? { kind: 'needs-signup', payload: result }
      : { kind: 'signed-in', reactivated: result.reactivated };
  } catch (err) {
    return { kind: 'error', message: failureMessage(err) };
  }
}

export async function discordLogin(): Promise<DiscordLoginOutcome> {
  try {
    const r = await discordSignIn('login');
    if (r.kind === 'cancelled') return r;
    if (r.kind === 'error') return { kind: 'error', message: discordErrorMessage(r.error) };
    return redeemDiscordLogin(r.code, r.appVerifier);
  } catch (err) {
    return { kind: 'error', message: failureMessage(err) };
  }
}

/** Link Discord to the signed-in account. The ticket call throws REAUTH_REQUIRED when the last check is old, so run it through withReauth. Null means cancelled, also when `left` says that the person is gone before the browser opens. */
export async function discordLink(left?: () => boolean): Promise<{ linked: true } | { error: string } | null> {
  const ticket = await createDiscordLinkTicket('link');
  if (left?.()) return null;
  const r = await discordSignIn('link', ticket);
  if (r.kind === 'cancelled') return null;
  if (r.kind === 'error') return { error: discordErrorMessage(r.error) };
  try {
    const res = await redeemDiscordCode(r.code, r.appVerifier);
    return res.status === 'linked' ? { linked: true } : { error: DISCORD_MOBILE_COPY.failed };
  } catch (err) {
    return { error: failureMessage(err) };
  }
}

/** A fresh Discord credential for the reauth dialog. withReauth redeems the code, which stamps the session. */
export async function discordReauth(): Promise<ReauthBody | { error: string } | null> {
  try {
    const r = await discordSignIn('reauth', await createDiscordLinkTicket('reauth'));
    if (r.kind === 'cancelled') return null;
    if (r.kind === 'error') return { error: discordErrorMessage(r.error) };
    return { provider: 'discord', code: r.code, appVerifier: r.appVerifier };
  } catch (err) {
    return { error: failureMessage(err) };
  }
}
