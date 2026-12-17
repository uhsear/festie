import { useEffect, useState } from 'react';
import { Alert, Platform, Text, View } from 'react-native';
import { useUIStore } from '@festie/shared/stores';
import { Ionicons } from '@expo/vector-icons';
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
import AppPressable from './AppPressable';
import Button from './Button';
import LiveText from './LiveText';
import DiscordSharingRow from './DiscordSharingRow';
import ProviderButtons from './ProviderButtons';
import { useReauthPrompt } from './admin';
import { discordLink } from '../lib/discordAuth';
import { requestDiscordConsent } from '../lib/discordConsent';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useDiscordAvailable } from '../hooks/useDiscordAvailable';

const ROW_PROVIDERS: ProviderName[] = ['google', 'apple', 'discord'];

/**
 * Sign-in methods for the Account screen: Password, Google, Apple and Discord, each with Link or Unlink.
 * Mirrors the web SignInMethodsSection. Link and unlink need a recent auth, so both run through
 * withReauth. The server refuses to remove the last method; the button is disabled to match.
 * Set password lives in AccountPasswordSection.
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
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const offlineMode = useUIStore((s) => s.offlineMode);
  const { ask, reauthDialog } = useReauthPrompt();
  const [cfg, setCfg] = useState<ProvidersConfig | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [discordBusy, setDiscordBusy] = useState(false);
  const discordOk = useDiscordAvailable();

  useEffect(() => {
    getProviders()
      .then(setCfg)
      .catch(() => {});
  }, []);

  if (!state) {
    if (!loadFailed) return null;
    return (
      <View style={styles.card}>
        <Text style={styles.title} accessibilityRole="header">
          {PROVIDER_COPY.methodsTitle}
        </Text>
        <View style={styles.row}>
          <LiveText style={[styles.error, styles.failedText]}>{ACCOUNT_COPY.identitiesLoadFailed}</LiveText>
          <Button label={ACCOUNT_COPY.tryAgain} variant="secondary" size="sm" onPress={onRetry} />
        </View>
      </View>
    );
  }

  const platform = Platform.OS === 'ios' ? 'ios' : 'android';
  const offered = availableProviders(cfg, platform);
  const methodCount = (state.hasPassword ? 1 : 0) + state.identities.length;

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
    setDiscordBusy(true);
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
      setDiscordBusy(false);
    }
  };

  const unlink = async (provider: ProviderName) => {
    setError(null);
    setMessage(null);
    try {
      const done = await withReauth(() => unlinkIdentity(provider), ask);
      if (done === null) return;
      haptics.success();
      setMessage(PROVIDER_COPY.unlinked(PROVIDER_COPY.providerLabel[provider]));
      await onChanged();
    } catch (err) {
      haptics.warning();
      setError(mapErrorToUserMessage(err, "Couldn't unlink this account. Try again."));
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
      <View style={styles.row}>
        <View style={styles.rowIcon}>
          <Ionicons name="key-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
        </View>
        <Text style={styles.rowTitle}>{PROVIDER_COPY.password}</Text>
        <Text style={styles.rowHint}>{state.hasPassword ? PROVIDER_COPY.passwordIsSet : PROVIDER_COPY.passwordNotSet}</Text>
      </View>
      {ROW_PROVIDERS.map((p) => {
        const identity = state.identities.find((i) => i.provider === p);
        const label = PROVIDER_COPY.providerLabel[p];
        // Unconfigured providers show nothing, and Apple is never offered for linking on Android.
        // A linked Apple row stays, with Unlink only.
        if (!identity && (!offered.includes(p) || (p === 'discord' && !discordOk))) return null;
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
              <AppPressable
                style={[styles.action, unlinkBlocked && styles.actionDisabled]}
                onPress={() => confirmUnlink(p)}
                disabled={unlinkBlocked}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`${PROVIDER_COPY.unlink} ${label}`}
                accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
                accessibilityState={{ disabled: unlinkBlocked }}
              >
                <Text style={styles.actionText}>{PROVIDER_COPY.unlink}</Text>
              </AppPressable>
            </View>
          );
        }
        return (
          <View key={p} style={styles.linkRow}>
            <Text style={styles.rowTitle}>{label}</Text>
            {offlineMode ? (
              <Text style={styles.rowHint}>{ACCOUNT_COPY.offlineHint}</Text>
            ) : p === 'discord' ? (
              <>
                <Text style={styles.rowHint}>{DISCORD_MOBILE_COPY.roleNotice}</Text>
                <Button
                  label={DISCORD_MOBILE_COPY.link}
                  variant="utility"
                  icon="logo-discord"
                  loading={discordBusy}
                  disabled={discordBusy}
                  onPress={() => void linkDiscord()}
                  accessibilityLabel={DISCORD_MOBILE_COPY.link}
                />
              </>
            ) : (
              <ProviderButtons mode="link" only={[p]} onCredential={link} />
            )}
          </View>
        );
      })}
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
    paddingVertical: t.spacing[3],
    minHeight: 56,
  },
  linkRow: {
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[2],
  },
  rowIcon: { width: 24, alignItems: 'center' },
  rowBody: { flex: 1, gap: t.spacing[1] },
  rowTitle: { ...typeStyle('body'), color: t.colors.text.primary },
  rowHint: { ...typeStyle('caption'), color: t.colors.text.secondary },
  action: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.light,
  },
  actionDisabled: { opacity: 0.4 },
  actionText: { ...typeStyle('label'), color: t.colors.text.primary },
  ok: { ...typeStyle('caption'), color: t.colors.status.verified, paddingHorizontal: t.spacing[4] },
  error: { ...typeStyle('caption'), color: t.colors.text.danger, paddingHorizontal: t.spacing[4] },
}));
