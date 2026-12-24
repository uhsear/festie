import { useCallback, useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { timeReleaseApi, mapErrorToUserMessage } from '@festie/shared/services';
import { isApiClientError } from '@festie/shared/services/api';
import {
  TIME_RELEASE_HELP,
  TIME_RELEASE_NOTE_MAX,
  timeReleaseCanPress,
  timeReleaseConfirmText,
  timeReleaseEmailNote,
  timeReleaseOrphanText,
  timeReleasePartialText,
  timeReleasePrompts,
  timeReleaseQueuedText,
  timeReleaseRefusalText,
  timeReleaseRetryText,
  timeReleaseRowText,
  timeReleaseSendBody,
  timeReleaseState,
  type TimeReleaseDate,
  type TimeReleasePanelData,
} from '@festie/shared/utils';
import { makeStyles, typeStyle } from '../../hooks/useTokens';
import AppSwitch from '../AppSwitch';
import Button from '../Button';
import SectionLabel from '../SectionLabel';
import ConfirmDialog from './ConfirmDialog';
import { LabeledTextInput } from './AdminFields';

export interface SetTimeAlertsPanelProps {
  festivalId: string;
  /** Change this value to reload the panel, for example after an import. */
  refreshKey?: number;
  /** Called with each loaded panel, or null when a load fails, so the screen can warn before an undo (web SetTimeReleasePanel). */
  onLoaded?: (panel: TimeReleasePanelData | null) => void;
}

/**
 * "Set-time alerts" (same flow as the web SetTimeReleasePanel), one festival date at a time. Admin only: the
 * time-releases router is mounted under /admin. A save, an import and a publish never send it. The admin picks a
 * date, optionally writes a line, and confirms after the dialog shows who it reaches and the exact title.
 */
export default function SetTimeAlertsPanel({ festivalId, refreshKey = 0, onLoaded }: SetTimeAlertsPanelProps) {
  const styles = useStyles();
  const [panel, setPanel] = useState<TimeReleasePanelData | null>(null);
  // Read at load time: the stuck check needs a clock, and render must stay pure.
  const [nowMs, setNowMs] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [target, setTarget] = useState<TimeReleaseDate | null>(null);
  const [isRetry, setIsRetry] = useState(false);
  const [note, setNote] = useState('');
  const [partialOk, setPartialOk] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);

  const reload = useCallback(async () => {
    setLoadError(null);
    try {
      const loaded = await timeReleaseApi.panel(festivalId);
      setPanel(loaded);
      setNowMs(Date.now());
      onLoaded?.(loaded);
    } catch (err: unknown) {
      onLoaded?.(null);
      setLoadError(mapErrorToUserMessage(err, "Couldn't load set-time alerts. Check your connection, then try again."));
    }
  }, [festivalId, onLoaded]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the panel on mount and after an import or undo
    void reload();
  }, [reload, refreshKey]);

  const open = (row: TimeReleaseDate, retry: boolean) => {
    setTarget(row);
    setIsRetry(retry);
    setNote('');
    setPartialOk(false);
    setNotice(null);
  };

  const close = () => {
    setTarget(null);
    setConfirmOpen(false);
  };

  const send = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const result = await timeReleaseApi.send(festivalId, timeReleaseSendBody(target, isRetry, note));
      setNotice({ text: timeReleaseQueuedText(result.recipients), error: false });
    } catch (err: unknown) {
      const refusal = isApiClientError(err) ? timeReleaseRefusalText(err.code) : null;
      setNotice({ text: refusal ?? mapErrorToUserMessage(err, "Couldn't send the set-times alert. Try again."), error: true });
    } finally {
      setBusy(false);
      close();
      await reload();
    }
  };

  if (!panel) {
    return (
      <View style={styles.section}>
        <SectionLabel>Set-time alerts</SectionLabel>
        {loadError ? (
          <>
            <Text style={styles.errorLine}>{loadError}</Text>
            <Button
              label={RETRY_LABEL}
              accessibilityLabel={`${RETRY_LABEL} loading set-time alerts`}
              size="sm"
              variant="secondary"
              onPress={() => void reload()}
            />
          </>
        ) : (
          <Text style={styles.helpNote}>Loading set-time alerts…</Text>
        )}
      </View>
    );
  }

  const partialText = target ? timeReleasePartialText(target) : null;
  const emailNote = timeReleaseEmailNote(panel);

  return (
    <View style={styles.section}>
      <SectionLabel>Set-time alerts</SectionLabel>
      <Text style={styles.helpNote}>
        Tell followers and everyone with a profile in {panel.festivalName} that a day's set times are out. Each day
        sends once. A save, an import or a publish never sends it.
      </Text>
      {emailNote ? <Text style={styles.helpNote}>{emailNote}</Text> : null}
      {timeReleasePrompts(panel).map((text) => (
        <Text key={text} style={styles.warning}>
          {text}
        </Text>
      ))}
      {loadError ? <Text style={styles.errorLine}>{loadError}</Text> : null}
      {notice ? (
        <Text style={notice.error ? styles.errorLine : styles.helpNote} accessibilityLiveRegion="polite">
          {notice.text}
        </Text>
      ) : null}
      {panel.dates.length === 0 ? <Text style={styles.helpNote}>Give a day a date to send its set times.</Text> : null}
      {panel.dates.map((row) => {
        const retry = timeReleaseState(row, nowMs) === 'stuck';
        return (
          <View key={row.date} style={styles.row}>
            <Text style={styles.rowText}>{timeReleaseRowText(row, nowMs)}</Text>
            {timeReleaseCanPress(panel, row, nowMs) ? (
              <Button
                label={retry ? RETRY_LABEL : 'Send alert'}
                size="sm"
                variant="secondary"
                disabled={busy}
                accessibilityLabel={`${retry ? RETRY_LABEL : 'Send alert'} for ${row.date}`}
                onPress={() => open(row, retry)}
              />
            ) : null}
          </View>
        );
      })}
      {!panel.canSend ? <Text style={styles.helpNote}>Alerts send only for a published festival that is not over.</Text> : null}
      {panel.orphanDates.map((o) => (
        <Text key={o.date} style={styles.helpNote}>
          {timeReleaseOrphanText(o)}
        </Text>
      ))}

      {target ? (
        <View style={styles.composer}>
          <Text style={styles.body}>
            {isRetry ? timeReleaseRetryText(panel.recipientsNow) : timeReleaseConfirmText(panel.recipientsNow, target.previewTitle)}
          </Text>
          {!isRetry ? (
            <LabeledTextInput
              label="Custom line (optional)"
              value={note}
              onChangeText={setNote}
              placeholder={panel.defaultBody}
              maxLength={TIME_RELEASE_NOTE_MAX}
            />
          ) : null}
          {partialText ? (
            <View style={styles.toggleRow}>
              <Text style={styles.toggleLabel}>{`${partialText} Send anyway. This date cannot be sent again.`}</Text>
              <AppSwitch style={{ alignSelf: 'center' }} value={partialOk} onValueChange={setPartialOk} accessibilityLabel={`Send ${target.label} anyway`} />
            </View>
          ) : null}
          <Button label="Review and send" disabled={!!partialText && !partialOk} onPress={() => setConfirmOpen(true)} />
          <Button label="Cancel" variant="secondary" onPress={close} />
        </View>
      ) : null}

      <ConfirmDialog
        visible={confirmOpen}
        title="Send the set-times alert?"
        message={`${TIME_RELEASE_HELP}${emailNote ? ` ${emailNote}` : ''}`}
        confirmLabel="Send"
        busy={busy}
        onConfirm={() => void send()}
        onCancel={() => setConfirmOpen(false)}
      />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  section: { gap: t.spacing[2] },
  body: { ...typeStyle('body'), color: t.colors.text.primary },
  helpNote: { ...typeStyle('caption'), color: t.colors.text.muted },
  warning: { ...typeStyle('caption'), color: t.colors.accent.amber },
  errorLine: { ...typeStyle('caption'), color: t.colors.text.danger },
  row: { gap: t.spacing[2] },
  rowText: { ...typeStyle('body'), color: t.colors.text.primary },
  composer: {
    gap: t.spacing[3],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.light,
  },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing[3] },
  toggleLabel: { ...typeStyle('caption'), color: t.colors.text.secondary, flex: 1 },
}));
