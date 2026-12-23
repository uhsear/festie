import { useEffect, useState } from 'react';
import { Alert, Linking, Platform, Share, View, Text } from 'react-native';
import { ACCOUNT_COPY, PRIVACY_COPY } from '@festie/shared/constants';
import LiveText from './LiveText';
import AppSwitch from './AppSwitch';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore, useUIStore } from '@festie/shared/stores';
import { fetchSharingStatus, resetShareLinks, type SharingStatus } from '@festie/shared/services';
import { buildPublicScheduleUrl, nativeSharePayload } from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import Button from './Button';

const RESET_LABEL = PRIVACY_COPY.resetLinks.button;

/**
 * Opt-in switch for the public schedule page (PUT /account/public-schedule).
 * Off by default; when on, shows the link (selectable, with Share and Open buttons)
 * and names the festival the page shows. Also holds "Reset my share links", which
 * revokes every picks link and calendar feed the user has sent.
 */
export default function AccountPublicScheduleSection({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const user = useAuthStore((s) => s.user);
  const setPublicSchedule = useAuthStore((s) => s.setPublicSchedule);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<SharingStatus | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);
  const [statusTry, setStatusTry] = useState(0);
  const on = user?.publicSchedule === true;
  // Open and Share show a spinner until the lookup settles, so a slow or failed one is not mistaken for a dead button.
  const statusLoading = on && !status && !statusFailed;

  useEffect(() => {
    if (!on) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- resets sharing status when sharing is turned off
      setStatus(null);
      setStatusFailed(false);
      return;
    }
    let live = true;
    setStatusFailed(false);
    fetchSharingStatus()
      .then((s) => live && setStatus(s))
      .catch((err) => {
        console.error('Could not load sharing status', err);
        if (!live) return;
        setStatus(null);
        setStatusFailed(true);
      });
    return () => {
      live = false;
    };
  }, [on, statusTry, refreshSignal]);

  if (!user) return null;

  const onChange = async (next: boolean) => {
    haptics.select();
    setSaving(true);
    setError(null);
    try {
      await setPublicSchedule(next);
    } catch {
      setError(PRIVACY_COPY.publicPage.updateFailed);
    } finally {
      setSaving(false);
    }
  };

  const url = buildPublicScheduleUrl(user.username);
  const festivalName = status?.publicFestival?.name;

  const doReset = async () => {
    try {
      await resetShareLinks();
      useUIStore
        .getState()
        .showToast(PRIVACY_COPY.resetLinks.done, { kind: 'success' });
    } catch {
      useUIStore
        .getState()
        .showToast(PRIVACY_COPY.resetLinks.failed, { kind: 'error' });
    }
  };

  const onReset = () => {
    haptics.warning();
    Alert.alert(
      PRIVACY_COPY.resetLinks.confirmTitle,
      PRIVACY_COPY.resetLinks.confirmBody,
      [
        { text: ACCOUNT_COPY.deleteCancel, style: 'cancel' },
        { text: PRIVACY_COPY.resetLinks.confirmButton, style: 'destructive', onPress: () => void doReset() },
      ],
      { cancelable: true },
    );
  };

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.switchIcon}>
          <Ionicons
            name="globe-outline"
            size={t.iconSize.md}
            color={t.colors.text.secondary}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>{PRIVACY_COPY.publicPage.label}</Text>
          <Text style={styles.rowHint}>{ACCOUNT_COPY.publicScheduleHint}</Text>
        </View>
        <AppSwitch
          value={on}
          disabled={saving || offlineMode}
          onValueChange={(v) => void onChange(v)}
          accessibilityLabel={PRIVACY_COPY.publicPage.label}
          accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : ACCOUNT_COPY.publicScheduleHint}
          accessibilityState={{ checked: on, disabled: saving || offlineMode }}
          testID="public-schedule-switch"
        />
      </View>
      {error ? <LiveText style={styles.error}>{error}</LiveText> : null}
      {on ? (
        <>
          <Text style={styles.link} selectable>
            {url}
          </Text>
          {status ? (
            <Text style={styles.note}>
              {festivalName ? PRIVACY_COPY.publicPage.showsFestival(festivalName) : PRIVACY_COPY.publicPage.noFestival}
            </Text>
          ) : null}
          {statusFailed ? (
            <View style={styles.retryRow}>
              <LiveText style={[styles.error, styles.retryText]}>{ACCOUNT_COPY.publicFestivalFailed}</LiveText>
              <Button label={ACCOUNT_COPY.tryAgain} variant="secondary" size="sm" onPress={() => setStatusTry((n) => n + 1)} />
            </View>
          ) : null}
          <View style={styles.actions}>
            <Button
              label="Share"
              size="sm"
              loading={statusLoading}
              variant="secondary"
              onPress={() =>
                void Share.share(nativeSharePayload(ACCOUNT_COPY.shareMessage, url, Platform.OS === 'ios')).catch(() =>
                  useUIStore.getState().showToast(ACCOUNT_COPY.shareLinkFailed, { kind: 'error' }),
                )
              }
            />
            <Button
              label="Open"
              size="sm"
              loading={statusLoading}
              variant="secondary"
              onPress={() =>
                void Linking.openURL(url).catch(() =>
                  useUIStore.getState().showToast(ACCOUNT_COPY.openLinkFailed, { kind: 'error' }),
                )
              }
            />
          </View>
        </>
      ) : null}
      <View style={styles.row}>
        <View style={styles.rowIcon}>
          <Ionicons
            name="refresh-outline"
            size={t.iconSize.md}
            color={t.colors.text.secondary}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>{RESET_LABEL}</Text>
          <Text style={styles.rowHint}>{PRIVACY_COPY.resetLinks.hint}</Text>
        </View>
        <Button
          variant="dangerOutline"
          label="Reset"
          accessibilityLabel={RESET_LABEL}
          accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
          onPress={onReset}
          disabled={offlineMode}
          testID="reset-share-links"
        />
      </View>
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
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 52,
  },
  rowIcon: { width: 22, alignItems: 'center' },
  // Level with the title, not centred on title plus hint.
  switchIcon: {
    width: 24,
    height: typeStyle('body').lineHeight,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: { flex: 1, gap: 2 },
  rowTitle: { ...typeStyle('body'), color: t.colors.text.primary },
  rowHint: { ...typeStyle('caption'), color: t.colors.text.secondary },
  link: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[3],
  },
  note: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[2],
  },
  actions: {
    flexDirection: 'row',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[3],
  },
  retryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[3],
  },
  retryText: { flex: 1, paddingHorizontal: 0, paddingBottom: 0 },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[3],
  },
}));
