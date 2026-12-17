import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import type { ProviderCredentialBody, ProvidersConfig } from '@festie/shared/types';
import {
  DISCORD_REDIRECT,
  buildDiscordStartUrl,
  createAppVerifier,
  createDiscordFlowTracker,
  parseDiscordRedirect,
  type DiscordIntent,
  type RandomBytes,
} from '@festie/shared/utils/discordFlow';
import { API_ORIGIN } from './apiOrigin';

// The only file that touches the two native sign-in modules. Both load lazily and only after a
// presence check, so a binary built without them (runtime 1.4.0) hides the buttons instead of crashing.

type GoogleConfig = NonNullable<ProvidersConfig['google']>;

// Autolinking links both modules into every new build, so presence alone is not enough: app.config.js
// sets these flags only when the build carries the Apple entitlement or the Google iOS URL scheme.
// Without the scheme, GoogleSignin.signIn on iOS raises a native exception and crashes the app.
const buildFlag = (name: 'appleSignIn' | 'googleSignIn') => Constants.expoConfig?.extra?.[name] === true;
const hasAppleModule = () =>
  buildFlag('appleSignIn') && requireOptionalNativeModule('ExpoAppleAuthentication') != null;
const hasGoogleModule = () =>
  (Platform.OS === 'android' || buildFlag('googleSignIn')) &&
  (NativeModules.RNGoogleSignin ?? TurboModuleRegistry.get('RNGoogleSignin')) != null;

/** The expo-apple-authentication module, or null when this binary lacks it. Used for the native button. */
export async function loadAppleAuthentication() {
  if (!hasAppleModule()) return null;
  return import('expo-apple-authentication');
}

export async function appleAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  const apple = await loadAppleAuthentication();
  return apple ? apple.isAvailableAsync() : false;
}

export function googleAvailable(): boolean {
  return hasGoogleModule();
}

export async function appleCredential(nonce: string): Promise<ProviderCredentialBody | null> {
  const apple = await loadAppleAuthentication();
  if (!apple) throw new Error('Sign in with Apple is not available in this version of the app.');
  try {
    const c = await apple.signInAsync({
      requestedScopes: [apple.AppleAuthenticationScope.FULL_NAME, apple.AppleAuthenticationScope.EMAIL],
      nonce,
    });
    if (!c.identityToken) throw new Error('Apple did not return an identity token.');
    return {
      idToken: c.identityToken,
      nonce,
      authorizationCode: c.authorizationCode ?? undefined,
      name: { givenName: c.fullName?.givenName ?? undefined, familyName: c.fullName?.familyName ?? undefined },
    };
  } catch (err) {
    if ((err as { code?: string }).code === 'ERR_REQUEST_CANCELED') return null;
    throw err;
  }
}

let googleConfigured = false;

export async function googleCredential(cfg: GoogleConfig): Promise<ProviderCredentialBody | null> {
  if (!hasGoogleModule()) throw new Error('Google sign-in is not available in this version of the app.');
  const { GoogleSignin } = await import('@react-native-google-signin/google-signin');
  if (!googleConfigured) {
    GoogleSignin.configure({ webClientId: cfg.webClientId, iosClientId: cfg.iosClientId ?? undefined });
    googleConfigured = true;
  }
  if (Platform.OS === 'android') await GoogleSignin.hasPlayServices();
  const r = await GoogleSignin.signIn();
  if (r.type === 'cancelled') return null;
  const idToken = r.data.idToken;
  // Festie keeps its own session; signing out here makes the next tap show the account chooser.
  await GoogleSignin.signOut();
  if (!idToken) throw new Error('Google did not return an ID token.');
  return { idToken };
}

// Hermes may not define globalThis.crypto, so fall back to expo-crypto, which ships in the binary as a dependency of another Expo module.
// Null when neither exists: the Discord buttons then hide instead of throwing on tap.
async function loadRandomBytes(): Promise<RandomBytes | null> {
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) return (n) => c.getRandomValues!(new Uint8Array(n));
  if (requireOptionalNativeModule('ExpoCrypto') == null) return null;
  const { getRandomValues } = await import('expo-crypto');
  return (n) => getRandomValues(new Uint8Array(n));
}

export async function discordAvailable(): Promise<boolean> {
  return (await loadRandomBytes()) != null;
}

/** The one Discord flow this app started. app/oauth/discord.tsx may finish only a flow held here. */
export const discordFlow = createDiscordFlowTracker();

export type DiscordSignInResult =
  | { kind: 'code'; code: string; appVerifier: string }
  | { kind: 'error'; error: string }
  | { kind: 'cancelled' };

/**
 * Runs Discord in an in-app browser session and returns the one-time code with the verifier that redeems it.
 * Needs no native module, only expo-web-browser. The verifier lives in memory and never leaves the device
 * until /redeem. `ticket` is required for the link and reauth intents.
 */
export async function discordSignIn(intent: DiscordIntent, ticket?: string): Promise<DiscordSignInResult> {
  const random = await loadRandomBytes();
  if (!random) throw new Error('Discord sign-in is not available on this device.');
  const verifier = createAppVerifier(random);
  const url = buildDiscordStartUrl({ origin: API_ORIGIN, intent, verifier, ticket });
  const WebBrowser = await import('expo-web-browser');
  discordFlow.begin(intent, verifier);
  let result: Awaited<ReturnType<typeof WebBrowser.openAuthSessionAsync>>;
  try {
    result = await WebBrowser.openAuthSessionAsync(url, DISCORD_REDIRECT);
  } catch (err) {
    discordFlow.take();
    throw err;
  }
  if (result.type !== 'success') {
    discordFlow.sessionEnded();
    return { kind: 'cancelled' };
  }
  const redirect = parseDiscordRedirect(result.url);
  const flow = discordFlow.take();
  if (!flow || redirect.kind === 'ignore') return { kind: 'cancelled' };
  if (redirect.kind === 'error') {
    return redirect.error === 'cancelled' ? { kind: 'cancelled' } : { kind: 'error', error: redirect.error };
  }
  return { kind: 'code', code: redirect.code, appVerifier: flow.verifier };
}
