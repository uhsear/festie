import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { AUTH_COPY, COPY, PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import { DISCORD_BRAND, GOOGLE_BRAND } from '@festie/shared/brand/providerMarks';
import { availableProviders, getNonce, getProviders, mapErrorToUserMessage } from '@festie/shared/services';
import type {
  ProviderCredentialBody,
  ProviderName,
  ProviderSignInResult,
  ProviderSignupPayload,
  ProvidersConfig,
} from '@festie/shared/types';
import AppPressable from './AppPressable';
import Button from './Button';
import PressableScale from './PressableScale';
import { Skeleton } from './Skeleton';
import {
  appleAvailable,
  appleCredential,
  googleAvailable,
  googleCredential,
  loadAppleAuthentication,
} from '../lib/nativeProviders';
import { discordLogin, discordSignInVisible } from '../lib/discordAuth';
import { afterSignedIn } from '../lib/afterSignedIn';
import { useDiscordAvailable } from '../hooks/useDiscordAvailable';
import { makeStyles, typeStyle, useLargeText, useTokens } from '../hooks/useTokens';
import { useAnnounceIos } from '../hooks/useAnnounce';

// The sign-up token stays out of the URL: the screen gets only this key.
const pendingSignups = new Map<string, ProviderSignupPayload>();

// Sign-ups that came from Discord, so the consent prompt follows the account being created.
const discordSignups = new WeakSet<ProviderSignupPayload>();

export const isDiscordSignup = (payload: ProviderSignupPayload) => discordSignups.has(payload);

/** Holds a needs-signup payload in memory and returns the key the complete-signup screen reads it with. */
export function stashPendingSignup(payload: ProviderSignupPayload, viaDiscord = false): string {
  const k = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  pendingSignups.set(k, payload);
  if (viaDiscord) discordSignups.add(payload);
  return k;
}

export function takePendingSignup(key: string | undefined): ProviderSignupPayload | undefined {
  if (!key) return undefined;
  const payload = pendingSignups.get(key);
  pendingSignups.delete(key);
  return payload;
}

const useStyles = makeStyles((t) => ({
  // Divider line plus one button row of 52, with the wrap's gap.
  placeholder: { marginTop: t.spacing[4], height: 20 + t.spacing[3] + 52, justifyContent: 'flex-end' as const },
  wrap: { marginTop: t.spacing[4], gap: t.spacing[3] },
  divider: { ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.secondary, textAlign: 'center' as const },
  apple: { height: 52, width: '100%' as const },
  appleBusy: { opacity: 0.6, justifyContent: 'center' as const },
  spinner: { position: 'absolute' as const, alignSelf: 'center' as const },
  error: { ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.danger, textAlign: 'center' as const },
  unavailable: { ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.secondary, textAlign: 'center' as const },
  // The quiet button of the kit.
  retry: {
    alignSelf: 'center' as const,
    justifyContent: 'center' as const,
    minHeight: 44,
    marginTop: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.overlay[5],
  },
  retryText: { ...typeStyle('label', 600, { brandFace: true }), color: t.colors.text.primary },
  // The kit form of a provider button: 52 high, pill, 16/600. Ground and ink belong to the company.
  brand: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    minHeight: 52,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.pill,
  },
  brandOff: { backgroundColor: t.colors.bg.disabled, borderColor: 'transparent' },
  brandSign: { marginRight: t.spacing[2] },
  brandWords: { ...typeStyle('body', 600), textAlign: 'center' as const },
  linkRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: t.spacing[3], minHeight: 56, paddingVertical: t.spacing[3] },
  // The 24pt icon column of the settings rows.
  linkIcon: { width: 24, alignItems: 'center' as const },
  linkBody: { flex: 1, gap: t.spacing[1] },
  linkName: { ...typeStyle('body'), color: t.colors.text.primary },
  linkHint: { ...typeStyle('caption'), color: t.colors.text.secondary },
  // Keeps what stands under a link row off the edge of the card.
  linkBelow: { marginBottom: t.spacing[3] },
}));

interface Props {
  mode: 'signin' | 'link' | 'reauth';
  /** link and reauth: receives the credential instead of starting a sign-in. */
  onCredential?: (provider: ProviderName, body: ProviderCredentialBody) => Promise<void>;
  /** Limit the buttons to these providers (reauth lists only the linked ones). */
  only?: ProviderName[];
  /** link: the provider's name, which turns the one button into a settings row. */
  name?: string;
}

type AppleModule = NonNullable<Awaited<ReturnType<typeof loadAppleAuthentication>>>;

/**
 * The provider's logo in the icon column of a settings row. The name beside it is what screen readers say.
 * Hidden at large text, like RowIcon, so the name keeps the width.
 */
export function ProviderIcon({ provider }: { provider: ProviderName }) {
  const t = useTokens();
  const styles = useStyles();
  const large = useLargeText();
  if (large) return null;
  return (
    <View style={styles.linkIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Ionicons name={`logo-${provider}`} size={t.iconSize.md} color={t.colors.text.secondary} />
    </View>
  );
}

/** Google or Discord in the colours and with the mark of the company. Apple's button is native. */
function BrandButton({
  brand,
  label,
  loading,
  disabled,
  onPress,
}: {
  brand: 'google' | 'discord';
  label: string;
  loading: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTokens();
  const styles = useStyles();
  const company = brand === 'google' ? GOOGLE_BRAND : DISCORD_BRAND;
  // The one that works keeps its colours; the others are off.
  const off = disabled && !loading;
  const ink = off ? t.colors.text.disabled : company.ink;
  return (
    <PressableScale
      style={[
        styles.brand,
        { backgroundColor: company.ground },
        brand === 'google' && { borderWidth: 1, borderColor: GOOGLE_BRAND.line },
        off && styles.brandOff,
      ]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy: loading }}
    >
      <View style={styles.brandSign}>
        {loading ? (
          <ActivityIndicator size="small" color={ink} />
        ) : (
          <Svg width={20} height={20} viewBox={company.viewBox}>
            {brand === 'google' ? (
              GOOGLE_BRAND.mark.map((part) => <Path key={part.fill} d={part.d} fill={off ? ink : part.fill} />)
            ) : (
              <Path d={DISCORD_BRAND.mark} fill={ink} />
            )}
          </Svg>
        )}
      </View>
      {/* The last space takes the width that Android measures too small beside a sign, as in Button. */}
      <Text style={[styles.brandWords, { color: ink }]}>{`${label}\u00A0`}</Text>
    </PressableScale>
  );
}

export default function ProviderButtons({ mode, onCredential, only, name }: Props) {
  const styles = useStyles();
  const t = useTokens();
  const daylight = useUIStore((s) => s.theme) === 'daylight';
  const router = useRouter();
  const signInWithProvider = useAuthStore((s) => s.signInWithProvider);
  const [cfg, setCfg] = useState<ProvidersConfig | null>(null);
  const [apple, setApple] = useState<AppleModule | null>(null);
  const [appleOk, setAppleOk] = useState(false);
  const discordOk = useDiscordAvailable();
  const [loadFailed, setLoadFailed] = useState(false);
  const [busyProvider, setBusyProvider] = useState<ProviderName | null>(null);
  const busy = busyProvider !== null;
  const [loaded, setLoaded] = useState(false);
  // Bumping this re-runs the load after a failure.
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const platform = Platform.OS === 'ios' ? 'ios' : 'android';

  // accessibilityLiveRegion is Android-only, so tell VoiceOver about a failure directly.
  useAnnounceIos(error);
  useAnnounceIos(loadFailed ? PROVIDER_COPY.loadFailed : null);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [c, a, ok] = await Promise.all([getProviders(), loadAppleAuthentication(), appleAvailable()]);
        if (live) {
          setCfg(c);
          setApple(a);
          setAppleOk(ok);
        }
      } catch (err) {
        // Password sign-in still works; tell the user social sign-in is missing.
        console.warn('providers: could not load social sign-in', err);
        if (live) setLoadFailed(true);
      } finally {
        if (live) setLoaded(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [attempt]);

  const providers = availableProviders(cfg, platform).filter((p) => {
    if (only && !only.includes(p)) return false;
    // Discord signs in through an in-app browser session and needs no native module. Link and reauth have their own rows.
    if (p === 'discord') return discordSignInVisible(mode, platform, discordOk, appleOk);
    if (p === 'apple') return appleOk && apple != null;
    // App Store 4.8: Google on iOS only appears beside a working Apple button.
    return googleAvailable() && (platform !== 'ios' || appleOk);
  });
  // Reserve the divider and one button row while the providers load, so the links below do not jump.
  if (!loaded && !only) {
    return (
      <View style={styles.placeholder} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Skeleton height={48} radius={999} />
      </View>
    );
  }
  const nameText = (
    <>
      {only?.[0] ? <ProviderIcon provider={only[0]} /> : null}
      <View style={styles.linkBody}>
        <Text style={styles.linkName}>{name}</Text>
        <Text style={styles.linkHint}>{PROVIDER_COPY.notLinked}</Text>
      </View>
    </>
  );
  const nameRow = name ? <View style={styles.linkRow}>{nameText}</View> : null;
  if (!loaded) return nameRow;
  if (loadFailed) {
    return (
      <View>
        {nameRow}
        <Text style={styles.unavailable} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {PROVIDER_COPY.loadFailed}
        </Text>
        <AppPressable
          style={styles.retry}
          onPress={() => {
            setLoadFailed(false);
            setLoaded(false);
            setAttempt((n) => n + 1);
          }}
          accessibilityRole="button"
          accessibilityLabel={PROVIDER_COPY.tryAgain}
        >
          <Text style={styles.retryText}>{PROVIDER_COPY.tryAgain}</Text>
        </AppPressable>
      </View>
    );
  }
  if (providers.length === 0) return null;
  const googleLabel = mode === 'link' ? PROVIDER_COPY.linkGoogle : PROVIDER_COPY.continueGoogle;

  // A guest who arrived through an invite link finishes that join first.
  const afterSignIn = (result: ProviderSignInResult, viaDiscord: boolean) => {
    if (result.status === 'needs-signup') {
      router.push({ pathname: '/(auth)/complete-signup', params: { k: stashPendingSignup(result, viaDiscord) } });
      return;
    }
    afterSignedIn(result.reactivated, (href) => router.replace(href));
  };

  const runDiscord = async () => {
    if (busy) return;
    setBusyProvider('discord');
    setError(null);
    try {
      const outcome = await discordLogin();
      if (outcome.kind === 'error') setError(outcome.message);
      else if (outcome.kind === 'needs-signup') afterSignIn(outcome.payload, true);
      else if (outcome.kind === 'signed-in') afterSignIn({ status: 'signed-in', reactivated: outcome.reactivated }, true);
    } finally {
      setBusyProvider(null);
    }
  };

  const run = async (provider: ProviderName) => {
    if (busy || !cfg) return;
    setBusyProvider(provider);
    setError(null);
    try {
      const body =
        provider === 'apple'
          ? await appleCredential(await getNonce())
          : cfg.google
            ? await googleCredential(cfg.google)
            : null;
      if (!body) return; // cancelled
      if (onCredential) {
        await onCredential(provider, body);
        return;
      }
      afterSignIn(await signInWithProvider(provider, body), false);
    } catch (err) {
      setError(mapErrorToUserMessage(err, AUTH_COPY.signInFailed));
    } finally {
      setBusyProvider(null);
    }
  };

  return (
    <View style={name ? undefined : styles.wrap}>
      {mode === 'signin' ? <Text style={styles.divider}>{PROVIDER_COPY.divider}</Text> : null}
      {/* Apple's button keeps its full width, so the name goes above it. */}
      {providers.includes('apple') ? nameRow : null}
      {providers.map((p) =>
        p === 'apple' && apple ? (
          <View key={p} style={[busy && styles.appleBusy, name ? styles.linkBelow : null]} pointerEvents={busy ? 'none' : 'auto'}>
          <apple.AppleAuthenticationButton
            buttonType={apple.AppleAuthenticationButtonType.CONTINUE}
            // Apple's guidance: a white button on the dark stage theme, a black one on daylight.
            buttonStyle={
              daylight ? apple.AppleAuthenticationButtonStyle.BLACK : apple.AppleAuthenticationButtonStyle.WHITE
            }
            cornerRadius={26}
            style={styles.apple}
            onPress={() => void run('apple')}
          />
          {busy ? (
            <ActivityIndicator
              style={styles.spinner}
              color={daylight ? t.colors.text.onAccent : t.colors.text.onDark}
              accessibilityLabel={COPY.auth.signingIn}
            />
          ) : null}
          </View>
        ) : p === 'discord' ? (
          <BrandButton
            key={p}
            brand="discord"
            label={DISCORD_MOBILE_COPY.continue}
            loading={busyProvider === 'discord'}
            disabled={busy}
            onPress={() => void runDiscord()}
          />
        ) : name ? (
          <View key={p} style={styles.linkRow}>
            {nameText}
            <Button
              label={PROVIDER_COPY.link}
              variant="secondary"
              size="sm"
              loading={busyProvider === 'google'}
              disabled={busy}
              onPress={() => void run('google')}
              accessibilityLabel={googleLabel}
            />
          </View>
        ) : (
          <BrandButton
            key={p}
            brand="google"
            label={googleLabel}
            loading={busyProvider === 'google'}
            disabled={busy}
            onPress={() => void run('google')}
          />
        ),
      )}
      {error ? (
        <Text style={[styles.error, name ? styles.linkBelow : null]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
          {error}
        </Text>
      ) : null}
    </View>
  );
}
