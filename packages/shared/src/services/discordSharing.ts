import { DISCORD_CONSENT_VERSION } from '../constants/discordCopy';
import { api } from './api';

/** POST /auth/oauth/discord/link-ticket: a single-use ticket (5 minutes) that lets the app start a link or reauth flow. Link needs a recent auth. */
export async function createDiscordLinkTicket(intent: 'link' | 'reauth'): Promise<string> {
  const res = await api.post<{ ticket: string }>('/auth/oauth/discord/link-ticket', { intent });
  return res.ticket;
}

/** Whether people in the party favors server may compare this user's picks with /clash. Off by default. */
export async function getDiscordSharing(): Promise<boolean> {
  const res = await api.get<{ enabled: boolean }>('/account/discord-sharing');
  return res.enabled === true;
}

export async function setDiscordSharing(enabled: boolean): Promise<boolean> {
  const res = await api.put<{ enabled: boolean }>('/account/discord-sharing', enabled ? { enabled, copyVersion: DISCORD_CONSENT_VERSION } : { enabled });
  return res.enabled === true;
}
