import { useState } from 'react';
import { Alert, Linking, ScrollView, Text, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ACCOUNT_COPY, MODERATION_COPY, SUPPORT_EMAIL } from '@festie/shared/constants';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { reportSet } from '@festie/shared/services/moderation';
import { useUIStore } from '@festie/shared/stores';
import { REPORT_DETAILS_MAX, SET_REPORT_REASONS, type SetReportReason } from '@festie/shared/types';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import AppPressable from './AppPressable';
import Button from './Button';
import SheetShell from './SheetShell';

interface SetReportSheetProps {
  visible: boolean;
  festivalId: string;
  setId: string;
  setName: string;
  onClose: () => void;
}

const toast = (message: string, kind: 'success' | 'error') => useUIStore.getState().showToast(message, { kind });

/** Sends a set report. Online only: on failure it toasts and returns false so the form stays for a retry. */
export async function submitSetReport(input: { festivalId: string; setId: string; reason: SetReportReason; details: string }) {
  try {
    await reportSet({ festivalId: input.festivalId, setId: input.setId, reason: input.reason, details: input.details });
    toast(MODERATION_COPY.reportSent, 'success');
    return true;
  } catch (err) {
    toast(mapErrorToUserMessage(err, MODERATION_COPY.reportFailed), 'error');
    return false;
  }
}

/** Report a wrong time, wrong stage or cancelled set. The parent mounts the sheet per open, so state starts fresh. */
export default function SetReportSheet({ visible, festivalId, setId, setName, onClose }: SetReportSheetProps) {
  const styles = useStyles();
  const t = useTokens();
  const [reason, setReason] = useState<SetReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (!reason || busy) return;
    setBusy(true);
    const ok = await submitSetReport({ festivalId, setId, reason, details });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <SheetShell visible={visible} onClose={onClose} backdropLabel="Cancel" maxHeight="90%" keyboardAvoiding>
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {MODERATION_COPY.reportSetTitle}
      </Text>
      <Text style={styles.message} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {setName}
      </Text>
      <ScrollView style={styles.list} contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled">
        <Text style={styles.legend} maxFontSizeMultiplier={MAX_FONT_SCALE}>{MODERATION_COPY.setReasonLegend}</Text>
        {SET_REPORT_REASONS.map((r) => (
          <AppPressable
            key={r}
            style={[styles.row, reason === r && styles.rowSelected]}
            onPress={() => setReason(r)}
            accessibilityRole="radio"
            accessibilityState={{ checked: reason === r }}
            accessibilityLabel={MODERATION_COPY.setReasonLabels[r]}
          >
            <Text style={styles.rowText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{MODERATION_COPY.setReasonLabels[r]}</Text>
            <Ionicons
              name={reason === r ? 'radio-button-on' : 'radio-button-off'}
              size={t.iconSize.md}
              color={reason === r ? t.colors.accent.aqua : t.colors.text.secondary}
              importantForAccessibility="no"
            />
          </AppPressable>
        ))}
        <Text style={styles.legend} maxFontSizeMultiplier={MAX_FONT_SCALE}>{MODERATION_COPY.detailsLabel}</Text>
        <TextInput
          style={styles.input}
          value={details}
          onChangeText={setDetails}
          placeholder={MODERATION_COPY.setDetailsPlaceholder}
          placeholderTextColor={t.colors.text.placeholder}
          maxLength={REPORT_DETAILS_MAX}
          multiline
          accessibilityLabel={MODERATION_COPY.detailsLabel}
        />
        <AppPressable
          onPress={() => void Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() =>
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
  linkHit: { minHeight: 48, justifyContent: 'center' },
  link: { ...typeStyle('caption'), color: t.colors.accent.aqua },
}));
