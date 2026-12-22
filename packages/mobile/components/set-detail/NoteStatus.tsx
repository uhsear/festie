import { useEffect } from 'react';
import { AccessibilityInfo, Platform, View, Text } from 'react-native';
import { QUEUED_WRITE_MESSAGE } from '@festie/shared/utils';
import type { NoteSaveStatus } from '@festie/shared/hooks';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import AppPressable from '../AppPressable';
import { useStyles } from './styles';

/** Save-state line under a note input. Renders nothing while idle. Without `onRetry` (read-only) a failure has no Retry. */
export default function NoteStatus({
  status,
  onRetry,
  noteLabel,
}: {
  status: NoteSaveStatus;
  onRetry?: () => void;
  noteLabel: 'personal' | 'crew';
}) {
  const styles = useStyles();
  // accessibilityLiveRegion is Android-only; VoiceOver needs an explicit announcement.
  useEffect(() => {
    if (Platform.OS !== 'ios' || status === 'idle' || status === 'saving') return;
    AccessibilityInfo.announceForAccessibility(
      status === 'failed' ? 'Not saved.' : status === 'queued' ? QUEUED_WRITE_MESSAGE : 'Saved',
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
            accessibilityLabel={`${RETRY_LABEL} saving ${noteLabel} note`}
          >
            <Text style={styles.statusActionText}>{RETRY_LABEL}</Text>
          </AppPressable>
        ) : null}
      </View>
    );
  }
  const text = status === 'saving' ? 'Saving…' : status === 'queued' ? QUEUED_WRITE_MESSAGE : 'Saved';
  return (
    <Text style={styles.statusText} accessibilityLiveRegion="polite">
      {text}
    </Text>
  );
}
