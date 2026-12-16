import { useCallback, useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { lineupImportApi, mapErrorToUserMessage } from '@festie/shared/services';
import { daysAnnounceQueuedText, daysAnnouncementSummary, type DaysAnnouncementCount } from '@festie/shared/utils';
import { makeStyles, typeStyle } from '../../hooks/useTokens';
import Button from '../Button';
import SectionLabel from '../SectionLabel';
import ConfirmDialog from './ConfirmDialog';

export interface AnnounceDaysPanelProps {
  festivalId: string;
  festivalName: string;
  /** Change this value to reload the counts, for example after an import or an undo. */
  refreshKey?: number;
}

/**
 * "Announce days" (same flow as the web Import history panel): a dry run of who would hear it, why a send is
 * blocked, and a confirm before the push. A save or an import never sends it; the admin presses the button.
 */
export default function AnnounceDaysPanel({ festivalId, festivalName, refreshKey = 0 }: AnnounceDaysPanelProps) {
  const styles = useStyles();
  const [count, setCount] = useState<DaysAnnouncementCount | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);

  const reload = useCallback(async () => {
    setLoadError(null);
    try {
      setCount(await lineupImportApi.daysAnnouncement(festivalId));
    } catch (err: unknown) {
      setLoadError(mapErrorToUserMessage(err, "Couldn't load the days announcement. Try again."));
    }
  }, [festivalId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the dry run on mount and after an import or undo
    void reload();
  }, [reload, refreshKey]);

  const send = async () => {
    setBusy(true);
    try {
      const result = await lineupImportApi.announceDays(festivalId);
      setNotice({ text: daysAnnounceQueuedText(result.recipients), error: false });
      setConfirmOpen(false);
      await reload();
    } catch (err: unknown) {
      setConfirmOpen(false);
      setNotice({ text: mapErrorToUserMessage(err, "Couldn't send the days announcement. Try again."), error: true });
    } finally {
      setBusy(false);
    }
  };

  const days = count ? daysAnnouncementSummary(count) : null;

  return (
    <View style={styles.section}>
      <SectionLabel>Announce days</SectionLabel>
      <Text style={styles.helpNote}>
        Tell followers and everyone with a profile in {festivalName || 'this festival'} that acts have days. Nothing
        sends until you press the button. A save or an import never sends it.
      </Text>
      {days ? (
        <>
          <Text style={styles.body}>{days.counts}</Text>
          {days.warning ? <Text style={styles.warning}>{days.warning}</Text> : null}
          {days.emailNote ? <Text style={styles.helpNote}>{days.emailNote}</Text> : null}
          {days.blocked ? <Text style={styles.helpNote}>{days.blocked}</Text> : null}
        </>
      ) : null}
      {loadError ? (
        <View style={styles.section}>
          <Text style={styles.errorLine}>{loadError}</Text>
          <Button
            label={RETRY_LABEL}
            accessibilityLabel={`${RETRY_LABEL} loading the days announcement`}
            size="sm"
            variant="secondary"
            onPress={() => void reload()}
          />
        </View>
      ) : null}
      {notice ? (
        <Text style={notice.error ? styles.errorLine : styles.helpNote} accessibilityLiveRegion="polite">
          {notice.text}
        </Text>
      ) : null}
      <Button
        label="Announce days"
        icon="megaphone-outline"
        variant="secondary"
        disabled={!days || !!days.blocked || busy}
        onPress={() => setConfirmOpen(true)}
      />
      <ConfirmDialog
        visible={confirmOpen}
        title="Announce the days?"
        message={`${days?.counts ?? ''} Each person gets it once for this festival.`}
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
}));
