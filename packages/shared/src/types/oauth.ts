import type { User } from './domain';

export type ProviderName = 'google' | 'apple' | 'discord';

export interface ProvidersConfig {
  google: { webClientId: string; iosClientId?: string | null } | null;
  apple: { servicesId?: string | null; redirectUri?: string | null } | null;
  /** `{}` when Discord sign-in is on; null or absent (an older server) when it is off. */
  discord?: Record<string, never> | null;
}

export interface LinkedIdentity {
  provider: ProviderName;
  email: string | null;
  isPrivateEmail: boolean;
  createdAt: string;
}

/** GET /auth/identities. `hasPassword === false` marks a provider-only account. */
export interface IdentitySummary {
  hasPassword: boolean;
  identities: LinkedIdentity[];
}

export interface ProviderCredentialBody {
  idToken: string;
  nonce?: string;
  authorizationCode?: string;
  redirectUri?: string;
  name?: { givenName?: string; familyName?: string };
}

/** POST /auth/oauth/discord/redeem: the one-time code of a finished Discord flow, traded by the client that started it. */
export interface DiscordRedeemRequest {
  code: string;
  /** The app's PKCE-style verifier. The web flow rides a cookie instead. */
  app_verifier?: string;
}

export type DiscordRedeemResponse =
  | { status: 'signed-in'; user: User; token?: string; roles?: string[]; reactivated?: boolean }
  | ProviderSignupPayload
  | { status: 'linked'; identity: LinkedIdentity }
  | { status: 'reauth-ok'; reauthUntil: string };

export interface ProviderSignupPayload {
  status: 'needs-signup';
  signupToken: string;
  suggestedUsername: string;
  email: string | null;
  name: string | null;
}

export type ProviderSignInResult = { status: 'signed-in'; reactivated: boolean } | ProviderSignupPayload;

export interface ProviderSignupCompleteRequest {
  signupToken: string;
  username: string;
  dateOfBirth: string;
  tosAccepted: true;
  /** Anonymous ?ref= sign-up source; the server drops anything that is not a valid ref. */
  ref?: string;
}
