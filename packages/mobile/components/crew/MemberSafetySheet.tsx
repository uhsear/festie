import { useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ACCOUNT_COPY, MODERATION_COPY, SUPPORT_EMAIL } from '@festie/shared/constants';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { blockUser, reportUser, unblockUser } from '@festie/shared/services/moderation';
import { useModerationStore, useUIStore } from '@festie/shared/stores';
import { REPORT_DETAILS_MAX, REPORT_REASONS, type ReportReason } from '@festie/shared/types';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import AppPressable from '../AppPressable';
import TextField from '../TextField';
import Button from '../Button';
import SheetShell from '../SheetShell';

interface MemberSafetySheetProps {
  visible: boolean;
  crewId: string;
  member: { userId: string; name: string } | null;
  onClose: () => void;
  /** Owner actions. The parent passes them only when the viewer may manage this member. */
  onMakeOwner?: () => void;
  onRemove?: () => void;
}

const toast = (message: string, kind: 'success' | 'error') => useUIStore.getState().showToast(message, { kind });

/** Sends a report. Online only: on failure it toasts and returns false so the form stays for a retry. */
export async function submitReport(input: { userId: string; crewId: string; reason: ReportReason; details: string }) {
  try {
    await reportUser({ reportedUserId: input.userId, crewId: input.crewId, reason: input.reason, details: input.details });
    toast(MODERATION_COPY.reportSent, 'success');
    return true;
  } catch (err) {
    toast(mapErrorToUserMessage(err, MODERATION_COPY.reportFailed), 'error');
    return false;
  }
}

/** Blocking needs a confirmation. The block runs only from the destructive button. */
export function confirmBlock(displayName: string, userId: string, crewId: string, onDone: () => void) {
  Alert.alert(MODERATION_COPY.blockTitle, `${displayName}\n\n${MODERATION_COPY.blockBody}`, [
    { text: 'Cancel', style: 'cancel' },
    {
      text: MODERATION_COPY.blockConfirm,
      style: 'destructive',
      onPress: () => {
        blockUser(userId, crewId).then(
          () => {
            toast(MODERATION_COPY.blockDone, 'success');
            onDone();
          },
          (err) => toast(mapErrorToUserMessage(err, MODERATION_COPY.blockFailed), 'error'),
        );
      },
    },
  ], { cancelable: true });
}

export async function submitUnblock(userId: string, crewId: string) {
  try {
    await unblockUser(userId, crewId);
    toast(MODERATION_COPY.unblockDone, 'success');
    return true;
  } catch (err) {
    toast(mapErrorToUserMessage(err, MODERATION_COPY.unblockFailed), 'error');
    return false;
  }
}

/** One member's menu: report, block and, for an owner, hand over or remove. Report and block state lives here. */
export default function MemberSafetySheet({ visible, crewId, member, onClose, onMakeOwner, onRemove }: MemberSafetySheetProps) {
  const t = useTokens();
  const styles = useStyles();
  const [step, setStep] = useState<'menu' | 'report'>('menu');
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const blocked = useModerationStore((s) => s.isBlocked(member?.userId));

  // The parent mounts the sheet per open, so state starts fresh. Read the block list once on open.
  useEffect(() => {
    useModerationStore.getState().load().catch((err) => console.warn('[moderation] block list load failed', err));
  }, []);

  if (!member) return null;
  const displayName = member.name || 'Member';
  const menuTitle = onMakeOwner || onRemove ? MODERATION_COPY.memberOptionsLabel : MODERATION_COPY.menuLabel;

  const send = async () => {
    if (!reason || busy) return;
    setBusy(true);
    const ok = await submitReport({ userId: member.userId, crewId, reason, details });
    setBusy(false);
    if (ok) onClose();
  };

  const unblock = async () => {
    setBusy(true);
    const ok = await submitUnblock(member.userId, crewId);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <SheetShell visible={visible} onClose={onClose} backdropLabel="Close" maxHeight="90%" keyboardAvoiding>
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {step === 'report' ? MODERATION_COPY.reportTitle : menuTitle}
      </Text>
      <Text style={styles.message} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {displayName}
      </Text>
      {step === 'menu' ? (
        <>
          {onMakeOwner ? (
            <AppPressable
              style={styles.row}
              onPress={onMakeOwner}
              accessibilityRole="button"
              accessibilityLabel={`Make owner ${displayName}`}
            >
              <Text style={styles.rowText} maxFontSizeMultiplier={MAX_FONT_SCALE}>Make owner</Text>
            </AppPressable>
          ) : null}
          {onRemove ? (
            <AppPressable
              style={styles.row}
              onPress={onRemove}
              accessibilityRole="button"
              accessibilityLabel={`Remove from crew ${displayName}`}
            >
              <Text style={[styles.rowText, styles.rowTextDanger]} maxFontSizeMultiplier={MAX_FONT_SCALE}>Remove from crew</Text>
            </AppPressable>
          ) : null}
          {/* Keeps the two destructive actions, Remove and Block, apart. */}
          {onMakeOwner || onRemove ? <View style={styles.divider} /> : null}
          <AppPressable
            style={styles.row}
            onPress={() => setStep('report')}
            accessibilityRole="button"
            accessibilityLabel={`${MODERATION_COPY.reportAction} ${displayName}`}
          >
            <Text style={styles.rowText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{MODERATION_COPY.reportAction}</Text>
          </AppPressable>
          <AppPressable
            style={styles.row}
            disabled={busy}
            onPress={() => (blocked ? void unblock() : confirmBlock(displayName, member.userId, crewId, onClose))}
            accessibilityRole="button"
            accessibilityLabel={`${blocked ? MODERATION_COPY.unblockAction : MODERATION_COPY.blockAction} ${displayName}`}
          >
            <Text style={styles.rowText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {blocked ? MODERATION_COPY.unblockAction : MODERATION_COPY.blockAction}
            </Text>
          </AppPressable>
          <Button label="Cancel" variant="ghost" onPress={onClose} />
        </>
      ) : (
        <>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.legend} maxFontSizeMultiplier={MAX_FONT_SCALE}>{MODERATION_COPY.reasonLegend}</Text>
            {REPORT_REASONS.map((r) => (
              <AppPressable
                key={r}
                style={[styles.row, reason === r && styles.rowSelected]}
                onPress={() => setReason(r)}
                accessibilityRole="radio"
                accessibilityState={{ checked: reason === r }}
                accessibilityLabel={MODERATION_COPY.reasonLabels[r]}
              >
                <Text style={styles.rowText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{MODERATION_COPY.reasonLabels[r]}</Text>
                <Ionicons
                  name={reason === r ? 'radio-button-on' : 'radio-button-off'}
                  size={t.iconSize.md}
                  color={reason === r ? t.colors.accent.aqua : t.colors.text.secondary}
                  importantForAccessibility="no"
                />
              </AppPressable>
            ))}
            <Text style={styles.legend} maxFontSizeMultiplier={MAX_FONT_SCALE}>{MODERATION_COPY.detailsLabel}</Text>
            <TextField
              style={styles.input}
              value={details}
              onChangeText={setDetails}
              placeholder={MODERATION_COPY.detailsPlaceholder}
              maxLength={REPORT_DETAILS_MAX}
              multiline
              accessibilityLabel={MODERATION_COPY.detailsLabel}
            />
            <AppPressable
              onPress={() => void Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() =>
                // No mail account set up: show the address instead of a dead tap (same fallback as Account).
                Alert.alert(ACCOUNT_COPY.contactSupport, ACCOUNT_COPY.contactSupportNoMail(SUPPORT_EMAIL)),
              )}
              accessibilityRole="link"
              accessibilityLabel={MODERATION_COPY.contactLine}
              style={styles.linkHit}
            >
              <Text style={styles.link} maxFontSizeMultiplier={MAX_FONT_SCALE}>{MODERATION_COPY.contactLine}</Text>
            </AppPressable>
          </ScrollView>
          <Button label={MODERATION_COPY.submitReport} onPress={() => void send()} disabled={!reason || busy} loading={busy} />
          <Button label="Cancel" variant="ghost" onPress={onClose} />
        </>
      )}
    </SheetShell>
  );
}

const useStyles = makeStyles((t) => ({
  title: { ...typeStyle('title'), color: t.colors.text.primary },
  message: { ...typeStyle('caption'), color: t.colors.text.secondary },
  legend: { ...typeStyle('label'), color: t.colors.text.secondary },
  list: { flexGrow: 0 },
  listContent: { gap: t.spacing[2] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[3],
    minHeight: 56,
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.input,
  },
  rowSelected: { borderColor: t.colors.accent.aqua },
  rowText: { flex: 1, ...typeStyle('body'), color: t.colors.text.primary },
  rowTextDanger: { color: t.colors.text.danger },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: t.colors.border.default, marginVertical: t.spacing[2] },
  input: {
    minHeight: 96,
    textAlignVertical: 'top',
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    backgroundColor: t.colors.bg.input,
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  linkHit: { minHeight: 44, justifyContent: 'center' },
  link: { ...typeStyle('caption'), color: t.colors.accent.aqua },
}));
