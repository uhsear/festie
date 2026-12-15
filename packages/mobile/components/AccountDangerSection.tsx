import { useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, ActivityIndicator, Alert, AccessibilityInfo, findNodeHandle, type HostInstance } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  useAuthStore,
  useCrewStore,
  useUIStore,
  ACCOUNT_DELETION_EXPLAINER,
  accountDeletionNotice,
} from '@festie/shared/stores';
import type { CrewMember } from '@festie/shared/types';
import { crewCopy, ownedCrewsForDeletion, type OwnedCrewHandover } from '@festie/shared/utils';
import { exportErrorMessage, mapErrorToUserMessage, withReauth } from '@festie/shared/services';
import { ACCOUNT_COPY, DATA_COPY } from '@festie/shared/constants';
import { useReauthPrompt } from './admin';
import { ModalSelect } from './admin/AdminFields';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import AppPressable from './AppPressable';
import LiveText from './LiveText';
import Button from './Button';
import { shareAccountExport } from '../lib/exportData';

interface AccountDangerSectionProps {
  /** Called after a successful delete (store + token already cleared) so the
   *  screen can route to login. */
  onDeleted: () => void;
  /** false = provider-only account. The Account screen passes true while loading or after a failed load. */
  hasPassword: boolean;
  /** The sign-in methods load. The password field waits for it; a failed load shows a retry. */
  identitiesStatus: 'loading' | 'error' | 'ready';
  onRetryIdentities: () => void;
  /** Called once each time the form opens, so the screen can scroll it into view. */
  onOpened?: () => void;
}

// Shown while the crew list loads or after it fails; deleting waits so an owner always gets the handover choice.
const CREWS_CHECKING = 'Checking your crews…';

/**
 * Danger-zone (account deletion) for the Account screen.
 *
 * Wired to the shared authStore.deleteAccount(password, crewHandover) → DELETE /account/
 * with { password, crewHandover }. Owners pick who takes over each crew with
 * other members; the server falls back to the first joiner. The server schedules deletion for 30 days out and keeps
 * picks and notes until then; signing in before that cancels it. The shared
 * action calls logout() on success (clearing the token + resetting all stores)
 * and returns the deletion date. This component shows that date, then invokes
 * onDeleted to route to login.
 *
 * Flow: expand the danger row → enter the account password → a double-confirm
 * Alert spells out the 30-day window → on confirm we call deleteAccount.
 * A wrong password surfaces inline (server returns PASSWORD_INCORRECT / 403).
 *
 * A provider-only account has no password: the field is hidden and the delete runs through
 * withReauth, so the user confirms with Google or Apple first (DELETE /account/ with no password).
 */
export default function AccountDangerSection({ onDeleted, hasPassword, identitiesStatus, onRetryIdentities, onOpened }: AccountDangerSectionProps) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const deleteAccount = useAuthStore((s) => s.deleteAccount);
  const user = useAuthStore((s) => s.user);
  const crews = useCrewStore((s) => s.crews);
  const loadCrews = useCrewStore((s) => s.loadCrews);
  const offlineMode = useUIStore((s) => s.offlineMode);

  const { ask, reauthDialog } = useReauthPrompt();

  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [crewsFailed, setCrewsFailed] = useState(false);
  const [crewsLoading, setCrewsLoading] = useState(false);
  const calloutTitleRef = useRef<HostInstance | null>(null);
  const openedAnnounced = useRef(false);
  // crewId -> chosen new owner; a crew with no entry uses its default (first joiner).
  const [chosenOwners, setChosenOwners] = useState<Record<string, string>>({});

  const { handover, soloCount } = useMemo(
    () => (user ? ownedCrewsForDeletion(crews, user.id) : { handover: [], soloCount: 0 }),
    [crews, user],
  );
  const ownerFor = (h: OwnedCrewHandover) => chosenOwners[h.crew.id] ?? h.defaultOwnerId;
  const memberLabel = (m: CrewMember) => m.name || m.username || 'Member';

  const reset = () => {
    setPassword('');
    setError(null);
    setChosenOwners({});
  };

  const fetchCrews = () => {
    setCrewsFailed(false);
    setCrewsLoading(true);
    loadCrews()
      .catch(() => setCrewsFailed(true))
      .finally(() => setCrewsLoading(false));
  };

  const toggle = () => {
    setOpen((prev) => {
      if (!prev) {
        haptics.warning();
        openedAnnounced.current = false;
        setCrewsFailed(false);
        if (crews.length === 0) fetchCrews();
      } else reset();
      return !prev;
    });
  };

  // Once per open: bring the form into view and move screen reader focus to its warning.
  const onFormLayout = () => {
    if (openedAnnounced.current) return;
    openedAnnounced.current = true;
    onOpened?.();
    const handle = calloutTitleRef.current ? findNodeHandle(calloutTitleRef.current) : null;
    if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
  };

  // Without the crew list an owner would delete with no choice of who takes over.
  const crewsBlocked = crewsFailed || crewsLoading;
  const submitBlocked = submitting || offlineMode || identitiesStatus === 'loading' || crewsBlocked;

  const confirmDelete = () => {
    if (crewsBlocked) return;
    if (hasPassword && !password) {
      setError(ACCOUNT_COPY.deletePasswordRequired);
      return;
    }
    setError(null);
    haptics.warning();
    Alert.alert(
      ACCOUNT_COPY.deleteConfirmTitle,
      ACCOUNT_COPY.deleteConfirmBody,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: ACCOUNT_COPY.deleteTitle,
          style: 'destructive',
          onPress: () => void handleDelete(),
        },
      ],
      { cancelable: true },
    );
  };

  const downloadFirst = async () => {
    setDownloading(true);
    try {
      await shareAccountExport();
    } catch (err) {
      haptics.warning();
      Alert.alert(DATA_COPY.title, exportErrorMessage(err));
    } finally {
      setDownloading(false);
    }
  };

  const handleDelete = async () => {
    if (crewsBlocked) return;
    setSubmitting(true);
    setError(null);
    try {
      const crewHandover = handover.map((h) => ({ crewId: h.crew.id, newOwnerId: ownerFor(h) }));
      // A provider-only account sends no password; the server needs a recent provider re-auth instead.
      const outcome = hasPassword
        ? await deleteAccount(password, crewHandover)
        : await withReauth(() => deleteAccount(undefined, crewHandover), ask);
      if (!outcome) return;
      // deleteAccount → logout already cleared token + reset stores.
      Alert.alert(ACCOUNT_COPY.deleteScheduledTitle, accountDeletionNotice(outcome.deletionDate));
      onDeleted();
    } catch (err) {
      haptics.warning();
      setError(mapErrorToUserMessage(err, ACCOUNT_COPY.deleteFailed));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={[styles.card, open && styles.cardOpen]}>
      <AppPressable
        style={styles.row}
        onPress={toggle}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <View style={styles.rowIcon}>
          <Ionicons name="trash-outline" size={t.iconSize.md} color={t.colors.text.danger} />
        </View>
        <View style={styles.rowBody}>
          <Text style={[styles.rowTitle, styles.dangerText]}>{ACCOUNT_COPY.deleteTitle}</Text>
          <Text style={styles.rowHint}>{ACCOUNT_COPY.deletedHint}</Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-forward'} size={t.iconSize.action} color={t.colors.text.danger} />
      </AppPressable>

      {open ? (
        <View style={styles.form} onLayout={onFormLayout}>
          {/* Spell out exactly what deletion touches before they commit. */}
          <View style={styles.callout}>
            <Ionicons name="warning" size={t.iconSize.sm} color={t.colors.accent.coral} style={styles.calloutIcon} />
            <View style={styles.calloutBody}>
              <Text ref={calloutTitleRef} style={styles.calloutTitle}>{ACCOUNT_COPY.deletedAfter30Days}</Text>
              <Text style={styles.calloutText}>{ACCOUNT_DELETION_EXPLAINER}</Text>
            </View>
          </View>

          {handover.length > 0 ? (
            <View style={styles.owned}>
              <Text style={styles.calloutTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>{crewCopy.deleteOwnedTitle}</Text>
              <Text style={styles.calloutText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{crewCopy.deleteOwnedBody}</Text>
              {handover.map((h) => (
                <ModalSelect
                  key={h.crew.id}
                  label={crewCopy.newOwnerFor(h.crew.name)}
                  value={ownerFor(h)}
                  options={h.candidates.map((m) => ({ label: memberLabel(m), value: m.userId }))}
                  onSelect={(id) => setChosenOwners((prev) => ({ ...prev, [h.crew.id]: id }))}
                  editable={!submitting}
                />
              ))}
            </View>
          ) : null}
          {soloCount > 0 ? <Text style={styles.calloutText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{crewCopy.deleteSolo(soloCount)}</Text> : null}

          <AppPressable
            style={[styles.download, (downloading || submitting || offlineMode) && styles.submitDisabled]}
            onPress={() => void downloadFirst()}
            disabled={downloading || submitting || offlineMode}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
            accessibilityState={{ disabled: downloading || submitting || offlineMode, busy: downloading }}
          >
            {downloading ? (
              <ActivityIndicator size="small" color={t.colors.accent.aqua} />
            ) : (
              <>
                <Ionicons name="download-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} style={styles.submitIcon} />
                <Text style={styles.downloadText}>{DATA_COPY.downloadFirst}</Text>
              </>
            )}
          </AppPressable>

          {crewsFailed ? (
            <View style={styles.retryRow}>
              <LiveText style={[styles.error, styles.retryText]}>{ACCOUNT_COPY.crewsLoadFailed}</LiveText>
              <Button
                label={ACCOUNT_COPY.tryAgain}
                variant="secondary"
                size="sm"
                onPress={fetchCrews}
              />
            </View>
          ) : crewsLoading ? (
            <LiveText kind="status" style={styles.calloutText}>{CREWS_CHECKING}</LiveText>
          ) : null}

          {identitiesStatus === 'error' ? (
            <View style={styles.retryRow}>
              <LiveText style={[styles.error, styles.retryText]}>{ACCOUNT_COPY.identitiesLoadFailed}</LiveText>
              <Button label={ACCOUNT_COPY.tryAgain} variant="secondary" size="sm" onPress={onRetryIdentities} />
            </View>
          ) : null}

          {hasPassword && identitiesStatus !== 'loading' ? (
          <>
          <Text style={styles.inputLabel}>{ACCOUNT_COPY.deletePasswordLabel}</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            editable={!submitting}
            returnKeyType="done"
            onSubmitEditing={confirmDelete}
            accessibilityLabel={ACCOUNT_COPY.deletePasswordLabel}
          />
          </>
          ) : null}

          {error ? <LiveText style={styles.error}>{error}</LiveText> : null}

          <View style={styles.actions}>
            <Button label={ACCOUNT_COPY.deleteCancel} variant="ghost" onPress={toggle} disabled={submitting} style={styles.actionCancel} />
            <AppPressable
              style={[styles.submit, styles.actionDelete, submitBlocked && styles.submitDisabled]}
              onPress={confirmDelete}
              disabled={submitBlocked}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : crewsFailed ? ACCOUNT_COPY.crewsLoadFailed : crewsLoading ? CREWS_CHECKING : undefined}
              accessibilityState={{ disabled: submitBlocked, busy: submitting }}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={t.colors.text.onAccent} />
              ) : (
                <>
                  <Ionicons name="trash" size={t.iconSize.sm} color={t.colors.text.onAccent} style={styles.submitIcon} />
                  <Text style={styles.submitText}>{ACCOUNT_COPY.deleteButton}</Text>
                </>
              )}
            </AppPressable>
          </View>
        </View>
      ) : null}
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
  },
  // When expanded the card takes a coral hairline so it visibly reads as the
  // armed danger zone, not just another settings row.
  cardOpen: {
    borderColor: t.colors.ring.coral,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 56,
  },
  rowIcon: {
    width: 24,
    alignItems: 'center',
  },
  rowBody: {
    flex: 1,
    gap: t.spacing[1],
  },
  rowTitle: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  rowHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  dangerText: {
    color: t.colors.text.danger,
  },
  form: {
    paddingHorizontal: t.spacing[4],
    paddingBottom: t.spacing[4],
    gap: t.spacing[3],
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
    paddingTop: t.spacing[3],
  },
  callout: {
    flexDirection: 'row',
    gap: t.spacing[2],
    backgroundColor: t.colors.ring.coral,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.ring.coral,
    padding: t.spacing[3],
  },
  calloutIcon: {
    marginTop: 1,
  },
  calloutBody: {
    flex: 1,
    gap: 2,
  },
  calloutTitle: {
    ...typeStyle('label'),
    color: t.colors.text.danger,
  },
  calloutText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  owned: {
    gap: t.spacing[2],
  },
  inputLabel: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  input: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    backgroundColor: t.colors.bg.primary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    minHeight: 48,
  },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
  submit: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.accent.coralStrong,
    borderRadius: t.radii.default,
    minHeight: 48,
    paddingHorizontal: t.spacing[4],
  },
  download: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
  },
  downloadText: {
    ...typeStyle('body'),
    color: t.colors.accent.aqua,
  },
  retryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[3],
  },
  retryText: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    gap: t.spacing[2],
  },
  actionCancel: {
    flex: 1,
  },
  actionDelete: {
    flex: 1,
  },
  submitDisabled: {
    opacity: 0.6,
  },
  submitIcon: {
    marginRight: t.spacing[2],
  },
  submitText: {
    ...typeStyle('label'),
    color: t.colors.text.onAccent,
  },
}));
