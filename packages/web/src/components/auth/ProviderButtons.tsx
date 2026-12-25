import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@festie/shared';
import { getNonce, getProviders, availableProviders } from '@festie/shared/services/oauth';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { AUTH_COPY, COPY, PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { DISCORD_BRAND } from '@festie/shared/brand/providerMarks';
import { ACCOUNT_REACTIVATED_MESSAGE } from '@festie/shared/stores/authStore';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { ProviderCredentialBody, ProviderName } from '@festie/shared/types';
import Button from '../ui/Button';
import { useToast } from '../../lib/toastContext';
import { cn } from '../../lib/utils';
import { APPLE_JS_SRC, GOOGLE_GSI_SRC, loadScript } from '../../lib/providerScripts';
import { goToDiscord } from '../../lib/discord';
import { startSignedInHandoff } from '../../hooks/useFestivalLoader';

interface GoogleId {
  initialize(cfg: Record<string, unknown>): void;
  renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
}
interface AppleAuth {
  init(cfg: Record<string, unknown>): void;
  signIn(): Promise<{
    authorization: { code?: string; id_token: string; state?: string };
    user?: { name?: { firstName?: string; lastName?: string } };
  }>;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
    AppleID?: { auth: AppleAuth };
  }
}

interface ProviderButtonsProps {
  mode: 'signin' | 'link' | 'reauth';
  /** Required for `link` and `reauth`: receives the provider token instead of signing in. */
  onCredential?: (provider: ProviderName, body: ProviderCredentialBody) => void | Promise<void>;
  /** Limit the buttons to these providers, e.g. the unlinked ones for `link` or the linked ones for `reauth`. */
  only?: ProviderName[];
  /** `signin` only: the validated return path (login's `next`), kept through finish-signup. */
  next?: string;
  /** `link` and `reauth`: what the Discord button does. Discord has no ID token, so it cannot use `onCredential`. `signin` starts the Discord flow itself. */
  onDiscord?: () => void | Promise<void>;
}

const FALLBACK_ERROR = AUTH_COPY.signInFailed;
const PROVIDER_DIVIDER_PX = 21;
// Height plus the 12px gap. Google draws its own button and offers no height above 40px, so its row stays 44.
const PROVIDER_ROW_PX: Record<ProviderName, number> = { apple: 64, google: 56, discord: 64 };
const ALL_PROVIDERS: ProviderName[] = ['apple', 'google', 'discord'];

// The Google GSI script is about 107 KB of the sign-in page's third-party bytes and adds a layout shift, so a
// sign-in page loads it on the first sign of use, or after this idle delay if the visitor only reads.
// Apple JS stays eager: its popup must open inside the tap's user gesture, and a script `load` event does not carry that gesture.
const SDK_IDLE_DELAY_MS = 5000;
const FIRST_USE_EVENTS = ['pointerdown', 'pointermove', 'touchstart', 'keydown', 'scroll', 'focusin'] as const;

/**
 * True once the visitor first interacts with the page or `SDK_IDLE_DELAY_MS` passes. `immediate` skips the wait.
 * A page reached by an in-app link already has user activation: the tap that navigated here fired before the listeners attached.
 */
function useSdkReady(immediate: boolean): boolean {
  const [ready, setReady] = useState(immediate || navigator.userActivation?.hasBeenActive === true);
  useEffect(() => {
    if (ready) return;
    const go = () => setReady(true);
    const timer = window.setTimeout(go, SDK_IDLE_DELAY_MS);
    for (const type of FIRST_USE_EVENTS) window.addEventListener(type, go, { once: true, passive: true, capture: true });
    return () => {
      window.clearTimeout(timer);
      for (const type of FIRST_USE_EVENTS) window.removeEventListener(type, go, { capture: true });
    };
  }, [ready]);
  return ready;
}

const isPopupClosed = (err: unknown) =>
  typeof err === 'object' && err !== null && (err as { error?: string }).error === 'popup_closed_by_user';

type Submit = (provider: ProviderName, body: ProviderCredentialBody) => Promise<void>;
type SubmitRef = React.MutableRefObject<Submit>;

// The kit form of a provider button: 52px, pill, 16/600. Ground and ink belong to the company.
const BRAND_BUTTON =
  'inline-flex min-h-[3.25rem] w-full items-center justify-center gap-2 rounded-full px-4 py-2 text-base font-semibold transition-[scale] duration-(--duration-med) ease-(--ease-out) press-scale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

function AppleLogo() {
  return (
    <svg className="shrink-0" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

function DiscordLogo() {
  return (
    <svg className="shrink-0" width="20" height="20" viewBox={DISCORD_BRAND.viewBox} aria-hidden="true" fill="currentColor">
      <path d={DISCORD_BRAND.mark} />
    </svg>
  );
}

export default function ProviderButtons({ mode, onCredential, only, next, onDiscord }: ProviderButtonsProps) {
  const navigate = useNavigate();
  const { signInWithProvider } = useAuth();
  const { toast } = useToast();
  const dark = useUIStore((s) => s.theme) !== 'daylight';
  const [error, setError] = useState('');
  const { data: cfg, isPending, isError, refetch } = useQuery({ queryKey: ['auth', 'providers'], queryFn: getProviders, staleTime: 5 * 60_000 });
  const providers = availableProviders(cfg, 'web').filter((p) => !only || only.includes(p));
  // Link and re-auth open from a tap, so the visitor is already using the page and Google loads at once.
  const sdkReady = useSdkReady(mode !== 'signin');

  const submit: Submit = async (provider, body) => {
    setError('');
    try {
      if (mode !== 'signin') {
        await onCredential?.(provider, body);
        return;
      }
      const result = await signInWithProvider(provider, body);
      if (result.status === 'needs-signup') {
        // State, not the URL: the signup token must stay out of history and logs.
        await navigate({ to: '/signup/finish', state: { ...result, next } as never });
        return;
      }
      // The festival and crews load while the next route loads, not after it renders.
      startSignedInHandoff();
      if (result.reactivated) toast(ACCOUNT_REACTIVATED_MESSAGE, 'success');
      await (next ? navigate({ href: next }) : navigate({ to: '/cards' }));
    } catch (err) {
      if (!isPopupClosed(err)) setError(mapErrorToUserMessage(err, FALLBACK_ERROR));
    }
  };
  const submitRef = useRef<Submit>(submit);
  submitRef.current = submit;
  const onError = useCallback((message: string) => setError(message), []);

  // Reserve the divider and one row per expected provider while they load, so the links below do not jump.
  // Sign-in expects all three; link and re-auth pass `only`.
  if (isPending) return <div aria-hidden="true" data-testid="provider-buttons-loading" className="mt-4 w-full max-w-[360px]" style={{ height: (only ?? ALL_PROVIDERS).reduce((sum, p) => sum + PROVIDER_ROW_PX[p], PROVIDER_DIVIDER_PX) }} />;
  if (isError && !cfg) {
    return (
      <div className="relative z-[1] mt-4 w-full max-w-[360px] text-left">
        <p role="alert" className="text-[length:var(--font-size-14)] text-text-secondary">{PROVIDER_COPY.loadFailed}</p>
        <Button type="button" variant="secondary" fullWidth className="mt-2" onClick={() => void refetch()}>
          {PROVIDER_COPY.tryAgain}
        </Button>
      </div>
    );
  }
  if (!cfg || providers.length === 0) return null;

  return (
    <div className="w-full max-w-[360px] relative z-[1] mt-4 flex flex-col gap-3 text-left">
      <div className="flex items-center gap-3 text-[length:var(--font-size-14)] text-text-secondary" aria-hidden="true">
        <span className="h-px flex-1 bg-current opacity-30" />
        {PROVIDER_COPY.divider}
        <span className="h-px flex-1 bg-current opacity-30" />
      </div>
      {/* `providers` is already in display order: Apple, Google, Discord. */}
      {providers.map((provider) => {
        if (provider === 'apple' && cfg.apple) {
          return (
            <AppleButton
              key="apple"
              label={mode === 'link' ? PROVIDER_COPY.linkApple : PROVIDER_COPY.continueApple}
              servicesId={cfg.apple.servicesId ?? ''}
              redirectUri={cfg.apple.redirectUri ?? ''}
              dark={dark}
              submitRef={submitRef}
              onError={onError}
            />
          );
        }
        if (provider === 'google' && cfg.google) {
          return <GoogleButton key="google" clientId={cfg.google.webClientId} label={mode === 'link' ? PROVIDER_COPY.linkGoogle : PROVIDER_COPY.continueGoogle} dark={dark} sdkReady={sdkReady} submitRef={submitRef} onError={onError} />;
        }
        if (provider === 'discord' && cfg.discord != null) {
          return (
            <DiscordButton
              key="discord"
              label={mode === 'link' ? DISCORD_COPY.link : DISCORD_COPY.continueWith}
              onClick={onDiscord ?? (() => goToDiscord('login', next))}
              onError={onError}
            />
          );
        }
        return null;
      })}
      {error && (
        <div role="alert" aria-live="assertive" className="text-[var(--color-text-danger)] text-[length:var(--font-size-14)]">
          {error}
        </div>
      )}
    </div>
  );
}

// GSI keeps one global config (one callback, one nonce), so only the newest mounted Google button
// initializes it. When that button unmounts (a closed re-auth dialog), the one below re-initializes,
// so its clicks reach a live handler with a fresh nonce.
const gsiOwners: Array<() => void> = [];

function GoogleButton({
  clientId,
  label,
  dark,
  sdkReady,
  submitRef,
  onError,
}: {
  clientId: string;
  label: string;
  dark: boolean;
  sdkReady: boolean;
  submitRef: SubmitRef;
  onError: (message: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  // A nonce is single use, so each credential callback bumps this to fetch a fresh one and re-render the button.
  const [round, setRound] = useState(0);
  // Collapse the 44px slot when the script fails, so no blank gap sits above the Apple button.
  const [failed, setFailed] = useState(false);
  const reclaim = useRef(() => setRound((n) => n + 1)).current;

  useEffect(() => {
    gsiOwners.push(reclaim);
    return () => {
      gsiOwners.splice(gsiOwners.indexOf(reclaim), 1);
      gsiOwners.at(-1)?.();
    };
  }, [reclaim]);

  useEffect(() => {
    if (!sdkReady) return;
    let cancelled = false;
    void (async () => {
      try {
        await loadScript(GOOGLE_GSI_SRC);
        const nonce = await getNonce();
        const el = host.current;
        const gsi = window.google?.accounts.id;
        if (cancelled) return;
        if (!gsi) {
          setFailed(true);
          return;
        }
        if (!el || gsiOwners.at(-1) !== reclaim) return;
        gsi.initialize({
          client_id: clientId,
          nonce,
          ux_mode: 'popup',
          use_fedcm_for_button: true,
          callback: (resp: { credential: string }) => {
            void submitRef.current('google', { idToken: resp.credential, nonce }).finally(() => setRound((n) => n + 1));
          },
        });
        gsi.renderButton(el, {
          type: 'standard',
          text: 'continue_with',
          shape: 'pill',
          // The white button with its line, on both themes, as on the phone.
          theme: 'outline',
          size: 'large',
          width: Math.min(360, el.clientWidth || 360),
        });
      } catch (err) {
        if (cancelled) return;
        setFailed(true);
        onError(mapErrorToUserMessage(err, FALLBACK_ERROR));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clientId, dark, round, sdkReady, submitRef, onError, reclaim]);

  // A transparent host with color-scheme set lets the iframe drop its opaque white box in Stage.
  return (
    <div
      ref={host}
      role="group"
      aria-label={label}
      hidden={failed}
      style={{ colorScheme: dark ? 'dark' : 'light' }}
      className="flex min-h-11 justify-center bg-transparent"
    />
  );
}

function AppleButton({
  label,
  servicesId,
  redirectUri,
  dark,
  submitRef,
  onError,
}: {
  label: string;
  servicesId: string;
  redirectUri: string;
  dark: boolean;
  submitRef: SubmitRef;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // Load early so the click handler can open the popup soon after the user's tap.
  // A blocked script hides the button quietly, as Google does; the error shows only on a click.
  useEffect(() => {
    loadScript(APPLE_JS_SRC).catch(() => setFailed(true));
  }, []);

  const handleClick = async () => {
    setBusy(true);
    try {
      // Fetch the nonce while the SDK loads, so a tap before the SDK is ready adds no round trip.
      const [, nonce] = await Promise.all([loadScript(APPLE_JS_SRC), getNonce()]);
      const auth = window.AppleID?.auth;
      if (!auth) throw new Error(FALLBACK_ERROR);
      const state = crypto.randomUUID();
      auth.init({ clientId: servicesId, scope: 'name email', redirectURI: redirectUri, state, nonce, usePopup: true });
      const r = await auth.signIn();
      if (r.authorization.state !== state) return;
      const name = r.user?.name;
      await submitRef.current('apple', {
        idToken: r.authorization.id_token,
        nonce,
        ...(r.authorization.code ? { authorizationCode: r.authorization.code } : {}),
        redirectUri,
        ...(name ? { name: { givenName: name.firstName, familyName: name.lastName } } : {}),
      });
    } catch (err) {
      if (!isPopupClosed(err)) onError(mapErrorToUserMessage(err, FALLBACK_ERROR));
    } finally {
      setBusy(false);
    }
  };

  if (failed) return null;

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      aria-busy={busy}
      // Apple's guidance: a white button on the dark theme, a black one on the light theme.
      className={cn(BRAND_BUTTON, dark ? 'bg-white text-black' : 'bg-black text-white')}
    >
      <AppleLogo />
      {busy ? COPY.auth.signingIn : label}
    </button>
  );
}

function DiscordButton({ label, onClick, onError }: { label: string; onClick: () => void | Promise<void>; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const handleClick = async () => {
    setBusy(true);
    try {
      await onClick();
    } catch (err) {
      onError(mapErrorToUserMessage(err, FALLBACK_ERROR));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={busy}
      aria-busy={busy}
      style={{ backgroundColor: DISCORD_BRAND.ground, color: DISCORD_BRAND.ink }}
      className={BRAND_BUTTON}
    >
      <DiscordLogo />
      {busy ? COPY.auth.signingIn : label}
    </button>
  );
}
