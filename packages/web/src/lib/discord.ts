import { api, getApiBase } from '@festie/shared/services/api';
import { withReauth, type ReauthBody } from '@festie/shared/services/admin';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { readSignupRef } from '../hooks/useFestivalLoader';

/** Posted by the /login/discord popup to the window that opened it. */
export const DISCORD_POPUP_MESSAGE = 'festie:discord-code';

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
 * Resolves false when the user cancels the prompt.
 */
export async function startDiscordLink(ask: Parameters<typeof withReauth>[1]): Promise<boolean> {
  const done = await withReauth(() => api.post('/auth/oauth/discord/link-ticket', { intent: 'link' }), ask);
  if (done === null) return false;
  goToDiscord('link');
  return true;
}

const POPUP_FEATURES = 'popup,width=520,height=760';
const POPUP_POLL_MS = 500;

/**
 * Re-auth with Discord in a popup. The popup lands on /login/discord, which posts the one-time code back.
 * Only a message from our own origin, sent by that popup, counts. Resolves null when the user closes the popup.
 */
export function discordReauthPopup(): Promise<ReauthBody | null> {
  const popup = window.open(discordStartUrl('reauth'), 'festie-discord-reauth', POPUP_FEATURES);
  if (!popup) return Promise.reject(new Error(DISCORD_COPY.popupBlocked));
  return new Promise((resolve) => {
    const finish = (value: ReauthBody | null) => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(timer);
      resolve(value);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== popup) return;
      const data = event.data as { type?: unknown; code?: unknown } | null;
      if (data?.type !== DISCORD_POPUP_MESSAGE || typeof data.code !== 'string' || !data.code) return;
      finish({ provider: 'discord', code: data.code });
    };
    const timer = window.setInterval(() => {
      // A code message queued before the popup closed must win, so resolve one task later.
      if (popup.closed) window.setTimeout(() => finish(null), 0);
    }, POPUP_POLL_MS);
    window.addEventListener('message', onMessage);
  });
}
