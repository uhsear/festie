import { useCallback, useRef, useState, type ReactElement } from 'react';
import { Linking, Platform, View, Text } from 'react-native';
import AppPressable from '../AppPressable';
import { PROVIDER_COPY } from '@festie/shared/constants';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import { REAUTH_COPY, listIdentities, type ReauthBody } from '@festie/shared/services';
import type { ProviderName } from '@festie/shared/types';
import { discordReauth } from '../../lib/discordAuth';
import { useDiscordAvailable } from '../../hooks/useDiscordAvailable';
import { makeStyles, typeStyle } from '../../hooks/useTokens';
import Button from '../Button';
import DialogShell from '../DialogShell';
import ProviderButtons from '../ProviderButtons';
import { LabeledTextInput } from './AdminFields';

const WEB_ACCOUNT_URL = 'https://festie.us/account';

/**
 * Password re-check prompt for gated admin actions. `askPassword()` opens the
 * dialog and resolves with the typed password, or null on cancel. The caller
 * renders `reauthDialog` once. Core <Modal> only, so it stays OTA-able.
 */
export function useReauthPrompt(): {
  askPassword: () => Promise<string | null>;
  /** Password for a password account, a provider token for a provider-only one; null on cancel. */
  ask: () => Promise<string | ReauthBody | null>;
  reauthDialog: ReactElement;
} {
  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState('');
  const resolver = useRef<((value: string | null) => void) | null>(null);

  const askPassword = useCallback(() => {
    // A second ask while one is open cancels the first so its caller is not left hanging.
    resolver.current?.(null);
    setPassword('');
    setVisible(true);
    return new Promise<string | null>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const finish = useCallback((value: string | null) => {
    resolver.current?.(value);
    resolver.current = null;
    setVisible(false);
    setPassword('');
  }, []);

  // Non-null while the provider dialog is open: the providers linked to this account.
  const [linked, setLinked] = useState<ProviderName[] | null>(null);
  const providerResolver = useRef<((value: ReauthBody | null) => void) | null>(null);

  const finishProvider = useCallback((value: ReauthBody | null) => {
    providerResolver.current?.(value);
    providerResolver.current = null;
    setLinked(null);
  }, []);

  const ask = useCallback(async (): Promise<string | ReauthBody | null> => {
    let identities: Awaited<ReturnType<typeof listIdentities>> | null = null;
    try {
      identities = await listIdentities();
    } catch {
      // Unknown account type: fall back to the password prompt, which the server still checks.
    }
    if (!identities || identities.hasPassword) return askPassword();
    providerResolver.current?.(null);
    const providers = identities.identities.map((i) => i.provider);
    setLinked(providers);
    return new Promise<ReauthBody | null>((resolve) => {
      providerResolver.current = resolve;
    });
  }, [askPassword]);

  const reauthDialog = (
    <>
      <ReauthDialog
        visible={visible}
        password={password}
        onChangePassword={setPassword}
        onConfirm={() => finish(password)}
        onCancel={() => finish(null)}
      />
      <ProviderReauthDialog linked={linked} onResult={finishProvider} />
    </>
  );

  return { askPassword, ask, reauthDialog };
}

/** Providers this device can use to re-confirm: Apple sign-in does not run in the Android app. */
function reauthProvidersFor(linked: ProviderName[], platform: string): ProviderName[] {
  return platform === 'android' ? linked.filter((p) => p !== 'apple') : linked;
}

function ProviderReauthDialog({
  linked,
  onResult,
}: {
  linked: ProviderName[] | null;
  onResult: (value: ReauthBody | null) => void;
}) {
  const styles = useStyles();
  // Discord re-confirms through a browser session, which the mobile Discord flow adds.
  const usable = reauthProvidersFor((linked ?? []).filter((p) => p !== 'discord'), Platform.OS);
  const label = usable.map((p) => PROVIDER_COPY.providerLabel[p]).join(' or ');
  // Discord re-confirms in an in-app browser session and returns a one-time code, not an ID token.
  const social = usable.filter((p) => p !== 'discord');
  const [discordBusy, setDiscordBusy] = useState(false);
  const discordOk = useDiscordAvailable();
  const [discordError, setDiscordError] = useState<string | null>(null);

  const confirmWithDiscord = async () => {
    setDiscordBusy(true);
    setDiscordError(null);
    try {
      const result = await discordReauth();
      if (result === null) return;
      if ('error' in result) setDiscordError(result.error);
      else onResult(result);
    } finally {
      setDiscordBusy(false);
    }
  };
  return (
    <DialogShell visible={linked !== null} onClose={() => onResult(null)} cardStyle={styles.card} contentStyle={styles.content} scroll>
      <Text style={styles.title} accessibilityRole="header">
        {REAUTH_COPY.title}
      </Text>
      {usable.length > 0 ? (
        <>
          <Text style={styles.message}>{PROVIDER_COPY.reauthProviderBody(label)}</Text>
          {social.length > 0 ? (
            <ProviderButtons
              mode="reauth"
              only={social}
              onCredential={async (provider, body) => {
                if (provider === 'discord') return;
                onResult({ provider, idToken: body.idToken, nonce: body.nonce, authorizationCode: body.authorizationCode });
              }}
            />
          ) : null}
          {usable.includes('discord') && discordOk ? (
            <Button
              label={DISCORD_MOBILE_COPY.continue}
              variant="utility"
              icon="logo-discord"
              loading={discordBusy}
              disabled={discordBusy}
              onPress={() => void confirmWithDiscord()}
              accessibilityLabel={DISCORD_MOBILE_COPY.continue}
            />
          ) : null}
          {discordError ? (
            <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive">
              {discordError}
            </Text>
          ) : null}
        </>
      ) : (
        <>
          <Text style={styles.message}>Confirm on festie.us, or set a password first.</Text>
          <AppPressable
            style={[styles.button, styles.confirmButton]}
            onPress={() => void Linking.openURL(WEB_ACCOUNT_URL)}
            activeOpacity={0.7}
            accessibilityRole="link"
            accessibilityLabel="Open festie.us account page"
          >
            <Text style={styles.confirmLabel}>Open festie.us</Text>
          </AppPressable>
        </>
      )}
      <AppPressable
        style={[styles.button, styles.cancelButton]}
        onPress={() => onResult(null)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Cancel"
      >
        <Text style={styles.cancelLabel}>Cancel</Text>
      </AppPressable>
    </DialogShell>
  );
}

interface ReauthDialogProps {
  visible: boolean;
  password: string;
  onChangePassword: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

function ReauthDialog({ visible, password, onChangePassword, onConfirm, onCancel }: ReauthDialogProps) {
  const styles = useStyles();
  const canConfirm = password.length > 0;

  return (
    <DialogShell visible={visible} onClose={onCancel} cardStyle={styles.card} contentStyle={styles.content} scroll>
      <Text style={styles.title} accessibilityRole="header">
        {REAUTH_COPY.title}
      </Text>
      <Text style={styles.message}>{REAUTH_COPY.body}</Text>
      <LabeledTextInput
        label={REAUTH_COPY.label}
        value={password}
        onChangeText={onChangePassword}
        autoCapitalize="none"
        maxLength={200}
        secureTextEntry
      />
      <View style={styles.actions}>
        <AppPressable
          style={[styles.button, styles.cancelButton]}
          onPress={onCancel}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Cancel"
        >
          <Text style={styles.cancelLabel}>Cancel</Text>
        </AppPressable>
        <AppPressable
          style={[styles.button, styles.confirmButton, !canConfirm && styles.confirmDisabled]}
          onPress={onConfirm}
          disabled={!canConfirm}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={REAUTH_COPY.button}
          accessibilityState={{ disabled: !canConfirm }}
        >
          <Text style={styles.confirmLabel}>{REAUTH_COPY.button}</Text>
        </AppPressable>
      </View>
    </DialogShell>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.lg,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    padding: t.spacing[5],
  },
  content: {
    gap: t.spacing[3],
  },
  title: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
  },
  message: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
  },
  error: {
    ...typeStyle('label'),
    color: t.colors.text.danger,
    textAlign: 'center',
  },
  actions: {
    gap: t.spacing[3],
    marginTop: t.spacing[2],
  },
  button: {
    minHeight: 48,
    borderRadius: t.radii.default,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: t.spacing[3],
    paddingHorizontal: t.spacing[4],
  },
  cancelButton: {
    backgroundColor: t.colors.bg.primary,
    borderWidth: 1,
    borderColor: t.colors.border.light,
  },
  cancelLabel: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  confirmButton: {
    backgroundColor: t.colors.accent.aqua,
  },
  confirmDisabled: {
    opacity: 0.4,
  },
  confirmLabel: {
    ...typeStyle('label', 600),
    color: t.colors.text.onLightAccent,
  },
}));
