/**
 * Copyright (c) 2026 Asir Khan. All rights reserved.
 * All Rights Reserved. See the LICENSE file.
 */
/**
 * Sign in with Discord, mounted at /api/v1/auth. Authorization code + PKCE through the browser,
 * bound to the client that started it.
 * GET  /oauth/discord/start        - redirect to Discord (login, link or reauth; web or app)
 * GET  /oauth/discord/callback     - Discord's redirect: store a one-time outcome, hand its code to the client
 * POST /oauth/discord/redeem       - the bound client trades the code for a session, a link or a reauth stamp
 * POST /oauth/discord/link-ticket  - the app asks for a one-time ticket to start a link or reauth
 *
 * Binding: the web flow rides a flow cookie, the app flow an app_challenge and app_verifier pair.
 * The callback writes no identity and no session; /redeem commits. The stored outcome never holds
 * a Festie token, because auth_oauth_states.payload is plaintext.
 */

import crypto from 'crypto';
import type { NextFunction, Request, Response, Router } from 'express';
import { REAUTH_WINDOW_MS } from '../lib/app-context/session';
import { createIdentityHelpers, publicIdentity, type PendingSignup } from '../lib/auth/identity-helpers';
import { finishSignIn } from '../lib/auth/sign-in';
import { isAllowedName } from '../lib/helpers/name-filter';
import { parseCookies } from '../lib/helpers/sanitize';
import {
  createPkcePair,
  DISCORD_AUTHORIZE_URL,
  discordAvatarUrl,
  type DiscordProfile,
  fetchDiscordProfile,
  sha256base64url,
} from '../lib/oauth/discord';
import { OAUTH_MESSAGES, isProviderEnabled } from '../lib/oauth/accept';
import { sha256hex } from '../lib/oauth/verify';
import type { RouteDeps } from '../lib/types';

// The __Secure- prefix makes browsers refuse the cookie unless it is set with Secure over HTTPS.
const FLOW_COOKIE = '__Secure-festie_discord_flow';
const FLOW_COOKIE_PATH = '/api/v1/auth/oauth/discord';
const STATE_TTL_SECONDS = 600;
const RESULT_TTL_SECONDS = 120;
const TICKET_TTL_SECONDS = 300;
const SIGNUP_TTL_SECONDS = 900;
const APP_REDIRECT = 'festie://oauth/discord';

type Intent = 'login' | 'link' | 'reauth';
type Platform = 'web' | 'app';

/** What /start stores under the hashed `state`. */
interface DiscordState {
  intent: Intent;
  platform: Platform;
  codeVerifier: string;
  flowHash?: string;
  appChallenge?: string;
  userId?: string;
  sessionHash?: string;
  next?: string;
  ref?: string;
}

interface DiscordTicket {
  userId: string;
  intent: 'link' | 'reauth';
  sessionHash: string;
}

type Outcome =
  | { outcome: 'signed-in'; userId: string; identityId: string; subject: string }
  | {
      outcome: 'needs-signup';
      pending: Omit<PendingSignup, 'provider' | 'isPrivateEmail' | 'appleRefreshTokenEnc'>;
      prefill: { suggestedUsername: string; email: string | null; name: string | null };
    }
  | { outcome: 'linked'; userId: string; subject: string; email: string | null; emailVerified: boolean }
  | { outcome: 'reauth-ok'; userId: string }
  | { outcome: 'error'; code: DiscordErrorCode };

/** What the callback stores under the hashed result code: an outcome plus the binding of the flow. */
type DiscordResult = Outcome & Pick<DiscordState, 'platform' | 'flowHash' | 'appChallenge' | 'sessionHash' | 'next' | 'ref'>;

const ERROR_OUTCOMES = {
  cancelled: { status: 400, code: 'DISCORD_CANCELLED', message: 'Discord sign-in was cancelled.' },
  exchange_failed: { status: 502, code: 'DISCORD_EXCHANGE_FAILED', message: 'Discord did not answer. Try again in a moment.' },
  IDENTITY_EMAIL_IN_USE: { status: 409, code: 'IDENTITY_EMAIL_IN_USE', message: OAUTH_MESSAGES.IDENTITY_EMAIL_IN_USE },
  IDENTITY_LINKED_ELSEWHERE: { status: 409, code: 'IDENTITY_LINKED_ELSEWHERE', message: OAUTH_MESSAGES.IDENTITY_LINKED_ELSEWHERE },
  PROVIDER_ALREADY_LINKED: {
    status: 409,
    code: 'PROVIDER_ALREADY_LINKED',
    message: 'You already linked an account from this provider. Unlink it first.',
  },
  IDENTITY_NOT_LINKED: { status: 403, code: 'IDENTITY_NOT_LINKED', message: 'That account is not linked to you.' },
  PROVIDER_TOKEN_INVALID: { status: 401, code: 'PROVIDER_TOKEN_INVALID', message: OAUTH_MESSAGES.PROVIDER_TOKEN_INVALID },
} as const;
type DiscordErrorCode = keyof typeof ERROR_OUTCOMES;

const STATE_INVALID_MESSAGE = 'That Discord sign-in expired or did not start here. Start again.';

const randomToken = () => crypto.randomBytes(32).toString('base64url');

function sameHex(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export default function createDiscordOAuthRoutes(deps: RouteDeps): Router {
  const {
    express,
    config,
    log,
    stores,
    userAuth,
    requireRecentAuth,
    rateLimit,
    validate,
    validateQuery,
    schemas,
    sendSuccess,
    sendError,
    ErrorCodes,
    sanitizeString,
    setNoStore,
    hashSessionToken,
    resolveUserRequestSession,
  } = deps;

  const router = express.Router();
  const { loadIdentityUser, suggestUsername } = createIdentityHelpers(deps);
  const hashToken = (token: string) => hashSessionToken(token);

  // Inert until configured, like the other providers.
  function requireDiscord(_req: Request, res: Response, next: NextFunction) {
    if (isProviderEnabled('discord', config)) return next();
    return sendError(res, 404, OAUTH_MESSAGES.PROVIDER_NOT_CONFIGURED, ErrorCodes.PROVIDER_NOT_CONFIGURED);
  }

  const stateInvalid = (res: Response) => sendError(res, 400, STATE_INVALID_MESSAGE, ErrorCodes.DISCORD_STATE_INVALID);
  // The callback is a top-level navigation, so a bad state lands on the web page, not a JSON body. The platform is
  // unknown before the state lookup, so the redirect is path-relative and never a festie:// link.
  const stateInvalidRedirect = (res: Response) => {
    setNoStore(res);
    res.setHeader('Referrer-Policy', 'no-referrer');
    return res.redirect(302, `/login/discord?error=${ErrorCodes.DISCORD_STATE_INVALID}`);
  };

  const flowCookieValue = (req: Request): string | undefined => parseCookies(req.headers.cookie)[FLOW_COOKIE];

  function clearFlowCookie(res: Response) {
    res.clearCookie(FLOW_COOKIE, { httpOnly: true, secure: true, sameSite: 'lax', path: FLOW_COOKIE_PATH });
  }

  // A web link or reauth flow starts from the signed-in session cookie; a web link also needs a recent re-auth.
  async function webSession(req: Request, res: Response, next: NextFunction) {
    const q = req.validatedQuery as { intent: Intent; platform: Platform };
    if (q.platform !== 'web' || q.intent === 'login') return next();
    return userAuth(req, res, () => {
      if (req.userAuthSource !== 'cookie') {
        return sendError(res, 401, 'Please log in', ErrorCodes.AUTH_REQUIRED);
      }
      return q.intent === 'link' ? requireRecentAuth(req, res, next) : next();
    });
  }

  router.get(
    '/oauth/discord/start',
    rateLimit(20, 'oauth-discord-start'),
    requireDiscord,
    validateQuery(schemas.discordStartQuery),
    webSession,
    async (req: Request, res: Response) => {
      try {
        const q = req.validatedQuery as {
          intent: Intent;
          platform: Platform;
          ticket?: string;
          app_challenge?: string;
          next?: string;
          ref?: string;
        };
        const state: DiscordState = { intent: q.intent, platform: q.platform, codeVerifier: '' };
        if (q.next) state.next = q.next;
        if (q.ref) state.ref = q.ref;

        if (q.platform === 'web') {
          const flowToken = randomToken();
          state.flowHash = sha256hex(flowToken);
          if (q.intent !== 'login') {
            state.userId = req.user.userId;
            state.sessionHash = hashToken(req.userToken);
          }
          res.cookie(FLOW_COOKIE, flowToken, {
            httpOnly: true,
            secure: true,
            sameSite: 'lax',
            path: FLOW_COOKIE_PATH,
            maxAge: STATE_TTL_SECONDS * 1000,
          });
        } else {
          state.appChallenge = q.app_challenge;
          if (q.intent !== 'login') {
            const ticket = await stores.identities.takeState<DiscordTicket>('discord_link_ticket', sha256hex(q.ticket!));
            if (!ticket || ticket.intent !== q.intent) return stateInvalid(res);
            state.userId = ticket.userId;
            state.sessionHash = ticket.sessionHash;
          }
        }

        const pkce = createPkcePair();
        state.codeVerifier = pkce.verifier;
        const stateToken = randomToken();
        await stores.identities.putState('discord_state', sha256hex(stateToken), state, STATE_TTL_SECONDS);

        const params = new URLSearchParams({
          response_type: 'code',
          client_id: config.DISCORD_CLIENT_ID,
          redirect_uri: config.DISCORD_REDIRECT_URI,
          // Reauth only checks who is signed in to Discord; it never reads the email.
          scope: q.intent === 'reauth' ? 'identify' : 'identify email',
          state: stateToken,
          code_challenge: pkce.challenge,
          code_challenge_method: 'S256',
        });
        // Link and reauth force the consent screen: a live Discord browser session alone is too weak a proof.
        if (q.intent !== 'login') params.set('prompt', 'consent');
        setNoStore(res);
        return res.redirect(302, `${DISCORD_AUTHORIZE_URL}?${params.toString()}`);
      } catch (err) {
        log.error('discord start failed', { error: (err as Error).message });
        return sendError(res, 500, 'Discord sign-in failed', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // The Discord helpers of 6.3.5. They read, and never write: /redeem commits the result.
  async function decideOutcome(state: DiscordState, profile: DiscordProfile): Promise<Outcome> {
    const identity = await stores.identities.findBySubject('discord', profile.id);

    if (state.intent === 'reauth') {
      return identity && identity.userId === state.userId
        ? { outcome: 'reauth-ok', userId: identity.userId }
        : { outcome: 'error', code: 'IDENTITY_NOT_LINKED' };
    }

    if (state.intent === 'link') {
      const userId = state.userId!;
      if (identity && identity.userId !== userId) return { outcome: 'error', code: 'IDENTITY_LINKED_ELSEWHERE' };
      if (!identity && (await stores.identities.listByUser(userId)).some((i: { provider: string }) => i.provider === 'discord')) {
        return { outcome: 'error', code: 'PROVIDER_ALREADY_LINKED' };
      }
      return { outcome: 'linked', userId, subject: profile.id, email: profile.email, emailVerified: profile.email !== null };
    }

    if (identity) {
      const user = await loadIdentityUser(identity);
      if (!user) return { outcome: 'error', code: 'PROVIDER_TOKEN_INVALID' };
      return { outcome: 'signed-in', userId: user.id, identityId: identity.id, subject: profile.id };
    }
    // Never auto-link by email, whatever Discord says about it.
    if (profile.email && (await stores.users.emailInUse(profile.email))) {
      return { outcome: 'error', code: 'IDENTITY_EMAIL_IN_USE' };
    }
    const display = sanitizeString((profile.globalName ?? '').replace(/[<>]/g, '').trim(), 50) || null;
    const name = display && isAllowedName(display) ? display : null;
    return {
      outcome: 'needs-signup',
      pending: {
        subject: profile.id,
        email: profile.email,
        emailVerified: profile.email !== null,
        name,
        avatarUrl: discordAvatarUrl(profile.id, profile.avatar),
        ...(state.ref ? { ref: state.ref } : {}),
      },
      prefill: { suggestedUsername: await suggestUsername(profile.username, profile.email), email: profile.email, name },
    };
  }

  router.get(
    '/oauth/discord/callback',
    rateLimit(30, 'oauth-discord-callback'),
    requireDiscord,
    validateQuery(schemas.discordCallbackQuery),
    async (req: Request, res: Response) => {
      try {
        const q = req.validatedQuery as { state: string; code?: string; error?: string };
        const state = await stores.identities.takeState<DiscordState>('discord_state', sha256hex(q.state));
        if (!state) return stateInvalidRedirect(res);
        if (state.platform === 'web') {
          const cookie = flowCookieValue(req);
          if (!cookie || !state.flowHash || !sameHex(sha256hex(cookie), state.flowHash)) return stateInvalidRedirect(res);
        }

        let outcome: Outcome;
        if (q.error || !q.code) {
          outcome = { outcome: 'error', code: 'cancelled' };
        } else {
          try {
            const profile = await fetchDiscordProfile({
              fetchFn: deps.oauth.discordFetch,
              config,
              code: q.code,
              codeVerifier: state.codeVerifier,
              log,
            });
            outcome = await decideOutcome(state, profile);
          } catch (err) {
            log.warn('oauth:discord-exchange-failed', { reason: (err as Error).message });
            outcome = { outcome: 'error', code: 'exchange_failed' };
          }
        }

        // An app error needs no stored result: the app only has to learn why it failed.
        if (state.platform === 'app' && outcome.outcome === 'error') {
          setNoStore(res);
          return res.redirect(302, `${APP_REDIRECT}?error=${encodeURIComponent(outcome.code)}`);
        }

        const result: DiscordResult = {
          ...outcome,
          platform: state.platform,
          flowHash: state.flowHash,
          appChallenge: state.appChallenge,
          sessionHash: state.sessionHash,
          next: state.next,
          ref: state.ref,
        };
        const resultCode = randomToken();
        await stores.identities.putState('discord_result', sha256hex(resultCode), result, RESULT_TTL_SECONDS);

        setNoStore(res);
        // The code is in the URL, so the page it lands on must not leak it in a Referer header.
        res.setHeader('Referrer-Policy', 'no-referrer');
        if (state.platform === 'app') {
          return res.redirect(302, `${APP_REDIRECT}?code=${encodeURIComponent(resultCode)}`);
        }
        // Path-relative on purpose: never built from PUBLIC_ORIGIN, so staging cannot bounce to production.
        const next = state.next ? `&next=${encodeURIComponent(state.next)}` : '';
        // Only a reauth popup may hand its code to a waiting page. A link or login landing must redeem it itself.
        const popup = state.intent === 'reauth' ? '&popup=1' : '';
        return res.redirect(302, `/login/discord?code=${encodeURIComponent(resultCode)}${next}${popup}`);
      } catch (err) {
        log.error('discord callback failed', { error: (err as Error).message });
        return sendError(res, 500, 'Discord sign-in failed', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // True when the redeeming client is the one that started the flow.
  function bindingHolds(req: Request, result: DiscordResult, appVerifier: string | undefined): boolean {
    if (result.platform === 'web') {
      const cookie = flowCookieValue(req);
      return Boolean(cookie && result.flowHash && sameHex(sha256hex(cookie), result.flowHash));
    }
    return Boolean(appVerifier && result.appChallenge && sameHex(sha256base64url(appVerifier), result.appChallenge));
  }

  // The session that started a link or reauth flow, or null after the 401 or 403 is sent.
  async function sessionOfFlow(req: Request, res: Response, userId: string, sessionHash: string | undefined) {
    const resolved = await resolveUserRequestSession(req);
    if (!resolved) {
      sendError(res, 401, 'Please log in', ErrorCodes.AUTH_REQUIRED);
      return null;
    }
    if (resolved.session.userId !== userId || !sessionHash || !sameHex(hashToken(resolved.token), sessionHash)) {
      sendError(res, 403, 'This Discord sign-in belongs to another session.', ErrorCodes.FORBIDDEN);
      return null;
    }
    return resolved;
  }

  router.post(
    '/oauth/discord/redeem',
    rateLimit(20, 'oauth-discord-redeem'),
    requireDiscord,
    validate(schemas.discordRedeem),
    async (req: Request, res: Response) => {
      try {
        const body = req.validatedBody as { code: string; app_verifier?: string };
        const result = await stores.identities.takeState<DiscordResult>('discord_result', sha256hex(body.code));
        if (!result) return stateInvalid(res);
        if (!bindingHolds(req, result, body.app_verifier)) return stateInvalid(res);
        if (result.platform === 'web') clearFlowCookie(res);
        setNoStore(res);

        switch (result.outcome) {
          case 'error': {
            const known = ERROR_OUTCOMES[result.code];
            res.locals.auditDetail = { provider: 'discord', outcome: result.code };
            return sendError(res, known.status, known.message, known.code);
          }
          case 'signed-in': {
            // The identity may have been unlinked between callback and redeem.
            const current = await stores.identities.findBySubject('discord', result.subject);
            if (!current || current.userId !== result.userId) {
              return sendError(res, 401, OAUTH_MESSAGES.PROVIDER_TOKEN_INVALID, ErrorCodes.PROVIDER_TOKEN_INVALID);
            }
            const user = await loadIdentityUser({ userId: result.userId });
            if (!user) return sendError(res, 401, OAUTH_MESSAGES.PROVIDER_TOKEN_INVALID, ErrorCodes.PROVIDER_TOKEN_INVALID);
            await stores.identities.touch(result.identityId);
            // eslint-disable-next-line require-atomic-updates -- res is request-scoped
            res.locals.auditDetail = { provider: 'discord', outcome: 'signed-in' };
            return await finishSignIn(req, res, user, deps, { extra: { status: 'signed-in' } });
          }
          case 'needs-signup': {
            const signupToken = randomToken();
            const pending: PendingSignup = {
              provider: 'discord',
              isPrivateEmail: false,
              appleRefreshTokenEnc: null,
              ...result.pending,
            };
            await stores.identities.putState('signup', sha256hex(signupToken), pending, SIGNUP_TTL_SECONDS);
            // eslint-disable-next-line require-atomic-updates -- res is request-scoped
            res.locals.auditDetail = { provider: 'discord', outcome: 'needs-signup' };
            return sendSuccess(res, {
              status: 'needs-signup',
              signupToken,
              suggestedUsername: result.prefill.suggestedUsername,
              email: result.prefill.email,
              name: result.prefill.name,
            });
          }
          case 'reauth-ok': {
            const resolved = await sessionOfFlow(req, res, result.userId, result.sessionHash);
            if (!resolved) return undefined;
            await stores.sessions.markReauthenticated(hashToken(resolved.token));
            // eslint-disable-next-line require-atomic-updates -- res is request-scoped
            res.locals.auditDetail = { provider: 'discord', outcome: 'reauth-ok' };
            return sendSuccess(res, {
              status: 'reauth-ok',
              reauthUntil: new Date(Date.now() + REAUTH_WINDOW_MS).toISOString(),
            });
          }
          case 'linked': {
            const resolved = await sessionOfFlow(req, res, result.userId, result.sessionHash);
            if (!resolved) return undefined;
            return await linkIdentity(res, result);
          }
          default:
            return stateInvalid(res);
        }
      } catch (err) {
        log.error('discord redeem failed', { error: (err as Error).message });
        return sendError(res, 500, 'Discord sign-in failed', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  // Attach the Discord identity. The callback checked the same two conflicts, but a parallel link can have landed since.
  async function linkIdentity(res: Response, linked: Extract<Outcome, { outcome: 'linked' }>) {
    const { userId, subject } = linked;
    res.locals.auditDetail = { provider: 'discord', outcome: 'linked' };
    const answeredByExisting = async (): Promise<boolean> => {
      const existing = await stores.identities.findBySubject('discord', subject);
      if (!existing) return false;
      if (existing.userId !== userId) {
        sendError(res, 409, OAUTH_MESSAGES.IDENTITY_LINKED_ELSEWHERE, ErrorCodes.IDENTITY_LINKED_ELSEWHERE);
      } else {
        await stores.identities.touch(existing.id);
        sendSuccess(res, { status: 'linked', identity: publicIdentity(existing) });
      }
      return true;
    };
    if (await answeredByExisting()) return undefined;
    try {
      const created = await stores.identities.create({
        userId,
        provider: 'discord',
        subject,
        email: linked.email,
        emailVerified: linked.emailVerified,
      });
      log.info('identity:linked', { userId, provider: 'discord' });
      res.status(201);
      return sendSuccess(res, { status: 'linked', identity: publicIdentity(created) });
    } catch (err: any) {
      if (err?.code !== '23505') throw err;
      if (await answeredByExisting()) return undefined;
      return sendError(res, 409, ERROR_OUTCOMES.PROVIDER_ALREADY_LINKED.message, ErrorCodes.PROVIDER_ALREADY_LINKED);
    }
  }

  // The app has no session cookie to carry into the system browser, so it trades its session for a one-time ticket.
  const recentAuthForLink = (req: Request, res: Response, next: NextFunction) =>
    (req.validatedBody as { intent: string }).intent === 'link' ? requireRecentAuth(req, res, next) : next();

  router.post(
    '/oauth/discord/link-ticket',
    requireDiscord,
    userAuth,
    rateLimit(10, 'oauth-discord-ticket'),
    validate(schemas.discordLinkTicket),
    recentAuthForLink,
    async (req: Request, res: Response) => {
      try {
        const { intent } = req.validatedBody as { intent: 'link' | 'reauth' };
        const ticket = randomToken();
        const payload: DiscordTicket = { userId: req.user.userId, intent, sessionHash: hashToken(req.userToken) };
        await stores.identities.putState('discord_link_ticket', sha256hex(ticket), payload, TICKET_TTL_SECONDS);
        setNoStore(res);
        return sendSuccess(res, { ticket });
      } catch (err) {
        log.error('discord link-ticket failed', { error: (err as Error).message, userId: req.user.userId });
        return sendError(res, 500, 'Discord sign-in failed', ErrorCodes.INTERNAL_ERROR);
      }
    },
  );

  return router;
}
