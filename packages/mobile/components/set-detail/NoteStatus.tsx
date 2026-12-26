import { useEffect } from 'react';
import { AccessibilityInfo, Platform, View, Text } from 'react-native';
import { QUEUED_WRITE_MESSAGE } from '@festie/shared/utils';
import type { NoteSaveStatus } from '@festie/shared/hooks';
import { SET_SHEET_COPY } from '@festie/shared/constants';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import AppPressable from '../AppPressable';
import { useStyles } from './styles';

const lineOf = (status: NoteSaveStatus): string => {
  if (status === 'saving') return 'Saving…';
  if (status === 'queued') return QUEUED_WRITE_MESSAGE;
  return status === 'joined' ? SET_SHEET_COPY.status.noteJoined : 'Saved';
};

/** Save-state line under a note input. Renders nothing while idle. Without `onRetry` (read-only) a failure has no Retry. */
export default function NoteStatus({
  status,
  onRetry,
}: {
  status: NoteSaveStatus;
  onRetry?: () => void;
}) {
  const styles = useStyles();
  // accessibilityLiveRegion is Android-only; VoiceOver needs an explicit announcement.
  useEffect(() => {
    if (Platform.OS !== 'ios' || status === 'idle' || status === 'saving') return;
    AccessibilityInfo.announceForAccessibility(
      status === 'failed' ? 'Not saved.' : status === 'tooLong' ? SET_SHEET_COPY.status.noteTooLong : lineOf(status),
    );
  }, [status]);
  if (status === 'idle') return null;
  if (status === 'failed') {
    return (
      <View style={styles.statusRow} accessibilityLiveRegion="polite">
        <Text style={styles.statusFailed}>Not saved.</Text>
        {onRetry ? (
          <AppPressable
            style={styles.statusAction}
            onPress={onRetry}
            accessibilityRole="button"
            accessibilityLabel={`${RETRY_LABEL} saving personal note`}
          >
            <Text style={styles.statusActionText}>{RETRY_LABEL}</Text>
          </AppPressable>
        ) : null}
      </View>
    );
  }
  if (status === 'tooLong') {
    return (
      <Text style={styles.statusFailed} accessibilityLiveRegion="polite">
        {SET_SHEET_COPY.status.noteTooLong}
      </Text>
    );
  }
  return (
    <Text style={styles.statusText} accessibilityLiveRegion="polite">
      {lineOf(status)}
    </Text>
  );
}
