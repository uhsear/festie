import { useCallback, useEffect, useState } from 'react';
import { Alert, Platform, Text, View } from 'react-native';
import { useUIStore } from '@festie/shared/stores';
import { ACCOUNT_COPY, PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import {
  availableProviders,
  getProviders,
  linkIdentity,
  mapErrorToUserMessage,
  unlinkIdentity,
  withReauth,
} from '@festie/shared/services';
import type { IdentitySummary, ProviderCredentialBody, ProviderName, ProvidersConfig } from '@festie/shared/types';
import Button from './Button';
import LiveText from './LiveText';
import DiscordSharingRow from './DiscordSharingRow';
import ProviderButtons from './ProviderButtons';
import { useReauthPrompt } from './admin';
import { discordLink } from '../lib/discordAuth';
import { notifyDiscordSharingChanged, requestDiscordConsent } from '../lib/discordConsent';
import { makeStyles, typeStyle } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useDiscordAvailable } from '../hooks/useDiscordAvailable';

const ROW_PROVIDERS: ProviderName[] = ['google', 'apple', 'discord'];

/**
 * Sign-in methods for the Account screen: Google, Apple and Discord, each with Link or Unlink.
 * Link and unlink need a recent auth, so both run through withReauth. The server refuses to remove
 * the last method; the button is disabled to match. The password has its own row in
 * AccountPasswordSection, but it still counts as a method here.
 */
interface AccountSignInMethodsSectionProps {
  /** The Account screen's shared copy; null while loading. A failed load shows a retry row. */
  identities: IdentitySummary | null;
  /** The load failed, so the section cannot draw. */
  loadFailed?: boolean;
  /** Retries the load. */
  onRetry?: () => void;
  /** Reloads the shared copy after a link or unlink. */
  onChanged: () => Promise<void>;
}

export default function AccountSignInMethodsSection({ identities: state, loadFailed, onRetry, onChanged }: AccountSignInMethodsSectionProps) {
  const styles = useStyles();
  const haptics = useHaptics();
  const offlineMode = useUIStore((s) => s.offlineMode);
  const { ask, reauthDialog } = useReauthPrompt();
  const [cfg, setCfg] = useState<ProvidersConfig | null>(null);
  const [cfgFailed, setCfgFailed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyProvider, setBusyProvider] = useState<ProviderName | null>(null);
  const discordOk = useDiscordAvailable();

  const loadProviders = useCallback(() => {
    getProviders()
      .then((c) => {
        setCfg(c);
        setCfgFailed(false);
      })
      .catch((err) => {
        console.warn('sign-in methods: could not load the providers', err);
        setCfgFailed(true);
      });
  }, []);
  useEffect(loadProviders, [loadProviders]);

  const retryAll = () => {
    if (cfgFailed) loadProviders();
    onRetry?.();
  };

  if (!state) {
    if (!loadFailed) return null;
    return (
      <View style={styles.card}>
        <Text style={styles.title} accessibilityRole="header">
          {PROVIDER_COPY.methodsTitle}
        </Text>
        <View style={styles.row}>
          <LiveText style={[styles.error, styles.failedText]}>{ACCOUNT_COPY.identitiesLoadFailed}</LiveText>
          <Button label={ACCOUNT_COPY.tryAgain} variant="secondary" size="sm" onPress={retryAll} />
        </View>
      </View>
    );
  }

  const platform = Platform.OS === 'ios' ? 'ios' : 'android';
  const offered = availableProviders(cfg, platform);
  const methodCount = (state.hasPassword ? 1 : 0) + state.identities.length;
  // Unconfigured providers show nothing, and Apple is never offered for linking on Android.
  // A linked Apple row stays, with Unlink only.
  const rows = ROW_PROVIDERS.filter(
    (p) => state.identities.some((i) => i.provider === p) || (offered.includes(p) && (p !== 'discord' || discordOk)),
  );
  if (rows.length === 0 && !message && !error && !cfgFailed) return null;

  const link = async (provider: ProviderName, body: ProviderCredentialBody) => {
    setError(null);
    setMessage(null);
    try {
      const done = await withReauth(() => linkIdentity(provider, body), ask);
      if (done === null) return;
      haptics.success();
      setMessage(PROVIDER_COPY.linked(PROVIDER_COPY.providerLabel[provider]));
      await onChanged();
    } catch (err) {
      haptics.warning();
      setError(mapErrorToUserMessage(err, "Couldn't link this account. Try again."));
    }
  };

  // The server wants a recent auth before it hands out a link ticket, so the ticket call runs under withReauth.
  const linkDiscord = async () => {
    setError(null);
    setMessage(null);
    setBusyProvider('discord');
    try {
      const done = await withReauth(discordLink, ask);
      if (done === null) return;
      if ('error' in done) {
        haptics.warning();
        setError(done.error);
        return;
      }
      haptics.success();
      setMessage(PROVIDER_COPY.linked(PROVIDER_COPY.providerLabel.discord));
      await onChanged();
      requestDiscordConsent();
    } catch (err) {
      haptics.warning();
      setError(mapErrorToUserMessage(err, "Couldn't link this account. Try again."));
    } finally {
      setBusyProvider(null);
    }
  };

  const unlink = async (provider: ProviderName) => {
    setError(null);
    setMessage(null);
    setBusyProvider(provider);
    try {
      const done = await withReauth(() => unlinkIdentity(provider), ask);
      if (done === null) return;
      if (provider === 'discord') notifyDiscordSharingChanged();
      haptics.success();
      setMessage(PROVIDER_COPY.unlinked(PROVIDER_COPY.providerLabel[provider]));
      await onChanged();
    } catch (err) {
      haptics.warning();
      setError(mapErrorToUserMessage(err, "Couldn't unlink this account. Try again."));
    } finally {
      setBusyProvider(null);
    }
  };

  const confirmUnlink = (provider: ProviderName) => {
    haptics.warning();
    const label = PROVIDER_COPY.providerLabel[provider];
    Alert.alert(`${PROVIDER_COPY.unlink} ${label}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: PROVIDER_COPY.unlink, style: 'destructive', onPress: () => void unlink(provider) },
    ], { cancelable: true });
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">
        {PROVIDER_COPY.methodsTitle}
      </Text>
      {rows.map((p) => {
        const identity = state.identities.find((i) => i.provider === p);
        const label = PROVIDER_COPY.providerLabel[p];
        if (identity) {
          const onlyMethod = methodCount <= 1;
          const unlinkBlocked = onlyMethod || offlineMode;
          return (
            <View key={p} style={styles.row}>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>{label}</Text>
                <Text style={styles.rowHint}>
                  {identity.isPrivateEmail ? PROVIDER_COPY.privateRelay : (identity.email ?? PROVIDER_COPY.linked(label))}
                </Text>
                {onlyMethod ? <Text style={styles.rowHint}>{PROVIDER_COPY.lastMethod}</Text> : null}
              </View>
              <Button
                label={PROVIDER_COPY.unlink}
                variant="secondary"
                size="sm"
                onPress={() => confirmUnlink(p)}
                loading={busyProvider === p}
                disabled={unlinkBlocked || busyProvider !== null}
                accessibilityLabel={`${PROVIDER_COPY.unlink} ${label}`}
                accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
              />
            </View>
          );
        }
        if (!offlineMode && p !== 'discord') {
          return (
            <View key={p} style={styles.linkRow}>
              <ProviderButtons mode="link" name={label} only={[p]} onCredential={link} />
            </View>
          );
        }
        return (
          <View key={p} style={styles.row}>
            <View style={styles.rowBody}>
              <Text style={styles.rowTitle}>{label}</Text>
              <Text style={styles.rowHint}>{offlineMode ? ACCOUNT_COPY.offlineHint : DISCORD_MOBILE_COPY.roleNotice}</Text>
            </View>
            {offlineMode ? null : (
              <Button
                label={DISCORD_MOBILE_COPY.link}
                variant="secondary"
                size="sm"
                loading={busyProvider === 'discord'}
                disabled={busyProvider !== null}
                onPress={() => void linkDiscord()}
                accessibilityLabel={DISCORD_MOBILE_COPY.link}
              />
            )}
          </View>
        );
      })}
      {cfgFailed ? (
        <View style={styles.row}>
          <LiveText style={[styles.error, styles.failedText]}>{PROVIDER_COPY.loadFailed}</LiveText>
          <Button label={PROVIDER_COPY.tryAgain} variant="secondary" size="sm" onPress={loadProviders} />
        </View>
      ) : null}
      {state.identities.some((i) => i.provider === 'discord') ? <DiscordSharingRow disabled={offlineMode} /> : null}
      {message ? (
        <LiveText kind="status" style={styles.ok}>
          {message}
        </LiveText>
      ) : null}
      {error ? <LiveText style={styles.error}>{error}</LiveText> : null}
      {reauthDialog}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    overflow: 'hidden',
    paddingBottom: t.spacing[3],
  },
  failedText: {
    flex: 1,
  },
  title: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[3],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[1],
    minHeight: 56,
  },
  // ProviderButtons draws the row itself, so its error can use the full width below.
  linkRow: { paddingHorizontal: t.spacing[4] },
  rowBody: { flex: 1, gap: t.spacing[1] },
  rowTitle: { ...typeStyle('body'), color: t.colors.text.primary },
  rowHint: { ...typeStyle('caption'), color: t.colors.text.secondary },
  ok: { ...typeStyle('caption'), color: t.colors.status.verified, paddingHorizontal: t.spacing[4] },
  error: { ...typeStyle('caption'), color: t.colors.text.danger, paddingHorizontal: t.spacing[4] },
}));
