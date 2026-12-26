import { api, getApiBase } from '@festie/shared/services/api';
import { withReauth, type ReauthBody } from '@festie/shared/services/reauth';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { readSignupRef } from '../hooks/useFestivalLoader';

/** Posted by the /login/discord popup, by postMessage to its opener or on DISCORD_POPUP_CHANNEL. */
export const DISCORD_POPUP_MESSAGE = 'festie:discord-code';
const DISCORD_POPUP_CHANNEL = 'festie:discord-reauth';
const PENDING_KEY = 'festie:discord-reauth-pending';
// Equals STATE_TTL_SECONDS in routes/oauth-discord.ts: past it the server rejects the flow anyway.
const PENDING_MAX_AGE_MS = 600_000;

export type DiscordIntent = 'login' | 'link' | 'reauth';

// Mirrors NEXT_PATTERN in lib/schemas/oauth-discord.ts: /start answers 400 JSON to anything else, and it is a page navigation.
const SERVER_NEXT_PATTERN = /^\/(?![/\\])[A-Za-z0-9/_\-.?=&%#]*$/;

function acceptedByServer(next: string): boolean {
  if (next.length > 512 || !SERVER_NEXT_PATTERN.test(next)) return false;
  try {
    return SERVER_NEXT_PATTERN.test(decodeURIComponent(next));
  } catch {
    return false;
  }
}

export function discordStartUrl(intent: DiscordIntent, next?: string): string {
  const params = new URLSearchParams({ intent, platform: 'web' });
  if (next && acceptedByServer(next)) params.set('next', next);
  const ref = intent === 'login' ? readSignupRef() : undefined;
  if (ref) params.set('ref', ref);
  return `${getApiBase()}/auth/oauth/discord/start?${params}`;
}

/** The start route sets the flow cookie and redirects to Discord, so it must be a full page navigation. */
export function goToDiscord(intent: DiscordIntent, next?: string) {
  window.location.assign(discordStartUrl(intent, next));
}

/**
 * Link needs a recent re-auth before /start. A link ticket is the one existing call that answers REAUTH_REQUIRED
 * for a cookie session without side effects (its ticket just expires), so `withReauth` runs the prompt through it.
 * Resolves false when the user cancels the prompt, or when `signal` aborts before the ticket answers.
 */
export async function startDiscordLink(ask: Parameters<typeof withReauth>[1], signal?: AbortSignal): Promise<boolean> {
  const done = await withReauth(() => api.post('/auth/oauth/discord/link-ticket', { intent: 'link' }), ask);
  if (done === null || signal?.aborted) return false;
  goToDiscord('link');
  return true;
}

const POPUP_FEATURES = 'popup,width=520,height=760';
const POPUP_POLL_MS = 500;

function writePending(): string | null {
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    window.localStorage.setItem(PENDING_KEY, token);
    return token;
  } catch {
    return null;
  }
}

function readPending(): string | null {
  try {
    return window.localStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
}

function clearPending(token: string) {
  try {
    // Only our own marker: a newer popup may have replaced it.
    if (readPending() === token) window.localStorage.removeItem(PENDING_KEY);
  } catch {
    // Storage unavailable: nothing was written either.
  }
}

/** True while a reauth popup opened by this browser is still waiting for its code. */
export function hasFreshPendingReauth(): boolean {
  const startedAt = Number.parseInt(readPending() ?? '', 10);
  const age = Date.now() - startedAt;
  return Number.isFinite(age) && age >= -POPUP_POLL_MS && age <= PENDING_MAX_AGE_MS;
}

/**
 * For a popup that lost window.opener to a browsing-context-group switch: hand the code to the waiting page on
 * a BroadcastChannel, which works across groups, and clear the marker. False means nothing could be sent.
 */
export function handOffReauthCode(code: string): boolean {
  if (typeof BroadcastChannel === 'undefined') return false;
  const channel = new BroadcastChannel(DISCORD_POPUP_CHANNEL);
  channel.postMessage({ type: DISCORD_POPUP_MESSAGE, code });
  channel.close();
  try {
    window.localStorage.removeItem(PENDING_KEY);
  } catch {
    // The waiting page expires its own marker.
  }
  return true;
}

let cancelActivePopup: (() => void) | null = null;

/**
 * Re-auth with Discord in a popup. The popup lands on /login/discord, which returns the one-time code.
 * The code comes by postMessage from our own origin, sent by that popup, or on a BroadcastChannel when the
 * Discord round trip cost the popup its opener (COOP can switch the browsing-context group, and popup.closed
 * then reads true at once). A pending marker in localStorage tells the popup to use the channel, and keeps a
 * closed popup from ending the wait. Resolves null when the marker is cleared without a code, expires, the
 * `signal` aborts, or another popup replaces this one. Without a marker (storage blocked) a closed popup resolves null.
 */
export function discordReauthPopup(signal?: AbortSignal): Promise<ReauthBody | null> {
  cancelActivePopup?.();
  const marker = writePending();
  const popup = window.open(discordStartUrl('reauth'), 'festie-discord-reauth', POPUP_FEATURES);
  if (!popup) {
    if (marker) clearPending(marker);
    return Promise.reject(new Error(DISCORD_COPY.popupBlocked));
  }
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(DISCORD_POPUP_CHANNEL);
    let markerGone = false;
    const finish = (value: ReauthBody | null) => {
      window.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', onAbort);
      window.clearInterval(timer);
      channel?.close();
      if (marker) clearPending(marker);
      if (cancelActivePopup === cancel) cancelActivePopup = null;
      resolve(value);
    };
    const cancel = () => finish(null);
    const accept = (data: unknown) => {
      const { type, code } = (data ?? {}) as { type?: unknown; code?: unknown };
      if (type !== DISCORD_POPUP_MESSAGE || typeof code !== 'string' || !code) return;
      finish({ provider: 'discord', code });
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== popup) return;
      accept(event.data);
    };
    const onAbort = () => {
      try {
        popup.close();
      } catch {
        // Already gone.
      }
      finish(null);
    };
    const timer = window.setInterval(() => {
      if (!marker) {
        // A code message queued before the popup closed must win, so resolve one task later.
        if (popup.closed) window.setTimeout(() => finish(null), 0);
        return;
      }
      if (Date.now() - startedAt >= PENDING_MAX_AGE_MS) return finish(null);
      // The popup clears the marker right after it posts the code; the message may land a poll later, so wait one poll.
      if (readPending() !== marker) {
        if (markerGone) finish(null);
        markerGone = true;
      }
    }, POPUP_POLL_MS);
    cancelActivePopup = cancel;
    window.addEventListener('message', onMessage);
    if (channel) channel.onmessage = (event: MessageEvent) => accept(event.data);
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort);
  });
}
