import { api } from './api';
import type {
  DiscordRedeemRequest,
  DiscordRedeemResponse,
  IdentitySummary,
  LinkedIdentity,
  ProviderCredentialBody,
  ProviderName,
  ProvidersConfig,
} from '../types/oauth';

export function getProviders(): Promise<ProvidersConfig> {
  return api.get<ProvidersConfig>('/auth/providers');
}

export async function getNonce(): Promise<string> {
  const res = await api.post<{ nonce: string }>('/auth/oauth/nonce', {});
  return res.nonce;
}

/**
 * Trade the one-time code of a finished Discord flow. The web flow proves itself with the flow cookie, so
 * `appVerifier` is for the native app only. The caller reads `status` to tell sign-in, sign-up, link and reauth apart.
 */
export function redeemDiscordCode(code: string, appVerifier?: string): Promise<DiscordRedeemResponse> {
  const body: DiscordRedeemRequest = appVerifier ? { code, app_verifier: appVerifier } : { code };
  return api.post<DiscordRedeemResponse>('/auth/oauth/discord/redeem', body);
}

export function listIdentities(): Promise<IdentitySummary> {
  return api.get('/auth/identities');
}

export function linkIdentity(provider: ProviderName, body: ProviderCredentialBody): Promise<LinkedIdentity> {
  return api.post<LinkedIdentity>(`/auth/identities/${provider}`, body);
}

export function unlinkIdentity(provider: ProviderName): Promise<{ unlinked: ProviderName }> {
  return api.delete(`/auth/identities/${provider}`);
}

export function setPassword(body: { newPassword: string; confirmPassword: string }): Promise<{ success: true }> {
  return api.post('/auth/set-password', body);
}

/**
 * Ordered provider buttons for a platform: Apple, Google, Discord. Google needs Apple on iOS (App Store 4.8),
 * Android has no Apple, and web shows Apple only with a services id. Discord needs no native SDK, so it shows wherever the server enables it.
 */
export function availableProviders(
  cfg: ProvidersConfig | null | undefined,
  platform: 'web' | 'ios' | 'android',
): ProviderName[] {
  if (!cfg) return [];
  const google = cfg.google != null;
  const apple = cfg.apple != null;
  const discord = cfg.discord != null;
  const out: ProviderName[] = [];
  if (platform === 'ios') {
    if (!apple) return [];
    out.push('apple');
  } else if (platform === 'web' && apple && cfg.apple?.servicesId) {
    out.push('apple');
  }
  if (google && (platform !== 'ios' || apple)) out.push('google');
  if (discord) out.push('discord');
  return out;
}
